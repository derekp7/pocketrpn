/* palice/constants.js - browser form of palice/js/src/constants.js
   (port of vm.h (enums, constants)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const STACK_SIZE = 1024;
const HEAP_INITIAL_CAPACITY = 1024;
const HEAP_GROW_FACTOR = 2;
const DICT_STACK_SIZE = 32;

const INITIAL_ARRAY_CAPACITY = 4;
const ARRAY_MAX_SIZE = 128;
// MAX_DISPATCH_RULES is gone: dispatch rules now live inside the
// TYPE_DISPATCH heap objects (data-driven dispatch), unbounded.

const GC_HIGH_WATER_MARK = 90;
const GC_LOW_WATER_MARK = 50;

// dispatchMatchRule's "the stack is too shallow for every rule" signal, kept
// distinct from -1 (no rule's types matched) so the caller can name the real
// problem instead of blaming the operand types.
const DISPATCH_UNDERFLOW = -2;

// Type-code bands (merge plan section 4.2). Dispatch is equality-only:
// nothing in the kernel combines or masks these values (the old bitmask
// dispatch is gone), so the codes below are plain labels, renumbered from
// the C enum's bit values:
//   0          TYPE_NONE, reserved: the "no user type" sentinel - the
//              `usertype ? usertype : type` idiom depends on it being 0
//   1..254     base types
//   255        TYPE_ANY, the dispatch wildcard sentinel (logical only;
//              nothing is ever assigned this value)
//   256..1023  in-code user types: computed by mask from the host's rule
//              structure (word widths, signedness, ...), deterministic
//              across boots; scripts may not stamp these via settype
//   1024..     runtime user types: the newtype/settype allocation base
const MIN_USERTYPE = 1024;        // runtime allocation band base
const INCODE_TYPE_BASE = 256;     // in-code band base (host rule structure)

const TYPE_NONE = 0;
const TYPE_INT = 1;
const TYPE_FLOAT = 2;
const TYPE_STRING = 3;
const TYPE_ARRAY = 4;
const TYPE_FUNC = 5;
const TYPE_DICT = 6;
const TYPE_CODE = 7;
const TYPE_DISPATCH = 8;
const TYPE_PACKED = 9;
const TYPE_LABEL = 10;
const TYPE_QUOTE = 11;
const TYPE_C = 12;
// TYPE_DECIMAL: the host's own numeric type (decimal.js). PocketRPN's register
// stack is backed by these slots (merge plan section 3): the payload is the
// Decimal object itself, so register-width precision is never rounded through
// a double. No heap references live inside - the GC default case is correct.
const TYPE_DECIMAL = 13;
const TYPE_ANY = 255;

// User-type matching in dispatch rules (ported from the Palice C/JS kernel's
// dict_scope user-type dispatch). A dispatch table may declare an inclusive
// user-type range [lo, hi]; while enabled, an operand whose usertype falls in
// that range presents as that (tagged) user type for matching, otherwise the
// base type is used. A rule may list USERTYPE_ANY as a catch-all for any
// operand carrying an in-range user type. The tagged form (usertype |
// USER_TYPE_BIT) keeps a user type from ever colliding with a base type code.
// Values exceed int32 range, so they live here as numbers; addDispatchRuleIdx
// stores them with the same uint32->signed wrap C uses, and dispatch matching
// compares numerically.
const USER_TYPE_BIT = 0x80000000;
const USER_TYPE_MASK = 0x7FFFFFFF;
const USERTYPE_ANY = 0xFFFFFFFF;

// Message system
const MSG_NONE = 0;
const MSG_GC = 1 << 0;
const MSG_TRACE = 1 << 1;
const MSG_INTERNAL = 1 << 2;
const MSG_DUMP = 1 << 3;
const MSG_FATAL = 1 << 4;
const MSG_DEBUG = 1 << 5;

module.exports = {
    STACK_SIZE, HEAP_INITIAL_CAPACITY, HEAP_GROW_FACTOR, DICT_STACK_SIZE,
    INITIAL_ARRAY_CAPACITY, ARRAY_MAX_SIZE, MIN_USERTYPE, DISPATCH_UNDERFLOW,
    GC_HIGH_WATER_MARK, GC_LOW_WATER_MARK,
    TYPE_NONE, TYPE_INT, TYPE_FLOAT, TYPE_STRING, TYPE_ARRAY, TYPE_FUNC,
    TYPE_DICT, TYPE_CODE, TYPE_DISPATCH, TYPE_PACKED, TYPE_LABEL, TYPE_QUOTE,
    TYPE_C, TYPE_ANY, TYPE_DECIMAL, INCODE_TYPE_BASE,
    USER_TYPE_BIT, USER_TYPE_MASK, USERTYPE_ANY,
    MSG_NONE, MSG_GC, MSG_TRACE, MSG_INTERNAL, MSG_DUMP, MSG_FATAL, MSG_DEBUG,
};

    window.Pal['constants'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
