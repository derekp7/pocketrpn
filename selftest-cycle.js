/* PocketRPN self-test cycle vectors - GENERATED FILE, do not edit by hand.
   Regenerate with:  python3 tools/selftest-cycle-gen.py
   The ALG/CMD full-cycle torture set: every function, operator and stack
   operation driven through the real key bed in both line modes, as one
   shared-machine chain. Expected values are derived (exact arithmetic,
   exact inverse pairs, the published pi rendering) - never observed.
   Case shape and semantics: see the header comment in selftest.js. */

'use strict';

var RPN_CYCLE_VECTORS = [
 {
  "id": "cycle.alg.enter",
  "group": "cycle",
  "desc": "Cycle: a fresh machine, then enter ALG mode - Inv on the Deg/Rad key (the RPN/ALG face).",
  "setup": {
   "fresh": true
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-inv"
  ],
  "expect": {
   "depth": 0,
   "entry": "",
   "err": false
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.base",
  "group": "cycle",
  "desc": "ALG cycle: type 16 and commit with ENTER - the base value.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 1,
   "entry": "",
   "err": false,
   "line": [
    "16"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.add",
  "group": "cycle",
  "desc": "ALG cycle: addition: 16+3=19.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 2,
   "entry": "",
   "err": false,
   "line": [
    "19"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.sub",
  "group": "cycle",
  "desc": "ALG cycle: subtraction: 19-2=17.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"9\"]",
   ".keypad button[data-func=\"sub\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 3,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.mul",
  "group": "cycle",
  "desc": "ALG cycle: multiplication: 17x3=51.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"7\"]",
   ".keypad button[data-func=\"mul\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 4,
   "entry": "",
   "err": false,
   "line": [
    "51"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.div",
  "group": "cycle",
  "desc": "ALG cycle: division: 51/3=17.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"div\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 5,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pow",
  "group": "cycle",
  "desc": "ALG cycle: power: 17^2=289.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"7\"]",
   ".keypad button[data-func=\"pow\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 6,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.sqrt",
  "group": "cycle",
  "desc": "ALG cycle: the prefix square-root glyph: sqrt(16)=4.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 7,
   "entry": "",
   "err": false,
   "line": [
    "4"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.sq",
  "group": "cycle",
  "desc": "ALG cycle: the square face (Inv on sqrt, ^2): 4^2=16.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-inv",
   ".btn-enter"
  ],
  "expect": {
   "depth": 8,
   "entry": "",
   "err": false,
   "line": [
    "16"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.log",
  "group": "cycle",
  "desc": "ALG cycle: log(1000)=3.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"log\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 9,
   "entry": "",
   "err": false,
   "line": [
    "3"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pow10",
  "group": "cycle",
  "desc": "ALG cycle: the Inv-log face pow10(3)=1000.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"log\"]",
   ".btn-inv",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 10,
   "entry": "",
   "err": false,
   "line": [
    "1000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.sin",
  "group": "cycle",
  "desc": "ALG cycle: sin(30)=1/2.",
  "setup": {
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
   "depth": 11,
   "entry": "",
   "err": false,
   "line": [
    "0.5"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.asin",
  "group": "cycle",
  "desc": "ALG cycle: the Inv-sin face asin(1/2)=30.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]",
   ".btn-inv",
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 12,
   "entry": "",
   "err": false,
   "line": [
    "30"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pct",
  "group": "cycle",
  "desc": "ALG cycle: the binary percent is the remainder: 7 % 3 = 1.",
  "setup": {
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
   "depth": 13,
   "entry": "",
   "err": false,
   "line": [
    "1"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pct100",
  "group": "cycle",
  "desc": "ALG cycle: another remainder with the binary percent: 20 % 6 = 2.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"pct\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 14,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pi",
  "group": "cycle",
  "desc": "ALG cycle: the pi constant at full precision.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 15,
   "entry": "",
   "err": false,
   "line": [
    "3.14159265358979"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.pidiv",
  "group": "cycle",
  "desc": "ALG cycle: pi/pi=1, proving the value is the library pi.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".keypad button[data-func=\"div\"]",
   ".keypad button[data-func=\"pi\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 16,
   "entry": "",
   "err": false,
   "line": [
    "1"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.ee",
  "group": "cycle",
  "desc": "ALG cycle: the EE key: 2 EE 3 is one number, 2e+3 = 2000.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 17,
   "entry": "",
   "err": false,
   "line": [
    "2000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.ssto",
  "group": "cycle",
  "desc": "ALG cycle: SSTO(1,42) stores 42 into register 1 and returns it.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"swap\"]",
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 18,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.srcl",
  "group": "cycle",
  "desc": "ALG cycle: SRCL(1) recalls it.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-inv",
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"over\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 19,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.history",
  "group": "cycle",
  "desc": "ALG cycle: edit recalls the most recent formula (SRCL(1)) into the line.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "depth": 19,
   "entry": "SRCL(1)",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.history.clear",
  "group": "cycle",
  "desc": "ALG cycle: C clears the recalled formula.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "depth": 19,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.refuse",
  "group": "cycle",
  "desc": "ALG cycle refusal: 1 divided by 0 lights ERR and keeps the expression in the line.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".keypad button[data-func=\"div\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter"
  ],
  "expect": {
   "depth": 19,
   "entry": "1\u00f70",
   "err": true
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.refuse.clear",
  "group": "cycle",
  "desc": "ALG cycle: C clears the refused line.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "depth": 19,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alg.exit",
  "group": "cycle",
  "desc": "ALG cycle: exit to RPN with Inv on Deg/Rad; every committed value survives, top 42.",
  "setup": {
   "conds": {
    "entry": "alg"
   }
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-inv"
  ],
  "expect": {
   "depth": 19,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.enter",
  "group": "cycle",
  "desc": "Cycle: enter CMD mode from RPN - Fn+Inv on the Deg/Rad key (the CMD face).",
  "setup": {
   "conds": {
    "entry": "rpn"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-fn",
   ".btn-inv"
  ],
  "expect": {
   "depth": 19,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.base",
  "group": "cycle",
  "desc": "CMD cycle: type 16 and run it with Fn+ENTER - the base value.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 20,
   "entry": "",
   "err": false,
   "line": [
    "16"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.arith1",
  "group": "cycle",
  "desc": "CMD cycle: addition then subtraction as postfix lines - 16 3 + =19, 19 2 - =17, auto-spacing doing the delimiter work.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"add\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"9\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"sub\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 22,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.arith2",
  "group": "cycle",
  "desc": "CMD cycle: multiplication, division and power - 17 3 * =51, 51 3 / =17, 17 2 ^ =289.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"mul\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"div\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"pow\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 25,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.ee",
  "group": "cycle",
  "desc": "CMD cycle: the EE key - 2 EE 3 is one number, 2e+3 = 2000.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"EE\"]",
   ".btn-num[data-reg=\"3\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "2000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.dup",
  "group": "cycle",
  "desc": "CMD cycle: the dup key files dup; the top is duplicated.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"dup\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 27,
   "entry": "",
   "err": false,
   "line": [
    "2000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.dupadd",
  "group": "cycle",
  "desc": "CMD cycle: then + - the duplicated top is added to itself.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"add\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "4000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.drop",
  "group": "cycle",
  "desc": "CMD cycle: the drop key files drop; the doubled top comes off.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"drop\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 25,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.over",
  "group": "cycle",
  "desc": "CMD cycle: the over key files over; Y is copied above X.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"over\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.swap",
  "group": "cycle",
  "desc": "CMD cycle: the swap key files swap; the top two exchange.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"swap\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.rolldown",
  "group": "cycle",
  "desc": "CMD cycle: the roll-down key files rollDown; the old X lands at the bottom.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"roll\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.rollup",
  "group": "cycle",
  "desc": "CMD cycle: Inv on roll files rollUp; every level drops one.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-inv",
   ".keypad button[data-func=\"roll\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.nip",
  "group": "cycle",
  "desc": "CMD cycle: Fn on dup files nip; Y is deleted.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"dup\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 25,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.tuck",
  "group": "cycle",
  "desc": "CMD cycle: Fn+Inv on dup files tuck; X is copied below Y.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"dup\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.rotdown",
  "group": "cycle",
  "desc": "CMD cycle: Fn on swap files rotDown; the top three rotate.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"swap\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.rotup",
  "group": "cycle",
  "desc": "CMD cycle: Fn+Inv on swap files rotUp; the top three rotate back.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"swap\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.npick",
  "group": "cycle",
  "desc": "CMD cycle: 2 then Fn on over files nPick; the second level is copied.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-fn",
   ".keypad button[data-func=\"over\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 27,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.ndrop",
  "group": "cycle",
  "desc": "CMD cycle: 1 then Fn on drop files nDrop; the top level comes off.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-fn",
   ".keypad button[data-func=\"drop\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "289"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.nrolldown",
  "group": "cycle",
  "desc": "CMD cycle: 2 then Fn on roll files nRollDown; the top two rotate inside their window.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-fn",
   ".keypad button[data-func=\"roll\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.nrollup",
  "group": "cycle",
  "desc": "CMD cycle: 2 then Fn+Inv on roll files nRollUp; the window rotates back.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"roll\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 26,
   "entry": "",
   "err": false,
   "line": [
    "17"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.depth",
  "group": "cycle",
  "desc": "CMD cycle: Fn+Inv on drop files depth; the stack depth joins the stack.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"drop\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 27,
   "entry": "",
   "err": false,
   "line": [
    "26"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.verb.neg",
  "group": "cycle",
  "desc": "CMD cycle: Fn on neg files neg; the top changes sign.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".keypad button[data-func=\"neg\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 27,
   "entry": "",
   "err": false,
   "line": [
    "-26"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.1",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: sqrt(16) = 4",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"6\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 28,
   "entry": "",
   "err": false,
   "line": [
    "4"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.2",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: 2^3 = 8",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"pow\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 29,
   "entry": "",
   "err": false,
   "line": [
    "8"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.3",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: cube root of 8 = 2 (Fn on sqrt)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 30,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.4",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: 1/4",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".keypad button[data-func=\"recip\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 31,
   "entry": "",
   "err": false,
   "line": [
    "0.25"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.5",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: 5! = 120 (Fn on 1/x)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"recip\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 32,
   "entry": "",
   "err": false,
   "line": [
    "120"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.6",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: log10(1000) = 3",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-num[data-reg=\"0\"]",
   ".keypad button[data-func=\"log\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 33,
   "entry": "",
   "err": false,
   "line": [
    "3"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.7",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: log2(8) = 3 (Fn on log)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"8\"]",
   ".btn-fn",
   ".keypad button[data-func=\"log\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 34,
   "entry": "",
   "err": false,
   "line": [
    "3"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.normal.8",
  "group": "cycle",
  "desc": "CMD cycle, normal faces: gamma(5) = 4! = 24 (Fn on ln)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-fn",
   ".keypad button[data-func=\"ln\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 35,
   "entry": "",
   "err": false,
   "line": [
    "24"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.1",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: asin(1/2) = 30",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 36,
   "entry": "",
   "err": false,
   "line": [
    "30"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.2",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: acos(1/2) = 60",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   "#key-dot",
   ".btn-num[data-reg=\"5\"]",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 37,
   "entry": "",
   "err": false,
   "line": [
    "60"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.3",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: atan(0) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 38,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.4",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: exp(0) = 1 (Inv on ln)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-inv",
   ".keypad button[data-func=\"ln\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 39,
   "entry": "",
   "err": false,
   "line": [
    "1"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.5",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: 10^3 = 1000 (Inv on log)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"3\"]",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 40,
   "entry": "",
   "err": false,
   "line": [
    "1000"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.inv.6",
  "group": "cycle",
  "desc": "CMD cycle, Inv faces: 4^2 = 16 (Inv on sqrt)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 41,
   "entry": "",
   "err": false,
   "line": [
    "16"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fn.1",
  "group": "cycle",
  "desc": "CMD cycle, Fn faces: sinh(0) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sin\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 42,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fn.2",
  "group": "cycle",
  "desc": "CMD cycle, Fn faces: cosh(0) = 1",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"cos\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 43,
   "entry": "",
   "err": false,
   "line": [
    "1"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fn.3",
  "group": "cycle",
  "desc": "CMD cycle, Fn faces: tanh(0) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"tan\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 44,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fn.4",
  "group": "cycle",
  "desc": "CMD cycle, Fn faces: log base 3 of 9 = 2 (Fn on x^y)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"9\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".btn-fn",
   ".keypad button[data-func=\"pow\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 45,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.1",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: asinh(0) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sin\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 46,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.2",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: acosh(1) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"cos\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 47,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.3",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: atanh(0) = 0",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"tan\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 48,
   "entry": "",
   "err": false,
   "line": [
    "0"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.4",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: 2^1 = 2 (Fn+Inv on log)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"log\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 49,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.5",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: 2^3 = 8 (Fn+Inv on sqrt)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"2\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 50,
   "entry": "",
   "err": false,
   "line": [
    "8"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.fninv.6",
  "group": "cycle",
  "desc": "CMD cycle, Fn+Inv faces: inverse factorial of 120 = 5 (Fn+Inv on 1/x)",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"recip\"]",
   ".btn-fn",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 51,
   "entry": "",
   "err": false,
   "line": [
    "5"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.pct.1",
  "group": "cycle",
  "desc": "CMD cycle: the % operator is the remainder, spoken postfix: 7 3 % = 1",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"3\"]",
   ".keypad button[data-func=\"pct\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 52,
   "entry": "",
   "err": false,
   "line": [
    "1"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.pct.2",
  "group": "cycle",
  "desc": "CMD cycle: another remainder: 17 5 % = 2",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"7\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"5\"]",
   ".keypad button[data-func=\"pct\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 53,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.pct.3",
  "group": "cycle",
  "desc": "CMD cycle, the percent family: Fn-% files pctChg: 50 to 20 is -60%",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"5\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"2\"]",
   ".btn-num[data-reg=\"0\"]",
   ".btn-fn",
   ".keypad button[data-func=\"pct\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 54,
   "entry": "",
   "err": false,
   "line": [
    "-60"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.fn.const",
  "group": "cycle",
  "desc": "CMD cycle, the pi key: the line resolves the pi symbol to the library value.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"pi\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 55,
   "entry": "",
   "err": false,
   "line": [
    "3.14159265358979"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.reg.ssto",
  "group": "cycle",
  "desc": "CMD cycle: 42 1 SSTO files 42 into register 1 and consumes both; the stack is unchanged.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-num[data-reg=\"2\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"1\"]",
   ".btn-fn",
   ".keypad button[data-func=\"sto\"]",
   ".btn-fn",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 55,
   "entry": "",
   "err": false,
   "line": [
    "3.14159265358979"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.reg.srcl",
  "group": "cycle",
  "desc": "CMD cycle: SRCL (Fn+Inv on STO) arms the register pick; the digit recalls register 1's 42 into the line, and running the line pushes it.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-enter",
   ".btn-inv",
   ".btn-fn"
  ],
  "expect": {
   "depth": 56,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.reg.sclr",
  "group": "cycle",
  "desc": "CMD cycle: 1 SCLR (Inv on C) clears register 1 and drops the number.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-inv",
   ".keypad button[data-func=\"clear\"]",
   ".btn-inv",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 56,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.reg.srcl.empty",
  "group": "cycle",
  "desc": "CMD cycle: SRCL on an empty register stays armed silently - no ERR, the stack does not move, and the pick is still live at the case end.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"sto\"]",
   ".btn-num[data-reg=\"1\"]"
  ],
  "expect": {
   "depth": 56,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ],
   "sto": "rcl"
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.reg.srcl.empty.clear",
  "group": "cycle",
  "desc": "CMD cycle: C clears the line (the armed pick is reset at the case boundary, so this is the plain clear).",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "depth": 56,
   "entry": "",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.edit.bs",
  "group": "cycle",
  "desc": "CMD cycle: type 12, backspace - a number is text now: one press deletes one digit, leaving 1.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   "#key-bs"
  ],
  "expect": {
   "depth": 56,
   "entry": "1",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.edit.cursor",
  "group": "cycle",
  "desc": "CMD cycle: clear, type 12, step the cursor left into the token and back right - a number is text, the pair steps through it.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]",
   ".btn-num[data-reg=\"1\"]",
   ".btn-num[data-reg=\"2\"]",
   ".keypad button[data-func=\"curL\"]",
   ".keypad button[data-func=\"curR\"]"
  ],
  "expect": {
   "depth": 56,
   "entry": "12",
   "err": false,
   "line": [
    "42"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.edit.run",
  "group": "cycle",
  "desc": "CMD cycle: run the 12 sitting in the line.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 57,
   "entry": "",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.history",
  "group": "cycle",
  "desc": "CMD cycle: edit recalls the most recent command line (12).",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"edit\"]"
  ],
  "expect": {
   "depth": 57,
   "entry": "12",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.history.clear",
  "group": "cycle",
  "desc": "CMD cycle: C clears the recalled line.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "depth": 57,
   "entry": "",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.refuse",
  "group": "cycle",
  "desc": "CMD cycle refusal: 4 9 - sqrt is sqrt(-5); ERR lights, the text is kept and the stack does not move.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-num[data-reg=\"4\"]",
   ".btn-enter",
   ".btn-num[data-reg=\"9\"]",
   ".keypad button[data-func=\"sub\"]",
   ".keypad button[data-func=\"sqrt\"]",
   ".btn-fn",
   ".btn-enter",
   ".btn-fn"
  ],
  "expect": {
   "depth": 57,
   "entry": "4 9 \u2212 sqrt ",
   "err": true
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.refuse.clear",
  "group": "cycle",
  "desc": "CMD cycle: C clears the refused line.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]"
  ],
  "expect": {
   "depth": 57,
   "entry": "",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.cmd.exit",
  "group": "cycle",
  "desc": "CMD cycle: exit to RPN with Fn+Inv on Deg/Rad; the stack holds every committed value.",
  "setup": {
   "conds": {
    "entry": "cmd"
   }
  },
  "keys": [
   ".btn-fn",
   ".btn-inv",
   ".keypad button[data-func=\"degRad\"]",
   ".btn-fn",
   ".btn-inv"
  ],
  "expect": {
   "depth": 57,
   "entry": "",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alpha.enter",
  "group": "cycle",
  "desc": "Alpha bed cycle: the bed's own door (bed condition walks setCalcMode's real gate); the keybed repaints to the script alphabet - dup wears 'a'.",
  "setup": {
   "conds": {
    "bed": "alpha"
   }
  },
  "keys": [],
  "expect": {
   "depth": 57,
   "entry": "",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alpha.type",
  "group": "cycle",
  "desc": "Alpha bed cycle: the base page types letters into the line - 'a' then 'b' compose 'ab', plain text with no built-in mark.",
  "setup": {
   "conds": {
    "bed": "alpha"
   }
  },
  "keys": [
   "button[data-func=\"dup\"]",
   "button[data-func=\"over\"]"
  ],
  "expect": {
   "depth": 57,
   "entry": "ab",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alpha.symbolpage",
  "group": "cycle",
  "desc": "Alpha bed cycle: Fn flips the bed's OWN symbol page - dup now wears '{', over '}' - and the typed brace joins the line (C first: the line is the previous case's leftover).",
  "setup": {
   "conds": {
    "bed": "alpha"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]",
   ".btn-fn",
   "button[data-func=\"dup\"]"
  ],
  "expect": {
   "depth": 57,
   "entry": "{",
   "err": false,
   "line": [
    "12"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alpha.run",
  "group": "cycle",
  "desc": "Alpha bed cycle: the Menu key is the run door - a '2' composed on the symbol page (Fn for digits, C first for a clean line) runs via alphaRun, pushing 2, and the line clears. (A spaced arithmetic line is the home bed's job - it auto-spaces; the alpha bed types raw glyphs, so this tests the door with a single token.)",
  "setup": {
   "conds": {
    "bed": "alpha"
   }
  },
  "keys": [
   ".keypad button[data-func=\"clear\"]",
   ".btn-fn",
   ".btn-num[data-reg=\"2\"]",
   "button[data-func=\"menu\"]"
  ],
  "expect": {
   "depth": 58,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 },
 {
  "id": "cycle.alpha.exit",
  "group": "cycle",
  "desc": "Alpha bed cycle: leaving the bed (bed condition resets to sci) restores the keybed - dup wears its plain 'dup' face again.",
  "setup": {
   "conds": {
    "entry": "rpn"
   }
  },
  "keys": [],
  "expect": {
   "depth": 58,
   "entry": "",
   "err": false,
   "line": [
    "2"
   ]
  },
  "source": "derived"
 }
];

if (typeof module !== 'undefined' && module.exports) module.exports = RPN_CYCLE_VECTORS;
if (typeof window !== 'undefined') window.RPN_CYCLE_VECTORS = RPN_CYCLE_VECTORS;
