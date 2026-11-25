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
//
// In the browser this is the Palice kernel's dataStack seen through PalHost's
// facade (merge plan section 3): Decimals live in TYPE_DECIMAL heap slots and
// the calculator shares ONE stack with the scripting engine. The facade speaks
// the whole array surface used below - push/pop/splice/slice/map/length and
// bracket access included - so no call site here changes shape. Under Node, or
// if the kernel is absent, the stack stays the plain Decimal array it always
// was.
let STACK = [];
if (typeof PalHost !== 'undefined' && PalHost.makeEngineStack) {
    try {
        STACK = PalHost.makeEngineStack(PalHost.mainState());
    } catch (e) {
        // Kernel absent or broken: the plain array keeps the bed alive.
    }
}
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
// Optional hook the HOST sets to re-copy the constant library into an external
// store (the Palice calculator dict, pos1) after the precision changes. The
// engine's CONST_VALS cache is rebuilt by rebuildConsts(), but the dict holds
// INDEPENDENT Decimals parsed from text at the old precision - stale until the
// host re-copies them. The engine stays ignorant of the kernel; the host owns
// the re-copy. Set once at boot (see PalHost.setupScriptDicts).
let onPrecisionChange = null;
function setPrecisionChangeHook(fn) { onPrecisionChange = fn; }

function setPrecision(p) {
    WORK_PRECISION = Math.max(8, Math.min(64, p | 0));
    applyPrecision();
    PI_D = new Decimal(-1).acos();
    E_D = new Decimal(1).exp();
    rebuildConsts();
    GAMMA_CTX = null;      // Spouge coefficients belong to the previous precision
    if (onPrecisionChange) { try { onPrecisionChange(); } catch (e) { /* a host hook must never break the precision change */ } }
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

/** Every constant id in the library, in the library's own order. The host's
 *  boot loop iterates this to bind each constant into the script dialect. */
function constantIds() { return Object.keys(CONST_VALS); }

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
// Three kinds:
//   derived - computed by the engine (pi = acos(-1), e = exp(1)); PI_D/E_D
//             above ARE these.
//   data    - a defined-or-measured number stored as a string at full
//             precision and rounded down to the working precision on
//             rebuild. Rounding must go through toSignificantDigits():
//             new Decimal(str) keeps EVERY digit regardless of
//             Decimal.precision.
//   series  - iterative (Euler-Mascheroni gamma is the only candidate).
//             Rebuild is eager (~0.6 ms at 64 digits) and lives in
//             applyPrefs(); menu previews need values the moment a screen
//             renders.
// ------------------------------------------------------------------
// Exact by definition in the post-2019 SI. Two Physics entries are DERIVED
// from them (hbar = h/2pi, sigma = 2*pi^5*k^4 / (15*h^3*c^2)): exact inputs
// make exact outputs.
const SI_EXACT = {
    c: '299792458',           // speed of light in vacuum, m/s
    h: '6.62607015e-34',      // Planck constant, J s
    k: '1.380649e-23',        // Boltzmann constant, J/K
    qe: '1.602176634e-19',    // elementary charge, C
    na: '6.02214076e23',      // Avogadro constant, 1/mol
};

// Exact conventions outside SI (1959 International Yard and Pound
// Agreement; the 1956 IT calorie). Defined numbers, not measurements.
const CONV_EXACT = {
    ft_m:   '0.3048',         // international foot, m
    lb_kg:  '0.45359237',     // avoirdupois pound, kg
    cal_it: '4.1868',         // International Table calorie, J
    nmi_m:  '1852',           // international nautical mile, m (agreed 1929)
    au_m:   '149597870700',   // astronomical unit, m (IAU 2012, exact)
};

const CONST_DATA = {
    // Euler-Mascheroni gamma: stored rather than derived (no closed form).
    // 75 digits held; the internal-digits pref caps at 64.
    gamma: '0.577215664901532860606512090082402431042159335939923598805767234884867726778',

    // Measured constants: stored to exactly the digits CODATA 2022
    // publishes, no more. The published uncertainty travels in each entry's
    // 'src' line. decimal.js drops a trailing zero (6.67430e-11 ->
    // 6.6743e-11): numerically identical; do not pad the string, since
    // toSignificantDigits would then invent a digit.
    G_newton: '6.67430e-11',         // m^3 kg^-1 s^-2,  CODATA 2022  6.67430(15)
    m_e:      '9.1093837139e-31',    // kg,              CODATA 2022  9.1093837139(28)
    m_p:      '1.67262192595e-27',   // kg,              CODATA 2022  1.67262192595(52)

    // Electromagnetism. Stored rather than derived (opposite of hbar/sigma):
    // each equals a formula in alpha, and alpha is MEASURED - deriving from
    // CODATA's 11-digit alpha lands off its own published figures because
    // CODATA rounds from a higher-precision alpha. Alpha is stored too, as
    // the uncertain quantity the group hangs on.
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
    // Conversions: each row inserts the exact factor converting one named
    // unit into its target (the label spells the pair out, cm/in).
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
    // psi's inch-squared is the one exact ratio that does NOT terminate.
    // Deriving at working+2 fills every digit of the internal-digits
    // setting, which no stored string could do.
    Decimal.set({ precision: WORK_PRECISION + 2 });
    CONST_VALS.psi_kPa = LB_E.times(GN_E).div(FT_E.div(12).pow(2)).div(1000); // lbf/in^2 -> kPa
    // Time: all exact by definition, deriving from the SI second (which
    // gets no row of its own). The Julian year is the astronomy convention
    // (exactly 365.25 days).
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
// Cancelling round-trips leave exactly these patterns (1/3*3 -> pure nines,
// ln(e^5) -> pure zeros, power/root paths -> nines-with-junk). A run this
// long cannot come from typing, and ENTER never snaps, so no entered value
// can be eaten. Removing the residue at the source makes (1/3*3)-1 exactly 0.
let SNAP_RUN_MIN = 20;          // half the working precision (applyPrefs)
function snapResult(v) {
    if (v.isNaN() || v.isZero() || !v.isFinite()) return v;
    const sc = sigChars(v), m = sc.m, P = WORK_PRECISION;
    let run = 0;                                    // trailing nines
    for (let i = P - 1; i > 0 && m[i] === '9'; i--) run++;
    // One junk digit at the very tail is don't-care (cbrt(7)^3 comes back
    // one half-ULP low: 6.99..95). Count again from P-2; a run reaching
    // SNAP_RUN_MIN there carries, junk digit riding on the end.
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
 * The display decision at ONE significant-digit count, split out so
 * fmtDisplay's fit loop can re-decide from scratch at each precision.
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
    // Mantissa text trims the zeros rounding left, exactly as sciText does.
    // m is M * 10^k with M in [1,10), so its integer part takes k+1 places:
    // use the shift k, NOT the exponent value E (= e-k) - E silently drops
    // every fractional digit whenever E >= sig.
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
 * A row holds a certain NUMBER of characters (monospace) - set that with
 * setFitChars(). Nothing ellipsizes: the number is written shorter instead
 * (fewer significant digits), so the formatter reduces and re-measures.
 */
// The display text for a non-Decimal heap-object marker ({__heapObj, idx,
// type}). The kernel's facade owns the labelling (it knows the heap); when the
// kernel is absent the marker still carries enough to name its type.
function heapObjectText(v) {
    if (typeof PalHost !== 'undefined' && PalHost.heapObjectLabel) {
        try {
            const st = PalHost.mainState();
            return PalHost.heapObjectLabel(st.vm.heap, v.idx, v.type);
        } catch (e) { /* fall through to the bare tag */ }
    }
    return '<heap @' + v.idx + '>';
}

function fmtDisplay(v, uncapped) {
    // A non-Decimal heap object (a script code block, array, dict or quote) rides
    // the stack as a marker the kernel's facade hands us. There is no numeric
    // form for it, so the row shows its type label - the same tag the kernel's
    // own stack reader paints.
    if (v && v.__heapObj) return heapObjectText(v);
    if (!(v instanceof Decimal)) v = new Decimal(v);   // never trust a stray primitive
    if (v.isNaN()) return 'NaN';
    if (!v.isFinite()) return v.isNegative() ? '-Infinity' : 'Infinity';

    // A value carrying a word user type (Phase 4) renders at its OWN width and
    // signedness, because the tag travels with the data: stamping w32 on a value
    // means it reads as a 32-bit word even while the bed sits elsewhere. The base
    // is the machine's live one when the programmer bed is on (so a tagged word
    // still spells in hex/oct/bin/ip as chosen), else decimal. An ineligible
    // value (not a whole number the tag's word holds) falls through to the plain
    // decimal path below, the same fallback progText uses.
    // The carousel's Override state ("O") suppresses every tag: the whole stack
    // reads in the bed's current view whatever any value was stamped with. The
    // tags themselves are untouched - lift the override and each reads at its own
    // type again. Independent of the value's own tag logic below.
    const wt = (v.__ut && !DISPLAY_TYPE_OVERRIDE) ? wordTypeDecode(v.__ut) : null;
    if (wt) {
        // The tag's base field is a three-way switch (Phase 4b, owner decision):
        //   null (field 0)  -> untyped: defer to the bed's base entirely.
        //   'dec' (forced)  -> FORCE decimal and IGNORE width and signed: render
        //                      the value as a plain full-precision Decimal, no
        //                      word wrap, no two's-complement reinterpretation.
        //                      "show me this number as it is" - a w32 tag must not
        //                      suddenly wrap it or read it as a signed word.
        //   hex/oct/bin/ip  -> FORCE that base and USE width and signed: the value
        //                      is a word of that width, shown in that base.
        if (wt.base === null) {
            // untyped: follow the bed - or the line's decimal override when one
            // is set (CMD/alpha), so an untagged word still reads decimal there
            const bedBase = effectiveBase();
            const wtxt = wordText(v, bedBase, wt.width, wt.signed, PROG_NEG_FORM);
            if (wtxt !== null) return wtxt;
        } else if (wt.base === 'dec') {
            // forced decimal: IGNORE width and signed, and skip the bed's base
            // entirely - render the value as a plain full-precision Decimal, no
            // word wrap, no two's-complement reinterpretation, no hex/IP spelling.
            // "show me this number as it is." This must NOT fall through to the
            // progText bed-base path below (that would re-render it in the bed's
            // base, defeating the force), so the decimal form is returned here.
            // The plain decimal spelling is fmtDisplay's own fallback: the
            // significant-digit reduction and exponent rules, uncapped here.
            return fmtDecimal(v, uncapped);
        } else {
            // forced word base: use the tag's width and signedness
            const wtxt = wordText(v, wt.base, wt.width, wt.signed, PROG_NEG_FORM);
            if (wtxt !== null) return wtxt;
            // an ineligible forced-word value falls through to the plain decimal
            // path below (reads decimal).
        }
    }

    // The programmer base comes first: an eligible whole number is written in the
    // live base, WHOLE - the digit-reduction below never runs on it, because the
    // digits ARE the value. The host shrinks the type to fit instead of dropping
    // digits. An ineligible value returns null from progText and reads as decimal,
    // which is the same rule for a fraction and for a number too big for the word.
    // The bed's base, unless the line's decimal override is set (CMD/alpha):
    // then the effective base is 'dec', progText returns null, and the value
    // reads as a plain decimal. A settype-stamped value never reaches here -
    // its own base branch above already returned.
    if (PROG_ON) {
        const pt = progText(v, effectiveBase());
        if (pt !== null) return pt;
    }

    return fmtDecimal(v, uncapped);
}

/**
 * The plain decimal spelling of a value - no bed base, no word wrap, no sign
 * reinterpretation. This is fmtDisplay's own fallback path (fraction view, then
 * the significant-digit reduction), factored out so the forced-decimal user type
 * (Phase 4b) can return exactly this form without falling through to the bed's
 * base. "Show me this number as it is": full precision, the value's own digits.
 */
function fmtDecimal(v, uncapped) {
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
// Gamma machinery - Spouge's series evaluated with decimal.js at full
// register precision (a double-based gamma would stamp ~15 digits into
// everything it touched).
//
// Spouge's series, written for Gamma(w) with z = w - 1:
//
//   Gamma(z+1) = t^(z+1/2) * e^-t * [ c0 + SUM_{k=1..A-1} ck/(z+k) ]
//   t = z + A,   c0 = sqrt(2*PI),
//   ck = (-1)^(k-1) * (A-k)^(k-1/2) * e^(A-k) / (k-1)!
//
// The coefficients are exact (computed, not fitted) and rebuilt once per
// working precision. Tier numbers measured on the series itself:
//
//   A=30: truncation ~2e-31, alternating-sum cancellation ~1e15
//   A=45: truncation ~3e-47, cancellation ~1e23
//   A=72: truncation ~1e-75, cancellation ~9e37
//
// The tier rule picks the smallest A whose truncation error clears the
// working precision by about five digits; the guard digits absorb the
// cancellation. (Series error falls off like e^-A: A ~ 2.3 * digits.)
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
    // Gamma's turning point: the zero of psi, bisection-solved. The
    // double-precision digamma locates it far below anything compared
    // against min; gammaD then supplies the min itself at full precision.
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

// digamma / trigamma stay double-precision ON PURPOSE: they locate
// Gamma's minimum and seed/denominator the Newton solve below, whose
// bracket decides the final digits at full HP. Asymptotic series: lift by
// recurrence to x >= 50 (the truncation is machine-small there), then
// Bernoulli terms.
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
// Inverse Gamma: the rising branch, x >= minX. Bracket first (doubling);
// every Newton step is checked against it and bisects when it leaves.
// The solve runs on the LOG of Gamma (step = ln(g/y)/psi). Near the floor
// y is seeded from the quadratic form of Gamma about its minimum, or the
// flat turn degrades Newton to slow bisection. Stop test
// |g-y|/g <= 10^-P puts the answer within half an ulp of the register's
// rounding.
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

// Inverse factorial, !y: the n with x! = y. Built on invGamma, never
// around it - x! = Gamma(n+1), so n = invGamma(y) - 1.
//   a. an integer input wants an exact whole answer when one exists:
//      walk x! up to y and stop at or past it (5040 -> 7). It owns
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

// User functions: NAMED functions - a saved CMD line under a name the
// machine can speak. A name is a C-identifier shape - a letter or
// underscore first, then letters, digits and underscores - because the name
// IS the call: CMD types it as a word, ALG matches it before its '('. The
// engine owns the storage (the bridge for cmdRun/algEvaluate name
// resolution); app.js validates names and persists the pairs.
// Each entry carries the body (a CMD line) and an optional description -
// the prose label the '?' page shows, the twin of a built-in function's.
const userFns = new Map();          // name -> { body, desc }
function ufnGet(name) {
    const e = userFns.get(name);
    return e === undefined ? null : e.body;
}
function ufnDescGet(name) {
    const e = userFns.get(name);
    return e === undefined ? '' : e.desc;
}
// Optional hook the HOST sets to keep an external store (the Palice calculator
// dict) in step with the function registry. Called as onUfnChange(name, body):
// body null means deleted, a string means stored (the new body text). The engine
// stays ignorant of the Palice kernel; the host owns the dict sync. Set once at
// boot (see PalHost.setupScriptDicts / app.js).
let onUfnChange = null;
function setUfnChangeHook(fn) { onUfnChange = fn; }

// The runner a stored function's body goes through. The engine's own cmdRun
// speaks the calculator's token grammar; the Palice kernel's executor speaks a
// superset (quotes, code blocks, arrays, strings, comments, the dictionary
// words). A body saved from CMD is Palice source, so when the kernel is live the
// host installs its runner here and ufnRunBody uses it - the SAME executor the
// CMD line uses - instead of cmdRun, which would reject @name and { } as unknown
// tokens. Left null, ufnRunBody falls back to cmdRun (no kernel, or a body that
// is plain calculator tokens). The mode-frame / depth-cap / undo discipline stays
// in ufnRunBody either way; only the inner executor swaps.
let bodyRunner = null;
function setBodyRunner(fn) { bodyRunner = fn; }

function ufnSet(name, text, desc) {
    if (text === null || text === undefined || text === '') {
        userFns.delete(name);
        if (onUfnChange) { try { onUfnChange(name, null); } catch (e) { /* a host hook must never break the store */ } }
    } else {
        const body = String(text);
        userFns.set(name, {
            body: body,
            desc: (desc === null || desc === undefined) ? '' : String(desc),
        });
        if (onUfnChange) { try { onUfnChange(name, body); } catch (e) { /* a host hook must never break the store */ } }
    }
}
function ufnDelete(name) {
    userFns.delete(name);
    if (onUfnChange) { try { onUfnChange(name, null); } catch (e) { /* a host hook must never break the delete */ } }
}
function ufnEntries() {
    // [name, body, desc] triples, sorted by name - the shape persistence,
    // the bridge and the list all read.
    return Array.from(userFns.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, e]) => [name, e.body, e.desc]);
}
function clearUserFns() { userFns.clear(); }

/** The identifier rule a user function name must satisfy: a letter or
 *  underscore first, then letters, digits and underscores (the C function
 *  name's own shape). */
function ufnNameOk(name) {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
}

/** True when `name` is already spoken by the machine or taken by another
 *  user function: it would shadow a built-in word or constant, or collide
 *  with an existing name. Probed the way the parsers read - a CMD line that
 *  tokenizes to anything, or an ALG 'name(' that tokenizes to anything,
 *  means the name is taken. (The user-function tables themselves are NOT
 *  probed - they are the thing being consulted at run time.) */
function ufnNameTaken(name) {
    if (userFns.has(name)) return true;
    if (cmdTokenize(name).ok) return true;
    if (algTokenize(name + '(').ok) return true;
    return false;
}

// The depth guard: a body may itself call named functions, so a chain of
// calls cannot run away - past the cap the call is refused.
let execDepth = 0;
const EXEC_MAX_DEPTH = 10;

/**
 * Run one stored BODY against the live stack inside a mode frame: entering
 * the OUTERMOST body snapshots the machine's {width, signedness, angle};
 * leaving it - success, refusal or error - pops the frame and applies it
 * back, so a function's mode settings live and die with its call. Nested
 * bodies push no frame of their own (execDepth is the guard), and the
 * depth cap refuses a runaway chain before the frame is taken. Atomic on
 * the stack the way cmdRun is; the mode frame is the machine's own
 * atomicity story for settings.
 */
function ufnRunBody(body) {
    return attempt(() => {
        if (execDepth >= EXEC_MAX_DEPTH) throw new Refused('Function nesting too deep');
        execDepth++;
        // The outermost frame carries two saves: the mode frame (width,
        // signedness, angle) and the undo recording. A macro is ONE undo step -
        // the host marks the call as a whole - so its instructions must not each
        // file a snapshot of their own. Recording stays off for the whole body,
        // success or refusal alike; the counter keeps a nested call (or a
        // self-test driving the bed) from re-enabling it on the inner exit.
        if (execDepth === 1) { modeFramePush(); suspendSnapshots(); }
        try {
            // The host's runner when one is installed (the Palice kernel's
            // executor, the same one the CMD line runs), else the engine's own.
            const r = (bodyRunner || cmdRun)(body);
            if (!r.ok) throw new Refused(r.error);
        } finally {
            execDepth--;
            if (execDepth === 0) { modeFramePop(); resumeSnapshots(); }
        }
    });
}

/** Run a named user function's body against the live stack, atomically and
 *  with the machine's own refusal wording. */
function ufnRun(name) {
    const body = ufnGet(name);
    if (body === null) return { ok: false, error: 'Function not found' };
    return ufnRunBody(body);
}

// Registers OUTSIDE the ten keyed slots, for SSTO/SRCL, which can name any
// integer (42, -1, 100). A Map: the keys are sparse and negative.
// Access everything through regGet/regSet/clearEveryRegister so the keyed
// slots and this map behave as one register space.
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
// Row text for the register browser; reuses constPreview's truncation.
function regRowText(v) {
    try { return constPreview(v); } catch (e) { return String(v); }
}

// Wipes keyed AND extended registers alike - "every register on the device".
// Callers: Menu > Registers > Clear all and Reset-all-storage. The keypad's
// ⌫ in clear mode empties the ten keyed slots only (clearKeyedRegisters).
function clearEveryRegister() {
    for (let i = 0; i < registers.length; i++) registers[i] = null;
    extRegs.clear();
}
function regNumberFromStack(v) {
    // Validate a candidate register number; null if it cannot name one.
    // Must be the Decimal isInteger() method (Number.isInteger() is always
    // false for a Decimal).
    if (!v.isInteger()) return null;
    // Safe-integer bound: past MAX_SAFE_INTEGER two distinct values can
    // collapse to one JS number and silently share a register.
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
    if (v && v.__heapObj) return heapObjectText(v);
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
function levels() {
    // A non-Decimal heap object reads as its type label, not '[object Object]':
    // the marker has no numeric toString, so it goes through the same display
    // text the row formatter uses.
    return STACK.map(v => (v && v.__heapObj) ? heapObjectText(v) : v.toString());
}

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

/** % - the remainder of pos 1 divided by pos 0 (entry order: "7 3 %" is 1),
 *  floored modulo through the engine's one definition, func2('mod'): the
 *  remainder takes the sign of the divisor, mod(-7, 3) = 2, mod(7, -3) = -2,
 *  and a zero divisor refuses. The RPN % key, the ALG binary '%' and the CMD
 *  line's '%' all run through it, so the three entry modes cannot disagree. */
function modArith(a, b) { return func2Arith('mod', a, b); }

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

/** %Δ - (new - base) / base * 100, unsnapped: the one definition of the
 *  percent-change operation. The RPN %Δ key and the pctChg function (ALG
 *  infix, CMD postfix) both run through it; the callers snap. a = base,
 *  b = new value. */
function pctChgArith(a, b) {
    if (a.isZero()) throw new Refused('Percent of zero');
    return b.minus(a).div(a).times(100);
}

/** Fn %: percent change from X to Y, as a percentage. */
function percentChange() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Need two values');   // a change needs two
        const y = STACK.pop();   // new value
        const x = STACK.pop();   // base value
        let result;
        try { result = pctChgArith(x, y); }
        catch (e) { restore(x, y); throw e; }   // refusal: hand both operands back
        LASTX = y;               // HP rule: what was in X before the op
        STACK.push(snapResult(result));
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
/**
 * The arithmetic operators, one place. Both callers own their own stack and
 * lastX discipline; this is pure math with the refusal wording, so an ALG
 * expression and the RPN operator keys can never drift apart.
 * @param {string} name one of '+', '-', '*', '/', '^', 'pct'
 * @param {Decimal} a left operand @param {Decimal} b right operand
 * @return {Decimal} the snapped result
 */
function binArith(name, a, b) {
    switch (name) {
        case '+': return snapResult(a.plus(b));
        case '-': return snapResult(a.minus(b));
        case '*': return snapResult(a.times(b));
        case '/':
            // Guard BEFORE dividing: decimal.js hands out an Infinity value for
            // 1/0 rather than objecting, and that would sit on the stack poisoning
            // later steps.
            if (b.isZero()) throw new Refused('Div by zero');
            return snapResult(a.div(b));
        case '^':
            // A negative base with a fractional exponent gives NaN (no guard).
            try { return snapResult(a.pow(b)); }
            catch (e) { throw new Refused('Overflow'); }
        case 'pct':
            // The remainder of the left operand over the right (7 % 3 = 1):
            // the engine's one modulo definition, func2's mod, so the ALG
            // line, the CMD line and the RPN % key cannot drift apart.
            return snapResult(func2Arith('mod', a, b));
        default: throw new Refused('Unknown operator: ' + name);
    }
}

function binaryOp(operator) {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const b = STACK.pop();
        const a = STACK.pop();
        let result;
        try {
            // Word arithmetic: both operands must be whole numbers, division
            // truncates toward zero, and the result is reduced into the word -
            // wrapping with the overflow flag set is the whole arithmetic story,
            // because 2's complement needs no special case for a negative.
            // The gate is the word state, not the bed: w8 on the scientific
            // bed gets it, w0 on the bed does not.
            if (WORD_ON) {
                progArithGuard(a, b);
                result = operator === '/' ? progTruncDiv(a, b) : binArith(operator, a, b);
                result = progWrap(result);
            } else {
                result = binArith(operator, a, b);
            }
        }
        catch (e) { restore(a, b); throw e; }   // refusal: hand both operands back
        LASTX = b;
        STACK.push(result);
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
            // snapResult carries the trailing nines of the 40-digit fractional
            // power (8 ENTER 3 root lands on exactly 2).
            STACK.push(snapResult(rad.pow(new Decimal(1).div(deg))));
        } catch (e) { restore(deg, rad); throw new Refused('Overflow'); }
    });
}

/**
 * log of arg to the base - shared by the RPN key and ALG expressions so
 * the domain guards can never disagree between entry modes.
 * @param {Decimal} base @param {Decimal} arg
 * @return {Decimal} the snapped result
 */
function logBaseArith(base, arg) {
    if (base.lte(0) || arg.lte(0))
        throw new Refused('Domain error: log needs positive values');
    if (base.minus(1).abs().lt('1e-12'))
        throw new Refused('Log base 1 undefined');
    try { return snapResult(arg.ln().div(base.ln())); }
    catch (e) { throw new Refused('Overflow'); }
}

function logBase() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const base = STACK.pop();   // top = y, the base (entered second)
        const arg  = STACK.pop();   // below = x, the argument (entered first)
        let result;
        try { result = logBaseArith(base, arg); }
        catch (e) { restore(arg, base); throw e; }   // refusal: hand both back
        LASTX = base;
        STACK.push(result);
    });
}

// --- angle mode ----------------------------------------------------------
// Only the trig functions and their inverses care. Conversion happens at the
// call site; exact quarter-turn values are asserted on the RADIAN value
// (see quarterTurn) rather than computed, since pi is transcendental.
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
 * The test is exactness AT WORKING PRECISION, not literal equality:
 * r/(pi/2) must land on an integer within a few ULP of the register - the
 * window degree conversion (d*pi/180, two half-ULP roundings) leaves
 * behind, and no typed approximation enters it. Mode-agnostic: degrees are
 * converted before the question is asked.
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
 * series whose terms keep growing until k ~ x - effectively never
 * finishing for large |x|. decimal.js's own exp() does not: linear work,
 * correct overflow to Infinity. So above HYPER_VIA_EXP, sinh/cosh are
 * built from exp (no cancellation near the threshold: the e^-t term is 26+
 * orders below e^t at t=30). Below it the built-ins stay: they are
 * accurate near zero, where a raw exp form would cancel.
 *
 * tanh returns +-1 once |x| passes its saturation point - the correctly
 * rounded answer for P significant digits once e^2x > 4 x 10^(P-1), i.e.
 *      x > ln(4)/2 + (P-1) ln(10)/2  ~=  1.15 P - 0.36
 * (P=40 -> x > 45.6). Negatives saturate to -1 (odd function); Infinity
 * saturates; NaN falls through to the built-in.
 * ---------------------------------------------------------------------- */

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
        let result;
        try {
            result = unArith(name, a);
            // Word arithmetic reduces a unary result too, so a key that still
            // produces a fraction (or a number past the width) cannot leave the
            // stack holding something the bit operations would have to refuse.
            if (WORD_ON) result = progWrap(result);
        }
        catch (e) { restore(a); throw e; }     // refusal: put X back, nothing consumed
        STACK.push(result);
    });
}

/**
 * Every named unary operation, one place. Pure math with refusal wording:
 * ALG expressions and the function keys run through this same code, so a
 * domain guard, an angle-mode conversion or a quarter-turn snap can never
 * disagree between the two entry modes. Callers own the stack; this owns
 * the value.
 * @param {string} name @param {Decimal} a
 * @return {Decimal} the snapped result
 */
function unArith(name, a) {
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
            	    // x! - the factorial, extended to every argument gamma accepts. A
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
            	    // x! = Γ(n+1) means n = invΓ(y) - 1 exactly. The raw solve stops at a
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
            	    // belongs to x!, and x! has its own key.)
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
            	    // ---- the mode-relative angle converters ----------------------
            	    // Each answers to userAngleMode(): the outermost function frame's
            	    // angle when a body is running, the live mode otherwise. to_ converts the value
            	    // FROM the user's unit INTO radians/degrees; from_ converts an incoming
            	    // radians/degrees value INTO the user's unit. When the two units are the
            	    // same the conversion is the identity - the value passes through untouched
            	    // - so a macro can name both directions without knowing which mode the
            	    // machine is in.
            	    case 'to_rad':
            	    	result = userAngleMode() === 'deg' ? a.times(PI_D).div(180) : a;
            	    	break;
            	    case 'from_rad':
            	    	result = userAngleMode() === 'deg' ? a.times(180).div(PI_D) : a;
            	    	break;
            	    case 'to_deg':
            	    	result = userAngleMode() === 'rad' ? a.times(180).div(PI_D) : a;
            	    	break;
            	    case 'from_deg':
            	    	result = userAngleMode() === 'rad' ? a.times(PI_D).div(180) : a;
            	    	break;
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
            throw new Refused('Overflow');     // a malformed result consumes nothing
        }
        return snapResult(result);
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
        try { result = func2Arith(name, a, b); }
        catch (e) { restore(a, b); throw e; }   // refusal: hand both operands back
        LASTX = b;
        STACK.push(result);
    });
}

/**
 * Every named two-operand function, one place. Pure math with refusal
 * wording; ALG expressions run through this same code. Callers own the
 * stack; this owns the values.
 * @param {string} name - 'atan2' 'hypot' 'mod' 'gcd' 'lcm' 'npr' 'ncr'
 * @param {Decimal} a first-spoken operand @param {Decimal} b second
 * @return {Decimal} the snapped result
 */
function func2Arith(name, a, b) {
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
            	        if (b.isZero()) throw new Refused('Mod by zero');
            	        result = a.mod(b);
            	        if (b.isNeg() ? result.isPos() : result.isNeg()) result = result.plus(b);
            	        break;
            	    }
            	    // gcd / lcm - greatest common divisor and least common
            	    // multiple, by Euclid. Whole numbers only: a fraction has no
            	    // gcd in this sense, and answering a truncated one would be
            	    // a lie dressed as an answer.
            	    case 'gcd': {
            	        if (!a.isInteger() || !b.isInteger()) throw new Refused('Not an integer');
            	        let x = a.abs(), y = b.abs();
            	        while (!y.isZero()) { const t = x.mod(y); x = y; y = t; }
            	        result = x;
            	        break;
            	    }
            	    case 'lcm': {
            	        if (!a.isInteger() || !b.isInteger()) throw new Refused('Not an integer');
            	        if (a.isZero() || b.isZero()) { result = new Decimal(0); break; }
            	        let x = a.abs(), y = b.abs();
            	        while (!y.isZero()) { const t = x.mod(y); x = y; y = t; }
            	        result = a.abs().div(x).times(b.abs());
            	        break;
            	    }
            	    // root(index, radicand) - the ALG spelling of the x'th root
            	    // key: the index is spoken FIRST (a) and the radicand last
            	    // (b), mirroring the RPN order "3 ENTER 8 root". The guards
            	    // are root()'s own: a zero index divides by zero, and a
            	    // negative radicand is refused like sqrt's (this calculator's
            	    // convention - cbrt keeps its own negative-friendly path).
            	    case 'root': {
            	        if (a.isZero()) throw new Refused('Div by zero');
            	        if (b.lt(0)) throw new Refused('Complex number');
            	        result = b.pow(new Decimal(1).div(a));
            	        break;
            	    }
            	    // pctChg(base, new) - the ALG spelling of the %Δ key: the same
            	    // operation the RPN %Δ key runs, through the same definition
            	    // (pctChgArith). The spoken order matches the RPN key exactly -
            	    // base first ("30 ENTER 45 %Δ" is 50), so the first argument
            	    // is the base and the second the new value.
            	    case 'pctChg':
            	        result = pctChgArith(a, b);
            	        break;
            	    // nPr / nCr - "n P r" and "n C r": spoken order puts n in Y
            	    // and r on top. Exact integer arithmetic throughout - the
            	    // falling product for nPr, the same product walked over r!
            	    // for nCr - so 52 C 5 comes back as exactly 2598960, never
            	    // as a rounded float. The walk keeps every intermediate a
            	    // whole number (it is C(n−r+i, i) at each step), and a count
            	    // past a million is refused rather than left to grind.
            	    case 'npr':
            	    case 'ncr': {
            	        if (!a.isInteger() || !b.isInteger()) throw new Refused('Not an integer');
            	        if (a.lt(0) || b.lt(0) || b.gt(a)) throw new Refused('Domain error');
            	        if (a.gt(1e6)) throw new Refused('Too large');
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
            throw new Refused('Overflow');     // a malformed result consumes nothing
        }
        return snapResult(result);
}

// --- Decimal comparison / min / max / logic (merge plan 6.2) ----------------
// Ported from Palice's int/float handlers to decimal.js, per the owner decision:
// anything unique to Palice that is useful gets a Decimal port. These are pure
// value functions (the bridge's dispatch rules own the stack); each takes
// Decimals and returns a Decimal, so a comparison answers 0/1, min/max answer
// one of the operands, and the logic ops answer 0/1 on a truth value (0 is
// false, non-0 is true). String comparisons are a SEPARATE dispatch rule (the
// bridge routes number vs string by operand type); these are the number side.

/** Compare two Decimals: returns 1, 0 or -1 (a.cmp b). */
function cmpDec(a, b) { return a.cmp(b); }

/** min / max of two Decimals - returns one of them (the operand, not a copy). */
function minMaxDec(a, b, isMin) {
    const c = a.cmp(b);
    if (c === 0) return a;                 // equal: either; return the first
    return (isMin ? (c < 0) : (c > 0)) ? a : b;
}

/** Truth value of a Decimal: 0 is false, non-0 is true. Returns 1 or 0. */
function truthDec(a) {
    return (a.isZero() || a.isNaN()) ? new Decimal(0) : new Decimal(1);
}

/** Logical AND / OR on truth values, short-circuit shaped (the bridge calls the
 *  right operand's truth only when the left cannot decide). Returns 1 or 0. */
function andDec(a, b) { return (!a.isZero() && !b.isZero() && !a.isNaN() && !b.isNaN()) ? new Decimal(1) : new Decimal(0); }
function orDec(a, b)  { return (!a.isZero() || !b.isZero()) ? new Decimal(1) : new Decimal(0); }
function notDec(a)    { return (a.isZero() || a.isNaN()) ? new Decimal(1) : new Decimal(0); }

// The canonical function alphabets - the tokenizers' source of truth for
// WHICH names they accept. unArith and func2Arith are the math home; these
// two lists name its cases. ALG and CMD derive their fn1/fn2 alphabets from
// them, adding only their own register verbs - a new function lands in the
// switch and here, once, and both modes see it. (logBase is named in the
// two-operand list although func2Arith has no case for it: both modes route
// it to its own stack routine, logBaseArith being the shared math.)
const UNARY_FNS = ['asinh','acosh','atanh','asin','acos','atan','sinh','cosh','tanh',
                   'sin','cos','tan','sqrt','cbrt','log2','log','exp','gamma','invGamma',
                   'fact','ifact','abs','sign','int','frac','round','floor','ceil',
                   'sec','csc','cot','pow2','pow3','pow10','pow2_base','inv','ln',
                   'to_rad','from_rad','to_deg','from_deg'];
const TWO_OP_FNS = ['atan2','hypot','mod','gcd','lcm','npr','ncr','logBase','root','pctChg'];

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

// --- Symbolic tokens: the library's spelling in the expression alphabet -----
// (design §7). The entry line holds symbols; the tokenizer resolves each one
// back to its library value at the CURRENT working precision, so a 40-digit
// irrational never has to live in the buffer. Insertion (insertConst) and the
// tokenizer both read this one table, so the glyph the line shows and the
// value it evaluates to cannot drift apart.
//
// Deliberately absent:
//  - h_planck / t_hour: the library spells both 'h'. A token must resolve to
//    exactly one value, so neither claims it; both rows insert their decimal
//    text instead (6.62607015e-34 and 3600 - short either way).
//  - gal_us_L / gal_imp_L: both 'gal', same rule (3.785411784 and 4.54609).
//
// sqrt2 / sqrt3 ARE in the table - for insertion only. Their symbols '√2' and
// '√3' are not atoms: they are the prefix root glyph plus a digit, sequences
// the tokenizer already speaks, and folding them into the atom list would
// steal the 2 from '√22' (sqrt of 22). Inserted as text they evaluate through
// the ordinary sqrt path to the identical full-precision value.
const CONST_SYMBOLS = {
    pi: '\u03C0', tau: '\u03C4', e: 'e', phi: '\u03C6', gamma: '\u03B3',
    sqrt2: '\u221A2', sqrt3: '\u221A3',
    c_light: 'c', g_std: 'g', hbar: '\u0127', sigma_sb: '\u03C3',
    G_newton: 'G', m_e: 'm\u2091', m_p: 'm\u209A', q_e: 'q\u2091',
    eps0: '\u03B5\u2080', mu0: '\u03BC\u2080', z0: 'Z\u2080',
    alpha: '\u03B1', na: 'N\u2090', k_boltz: 'k', r_gas: 'R',
    f_faraday: 'F', vmolar: 'V\u2098', u_atom: 'u',
    atm_pa: 'atm', hp_mech: 'hp', ps_metric: 'PS', btu_it: 'Btu',
    cal_it: 'cal', cp_water: 'c\u209A', kwh_MJ: 'kWh',
    mph_kmh: 'mph', knot_kmh: 'kn',
    inch_cm: 'in', foot_m: 'ft', yard_m: 'yd', mile_km: 'mi',
    nmi_km: 'nmi', au_km: 'au', ly_km: 'ly',
    oz_g: 'oz', lb_kg: 'lb', ton_us_t: 'ton', tonne_kg: 't',
    acre_ha: 'acre', bar_kPa: 'bar', psi_kPa: 'psi',
    t_minute: 'min', t_day: 'd', t_week: 'wk', t_jyear: 'a',
};

// The tokenizer's atom list: every symbol EXCEPT the root-glyph pair,
// longest-first so 'min' is never read as 'mi'+'n' and 'ton' as 't'+'on'.
const CONST_ATOMS = Object.keys(CONST_SYMBOLS)
    .filter(id => id !== 'sqrt2' && id !== 'sqrt3')
    .map(id => [CONST_SYMBOLS[id], id])
    .sort((a, b) => b[0].length - a[0].length);

/** A library constant's expression token, or undefined when it has none
 *  (the colliding 'h'/'gal' rows): insertConst falls back to decimal text. */
function constSymbol(id) { return CONST_SYMBOLS[id]; }

/** The token whose VALUE is this text - insertConst asks before splicing a
 *  constant into the expression. The comparison runs against the same
 *  constantText the library rows hand over, so a precision change moves both
 *  sides together and a stale text can never match the wrong symbol.
 *
 *  Ambiguity refuses: two constants can share one value - the mile and the
 *  miles-per-hour are both 1.609344, the nautical mile and the knot both
 *  1.852 - and then the text alone cannot say which token to insert. The
 *  forward direction (token -> value) stays unambiguous - 'mi' is the mile,
 *  'mph' the speed - so those tokens remain valid atoms; it is only the
 *  text-to-token lookup that steps aside, and the four rows involved insert
 *  their (short) decimal text. */
function symbolForText(text) {
    let found;
    for (const id in CONST_SYMBOLS) {
        if (CONST_VALS[id] !== undefined && constantText(id) === text) {
            if (found !== undefined) return undefined;   // two constants, one text
            found = CONST_SYMBOLS[id];
        }
    }
    return found;
}

// --- ALG mode: expression parsing and evaluation ---------------------------
// The algebraic entry mode types infix expressions; these functions turn one
// into a number WITHOUT ever touching STACK or LASTX - evaluation runs on a
// local array, so a refusal cannot disturb the real stack (the atomicity the
// ALG design doc promises). The math itself is never repeated here:
// binArith/unArith/func2Arith/logBaseArith are the very switches the RPN
// operator and function keys run, so an expression and the same keystrokes
// in RPN can never disagree - same guards, same angle mode, same snapping.
//
// Tokenizer contract: every token carries its [start,end) span in the source
// string, so a parser refusal can name the offset the app should park the
// cursor on and highlight in red (design section 11).

/**
 * Tokenize an ALG expression string.
 *
 * Accepts: digits and one decimal point per number; 'e'/'E' exponents with
 * their own sign ONLY when a mantissa digit precedes them (so "1e-3" is one
 * number but "2e" refuses); the constant library's symbols - pi, tau, phi,
 * gamma, e, hbar, sigma, ft, atm, m\u2091 ... - as constant atoms, matched
 * longest-first from the CONST_SYMBOLS table so 'min' is never read as
 * 'mi'; the operator characters + - U+2212 (real minus) times/divide glyphs * / ^;
 * parentheses; the comma; and every function name the engine knows, matched
 * longest-first so "asin" is never read short and "sinh" beats "sin".
 * Whitespace is skipped. A function name only counts when '(' follows -
 * "sin(" is the atomic token the design mandates; a bare "sin" refuses.
 *
 * @param {string} s the expression text
 * @return {{ok: true, toks: Array}|{ok: false, error: string, pos: number}}
 *   each token: {kind:'num'|'const'|'fn1'|'fn2'|'op'|'lparen'|'rparen'|'comma',
 *                ...payload, pos: source offset, len: span length}
 */
function algTokenize(s) {
    const toks = [];
    // The canonical alphabets plus ALG's own register functions: SRCL on the
    // unary side (a recall), SSTO on the two-operand side (a store that
    // returns its value) - see UNARY_FNS / TWO_OP_FNS. Registers are the
    // NON-interactive verbs here (design: not the interactive STO/RCL pair
    // the digit keys drive): SRCL(n) recalls, SSTO(n, v) files v and RETURNS
    // it, so a store can sit inside a larger expression. Uppercase like the
    // key caps; matched case-sensitively, so lowercase 'srcl(' is the
    // unknown-function refusal like any other. Longest-first matching keeps
    // sin/sinh/asin apart.
    const FN1 = UNARY_FNS.concat(['SRCL']);
    const FN2 = TWO_OP_FNS.concat(['SSTO']);
    const FNS = {};
    FN1.forEach(n => { FNS[n] = 'fn1'; });
    FN2.forEach(n => { FNS[n] = 'fn2'; });
    const NAMES = FN1.concat(FN2).sort((a, b) => b.length - a.length);
    const isDigit = c => c >= '0' && c <= '9';

    let i = 0;
    const n = s.length;
    while (i < n) {
        const c = s[i];
        if (c === ' ' || c === '\t') { i++; continue; }
        // Number literal: digits, one dot, optional exponent with its own sign.
        if (isDigit(c) || c === '.') {
            const start = i;
            let dots = 0;
            while (i < n && (isDigit(s[i]) || s[i] === '.')) { if (s[i] === '.') dots++; i++; }
            if (dots > 1) return { ok: false, error: 'Two decimal points', pos: start };
            // Exponent: only after at least one mantissa digit, sign optional.
            if (i < n && (s[i] === 'e' || s[i] === 'E') && /[0-9]/.test(s.slice(start, i))) {
                let j = i + 1;
                if (j < n && (s[j] === '+' || s[j] === '-')) j++;
                if (j < n && isDigit(s[j])) {
                    while (j < n && isDigit(s[j])) j++;
                    i = j;
                }
            }
            const text = s.slice(start, i);
            if (!/[0-9]/.test(text.replace(/^\./, '')))
                return { ok: false, error: 'Bad number', pos: start };
            toks.push({ kind: 'num', text, pos: start, len: i - start });
            continue;
        }

        // Operators. U+2212/U+00D7/U+00F7 normalize to the ASCII the engine's
        // switches speak; the label/handler split is the keypad's existing
        // convention (the minus key's label vs its '-' argument).
        if (c === '+' || c === '-' || c === '\u2212') {
            // The keypad's minus key sends U+2212; both normalize to the
            // engine's '-'. '+' keeps its own sign - the two must not share
            // one branch body.
            toks.push({ kind: 'op', op: (c === '+') ? '+' : '-', pos: i, len: 1 });
            i++;
            continue;
        }
        if (c === '*' || c === '\u00D7') { toks.push({ kind: 'op', op: '*', pos: i, len: 1 }); i++; continue; }
        if (c === '/' || c === '\u00F7') { toks.push({ kind: 'op', op: '/', pos: i, len: 1 }); i++; continue; }
        if (c === '^') { toks.push({ kind: 'op', op: '^', pos: i, len: 1 }); i++; continue; }
        // '%' is the postfix percent operator: x% is x/100. The % key
        // inserts it after the expression it applies to; the parser gives it
        // postfix precedence (it binds to the atom just completed, like the
        // root glyphs bind forward).
        if (c === '%') { toks.push({ kind: 'op', op: 'pct', pos: i, len: 1 }); i++; continue; }
        // Root and power glyphs - the FLAT OPERATOR approach: the keys insert
        // the GLYPHS the user sees and the parser gives them their
        // associativity. U+221A is the prefix square root; U+00B3 followed by
        // U+221A is the compound prefix cube root (one two-character token -
        // backspace and the cursor treat it as the unit it is); U+00B3 alone
        // is the postfix cube; U+00B2 is the postfix square. No templates, no
        // fields, no superscript spans: a glyph is an operator token like any
        // other, and the entry line stays plain text.
        if (c === '\u221A') { toks.push({ kind: 'op', op: 'sqrt', pos: i, len: 1 }); i++; continue; }
        // U+00B3 followed by U+221A is the compound cube-root prefix - the
        // one glyph pair the ALG alphabet keeps. The bare U+00B2 / U+00B3
        // superscripts are NOT tokens: the square/cube keys insert the flat
        // '^2' / '^3' text themselves (the entry line cannot draw a
        // superscript of a superscript, so the display shows exactly what
        // computes). A stray superscript character pasted in is an unknown
        // character - the tokenizer refuses rather than guessing.
        if (c === '\u00B3' && s[i + 1] === '\u221A') {
            toks.push({ kind: 'op', op: 'cbrt', pos: i, len: 2 }); i += 2; continue;
        }
        if (c === '(') { toks.push({ kind: 'lparen', pos: i, len: 1 }); i++; continue; }
        if (c === ')') { toks.push({ kind: 'rparen', pos: i, len: 1 }); i++; continue; }
        if (c === ',') { toks.push({ kind: 'comma', pos: i, len: 1 }); i++; continue; }
        // Function names: letters, matched only when '(' follows.
        if (/[a-zA-Z]/.test(c)) {
            let hit = null;
            for (const name of NAMES) {
                if (s.startsWith(name, i) && s[i + name.length] === '(') { hit = name; break; }
            }
            if (hit) {
                toks.push({ kind: FNS[hit], name: hit, pos: i, len: hit.length });
                i += hit.length;
                continue;
            }
            // A named user function, matched the same way: the name before
            // its '('. Built-in names keep precedence (a user name can never
            // shadow one - creation refuses), and a name that is a prefix of
            // nothing here still needs its own '(' to match, so no reordering
            // hazard.
            let uhit = null;
            for (const [uname] of ufnEntries()) {
                if (s.startsWith(uname, i) && s[i + uname.length] === '(') { uhit = uname; break; }
            }
            if (uhit) {
                toks.push({ kind: 'userfn', name: uhit, pos: i, len: uhit.length });
                i += uhit.length;
                continue;
            }
            // No function here: fall through to the symbol table below. A
            // bare 'e' that survived the number branch is Euler's number,
            // not an exponent (the branch above consumes e/E only where a
            // valid exponent forms, so "2e5" and "1e-3" still read as one
            // number), and "in" is the inch, not a failed function start.
        }
        // Constant symbols, longest-first from the library's one table: the
        // token that was inserted IS the token that resolves, so a glyph in
        // the line can never evaluate to anything but its constant at full
        // working precision. sqrt2/sqrt3 are absent on purpose (their
        // '√2'/'√3' spellings are root-glyph sequences, not atoms).
        let symHit = false;
        for (const [sym, id] of CONST_ATOMS) {
            if (s.startsWith(sym, i)) {
                toks.push({ kind: 'const', name: id, pos: i, len: sym.length });
                i += sym.length;
                symHit = true;
                break;
            }
        }
        if (symHit) continue;
        if (/[a-zA-Z]/.test(c)) return { ok: false, error: 'Unknown function', pos: i };
        return { ok: false, error: 'Unexpected character', pos: i };
    }
    return { ok: true, toks };
}

/**
 * Insert the INVISIBLE implicit multiplications (design section 10): between
 * a completed operand (number, constant, ')') and the start of a new operand
 * '(' , a constant or a function - "2(3+5)", "2sin(3)", "2pi", "(1+2)(3+4)".
 * Nothing is stored and nothing renders: this pass only rewrites the token
 * list the shunting yard sees, so cursor and backspace never meet it.
 */
function algImplicitMul(toks) {
    const out = [];
    // The prefix root glyph joins the operand classes: it starts an operand,
    // so "2\u221A3" reads 2\u00D7\u221A3 - the same implicit multiplication as "2sin(3)".
    const PREFIX_OP = { sqrt: 1, cbrt: 1 };
    const operandEnd = t => t.kind === 'num' || t.kind === 'const' || t.kind === 'rparen';
    const operandStart = t => t.kind === 'num' || t.kind === 'const' ||
                              t.kind === 'lparen' || t.kind === 'fn1' || t.kind === 'fn2' ||
                              t.kind === 'userfn' ||
                              (t.kind === 'op' && !!PREFIX_OP[t.op]);
    for (let i = 0; i < toks.length; i++) {
        if (i > 0 && operandEnd(toks[i - 1]) && operandStart(toks[i]))
            out.push({ kind: 'op', op: '*', pos: toks[i].pos, len: 0, implicit: true });
        out.push(toks[i]);
    }
    return out;
}

/**
 * Shunting-yard: infix tokens to postfix, carrying token spans through so an
 * error can name its source offset. Unary minus is recognized BY CONTEXT
 * (design section 9): a '-' at the start, after an operator, after '(' or
 * after a comma is the right-associative NEG; anywhere else it is
 * subtraction. Precedence: * / over + -; ^ over both, right-associative;
 * NEG binds LOOSER than ^ so -2^2 is -(2^2) = -4. Functions bind
 * tightest; ',' separates arguments inside a function's parentheses and
 * only there.
 *
 * @return {{ok: true, post: Array}|{ok: false, error: string, pos: number}}
 */
function algToPostfix(toks) {
    // NEG sits at the bottom of the precedence spine: every binary operator
    // pops it, and no operator pops NEG (right-associative at the bottom).
    // The prefix roots sit ABOVE ^ (\u221A2^3 reads \u221A(2)^3 - and because
    // (a^b)^(1/c) = a^(b/c) = (a^(1/c))^b the choice is mathematically free).
    // There are no postfix powers: the square/cube keys insert the flat '^2'
    // / '^3' operators themselves, so ^ keeps its one right-associative
    // meaning everywhere.
    const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3, neg: 0, sqrt: 4, cbrt: 4, pct: 2 };
    const isPrefix = t => t.kind === 'op' && (t.op === 'sqrt' || t.op === 'cbrt');
    const isPostfix = t => t.kind === 'op' && t.op === 'pct';
    const out = [];
    const stack = [];               // operator tokens and 'lparen' markers
    let fns = 0;                    // how many function arg-lists are open
    // The open function arg-lists, innermost last. A comma credits the argc
    // of the innermost one - the argument count of a variadic user-function
    // call is its top-level comma count + 1, and nested calls/parens keep
    // their own counts (fixed-arity fn1/fn2 carry the field but never read it).
    const fnFrames = [];
    let expectOperand = true;       // grammar state: where may the next token sit

    const topIsLparen = () => stack.length && stack[stack.length - 1].kind === 'lparen';
    const precOf = t => t.op === 'neg' ? PREC.neg : PREC[t.op];
    const isRightAssoc = t => t.op === '^' || t.op === 'neg' ||
                              t.op === 'sqrt' || t.op === 'cbrt';

    for (let ti = 0; ti < toks.length; ti++) {
        const t = toks[ti];
        const startsOperand = t.kind === 'num' || t.kind === 'const' ||
                              t.kind === 'fn1' || t.kind === 'fn2' ||
                              t.kind === 'userfn' || t.kind === 'lparen' || isPrefix(t);
        // An operator where an operand must sit ("5++3", "5+)") is the
        // classic incomplete-expression shape: name the OPERATOR, not the
        // token after it, so the red highlight lands where the typo is.
        if (expectOperand && !startsOperand && !(t.kind === 'op' && t.op === '-'))
            return { ok: false, error: 'Expression incomplete',
                     pos: (t.kind === 'op') ? t.pos : (toks[ti - 1] || t).pos };

        switch (t.kind) {
            case 'num':
            case 'const':
                if (!expectOperand) return { ok: false, error: 'Two operands in a row', pos: t.pos };
                out.push(t);
                expectOperand = false;
                break;
            case 'fn1':
            case 'fn2':
            case 'userfn':
                // The name and its '(' are one atomic unit in the buffer; the
                // tokenizer already required the '(' to follow. The argc seed
                // and the frame: a comma inside this arg-list credits it.
                if (!expectOperand) return { ok: false, error: 'Two operands in a row', pos: t.pos };
                t.argc = 1;
                stack.push(t);
                fnFrames.push(t);
                fns++;
                expectOperand = true;
                break;
            case 'lparen':
                stack.push({ kind: 'lparen', pos: t.pos, len: t.len });
                expectOperand = true;
                break;
            case 'rparen': {
                if (expectOperand)
                    // "5+)": the problem is what came before the ')'.
                    return { ok: false, error: 'Expression incomplete',
                             pos: (toks[ti - 1] || t).pos };
                while (stack.length && !topIsLparen()) out.push(stack.pop());
                if (!stack.length)
                    return { ok: false, error: 'Unbalanced )', pos: t.pos };
                stack.pop();                       // the '('
                if (fns > 0 && stack.length &&
                    (stack[stack.length - 1].kind === 'fn1' || stack[stack.length - 1].kind === 'fn2' ||
                     stack[stack.length - 1].kind === 'userfn')) {
                    out.push(stack.pop());         // the function itself
                    fnFrames.pop();                // its arg-list closes with it
                    fns--;
                }
                expectOperand = false;
                break;
            }
            case 'comma': {
                // One meaning only (design section 4): the argument separator
                // inside a function's parens. A comma anywhere else is stray.
                if (expectOperand || fns === 0)
                    return { ok: false, error: 'Stray comma', pos: t.pos };
                while (stack.length && !topIsLparen()) out.push(stack.pop());
                if (!topIsLparen())
                    return { ok: false, error: 'Stray comma', pos: t.pos };
                // The comma separates arguments of the innermost open
                // arg-list: credit that function's argc (only the variadic
                // userfn ever reads it).
                if (fnFrames.length) fnFrames[fnFrames.length - 1].argc++;
                expectOperand = true;
                break;
            }
            case 'op': {
                if (isPrefix(t)) {
                    // The prefix root binds to the atom that follows: push it,
                    // pop nothing (\u221A\u221A9 stacks two roots over the 9).
                    if (!expectOperand)
                        return { ok: false, error: 'Expression incomplete', pos: t.pos };
                    stack.push({ kind: 'op', op: t.op, pos: t.pos, len: t.len });
                    // expectOperand stays true: the operand follows the root.
                    break;
                }
                if (isPostfix(t)) {
                    // '%' is the binary remainder operator (7 % 3 = 1), the
                    // same precedence as * and /, left-associative: a second
                    // operand must follow, so an expression ending in '%' is
                    // incomplete and the '%' itself is named as the typo.
                    if (expectOperand)
                        return { ok: false, error: 'Expression incomplete', pos: t.pos };
                    while (stack.length && !topIsLparen() && precOf(stack[stack.length - 1]) >= PREC.pct)
                        out.push(stack.pop());
                    stack.push({ kind: 'op', op: t.op, pos: t.pos, len: 1 });
                    expectOperand = true;
                    break;
                }
                if (t.op === '-' && expectOperand) {
                    // Unary negation: right-associative, precedence BELOW ^
                    // (NEG sits under every binary op, so -2^2 pops the ^
                    // first and negates the result: -(2^2) = -4).
                    stack.push({ kind: 'op', op: 'neg', pos: t.pos, len: t.len });
                    // expectOperand stays true: the operand follows the neg.
                    break;
                }
                if (expectOperand)
                    return { ok: false, error: 'Expression incomplete', pos: t.pos };
                const p = PREC[t.op];
                while (stack.length && !topIsLparen()) {
                    const top = stack[stack.length - 1];
                    const tp = precOf(top);
                    // Left-assoc pops on >=, right-assoc on >. NEG is
                    // right-assoc at the bottom, so nothing pops it.
                    if (isRightAssoc(top) ? (tp > p) : (tp >= p)) out.push(stack.pop());
                    else break;
                }
                stack.push({ kind: 'op', op: t.op, pos: t.pos, len: t.len });
                expectOperand = true;
                break;
            }
        }
    }
    if (expectOperand) {
        // Trailing operator, open function, or the line simply ran out: the
        // problem is the LAST token typed.
        const last = toks.length ? toks[toks.length - 1] : { pos: 0 };
        return { ok: false, error: 'Expression incomplete', pos: last.pos };
    }
    while (stack.length) {
        const t = stack.pop();
        if (t.kind === 'lparen')
            return { ok: false, error: 'Unbalanced (', pos: t.pos };
        out.push(t);
    }
    return { ok: true, post: out };
}

/**
 * Evaluate one ALG expression string. Atomic: STACK and LASTX never move
 * unless the whole expression succeeds - and then LASTX follows the HP rule
 * exactly as the RPN keys do it: the operand of the LAST operation in
 * evaluation order (for a binary op, its right operand). A unary function
 * takes its argument, a two-operand function the operand RPN would have had
 * on top when the operation ran (logBase's base, whose infix order flips).
 * A lone NUMBER - or a bare register recall/store, or a user call whose body
 * ran no operation - behaves like a plain RPN push: no LASTX (design 11).
 *
 * @param {string} s expression text (the tokenizer alphabet, see algTokenize)
 * @return {{ok: true, value: Decimal}|{ok: false, error: string, pos: number}}
 */
function algEvaluate(s) {
    const tk = algTokenize(s);
    if (!tk.ok) return tk;
    const post = algToPostfix(algImplicitMul(tk.toks));
    if (!post.ok) return post;

    const st = [];                 // scratch stack: Decimals
    // The HP rule, replicated for the real LASTX: the operand of the last
    // operation in evaluation order. null = no operation has assigned it -
    // a lone number (or a bare recall/store) then leaves LASTX alone.
    let lastX = null;
    // STO's stores are DEFERRED, not applied as they evaluate. A refusal can
    // still land after a store computed (div-by-zero and the domain guards
    // throw mid-loop), and a refused expression must leave the machine
    // byte-identical - so the stores collect here and land only on success.
    // Order is evaluation order, which for two stores into one register is
    // source order: STO(1,5)+STO(1,6) files 6.
    const pendingStores = [];

    for (const t of post.post) {
        try {
            switch (t.kind) {
                case 'num':
                    st.push(new Decimal(t.text));
                    break;
                case 'const': {
                    const v = constant(t.name);
                    if (v === undefined) return { ok: false, error: 'Unknown constant', pos: t.pos };
                    st.push(v);
                    break;
                }
                case 'fn1': {
                    if (!st.length) return { ok: false, error: 'Expression incomplete', pos: t.pos };
                    if (t.name === 'SRCL') {
                        // SRCL(n): the register's value, at full precision.
                        // An EMPTY register REFUSES - the same rule SRCL
                        // already runs under in RPN ("it has no value to hand
                        // back"), and the refusal names the fault at the RCL
                        // token instead of handing a NaN down the expression
                        // that ENTER would then push onto the stack.
                        //
                        // A pending STO from EARLIER in this same expression
                        // counts as the register's value: stores are live
                        // within the line (STO(3,5)+RCL(3) is 10, the reading
                        // anyone gives it) but still deferred to success, so
                        // a refused expression leaves the registers untouched.
                        // Pending stores win over the stored one when the
                        // number matches, newest first - source order.
                        const n = regNumberFromStack(st.pop());
                        if (n === null) return { ok: false, error: 'Not a register number', pos: t.pos };
                        let v = null;
                        for (let k = pendingStores.length - 1; k >= 0; k--)
                            if (pendingStores[k][0] === n) { v = pendingStores[k][1]; break; }
                        if (v === null) v = regGet(n);
                        if (v === null) return { ok: false, error: 'Register empty', pos: t.pos };
                        st.push(v);
                        // A recall is not an operation: Lst X untouched, the
                        // same as CMD's SRCL and RPN's RCL.
                        break;
                    }
                    const a = st.pop();
                    st.push(unArith(t.name, a));
                    // Lst X follows the argument, exactly as unaryFunc does.
                    lastX = a;
                    break;
                }
                case 'userfn': {
                    // to_frac(args): a named user function's body runs against
                    // the arguments. Park the arguments on the real stack, run
                    // the body through ufnRun (depth-guarded), take the result
                    // back, and restore the real stack and Lst X exactly.
                    const body = ufnGet(t.name);
                    if (body === null) return { ok: false, error: 'Function not found', pos: t.pos };
                    const argc = t.argc || 1;
                    if (st.length < argc)
                        return { ok: false, error: 'Not enough arguments', pos: t.pos };
                    const args = [];
                    for (let i = 0; i < argc; i++) args.push(st.pop());
                    args.reverse();                   // source order a1 .. ak
                    const realSnap = STACK.slice();
                    const lxSnap = LASTX;
                    let result = null, bodyErr = null, bodyLx = null;
                    try {
                        for (const v of args) STACK.push(v);
                        const r = ufnRun(t.name);
                        if (!r.ok) bodyErr = r.error;
                        else { result = STACK[STACK.length - 1]; bodyLx = LASTX; }
                    } finally {
                        STACK.length = 0;
                        for (const v of realSnap) STACK.push(v);
                        LASTX = lxSnap;
                    }
                    if (bodyErr !== null) return { ok: false, error: bodyErr, pos: t.pos };
                    st.push(result);
                    // Adopt the body's Lst X when the body MOVED it; a body
                    // that runs no operation leaves the expression's Lst X
                    // alone - the same rule a lone number follows.
                    if (bodyLx !== lxSnap) lastX = bodyLx;
                    break;
                }
                case 'fn2': {
                    if (st.length < 2) return { ok: false, error: 'Need two values', pos: t.pos };
                    const b = st.pop(), a = st.pop();
                    if (t.name === 'SSTO') {
                        // SSTO(n, v): file v under n and RETURN v, so the
                        // store is a value like every other subexpression
                        // (design: in ALG everything returns a value). The
                        // write itself is deferred to success - see
                        // pendingStores above.
                        const n = regNumberFromStack(a);
                        if (n === null) return { ok: false, error: 'Not a register number', pos: t.pos };
                        pendingStores.push([n, b]);
                        st.push(b);
                        // A store is not an operation: Lst X untouched, the
                        // same as CMD's SSTO and RPN's STO.
                        break;
                    }
                    // logBase is spoken base-first in RPN (Y = base, X =
                    // argument); in infix the FIRST field typed is the base,
                    // so the operand order flips here.
                    st.push(t.name === 'logBase' ? logBaseArith(a, b)
                                                 : func2Arith(t.name, a, b));
                    // Lst X follows the operand RPN would have had on top when
                    // the operation ran: the second field - except logBase,
                    // whose infix order flips, so its base (the first field)
                    // is the RPN-second operand.
                    lastX = t.name === 'logBase' ? a : b;
                    break;
                }
                case 'op': {
                    if (t.op === 'neg' || t.op === 'sqrt' || t.op === 'cbrt') {
                        // The unary family: negation and the two prefix roots.
                        // sqrt/cbrt run through unArith - the very switch the
                        // function keys use - so the domain guards (sqrt of a
                        // negative, overflow) can never disagree between entry
                        // modes. The square/cube keys are not here: they insert
                        // the flat '^2'/'^3' operators.
                        if (!st.length) return { ok: false, error: 'Expression incomplete', pos: t.pos };
                        const a = st.pop();
                        const UN = { neg: null, sqrt: 'sqrt', cbrt: 'cbrt' };
                        st.push(UN[t.op] === null ? a.neg() : unArith(UN[t.op], a));
                        lastX = a;                  // Lst X follows, as negate does
                        break;
                    }
                    if (st.length < 2) return { ok: false, error: 'Need two values', pos: t.pos };
                    const b = st.pop(), a = st.pop();
                    st.push(binArith(t.op, a, b));
                    lastX = b;
                    break;
                }
                default:
                    return { ok: false, error: 'Unknown token', pos: t.pos };
            }
        } catch (e) {
            if (e instanceof Refused) return { ok: false, error: e.message, pos: t.pos };
            return { ok: false, error: 'Math error', pos: t.pos };
        }
    }
    if (st.length !== 1) return { ok: false, error: 'Expression incomplete', pos: 0 };
    const value = st[0];
    // Every store in this expression succeeded with it: land them now, in
    // evaluation order. Any refusal above returned before this line, so the
    // registers never saw a partial expression.
    for (const [n, v] of pendingStores) regSet(n, v);
    if (lastX !== null) LASTX = lastX; // an expression that ran no operation -
                                       // a lone number, a bare recall or store,
                                       // a user call whose body ran none - is a
                                       // plain push: no LASTX
    return { ok: true, value };
}

// --- CMD mode: command-line tokenization and execution ---------------------
// The CMD line is a space-delimited sequence of POSTFIX tokens: a number
// pushes, an operator consumes its operands in the order they were spoken -
// the stack's own order - and a name acts on whatever the line has already
// placed. "3 4 +" is 7; "5 sin" is sin(5). No parentheses, no commas, no
// implicit multiplication: the line is the program, and it reads top to bottom
// like the stack it drives.
//
// The alphabet is the ALG alphabet minus its infix furniture. Numbers keep
// algTokenize's literal rules (one dot, optional exponent) plus a sign that
// binds to the digits it fronts. Operators accept the keypad glyphs and their
// ASCII spellings alike. Names match whole words against the same tables the
// function keys speak from - the register functions stay key-driven here, so
// they are absent - and constant symbols resolve through the very CONST_ATOMS
// table, so a pi in the line is the library's pi at full working precision.

// Every unary CMD accepts: the canonical unary alphabet plus the register
// verbs (see cmdSsto/cmdSrcl/cmdSclr) - unary in shape, one number off the
// stack, but they route to their own routines in cmdRun, not through unArith.
const CMD_FN1 = UNARY_FNS.concat(['SSTO', 'SRCL', 'SCLR']);
// Every two-operand CMD accepts the canonical alphabet: the operands were
// spoken onto the stack in order, so each is a plain postfix word. root and
// logBase keep their stack spelling (see cmdRun); STO has no CMD form -
// registers are key-driven.
// Stack verbs, spelled as the engine spells them. 'depth' is the readable
// twin of pushDepth, the key's own Inv+Fn cap.
const CMD_VERBS = { dup: dup, over: over, swap: swap, drop: drop, nip: nip, tuck: tuck,
                    rollDown: rollDown, rollUp: rollUp, rotDown: rotDown, rotUp: rotUp,
                    nPick: nPick, nDrop: nDrop, nRollDown: nRollDown, nRollUp: nRollUp,
                    depth: pushDepth, ran: ran, neg: negate };

// The bit operations, spoken as the programmer bed's keys spell them. They
// run through the very routines the bed's keys drive - eligibility at the
// live width, the wrap flag, Lst X - and refuse under w0 with the machine's
// own 'No word width': a bit operation has no meaning without a width, and
// w0 says the machine is not in one. The counted shifts take the count off
// the stack after the value, spoken in RPN order ("255 2 nshl").
const CMD_BIT = { and: bitAnd, or: bitOr, xor: bitXor, not: bitNot,
                  shl: bitShl, shr: bitShr, nshl: bitNshl, nshr: bitNshr };

// The mode verbs: zero-argument words that set the machine's state rather
// than acting on the stack. The width ring (w0..w64), signedness, angle, and
const CMD_MODE = ['w0','w8','w16','w32','w64',
                  'set_signed','set_unsigned','set_deg','set_rad'];

// --- the CMD sentinel and the built-in vocabulary -----------------------------
// The CMD entry line carries a hidden one-character prefix (\uE000, a
// private-use code point no key, font or clipboard produces on its own) in
// front of every BUILT-IN token. The prefix is what makes a built-in atomic to
// the cursor and to backspace without scanning a vocabulary table on every
// keystroke: the editors see the prefix and treat the run that follows as one
// unit. User words - labels, quoted names, @names, string contents - carry NO
// prefix and edit character by character.
//
// The prefix is display-only and internal: the LCD never paints it, copy strips
// it, FSTO/FRCL and the run path strip it before the line reaches any executor,
// and paste re-adds it token by token by looking each word up in the vocabulary
// below. Export/import deal with stripped values and never see it.
const CMD_SENTINEL = '\uE000';

// Every built-in word the CMD line can speak, gathered from the tables above so
// the paste re-prefixer and the atomicity rule have ONE source of truth. Names
// only; the operator glyphs are single characters and stay atomic on their own.
const CMD_BUILTIN_WORDS = (() => {
    const set = new Set();
    for (const n of UNARY_FNS) set.add(n);
    for (const n of TWO_OP_FNS) set.add(n);
    for (const n of Object.keys(CMD_VERBS)) set.add(n);
    for (const n of Object.keys(CMD_BIT)) set.add(n);
    for (const n of CMD_MODE) set.add(n);
    for (const n of CMD_FN1) set.add(n);
    return set;
})();

/** True when `word` is a built-in the line can speak (vocabulary truth). */
function cmdIsBuiltin(word) { return CMD_BUILTIN_WORDS.has(word); }

/** Strip every sentinel from a line: what the executor, history and FSTO see. */
function cmdStripSentinel(line) {
    return String(line).split(CMD_SENTINEL).join('');
}

// Register verbs, spoken the way the key caps spell them: SSTO files Y into
// the register X names and consumes both; SRCL swaps X for the value the
// register number names; SCLR files nothing into X's register and drops it.
// The numbers themselves are tokens of the line, so a store is one spoken
// gesture: "42 3 SSTO". These are the ONLY register route in CMD: the
// interactive STO/RCL pair (the digit keys' register pick) is inactive here,
// and the line refuses a bare STO/RCL as unknown tokens.
function cmdSsto() {
    return attempt(() => {
        if (STACK.length < 2) throw new Refused('Stack empty');
        const n = regNumberFromStack(popX());          // X: the register number
        if (n === null) throw new Refused('Not a register number');
        regSet(n, popX());                              // Y: the value
    });
}
function cmdSrcl() {
    return attempt(() => {
        if (STACK.length < 1) throw new Refused('Stack empty');
        const n = regNumberFromStack(STACK[STACK.length - 1]);
        if (n === null) throw new Refused('Not a register number');
        const v = regGet(n);
        if (v === null) throw new Refused('Register empty');
        STACK[STACK.length - 1] = v;                    // swap the number for the value
    });
}
function cmdSclr() {
    return attempt(() => {
        if (STACK.length < 1) throw new Refused('Stack empty');
        const n = regNumberFromStack(popX());
        if (n === null) throw new Refused('Not a register number');
        regSet(n, null);
    });
}

/** The longest constant symbol the library's atom table spells at s[i],
 *  as [symbol, id], or null. CONST_ATOMS is already longest-first. */
function cmdConstAt(s, i) {
    for (const [sym, id] of CONST_ATOMS) {
        if (s.startsWith(sym, i)) return [sym, id];
    }
    return null;
}

/**
 * Tokenize one CMD command line. Every token carries its source offset, so a
 * refusal can park the cursor on the offending word.
 * @param {string} s the line text
 * @return {{ok: true, toks: Array}|{ok: false, error: string, pos: number}}
 */
function cmdTokenize(s) {
    const toks = [];
    const isDigit = c => c >= '0' && c <= '9';
    let i = 0;
    const n = s.length;
    while (i < n) {
        const c = s[i];
        // A newline is the line's own delimiter: a multi-line program reads
        // exactly like the same tokens spaced on one line. CR normalises to it
        // (a CRLF paste carries one structure, not two).
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
        // The hidden sentinel is editing furniture, never a token: it marks the
        // built-in that follows it, and the executor strips it before running
        // (cmdStripSentinel), so the tokenizer skips it without emitting.
        if (c === CMD_SENTINEL) { i++; continue; }
        // The Palice structural glyphs: code blocks { }, array blocks [ ], the
        // quote prefix @name, the comment #, and "strings". Each is one token;
        // a block's braces are structural delimiters the run path understands.
        if (c === '{' || c === '}' || c === '[' || c === ']') {
            toks.push({ kind: 'struct', op: c, pos: i, len: 1 }); i++; continue;
        }
        if (c === '@') {
            // A quoted name: @ followed by a run of name characters. The @ and
            // the run are ONE token (the quote is part of the word's shape).
            let j = i + 1;
            while (j < n && /[a-zA-Z0-9_?]/.test(s[j])) j++;
            if (j === i + 1) return { ok: false, error: '@ needs a name', pos: i };
            toks.push({ kind: 'quote', name: s.slice(i, j), pos: i, len: j - i });
            i = j; continue;
        }
        if (c === '#') {
            // A comment runs to the end of its LINE: the run path skips the
            // token, and the scan resumes after the newline, so a comment ends
            // one line of a multi-line program, never the program itself.
            let j = i;
            while (j < n && s[j] !== '\n') j++;
            toks.push({ kind: 'comment', text: s.slice(i, j), pos: i, len: j - i });
            i = j;
            continue;
        }
        if (c === '"') {
            // A string: everything to the next unescaped quote. Backslash
            // escapes are kept verbatim (the dialect's own escape pass reads
            // them), so only a bare " ends the token.
            let j = i + 1;
            while (j < n && s[j] !== '"') { if (s[j] === '\\') j++; j++; }
            if (j >= n) return { ok: false, error: 'Unterminated string', pos: i };
            toks.push({ kind: 'str', text: s.slice(i, j + 1), pos: i, len: j + 1 - i });
            i = j + 1; continue;
        }
        // Number literal: an optional sign ONLY when digits or a dot follow it
        // (a lone '-' is the subtraction operator), then the ALG literal scan.
        if (isDigit(c) || c === '.' ||
            ((c === '-' || c === '\u2212') && i + 1 < n &&
             (isDigit(s[i + 1]) || s[i + 1] === '.'))) {
            const start = i;
            if (c === '-' || c === '\u2212') i++;
            // A base prefix (0x / 0o / 0b) names a non-decimal literal, the C
            // convention the programmer bed's keys type: the digits that follow
            // are read in that base and the token is the whole spelling, sign
            // included (the prefix never carries the sign - '-0x4' is one
            // token). With no digit after the prefix the scan falls through:
            // the 0 reads as a number and the letter becomes a name the line
            // cannot resolve, refused at ENTER like any stray token.
            if (i + 1 < n && s[i] === '0' && 'xXoObB'.indexOf(s[i + 1]) >= 0) {
                const radix = (s[i + 1] === 'x' || s[i + 1] === 'X') ? 16
                            : (s[i + 1] === 'o' || s[i + 1] === 'O') ? 8 : 2;
                const okChar = radix === 16 ? /[0-9a-fA-F]/
                             : radix === 8 ? /[0-7]/ : /[01]/;
                let j = i + 2;
                while (j < n && okChar.test(s[j])) j++;
                if (j > i + 2) {
                    i = j;
                    const text = s.slice(start, i).replace('\u2212', '-');
                    toks.push({ kind: 'num', text, pos: start, len: i - start });
                    continue;
                }
            }
            let dots = 0;
            while (i < n && (isDigit(s[i]) || s[i] === '.')) { if (s[i] === '.') dots++; i++; }
            if (dots > 1) return { ok: false, error: 'Two decimal points', pos: start };
            if (i < n && (s[i] === 'e' || s[i] === 'E') && /[0-9]/.test(s.slice(start, i))) {
                let j = i + 1;
                if (j < n && (s[j] === '+' || s[j] === '-')) j++;
                if (j < n && isDigit(s[j])) { while (j < n && isDigit(s[j])) j++; i = j; }
            }
            const text = s.slice(start, i).replace('\u2212', '-');
            if (!/[0-9]/.test(text.replace(/^-/, '').replace(/^\./, '')))
                return { ok: false, error: 'Bad number', pos: start };
            toks.push({ kind: 'num', text, pos: start, len: i - start });
            continue;
        }
        // Operators: the keypad glyph and the ASCII spelling are one token.
        if (c === '+') { toks.push({ kind: 'op', op: '+', pos: i, len: 1 }); i++; continue; }
        if (c === '-' || c === '\u2212') { toks.push({ kind: 'op', op: '-', pos: i, len: 1 }); i++; continue; }
        // '**' is power, matched BEFORE the single '*' so the pair is one token
        // (the dialect's registered name for xʸ; the xʸ key files it). Checked
        // first because '*' alone would otherwise swallow the first star.
        if (c === '*' && s[i + 1] === '*') { toks.push({ kind: 'op', op: '**', pos: i, len: 2 }); i += 2; continue; }
        if (c === '*' || c === '\u00D7') { toks.push({ kind: 'op', op: '*', pos: i, len: 1 }); i++; continue; }
        if (c === '/' || c === '\u00F7') { toks.push({ kind: 'op', op: '/', pos: i, len: 1 }); i++; continue; }
        if (c === '^') { toks.push({ kind: 'op', op: '^', pos: i, len: 1 }); i++; continue; }
        if (c === '%') { toks.push({ kind: 'op', op: 'pct', pos: i, len: 1 }); i++; continue; }
        // Names, then constants. An ASCII run is matched whole-word against
        // the function and verb tables first - 'cos' is the cosine, never the
        // speed of light followed by 'os' - and a run that is no table word
        // still offers the constant table its longest-first match at this
        // position ('min' is a unit; 'm\u2091' begins with the run's own 'm'
        // but resolves whole). Non-ASCII starts go straight to the atom
        // table: the Greek glyphs and subscripted units, read exactly as ALG
        // reads them.
        if (/[a-zA-Z0-9_]/.test(c)) {
            let j = i;
            while (j < n && /[a-zA-Z0-9_]/.test(s[j])) j++;
            const run = s.slice(i, j);
            if (CMD_FN1.indexOf(run) >= 0 || TWO_OP_FNS.indexOf(run) >= 0 ||
                CMD_VERBS[run] !== undefined || CMD_BIT[run] !== undefined ||
                CMD_MODE.indexOf(run) >= 0) {
                const kind = CMD_FN1.indexOf(run) >= 0 ? 'fn1'
                           : TWO_OP_FNS.indexOf(run) >= 0 ? 'fn2'
                           : CMD_BIT[run] !== undefined ? 'bit'
                           : CMD_MODE.indexOf(run) >= 0 ? 'mode' : 'verb';
                toks.push({ kind, name: run, pos: i, len: run.length });
                i = j;
                continue;
            }
            // A named user function: the word IS the call. Built-in tables
            // keep precedence (a user name can never shadow one - creation
            // refuses), so this check sits after them and before constants.
            if (userFns.has(run)) {
                toks.push({ kind: 'userfn', name: run, pos: i, len: run.length });
                i = j;
                continue;
            }
            const hit = cmdConstAt(s, i);
            if (hit) {
                toks.push({ kind: 'const', name: hit[1], pos: i, len: hit[0].length });
                i += hit[0].length;
                continue;
            }
            return { ok: false, error: 'Unknown token: ' + run, pos: i };
        }
        const hit = cmdConstAt(s, i);
        if (hit) {
            toks.push({ kind: 'const', name: hit[1], pos: i, len: hit[0].length });
            i += hit[0].length;
            continue;
        }
        return { ok: false, error: 'Unexpected character', pos: i };
    }
    return { ok: true, toks };
}

/**
 * Run one CMD command line against the live stack. Postfix, top to bottom;
 * every operation is the very code its key runs (enter/binaryOp/unaryFunc/
 * func2/the stack verbs), so a refusal's wording and the Lst X discipline are
 * the machine's own. ATOMIC: any token's refusal rolls the stack and Lst X
 * back to where the line found them - a line either runs whole or not at all.
 * @param {string} s the line text (whitespace-delimited)
 * @return {{ok: true}|{ok: false, error: string, pos: number}} pos indexes the offending token
 */
function cmdRun(s) {
    // The sentinel is editing furniture: strip it before anything reads the
    // line, so the executor, the history and any caller all see plain text.
    s = cmdStripSentinel(s);
    const tk = cmdTokenize(s);
    if (!tk.ok) return tk;
    if (!tk.toks.length) return { ok: true };
    const snap = STACK.slice();
    const lx = LASTX;
    const fail = (error, pos) => {
        STACK.length = 0;
        for (const v of snap) STACK.push(v);
        LASTX = lx;
        return { ok: false, error, pos };
    };
    for (const t of tk.toks) {
        let r;
        switch (t.kind) {
            case 'num': {
                // A base-prefixed literal enters as the number it spells:
                // BigInt carries the full 64-bit pattern (0xFFFFFFFFFFFFFFFF
                // is past any double's exact integers), and the stack keeps the
                // exact Decimal of it, as any push does. Bare digits are
                // always decimal, whichever base the ring sits on.
                const pm = /^(-?)(0[xbo])([0-9a-fA-F]+)$/.exec(t.text);
                if (pm) {
                    const p = pm[2][1].toLowerCase();
                    const big = BigInt((p === 'x' ? '0x' : p === 'o' ? '0o' : '0b') + pm[3]);
                    r = enter((pm[1] ? -big : big).toString());
                } else {
                    r = enter(t.text);
                }
                break;
            }
            case 'const': {
                const v = constant(t.name);
                if (v === undefined) return fail('Unknown constant', t.pos);
                r = attempt(() => { STACK.push(v); });
                break;
            }
            case 'op':
                if (t.op === 'pct') {
                    // '%' is the remainder of pos 1 over pos 0 - the same
                    // arithmetic the ALG binary '%' gives it (func2's mod).
                    r = func2('mod');
                } else if (t.op === '**') {
                    // '**' is power: the dialect's registered name for xʸ, and
                    // the same operation the xʸ key runs (binaryOp('^')).
                    r = binaryOp('^');
                } else {
                    r = binaryOp(t.op);
                }
                break;
            case 'fn1':
                // The register verbs ride the fn1 alphabet but run through
                // their own routines, not unArith (which has no register cases).
                if (t.name === 'SSTO') r = cmdSsto();
                else if (t.name === 'SRCL') r = cmdSrcl();
                else if (t.name === 'SCLR') r = cmdSclr();
                else r = unaryFunc(t.name);
                break;
            case 'fn2':
                // root and logBase have their own stack routines (operands
                // spoken onto the stack in order); the rest run through func2.
                r = t.name === 'root' ? root()
                  : t.name === 'logBase' ? logBase()
                  : func2(t.name);
                break;
            case 'userfn': r = ufnRun(t.name); break;
            case 'verb': r = CMD_VERBS[t.name](); break;
            case 'bit': r = CMD_BIT[t.name](); break;
            case 'mode': r = modeVerb(t.name); break;
            case 'comment': r = { ok: true }; break;   // a comment runs nothing
            default: return fail('Unknown token', t.pos);
        }
        if (!r.ok) return fail(r.error, t.pos);
    }
    return { ok: true };
}

// --- PROGRAMMER MODE -------------------------------------------------------
// Integer word arithmetic: a bit width, a signedness and a display base. The
// stack keeps holding exact Decimals and NOTHING is masked in place - the width
// and the signedness decide which values are ELIGIBLE for the bit operations and
// how every value is WRITTEN. Only the bit operations themselves produce a new
// number, and they wrap at the width; changing the base, the width or the
// signedness re-renders the stack and destroys nothing.
//
// Bit arithmetic runs on BigInt (exact for every width this mode offers, 8 to 64)
// with Decimal as the storage type, because decimal.js ships no bitwise
// methods in the bundled build. The bridge is toFixed(0), which is exact for a
// whole number at any magnitude and refuses everything else.

const PROG_BASES = ['dec', 'hex', 'oct', 'bin', 'ip'];
const PROG_RADIX = { dec: 10, hex: 16, oct: 8, bin: 2, ip: 10 };
const PROG_PREFIX = { dec: '', hex: '0x', oct: '0o', bin: '0b', ip: '' };
// Digit grouping per base: a hex word is 4 digits, a binary byte is 8 bits,
// and 3 octal digits are 9 bits. Decimal is never grouped. The IP view groups
// by octet (the dot separators are written by ipText, not by progGroup).
const PROG_GROUP = { dec: 0, hex: 4, oct: 3, bin: 8, ip: 0 };
const PROG_WIDTHS = [8, 16, 32, 64];

// The in-code user-type band and its word-code layout (Phase 4). The kernel's
// bridge stamps word types with these codes (family tag 0x100, bit 0 = signed,
// bits 1-2 = width code 0=8/1=16/2=32/3=64); the display path decodes them the
// same way so a tagged value renders at its OWN width regardless of the machine's
// live setting. The layout is a shared contract between the bridge and the
// engine - both mirror it; the engine loads before the bridge, so it keeps its
// own decoder rather than reaching across.
const INCODE_TYPE_BASE = 256;          // 0x100: the in-code band base (FLOOR)
const INCODE_TYPE_MAX = INCODE_TYPE_BASE + 256;

// The bit-field layout of an in-code user type (Phase 4b, owner decision). NOT
// one-bit-per-value (which would waste bits and allow invalid combos like w8 AND
// w16 at once); three orthogonal sub-fields, OR-ed together above the floor:
//   bits 0-2  width   0=w0(none) 1=w8 2=w16 3=w32 4=w64   (5-7 reserved)
//   bit  3    signed  0=unsigned 1=signed
//   bits 4-6  base    0=DEC 1=HEX 2=OCT 3=BIN 4=IP         (5-7 reserved)
//   code = FLOOR | width | (signed << 3) | (base << 4)
// Width is 3 bits so w0 (no restriction) is representable - the natural state of
// an untagged Decimal, and meaningful (a w0 value can still be signed and carry
// a base). The base index matches PROG_BASES order.
const UTYPE_WIDTH_BITS = 3;            // bits 0-2
const UTYPE_SIGNED_BIT = 3;            // bit  3
const UTYPE_BASE_BITS = 4;             // bits 4-6 (base index << 4)

// The base field is SHIFTED by one so 0 is reserved as "untyped" (defer to the
// bed) and DEC is 1 - a forced, explicit choice. Without the shift, DEC=0 did
// double duty as both "decimal" and "no base intent", so a utype_dec stamp could
// not force decimal against an IP/HEX bed (it fell through to the bed). The base
// index here is UTYPE_BASE_INDEX[bi], one more than PROG_BASES' index, so:
//   0 = untyped (defer to bed) | 1 = DEC | 2 = HEX | 3 = OCT | 4 = BIN | 5 = IP
const UTYPE_BASE_INDEX = { dec: 1, hex: 2, oct: 3, bin: 4, ip: 5 };
const UTYPE_BASE_NAME = ['(untyped)', 'dec', 'hex', 'oct', 'bin', 'ip'];

/** Encode width/signed/base into an in-code user type code. width is one of
 *  PROG_WIDTHS (or 0 for w0); base is a PROG_BASES name. Returns -1 for an
 *  unknown width or base. */
function wordTypeEncode(width, signed, base) {
    const wi = width === 0 ? 0 : PROG_WIDTHS.indexOf(width) + 1;   // w0 -> 0, w8 -> 1, ...
    if (wi < 0 || wi > 7) return -1;
    const bi = UTYPE_BASE_INDEX[base];
    if (bi === undefined || bi > 7) return -1;
    return INCODE_TYPE_BASE | wi | ((signed ? 1 : 0) << UTYPE_SIGNED_BIT) | (bi << UTYPE_BASE_BITS);
}

/** Decode an in-code word user type to { width, signed, base }, or null when the
 *  code is not an in-code type (outside the band, or zero = no user type).
 *  width is 0 for w0 (no restriction); base is a PROG_BASES name, or null when
 *  the base field is 0 (untyped - defer to the bed). */
function wordTypeDecode(code) {
    if (!code || code < INCODE_TYPE_BASE || code >= INCODE_TYPE_MAX) return null;
    const wi = code & 7;
    const signed = ((code >> UTYPE_SIGNED_BIT) & 1) === 1;
    const bi = (code >> UTYPE_BASE_BITS) & 7;
    return {
        width: wi === 0 ? 0 : (PROG_WIDTHS[wi - 1] || 0),
        signed: signed,
        base: bi === 0 ? null : (UTYPE_BASE_NAME[bi] || null),   // 0 = untyped
    };
}

let PROG_ON = false;
let WORD_ON = false;        // word ARITHMETIC is live: the w-tokens set it,
                            // w0 clears it, and entering or leaving the
                            // programmer bed follows the bed. The bed owns
                            // the DISPLAY (PROG_ON); the width tokens own
                            // the SEMANTICS (WORD_ON) - w8 on the scientific
                            // bed wraps + - * / into the word without moving
                            // the glass into a base, and w0 on the bed drops
                            // the arithmetic back to decimal while the bed
                            // still writes its base.
let PROG_BITS = 64;         // the word width
let PROG_SIGNED = true;     // true = 2's complement, false = unsigned
let PROG_BASE = 'dec';      // the display base
// A display-base OVERRIDE, independent of the bed's remembered PROG_BASE. The
// line modes (CMD, the alpha bed) set it to 'dec' so the stack reads as plain
// decimals whatever base the programmer bed happens to be showing - a script
// line is not a word view. A value the program stamped with settype still reads
// at its own base (that branch keys on the value's tag, not the bed). null means
// no override: the bed's own base governs. This never touches PROG_BASE, so the
// bed's setting is remembered untouched and restored when the override lifts.
let DISPLAY_BASE = null;
function setDisplayBase(base) {
    DISPLAY_BASE = (base === null || base === undefined) ? null : base;
}

// The display's user-type OVERRIDE (the arrow carousel's third state, "O").
// When set, fmtDisplay ignores every value's user-type tag and renders the whole
// stack in the bed's CURRENT view - so a script-pushed IP-labelled value reads
// as hex while the bed sits in HEX, and a word-stamped value reads as the bed
// spells it. This is the inverse of a stamp: a stamp makes ONE value keep its
// type across views; the override makes EVERY value take the bed's view for the
// moment. It never touches the stored tags - lift it and each value reads at its
// own type again. Independent of DISPLAY_BASE (the line modes' decimal override):
// that one forces a base on untagged words; this one suppresses tags entirely.
let DISPLAY_TYPE_OVERRIDE = false;
function setDisplayTypeOverride(on) { DISPLAY_TYPE_OVERRIDE = !!on; }
/** The base the stack display should use right now: the override when one is
 *  set, else the bed's base when the bed is on, else decimal. */
function effectiveBase() {
    if (DISPLAY_BASE !== null) return DISPLAY_BASE;
    return PROG_ON ? PROG_BASE : 'dec';
}
let PROG_OVF = false;       // did the last word operation wrap?
// How a NEGATIVE word reads in a word base: 'mag' writes the magnitude with a
// '-' in front (-4 reads as -0x4, the form a human can read at a glance); 'twos'
// writes the 2's-complement pattern (0xFC). The default is the magnitude - the
// pattern made everyone do the conversion in their head, and Edit was the only
// way to see the real value. Unsigned words have no negative form at all (the
// value IS the pattern), so this setting is inert there.
const PROG_NEG_FORMS = ['mag', 'twos'];
let PROG_NEG_FORM = 'mag';

// Entering or leaving the bed carries the word semantics with it; a call
// that does not change the bed leaves the width tokens' choice alone (a
// preference repaint must not silently undo a w8).
function setProg(on) {
    on = !!on;
    if (PROG_ON !== on) { PROG_ON = on; WORD_ON = on; }
    PROG_OVF = false;
}
/** Is word arithmetic live (the w-tokens, or the bed they came with)? */
function getWordOn() { return WORD_ON; }
function progState() {
    return { on: PROG_ON, word: WORD_ON, bits: PROG_BITS, signed: PROG_SIGNED,
             base: PROG_BASE, negForm: PROG_NEG_FORM };
}

// --- the mode verbs and the function-boundary frame ----------------------
// The mode verbs (w0..w64, signedness, angle) are plain global settings:
// they move the machine's state and stay moved, in a line or a body alike.
// Isolation is NOT a token's job - it is the FUNCTION BOUNDARY's. Entering
// the OUTERMOST user-function run snapshots {bits, signed, angle} onto a
// frame; leaving that run - success, refusal or error - pops the frame and
// applies it back. Nested calls push nothing (execDepth tracks the frame),
// so a save-inside-a-save cannot clobber the outer snapshot, and a body
// can never leak its settings into the machine it was called from. The
// snapshot carries the three settings the tokens move: width, signedness,
// angle. The display base and the bed are not part of it.
const MODE_FRAMES = [];
function modeFramePush() {
    MODE_FRAMES.push({ bits: PROG_BITS, signed: PROG_SIGNED, angle: ANGLE_MODE });
}
function modeFramePop() {
    const f = MODE_FRAMES.pop();
    if (f === undefined) return;
    PROG_BITS = f.bits;
    PROG_SIGNED = f.signed;
    ANGLE_MODE = f.angle;
    PROG_OVF = false;
}

const WORD_TOKENS = { w0: 0, w8: 8, w16: 16, w32: 32, w64: 64 };

/**
 * One mode verb, zero-argument: the width ring (w0..w64), signedness
 * (set_signed/set_unsigned) and angle (set_deg/set_rad). Returns { ok } or
 * { ok: false, error } - never throws, so a CMD line's atomicity story is
 * the line's own: a refusal mid-line rolls the stack, and the modes the
 * line already set stay set. Inside a user-function body the same verbs
 * move the live state, and the function boundary's frame puts it back when
 * the body ends.
 * @param {string} name
 */
function modeVerb(name) {
    if (WORD_TOKENS[name] !== undefined) {
        const w = WORD_TOKENS[name];
        if (w === 0) { WORD_ON = false; PROG_OVF = false; return { ok: true }; }
        PROG_BITS = w;
        WORD_ON = true;
        PROG_OVF = false;
        return { ok: true };
    }
    switch (name) {
        case 'set_signed':   PROG_SIGNED = true;  PROG_OVF = false; return { ok: true };
        case 'set_unsigned': PROG_SIGNED = false; PROG_OVF = false; return { ok: true };
        case 'set_deg':      ANGLE_MODE = 'deg';  return { ok: true };
        case 'set_rad':      ANGLE_MODE = 'rad';  return { ok: true };
    }
    return { ok: false, error: 'Unknown function: ' + name };
}

/**
 * The angle mode the to_/from_ converters answer to: the OUTERMOST
 * function frame's angle when a user-function body is running - the mode
 * the machine was in when the call began, no matter what the body set on
 * the way - and the live mode on a bare line or an interactive key press.
 * That is the user's own mode, which is what makes the round-trip idiom
 * work: a body that opens set_rad still converts against degrees when the
 * user was in degrees, and passes through when they were in radians.
 */
function userAngleMode() {
    return MODE_FRAMES.length
        ? MODE_FRAMES[MODE_FRAMES.length - 1].angle
        : ANGLE_MODE;
}
function getProgOvf() { return PROG_OVF; }
function clearProgOvf() { PROG_OVF = false; }

function setProgBits(bits) {
    const w = Number(bits);
    if (PROG_WIDTHS.indexOf(w) < 0) throw new Error('bad word size: ' + bits);
    PROG_BITS = w;
}
function cycleProgBits(dir) {
    const i = PROG_WIDTHS.indexOf(PROG_BITS);
    PROG_BITS = PROG_WIDTHS[(i + dir + PROG_WIDTHS.length) % PROG_WIDTHS.length];
}
function setProgSigned(signed) { PROG_SIGNED = !!signed; }
function toggleProgSigned() { PROG_SIGNED = !PROG_SIGNED; }
function setProgNegForm(form) {
    if (PROG_NEG_FORMS.indexOf(form) < 0) throw new Error('bad negative form: ' + form);
    PROG_NEG_FORM = form;
}
function setProgBase(base) {
    if (PROG_BASES.indexOf(base) < 0) throw new Error('bad base: ' + base);
    PROG_BASE = base;
}
function cycleProgBase(dir) {
    const i = PROG_BASES.indexOf(PROG_BASE);
    PROG_BASE = PROG_BASES[(i + dir + PROG_BASES.length) % PROG_BASES.length];
}

// --- word helpers, parameterized by width and signedness --------------------
// Every word operation used to read the machine's live PROG_BITS / PROG_SIGNED.
// The W-versions below take (bits, signed) explicitly so a dispatch rule can
// wrap at a VALUE's tagged width rather than the machine's; the plain versions
// are thin delegators over the live state, so every existing call site is
// unchanged and the bed behaves exactly as before.

/** The mask of a width, and the range a value must sit in to be eligible. */
function progMaskW(bits) { return (1n << BigInt(bits)) - 1n; }
function progRangeW(bits, signed) {
    const half = 1n << BigInt(bits - 1);
    return signed ? { lo: -half, hi: half - 1n }
                  : { lo: 0n, hi: (1n << BigInt(bits)) - 1n };
}
function progMask() { return progMaskW(PROG_BITS); }
function progRange() { return progRangeW(PROG_BITS, PROG_SIGNED); }

/**
 * The largest decimal exponent a value may carry and still have ANY chance of
 * fitting the live word. A word of N bits tops out at 2^N, whose decimal
 * exponent is floor(N * log10 2); a value in the band [10^e, 10^(e+1)) may be
 * below or above 2^N, so the band itself must pass through to the exact
 * comparison - only exponents strictly ABOVE this bound are impossible. For
 * 64 bits that is 19 (2^64 ~ 1.8e19), for 32 bits 9, and so on.
 */
function progMaxExponentW(bits) {
    return Math.floor(bits * Math.LN2 / Math.LN10);
}
function progMaxExponent() { return progMaxExponentW(PROG_BITS); }

/** v as a BigInt, or null when it is not a whole finite number. */
function toBigInt(v) {
    if (!(v instanceof Decimal)) v = new Decimal(v);
    if (!v.isFinite() || !v.isInteger()) return null;
    // Anti-hang net: toFixed(0) on an absurd exponent (billions of digits)
    // would freeze the machine. The eligibility gate rejects impossible values
    // first; this floor only catches a direct call with a value no word could
    // ever hold, so conversion never runs on it.
    if (v.e > 64) return null;
    try { return BigInt(v.toFixed(0)); } catch (e) { return null; }
}

/** A width's two's complement pattern of v, unsigned and always >= 0. */
function progPatternW(v, bits) {
    const b = toBigInt(v);
    return b === null ? null : BigInt.asUintN(bits, b);
}
function progPattern(v) { return progPatternW(v, PROG_BITS); }
/** Read a bit pattern back as a value under a signedness. */
function progInterpretW(pattern, bits, signed) {
    if (!signed) return new Decimal(pattern.toString());
    const half = 1n << BigInt(bits - 1);
    return new Decimal((pattern >= half ? pattern - (half << 1n) : pattern).toString());
}
function progInterpret(pattern) { return progInterpretW(pattern, PROG_BITS, PROG_SIGNED); }
/**
 * Is v a whole number the live word can hold? This is the eligibility gate: a
 * value outside it reads as decimal and the bit operations refuse it rather than
 * quietly masking, because a mask would silently rewrite somebody's operand.
 */
function progFitsW(v, bits, signed) {
    if (!(v instanceof Decimal)) v = new Decimal(v);
    // Pre-check before conversion: a value whose exponent is past the
    // word's ceiling cannot fit, so refuse it without paying for toFixed(0).
    if (v.e > progMaxExponentW(bits)) return false;
    const b = toBigInt(v);
    if (b === null) return false;
    const r = progRangeW(bits, signed);
    return b >= r.lo && b <= r.hi;
}
function progFits(v) { return progFitsW(v, PROG_BITS, PROG_SIGNED); }
// Reduce an exact result into a word. The W-version reports the wrap instead
// of setting the machine flag, so a tagged-value rule can decide what (if
// anything) the OVF latch means; progWrap keeps the bed's flag-setting exact.
function progWrapW(v, bits, signed) {
    const b = toBigInt(v);
    if (b === null) return { value: v, wrapped: false };
    const r = progRangeW(bits, signed);
    if (b >= r.lo && b <= r.hi) return { value: v, wrapped: false };
    return { value: progInterpretW(BigInt.asUintN(bits, b), bits, signed), wrapped: true };
}
/** Reduce an exact result into the live word, recording whether it wrapped. */
function progWrap(v) {
    const r = progWrapW(v, PROG_BITS, PROG_SIGNED);
    PROG_OVF = r.wrapped;
    return r.value;
}

/**
 * Word arithmetic at an EXPLICIT width and signedness - the tagged-value path.
 * Both operands must be whole numbers (the same guard the bed's word arithmetic
 * uses); division truncates toward zero; the exact result is reduced into the
 * word and the wrap is reported, not latched. Returns { value, wrapped } or
 * throws Refused, so a dispatch rule and a key share one definition.
 * @param {string} op one of '+','-','*','/'
 */
function wordArith(op, a, b, bits, signed) {
    if (toBigInt(a) === null || toBigInt(b) === null) {
        throw new Refused('Not a whole number');
    }
    let result;
    try {
        result = op === '/' ? progTruncDiv(a, b) : binArith(op, a, b);
    } catch (e) {
        throw new Refused((e && e.message) || String(e));
    }
    return progWrapW(result, bits, signed);
}

/** AND / OR / XOR: both operands must be eligible, and the stack drops. */
function progBinary(op) {
    return attempt(() => {
        // The bit operations need a width to be defined at all - under w0
        // there is no word to complement, mask or carry within, so every
        // one of them refuses rather than inventing one.
        if (!WORD_ON) throw new Refused('No word width');
        if (STACK.length < 2) throw new Refused('Stack empty');
        const b = STACK.pop(), a = STACK.pop();
        if (!progFits(a) || !progFits(b)) {
            restore(a, b);
            throw new Refused('Not a whole number in word');
        }
        const pa = progPattern(a), pb = progPattern(b);
        const r = op === 'and' ? (pa & pb) : op === 'or' ? (pa | pb) : (pa ^ pb);
        LASTX = b;
        PROG_OVF = false;
        STACK.push(progInterpret(r));
    });
}
function bitAnd() { return progBinary('and'); }
function bitOr() { return progBinary('or'); }
function bitXor() { return progBinary('xor'); }

/**
 * Width-aware bitwise or/and/xor for the SCRIPT dialect (Phase 4b). The bed's
 * bit ops need a width - a word's bit pattern is only defined within one - and
 * progBinary refuses under w0. But a script composing user-type codes
 * (`utype_w32 utype_unsigned utype_ip or or settype`) works on plain integers
 * with no width set: the codes are small integers above the floor, no word
 * semantics involved. These run the word op when a width is live and fall back
 * to the exact integer bitwise op (BigInt or/and/xor, no word reduction, no
 * overflow flag) when it is not. Registered in the bridge for the SCRIPT
 * dialect ONLY - the interactive keypad's or/and/xor keys call bitOr/bitAnd/
 * bitXor directly and keep the word behavior. not/shl/shr stay word-only: a
 * shift or complement without a width is meaningless, while or/and/xor of plain
 * integers is well-defined.
 */
function scriptBitwise(op) {
    if (WORD_ON) return progBinary(op);          // word op: { ok } via attempt
    if (STACK.length < 2) return { ok: false, error: 'Stack empty' };
    const b = STACK.pop(), a = STACK.pop();
    const ba = toBigInt(a), bb = toBigInt(b);
    if (ba === null || bb === null) {
        STACK.push(a); STACK.push(b);
        return { ok: false, error: 'Not a whole number' };
    }
    LASTX = b;
    const r = op === 'or' ? (ba | bb) : op === 'and' ? (ba & bb) : (ba ^ bb);
    STACK.push(new Decimal(r.toString()));
    return { ok: true };
}
function scriptBitOr()  { return scriptBitwise('or'); }
function scriptBitAnd() { return scriptBitwise('and'); }
function scriptBitXor() { return scriptBitwise('xor'); }

/** NOT: the 1's complement of the pattern, one operand, no stack drop. */
function bitNot() {
    return attempt(() => {
        if (!WORD_ON) throw new Refused('No word width');
        if (STACK.length < 1) throw new Refused('Stack empty');
        const a = popSetLastX();
        if (!progFits(a)) throw new Refused('Not a whole number in word');
        PROG_OVF = false;
        STACK.push(progInterpret((~progPattern(a)) & progMask()));
    });
}

/**
 * Shifts. The uncounted faces move one bit; the counted ones take the count off
 * the stack first, spoken in RPN order (value, then count). A count is unsigned:
 * direction lives in the key, never in the sign of a number. A count of the width
 * or more shifts everything out, which is the arithmetic answer and not an error;
 * a negative or fractional count is refused.
 * @param {'shl'|'shr'|'nshl'|'nshr'} name
 */
function progShift(name) {
    const counted = name.charAt(0) === 'n';
    return attempt(() => {
        if (!WORD_ON) throw new Refused('No word width');
        let count = 1;
        if (counted) {
            if (STACK.length < 1) throw new Refused('Stack empty');
            const c = STACK.pop();
            if (!c.isFinite() || !c.isInteger() || c.isNegative()) {
                throw new Refused('Bad shift count');
            }
            count = c.gt(PROG_BITS) ? PROG_BITS : Number(c.toString());
        }
        if (STACK.length < 1) throw new Refused('Stack empty');
        const a = STACK.pop();
        if (!progFits(a)) {
            if (counted) restore(a, new Decimal(count));
            throw new Refused('Not a whole number in word');
        }
        const pat = progPattern(a);
        const left = name === 'shl' || name === 'nshl';
        let r, wrapped = false;
        if (left) {
            const exact = pat << BigInt(count);
            r = exact & progMask();
            wrapped = (exact >> BigInt(PROG_BITS)) !== 0n;
        } else {
            // Logical: the vacated bits are zeros. Arithmetic (sign-preserving)
            // shift is a separate operation and does not live on this face.
            r = count >= PROG_BITS ? 0n : (pat >> BigInt(count));
        }
        LASTX = a;
        PROG_OVF = wrapped;
        STACK.push(progInterpret(r));
    });
}
function bitShl() { return progShift('shl'); }
function bitShr() { return progShift('shr'); }
function bitNshl() { return progShift('nshl'); }
function bitNshr() { return progShift('nshr'); }

/**
 * The stack-line text for v in the live base, or null when it is NOT written in
 * that base - a fraction, or a whole number the live word cannot hold. Both fall
 * to the decimal path, which is the rule: an ineligible value reads as decimal,
 * never in a base it does not fit. Grouping is separated by a thin space so the
 * host can widen or narrow the gap without re-deriving the digits.
 */
// The live base's digit grouping (hex 4, binary 8, octal 3, decimal none), joined
// with the thin space the host widens. Shared by the pattern and magnitude forms.
function progGroup(digits) {
    const g = PROG_GROUP[PROG_BASE];
    if (g <= 0) return digits;
    const parts = [];
    for (let i = digits.length; i > 0; i -= g) {
        parts.unshift(digits.slice(Math.max(0, i - g), i));
    }
    return parts.join('\u2009');
}

/**
 * The IP view's spelling of a word: the word's BITS read as octets, most
 * significant first. An octet is a BYTE - eight bits - so the split happens on
 * the binary value, not on the decimal digits: 32 bits reads nnn.nnn.nnn.nnn
 * (the IPv4 form), 16 bits reads nnn.nnn, 8 bits reads nnn. The octets are
 * zero-padded to the word's whole octet count so every bit of the word shows
 * (3232235777 reads 192.168.1.1, never 3.232.235.777 - decimal groups of three
 * are not octets). A magnitude: the '-' sits in front, exactly like the hex
 * view's -0x4.
 */
function ipText(bv, width) {
    // `width` is the word width the octets spell out; it defaults to the bed's
    // live PROG_BITS (the interactive IP view), but the tagged-value display path
    // (wordText) passes the TAG's width so a w32 value reads four octets even
    // while the bed sits at w64. The width is rounded UP to whole octets, so a
    // non-octet-aligned width still spells the full word.
    const w = width || PROG_BITS;
    const neg = bv < 0n;
    const mag = neg ? -bv : bv;
    // The word's bits, most significant first, as whole octets.
    let bits = mag.toString(2);
    // Pad to whole bytes so every bit of the word shows (a 32-bit word reads
    // four octets even when the value is small: 255 reads 000.000.000.255).
    const bytes = Math.ceil(w / 8);
    if (bits.length > bytes * 8) bits = bits.slice(-bytes * 8);
    if (bits.length < bytes * 8) bits = '0'.repeat(bytes * 8 - bits.length) + bits;
    const octets = [];
    for (let i = bits.length; i > 0; i -= 8)
        octets.unshift(parseInt(bits.slice(Math.max(0, i - 8), i), 2).toString(10));
    return (neg ? '-' : '') + octets.join('.');
}
function progText(v, base) {
    // base defaults to the bed's own; the line's decimal override passes
    // 'dec', which returns null here so the value reads as plain decimal.
    if (base === undefined) base = PROG_BASE;
    if (!PROG_ON || base === 'dec') return null;
    if (!progFits(v)) return null;
    // The IP view: the word's bits read as dotted octets, the most significant
    // bits first. A magnitude - the '-' sits in front, exactly like the hex
    // view's -0x4; the value's own bits are what they are.
    if (base === 'ip') {
        // The magnitude form reads the VALUE's own magnitude as octets (-1 is
        // -0.0.0.1, the size with a minus in front); the pattern form reads the
        // word's bits (the 2's-complement pattern, what a machine sees: -1 at
        // 32 bits is 255.255.255.255). Exactly the hex view's two readings.
        // The magnitude is passed as a BigInt and the sign as a flag: Decimal's
        // neg() is NOT relied on here (the bundled build's neg() normalises the
        // sign away on this path - toBigInt(v.neg()) reads back positive), so
        // the magnitude comes from toFixed and the minus from isNegative, the
        // same two readings the hex branch takes.
        if (PROG_SIGNED && v.isNegative() && !v.isZero() && PROG_NEG_FORM === 'mag')
            return '-' + ipText(toBigInt(v.abs()));
        return ipText(progPattern(v));
    }
    const radix = PROG_RADIX[base];
    // A NEGATIVE word in signed mode has two readable forms, and the setting
    // picks: the MAGNITUDE with a '-' in front (the default - '-0x4' for -4,
    // readable at a glance), or the 2's-COMPLEMENT pattern ('twos' - '0xFC', the
    // form a machine sees). Unsigned words never reach the negative arm: an
    // ineligible negative already returned null above, so v >= 0 here.
    if (PROG_SIGNED && v.isNegative() && !v.isZero() && PROG_NEG_FORM === 'mag') {
        // The magnitude: |v| in the base, U N P A D D E D (the magnitude of -7 is
        // 7, not 0x0000000000000007 - padding it would re-bury the readable form
        // under zeros), still grouped like every other stack figure.
        let digits = progPattern(v.neg()).toString(radix);
        if (base === 'hex') digits = digits.toUpperCase();
        return '-' + PROG_PREFIX[base] + progGroup(digits);
    }
    // The pattern form: the word's bits, padded to a whole number of groups where
    // the width allows it so a word shows every bit (8/16/32/64 are all multiples
    // of 4 and 8; octal's group of 3 does not divide those widths, so octal is
    // left unpadded). Positive values and 'twos' negatives both read this way.
    let digits = progPattern(v).toString(radix);
    if (base === 'hex') digits = digits.toUpperCase();
    if (base === 'hex') digits = digits.padStart(PROG_BITS / 4, '0');
    else if (base === 'bin') digits = digits.padStart(PROG_BITS, '0');
    return PROG_PREFIX[base] + progGroup(digits);
}

/**
 * Render a value at an EXPLICIT base, width and signedness - the tagged-value
 * display path (Phase 4). A value carrying a word user type renders at its OWN
 * width and signedness regardless of the machine's live setting, because the
 * tag travels with the data: the whole point of stamping w32 on a value is that
 * it reads as a 32-bit word even while the bed sits at w64 or in decimal view.
 *
 * This mirrors progText's spelling rules (prefix, grouping, the magnitude-vs-
 * twos negative forms, the dotted-octet IP view) but reads the base/width/
 * signed from arguments instead of the PROG_* globals, and groups/pads to the
 * TAG's width. Returns null when the value is not a whole number the tag's word
 * can hold (it then reads as plain decimal, the same fallback progText uses).
 *
 * @param {Decimal} v the value
 * @param {string} base one of dec/hex/oct/bin/ip
 * @param {number} bits the word width (8/16/32/64)
 * @param {boolean} signed the word's signedness
 * @param {string} negForm 'mag' (magnitude with a '-') or 'twos' (pattern)
 */
function wordText(v, base, bits, signed, negForm) {
    if (!(v instanceof Decimal)) v = new Decimal(v);
    if (!progFitsW(v, bits, signed)) return null;
    const radix = PROG_RADIX[base];
    const prefix = PROG_PREFIX[base];
    const group = PROG_GROUP[base];
    const groupDigits = (digits) => {
        if (group <= 0) return digits;
        const parts = [];
        for (let i = digits.length; i > 0; i -= group)
            parts.unshift(digits.slice(Math.max(0, i - group), i));
        return parts.join('\u2009');
    };
    // The IP view reads the word's BITS as octets, most significant first, padded
    // to the tag's whole octet count - the same spelling progText's IP arm uses,
    // at the tag's width.
    if (base === 'ip') {
        // The tag's OWN width spells the octets (ipText defaults to the bed's
        // PROG_BITS, which would be wrong for a tag at a different width).
        if (signed && v.isNegative() && !v.isZero() && negForm === 'mag')
            return '-' + ipText(toBigInt(v.abs()), bits);
        return ipText(progPatternW(v, bits), bits);
    }
    // A negative word in signed mode: the magnitude with a '-' in front (the
    // default), or the 2's-complement pattern. Unsigned never reaches the
    // negative arm (an ineligible negative returned null above).
    if (signed && v.isNegative() && !v.isZero() && negForm === 'mag') {
        let digits = progPatternW(v.neg(), bits).toString(radix);
        if (base === 'hex') digits = digits.toUpperCase();
        return '-' + prefix + groupDigits(digits);
    }
    let digits = progPatternW(v, bits).toString(radix);
    if (base === 'hex') {
        digits = digits.toUpperCase();
        digits = digits.padStart(bits / 4, '0');
    } else if (base === 'bin') {
        digits = digits.padStart(bits, '0');
    }
    return prefix + groupDigits(digits);
}

/**
 * Arithmetic in programmer mode: both operands must be whole numbers, and the
 * result is reduced into the word with the overflow flag set when it did not fit.
 * Division truncates toward zero, as integer division does everywhere.
 */
function progArithGuard(a, b) {
    if (toBigInt(a) === null || toBigInt(b) === null) {
        throw new Refused('Not a whole number');
    }
}
function progTruncDiv(a, b) {
    if (b.isZero()) throw new Refused('Div by zero');
    return new Decimal(a.div(b).toFixed(0, Decimal.ROUND_DOWN));
}

// --- UNDO / REDO ----------------------------------------------------------
// A rolling history of STACK snapshots, so a mis-step rolls the machine back
// without a LastX detour. One snapshot is the pair { stack, lastX }: Lst X is
// the other half of "the stack's state" (the session blob stores them together,
// and arithmetic is the only thing that moves it), so the two always travel as
// one unit. Registers are NOT in a snapshot - they are durable storage with
// their own save/restore path, and rolling them back would undo a deliberate
// store. The entry line is not either: it is typing in progress, and the
// refusal-undo (commitForOp/runRefused) already owns its story.
//
// Two logs form ONE timeline. A snapshot pushed by a new operation clears the
// redo log - anything typed after an undo starts writing at that level and
// dumps the futures above it, the way every editor's history works. A tree of
// possible futures has no place on a calculator with no UI to draw one.
//
// The host marks a step by taking snapshotNow() before an operation, running
// it, and pushing the snapshot only if snapshotsDiffer() says the stack moved.
// That comparison is what keeps the log honest: a refusal restores the stack
// (the engine's total-operation contract), a mover given too few levels is a
// silent no-op, and a mode verb touches neither the stack nor Lst X - none of
// them leave an entry behind.
//
// Recording suspends through a depth counter, not a boolean, so a suspension
// inside a suspension (a user-function body running while the self-test drives
// the bed) cannot re-enable recording on the inner exit. Two consumers raise
// it: the outermost user-function frame (a macro is ONE undo step, never a
// trail of its instructions) and the self-test run (its presses must not pollute
// the user's log). Neither is user-facing; there is no key and no preference.

const UNDO_MAX = 10;          // levels held; a stack level is ~40 bytes of text
let UNDO_LOG = [];            // { stack: Decimal[], lastX } - oldest first
let REDO_LOG = [];            // same shape - the most recently undone is last
let SNAP_SUSPENDED = 0;       // > 0 = recording off

/** A copy of the stack and Lst X, as one restorable unit. */
function snapshotNow() { return { stack: STACK.slice(), lastX: LASTX }; }

/** Did an operation move the machine? Numeric equality, so a value rewritten
 *  to the same number (negate of zero) reads as no change. */
function snapshotsDiffer(a, b) {
    if (a.stack.length !== b.stack.length) return true;
    for (let i = 0; i < a.stack.length; i++)
        if (!a.stack[i].eq(b.stack[i])) return true;
    if ((a.lastX === null) !== (b.lastX === null)) return true;
    return a.lastX !== null && !a.lastX.eq(b.lastX);
}

/** File a pre-operation snapshot: it becomes the newest undo step, and any
 *  redo timeline above the current point is dumped. Oldest levels fall off
 *  the bottom past the cap. */
function pushSnapshot(s) {
    UNDO_LOG.push(s);
    if (UNDO_LOG.length > UNDO_MAX) UNDO_LOG.shift();
    REDO_LOG.length = 0;
}

/** Put a snapshot back. Empties the stack IN PLACE (hosts hold stackRef()). */
function restoreSnapshot(s) {
    STACK.length = 0;
    for (const v of s.stack) STACK.push(v);
    LASTX = s.lastX;
}

/** Step the machine back one level. Refuses when there is nothing to undo. */
function undo() {
    if (!UNDO_LOG.length) return { ok: false, error: 'Nothing to undo' };
    const s = UNDO_LOG.pop();
    REDO_LOG.push(snapshotNow());
    restoreSnapshot(s);
    return { ok: true };
}

/** Step forward again, reversing the last undo. Refuses when the redo log is
 *  empty - which, after any new operation, is always. */
function redo() {
    if (!REDO_LOG.length) return { ok: false, error: 'Nothing to redo' };
    const s = REDO_LOG.pop();
    UNDO_LOG.push(snapshotNow());
    restoreSnapshot(s);
    return { ok: true };
}

/** Empty both logs. AC and a session restore call this: the machine has been
 *  reset, and a snapshot of the old stack would be time travel, not undo. */
function clearUndoLog() { UNDO_LOG.length = 0; REDO_LOG.length = 0; }
function undoDepth() { return UNDO_LOG.length; }
function redoDepth() { return REDO_LOG.length; }

/** Suspend / resume recording. Counter-based so nested suspensions balance. */
function suspendSnapshots() { SNAP_SUSPENDED++; }
function resumeSnapshots() { if (SNAP_SUSPENDED > 0) SNAP_SUSPENDED--; }
function snapshotsSuspended() { return SNAP_SUSPENDED > 0; }

/**
 * @namespace RPN.Engine
 * Numeric core of PocketRPN: the register stack, its operations, the constant
 * library, and the display formatter. No DOM, no storage, no timers.
 */
const Engine = {
    // configuration
    getPrecision, setPrecision, setPrecisionChangeHook,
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
    // undo / redo: the rolling stack-snapshot history and its recording gate
    UNDO_MAX,
    snapshotNow, snapshotsDiffer, pushSnapshot, restoreSnapshot,
    undo, redo, clearUndoLog, undoDepth, redoDepth,
    suspendSnapshots, resumeSnapshots, snapshotsSuspended,
    // operations - each returns { ok: true } or { ok: false, error }
    enter, negate, modArith, percentChange,
    binaryOp, unaryFunc, func2, ran, root, logBase,
    // the canonical function alphabets the tokenizers derive from
    UNARY_FNS, TWO_OP_FNS,
    // ALG mode: tokenize / shunting-yard / atomic expression evaluation
    algTokenize, algImplicitMul, algToPostfix, algEvaluate,
    // CMD mode: command-line tokenize / atomic postfix execution
    cmdTokenize, cmdRun,
    // The CMD sentinel and the built-in vocabulary (the entry line's editing
    // furniture and its paste/copy word list).
    CMD_SENTINEL, cmdIsBuiltin, cmdStripSentinel,
    dup, over, swap, rollDown, rollUp, rotDown, rotUp,
    drop, nip, tuck, nPick, nDrop, nRollDown, nRollUp, pushDepth,
    // registers: ten keyed slots plus the extended ones SSTO/SRCL address by number
    KEYED_REGISTERS: 10,
    regGet, regSet, clearEveryRegister, clearKeyedRegisters, regNumberFromStack,
    extRegEntries, rowText,
    // the register verbs as the CMD line speaks them (the bridge registers them
    // under the same names for the kernel's dictionary)
    cmdSsto, cmdSrcl, cmdSclr,
    // named user functions: the registry (body + description), the name
    // rule, the taken-probe, and the run bridge cmdRun/algEvaluate resolve
    // names through
    ufnGet, ufnDescGet, ufnSet, ufnDelete, ufnEntries, clearUserFns, setUfnChangeHook, setBodyRunner,
    ufnNameOk, ufnNameTaken, ufnRun, ufnRunBody,
    // constants
    constant, constantIds, constantText, constPreview, rebuildConsts,
    constSymbol, symbolForText,
    // programmer mode: word width, signedness, base, and the bit operations
    setProg, progState, getProgOvf, clearProgOvf,
    setProgBits, cycleProgBits, setProgSigned, toggleProgSigned,
    setProgNegForm, PROG_NEG_FORMS,
    setProgBase, cycleProgBase, setDisplayBase,
    bitAnd, bitOr, bitXor, bitNot, bitShl, bitShr, bitNshl, bitNshr,
    progFits, progText, ipText, PROG_BASES, PROG_WIDTHS,
    // The tagged-value word path: arithmetic at an explicit width/signedness,
    // and the parameterized helpers the Palice bridge's word-type rules use.
    wordArith, progFitsW, progWrapW, progInterpretW, progPatternW, progRangeW, progMaskW,
    // the word user-type codec (encode a {width,signed,base} stamp, decode a code)
    // and the display's user-type override (the arrow carousel's "O" state)
    wordTypeEncode, wordTypeDecode, setDisplayTypeOverride,
    // the width-aware script bitwise ops (Phase 4b): composing user-type codes
    scriptBitOr, scriptBitAnd, scriptBitXor,
    // Decimal comparison / min / max / logic (merge plan 6.2): the bridge
    // registers these as dispatch rules over TYPE_DECIMAL operands
    cmpDec, minMaxDec, truthDec, andDec, orDec, notDec,
    // the mode verbs and the mode-relative converters: the w-ring, the
    // signedness and angle setters, the save/restore slot, and the angle the
    // to_/from_ family answers to
    modeVerb, getWordOn, userAngleMode,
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
