/* PocketRPN stack engine - the register stack, arithmetic, and the number system
   behind the LCD.

   Loaded by a classic <script src> ahead of app.js. It touches no DOM, reads no
   storage, and takes its Decimal implementation from the global that decimal.min.js
   installs, so the same file also runs under Node:

     const E = require('./engine.js');
     E.enter('12'); E.enter('7'); E.binaryOp('+'); E.levels();   // ['12', '19']

   Operations are synchronous and total: one either changes the stack and returns
   { ok: true }, or refuses and leaves the stack exactly as it was, returning
   { ok: false, error: 'message' }. Nothing half-happens, so a host can repaint after
   every call without asking whether anything moved. */

'use strict';

/* A Decimal constructor is needed before anything below is evaluated. A browser page
   gets one from decimal.min.js; under Node there is no script tag, so pull the vendored
   copy in by hand. Failing loudly here beats 900 lines of "Decimal is not defined". */
if (typeof Decimal === 'undefined') {
    if (typeof require === 'function' && typeof module !== 'undefined') {
        global.Decimal = require('./decimal.min.js');
    } else {
        throw new Error('PocketRPN engine: decimal.min.js must load before engine.js');
    }
}

// --- STACK STATE ---------------------------------------------------------
// The register stack, deepest first: index 0 is the bottom level and the LAST element
// is X, the display's position 0. Registers live in their own section below.
let STACK = [];
let LASTX = null;      // HP's Lst X: what was in X before the last calculation
// --- NUMERIC STATE ------------------------------------------------------
// The engine's only globals, and all of them reachable from outside: a host sets
// them through Engine.configure(), which is also where Decimal.precision follows
// the register width.
let WORK_PRECISION = 40;      // internal significant digits = register width
let DISPLAY_SIGDIGITS = 15;   // the most the LCD ever shows
let SCI_LARGE_AT = 15;        // plain form may use at most this many integer positions
let SCI_SMALL_ZEROS = 5;      // leading zeros tolerated after the decimal point

/** Register width in significant digits; also the live Decimal.precision. */
function getPrecision() { return WORK_PRECISION; }

/** Point decimal.js at the register: width, and half-even rounding. */
const DECIMAL_ROUNDING = 4;      // decimal.js ROUND_HALF_EVEN
function applyPrecision() {
    Decimal.set({ precision: WORK_PRECISION, rounding: DECIMAL_ROUNDING });
}
applyPrecision();     // before pi and e: decimal.js defaults to 20 digits

// pi and e, derived rather than stored: decimal.js ships no constants, and
// acos(-1)/exp(1) land on every working digit. let, not const - setPrecision()
// recomputes them when the register width changes.
let PI_D = new Decimal(-1).acos();
let E_D = new Decimal(1).exp();

/**
 * Set the register width and rebuild everything derived from it.
 * @param {number} p significant digits, clamped to 8..64 - the constant library
 *   stores 75 digits of its data entries, so nothing above that is honest.
 */
function setPrecision(p) {
    WORK_PRECISION = Math.max(8, Math.min(64, p | 0));
    applyPrecision();
    PI_D = new Decimal(-1).acos();
    E_D = new Decimal(1).exp();
    rebuildConsts();
    GAMMA_CTX = null;      // Spouge coefficients belong to the previous precision
}

/** Most significant digits a display line may show; never exceeds the register. */
function setDisplayDigits(n) {
    DISPLAY_SIGDIGITS = Math.max(1, Math.min(WORK_PRECISION, n | 0));
}
function getDisplayDigits() { return DISPLAY_SIGDIGITS; }

/** Exponent-form cutoffs: [integer positions before 'large', leading zeros before 'small']. */
function setSciCutoffs(largeAt, smallZeros) {
    SCI_LARGE_AT = largeAt | 0;
    SCI_SMALL_ZEROS = smallZeros | 0;
}

/** pi at the working precision as text - what the pi key inserts. */
function piText() { return PI_D.toString(); }

/**
 * A constant from the library at the current working precision.
 * @param {string} id e.g. 'pi', 'phi', 'c_light', 'foot_m' - see CONST_VALS
 * @return {Decimal|undefined} undefined when the id is not in the library
 */
function constant(id) { return CONST_VALS[id]; }

/** The same value as text, which is what gets inserted into an entry line. */
function constantText(id) {
    const v = CONST_VALS[id];
    return v === undefined ? undefined : v.toString();
}

/** A named constant's row preview; empty string for an unknown id. */
function preview(id) {
    const v = CONST_VALS[id];
    return v === undefined ? '' : constPreview(v);
}
function constPreview(d) {
    let s;
    if (d.e <= -3 || d.e >= 11) {
        s = d.toExponential(8);                 // nine significant digits
        const i = s.indexOf('e');
        let m = s.slice(0, i), ex = s.slice(i);
        // toExponential pads to the requested places. Strip that padding -
        // showing '6.626070150e-34' for a nine-digit constant would print a
        // zero nobody measured, the same trap as padding G.
        if (m.indexOf('.') >= 0) m = m.replace(/0+$/, '').replace(/\.$/, '');
        s = m + ex;
    } else {
        s = d.toString();                       // no zeros to work around
    }
    // Exponential strings need the extra room (mantissa plus 'e-34'); the
    // plain branch keeps its old width so no long label suddenly has less.
    const MAX = (d.e <= -3 || d.e >= 11) ? 15 : 12;
    // And never trade a character for the ellipsis: hiding one or two
    // digits behind '...' costs the same width as just showing them, and
    // reads worse. Z0 (376.730313412) is exactly this case - twelve
    // published digits, thirteen characters.
    if (s.length <= MAX + 2) return s;
    return s.slice(0, MAX) + '\u2026';
}
// Constants library: where a value comes from, and when it is computed.
//
// Three kinds, and only the first two need any machinery:
//   derived - decimal.js ships no constant for it, so it comes from the
//             engine (pi = acos(-1), e = exp(1)). PI_D/E_D above ARE these,
//             already recomputed by applyPrefs().
//   data    - a defined-or-measured number: CODATA values, conversion
//             factors. It cannot be computed at all. Store the string at
//             the FULL precision anyone could ever want and round it down
//             to the working precision on rebuild. Rounding must go through
//             toSignificantDigits(): new Decimal(str) keeps EVERY digit
//             whatever Decimal.precision says, which is the exact bug the
//             pi/e comments above document.
//   series  - needs an iterative method (Euler-Mascheroni gamma is the only
//             candidate in the library). Measured on this engine: a whole
//             library rebuild is well under a millisecond at 64 digits, so
//             no series is worth deferring - and if one ever grows expensive,
//             hard-code its digits and make it data.
//
// Rebuild is EAGER and lives in applyPrefs(), beside the PI_D/E_D lines it
// follows. Lazy-on-first-use cannot work here: a menu row draws a live
// preview of its value, so the value is needed the moment the screen
// renders - there is no first use to defer to. And a background task would
// raise "which precision does this half-built value belong to?" for a
// saving nobody can see (measured: ~0.3 ms at 40 digits, ~0.6 ms at 64, for
// a 60-entry library - against a 16.7 ms frame, on an event that is already
// changing the screen).
// ------------------------------------------------------------------
// Exact by definition in the post-2019 SI, and here because two Physics
// entries are DERIVED from them: hbar = h/2pi, and sigma = 2*pi^5*k^4 /
// (15*h^3*c^2). Exact inputs make exact outputs, which is why computing
// beats storing - NIST itself prints both with an ellipsis and marks the
// uncertainty "(exact)". Boltzmann's k is here only as a derivation input
// until Chemistry lists it directly.
const SI_EXACT = {
    c: '299792458',           // speed of light in vacuum, m/s
    h: '6.62607015e-34',      // Planck constant, J s
    k: '1.380649e-23',        // Boltzmann constant, J/K
    qe: '1.602176634e-19',    // elementary charge, C
    na: '6.02214076e23',      // Avogadro constant, 1/mol
};

// Exact conventions outside SI - the yardsticks imperial and steam-table
// engineering is DEFINED against. Every entry is a defined number, not a
// measurement: foot and pound come from the 1959 International Yard and
// Pound Agreement, the IT calorie from the 1956 International Steam Table
// conference; all three print bold (exact) in NIST SP 811 Appendix B.8.
// Engineering entries derive from these plus standard gravity - exact
// inputs again, so they compute rather than store, like SI_EXACT's kin.
const CONV_EXACT = {
    ft_m:   '0.3048',         // international foot, m
    lb_kg:  '0.45359237',     // avoirdupois pound, kg
    cal_it: '4.1868',         // International Table calorie, J
    nmi_m:  '1852',           // international nautical mile, m (agreed 1929)
    au_m:   '149597870700',   // astronomical unit, m (IAU 2012, exact)
};

const CONST_DATA = {
    // Euler-Mascheroni gamma: the one Math entry stored rather than
    // derived. No closed form exists and no key on the pad computes it, so
    // there is nothing to recompute when precision changes - just this
    // string, rounded down. 75 digits held; the internal-digits pref caps
    // at 64, so storage always covers what can be asked for.
    gamma: '0.577215664901532860606512090082402431042159335939923598805767234884867726778',

    // Measured constants below: stored to exactly the digits CODATA 2022
    // publishes, and no more. Padding them out would imply certainty the
    // measurement does not have - G's uncertainty already sits in its 6th
    // significant figure, so every digit after that is decoration. The
    // published uncertainty travels in each entry's 'src' line.
    //
    // Note on G: decimal.js drops a trailing zero, so 6.67430e-11 shows as
    // 6.6743e-11. Numerically identical and correct; what is lost is the
    // typographic signal that the sixth figure is a measured one. Do not
    // "fix" it by padding the string - toSignificantDigits would then invent
    // a digit. The uncertainty in 'src' is where that meaning lives.
    G_newton: '6.67430e-11',         // m^3 kg^-1 s^-2,  CODATA 2022  6.67430(15)
    m_e:      '9.1093837139e-31',    // kg,              CODATA 2022  9.1093837139(28)
    m_p:      '1.67262192595e-27',   // kg,              CODATA 2022  1.67262192595(52)

    // Electromagnetism. These four are stored rather than derived, and the
    // reason is the opposite of hbar/sigma - worth spelling out because it
    // looks like an inconsistency at first glance:
    //
    //   exact inputs -> derive.    hbar, sigma: built only from defining
    //                              constants, so derivation is lossless and
    //                              fills every working digit.
    //   measured input -> store.   eps0, mu0, Z0: each equals a formula in
    //                              alpha, and alpha is MEASURED. Deriving
    //                              them from the 11-digit alpha CODATA
    //                              prints lands one unit in the last place
    //                              off NIST's own published figures (tested:
    //                              about 5e-12 relative) because CODATA
    //                              rounds from a higher-precision alpha than
    //                              it publishes. Deriving here would add
    //                              error rather than remove it, so the
    //                              published digits are what get stored.
    //
    // Alpha itself is stored too - it is the single uncertain quantity this
    // whole group hangs on, and naming it makes that visible instead of
    // leaving four constants with an unexplained 1.6e-10 fuzz.
    alpha:    '7.2973525643e-3',     // dimensionless,     CODATA 2022  7.2973525643(11)
    eps0:     '8.8541878188e-12',    // F/m,               CODATA 2022  8.8541878188(14)
    mu0:      '1.25663706127e-6',    // N/A^2,             CODATA 2022  1.25663706127(20)
    z0:       '376.730313412',       // ohm,               CODATA 2022  376.730313412(59)

    u_atom:   '1.66053906892e-27',   // kg,                CODATA 2022  1.66053906892(52)
};
let CONST_VALS = {};          // id -> Decimal at the CURRENT working precision

function rebuildConsts() {
    CONST_VALS = {};
    // pi and e are exactly what the keys insert - keep them identical to
    // PI_D/E_D rather than recomputing near-duplicates.
    CONST_VALS.pi = PI_D;
    CONST_VALS.e  = E_D;
    // Derived values are built with two guard digits, then rounded once to
    // the working precision. Single operations (sqrt) are correctly rounded
    // by decimal.js at any precision; composites like phi = (1+sqrt(5))/2
    // would otherwise round twice and can land a unit in the last place off.
    Decimal.set({ precision: WORK_PRECISION + 2 });
    const PI_G = new Decimal(-1).acos();
    CONST_VALS.tau   = PI_G.times(2);
    CONST_VALS.phi   = new Decimal(1).plus(new Decimal(5).sqrt()).div(2);
    CONST_VALS.sqrt2 = new Decimal(2).sqrt();
    CONST_VALS.sqrt3 = new Decimal(3).sqrt();
    // Physics entries that are exact because their inputs are. Building the
    // powers at guard precision costs nothing in correctness: h^3 is 27
    // significant digits and c^2 is 17, both exact well inside the guard,
    // so only the final division rounds - once, to the working precision.
    const H_E = new Decimal(SI_EXACT.h), K_E = new Decimal(SI_EXACT.k);
    const C_E = new Decimal(SI_EXACT.c);
    CONST_VALS.c_light  = C_E;
    CONST_VALS.h_planck = H_E;
    CONST_VALS.q_e      = new Decimal(SI_EXACT.qe);
    CONST_VALS.k_boltz  = K_E;
    CONST_VALS.na       = new Decimal(SI_EXACT.na);
    // Chemistry's two exact composites. Unlike the E&M set - where every
    // formula ends in the measured alpha, so storing beats deriving - R and
    // F are products of defining constants only: derivation is lossless,
    // and NIST marks both "(exact)" with the same ellipsis it puts on hbar.
    CONST_VALS.r_gas     = CONST_VALS.na.times(K_E);            // R = Na k
    CONST_VALS.f_faraday = CONST_VALS.na.times(new Decimal(SI_EXACT.qe)); // F = Na e
    // Molar volume of an ideal gas at 0 C and 1 atm: V = RT/P, with both
    // conventions exact (273.15 K is the Celsius offset by definition,
    // 101 325 Pa is the defined standard atmosphere). Times 1000 because
    // chemists look this number up in litres, not cubic metres - and the
    // unit line says so, since units do not travel with an insert.
    CONST_VALS.vmolar = CONST_VALS.r_gas.times('273.15')
                          .div('101325').times(1000);
    // Standard atmosphere: exact as a convention (mean sea-level pressure
    // rounded to a defined number), like g_std above.
    CONST_VALS.atm_pa = new Decimal('101325');
    CONST_VALS.hbar     = H_E.div(PI_G.times(2));
    CONST_VALS.sigma_sb = PI_G.pow(5).times(K_E.pow(4)).times(2)
                            .div(new Decimal(15).times(H_E.pow(3)).times(C_E.pow(2)));
    // Standard gravity: exact as a convention (CGPM 1901), not derived and
    // not measured - it is the agreed reference value, with real gravity
    // varying around it by location.
    CONST_VALS.g_std = new Decimal('9.80665');
    // Engineering entries: exact by adopted convention, and terminating
    // decimals - hp's full exact value is 17 digits, the rest shorter.
    // They compute at a FIXED guard of 40 digits rather than working+2:
    // what these products need to stay exact is an absolute number of
    // digits (hp's chain is 17), and at P=8 the usual +2 guard would cut
    // it short and double-round. Exact in, then the shared final loop
    // supplies the one rounding to working precision - tested against
    // exact-rational references at every supported P.
    Decimal.set({ precision: 40 });
    const FT_E = new Decimal(CONV_EXACT.ft_m), LB_E = new Decimal(CONV_EXACT.lb_kg);
    const CAL_E = new Decimal(CONV_EXACT.cal_it), GN_E = new Decimal('9.80665');
    CONST_VALS.hp_mech   = FT_E.times(LB_E).times(GN_E).times(550); // 550 ft.lbf/s
    CONST_VALS.ps_metric = GN_E.times(75);              // 75 kgf.m/s (PS)
    CONST_VALS.btu_it    = CAL_E.times(LB_E.times(1000))
                                 .times(5).div(9);      // cal/g -> per lb, degF -> degC
    CONST_VALS.cp_water  = CAL_E.times(1000);           // cal/(g.degC) -> J/(kg.K)
    CONST_VALS.cal_it    = CAL_E;
    // Conversions. Each row inserts the factor that converts one named
    // unit into its target - multiply your quantity by it - and the label
    // spells the pair out (cm/in, km/mi...). Target choice follows a
    // magnitude rule: land in units people actually want at that scale
    // (inch -> cm not m; mile, mph -> km not metres-per-second fractions),
    // with common usage as the override (kWh -> MJ is how bills and
    // appliances are quoted). Every factor is still exact - a DEFINITION
    // all the way down (1959 foot/pound agreement and descendants); only
    // the target's SI prefix moves. Terminating factors share hp's fixed
    // 40-digit guard; psi alone does not terminate and gets its own block.
    CONST_VALS.inch_cm   = FT_E.div(12).times(100);     // exact: 2.54 cm
    CONST_VALS.foot_m    = FT_E;
    CONST_VALS.yard_m    = FT_E.times(3);               // exact: 0.9144 m
    CONST_VALS.mile_km   = FT_E.times(5280).div(1000);  // exact: 1.609344 km
    CONST_VALS.nmi_km    = new Decimal(CONV_EXACT.nmi_m).div(1000);   // exactly 1.852
    CONST_VALS.au_km     = new Decimal(CONV_EXACT.au_m).div(1000);    // exactly 149597870.7
    CONST_VALS.ly_km     = C_E.times('31557600').div(1000);           // c x Julian year, km
    CONST_VALS.oz_g      = LB_E.div(16).times(1000);    // exact: 28.349523125 g
    CONST_VALS.lb_kg     = LB_E;
    CONST_VALS.ton_us_t  = LB_E.times(2);               // 2000 lb in t: x2000 kg->t cancels /1000
    CONST_VALS.tonne_kg  = new Decimal('1000');
    CONST_VALS.gal_us_L  = FT_E.div(12).pow(3).times(231).times(1000); // 231 in^3, in litres
    CONST_VALS.gal_imp_L = new Decimal('4.54609');      // UK Weights & Measures Act 1963
    CONST_VALS.acre_ha   = FT_E.pow(2).times(43560).div(10000); // exact: 0.40468564224 ha
    CONST_VALS.bar_kPa   = new Decimal('100');
    CONST_VALS.kwh_MJ    = new Decimal('3.6');          // 1000 W x 3600 s, in MJ
    CONST_VALS.mph_kmh   = FT_E.times(5280).div(1000);  // hours cancel: == mile->km exactly
    CONST_VALS.knot_kmh  = new Decimal(CONV_EXACT.nmi_m).div(1000);  // ditto: exactly 1.852
    // The one exact ratio that does NOT terminate (denominator carries a
    // factor other than 2 and 5): psi's inch-squared. Deriving at
    // working+2 - not the fixed 40 - fills every digit of the internal-
    // digits setting, which no stored string could do; a stored value
    // would silently cap the one exact quantity on the row list. The test
    // suite pins its full expansion and checks it fills P=64. (The knot
    // used to live here too: in m/s its 3600 recurred forever - choosing
    // km/h as the target made the hours cancel and the decimal end.)
    Decimal.set({ precision: WORK_PRECISION + 2 });
    CONST_VALS.psi_kPa = LB_E.times(GN_E).div(FT_E.div(12).pow(2)).div(1000); // lbf/in^2 -> kPa
    // Time. The second is the SI base unit - it gets no row, there is
    // nothing to convert it with. Everything above it in the sexagesimal
    // chain is exact by definition (a day is defined as 86400 SI seconds,
    // not measured against the sky), so all five derive; and they are the
    // library's first exact INTEGERS, which display bare - no decimal
    // point at any precision. The Julian year is the astronomy convention
    // (exactly 365.25 days), not a calendar or tropical year.
    CONST_VALS.t_minute = new Decimal('60');
    CONST_VALS.t_hour   = CONST_VALS.t_minute.times(60);
    CONST_VALS.t_day    = CONST_VALS.t_hour.times(24);
    CONST_VALS.t_week   = CONST_VALS.t_day.times(7);
    CONST_VALS.t_jyear  = CONST_VALS.t_day.times('365.25');
    Decimal.set({ precision: WORK_PRECISION });
    for (const id in CONST_DATA)            // data: truncate at read time
        CONST_VALS[id] = new Decimal(CONST_DATA[id]).toSignificantDigits();
    for (const id in CONST_VALS)            // one rounding to working precision
        CONST_VALS[id] = CONST_VALS[id].toSignificantDigits();
}
function sigChars(d) {
    const parts = d.abs().toExponential(WORK_PRECISION - 1).split('e');
    let m = parts[0].replace('.', '');
    if (m.length < WORK_PRECISION) m += '0'.repeat(WORK_PRECISION - m.length);
    return { m: m.slice(0, WORK_PRECISION), e: parseInt(parts[1], 10) };
}
// Cascade-snap for COMPUTED results only (parsed entry never snaps):
//   * a run of 9s >= SNAP_RUN_MIN carries at the start of the run:
//     0.999..9 -> 1, 2.499..9 -> 2.5, 17.999..9 -> 18 - and ONE junk digit
//     at the very tail is don't-care (see the recount below), so a run cut
//     short by a half-ULP residue carries like any other: cbrt(7)^3 lands
//     as 6.99..95, and that is 7.
//   * its mirror, a lone junk digit after a full run of zeros, collapses:
//     sqrt(2)^2 = 2.000..001 -> 2
// Cancelling round-trips leave exactly these patterns: division-style ones
// (1/3*3, ln(e^5)) land on pure nines or pure zeros, and the power/root
// paths - which evaluate through exp/ln - land on nines-with-junk. A run
// this long cannot come from typing, and ENTER never snaps, so no entered
// value can be eaten. The 40-vs-15 guard-digit gap is what makes display
// rounding carry over the rest on its own - this rule simply removes the
// residue at the source so (1/3*3)-1 is 0, not 1e-40.
// REVIEW NOTE: detect the carry by building the rounded value, NOT by
// comparing significant-digit COUNTS - plain truncation shrinks counts
// too, and that misread silently degraded precision during design tests.
let SNAP_RUN_MIN = 20;          // half the working precision (applyPrefs)
function snapResult(v) {
    if (v.isNaN() || v.isZero() || !v.isFinite()) return v;
    const sc = sigChars(v), m = sc.m, P = WORK_PRECISION;
    let run = 0;                                    // trailing nines
    for (let i = P - 1; i > 0 && m[i] === '9'; i--) run++;
    // One junk digit at the very tail is don't-care. cbrt(7)^3 evaluates
    // through exp/ln and comes back one half-ULP LOW: 6.99..95 - a nines
    // run ended by residue in the last place instead of by a 9. Before this
    // allowance the calculator DISPLAYED 7 (15-digit rounding carries) yet
    // subtracted to -6e-39, which is the worst story an honest register can
    // tell. Count again from P-2; a run reaching SNAP_RUN_MIN there carries,
    // with the junk digit riding on the end of it - the same one-junk-digit
    // allowance the zeros rule below already gives its mirror.
    if (run < SNAP_RUN_MIN && m[P - 1] !== '9') {
        let r2 = 0;
        for (let i = P - 2; i > 0 && m[i] === '9'; i--) r2++;
        if (r2 >= SNAP_RUN_MIN) run = r2 + 1;
    }
    if (run >= SNAP_RUN_MIN) {
        const k = P - run;                          // digits before the run
        const snapped = new Decimal(m.slice(0, k)).plus(1)
                               .times(new Decimal('1e' + (sc.e - k + 1)));
        return v.isNegative() ? snapped.neg() : snapped;
    }
    let z = 1;                                      // zeros after digit 1
    while (z < P - 1 && m[z] === '0') z++;
    if (z === P - 1 && m[P - 1] !== '0') {          // d.000..00j -> d
        const snapped = new Decimal(m[0]).times(new Decimal('1e' + sc.e));
        return v.isNegative() ? snapped.neg() : snapped;
    }
    return v;
}
// --- DISPLAY FORMATTING --------------------------------------------------
// How a value is WRITTEN: notation, exponent cutoffs, fraction view, and fitting a
// row's character budget. The entry line uses none of this - recall hands over full
// internal digits rather than display text.

/** Fraction view: denominator cap, which doubles as the LCD width cap. */
const FRAC_MAX = new Decimal('999999');

// Display options, set by the host.
let NOTATION = 'dec';      // 'dec' | 'sci' | 'eng'
let FRAC_VIEW = 'dec';     // 'dec' | 'impr' (improper) | 'mix' (mixed number)

function setNotation(n) {
    if (['dec', 'sci', 'eng'].indexOf(n) < 0) throw new Error('bad notation: ' + n);
    NOTATION = n;
}
function setFractionView(f) {
    if (['dec', 'impr', 'mix'].indexOf(f) < 0) throw new Error('bad fraction view: ' + f);
    FRAC_VIEW = f;
}

/**
 * The stack-line text for v under the live fraction view, or null to mean "write
 * this one as a decimal". Tolerance is always RELATIVE to the stored value so guard
 * digits scale with it; MIXED applies it to the fractional part against |v|, which
 * is what stops a junk tail on a big number reading as somebody's sevenths.
 */
function fracText(v) {
    if (v.isNaN() || !v.isFinite() || v.isZero()) return null;
    const x = v.abs();
    const tolRel = new Decimal(10).pow(2 - WORK_PRECISION);
    const sign = v.isNegative() ? '-' : '';
    if (FRAC_VIEW === 'impr') {
        const fr = fracRecover(x, x.times(tolRel), FRAC_MAX);
        return fr ? sign + fr.p + '/' + fr.q : null;
    }
    // MIXED: the whole part prints as the plain integer it is, so only the fraction
    // half needs FRAC_MAX - and the whole part still has to fit a row.
    const whole = x.floor();
    if (whole.e + 1 > SCI_LARGE_AT) return null;
    const f = x.minus(whole);
    if (f.isZero()) return null;           // an integer: decimal shows it
    const fr = fracRecover(f, x.times(tolRel), undefined);
    if (!fr) return null;
    if (whole.isZero()) return sign + fr.p + '/' + fr.q;
    return sign + whole.toFixed(0) + ' ' + fr.p + '/' + fr.q;
}

/**
 * WHEN a value is written in exponent form - the one decision both notations share.
 * v is the stored value, r the display-rounded one; r gets printed but v is consulted
 * so nothing shows with invented digits (the never-lie floor below).
 *   large: plain form would exceed SCI_LARGE_AT integer positions, or rounding lost
 *     real digits into integer places - printing those back as zeros would present
 *     figures the value never had.
 *   small: more leading zeros after the point than SCI_SMALL_ZEROS.
 * Everything else stays plain: 1200 and 0.00052 are never exiled to an exponent for
 * having more digits than the row is wide - digits are information, placeholder zeros
 * are noise.
 */
function wantsExponent(v, r) {
    if (r.isZero()) return false;
    if (r.e >= 0) {
        if (r.e + 1 > SCI_LARGE_AT) return true;   // magnitude cutoff
        // Never-lie floor: rounding ate real digits and plain form would
        // fill those positions with zeros. True whatever the cutoffs say.
        return !r.eq(v) && r.e + 1 > r.sd();
    }
    return (-r.e - 1) > SCI_SMALL_ZEROS;           // e=-4 -> '0.000d' -> 3 zeros
}

/**
 * The display decision at ONE significant-digit count. Split out of fmtDisplay so
 * its fit loop can re-decide from scratch at each precision: rounding changes the
 * shape (15 digits print plain, 2 may print '1e+31'), and only a full re-run -
 * cutoffs, never-lie rule, notation transform and all - reports a length that is
 * really what would print.
 */
function fmtAtSig(v, sig) {
    const r = v.toSignificantDigits(sig);
    if (!wantsExponent(v, r)) return fixedText(r);
    // Exponent form. Scientific prints it directly...
    if (NOTATION !== 'eng') return sciText(r);
    // ...engineering rewrites the SAME rounded value onto a multiple-of-3
    // exponent: shift the mantissa so it lands in [1, 1000). The shift is
    // an exact power-of-ten multiply; no rounding happens.
    const e = r.e;                              // exponent of the MS digit
    const k = ((e % 3) + 3) % 3;                // digits to shift mantissa
    const m = r.times(new Decimal(10).pow(k - e));
    const E = e - k;
    // Mantissa text trims the zeros rounding left, exactly as sciText does:
    // at reduced precision '1.200E+30' wastes three of the very characters
    // the fit loop is trying to save. toString on a value in [1,1000) cannot
    // itself go exponential, so this stays one clean number plus the suffix.
    // m is M * 10^k with M in [1,10), so its INTEGER part takes k+1 places -
    // the shift k, NOT the exponent value E (= e-k). Using E here looks
    // plausible and silently drops every fractional digit whenever E >= sig
    // (1.23456789012346e15 printed as '1E+15'), which is why this is spelled
    // out: the fit tests still passed, because a short mantissa never clips.
    let mt = m.toFixed(Math.max(0, sig - (k + 1)));
    if (mt.indexOf('.') >= 0) mt = mt.replace(/0+$/, '').replace(/\.$/, '');
    return mt + 'E' + (E >= 0 ? '+' : '') + E;
}

/**
 * The single display formatter for the STACK lines.
 * @param {Decimal} v the stored value
 * @param {boolean} [uncapped] ignore the row width: "what would this show if it all
 *   fitted", which is what tapping a value copies. On-screen text may be shortened
 *   by a narrow row; a copy must not inherit that accident.
 * Type size comes from shape and pinch, so a row holds a certain NUMBER of
 * characters (monospace, every glyph measured to one advance) - set that with
 * setFitChars(). Nothing ellipsizes: the number is written shorter instead, by the
 * same decisions that always apply - fewer significant digits, which under the
 * never-lie rule also pushes long magnitudes into exponent form. Counting the
 * produced string beats computing the budget up front for every case (sign, point,
 * exponent width and ENG's shifted mantissa all move it), so reduce and re-measure.
 */
function fmtDisplay(v, uncapped) {
    if (!(v instanceof Decimal)) v = new Decimal(v);   // never trust a stray primitive
    if (v.isNaN()) return 'NaN';
    if (!v.isFinite()) return v.isNegative() ? '-Infinity' : 'Infinity';

    const budget = uncapped ? Infinity : FIT_CHARS;
    // Fraction view first: FRA/MIX replace the whole numeric form when the value IS
    // an exact small fraction, and pass everything else to the decimal path. Recovery
    // runs on the STORED value, never the display-rounded one - that keeps 1/3 a third.
    // A fraction that cannot fit is no bonus at all: fall through to honest decimal.
    if (FRAC_VIEW !== 'dec') {
        const ft = fracText(v);
        if (ft !== null && ft.length <= budget) return ft;
    }
    let text = fmtAtSig(v, DISPLAY_SIGDIGITS);
    if (text.length <= budget) return text;
    for (let sig = DISPLAY_SIGDIGITS - 1; sig >= 1; sig--) {
        const t = fmtAtSig(v, sig);
        if (t.length <= budget) return t;
        // Keep the shortest attempt so a row too narrow for ANY form still prints the
        // least it can; the overflow chip stays as that last resort.
        if (t.length < text.length) text = t;
    }
    return text;
}
// Continued-fraction walk over positive x: return the first convergent
// p/q with |x - p/q| <= tolAbs, q <= FRAC_MAX and (when maxNum is given)
// p <= maxNum; null when none exists before the denominators outrun the
// cap. Convergents are coprime by construction, so no reduce step.
function fracRecover(x, tolAbs, maxNum) {
    if (x.isNaN() || !x.isFinite() || x.isZero()) return null;
    let hm2 = new Decimal(0), hm1 = new Decimal(1);   // convergent n[-2,-1]
    let kn2 = new Decimal(1), kn1 = new Decimal(0);   // convergent d[-2,-1]
    let frac = x;
    for (let i = 0; i < 64; i++) {
        const a = frac.floor();
        const h = a.times(hm1).plus(hm2);
        const k = a.times(kn1).plus(kn2);
        if (x.minus(h.div(k)).abs().lte(tolAbs)
            && k.lte(FRAC_MAX) && (maxNum === undefined || h.lte(maxNum)))
            return (k.eq(1)) ? null : { p: h, q: k };
        if (k.gt(FRAC_MAX)) return null;   // denominators only grow
        const rem = frac.minus(a);
        if (rem.isZero()) return null;     // exact but out of caps
        hm2 = hm1; hm1 = h;
        kn2 = kn1; kn1 = k;
        frac = new Decimal(1).div(rem);
    }
    return null;
}
function sciText(r) {
    // Places come from the ROUNDED value's own significant-digit count, not
    // from the display pref: when the width fit drops precision below the
    // pref (a narrow row), toExponential must print what is actually there or
    // it pads back up to the full pref and overflows the row again.
    const i = r.toExponential(Math.max(0, r.sd() - 1));
    const at = i.indexOf('e');
    let m = i.slice(0, at);
    if (m.indexOf('.') >= 0) m = m.replace(/0+$/, '').replace(/\.$/, '');
    return m + i.slice(at);
}
function fixedText(r) {
    const dp = Math.max(0, r.sd() - r.e - 1);
    let s = r.toFixed(dp);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
}
// Gamma machinery - Spouge's series evaluated with decimal.js at high
// precision, replacing the double-precision Lanczos approximation this
// file used to carry. WHY: the register is a 40-digit decimal engine, and
// a double-based gamma stamped ~15 digits into everything it touched -
// chains kept garbage they could not see. ifact(fact(2.3)) returned
// 2.2999999999999234: an ~8e-14 offset from 2.3, which is NOT a trailing-
// digits pattern any honest snap rule can catch - the wrong digit sits
// four places inside what the display shows. The fix was making both
// directions as accurate as the register, not snapping harder.
//
// Spouge's series, written for Gamma(w) with z = w - 1:
//
//   Gamma(z+1) = t^(z+1/2) * e^-t * [ c0 + SUM_{k=1..A-1} ck/(z+k) ]
//   t = z + A,   c0 = sqrt(2*PI),
//   ck = (-1)^(k-1) * (A-k)^(k-1/2) * e^(A-k) / (k-1)!
//
// The coefficients are exact - no fitting - and computed once per working
// precision. Two numbers per tier, both MEASURED on the series itself
// (dps-170 sweep over w in [0.6, 99.9]), not quoted from prose:
//
//   A=30: truncation ~2e-31, alternating-sum cancellation ~1e15
//   A=45: truncation ~3e-47, cancellation ~1e23
//   A=72: truncation ~1e-75, cancellation ~9e37
//
// The tier rule picks the smallest A whose truncation error clears the
// working precision by about five digits; the guard digits absorb the
// cancellation with margin. Default P=40 -> A=45 at 67 digits, making
// Gamma accurate to ~1e-44 - every digit the register stores (the old
// Lanczos carried ~1e-10 near the top of its range). Note that the
// rule-of-thumb "A ~ 1.45 * digits" that floats around is wrong: the
// series error falls off like e^-A, so it takes A ~ 2.3 * digits.
function gammaTier(P) {
    if (P <= 26) return [30, 19];
    if (P <= 42) return [45, 27];
    return [72, 42];
}

// Built lazily and keyed on the live WORK_PRECISION: when the internal-
// digits pref changes, the next gamma press rebuilds this (~25 ms at the
// default) - no applyPrefs() hook needed. Gamma's minimum is located here
// too, because what the domain guards compare against must be THIS
// engine's Gamma, not a table value it cannot bracket.
let GAMMA_CTX = null;
function gammaCtx() {
    if (GAMMA_CTX && GAMMA_CTX.P === WORK_PRECISION) return GAMMA_CTX;
    const P = WORK_PRECISION;
    const tier = gammaTier(P);
    const HP = Decimal.clone({ precision: P + tier[1] });
    const A = tier[0];
    const PI = new HP(-1).acos();
    const C = [PI.times(2).sqrt()];
    let fact = new HP(1);                       // (k-1)!
    for (let k = 1; k < A; k++) {
        if (k > 1) fact = fact.times(k - 1);
        const ak = new HP(A - k);
        // e^((k-1/2)ln(A-k) + (A-k)) == (A-k)^(k-1/2) * e^(A-k): one exp
        let term = ak.ln().times(k - 0.5).plus(ak).exp().div(fact);
        if (k % 2 === 0) term = term.neg();     // (-1)^(k-1)
        C.push(term);
    }
    // Gamma's turning point: the zero of psi. The double digamma below
    // locates it to ~1e-16 in x - worth ~1e-30 in Gamma's VALUE there,
    // because the curve is flat and curvature squares the distance; that
    // is far below anything compared against min, and gammaD then supplies
    // the min itself at full precision.
    let lo = 1.4, hi = 1.6;
    for (let i = 0; i < 80; i++) {
        const mid = (lo + hi) / 2;
        if (digamma(mid) < 0) lo = mid; else hi = mid;
    }
    const minX = new HP((lo + hi) / 2);
    const ctx = { P, HP, A, C, PI, minX, min: null };
    ctx.min = gammaD_(minX, ctx);
    GAMMA_CTX = ctx;
    return ctx;
}
function gammaD_(w, ctx) {
    const HP = ctx.HP;
    w = new HP(w);
    if (w.isNaN() || !w.isFinite()) return new HP(w);
    if (w.isZero()) return new HP(Infinity);
    if (w.lt(0) && w.isInteger()) return new HP(NaN);
    if (w.lt(0.5)) {                            // reflection across PI
        const s = ctx.PI.times(w).sin();
        if (s.isZero()) return new HP(Infinity);
        return ctx.PI.div(s.times(gammaD_(new HP(1).minus(w), ctx)));
    }
    const z = w.minus(1);
    let s = ctx.C[0];
    for (let k = 1; k < ctx.A; k++) s = s.plus(ctx.C[k].div(z.plus(k)));
    const t = z.plus(ctx.A);
    // t^(z+1/2) * e^-t as one exp: no pow() exponent limits, and the
    // intermediate stays inside HP range for every w the register holds.
    return s.times(t.ln().times(z.plus(0.5)).minus(t).exp());
}
function gamma(w) { return gammaD_(w, gammaCtx()); }

// Results leave the gamma machinery at register precision - the guard
// digits do their work inside and are not stamped onto the stack.
function toWork(v) { return new Decimal(v.toSignificantDigits(WORK_PRECISION)); }

// digamma / trigamma stay double-precision ON PURPOSE. They no longer
// evaluate Gamma or its slope for a value - they locate the minimum and
// seed/denominator the Newton solve below. A step taken with a
// ~1e-16-relative denominator lands within 1e-16 OF ITS OWN SIZE, and the
// sizes shrink quadratically; the bracket decides the final digits at
// full HP. Same asymptotic series as ever - lift by recurrence, then
// Bernoulli terms - but the lift runs to x >= 50, not the classic 6: at
// 6 this short series still carries ~1e-9 (the dropped B10 term), and
// that offset was measured to drag Gamma's located minimum 9e-10 away
// from the true turning point. At 50 the truncation is machine-small.
function digamma(x) {
    let r = 0;
    while (x < 50) { r -= 1 / x; x += 1; }
    const l = 1 / (x * x);
    return r + Math.log(x) - 0.5 / x
         - l * (1 / 12 - l * (1 / 120 - l * (1 / 252)));
}
function trigamma(x) {
    let r = 0;
    while (x < 50) { r += 1 / (x * x); x += 1; }
    const l = 1 / (x * x);
    return r + 1 / x + l * (1 / 2 - l * (1 / 6 - l * (1 / 10 - l * (1 / 12))));
}
// Inverse Gamma: the rising branch of the key above - x >= minX, where
// Gamma climbs without turning back. Bracket first (doubling), so every
// Newton step is checked against an interval whose ends sit on opposite
// sides of y; a step that leaves it bisects instead, and the error bar
// halves whenever that happens. The solve runs on the LOG of Gamma
// (step = ln(g/y)/psi): straight where Gamma itself spans sixty orders of
// magnitude, and nothing overflows that the bracket search did not
// already reach. Just above the floor y is seeded from the quadratic form
// of Gamma about its minimum - without the seed the flat turn degrades
// Newton to slow bisection (measured: 60 ms for a press just above the
// floor, 4 ms with it). The stop test |g-y|/g <= 10^-P puts the answer
// within about half an ulp of the register's own rounding, which is what
// makes ifact(fact(x)) come back EXACTLY x on this branch.
function invGamma(y) {
    const ctx = gammaCtx(), HP = ctx.HP;
    y = new HP(y);
    if (y.isNaN()) return new HP(NaN);
    if (!y.isFinite()) return y;                // invGamma(Infinity) = Infinity
    // A y this close to the minimum IS the minimum for anything that
    // could distinguish it: answer x* straight out.
    if (y.minus(ctx.min).abs().lte(ctx.min.times('1e-15'))) return ctx.minX;
    if (y.lt(ctx.min)) return new HP(NaN);      // below the turn: no real x
    let lo = ctx.minX, hi = new HP(2);          // Gamma(2) = 1
    while (gammaD_(hi, ctx).lt(y)) { lo = hi; hi = hi.times(2); }
    let x;
    if (y.lt(ctx.min.times(1.001))) {           // quadratic seed near the turn
        const d = Math.sqrt(2 * Math.log(y.div(ctx.min).toNumber()) /
                            trigamma(ctx.minX.toNumber()));
        x = ctx.minX.plus(new HP(d));
    }
    if (x === undefined || !x.gt(lo) || !x.lt(hi)) x = lo.plus(hi).div(2);
    const tol = new HP(10).pow(-ctx.P);
    for (let i = 0; i < 200; i++) {
        const g = gammaD_(x, ctx);
        if (!g.isFinite()) { hi = x; x = lo.plus(hi).div(2); continue; }
        const rel = g.minus(y).div(g);
        if (rel.abs().lte(tol)) break;
        if (rel.gt(0)) hi = x; else lo = x;     // hold the bracket on y
        let next;
        const psi = digamma(x.toNumber());
        if (psi > 1e-9 && psi < 1e8) {          // Newton on ln g - ln y
            next = x.minus(g.div(y).ln().div(psi));
        }
        if (next === undefined || !next.isFinite() ||
            next.lte(lo) || next.gte(hi)) next = lo.plus(hi).div(2);
        if (next.eq(x)) break;                  // bracket closed to the ulp
        x = next;
    }
    return x;
}
// How close cand! must sit to y for cand to be the answer. With Gamma
// exact to ~1e-44, a true factorial reproduces inside ~1e-43 relative;
// 1e-25 is orders clear of that and still nowhere near the gap between
// neighbouring factorials (a wrong cand misses by whole percent).
const IFACT_TOL = '1e-25';

// Inverse factorial, !y: the n with n! = y. Built on invGamma, never
// around it - n! = Gamma(n+1), so n = invGamma(y) - 1.
//   a. an integer input wants an exact whole answer when one exists:
//      walk n! up to y and stop at or past it (5040 -> 7). It owns
//      y = 1, ambiguous between 0! and 1!, and answers the smaller.
//   b. otherwise solve at full precision; a y between two factorials
//      keeps its decimal, which IS the answer. Rising branch throughout:
//      below x!'s turning point (n = 0.4616...) y has two preimages and
//      the rising one is returned for both, so ifact(fact(0.1)) answers
//      0.8685... - not a bug but the same branch promise invGamma makes.
//   c. a raw solve can land a hair off a whole number; round, put the
//      candidate back through Gamma, and keep the snap only if it
//      reproduces y. Nothing else gets to declare an answer whole.
// Returns null below the minimum of Gamma, where no real n exists.
function inverseFactorial(y) {
    if (!(y instanceof Decimal)) y = new Decimal(y);
    if (y.isNaN() || !y.isFinite()) return y;       // Infinity -> Infinity
    if (y.lt(gammaCtx().min)) return null;

    if (y.isInteger()) {
        let f = new Decimal(1), n = 0;
        while (f.lt(y)) { n++; f = f.times(n); }
        if (f.eq(y)) return new Decimal(n);
    }

    const raw = toWork(invGamma(y).minus(1));
    const cand = raw.round();
    // How whole is "whole"? The solve lands within ~1e-40 of a true
    // integer answer; 1e-9 is that with thirty digits of silliness. A
    // genuine fractional answer this close to an integer can only come
    // from a y crafted within IFACT_TOL of cand! - and then the trial
    // below keeps the snap, which is the right call anyway.
    if (raw.minus(cand).abs().lt('1e-9') && !cand.lt(0)) {
        const back = gammaD_(cand.plus(1), gammaCtx());
        if (back.isFinite() &&
            back.minus(y).abs().lte(y.times(IFACT_TOL))) return cand;
    }
    return raw;
}
function factorial(n) {
    let result = new Decimal(1);
    for (let i = 2; i <= n; i++) {
        result = result.times(i);
    }
    return result;
}
// STO/RCL registers. Ten of them, addressed by digit key. They deliberately
// SURVIVE AC (the HP convention): All Clear wipes the working stack, not the
// values you filed away on purpose.
const KEYED_REGISTERS = 10;
let registers = new Array(KEYED_REGISTERS).fill(null);

// Registers OUTSIDE the ten keyed slots, for SSTO/SRCL, which take their
// register number from the stack rather than from a digit key and so can name
// any integer: 42, -1, 100. A Map rather than a grown array because the keys
// are sparse (nobody wants a 90-million-long array to hold registers 0 and
// 7e7) and negative, which array indices handle badly.
//
// The ten keyed slots deliberately stay in `registers` and NOT in here: every
// existing reader (the digit-key pick flow, the .reg-filled tag painter, the
// session blob's ten-element s.regs array) indexes that array directly, and
// moving them would churn correct code for no benefit. What matters is that
// nothing outside this trio of helpers ever touches either container, so
// `3 SSTO` and STO-then-3 address the SAME register, and one clear clears
// both. Hence regGet/regSet/clearEveryRegister below - use those, never a
// bare registers[n].
let extRegs = new Map();
function regGet(n) {
    if (n >= 0 && n <= 9) return registers[n];
    const v = extRegs.get(n);
    return v === undefined ? null : v;
}
function regSet(n, v) {
    if (n >= 0 && n <= 9) registers[n] = v;
    else if (v === null) extRegs.delete(n);
    else extRegs.set(n, v);
}
// Row text for the browser. Reuses constPreview's truncation (nine
// significant digits in exponential form, ellipsis only when it earns its
// width) because a row is the same problem at the same size, and a second
// hand-rolled trimmer would drift from the first within a release.
function regRowText(v) {
    try { return constPreview(v); } catch (e) { return String(v); }
}

// Wipes keyed AND extended registers alike. Two callers only, both of which
// mean "every register on the device": Menu > Registers > Clear all (double-
// confirmed) and Reset-all-storage. The keypad's ⌫ in clear mode deliberately
// does NOT call this - it empties the ten keyed slots only, matching its
// 'Clear 0-9' tag and its single-press promise. See clearKeyedRegisters.
function clearEveryRegister() {
    for (let i = 0; i < registers.length; i++) registers[i] = null;
    extRegs.clear();
}
function regNumberFromStack(v) {
    // Validate a candidate register number. Returns the integer, or null if
    // this value cannot name a register.
    //
    // isInteger() first - and it must be the Decimal method, not
    // Number.isInteger(), which is ALWAYS false for a Decimal (see
    // handleNPick: that exact mistake silently rejected every count after the
    // engine port). isInteger() also covers NaN and Infinity, both false.
    if (!v.isInteger()) return null;
    // Then the safe-integer bound, which is not caution about big numbers but
    // about identity. Measured on this build's decimal.js: 9007199254740993
    // reports isInteger() === true, yet toNumber() returns 9007199254740992 -
    // two distinct values that would silently share one register. Past
    // MAX_SAFE_INTEGER the Map key stops being the number you typed, so a
    // "store" could overwrite a different register than its "recall" reads.
    // Refusing is the only honest answer; ERR is correct, not conservative.
    const n = v.toNumber();
    return Number.isSafeInteger(n) ? n : null;
}
// --- STACK OPERATIONS ---------------------------------------------------
// One function per keypad action. Each is total: it either changes the stack and
// returns { ok: true }, or refuses and leaves the stack untouched, returning
// { ok: false, error: 'message' }. Nothing repaints or persists - the host watches
// for a returned result and does both.

/** Refusal raised by an operation that cannot proceed; carries the LCD wording. */
class Refused extends Error {
    /** @param {string} msg shown on the LCD where ERR would flash */
    constructor(msg) { super(msg); this.name = 'Refused'; }
}

/**
 * Run one operation, catching a refusal as a value.
 * @param {function():*} body mutates STACK; throws Refused to abort
 * @return {{ok: true}|{ok: false, error: string}}
 */
function attempt(body) {
    try {
        body();
        return { ok: true };
    } catch (e) {
        if (e instanceof Refused) return { ok: false, error: e.message };
        throw e;                      // a real bug must not look like a refusal
    }
}

/** Pop X or refuse. Assign lastX where the HP convention says Lst X should follow. */
function popX() {
    if (STACK.length < 1) throw new Refused('Stack empty');
    return STACK.pop();
}

/** HP's Lst X: the value that was in X before the last calculation. */
function getLastX() { return LASTX; }

/** Session restore - Lst X is remembered alongside the stack. */
function setLastX(v) { LASTX = v; }

/** Every register's [number, value] pair, keyed and extended alike, for a browser UI. */
function extRegEntries() {
    return Array.from(extRegs.entries()).filter(([, v]) => v !== null && v !== undefined);
}

/** How a register's value reads in a menu row - the same trim a constant preview uses. */
function rowText(v) {
    try { return constPreview(v); } catch (e) { return String(v); }
}

/** Empty the TEN KEYED registers and nothing else; extended ones survive. */
function clearKeyedRegisters() {
    for (let i = 0; i < KEYED_REGISTERS; i++) registers[i] = null;
}

/** Put back what a guarded operation had popped, deepest first. Callers pass
 *  the operands in pop order (the deeper one first), so pushing forward in
 *  argument order returns them to exactly the levels they came from. */
function restore() {
    for (let i = 0; i < arguments.length; i++) STACK.push(arguments[i]);
}

/** Push the current number of levels - depth is a level like any other. */
function pushDepth() {
    STACK.push(new Decimal(STACK.length));
}

/** Number of levels held. */
function depth() { return STACK.length; }

/**
 * The stack as plain strings, top last (the order the LCD prints them).
 * @return {string[]}
 */
function levels() { return STACK.map(v => v.toString()); }

// --- movers --------------------------------------------------------------
// HP's own semantics: a mover that is given too few levels does nothing at all,
// silently. They are not refusals - ERR would be lying about a failure that did
// not happen - so these return ok either way and the guard is purely internal.

/** dup: push a copy of X. */
function dup() {
    if (STACK.length > 0) STACK.push(STACK[STACK.length - 1]);
    return { ok: true };
}

/** over: push a copy of Y, the second item down. */
function over() {
    if (STACK.length >= 2) STACK.push(STACK[STACK.length - 2]);
    return { ok: true };
}

/** drop: delete X. A mover - Lst X belongs to calculations, not to this. */
function drop() {
    if (STACK.length > 0) STACK.pop();
    return { ok: true };
}

/** nip: delete Y, leaving X where it was. */
function nip() {
    if (STACK.length >= 2) STACK.splice(STACK.length - 2, 1);
    return { ok: true };
}

/** tuck: copy X and insert the copy below Y - [Z,Y,X] becomes [Z,X,Y,X]. */
function tuck() {
    if (STACK.length >= 1) {
        const x = STACK[STACK.length - 1];
        STACK.splice(Math.max(0, STACK.length - 2), 0, x);
    }
    return { ok: true };
}

/** swap: exchange X and Y. */
function swap() {
    if (STACK.length >= 2) {
        const a = STACK.pop();
        const b = STACK.pop();
        STACK.push(a);
        STACK.push(b);
    }
    return { ok: true };
}

/** roll down: every level moves one toward X, and X wraps to the bottom. */
function rollDown() {
    if (STACK.length >= 2) STACK.unshift(STACK.pop());
    return { ok: true };
}

/** roll up: the exact reverse - every level climbs one, old X lands at the bottom. */
function rollUp() {
    if (STACK.length >= 2) STACK.push(STACK.shift());
    return { ok: true };
}

/** rot down: rotate the TOP THREE levels only; deeper levels are untouched. L A B C becomes L C A B. */
function rotDown() {
    if (STACK.length >= 3) {
        const x = STACK.pop();
        STACK.splice(STACK.length - 2, 0, x);   // below Z
    }
    return { ok: true };
}

/** rot up: the reverse of rot down. L C A B becomes L A B C. */
function rotUp() {
    if (STACK.length >= 3) STACK.push(STACK.splice(STACK.length - 3, 1)[0]);
    return { ok: true };
}

/** depth: push the number of levels. */
function pushDepth() {
    STACK.push(new Decimal(STACK.length));
    return { ok: true };
}

/** neg: negate X. Exact, so no snap - a sign flip cannot leave residue. */
function negate() {
    if (STACK.length > 0) {
        const a = STACK.pop();
        LASTX = a;
        STACK.push(a.neg());
    }
    return { ok: true };
}

/** %: divide X by 100. */
function percent() {
    if (STACK.length > 0) {
        const a = popSetLastX();
        STACK.push(snapResult(a.div(100)));
    }
    return { ok: true };
}

/** Inv %: multiply X by 100. */
function percentInv() {
    if (STACK.length > 0) {
        const a = popSetLastX();
        STACK.push(snapResult(a.times(100)));
    }
    return { ok: true };
}

/**
 * n pick: consume X as a position and push a copy of that level. Positions match
 * the display labels and are 0-based, and they index the stack AS IT STANDS once n
 * is popped - so the deepest selectable position is depth-1 and every integer in
 * [0, depth) picks something.
 */
function nPick() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Nothing to pick from');
        const n = STACK.pop();
        if (!n.isInteger() || n.lt(0) || n.gte(STACK.length)) {
            STACK.push(n);   // not a position: leave the stack exactly as it was
            throw new Refused('Pick out of range: 0..' + (STACK.length - 1));
        }
        STACK.push(STACK[STACK.length - 1 - n.toNumber()]);
    });
}

/** n drop: consume X as a count and delete that many levels from the top. */
function nDrop() {
    return attempt(() => {
        if (STACK.length < 1) throw new Refused('Stack empty');
        const n = STACK.pop();
        if (!n.isInteger() || n.lt(0)) { STACK.push(n); throw new Refused('Not a count'); }
        // splice clamps deleteCount, so the end index has to be computed too: dropping
        // n from a stack of m removes [m-n, m), where splice(m-n, n) on the ORIGINAL
        // length under-deletes once n exceeds what is left.
        STACK.splice(Math.max(0, STACK.length - n.toNumber()), n.toNumber());
    });
}

/**
 * n roll down: rotate the top n levels toward X, wrapping X under the window; the
 * count comes off the stack first. With n = depth this is exactly rollDown.
 */
function nRollDown() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Nothing to roll');
        const n = STACK.pop();
        if (!n.isInteger() || n.lt(2) || n.gt(STACK.length)) {
            STACK.push(n);   // nothing sensible to roll: leave it alone
            throw new Refused('Roll out of range');
        }
        const val = STACK.pop();
        STACK.splice(STACK.length - n.toNumber() + 1, 0, val);
    });
}

/** n roll up: the reverse of n roll down, inside the same top-n window. */
function nRollUp() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Nothing to roll');
        const n = STACK.pop();
        if (!n.isInteger() || n.lt(2) || n.gt(STACK.length)) {
            STACK.push(n);
            throw new Refused('Roll out of range');
        }
        const k = n.toNumber();
        const moved = STACK.splice(STACK.length - k + 1, 1)[0];
        STACK.push(moved);
    });
}

/** Fn %: percent change from X to Y, as a percentage. */
function percentChange() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Need two values');   // a change needs two
        const y = STACK.pop();   // new value
        const x = STACK.pop();   // base value
        if (x.isZero()) { restore(x, y); throw new Refused('Percent of zero'); }
        LASTX = y;               // HP rule: what was in X before the op
        STACK.push(snapResult(y.minus(x).div(x).times(100)));
    });
}

// --- arithmetic ----------------------------------------------------------
/* Lst X follows the HP convention throughout: LASTX holds the value that was in X -
   the TOP of the stack - before the operation. For a two-number op that is the SECOND
   operand entered, so "2 ENTER 3 *" leaves LASTX = 3, not 2; the operand already sitting
   below is not what Lst X recalls. */

/** Pop X and record it as Lst X. */
function popSetLastX() {
    const a = STACK.pop();
    LASTX = a;
    return a;
}

/**
 * Apply one binary operator to Y and X, pushing the result.
 * @param {'+'|'-','*','/'|'^'} operator
 */
function binaryOp(operator) {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const b = STACK.pop();
        const a = STACK.pop();
        let result;
        switch (operator) {
            case '+': result = a.plus(b); break;
            case '-': result = a.minus(b); break;
            case '*': result = a.times(b); break;
            case '/':
                // Guard BEFORE dividing: decimal.js hands out an Infinity value for
                // 1/0 rather than objecting, and that would sit on the stack poisoning
                // later steps.
                if (b.isZero()) { restore(a, b); throw new Refused('Div by zero'); }
                result = a.div(b);
                break;
            case '^':
                // A negative base with a fractional exponent gives NaN here exactly as
                // Math.pow did - no guard, the old app displayed NaN for it too.
                try { result = a.pow(b); }
                catch (e) { restore(a, b); throw new Refused('Overflow'); }
                break;
            default: throw new Refused('Unknown operator: ' + operator);
        }
        LASTX = b;
        STACK.push(snapResult(result));
    });
}

/**
 * x'th root of y - Inv on the power key. Spoken order rules: the index is said first
 * (so it sits at position 1) and the radicand last (on top): 3 ENTER 8 gives 2.
 * Domain: degree 0 divides by zero in the exponent; negative radicands are rejected
 * like sqrt and cbrt already are, which is this calculator's convention.
 */
function root() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const rad = STACK.pop();   // top = radicand (said last: "root OF y")
        const deg = STACK.pop();   // below = index (said first: "x'th root")
        if (deg.isZero()) { restore(deg, rad); throw new Refused('Div by zero'); }
        if (rad.lt(0))  { restore(deg, rad); throw new Refused('Complex number'); }
        LASTX = rad;
        try {
            // 8 ENTER 3 root lands on exactly 2: the residue of the 40-digit fractional
            // power is a trailing run of 9s, and snapResult carries it - the same rule
            // that makes 1/3*3 land on 1.
            STACK.push(snapResult(rad.pow(new Decimal(1).div(deg))));
        } catch (e) { restore(deg, rad); throw new Refused('Overflow'); }
    });
}

/**
 * log of x to the base y - Fn on the power key. The stack order matches the spoken
 * one: x (the argument) is entered first and sits at position 1, y (the base) second
 * and on top. Domain: both values positive; a base of 1 is rejected.
 */
function logBase() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const base = STACK.pop();   // top = y, the base (entered second)
        const arg  = STACK.pop();   // below = x, the argument (entered first)
        if (base.lte(0) || arg.lte(0)) {
            restore(arg, base); throw new Refused('Domain error: log needs positive values');
        }
        if (base.minus(1).abs().lt('1e-12')) {
            restore(arg, base); throw new Refused('Log base 1 undefined');
        }
        LASTX = base;
        try { STACK.push(snapResult(arg.ln().div(base.ln()))); }
        catch (e) { restore(arg, base); throw new Refused('Overflow'); }
    });
}

// --- angle mode ----------------------------------------------------------
// Only the trig functions and their inverses care. The conversion is done at the
// call site rather than inside decimal.js because pi is transcendental: at 40-digit
// precision sin(180 deg) still comes back 1.69e-40, which is no float noise - no
// finite representation makes it exact - so the exact quarter-turn values are asserted
// here rather than computed. The assertion test lives on the RADIAN value (see
// quarterTurn): degrees convert first, and one mode-agnostic check serves both units.
let ANGLE_MODE = 'deg';      // 'deg' | 'rad'
function setAngleMode(m) {
    if (m !== 'deg' && m !== 'rad') throw new Error('bad angle mode: ' + m);
    ANGLE_MODE = m;
}
function getAngleMode() { return ANGLE_MODE; }

/** Degrees to radians, or identity in rad mode. */
function toRadians(d) {
    return ANGLE_MODE === 'deg' ? d.times(PI_D).div(180) : d;
}
/** Radians to degrees, or identity in rad mode. */
function fromRadians(r) {
    return ANGLE_MODE === 'deg' ? r.times(180).div(PI_D) : r;
}
/**
 * Which quarter turn is the RADIAN value r? Answers 0->0, pi/2->1, pi->2,
 * 3pi/2->3 (negatives wrapped), or null when r is not a quarter turn.
 *
 * The test is exactness AT WORKING PRECISION, not literal equality: r/(pi/2)
 * must land on an integer within a few ULP of the register. That window is
 * exactly what degree conversion leaves behind - d*pi/180 carries two half-ULP
 * roundings, so k*90 deg arrives a couple of units from the true multiple in
 * every case and never further - while any typed approximation misses by 20+
 * orders of magnitude (3.14159 is off by ~1e-6; even 3.14159265358979 misses).
 * The register's own pi lands inside the window, which is the point: sin(pi)
 * in rad mode must be 0, and it can only be 0 because no finite digits make
 * it so. Mode-agnostic by construction - degrees are converted before the
 * question is asked, so both units answer through this one check.
 */
function quarterTurn(r) {
    if (!r.isFinite()) return null;          // NaN/Infinity: ratio.round() would
    const ratio = r.div(PI_D.div(2));        // NaN-ly slip through the compare
    const n = ratio.round();                 // nearest integer
    // tolerance: 10^-(P-3) relative - a few ULP at register width, derived so
    // it follows setPrecision the way SNAP_RUN_MIN is meant to.
    const tol = new Decimal(10).pow(3 - WORK_PRECISION);
    if (ratio.minus(n).abs().gt(ratio.abs().times(tol))) return null;
    const q = n.mod(4).toNumber();
    return (q + 4) % 4;
}

/* ------------------------------------------------------------------------
 * Hyperbolics at large arguments.
 *
 * decimal.js's sinh/cosh feed huge arguments into an argument-reduction
 * series whose terms keep GROWING until k ~ x: sinh(1e6) is not slow, it is
 * effectively never finishing (measured: no result in 4s; tanh - which IS
 * sinh/cosh inside decimal.js - inherits the lockup, and cosh hangs past
 * ~1e5 too). decimal.js's own exp() has none of that trouble: linear work,
 * and it overflows to Infinity correctly (exp(1e30) = Infinity), so above
 * HYPER_VIA_EXP we build sinh/cosh from exp ourselves. The e^-t term is 26+
 * orders of magnitude below e^t at t=30, so there is no cancellation to
 * fear anywhere near the threshold, and overflow rides decimal.js's own
 * Infinity - which attempt() above and the LCD already handle like any
 * other overflow. Below the threshold decimal.js's built-ins stay: they are
 * accurate near zero, where a raw exp form would cancel.
 *
 * tanh needs neither once |x| passes its saturation point: returning +-1
 * there is not an approximation but the correctly rounded answer, and it is
 * also what keeps the lockup unreachable - saturation sits 4+ orders below
 * where decimal.js's series starts to die. Derivation, for P significant
 * digits: tanh(x) = 1 - 2/(e^2x + 1); that difference from 1 falls below
 * half a ulp of 1 (0.5 x 10^(1-P)) once e^2x > 4 x 10^(P-1), i.e.
 *      x > ln(4)/2 + (P-1) ln(10)/2  ~=  1.15 P - 0.36
 * (the familiar "clamp past ~1.2x precision" rule of thumb, derived). At the
 * default P=40 that is x > 45.6, so +-46 and beyond answer exactly +-1.
 * Odd function: negatives saturate to -1 the same way. Infinity passes the
 * comparison too, which is right; NaN fails it and falls through to the
 * built-in's NaN. ---------------------------------------------------------------------- */

/** Shared literal so the forms below read as written mathematics. */
const ONE = new Decimal(1);

/** |x| above which sinh/cosh are built from exp() instead of decimal.js. */
const HYPER_VIA_EXP = 30;

/** The smallest integer |x| whose tanh is exactly +-1 at working precision. */
function tanhSaturationPoint() {
    const P = WORK_PRECISION;
    return Math.ceil(Math.LN2 + (P - 1) * Math.LN10 / 2);
}

/** sinh for |x| > HYPER_VIA_EXP: (e^t - e^-t)/2 on t=|x|, sign reapplied.
 *  Written as 1/e rather than e.reciprocal() because the bundled decimal.js
 *  build has no reciprocal(); Infinity flows through every step unchanged
 *  (1/Inf = 0, Inf +/- n = Inf), which is exactly the overflow answer. */
function sinhViaExp(x) {
    const e = x.abs().exp();          // Infinity is fine: 1/e becomes 0 below
    const r = e.minus(ONE.div(e)).div(2);
    return x.isNeg() ? r.neg() : r;
}

/** cosh for |x| > HYPER_VIA_EXP: (e^t + e^-t)/2 on t=|x|. */
function coshViaExp(x) {
    const e = x.abs().exp();
    return e.plus(ONE.div(e)).div(2);
}

/**
 * Apply one named unary function to X, pushing the result.
 * @param {string} name - 'sin' 'cos' 'tan' 'asin' 'acos' 'atan' 'sinh' 'cosh' 'tanh'
 *   'asinh' 'acosh' 'atanh' 'ln' 'log' 'log2' 'exp' 'pow10' 'pow2' 'pow3' 'pow2_base'
 *   'sqrt' 'cbrt' 'inv' 'fact' 'ifact' 'gamma' 'invGamma' 'abs' 'sign' 'int'
 *   'frac' 'round' 'floor' 'ceil' 'sec' 'csc' 'cot'
 */
function unaryFunc(name) {
    return attempt(() => {
        if (STACK.length < 1) throw new Refused('Stack empty');
        const a = popSetLastX();
        let result = new Decimal(0);
        // decimal.js propagates +/-Infinity and NaN as VALUES the way Math did, so
        // overflow normally just displays 'Infinity'. This catch is for the unexpected:
        // a malformed gamma() result must never leave X popped off the stack.
        try {
            	switch (name) {
            	    // The quarter-turn snap STAYS with the decimal engine, and lives on
            	    // the radian value in BOTH angle modes: trig computes through PI, and
            	    // PI is transcendental - at precision 40 sin(180 deg) still comes back
            	    // 1.69e-40, and rad-mode sin(pi) comes back 1.69e-40 for the same
            	    // reason (it IS pi's own cut-off tail). No finite representation makes
            	    // those exact, so the true values stay hard-coded here, asserted by
            	    // quarterTurn's exact-at-working-precision test after conversion.
            	    case 'sin': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);            // 0..3 if r is a multiple of pi/2
            		if (q !== null) { result = new Decimal([0, 1, 0, -1][q]); break; }
            		result = r.sin();
            		break;
            	    }
            	    case 'cos': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);
            		if (q !== null) { result = new Decimal([1, 0, -1, 0][q]); break; }
            		result = r.cos();
            		break;
            	    }
            	    case 'tan': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);
            		if (q !== null) {
            		    if (q % 2 === 1) {                 // odd quarter turn: 90, pi/2, ...
            			throw new Refused('Undefined');
            		    }
            		    result = new Decimal(0);             // even quarter turn: 0, pi, ...
            		    break;
            		}
            		result = r.tan();
            		break;
            	    }
            	    // Domain guards all stay: decimal.js answers out-of-domain
            	    // questions with a SILENT NaN value (sqrt(-4), ln(-1)) or an
            	    // Infinity value (1/0) instead of objecting - the guards are what
            	    // keep garbage off the stack now, just more essential than before.
            	    case 'asin':
            		if (a.abs().gt(1)) { throw new Refused("Domain error"); }
            		result = fromRadians(a.asin()); break;
            	    case 'acos':
            		if (a.abs().gt(1)) { throw new Refused("Domain error"); }
            		result = fromRadians(a.acos()); break;
            	    case 'atan': result = fromRadians(a.atan()); break;

            	    case 'ln': result = a.ln(); break;
            	    case 'log': result = a.log(10); break;
            	    // e^x - Inv on the ln key (the label is typographic; see funcButtons).
            	    case 'exp': result = a.exp(); break;
            	    case 'pow10': result = new Decimal(10).pow(a); break;
            	    // log base 2 - Fn on the log key. Exact for powers of two at any
            	    // size: log2(2^50) is exactly 50.
            	    case 'log2': result = a.log(2); break;
            	    // 2^x - Inv on the log key (inverse of log2, same pairing as ln/exp).
            	    case 'pow2_base': result = new Decimal(2).pow(a); break;
            	    case 'sqrt': 
            		if (a.lt(0)) { throw new Refused("Complex number"); }
            		result = a.sqrt(); 
            		break;
            	    // cbrt is defined for negatives: cbrt(-8) comes back exactly -2,
            	    // so only sqrt refuses on a negative radicand.
            	    case 'cbrt': 
            		result = a.cbrt(); break; // cube root
            	    // x² / x³ - Inv and Fn+Inv on the √x key. Plain integer powers,
            	    // exact for integers; Decimal's pow throws past its exponent
            	    // range, which the catch below turns into a refusal.
            	    case 'pow2': result = a.pow(2); break;
            	    case 'pow3': result = a.pow(3); break;
            	    case 'inv': 
            		if (a.isZero()) { throw new Refused("Div by zero"); }
            		result = new Decimal(1).div(a); 
            		break;
            	    // n! - the factorial, extended to every argument gamma accepts. A
            	    // non-negative INTEGER goes through the exact integer product below, so
            	    // 20! still keeps every digit; anything else (a fraction, or a negative
            	    // number off the poles) takes the extension x! = Γ(x+1) through the
            	    // high-precision Spouge engine below - at full register precision, so
            	    // 2.3! is right in every digit the register holds. The only refusal
            	    // left is where the function itself is undefined: a negative integer,
            	    // the pole of Γ(x+1).
            	    case 'fact':
            		if (a.isInteger() && a.gte(0)) {
            		    result = factorial(a.toNumber());   // exact product, x!
            		} else {
            		    if (a.lt(0) && a.isInteger()) {     // pole of Gamma(x+1)
            			throw new Refused("Factorial undefined for negative integers");
            		    }
            		    result = toWork(gamma(a.plus(1)));  // x! = Γ(x+1), rounded to register precision
            		}
            		break;
            	    // !x - the inverse factorial: "which number's factorial is this?". It
            	    // reuses the inverse gamma and takes 1 off the way back, because
            	    // n! = Γ(n+1) means n = invΓ(y) - 1 exactly. The raw solve stops at a
            	    // tolerance rather than at equality, so a candidate whole number is
            	    // tried back through the factorial and kept only if it reproduces the
            	    // input; see inverseFactorial().
            	    case 'ifact': {
            		const v = inverseFactorial(a);
            		// null is the one thing inverseFactorial returns when it has no answer:
            		// a y under the minimum of Γ, where no real n exists. Infinity is NOT
            		// that case - it comes back as Infinity, which lands on the stack and
            		// displays like every other overflow in this switch does (and !∞ = ∞ is
            		// true well enough not to need a guard of its own).
            		if (v === null) {
            		    throw new Refused('No real inverse factorial below ≈' + gammaCtx().min.toFixed(7));
            		}
            		result = v;
            		break;
            	    }
            	    // (no 'percent' case: % is handled by handlePercent, which needs the
            	    // whole stack to decide between percent-change and plain divide)
            	    // Hyperbolics: see HYPER_VIA_EXP above for why the large-argument
            	    // paths bypass decimal.js's series (it locks up), and
            	    // tanhSaturationPoint() for why huge tanh answers are exact.
            	    case 'sinh': result = a.abs().gt(HYPER_VIA_EXP) ? sinhViaExp(a) : a.sinh(); break;
            	    case 'cosh': result = a.abs().gt(HYPER_VIA_EXP) ? coshViaExp(a) : a.cosh(); break;
            	    case 'tanh': result = a.abs().gte(tanhSaturationPoint())
                	        ? (a.isNeg() ? new Decimal(-1) : new Decimal(1))
                	        : a.tanh(); break;
            	    case 'asinh': result = a.asinh(); break;

            	    // Inverse Hyperbolic Cosine
            	    case 'acosh':
            		if (a.lt(1)) { throw new Refused("Domain error: acosh requires x \u2265 1"); }
            		result = a.acosh(); break;

            	    // Inverse Hyperbolic Tangent
            	    case 'atanh':
            		if (a.abs().gte(1)) { throw new Refused("Domain error: atanh requires -1 < x < 1"); }
            		result = a.atanh(); break;

            	    // Gamma - reached via Fn on the ln key. Computed by the Spouge series
            	    // below at full working precision. Overflow -> Infinity, as everywhere
            	    // else here. (The key is Γ, so the key gives Γ: no offset - the +1
            	    // belongs to n!, and n! has its own key.)
            	    case 'gamma':
            		if (a.lt(0) && a.isInteger()) {
            		    throw new Refused("Gamma undefined for negative integers");
            		}
            		result = toWork(gamma(a));
            		break;

            	    // Inverse Gamma - Fn+Inv on the ln key. invΓ answers "for which x is
            	    // Γ(x) = a?", the exact inverse of the key above, and so its domain stops
            	    // at the minimum of Γ itself - 0.8856031944… at x = 1.4616321449…, where
            	    // the function turns around. Below that turn there is no real answer,
            	    // and above it two: Γ is U-shaped between its poles at 0 and 1, so an
            	    // inverse has to name a branch. This one is the rising side,
            	    // x ≥ 1.4616…, where every whole factorial lives: invΓ(1) is 2
            	    // (Γ(2) = 1), not 1.
            	    case 'invGamma':
            		if (a.lt(gammaCtx().min)) {
            		    throw new Refused("Inverse Gamma undefined below ≈0.8856");
            		}
            		result = toWork(invGamma(a));
            		break;

            	    // ---- Functions-menu unary operations ----------------------
            	    // No key wears these; they live in Menu > Functions and run
            	    // through this same switch, so a refusal, Lst X and the X-pop
            	    // behave exactly as they do for every keyed function.
            	    // |x| - distance from zero, sign stripped.
            	    case 'abs': result = a.abs(); break;
            	    // sign x - the three-valued sign: -1, 0 or 1 (the HP 41C's SIGN).
            	    case 'sign': result = new Decimal(a.gt(0) ? 1 : (a.lt(0) ? -1 : 0)); break;
            	    // int x - the integer part, TOWARD ZERO (truncation): int(-2.7) is
            	    // -2, not -3. floor/ceil below are the pair that goes by size.
            	    case 'int': result = a.trunc(); break;
            	    // f/x - the fractional part, x minus its integer part, sign
            	    // following x exactly as the HP 41C's f/x did: f/x(-2.25) = -0.25.
            	    case 'frac': result = a.minus(a.trunc()); break;
            	    // round x - nearest whole number, halves away from zero
            	    // (decimal.js's default ROUND_HALF_UP): round(2.5) = 3, round(-2.5) = -3.
            	    case 'round': result = a.round(); break;
            	    // floor / ceil - the integers just below and just above, by size.
            	    case 'floor': result = a.floor(); break;
            	    case 'ceil': result = a.ceil(); break;
            	    // sec / csc / cot - the reciprocal trig functions, in the live angle
            	    // mode like every other trig result. The quarter-turn snap comes first
            	    // for the same reason tan has it: exact poles and exact zeros at the
            	    // multiples of 90° (or π/2) instead of a huge-but-finite decimal.
            	    case 'sec': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);
            		if (q !== null) {
            			if (q % 2 === 1) throw new Refused('Undefined');  // cos = 0
            			result = new Decimal(q === 0 ? 1 : -1);           // cos = ±1
            			break;
            		}
            		result = ONE.div(r.cos());
            		break;
            	    }
            	    case 'csc': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);
            		if (q !== null) {
            			if (q % 2 === 0) throw new Refused('Undefined');  // sin = 0
            			result = new Decimal(q === 1 ? 1 : -1);           // sin = ±1
            			break;
            		}
            		result = ONE.div(r.sin());
            		break;
            	    }
            	    case 'cot': {
            		const r = toRadians(a);
            		const q = quarterTurn(r);
            		if (q !== null) {
            			if (q % 2 === 0) throw new Refused('Undefined');  // sin = 0
            			result = new Decimal(0);                          // cos = 0
            			break;
            		}
            		result = ONE.div(r.tan());
            		break;
            	    }
            	}
        } catch (e) {
            if (e instanceof Refused) throw e;
            restore(a);              // put X back: a failed op consumes nothing
            throw new Refused('Overflow');
        }
        STACK.push(snapResult(result));
    });
}

/**
 * Apply one named two-operand function - the Functions menu's binary half.
 * Operands come off the stack in spoken order (Y was said first, X sits on
 * top), the same mapping arithmetic uses, and Lst X follows X exactly as it
 * does for every binary op. Like unaryFunc it is total: a refusal leaves the
 * stack untouched and returns { ok: false, error }.
 * @param {string} name - 'atan2' 'hypot' 'mod' 'gcd' 'lcm' 'npr' 'ncr'
 */
function func2(name) {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const b = STACK.pop();          // X - said last
        const a = STACK.pop();          // Y - said first
        let result;
        try {
            	switch (name) {
            	    // atan2(y, x) - the angle of the point (x = X, y = Y), in
            	    // radians first and through the same angle-mode conversion
            	    // every inverse-trig result takes. decimal.js has no atan2,
            	    // so the quadrant logic is built here from atan, which it
            	    // does have - full working precision throughout, no doubles:
            	    //   x > 0:        2 atan( y / (r + x) ),  r = hypot(x, y)
            	    //   x < 0, y ≥ 0: atan(y/x) + π
            	    //   x < 0, y < 0: atan(y/x) − π
            	    //   x = 0:        ±π/2 by the sign of y (0,0 answers 0)
            	    case 'atan2': {
            	        if (b.isZero() && a.isZero()) { result = new Decimal(0); break; }
            	        let rad;
            	        if (b.gt(0)) {
            	            const r = a.pow(2).plus(b.pow(2)).sqrt();
            	            rad = new Decimal(2).times(a.div(r.plus(b)).atan());
            	        } else if (b.lt(0)) {
            	            rad = a.div(b).atan().plus(a.isNeg() ? PI_D.neg() : PI_D);
            	        } else {
            	            rad = a.gt(0) ? PI_D.div(2) : PI_D.div(-2);
            	        }
            	        result = fromRadians(rad);
            	        break;
            	    }
            	    // hypot(x, y) - the length of the vector, √(x² + y²).
            	    case 'hypot': result = a.pow(2).plus(b.pow(2)).sqrt(); break;
            	    // mod(x, y) - the floored modulo: the result takes the sign
            	    // of the DIVISOR (X), the convention a calculator's MOD key
            	    // uses. decimal.js's .mod() is the remainder (sign of the
            	    // dividend), so one adjustment fixes the sign.
            	    case 'mod': {
            	        if (b.isZero()) { restore(a, b); throw new Refused('Mod by zero'); }
            	        result = a.mod(b);
            	        if (b.isNeg() ? result.isPos() : result.isNeg()) result = result.plus(b);
            	        break;
            	    }
            	    // gcd / lcm - greatest common divisor and least common
            	    // multiple, by Euclid. Whole numbers only: a fraction has no
            	    // gcd in this sense, and answering a truncated one would be
            	    // a lie dressed as an answer.
            	    case 'gcd': {
            	        if (!a.isInteger() || !b.isInteger()) { restore(a, b); throw new Refused('Not an integer'); }
            	        let x = a.abs(), y = b.abs();
            	        while (!y.isZero()) { const t = x.mod(y); x = y; y = t; }
            	        result = x;
            	        break;
            	    }
            	    case 'lcm': {
            	        if (!a.isInteger() || !b.isInteger()) { restore(a, b); throw new Refused('Not an integer'); }
            	        if (a.isZero() || b.isZero()) { result = new Decimal(0); break; }
            	        let x = a.abs(), y = b.abs();
            	        while (!y.isZero()) { const t = x.mod(y); x = y; y = t; }
            	        result = a.abs().div(x).times(b.abs());
            	        break;
            	    }
            	    // nPr / nCr - "n P r" and "n C r": spoken order puts n in Y
            	    // and r on top. Exact integer arithmetic throughout - the
            	    // falling product for nPr, the same product walked over r!
            	    // for nCr - so 52 C 5 comes back as exactly 2598960, never
            	    // as a rounded float. The walk keeps every intermediate a
            	    // whole number (it is C(n−r+i, i) at each step), and a count
            	    // past a million is refused rather than left to grind.
            	    case 'npr':
            	    case 'ncr': {
            	        if (!a.isInteger() || !b.isInteger()) { restore(a, b); throw new Refused('Not an integer'); }
            	        if (a.lt(0) || b.lt(0) || b.gt(a)) { restore(a, b); throw new Refused('Domain error'); }
            	        if (a.gt(1e6)) { restore(a, b); throw new Refused('Too large'); }
            	        const n = a.toNumber(), r = b.toNumber();
            	        let p = new Decimal(1);
            	        for (let i = 1; i <= r; i++) {
            	            p = p.times(n - r + i);
            	            if (name === 'ncr') p = p.div(i);
            	        }
            	        result = p;
            	        break;
            	    }
            	    default: throw new Refused('Unknown function: ' + name);
            	}
        } catch (e) {
            if (e instanceof Refused) throw e;
            restore(a, b);              // put both operands back
            throw new Refused('Overflow');
        }
        LASTX = b;
        STACK.push(snapResult(result));
    });
}

/**
 * RAN# - push one uniform pseudo-random value in [0,1), a digit per place at
 * the internal precision. The stack keeps every level it had: RAN# pushes, it
 * does not consume X. Math.random drives the digits - exact at the register
 * width and free of any correlation with the stack - which also means this is
 * no good for anything that needs real randomness (cryptography, shuffles you
 * must not lose). Every call is independent; there is no seed to set.
 */
function ran() {
    return attempt(() => {
        let digits = '';
        for (let i = 0; i < WORK_PRECISION; i++) digits += Math.floor(Math.random() * 10);
        STACK.push(new Decimal('0.' + digits));
    });
}
/**
 * Push a value typed as text - what ENTER does with the entry line.
 *
 * Parsing only, never snapping: what was typed lands exactly as entered. A number
 * longer than the register is rounded to its width, which is what a fixed-width
 * hardware register physically does when you type past it - plain half-even rounding,
 * not the cascade repair snapResult applies to computed results. Input that fits is
 * untouched.
 *
 * @param {string} text an entry line; the host has already trimmed editing tokens
 * @return {{ok: true}|{ok: false, error: string}} malformed input refuses, changing nothing
 */
function enter(text) {
    let v;
    try { v = new Decimal(text); } catch (e) { return { ok: false, error: 'Invalid number' }; }
    if (v.isNaN()) return { ok: false, error: 'Invalid number' };
    STACK.push(v.sd() > WORK_PRECISION ? v.toSignificantDigits(WORK_PRECISION) : v);
    return { ok: true };
}
// --- HOST INTERFACE -----------------------------------------------------
// The engine is a plain script, not a module: file:// cannot fetch a sibling file
// by any other means. So it publishes one global namespace and lets itself be
// require()d where that exists - both from the same code, with no build step.

// Build the constant library now that everything it derives from exists; a host
// changing the precision rebuilds it through setPrecision().
rebuildConsts();

/**
 * @namespace RPN.Engine
 * Numeric core of PocketRPN: the register stack, its operations, the constant
 * library, and the display formatter. No DOM, no storage, no timers.
 */
const Engine = {
    // configuration
    getPrecision, setPrecision,
    getDisplayDigits, setDisplayDigits,
    setSciCutoffs, setFitChars,
    setNotation, setFractionView,
    setAngleMode, getAngleMode,
    warmGamma,
    piText,
    // stack state
    depth, levels, stackRef: () => STACK,
    push, pop, clearStack,
    getLastX, setLastX,
    // operations - each returns { ok: true } or { ok: false, error }
    enter, negate, percent, percentInv, percentChange,
    binaryOp, unaryFunc, func2, ran, root, logBase,
    dup, over, swap, rollDown, rollUp, rotDown, rotUp,
    drop, nip, tuck, nPick, nDrop, nRollDown, nRollUp, pushDepth,
    // registers: ten keyed slots plus the extended ones SSTO/SRCL address by number
    KEYED_REGISTERS: 10,
    regGet, regSet, clearEveryRegister, clearKeyedRegisters, regNumberFromStack,
    extRegEntries, rowText,
    // constants
    constant, constantText, constPreview, rebuildConsts,
    // formatting
    fmtDisplay, snapResult, preview,
    // escape hatches for hosts that want the numbers themselves
    Decimal, Refused,
};

/** Characters one display row can hold at the current type size; Infinity = no limit. */
function setFitChars(n) {
    FIT_CHARS = (n === Infinity || n > 0) ? n : Infinity;
}
let FIT_CHARS = Infinity;

/** Precompute the Spouge coefficients at the live precision so the first
 *  gamma-family key press does not pay for the series. Idempotent: gammaCtx()
 *  caches, and setPrecision() drops that cache when the width changes. */
function warmGamma() { gammaCtx(); }

/** Push a Decimal, plain number, or numeric string (rounded to the register width). */
function push(v) {
    let d = (v instanceof Decimal) ? v : new Decimal(v);
    if (d.sd() > WORK_PRECISION) d = d.toSignificantDigits(WORK_PRECISION);
    STACK.push(d);
    return d;
}
/** Pop X, or null on an empty stack. */
function pop() { return STACK.length ? STACK.pop() : null; }
/**
 * Empty the register stack. Registers survive, as they do under AC.
 * Empties IN PLACE: hosts hold stackRef() as a live view, and swapping in a
 * new array would silently detach every one of them.
 */
function clearStack() { STACK.length = 0; LASTX = null; }
/** The value that was in X before the last calculation, or null. */
function getLastX() { return LASTX; }

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
if (typeof window !== 'undefined') {
    window.RPN = (typeof window.RPN === 'object' && window.RPN) ? window.RPN : {};
    window.RPN.Engine = Engine;
}
