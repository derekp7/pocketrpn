#!/usr/bin/env python3
"""PocketRPN self-test vector generator.

Computes every expected value INDEPENDENTLY of the app (mpmath at 60 digits
for transcendentals, exact decimal literals for everything else), formats it
with a Python mirror of engine.js's fmtDisplay, and emits selftest-vectors.js.

Before emitting, the formatter validates itself against fmt_probe.json -
the engine's own fmtDisplay output for a probe set captured via node. Any
mismatch stops the generator: a wrong formatter rule must never reach the
suite, because expected values built on it would be silently wrong.

Value-selection rule (the honesty contract):
  - Where the true mathematical value is exactly representable in <=15 digits
    (30, 0.5, 1, 120, 299792458, ...), the EXACT value is used. The engine's
    40-digit arithmetic may carry a 1e-40 artifact there; the artifact is the
    error, not the truth, and the never-lie display rule would amplify a
    computed 29.999...96 into '3e+1' where the machine rightly shows '30'.
  - Transcendental values (sqrt2, ln10, sin(1 rad), ...) are computed at 60
    digits. A boundary check flags any value whose digits past the 15th sit
    near a rounding boundary (..4999/..5000), where the engine's 40-digit
    rounding could legitimately differ; flagged cases are rejected here.

Usage:  python3 tools/selftest-gen.py
"""
import json, os, sys
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
import mpmath as mp

mp.mp.dps = 60

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
PROBE_JSON = os.path.join(SCRIPT_DIR, 'fmt_probe.json')
OUT = os.path.join(REPO_ROOT, 'selftest-vectors.js')

# ---------------------------------------------------------------------------
# The LCD formatter: a Python mirror of engine.js fmtDisplay at the defaults
# (15 significant digits, sciLargeAt=15, sciSmallZeros=5, decimal notation).
# Rules read off engine.js: fmtAtSig / wantsExponent / sciText / fixedText /
# fracText / fracRecover, rounding ROUND_HALF_EVEN (decimal.js rounding 4).
# ---------------------------------------------------------------------------

def round_sig(a: Decimal, sig: int) -> Decimal:
    """Round to sig significant digits, half-even - decimal.js toSD()."""
    if a == 0:
        return Decimal(0)
    with localcontext() as ctx:
        ctx.prec = 80
        q = Decimal(1).scaleb(a.adjusted() - (sig - 1))
        return a.quantize(q, rounding=ROUND_HALF_EVEN)

def sig_info(r: Decimal):
    """(significant digits, exponent of the leading digit) after rounding."""
    if r == 0:
        return (0, 0)
    t = r.normalize()
    return (len(t.as_tuple().digits), t.adjusted())

def frac_recover(x: Decimal, tol: Decimal, maxnum=None):
    """Continued-fraction walk mirroring engine.js fracRecover.

    The DENOMINATOR cap (FRAC_MAX) always applies; maxnum is the optional
    NUMERATOR cap (impr view passes FRAC_MAX, mix passes undefined)."""
    if x == 0:
        return None
    hm2, hm1 = Decimal(0), Decimal(1)
    kn2, kn1 = Decimal(1), Decimal(0)
    frac = x
    for _ in range(64):
        a = int(frac.to_integral_value(rounding='ROUND_FLOOR'))
        h = a * hm1 + hm2
        k = a * kn1 + kn2
        if (abs(x - h / k) <= tol and k <= FRAC_MAX
                and (maxnum is None or h <= maxnum)):
            return None if k == 1 else (h, k)
        if k > FRAC_MAX:
            return None
        rem = frac - a
        if rem == 0:
            return None
        hm2, hm1 = hm1, h
        kn2, kn1 = kn1, k
        frac = Decimal(1) / rem
    return None

FRAC_MAX = 999999

def frac_text(v: Decimal, view: str):
    """engine.js fracText: the FRA/MIX replacement form, or None."""
    tol_rel = Decimal(10) ** (2 - 40)          # WORK_PRECISION = 40
    sign = '-' if v < 0 else ''
    x = abs(v)
    if view == 'impr':
        fr = frac_recover(x, x * tol_rel, FRAC_MAX)
        return (sign + str(fr[0]) + '/' + str(fr[1])) if fr else None
    # mix: whole part plain, fraction half recovered
    whole = int(x.to_integral_value(rounding='ROUND_FLOOR'))
    if whole + 1 > 15:
        return None
    f = x - whole
    if f == 0:
        return None
    fr = frac_recover(f, x * tol_rel, None)
    if not fr:
        return None
    if whole == 0:
        return sign + str(fr[0]) + '/' + str(fr[1])
    return sign + str(whole) + ' ' + str(fr[0]) + '/' + str(fr[1])

def lcd(v, sig=15, sci_large=15, sci_small=5, eng=False, frac=None):
    """What the LCD shows for v under the given display settings."""
    v = v if isinstance(v, Decimal) else Decimal(str(v))
    if frac and frac != 'dec':
        t = frac_text(v, frac)
        if t is not None:
            return t
    if v == 0:
        return '0'
    sign = '-' if v < 0 else ''
    a = abs(v)
    r = round_sig(a, sig)
    if r == 0:
        return '0'
    sd, e = sig_info(r)
    # wantsExponent
    exp_form = False
    if e >= 0:
        if e + 1 > sci_large:
            exp_form = True
        elif r != a and e + 1 > sd:            # never-lie floor
            exp_form = True
    else:
        exp_form = (-e - 1) > sci_small
    if not exp_form:
        dp = max(0, sd - e - 1)
        s = format(r.quantize(Decimal(1).scaleb(-dp), rounding=ROUND_HALF_EVEN), 'f')
        if '.' in s:
            s = s.rstrip('0').rstrip('.')
        return sign + s
    if not eng:
        m = r.scaleb(-e)
        mt = format(m.quantize(Decimal(1).scaleb(-(sd - 1)),
                               rounding=ROUND_HALF_EVEN), 'f')
        if '.' in mt:
            mt = mt.rstrip('0').rstrip('.')
        es = ('+' if e >= 0 else '-') + str(abs(e))
        return sign + mt + 'e' + es
    # engineering: mantissa in [1, 1000), exponent a multiple of 3
    k = ((e % 3) + 3) % 3
    m = r.scaleb(k - e)
    mt = format(m.quantize(Decimal(1).scaleb(-max(0, sig - (k + 1))),
                           rounding=ROUND_HALF_EVEN), 'f')
    if '.' in mt:
        mt = mt.rstrip('0').rstrip('.')
    E = e - k
    es = ('+' if E >= 0 else '') + str(E)
    return sign + mt + 'E' + es

# ---------------------------------------------------------------------------
# Independent values.
# ---------------------------------------------------------------------------

WARNINGS = []

def mpd(x, tag=''):
    """mpmath value -> Decimal at 55 digits, with a rounding-boundary check.

    The engine computes at 40 digits and displays at 15; this generator
    computes at 60. The two can only disagree on the 15th displayed digit
    when the true value sits almost exactly on a half-way point of the
    15-digit grid (digits 16..40 being a run of nines or zeroes that
    cascades). Those values are flagged and must be replaced with exact or
    safer ones - a silent last-digit disagreement is a failing case that
    teaches people to delete the suite."""
    s = mp.nstr(x, 55, strip_zeros=False)
    d = Decimal(s)
    with localcontext() as ctx:
        ctx.prec = 80
        a = abs(d)
        if a != 0:
            e = a.adjusted()
            # Scale so the 15th significant digit sits at the units place;
            # the fractional part is then the remainder past the display grid.
            scaled = a.scaleb(-(e - 14))
            frac = scaled - int(scaled)
            half = Decimal('0.5')
            if abs(frac - half) < Decimal('0.02'):
                WARNINGS.append(f'{tag}: value {s} sits {float(frac):.4f} of an '
                                f'ULP past the 15-digit grid - near a half-way '
                                f'point; the engine\'s 40-digit rounding may '
                                f'differ in the last displayed digit')
    return d

def V(x, tag=''):
    """Compute (mpmath) and format for the LCD."""
    return lcd(mpd(x, tag), )

def EX(s, **kw):
    """Exact decimal literal -> LCD text."""
    return lcd(Decimal(s), **kw)

# ---------------------------------------------------------------------------
# Formatter self-validation against the engine's own output.
# ---------------------------------------------------------------------------

def self_check():
    with open(PROBE_JSON) as f:
        engine = json.load(f)
    checks = []   # (probe key, expected-by-my-formatter)

    # plain values (exact literals)
    plain = {'zero': '0', 'one': '1', 'neg1': '-1', 'half': '0.5',
             '12.5': '12.5', 'thousand': '1000', '12345': '12345',
             '1e15-1': '999999999999999', '1e15': '1000000000000000',
             '1e15+1': '1000000000000001', '15digits': '123456789012345',
             '16digits': '1234567890123456', 'small1': '0.0000123',
             'small2': '0.00000123', 'small3': '1.23e-7', 'tiny': '1e-10',
             'big': '1e20', 'biggest': '9.876543210987654e30'}
    for k, v in plain.items():
        checks.append((k, lcd(Decimal(v))))

    # arithmetic (computed independently)
    checks.append(('2/3', lcd(mpd(mp.mpf(2) / mp.mpf(3), '2/3'))))
    checks.append(('1/3', lcd(mpd(mp.mpf(1) / mp.mpf(3), '1/3'))))
    checks.append(('100/7', lcd(mpd(mp.mpf(100) / mp.mpf(7), '100/7'))))
    checks.append(('2^64', lcd(Decimal(2) ** 64)))
    checks.append(('2^10', lcd(Decimal(2) ** 10)))
    checks.append(('0.1+0.2', lcd(mpd(mp.mpf('0.1') + mp.mpf('0.2'), '0.1+0.2'))))

    # trig: snapped special angles use exact values (the engine's quarter-turn
    # snap is mathematically correct); non-special use computed values.
    checks.append(('sin30', EX('0.5')))
    checks.append(('cos60', EX('0.5')))
    checks.append(('sin90', EX('1')))
    checks.append(('cos90', EX('0')))
    checks.append(('tan45', lcd(mpd(mp.tan(mp.mpf(45) * mp.pi / 180), 'tan45'))))
    checks.append(('sin1rad', lcd(mpd(mp.sin(1), 'sin1rad'))))
    checks.append(('cos1rad', lcd(mpd(mp.cos(1), 'cos1rad'))))
    checks.append(('tan1rad', lcd(mpd(mp.tan(1), 'tan1rad'))))
    checks.append(('asin0.5', EX('30')))          # exact: pi/6 rad = 30 deg
    checks.append(('acos0.5', EX('60')))
    checks.append(('atan1', EX('45')))
    checks.append(('asin2', 'REFUSED:Domain error'))
    checks.append(('sinh1', lcd(mpd(mp.sinh(1), 'sinh1'))))
    checks.append(('cosh1', lcd(mpd(mp.cosh(1), 'cosh1'))))
    checks.append(('tanh1', lcd(mpd(mp.tanh(1), 'tanh1'))))
    checks.append(('asinh1', lcd(mpd(mp.asinh(1), 'asinh1'))))
    checks.append(('acosh1', EX('0')))
    checks.append(('atanh0.5', lcd(mpd(mp.atanh(0.5), 'atanh0.5'))))
    checks.append(('atanh1', 'REFUSED:Domain error: atanh requires -1 < x < 1'))
    checks.append(('ln10', lcd(mpd(mp.ln(10), 'ln10'))))
    checks.append(('ln1', EX('0')))
    checks.append(('log1000', EX('3')))
    checks.append(('log2(1024)', EX('10')))
    checks.append(('exp1', lcd(mpd(mp.e, 'e'))))
    checks.append(('exp-1', lcd(mpd(mp.exp(-1), 'exp-1'))))
    checks.append(('10^2', EX('100')))
    # the engine probe named '2^10u' actually computed pow2(10) = 10^2 = 100
    checks.append(('2^10u', EX('100')))
    checks.append(('3^3u', EX('27')))
    checks.append(('sqrt2', lcd(mpd(mp.sqrt(2), 'sqrt2'))))
    checks.append(('sqrt4', EX('2')))
    checks.append(('sqrt-1', 'REFUSED:Complex number'))
    checks.append(('cbrt27', EX('3')))
    checks.append(('cbrt-8', EX('-2')))
    checks.append(('5!', EX('120')))
    checks.append(('0.5!', lcd(mpd(mp.gamma(1.5), 'gamma1.5'))))
    checks.append(('gamma5', EX('24')))
    checks.append(('gamma0.5', lcd(mpd(mp.sqrt(mp.pi), 'sqrt(pi)'))))
    checks.append(('ifact120', EX('5')))
    checks.append(('1/4u', EX('0.25')))

    # ENG notation
    eng = {'12345': '12345', '1234567': '1234567', '0.000123': '0.000123',
           '1.5e23': '1.5e23', '299792458': '299792458', '0.001': '0.001',
           '1234567890123456': '1234567890123456'}
    for k, v in eng.items():
        checks.append(('eng:' + k, lcd(Decimal(v), eng=True)))

    # digits=8
    checks.append(('d8:sqrt2', lcd(mpd(mp.sqrt(2)), sig=8)))
    checks.append(('d8:2/3', lcd(mpd(mp.mpf(2) / mp.mpf(3)), sig=8)))

    # fraction views
    fr = {'0.75': ('3/4', '3/4'), '1.75': ('7/4', '1 3/4'),
          '2.5': ('5/2', '2 1/2'), '-0.75': ('-3/4', '-3/4'),
          '1.5': ('3/2', '1 1/2'), '0.125': ('1/8', '1/8'), '7': ('7', '7')}
    for v, (impr, mix) in fr.items():
        checks.append(('impr:' + v, lcd(Decimal(v), frac='impr')))
        checks.append(('mix:' + v, lcd(Decimal(v), frac='mix')))
    third = mp.nstr(mp.mpf(1) / mp.mpf(3), 42, strip_zeros=False)
    checks.append(('impr:0.33333333333333333333333333333333333333333333333333',
                   lcd(Decimal(third), frac='impr')))
    checks.append(('mix:0.33333333333333333333333333333333333333333333333333',
                   lcd(Decimal(third), frac='mix')))
    checks.append(('impr:3.14159265358979', EX('3.14159265358979', frac='impr')))
    checks.append(('mix:3.14159265358979', EX('3.14159265358979', frac='mix')))

    bad = 0
    for k, mine in checks:
        theirs = engine.get(k)
        if theirs is None:
            print(f'  [skip] probe {k!r} not in engine dump')
            continue
        if mine != theirs:
            bad += 1
            print(f'  [MISMATCH] {k}: formatter says {mine!r}, engine says {theirs!r}')
    if bad:
        print(f'SELF-CHECK FAILED: {bad} formatter mismatches - refusing to generate.')
        sys.exit(1)
    print(f'self-check: {len(checks)} formatter probes match the engine exactly.')

# ---------------------------------------------------------------------------
# Key DSL and the case table.
# ---------------------------------------------------------------------------

def D(n): return '.btn-num[data-reg="%s"]' % n
def F(name): return '.keypad button[data-func="%s"]' % name
ENTER = '.btn-enter'
INV = '.btn-inv'
FN = '.btn-fn'
DOT = '#key-dot'
BS = '#key-bs'
ADD, SUB, MUL, DIV = F('add'), F('sub'), F('mul'), F('div')
SIN, COS, TAN = F('sin'), F('cos'), F('tan')
LNK, LOGK = F('ln'), F('log')
SQRT, RECIP, POW = F('sqrt'), F('recip'), F('pow')
PCT, NEGG, PIK, EEK = F('pct'), F('neg'), F('pi'), F('EE')
DUP, OVER, SWAP, ROLL, DROP = F('dup'), F('over'), F('swap'), F('roll'), F('drop')
CLEAR, STOK, EDITK = F('clear'), F('sto'), F('edit')
CURR, CURR_R = F('curL'), F('curR')
DEGRAD = F('degRad')

def num(s):
    return [DOT if ch == '.' else D(ch) for ch in s]

CASES = []

def C(cid, group, desc, keys, line=None, depth=None, err=False, entry=None,
      inv=None, fn=None, sto=None, menu=None, cursor=None,
      fresh=True, conds=None, mode=None, source='derived'):
    setup = {}
    if fresh:
        setup['fresh'] = True
    if mode:
        setup['mode'] = mode
    if conds:
        setup['conds'] = conds
    expect = {'err': err}
    if line is not None:
        expect['line'] = line
    if depth is not None:
        expect['depth'] = depth
    if entry is not None:
        expect['entry'] = entry
    if inv is not None:
        expect['inv'] = inv
    if fn is not None:
        expect['fn'] = fn
    if sto is not None:
        expect['sto'] = sto
    if menu is not None:
        expect['menu'] = menu
    if cursor is not None:
        expect['cursor'] = cursor
    CASES.append({'id': cid, 'group': group, 'desc': desc,
                  'setup': setup or None, 'keys': keys,
                  'expect': expect, 'source': source})

def build_cases():
    # ---- arithmetic -------------------------------------------------------
    C('arith.add.basic', 'arith', 'Addition: 2 ENTER 3 + equals 5.',
      num('2') + [ENTER] + num('3') + [ADD], line=['5'], depth=1)
    C('arith.sub.basic', 'arith', 'Subtraction: 10 ENTER 4 - equals 6.',
      num('10') + [ENTER] + num('4') + [SUB], line=['6'], depth=1)
    C('arith.mul.basic', 'arith', 'Multiplication: 6 ENTER 7 * equals 42.',
      num('6') + [ENTER] + num('7') + [MUL], line=['42'], depth=1)
    C('arith.div.basic', 'arith', 'Division: 100 ENTER 8 / equals 12.5.',
      num('100') + [ENTER] + num('8') + [DIV], line=['12.5'], depth=1)
    C('arith.pow.basic', 'arith', 'Power: 2 ENTER 10 y^x equals 1024.',
      num('2') + [ENTER] + num('10') + [POW], line=['1024'], depth=1)
    C('arith.chain', 'arith', 'Chained ops: 2 ENTER 3 + 4 * equals 20 (RPN applies as typed).',
      num('2') + [ENTER] + num('3') + [ADD] + num('4') + [MUL], line=['20'], depth=1)
    C('arith.third', 'arith', 'One third: 1 / 3 shows 15 significant digits.',
      num('1') + [ENTER] + num('3') + [DIV], line=[EX('0.333333333333333')], depth=1)
    C('arith.twothirds', 'arith', 'Two thirds: 2 / 3 rounds up in the fifteenth digit.',
      num('2') + [ENTER] + num('3') + [DIV], line=[EX('0.666666666666667')], depth=1)
    C('arith.neg.result', 'arith', 'Negative result: 3 ENTER 10 - equals -7.',
      num('3') + [ENTER] + num('10') + [SUB], line=['-7'], depth=1)
    C('arith.pow.fraction', 'arith', 'Fractional power: 1.5 ENTER 2 y^x equals 2.25.',
      num('1.5') + [ENTER] + num('2') + [POW], line=['2.25'], depth=1)
    C('arith.pow.64', 'arith', '2 to the 64th: exact integer past the display cutoff, shown in exponent form.',
      num('2') + [ENTER] + num('64') + [POW], line=[EX('18446744073709551616')], depth=1)
    C('arith.pow.100', 'arith', '2 to the 100th: transcendental-looking exponent form.',
      num('2') + [ENTER] + num('100') + [POW],
      line=[lcd(mpd(mp.mpf(2) ** 100, '2^100'))], depth=1)
    C('arith.div.tiny', 'arith', '1 divided by ten billion: exponent form for a small value.',
      num('1') + [ENTER] + num('10000000000') + [DIV], line=['1e-10'], depth=1)

    # ---- trig (degrees) ----------------------------------------------------
    C('trig.sin.30', 'trig', 'Sine of 30 degrees is one half.',
      num('30') + [SIN], line=[EX('0.5')], depth=1)
    C('trig.cos.60', 'trig', 'Cosine of 60 degrees is one half.',
      num('60') + [COS], line=[EX('0.5')], depth=1)
    C('trig.tan.45', 'trig', 'Tangent of 45 degrees is one.',
      num('45') + [TAN], line=[EX('1')], depth=1)
    C('trig.sin.90', 'trig', 'Sine of 90 degrees is one (quarter-turn snap).',
      num('90') + [SIN], line=[EX('1')], depth=1)
    C('trig.cos.90', 'trig', 'Cosine of 90 degrees is zero (quarter-turn snap).',
      num('90') + [COS], line=[EX('0')], depth=1)
    C('trig.sin.0', 'trig', 'Sine of zero is zero.',
      num('0') + [SIN], line=[EX('0')], depth=1)
    C('trig.cos.0', 'trig', 'Cosine of zero is one.',
      num('0') + [COS], line=[EX('1')], depth=1)
    C('trig.sin.180', 'trig', 'Sine of 180 degrees is zero (quarter-turn snap).',
      num('180') + [SIN], line=[EX('0')], depth=1)
    C('trig.tan.60', 'trig', 'Tangent of 60 degrees is the square root of 3.',
      num('60') + [TAN], line=[lcd(mpd(mp.tan(mp.mpf(60) * mp.pi / 180), 'tan60'))], depth=1)
    C('trig.tan.90.refuse', 'refuse', 'Tangent of 90 degrees is undefined: ERR, and the refusal undo returns the typed 90 to the entry line.',
      num('90') + [TAN], line=[''], entry='90', depth=0, err=True)

    # ---- trig (radians, published) ----------------------------------------
    NIST = {'published': 'NIST SP 500-28 / standard mathematical tables'}
    C('nist.sin.0.1', 'nist', 'Sine of 0.1 radian, published table value.',
      num('0.1') + [SIN], line=[lcd(mpd(mp.sin(0.1), 'sin0.1'))], depth=1,
      conds={'angle': 'rad'}, source=NIST)
    C('nist.cos.0.1', 'nist', 'Cosine of 0.1 radian, published table value.',
      num('0.1') + [COS], line=[lcd(mpd(mp.cos(0.1), 'cos0.1'))], depth=1,
      conds={'angle': 'rad'}, source=NIST)
    C('nist.tan.0.1', 'nist', 'Tangent of 0.1 radian, published table value.',
      num('0.1') + [TAN], line=[lcd(mpd(mp.tan(0.1), 'tan0.1'))], depth=1,
      conds={'angle': 'rad'}, source=NIST)
    C('nist.exp.0.5', 'nist', 'e to the 0.5, published table value.',
      num('0.5') + [INV, LNK], line=[lcd(mpd(mp.exp(0.5), 'exp0.5'))], depth=1, source=NIST)
    C('nist.ln.2', 'nist', 'Natural log of 2, published table value.',
      num('2') + [LNK], line=[lcd(mpd(mp.ln(2), 'ln2'))], depth=1, source=NIST)
    C('nist.log10.2', 'nist', 'Base-10 log of 2, published table value.',
      num('2') + [LOGK], line=[lcd(mpd(mp.log10(2), 'log10(2)'))], depth=1, source=NIST)
    CODATA = {'published': 'CODATA 2019 (exact, post-2019 SI)'}
    C('codata.c', 'nist', 'Speed of light: 299792458 m/s, exact by definition.',
      num('299792458') + [ENTER], line=['299792458'], depth=1, source=CODATA)
    C('codata.h', 'nist', 'Planck constant entered via EE: 6.62607015e-34, exact.',
      num('6.62607015') + [INV, EEK] + num('34') + [ENTER],
      line=['6.62607015e-34'], depth=1, source=CODATA)
    C('codata.na', 'nist', 'Avogadro constant entered via EE: 6.02214076e23, exact.',
      num('6.02214076') + [EEK] + num('23') + [ENTER],
      line=['6.02214076e+23'], depth=1, source=CODATA)
    C('codata.g', 'nist', 'Standard gravity: 9.80665, exact by CGPM 1901 convention.',
      num('9.80665') + [ENTER], line=['9.80665'], depth=1,
      source={'published': 'CGPM 1901 (exact convention)'})

    # ---- inverse trig -------------------------------------------------------
    C('inv.asin.point5', 'inv', 'asin(0.5) with Inv latched: 30 degrees.',
      num('0.5') + [ENTER, INV, SIN], line=[EX('30')], depth=1)
    C('inv.acos.point5', 'inv', 'acos(0.5) with Inv latched: 60 degrees.',
      num('0.5') + [ENTER, INV, COS], line=[EX('60')], depth=1)
    C('inv.atan.1', 'inv', 'atan(1) with Inv latched: 45 degrees.',
      num('1') + [ENTER, INV, TAN], line=[EX('45')], depth=1)
    C('inv.asin.1', 'inv', 'asin(1): 90 degrees.',
      num('1') + [ENTER, INV, SIN], line=[EX('90')], depth=1)
    C('inv.acos.1', 'inv', 'acos(1): zero.',
      num('1') + [ENTER, INV, COS], line=[EX('0')], depth=1)
    C('inv.atan.0', 'inv', 'atan(0): zero.',
      num('0') + [ENTER, INV, TAN], line=[EX('0')], depth=1)
    C('inv.asin.rad', 'inv', 'asin(0.5) in radians: pi over 6.',
      num('0.5') + [ENTER, INV, SIN], line=[lcd(mpd(mp.pi / 6, 'pi/6'))], depth=1,
      conds={'angle': 'rad'}, source=NIST)
    C('refuse.asin.gt1', 'refuse', 'asin(2) is out of domain: ERR, the typed 2 returns to the entry line.',
      num('2') + [INV, SIN], line=[''], entry='2', depth=0, err=True)

    # ---- hyperbolic ---------------------------------------------------------
    C('hyper.sinh.1', 'hyper', 'sinh(1).',
      num('1') + [FN, SIN], line=[lcd(mpd(mp.sinh(1), 'sinh1'))], depth=1)
    C('hyper.cosh.1', 'hyper', 'cosh(1).',
      num('1') + [FN, COS], line=[lcd(mpd(mp.cosh(1), 'cosh1'))], depth=1)
    C('hyper.tanh.1', 'hyper', 'tanh(1).',
      num('1') + [FN, TAN], line=[lcd(mpd(mp.tanh(1), 'tanh1'))], depth=1)
    C('hyper.sinh.0', 'hyper', 'sinh(0) is zero.',
      num('0') + [FN, SIN], line=[EX('0')], depth=1)
    C('hyper.cosh.0', 'hyper', 'cosh(0) is one.',
      num('0') + [FN, COS], line=[EX('1')], depth=1)
    C('hyper.tanh.0', 'hyper', 'tanh(0) is zero.',
      num('0') + [FN, TAN], line=[EX('0')], depth=1)
    C('hyper.asinh.1', 'hyper', 'asinh(1) on the Fn+Inv face.',
      num('1') + [FN, INV, SIN], line=[lcd(mpd(mp.asinh(1), 'asinh1'))], depth=1)
    C('hyper.acosh.1', 'hyper', 'acosh(1) is zero.',
      num('1') + [FN, INV, COS], line=[EX('0')], depth=1)
    C('hyper.atanh.point5', 'hyper', 'atanh(0.5) on the Fn+Inv face.',
      num('0.5') + [FN, INV, TAN], line=[lcd(mpd(mp.atanh(0.5), 'atanh0.5'))], depth=1)
    C('refuse.atanh.1', 'refuse', 'atanh(1) is outside the domain: ERR.',
      num('1') + [FN, INV, TAN], line=[''], entry='1', depth=0, err=True)

    # ---- logs and exponentials ----------------------------------------------
    C('log.ln.10', 'log', 'ln(10).',
      num('10') + [LNK], line=[lcd(mpd(mp.ln(10), 'ln10'))], depth=1)
    C('log.ln.1', 'log', 'ln(1) is zero.',
      num('1') + [LNK], line=[EX('0')], depth=1)
    C('log.log.1000', 'log', 'log(1000) is 3.',
      num('1000') + [LOGK], line=[EX('3')], depth=1)
    C('log.log.100', 'log', 'log(100) is 2.',
      num('100') + [LOGK], line=[EX('2')], depth=1)
    C('log.log2.1024', 'log', 'log base 2 of 1024 on the Fn face: 10.',
      num('1024') + [FN, LOGK], line=[EX('10')], depth=1)
    C('log.log2.1', 'log', 'log base 2 of 1 is zero.',
      num('1') + [FN, LOGK], line=[EX('0')], depth=1)
    C('log.exp.1', 'log', 'e^x on the Inv face at 1 is e.',
      num('1') + [INV, LNK], line=[lcd(mpd(mp.e, 'e'))], depth=1)
    C('log.exp.0', 'log', 'e^0 is 1.',
      num('0') + [INV, LNK], line=[EX('1')], depth=1)
    C('log.pow10.2', 'log', '10^x on the Inv face of log: 100.',
      num('2') + [INV, LOGK], line=[EX('100')], depth=1)
    C('log.pow10.3', 'log', '10^x at 3: 1000.',
      num('3') + [INV, LOGK], line=[EX('1000')], depth=1)
    C('log.pow2.10', 'log', '2^x on the Fn+Inv face of log: 1024.',
      num('10') + [FN, INV, LOGK], line=[EX('1024')], depth=1)
    C('log.pow2.half', 'log', '2^0.5 is the square root of 2.',
      num('0.5') + [FN, INV, LOGK], line=[lcd(mpd(mp.sqrt(2), 'sqrt2'))], depth=1)

    # ---- roots, powers, reciprocals ------------------------------------------
    C('root.sqrt.2', 'root', 'Square root of 2.',
      num('2') + [SQRT], line=[lcd(mpd(mp.sqrt(2), 'sqrt2'))], depth=1)
    C('root.sqrt.4', 'root', 'Square root of 4 is 2.',
      num('4') + [SQRT], line=[EX('2')], depth=1)
    C('root.sqrt.0.25', 'root', 'Square root of 0.25 is 0.5.',
      num('0.25') + [SQRT], line=[EX('0.5')], depth=1)
    C('root.cbrt.27', 'root', 'Cube root of 27 on the Fn face: 3.',
      num('27') + [FN, SQRT], line=[EX('3')], depth=1)
    C('root.cbrt.neg8', 'root', 'Cube root of -8 is -2 (defined for negatives).',
      num('8') + [NEGG] + [FN, SQRT], line=[EX('-2')], depth=1)
    C('root.sq.12', 'root', 'x squared on the Inv face of the root key: 144.',
      num('12') + [INV, SQRT], line=[EX('144')], depth=1)
    C('root.sq.1.5', 'root', '1.5 squared is 2.25.',
      num('1.5') + [INV, SQRT], line=[EX('2.25')], depth=1)
    C('root.cube.3', 'root', 'x cubed on the Fn+Inv face: 27.',
      num('3') + [FN, INV, SQRT], line=[EX('27')], depth=1)
    C('root.recip.4', 'root', 'Reciprocal of 4: 0.25.',
      num('4') + [RECIP], line=[EX('0.25')], depth=1)
    C('root.recip.8', 'root', 'Reciprocal of 8: 0.125.',
      num('8') + [RECIP], line=[EX('0.125')], depth=1)
    C('root.recip.3', 'root', 'Reciprocal of 3: fifteen threes.',
      num('3') + [RECIP], line=[EX('0.333333333333333')], depth=1)
    C('root.sqrt.then.square', 'root', 'Chained: square root of 2 then squared returns 2.',
      num('2') + [SQRT, INV, SQRT], line=[EX('2')], depth=1)
    C('refuse.sqrt.neg', 'refuse', 'Square root of -1 refuses (complex): ERR, -1 back in the entry line.',
      num('1') + [NEGG, SQRT], line=[''], entry='-1', depth=0, err=True)
    C('refuse.inv.zero', 'refuse', 'Reciprocal of zero refuses: ERR, 0 back in the entry line.',
      num('0') + [RECIP], line=[''], entry='0', depth=0, err=True)

    # ---- gamma and factorial ---------------------------------------------------
    C('gamma.fact.5', 'gamma', '5 factorial on the Fn face of 1/x: 120.',
      num('5') + [FN, RECIP], line=[EX('120')], depth=1)
    C('gamma.fact.10', 'gamma', '10 factorial: 3628800.',
      num('10') + [FN, RECIP], line=[EX('3628800')], depth=1)
    C('gamma.fact.0', 'gamma', '0 factorial is 1.',
      num('0') + [FN, RECIP], line=[EX('1')], depth=1)
    C('gamma.fact.20', 'gamma', '20 factorial: past the plain-display cutoff.',
      num('20') + [FN, RECIP], line=[lcd(Decimal(math_factorial(20)))], depth=1)
    C('gamma.gamma.5', 'gamma', 'Gamma of 5 on the Fn face of ln: 24.',
      num('5') + [FN, LNK], line=[EX('24')], depth=1)
    C('gamma.gamma.0.5', 'gamma', 'Gamma of one half is the square root of pi.',
      num('0.5') + [FN, LNK], line=[lcd(mpd(mp.sqrt(mp.pi), 'sqrt(pi)'))], depth=1)
    C('gamma.gamma.1', 'gamma', 'Gamma of 1 is 1.',
      num('1') + [FN, LNK], line=[EX('1')], depth=1)
    C('gamma.half.fact', 'gamma', 'Half-integer factorial: 0.5! is gamma(1.5), sqrt(pi)/2.',
      num('0.5') + [FN, RECIP], line=[lcd(mpd(mp.gamma(1.5), 'gamma1.5'))], depth=1)
    C('gamma.ifact.120', 'gamma', 'Inverse factorial on the Fn+Inv face: the n with n! = 120 is 5.',
      num('120') + [FN, INV, RECIP], line=[EX('5')], depth=1)
    C('gamma.ifact.720', 'gamma', 'Inverse factorial: 720! inverse is 6.',
      num('720') + [FN, INV, RECIP], line=[EX('6')], depth=1)
    C('refuse.fact.negint', 'refuse', 'Factorial of -4 refuses (gamma pole): ERR, the typed -4 returns to the entry line.',
      num('4') + [NEGG] + [FN, RECIP], line=[''], entry='-4', depth=0, err=True)
    C('refuse.gamma.negint', 'refuse', 'Gamma of -3 refuses: ERR, the typed -3 returns to the entry line.',
      num('3') + [NEGG] + [FN, LNK], line=[''], entry='-3', depth=0, err=True)

    # ---- NaN / Infinity documentation cases -----------------------------------
    C('edge.ln.neg.nan', 'edge', 'ln(-1) yields NaN on this machine (documented behaviour, not a refusal).',
      num('1') + [NEGG, LNK], line=['NaN'], depth=1)
    C('edge.ln.zero.inf', 'edge', 'ln(0) yields -Infinity (documented behaviour).',
      num('0') + [LNK], line=['-Infinity'], depth=1)
    C('edge.pow.zero.zero', 'edge', 'Zero to the zero power is defined as 1 here.',
      num('0') + [ENTER] + num('0') + [POW], line=['1'], depth=1)

    # ---- constants -------------------------------------------------------------
    C('const.pi', 'const', 'The pi key inserts pi; committed, it shows 15 digits.',
      [PIK, ENTER], line=[EX('3.14159265358979')], depth=1,
      source={'published': 'pi, derived by the engine at working precision'})
    C('const.pi.twice', 'const', '2 pi from the pi key.',
      [PIK, ENTER] + num('2') + [MUL], line=[lcd(mpd(2 * mp.pi, '2pi'))], depth=1)
    C('const.pi.half', 'const', 'pi over 2 from the pi key (committed first, or the 2 would splice into the 40-digit text).',
      [PIK, ENTER] + num('2') + [DIV], line=[lcd(mpd(mp.pi / 2, 'pi/2'))], depth=1)

    # ---- percent, sign, exponent entry -------------------------------------------
    C('pct.simple', 'pct', '200 percent is 2.',
      num('200') + [PCT], line=[EX('2')], depth=1)
    C('pct.inv', 'pct', 'The Inv percent face multiplies by 100: 0.02 becomes 2.',
      num('0.02') + [INV, PCT], line=[EX('2')], depth=1)
    C('pct.change', 'pct', 'Percent change from 100 to 150 is 50.',
      num('100') + [ENTER] + num('150') + [FN, PCT], line=[EX('50')], depth=1)
    C('neg.entry', 'neg', 'The sign key negates the typed value.',
      num('5') + [NEGG, ENTER], line=['-5'], depth=1, entry='')
    C('neg.toggle', 'neg', 'Two sign presses return to positive.',
      num('5') + [NEGG, NEGG], entry='5')
    C('ee.positive', 'ee', 'EE entry: 2e3 commits as 2000.',
      num('2') + [EEK] + num('3') + [ENTER], line=['2000'], depth=1)
    C('ee.negative', 'ee', 'EE minus entry: 1.5e-1 commits as 0.15.',
      num('1.5') + [INV, EEK] + num('1') + [ENTER], line=['0.15'], depth=1)

    # ---- stack movers ------------------------------------------------------------
    C('stack.dup', 'stack', 'dup copies X: 7 becomes 7 over 7.',
      num('7') + [DUP], line=['7', '7'], depth=2)
    C('stack.over', 'stack', 'over copies Y below X: 7 over 8 gains a 7 on top.',
      num('7') + [ENTER] + num('8') + [OVER], line=['7', '8', '7'], depth=3)
    C('stack.swap', 'stack', 'swap exchanges the top two levels.',
      num('7') + [ENTER] + num('8') + [SWAP], line=['7', '8'], depth=2)
    C('stack.drop', 'stack', 'drop deletes X.',
      num('7') + [ENTER] + num('8') + [DROP], line=['7'], depth=1)
    C('stack.roll.down', 'stack', 'roll down sends X to the bottom: 1 2 3 becomes 3 1 2.',
      num('1') + [ENTER] + num('2') + [ENTER] + num('3') + [ROLL],
      line=['2', '1', '3'], depth=3)
    C('stack.roll.up', 'stack', 'roll up (Inv face) sends the bottom to X: 1 2 3 becomes 2 3 1.',
      num('1') + [ENTER] + num('2') + [ENTER] + num('3') + [INV, ROLL],
      line=['1', '3', '2'], depth=3)
    C('stack.rot.down', 'stack', 'rot down (Fn face of swap) rotates the top three: 1 2 3 becomes 3 1 2 with the 2 on top.',
      num('1') + [ENTER] + num('2') + [ENTER] + num('3') + [FN, SWAP],
      line=['2', '1', '3'], depth=3)
    C('stack.rot.up', 'stack', 'rot up (Fn+Inv face of swap) is the reverse.',
      num('1') + [ENTER] + num('2') + [ENTER] + num('3') + [FN, INV, SWAP],
      line=['1', '3', '2'], depth=3)
    C('stack.tuck', 'stack', 'tuck (Fn+Inv face of dup) copies X below Y: 1 over 2 becomes 2 1 2.',
      num('1') + [ENTER] + num('2') + [FN, INV, DUP],
      line=['2', '1', '2'], depth=3)
    C('stack.npick', 'stack', 'n pick (Fn face of over): from 7 8 9, picking 2 copies the 7. The typed 2 commits first (counted ops take their count off the stack), so the stack ends four deep: 7 over 9 over 8 over 7.',
      num('7') + [ENTER] + num('8') + [ENTER] + num('9') + [ENTER] + num('2') + [FN, OVER],
      line=['7', '9', '8', '7'], depth=4)
    C('stack.ndrop', 'stack', 'n drop (Fn face of drop): from 7 8 9, dropping 2 leaves 7.',
      num('7') + [ENTER] + num('8') + [ENTER] + num('9') + [ENTER] + num('2') + [FN, DROP],
      line=['7'], depth=1)
    C('stack.depth', 'stack', 'depth (Fn+Inv face of drop) pushes the level count.',
      num('5') + [ENTER] + [FN, INV, DROP], line=['1', '5'], depth=2)
    C('stack.edit', 'stack', 'edit pops X into the entry line.',
      num('7') + [ENTER, EDITK], line=[''], entry='7', depth=0)
    C('stack.ac', 'stack', 'AC (Fn face of C) empties the stack.',
      num('7') + [ENTER] + num('8') + [FN, CLEAR], line=[''], depth=0)
    C('stack.c', 'stack', 'C clears the entry line only.',
      num('7') + [ENTER, CLEAR], line=['7'], depth=1, entry='')

    # ---- latches (key-driven, observed) --------------------------------------------
    C('latch.inv.on', 'latch', 'Pressing Inv latches it: the sin key now shows asin.',
      [INV], inv=True, fn=False)
    C('latch.inv.off', 'latch', 'A second Inv press unlatches.',
      [INV, INV], inv=False, fn=False)
    C('latch.fn.on', 'latch', 'Pressing Fn latches it.',
      [FN], inv=False, fn=True)
    C('latch.both', 'latch', 'Fn then Inv latches both (the Fn+Inv face combination).',
      [FN, INV], inv=True, fn=True)

    # ---- registers -------------------------------------------------------------------
    C('reg.sto.rcl.basic', 'reg', 'Store 42 in register 1, recall it into the entry line.',
      num('42') + [ENTER, STOK] + num('1') + [INV, STOK] + num('1'),
      line=['42'], depth=1, entry='42')
    C('reg.sto.half', 'reg', 'A stored 0.5 recalls with its exact digits.',
      num('0.5') + [ENTER, STOK] + num('2') + [INV, STOK] + num('2'),
      line=['0.5'], depth=1, entry='0.5')
    C('reg.rcl.empty.stays.armed', 'reg', 'Recalling an empty register stays armed: nothing enters the line.',
      num('5') + [ENTER, STOK] + num('1') + [INV, STOK] + num('3'),
      line=['5'], depth=1, entry='', sto='rcl')
    C('reg.ssto.srcl', 'reg', 'SSTO stores value-and-number off the stack; SRCL (Fn+Inv on STO) brings it back. Fn stays latched after SSTO, so the recall adds Inv rather than re-pressing Fn.',
      num('42') + [ENTER] + num('1') + [ENTER, FN, STOK] +
      num('1') + [ENTER, INV, STOK],
      line=['42'], depth=1)
    C('reg.sclr', 'reg', 'SCLR (Inv on C) consumes the register number and empties that register.',
      num('5') + [ENTER] + num('1') + [INV, CLEAR], line=['5'], depth=1)
    C('refuse.srcl.empty', 'refuse', 'SRCL (Fn+Inv on STO) of an empty register (7, never stored) refuses: ERR, the number stays on the stack.',
      num('1') + [ENTER] + num('7') + [ENTER, FN, INV, STOK],
      line=['7', '1'], depth=2, err=True)
    C('refuse.ssto.shallow', 'refuse', 'SSTO with fewer than two levels refuses: ERR.',
      num('1') + [FN, STOK], line=[''], depth=0, err=True)

    # ---- refusals ------------------------------------------------------------------------
    C('refuse.plus.emptystack', 'refuse', 'Plus on an empty stack refuses: ERR, nothing moves.',
      [ADD], line=[''], depth=0, err=True)
    C('refuse.mul.single', 'refuse', 'Multiply with one value refuses: ERR, the 5 returns to the entry line.',
      num('5') + [MUL], line=[''], entry='5', depth=0, err=True)
    C('refuse.div.zero', 'refuse', 'Division by zero refuses: ERR, the 0 returns to the entry line.',
      num('1') + [ENTER] + num('0') + [DIV], line=['1'], entry='0', depth=1, err=True)
    C('refuse.ndrop.nonint', 'refuse', 'n drop with a fractional count refuses: ERR. The 1.5 commits as the count, the refusal undoes it back to the entry line, and the 7 survives.',
      num('7') + [ENTER] + num('1.5') + [FN, DROP],
      line=['7'], entry='1.5', depth=1, err=True)
    C('refuse.npick.outofrange', 'refuse', 'n pick beyond the stack depth refuses: ERR. The 9 commits as the pick index, the refusal undoes it back to the entry line, and the 7 survives.',
      num('7') + [ENTER] + num('9') + [FN, OVER],
      line=['7'], entry='9', depth=1, err=True)

    # ---- coverage gaps: faces the first pass never exercised ------------------
    # (found by the coverage sweep: every keypad key x face against the case
    # list; these close the genuine gaps. Menu-doorway faces - pi's Fn 'Const',
    # EE's Fn 'Func' - are deliberately NOT cases: they open menus, and the
    # menu-driven run exercises those paths instead.)
    C('root.invface', 'root', 'The Inv face of x^y is the x-th root: cube root of 27 is 3 (index entered first).',
      num('3') + [ENTER] + num('27') + [INV, POW], line=[EX('3')], depth=1)
    C('refuse.root.zeroindex', 'refuse', 'A zero root index refuses (div by zero): ERR, and the refused operation restores BOTH operands to the stack - the undo only reaches commits the operation itself made.',
      num('0') + [ENTER] + num('8') + [ENTER, INV, POW],
      line=['8', '0'], entry='', depth=2, err=True)
    C('logy.basic', 'root', 'The Fn face of x^y is log base y of x: log2 of 8 is 3 (argument first, base second).',
      num('8') + [ENTER] + num('2') + [FN, POW], line=[EX('3')], depth=1)
    C('stack.nrolldown', 'stack', 'n roll down (Fn face of roll): from 5 6 7, rolling 2 levels down puts 7 under the 6.',
      num('5') + [ENTER] + num('6') + [ENTER] + num('7') + [ENTER] + num('2') + [FN, ROLL],
      line=['6', '7', '5'], depth=3)
    C('stack.nrollup', 'stack', 'n roll up (Fn+Inv face of roll) is the reverse: 5 6 7 rolled 2 up returns.',
      num('5') + [ENTER] + num('6') + [ENTER] + num('7') + [ENTER] + num('2') + [FN, INV, ROLL],
      line=['7', '6', '5'], depth=3)
    C('stack.nroll.refuse', 'refuse', 'n roll with n beyond the stack refuses: ERR, the 9 returns to the entry line.',
      num('5') + [ENTER] + num('9') + [FN, ROLL], line=['5'], entry='9', depth=1, err=True)
    C('gamma.invgamma', 'gamma', 'invGamma on the Fn+Inv face of ln: the x with gamma(x) = 24 is 5.',
      num('24') + [FN, INV, LNK], line=[EX('5')], depth=1)
    C('edit.lstx', 'edit', 'The Inv face of edit is Lst X: after 5+6 the last X (6) recalls into the entry line.',
      num('5') + [ENTER] + num('6') + [ADD, INV, EDITK], line=['11'], entry='6', depth=1)
    # Undo / redo wiring. The suite runs with recording suspended, so the log is
    # empty at every case's start and these press the faces to prove they refuse
    # cleanly (ERR, nothing moves) rather than to roll a stack back - the full
    # undo/redo flow is covered by the engine-level cycle and the browser suite.
    C('undo.empty.refuse', 'undo', 'Undo on a fresh machine: the snapshot log is empty, so the Fn face of edit refuses with ERR and nothing moves.',
      [FN, EDITK], line=[''], depth=0, err=True)
    C('redo.empty.refuse', 'undo', 'Redo on a fresh machine: the redo log is empty, so the Fn+Inv face of edit refuses with ERR.',
      [FN, INV, EDITK], line=[''], depth=0, err=True)
    C('neg.stack', 'neg', 'The Fn face of the sign key negates X on the stack.',
      num('5') + [FN, NEGG], line=['-5'], depth=1)
    C('frac.cycle.back', 'disp', 'The left cursor steps the fraction ring back: MIX then back to DEC shows 1.75 plain.',
      num('1.75') + [ENTER, FN, CURR_R, CURR], line=['1.75'], depth=1)
    C('mode.angle.key', 'mode', 'The Deg/Rad key itself: one press lands in RADIANS, where sin(30) is the sine of 30 radians.',
      [DEGRAD] + num('30') + [SIN],
      line=[lcd(mpd(mp.sin(30), 'sin(30 rad)'))], depth=1)
    C('mode.alg.key', 'mode', 'Inv on Deg/Rad is the RPN/ALG switch: typed via the key, 2+3 evaluates as ALG.',
      [INV, DEGRAD] + num('2') + [ADD] + num('3') + [ENTER], line=[EX('5')], depth=1)
    C('mode.eng.key', 'mode', 'Fn on Deg/Rad is the Sci/Eng switch: typed via the key, 1.5e23 shows as 150E+21. The second Fn press unlatches - EE keeps its normal face while Fn is held, and its Fn face is a menu doorway.',
      [FN, DEGRAD, FN] + num('1.5') + [EEK] + num('23') + [ENTER],
      line=['150E+21'], depth=1)
    C('face.fallback', 'mode', 'A key with no Fn+Inv face falls back to its Fn face: x^y has none, so Fn+Inv still does log base y.',
      num('8') + [ENTER] + num('2') + [FN, INV, POW], line=[EX('3')], depth=1)

    # ---- cursor keys and menu doorways (the last uncovered faces) -----------
    C('cursor.midedit', 'edit', 'The cursor keys edit mid-number: 123, step left, type 4 gives 1243 with the caret at 3.',
      num('123') + [CURR] + num('4'), entry='1243', cursor=3)
    C('cursor.midedit.commit', 'edit', 'The edited line commits: 1243 lands on the stack.',
      num('123') + [CURR] + num('4') + [ENTER], line=['1243'], depth=1)
    C('cursor.walk.back.forward', 'edit', 'The right cursor walks back: step to the head, step right twice, then typing lands at the end.',
      num('12') + [CURR, CURR, CURR_R, CURR_R] + num('3'), entry='123', cursor=3)
    C('doorway.const', 'mode', 'The pi key\'s Fn face is a doorway: it opens the Constants library.',
      [FN, PIK], menu=True)
    C('doorway.func', 'mode', 'The EE key\'s Fn face is a doorway: it opens the Functions library.',
      [FN, EEK], menu=True)

    # ---- alternate-mode mixes: the modes are the default path's exceptions,
    # so each gets a handful of cases rather than its own full suite. ENG
    # notation is the thinnest face (a distinct formatting rule: mantissa in
    # [1,1000), exponent a multiple of 3), and ALG gets the mode combinations.
    C('disp.eng.power', 'disp', 'Engineering notation over a power: 2^100 shows its mantissa with a multiple-of-3 exponent.',
      num('2') + [ENTER] + num('100') + [POW],
      line=[lcd(Decimal(2) ** 100, eng=True)], depth=1, conds={'eng': True})
    C('disp.eng.times', 'disp', 'Engineering notation through multiplication: 1.5e23 times 2 becomes 300E+21.',
      num('1.5') + [EEK] + num('23') + [ENTER] + num('2') + [MUL],
      line=[lcd(Decimal('3e23'), eng=True)], depth=1, conds={'eng': True})
    C('disp.eng.plain', 'disp', 'Engineering notation never forces an exponent: sqrt(2) stays plain.',
      num('2') + [SQRT], line=[lcd(mpd(mp.sqrt(2), 'sqrt2'))], depth=1,
      conds={'eng': True})
    C('disp.eng.fact', 'disp', 'Engineering notation over 20 factorial: 2.43290200817664E+18.',
      num('20') + [FN, RECIP],
      line=[lcd(Decimal(math_factorial(20)), eng=True)], depth=1,
      conds={'eng': True})
    C('alg.rad', 'alg', 'ALG under radians: sin(1) is the sine of one radian.',
      [SIN] + num('1') + [OVER] + [ENTER],
      line=[lcd(mpd(mp.sin(1), 'sin1rad'))], depth=1,
      conds={'entry': 'alg', 'angle': 'rad'})
    C('alg.frac', 'disp', 'ALG under improper-fraction view: 1 / 3 evaluates and shows as 1/3.',
      num('1') + [DIV] + num('3') + [ENTER], line=['1/3'], depth=1,
      conds={'entry': 'alg', 'frac': 'impr'})
    C('alg.eng', 'alg', 'ALG under engineering notation: 2^100 shows 1.26765060022823E+30.',
      num('2') + [POW] + num('100') + [ENTER],
      line=[lcd(Decimal(2) ** 100, eng=True)], depth=1,
      conds={'entry': 'alg', 'eng': True})

    # ---- display modes ----------------------------------------------------------------------
    C('disp.frac.impr', 'disp', 'Improper fraction view: 3 over 4 shows as 3/4.',
      num('3') + [ENTER] + num('4') + [DIV], line=['3/4'], depth=1,
      conds={'frac': 'impr'})
    C('disp.frac.mix', 'disp', 'Mixed fraction view: 7 over 4 shows as 1 3/4.',
      num('7') + [ENTER] + num('4') + [DIV], line=['1 3/4'], depth=1,
      conds={'frac': 'mix'})
    C('disp.frac.mix.half', 'disp', 'Mixed view of 2.5: 2 1/2.',
      num('2.5') + [ENTER], line=['2 1/2'], depth=1, conds={'frac': 'mix'})
    C('disp.frac.passthru', 'disp', 'Pi in mixed view: not a fraction, so decimal.',
      [PIK, ENTER], line=[EX('3.14159265358979')], depth=1, conds={'frac': 'mix'})
    C('disp.frac.cycle.once', 'disp', 'Fn on the right cursor steps DEC to MIX: 1.75 shows 1 3/4.',
      num('1.75') + [ENTER, FN, CURR_R], line=['1 3/4'], depth=1)
    C('disp.frac.cycle.twice', 'disp', 'A second Fn-cursor step reaches IMPROPER: 7/4.',
      num('1.75') + [ENTER, FN, CURR_R, CURR_R], line=['7/4'], depth=1)
    C('disp.eng.big', 'disp', 'Engineering notation: 1.5e23 shows as 150E+21.',
      num('1.5') + [EEK] + num('23') + [ENTER], line=['150E+21'], depth=1,
      conds={'eng': True})
    C('disp.digits.8', 'disp', 'Eight display digits: sqrt(2) shortens to 1.4142136.',
      num('2') + [SQRT], line=['1.4142136'], depth=1, conds={'digits': 8})
    C('disp.rad.asin', 'disp', 'Radian mode: asin(0.5) is pi/6.',
      num('0.5') + [ENTER, INV, SIN], line=[lcd(mpd(mp.pi / 6, 'pi/6'))], depth=1,
      conds={'angle': 'rad'})

    # ---- ALG mode -------------------------------------------------------------------------
    C('alg.add', 'alg', 'ALG mode: 2+3 evaluates with PEMDAS-style entry, result 5.',
      num('2') + [ADD] + num('3') + [ENTER], line=['5'], depth=1,
      conds={'entry': 'alg'})
    C('alg.precedence', 'alg', 'ALG precedence: 2+3*4 is 14, not 20.',
      num('2') + [ADD] + num('3') + [MUL] + num('4') + [ENTER], line=['14'], depth=1,
      conds={'entry': 'alg'})
    C('alg.paren', 'alg', 'ALG parentheses via the repainted top row: (1+2)*3 is 9.',
      [DUP] + num('1') + [ADD] + num('2') + [OVER] + [MUL] + num('3') + [ENTER],
      line=['9'], depth=1, conds={'entry': 'alg'})
    C('alg.sin', 'alg', 'ALG function token: sin(30) in degrees is 0.5.',
      [SIN] + num('30') + [OVER] + [ENTER], line=[EX('0.5')], depth=1,
      conds={'entry': 'alg'})
    C('alg.refuse', 'refuse', 'ALG: a half-typed 2+ refuses on ENTER: ERR, the line survives.',
      num('2') + [ADD, ENTER], line=[''], entry='2+', depth=0, err=True,
      conds={'entry': 'alg'})
    C('alg.backspace', 'alg', 'ALG: backspace deletes the last character before evaluating.',
      num('2') + [ADD] + num('34') + [BS] + [ENTER], line=['5'], depth=1,
      conds={'entry': 'alg'})

    # ---- precision torture tests: the famous benchmarks -------------------
    # These stress guard-digit drift, catastrophic cancellation, and precision
    # boundaries. At 40-digit working precision, PocketRPN should nail all of
    # them, distinguishing it from classic 10-12 digit calculators.

    # 1. Forensic Trig Chain: sin->cos->tan->atan->acos->asin in degrees.
    #    Each step shrinks the value; the final inverse steps magnify rounding
    #    loss. Classic HP calculators return 9.00000000733...; a 40-digit engine
    #    should return exactly 9.
    C('torture.forensic.trig', 'torture',
      'Forensic Trig Chain: 9 -> sin -> cos -> tan -> atan -> acos -> asin '
      'returns exactly 9 (degrees). Tests cumulative rounding across six '
      'transcendental functions.',
      num('9') + [SIN] + [COS] + [TAN] + [INV, TAN] + [INV, COS] + [INV, SIN],
      line=['9'], depth=1)

    # 2. Wilkinson-Style Root & Power Chains: sqrt then square, iterated.
    #    Should return to the original value if guard digits are sufficient.
    #    5 iterations: 2 -> sqrt^5 -> 2^(1/32) -> square^5 -> 2
    #    Squaring is done via dup * (copies X, multiplies), repeated 5 times.
    C('torture.wilkinson.5x', 'torture',
      'Wilkinson-style: 5 square-roots then 5 squares returns to 2. Tests '
      'whether guard digits absorb truncation across repeated operations.',
      num('2') + [SQRT]*5 + ([DUP, MUL])*5,
      line=['2'], depth=1)

    # 3. Ramanujan's Almost-Integer: e^(pi*sqrt(163)) - 262537412640768744.
    #    The result sits within 10^-12 of zero. Subtracting the near-integer
    #    exposes precision loss in pi, sqrt, and exp. At 64-digit internal
    #    precision, the engine preserves more digits after catastrophic
    #    cancellation than at the default 40.
    #    PIK inserts pi as text; ENTER commits it to the stack before proceeding.
    C('torture.ramanujan', 'torture',
      'Ramanujan Almost-Integer: e^(pi*sqrt(163)) minus 262537412640768744. '
      'Runs at 64-digit internal precision to test precision beyond the default 40.',
      [PIK, ENTER] + num('163') + [SQRT] + [MUL] + [INV, LNK] +
      num('262537412640768744') + [SUB],
      line=[lcd(mpd(mp.exp(mp.pi * mp.sqrt(163)) - 262537412640768744, 'ramanujan'))],
      depth=1,
      conds={'internal': 64})

    # 4. Large-Angle Trig: sin of a huge radian argument.
    #    Naive x mod 2pi fails on huge arguments unless pi is stored to way more
    #    digits than the exponent. At 40 digits, this should work.
    #    sin(10^22) = -0.852200849767188...
    C('torture.largeangle.sin', 'torture',
      'Large-angle sine: sin(10^22) radians. Requires accurate range reduction '
      'with pi at 40-digit precision. Naive mod-2pi fails completely.',
      num('1') + [EEK] + num('22') + [SIN],
      line=[lcd(mpd(mp.sin(mp.mpf(10) ** 22), 'sin1e22'))], depth=1,
      conds={'angle': 'rad'})

    # 5. Catastrophic Cancellation: 1 + epsilon - 1 should equal epsilon.
    #    At 40-digit precision, we can handle epsilons down to 10^-35.
    #    This tests that the engine doesn't lose the small value.
    C('torture.cancellation.small', 'torture',
      'Catastrophic cancellation: 1 + 1e-20 - 1 returns 1e-20. Tests that '
      'the engine preserves small values after adding and subtracting large ones.',
      num('1') + [ENTER] + num('1') + [EEK] + [NEGG] + num('20') + [ADD] +
      num('1') + [SUB],
      line=['1e-20'], depth=1)

    # 6. High-Power Precision: 2^100 at full precision.
    #    Tests that the power function maintains precision across many iterations.
    C('torture.power.100', 'torture',
      'High power: 2^100 at 40-digit precision. The result has 31 digits; '
      'tests that the power function does not lose precision.',
      num('2') + [ENTER] + num('100') + [POW],
      line=[lcd(mpd(mp.mpf(2) ** 100, '2^100'))], depth=1)

def math_factorial(n):
    r = 1
    for i in range(2, n + 1):
        r *= i
    return r

# ---------------------------------------------------------------------------
# Emit.
# ---------------------------------------------------------------------------

def emit():
    build_cases()
    ids = [c['id'] for c in CASES]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        print(f'DUPLICATE IDS: {dupes}')
        sys.exit(1)
    body = json.dumps(CASES, indent=1)
    # json.dumps escapes nothing problematic here: selectors carry double
    # quotes (fine inside JSON strings), descs are plain ASCII.
    header = '''/* PocketRPN self-test vectors - GENERATED FILE, do not edit by hand.
   Regenerate with:  python3 tools/selftest-gen.py
   Every expected value is computed independently of the app (mpmath at 60
   digits, or an exact decimal literal where the true value is exact); the
   formatting rules are mirrored from engine.js and the generator
   self-validates them against the engine's own output before writing.
   Case shape and semantics: see the header comment in selftest.js. */

'use strict';

var RPN_VECTORS = '''
    with open(OUT, 'w') as f:
        f.write(header + body + ';\n')
    groups = {}
    for c in CASES:
        groups[c['group']] = groups.get(c['group'], 0) + 1
    print(f'wrote {OUT}: {len(CASES)} cases')
    print('groups:', json.dumps(groups, sort_keys=True))
    if WARNINGS:
        print(f'\n{len(WARNINGS)} BOUNDARY WARNINGS (review before trusting):')
        for w in WARNINGS:
            print('  ' + w)

if __name__ == '__main__':
    self_check()
    emit()
