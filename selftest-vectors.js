/* PocketRPN self-test vectors - GENERATED FILE, do not edit by hand.
   Regenerate with:  python3 tools/selftest-gen.py
   Every expected value is computed independently of the app (mpmath at 60
   digits, or an exact decimal literal where the true value is exact); the
   formatting rules are mirrored from engine.js and the generator
   self-validates them against the engine's own output before writing.
   Case shape and semantics: see the header comment in selftest.js. */

'use strict';

var RPN_VECTORS = [
 {
  "id": "arith.add.basic",
  "group": "arith",
  "desc": "Addition: 2 ENTER 3 + equals 5.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"add\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.sub.basic",
  "group": "arith",
  "desc": "Subtraction: 10 ENTER 4 - equals 6.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"sub\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "6"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.mul.basic",
  "group": "arith",
  "desc": "Multiplication: 6 ENTER 7 * equals 42.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"7\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "42"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.div.basic",
  "group": "arith",
  "desc": "Division: 100 ENTER 8 / equals 12.5.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "12.5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.pow.basic",
  "group": "arith",
  "desc": "Power: 2 ENTER 10 y^x equals 1024.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1024"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.chain",
  "group": "arith",
  "desc": "Chained ops: 2 ENTER 3 + 4 * equals 20 (RPN applies as typed).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "20"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.third",
  "group": "arith",
  "desc": "One third: 1 / 3 shows 15 significant digits.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.333333333333333"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.twothirds",
  "group": "arith",
  "desc": "Two thirds: 2 / 3 rounds up in the fifteenth digit.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.666666666666667"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.neg.result",
  "group": "arith",
  "desc": "Negative result: 3 ENTER 10 - equals -7.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sub\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-7"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.pow.fraction",
  "group": "arith",
  "desc": "Fractional power: 1.5 ENTER 2 y^x equals 2.25.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.25"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.pow.64",
  "group": "arith",
  "desc": "2 to the 64th: exact integer past the display cutoff, shown in exponent form.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.84467440737096e+19"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.pow.100",
  "group": "arith",
  "desc": "2 to the 100th: transcendental-looking exponent form.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.26765060022823e+30"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "arith.div.tiny",
  "group": "arith",
  "desc": "1 divided by ten billion: exponent form for a small value.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1e-10"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.sin.30",
  "group": "trig",
  "desc": "Sine of 30 degrees is one half.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.cos.60",
  "group": "trig",
  "desc": "Cosine of 60 degrees is one half.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.tan.45",
  "group": "trig",
  "desc": "Tangent of 45 degrees is one.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.sin.90",
  "group": "trig",
  "desc": "Sine of 90 degrees is one (quarter-turn snap).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.cos.90",
  "group": "trig",
  "desc": "Cosine of 90 degrees is zero (quarter-turn snap).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.sin.0",
  "group": "trig",
  "desc": "Sine of zero is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.cos.0",
  "group": "trig",
  "desc": "Cosine of zero is one.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.sin.180",
  "group": "trig",
  "desc": "Sine of 180 degrees is zero (quarter-turn snap).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"8\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.tan.60",
  "group": "trig",
  "desc": "Tangent of 60 degrees is the square root of 3.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.73205080756888"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "trig.tan.90.refuse",
  "group": "refuse",
  "desc": "Tangent of 90 degrees is undefined: ERR, and the refusal undo returns the typed 90 to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "90"
  },
  "source": "derived"
 },
 {
  "id": "nist.sin.0.1",
  "group": "nist",
  "desc": "Sine of 0.1 radian, published table value.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.0998334166468282"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "nist.cos.0.1",
  "group": "nist",
  "desc": "Cosine of 0.1 radian, published table value.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.995004165278026"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "nist.tan.0.1",
  "group": "nist",
  "desc": "Tangent of 0.1 radian, published table value.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.100334672085451"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "nist.exp.0.5",
  "group": "nist",
  "desc": "e to the 0.5, published table value.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.64872127070013"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "nist.ln.2",
  "group": "nist",
  "desc": "Natural log of 2, published table value.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.693147180559945"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "nist.log10.2",
  "group": "nist",
  "desc": "Base-10 log of 2, published table value.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.301029995663981"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "codata.c",
  "group": "nist",
  "desc": "Speed of light: 299792458 m/s, exact by definition.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"9\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "299792458"
   ],
   "depth": 1
  },
  "source": {
   "published": "CODATA 2019 (exact, post-2019 SI)"
  }
 },
 {
  "id": "codata.h",
  "group": "nist",
  "desc": "Planck constant entered via EE: 6.62607015e-34, exact.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"6\"]",
   "#key-dot",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "6.62607015e-34"
   ],
   "depth": 1
  },
  "source": {
   "published": "CODATA 2019 (exact, post-2019 SI)"
  }
 },
 {
  "id": "codata.na",
  "group": "nist",
  "desc": "Avogadro constant entered via EE: 6.02214076e23, exact.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"6\"]",
   "#key-dot",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"6\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "6.02214076e+23"
   ],
   "depth": 1
  },
  "source": {
   "published": "CODATA 2019 (exact, post-2019 SI)"
  }
 },
 {
  "id": "codata.g",
  "group": "nist",
  "desc": "Standard gravity: 9.80665, exact by CGPM 1901 convention.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   "#key-dot",
   ".btn-num[data-reg=\"8\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "9.80665"
   ],
   "depth": 1
  },
  "source": {
   "published": "CGPM 1901 (exact convention)"
  }
 },
 {
  "id": "inv.asin.point5",
  "group": "inv",
  "desc": "asin(0.5) with Inv latched: 30 degrees.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "30"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.acos.point5",
  "group": "inv",
  "desc": "acos(0.5) with Inv latched: 60 degrees.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "60"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.atan.1",
  "group": "inv",
  "desc": "atan(1) with Inv latched: 45 degrees.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "45"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.asin.1",
  "group": "inv",
  "desc": "asin(1): 90 degrees.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "90"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.acos.1",
  "group": "inv",
  "desc": "acos(1): zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.atan.0",
  "group": "inv",
  "desc": "atan(0): zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "inv.asin.rad",
  "group": "inv",
  "desc": "asin(0.5) in radians: pi over 6.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.523598775598299"
   ],
   "depth": 1
  },
  "source": {
   "published": "NIST SP 500-28 / standard mathematical tables"
  }
 },
 {
  "id": "refuse.asin.gt1",
  "group": "refuse",
  "desc": "asin(2) is out of domain: ERR, the typed 2 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "2"
  },
  "source": "derived"
 },
 {
  "id": "hyper.sinh.1",
  "group": "hyper",
  "desc": "sinh(1).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.1752011936438"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.cosh.1",
  "group": "hyper",
  "desc": "cosh(1).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.54308063481524"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.tanh.1",
  "group": "hyper",
  "desc": "tanh(1).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.761594155955765"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.sinh.0",
  "group": "hyper",
  "desc": "sinh(0) is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.cosh.0",
  "group": "hyper",
  "desc": "cosh(0) is one.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.tanh.0",
  "group": "hyper",
  "desc": "tanh(0) is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.asinh.1",
  "group": "hyper",
  "desc": "asinh(1) on the Fn+Inv face.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.881373587019543"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.acosh.1",
  "group": "hyper",
  "desc": "acosh(1) is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "hyper.atanh.point5",
  "group": "hyper",
  "desc": "atanh(0.5) on the Fn+Inv face.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.549306144334055"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "refuse.atanh.1",
  "group": "refuse",
  "desc": "atanh(1) is outside the domain: ERR.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "1"
  },
  "source": "derived"
 },
 {
  "id": "log.ln.10",
  "group": "log",
  "desc": "ln(10).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.30258509299405"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.ln.1",
  "group": "log",
  "desc": "ln(1) is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.log.1000",
  "group": "log",
  "desc": "log(1000) is 3.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.log.100",
  "group": "log",
  "desc": "log(100) is 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.log2.1024",
  "group": "log",
  "desc": "log base 2 of 1024 on the Fn face: 10.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-fn",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "10"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.log2.1",
  "group": "log",
  "desc": "log base 2 of 1 is zero.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.exp.1",
  "group": "log",
  "desc": "e^x on the Inv face at 1 is e.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.71828182845905"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.exp.0",
  "group": "log",
  "desc": "e^0 is 1.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.pow10.2",
  "group": "log",
  "desc": "10^x on the Inv face of log: 100.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "100"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.pow10.3",
  "group": "log",
  "desc": "10^x at 3: 1000.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1000"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.pow2.10",
  "group": "log",
  "desc": "2^x on the Fn+Inv face of log: 1024.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1024"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "log.pow2.half",
  "group": "log",
  "desc": "2^0.5 is the square root of 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.4142135623731"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sqrt.2",
  "group": "root",
  "desc": "Square root of 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.4142135623731"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sqrt.4",
  "group": "root",
  "desc": "Square root of 4 is 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sqrt.0.25",
  "group": "root",
  "desc": "Square root of 0.25 is 0.5.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.cbrt.27",
  "group": "root",
  "desc": "Cube root of 27 on the Fn face: 3.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.cbrt.neg8",
  "group": "root",
  "desc": "Cube root of -8 is -2 (defined for negatives).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"neg\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sq.12",
  "group": "root",
  "desc": "x squared on the Inv face of the root key: 144.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "144"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sq.1.5",
  "group": "root",
  "desc": "1.5 squared is 2.25.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.25"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.cube.3",
  "group": "root",
  "desc": "x cubed on the Fn+Inv face: 27.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "27"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.recip.4",
  "group": "root",
  "desc": "Reciprocal of 4: 0.25.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.25"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.recip.8",
  "group": "root",
  "desc": "Reciprocal of 8: 0.125.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.125"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.recip.3",
  "group": "root",
  "desc": "Reciprocal of 3: fifteen threes.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.333333333333333"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "root.sqrt.then.square",
  "group": "root",
  "desc": "Chained: square root of 2 then squared returns 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "refuse.sqrt.neg",
  "group": "refuse",
  "desc": "Square root of -1 refuses (complex): ERR, -1 back in the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"neg\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "-1"
  },
  "source": "derived"
 },
 {
  "id": "refuse.inv.zero",
  "group": "refuse",
  "desc": "Reciprocal of zero refuses: ERR, 0 back in the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "0"
  },
  "source": "derived"
 },
 {
  "id": "gamma.fact.5",
  "group": "gamma",
  "desc": "5 factorial on the Fn face of 1/x: 120.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "120"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.fact.10",
  "group": "gamma",
  "desc": "10 factorial: 3628800.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3628800"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.fact.0",
  "group": "gamma",
  "desc": "0 factorial is 1.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.fact.20",
  "group": "gamma",
  "desc": "20 factorial: past the plain-display cutoff.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.43290200817664e+18"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.gamma.5",
  "group": "gamma",
  "desc": "Gamma of 5 on the Fn face of ln: 24.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "24"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.gamma.0.5",
  "group": "gamma",
  "desc": "Gamma of one half is the square root of pi.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.77245385090552"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.gamma.1",
  "group": "gamma",
  "desc": "Gamma of 1 is 1.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.half.fact",
  "group": "gamma",
  "desc": "Half-integer factorial: 0.5! is gamma(1.5), sqrt(pi)/2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.886226925452758"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.ifact.120",
  "group": "gamma",
  "desc": "Inverse factorial on the Fn+Inv face: the n with n! = 120 is 5.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "gamma.ifact.720",
  "group": "gamma",
  "desc": "Inverse factorial: 720! inverse is 6.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "6"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "refuse.fact.negint",
  "group": "refuse",
  "desc": "Factorial of -4 refuses (gamma pole): ERR, the typed -4 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"neg\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "-4"
  },
  "source": "derived"
 },
 {
  "id": "refuse.gamma.negint",
  "group": "refuse",
  "desc": "Gamma of -3 refuses: ERR, the typed -3 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"neg\"]",
   ".btn-fn",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "-3"
  },
  "source": "derived"
 },
 {
  "id": "edge.ln.neg.nan",
  "group": "edge",
  "desc": "ln(-1) yields NaN on this machine (documented behaviour, not a refusal).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"neg\"]",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "NaN"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "edge.ln.zero.inf",
  "group": "edge",
  "desc": "ln(0) yields -Infinity (documented behaviour).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-Infinity"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "edge.pow.zero.zero",
  "group": "edge",
  "desc": "Zero to the zero power is defined as 1 here.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "const.pi",
  "group": "const",
  "desc": "The pi key inserts pi; committed, it shows 15 digits.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "3.14159265358979"
   ],
   "depth": 1
  },
  "source": {
   "published": "pi, derived by the engine at working precision"
  }
 },
 {
  "id": "const.pi.twice",
  "group": "const",
  "desc": "2 pi from the pi key.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "6.28318530717959"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "const.pi.half",
  "group": "const",
  "desc": "pi over 2 from the pi key (committed first, or the 2 would splice into the 40-digit text).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.5707963267949"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "pct.simple",
  "group": "pct",
  "desc": "The % key is the remainder of pos 1 over pos 0: 7 divided by 3 leaves 1.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"pct\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "pct.inv",
  "group": "pct",
  "desc": "The Inv % face is reserved (null): ALG's binary % is the remainder - 7 % 3 = 1.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".keypad button[data-func=\"pct\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "1"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "pct.change",
  "group": "pct",
  "desc": "Percent change from 100 to 150 is 50.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"pct\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "50"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "neg.entry",
  "group": "neg",
  "desc": "The sign key negates the typed value.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"neg\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "-5"
   ],
   "depth": 1,
   "entry": ""
  },
  "source": "derived"
 },
 {
  "id": "neg.toggle",
  "group": "neg",
  "desc": "Two sign presses return to positive.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"neg\"]",
   ".keypad button[data-func=\"neg\"]"
  ],
  "expect": {
   "err": false,
   "entry": "5"
  },
  "source": "derived"
 },
 {
  "id": "ee.positive",
  "group": "ee",
  "desc": "EE entry: 2e3 commits as 2000.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "2000"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "ee.negative",
  "group": "ee",
  "desc": "EE minus entry: 1.5e-1 commits as 0.15.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.15"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "stack.dup",
  "group": "stack",
  "desc": "dup copies X: 7 becomes 7 over 7.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".keypad button[data-func=\"dup\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7",
    "7"
   ],
   "depth": 2
  },
  "source": "derived"
 },
 {
  "id": "stack.over",
  "group": "stack",
  "desc": "over copies Y below X: 7 over 8 gains a 7 on top.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"over\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7",
    "8",
    "7"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.swap",
  "group": "stack",
  "desc": "swap exchanges the top two levels.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"swap\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7",
    "8"
   ],
   "depth": 2
  },
  "source": "derived"
 },
 {
  "id": "stack.drop",
  "group": "stack",
  "desc": "drop deletes X.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".keypad button[data-func=\"drop\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "stack.roll.down",
  "group": "stack",
  "desc": "roll down sends X to the bottom: 1 2 3 becomes 3 1 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"roll\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2",
    "1",
    "3"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.roll.up",
  "group": "stack",
  "desc": "roll up (Inv face) sends the bottom to X: 1 2 3 becomes 2 3 1.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".btn-inv",
   ".keypad button[data-func=\"roll\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1",
    "3",
    "2"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.rot.down",
  "group": "stack",
  "desc": "rot down (Fn face of swap) rotates the top three: 1 2 3 becomes 3 1 2 with the 2 on top.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".btn-fn",
   ".keypad button[data-func=\"swap\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2",
    "1",
    "3"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.rot.up",
  "group": "stack",
  "desc": "rot up (Fn+Inv face of swap) is the reverse.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"swap\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1",
    "3",
    "2"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.tuck",
  "group": "stack",
  "desc": "tuck (Fn+Inv face of dup) copies X below Y: 1 over 2 becomes 2 1 2.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"dup\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2",
    "1",
    "2"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.npick",
  "group": "stack",
  "desc": "n pick (Fn face of over): from 7 8 9, picking 2 copies the 7. The typed 2 commits first (counted ops take their count off the stack), so the stack ends four deep: 7 over 9 over 8 over 7.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"9\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".keypad button[data-func=\"over\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7",
    "9",
    "8",
    "7"
   ],
   "depth": 4
  },
  "source": "derived"
 },
 {
  "id": "stack.ndrop",
  "group": "stack",
  "desc": "n drop (Fn face of drop): from 7 8 9, dropping 2 leaves 7.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"9\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".keypad button[data-func=\"drop\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "stack.depth",
  "group": "stack",
  "desc": "depth (Fn+Inv face of drop) pushes the level count.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"drop\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1",
    "5"
   ],
   "depth": 2
  },
  "source": "derived"
 },
 {
  "id": "stack.edit",
  "group": "stack",
  "desc": "edit pops X into the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "7"
  },
  "source": "derived"
 },
 {
  "id": "stack.ac",
  "group": "stack",
  "desc": "AC (Fn face of C) empties the stack.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".btn-fn",
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    ""
   ],
   "depth": 0
  },
  "source": "derived"
 },
 {
  "id": "stack.c",
  "group": "stack",
  "desc": "C clears the entry line only.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7"
   ],
   "depth": 1,
   "entry": ""
  },
  "source": "derived"
 },
 {
  "id": "latch.inv.on",
  "group": "latch",
  "desc": "Pressing Inv latches it: the sin key now shows asin.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-inv"
  ],
  "expect": {
   "err": false,
   "inv": true,
   "fn": false
  },
  "source": "derived"
 },
 {
  "id": "latch.inv.off",
  "group": "latch",
  "desc": "A second Inv press unlatches.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-inv",
   ".btn-inv"
  ],
  "expect": {
   "err": false,
   "inv": false,
   "fn": false
  },
  "source": "derived"
 },
 {
  "id": "latch.fn.on",
  "group": "latch",
  "desc": "Pressing Fn latches it.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn"
  ],
  "expect": {
   "err": false,
   "inv": false,
   "fn": true
  },
  "source": "derived"
 },
 {
  "id": "latch.both",
  "group": "latch",
  "desc": "Fn then Inv latches both (the Fn+Inv face combination).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".btn-inv"
  ],
  "expect": {
   "err": false,
   "inv": true,
   "fn": true
  },
  "source": "derived"
 },
 {
  "id": "reg.sto.rcl.basic",
  "group": "reg",
  "desc": "Store 42 in register 1, recall it into the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "42"
   ],
   "depth": 1,
   "entry": "42"
  },
  "source": "derived"
 },
 {
  "id": "reg.sto.half",
  "group": "reg",
  "desc": "A stored 0.5 recalls with its exact digits.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"2\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.5"
   ],
   "depth": 1,
   "entry": "0.5"
  },
  "source": "derived"
 },
 {
  "id": "reg.rcl.empty.stays.armed",
  "group": "reg",
  "desc": "Recalling an empty register stays armed: nothing enters the line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"3\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1,
   "entry": "",
   "sto": "rcl"
  },
  "source": "derived"
 },
 {
  "id": "reg.ssto.srcl",
  "group": "reg",
  "desc": "SSTO stores value-and-number off the stack; SRCL (Fn+Inv on STO) brings it back. Fn stays latched after SSTO, so the recall adds Inv rather than re-pressing Fn.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-fn",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "42"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "reg.sclr",
  "group": "reg",
  "desc": "SCLR (Inv on C) consumes the register number and empties that register.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-inv",
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "refuse.srcl.empty",
  "group": "refuse",
  "desc": "SRCL (Fn+Inv on STO) of an empty register (7, never stored) refuses: ERR, the number stays on the stack.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "7",
    "1"
   ],
   "depth": 2
  },
  "source": "derived"
 },
 {
  "id": "refuse.ssto.shallow",
  "group": "refuse",
  "desc": "SSTO with fewer than two levels refuses: ERR.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sto\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0
  },
  "source": "derived"
 },
 {
  "id": "refuse.plus.emptystack",
  "group": "refuse",
  "desc": "Plus on an empty stack refuses: ERR, nothing moves.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".keypad button[data-func=\"add\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0
  },
  "source": "derived"
 },
 {
  "id": "refuse.mul.single",
  "group": "refuse",
  "desc": "Multiply with one value refuses: ERR, the 5 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "5"
  },
  "source": "derived"
 },
 {
  "id": "refuse.div.zero",
  "group": "refuse",
  "desc": "Division by zero refuses: ERR, the 0 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "1"
   ],
   "depth": 1,
   "entry": "0"
  },
  "source": "derived"
 },
 {
  "id": "refuse.ndrop.nonint",
  "group": "refuse",
  "desc": "n drop with a fractional count refuses: ERR. The 1.5 commits as the count, the refusal undoes it back to the entry line, and the 7 survives.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"drop\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "7"
   ],
   "depth": 1,
   "entry": "1.5"
  },
  "source": "derived"
 },
 {
  "id": "refuse.npick.outofrange",
  "group": "refuse",
  "desc": "n pick beyond the stack depth refuses: ERR. The 9 commits as the pick index, the refusal undoes it back to the entry line, and the 7 survives.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"9\"]",
   ".btn-fn",
   ".keypad button[data-func=\"over\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "7"
   ],
   "depth": 1,
   "entry": "9"
  },
  "source": "derived"
 },
 {
  "id": "root.invface",
  "group": "root",
  "desc": "The Inv face of x^y is the x-th root: cube root of 27 is 3 (index entered first).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-inv",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "refuse.root.zeroindex",
  "group": "refuse",
  "desc": "A zero root index refuses (div by zero): ERR, and the refused operation restores BOTH operands to the stack - the undo only reaches commits the operation itself made.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "8",
    "0"
   ],
   "depth": 2,
   "entry": ""
  },
  "source": "derived"
 },
 {
  "id": "logy.basic",
  "group": "root",
  "desc": "The Fn face of x^y is log base y of x: log2 of 8 is 3 (argument first, base second).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "stack.nrolldown",
  "group": "stack",
  "desc": "n roll down (Fn face of roll): from 5 6 7, rolling 2 levels down puts 7 under the 6.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".keypad button[data-func=\"roll\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "6",
    "7",
    "5"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.nrollup",
  "group": "stack",
  "desc": "n roll up (Fn+Inv face of roll) is the reverse: 5 6 7 rolled 2 up returns.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"roll\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7",
    "6",
    "5"
   ],
   "depth": 3
  },
  "source": "derived"
 },
 {
  "id": "stack.nroll.refuse",
  "group": "refuse",
  "desc": "n roll with n beyond the stack refuses: ERR, the 9 returns to the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"9\"]",
   ".btn-fn",
   ".keypad button[data-func=\"roll\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    "5"
   ],
   "depth": 1,
   "entry": "9"
  },
  "source": "derived"
 },
 {
  "id": "gamma.invgamma",
  "group": "gamma",
  "desc": "invGamma on the Fn+Inv face of ln: the x with gamma(x) = 24 is 5.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "edit.lstx",
  "group": "edit",
  "desc": "The Inv face of edit is Lst X: after 5+6 the last X (6) recalls into the entry line.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"6\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-inv",
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "11"
   ],
   "depth": 1,
   "entry": "6"
  },
  "source": "derived"
 },
 {
  "id": "undo.empty.refuse",
  "group": "undo",
  "desc": "Undo on a fresh machine: the snapshot log is empty, so the Fn face of edit refuses with ERR and nothing moves.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0
  },
  "source": "derived"
 },
 {
  "id": "redo.empty.refuse",
  "group": "undo",
  "desc": "Redo on a fresh machine: the redo log is empty, so the Fn+Inv face of edit refuses with ERR.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0
  },
  "source": "derived"
 },
 {
  "id": "neg.stack",
  "group": "neg",
  "desc": "The Fn face of the sign key negates X on the stack.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"neg\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "frac.cycle.back",
  "group": "disp",
  "desc": "The left cursor steps the fraction ring back: MIX then back to DEC shows 1.75 plain.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-fn",
   ".keypad button[data-func=\"curR\"]",
   ".keypad button[data-func=\"curL\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.75"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "mode.angle.key",
  "group": "mode",
  "desc": "The Deg/Rad key itself: one press lands in RADIANS, where sin(30) is the sine of 30 radians.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".keypad button[data-func=\"degRad\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-0.988031624092862"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "mode.alg.key",
  "group": "mode",
  "desc": "Inv on Deg/Rad is the RPN/ALG switch: typed via the key, 2+3 evaluates as ALG.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "mode.eng.key",
  "group": "mode",
  "desc": "Fn on Deg/Rad is the Sci/Eng switch: typed via the key, 1.5e23 shows as 150E+21. The second Fn press unlatches - EE keeps its normal face while Fn is held, and its Fn face is a menu doorway.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-fn",
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "150E+21"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "face.fallback",
  "group": "mode",
  "desc": "A key with no Fn+Inv face falls back to its Fn face: x^y has none, so Fn+Inv still does log base y.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "cursor.midedit",
  "group": "edit",
  "desc": "The cursor keys edit mid-number: 123, step left, type 4 gives 1243 with the caret at 3.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"curL\"]",
   ".btn-num[data-reg=\"4\"]"
  ],
  "expect": {
   "err": false,
   "entry": "1243",
   "cursor": 3
  },
  "source": "derived"
 },
 {
  "id": "cursor.midedit.commit",
  "group": "edit",
  "desc": "The edited line commits: 1243 lands on the stack.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"curL\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "1243"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "cursor.walk.back.forward",
  "group": "edit",
  "desc": "The right cursor walks back: step to the head, step right twice, then typing lands at the end.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"curL\"]",
   ".keypad button[data-func=\"curL\"]",
   ".keypad button[data-func=\"curR\"]",
   ".keypad button[data-func=\"curR\"]",
   ".btn-num[data-reg=\"3\"]"
  ],
  "expect": {
   "err": false,
   "entry": "123",
   "cursor": 3
  },
  "source": "derived"
 },
 {
  "id": "doorway.const",
  "group": "mode",
  "desc": "The pi key's Fn face is a doorway: it opens the Constants library.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"pi\"]"
  ],
  "expect": {
   "err": false,
   "menu": true
  },
  "source": "derived"
 },
 {
  "id": "doorway.func",
  "group": "mode",
  "desc": "The EE key's Fn face is a doorway: it opens the Functions library.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"EE\"]"
  ],
  "expect": {
   "err": false,
   "menu": true
  },
  "source": "derived"
 },
 {
  "id": "disp.eng.power",
  "group": "disp",
  "desc": "Engineering notation over a power: 2^100 shows its mantissa with a multiple-of-3 exponent.",
  "setup": {
   "fresh": true,
   "conds": {
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.26765060022823E+30"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.eng.times",
  "group": "disp",
  "desc": "Engineering notation through multiplication: 1.5e23 times 2 becomes 300E+21.",
  "setup": {
   "fresh": true,
   "conds": {
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "300E+21"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.eng.plain",
  "group": "disp",
  "desc": "Engineering notation never forces an exponent: sqrt(2) stays plain.",
  "setup": {
   "fresh": true,
   "conds": {
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.4142135623731"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.eng.fact",
  "group": "disp",
  "desc": "Engineering notation over 20 factorial: 2.43290200817664E+18.",
  "setup": {
   "fresh": true,
   "conds": {
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2.43290200817664E+18"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.rad",
  "group": "alg",
  "desc": "ALG under radians: sin(1) is the sine of one radian.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg",
    "angle": "rad"
   }
  },
  "keys": [
   ".keypad button[data-func=\"sin\"]",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.841470984807897"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.frac",
  "group": "disp",
  "desc": "ALG under improper-fraction view: 1 / 3 evaluates and shows as 1/3.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg",
    "frac": "impr"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"div\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "1/3"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.eng",
  "group": "alg",
  "desc": "ALG under engineering notation: 2^100 shows 1.26765060022823E+30.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg",
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"pow\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.26765060022823E+30"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.impr",
  "group": "disp",
  "desc": "Improper fraction view: 3 over 4 shows as 3/4.",
  "setup": {
   "fresh": true,
   "conds": {
    "frac": "impr"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "3/4"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.mix",
  "group": "disp",
  "desc": "Mixed fraction view: 7 over 4 shows as 1 3/4.",
  "setup": {
   "fresh": true,
   "conds": {
    "frac": "mix"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"div\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1 3/4"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.mix.half",
  "group": "disp",
  "desc": "Mixed view of 2.5: 2 1/2.",
  "setup": {
   "fresh": true,
   "conds": {
    "frac": "mix"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "2 1/2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.passthru",
  "group": "disp",
  "desc": "Pi in mixed view: not a fraction, so decimal.",
  "setup": {
   "fresh": true,
   "conds": {
    "frac": "mix"
   }
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "3.14159265358979"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.cycle.once",
  "group": "disp",
  "desc": "Fn on the right cursor steps DEC to MIX: 1.75 shows 1 3/4.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-fn",
   ".keypad button[data-func=\"curR\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1 3/4"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.frac.cycle.twice",
  "group": "disp",
  "desc": "A second Fn-cursor step reaches IMPROPER: 7/4.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-fn",
   ".keypad button[data-func=\"curR\"]",
   ".keypad button[data-func=\"curR\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "7/4"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.eng.big",
  "group": "disp",
  "desc": "Engineering notation: 1.5e23 shows as 150E+21.",
  "setup": {
   "fresh": true,
   "conds": {
    "eng": true
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "150E+21"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.digits.8",
  "group": "disp",
  "desc": "Eight display digits: sqrt(2) shortens to 1.4142136.",
  "setup": {
   "fresh": true,
   "conds": {
    "digits": 8
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sqrt\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.4142136"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "disp.rad.asin",
  "group": "disp",
  "desc": "Radian mode: asin(0.5) is pi/6.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-enter",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.523598775598299"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.add",
  "group": "alg",
  "desc": "ALG mode: 2+3 evaluates with PEMDAS-style entry, result 5.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.precedence",
  "group": "alg",
  "desc": "ALG precedence: 2+3*4 is 14, not 20.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"mul\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "14"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.paren",
  "group": "alg",
  "desc": "ALG parentheses via the repainted top row: (1+2)*3 is 9.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"dup\"]",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"over\"]",
   ".keypad button[data-func=\"mul\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "9"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.sin",
  "group": "alg",
  "desc": "ALG function token: sin(30) in degrees is 0.5.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"sin\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "0.5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "alg.refuse",
  "group": "refuse",
  "desc": "ALG: a half-typed 2+ refuses on ENTER: ERR, the line survives.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-enter"
  ],
  "expect": {
   "err": true,
   "line": [
    ""
   ],
   "depth": 0,
   "entry": "2+"
  },
  "source": "derived"
 },
 {
  "id": "alg.backspace",
  "group": "alg",
  "desc": "ALG: backspace deletes the last character before evaluating.",
  "setup": {
   "fresh": true,
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"4\"]",
   "#key-bs",
   ".btn-enter"
  ],
  "expect": {
   "err": false,
   "line": [
    "5"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.forensic.trig",
  "group": "torture",
  "desc": "Forensic Trig Chain: 9 -> sin -> cos -> tan -> atan -> acos -> asin returns exactly 9 (degrees). Tests cumulative rounding across six transcendental functions.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   ".keypad button[data-func=\"sin\"]",
   ".keypad button[data-func=\"cos\"]",
   ".keypad button[data-func=\"tan\"]",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "9"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.wilkinson.5x",
  "group": "torture",
  "desc": "Wilkinson-style: 5 square-roots then 5 squares returns to 2. Tests whether guard digits absorb truncation across repeated operations.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"dup\"]",
   ".keypad button[data-func=\"mul\"]",
   ".keypad button[data-func=\"dup\"]",
   ".keypad button[data-func=\"mul\"]",
   ".keypad button[data-func=\"dup\"]",
   ".keypad button[data-func=\"mul\"]",
   ".keypad button[data-func=\"dup\"]",
   ".keypad button[data-func=\"mul\"]",
   ".keypad button[data-func=\"dup\"]",
   ".keypad button[data-func=\"mul\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "2"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.ramanujan",
  "group": "torture",
  "desc": "Ramanujan Almost-Integer: e^(pi*sqrt(163)) minus 262537412640768744. Runs at 64-digit internal precision to test precision beyond the default 40.",
  "setup": {
   "fresh": true,
   "conds": {
    "internal": 64
   }
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".keypad button[data-func=\"mul\"]",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-num[data-reg=\"8\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"sub\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-7.49927402801814e-13"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.largeangle.sin",
  "group": "torture",
  "desc": "Large-angle sine: sin(10^22) radians. Requires accurate range reduction with pi at 40-digit precision. Naive mod-2pi fails completely.",
  "setup": {
   "fresh": true,
   "conds": {
    "angle": "rad"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sin\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "-0.852200849767189"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.cancellation.small",
  "group": "torture",
  "desc": "Catastrophic cancellation: 1 + 1e-20 - 1 returns 1e-20. Tests that the engine preserves small values after adding and subtracting large ones.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"EE\"]",
   ".keypad button[data-func=\"neg\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"sub\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1e-20"
   ],
   "depth": 1
  },
  "source": "derived"
 },
 {
  "id": "torture.power.100",
  "group": "torture",
  "desc": "High power: 2^100 at 40-digit precision. The result has 31 digits; tests that the power function does not lose precision.",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pow\"]"
  ],
  "expect": {
   "err": false,
   "line": [
    "1.26765060022823e+30"
   ],
   "depth": 1
  },
  "source": "derived"
 }
];
