/* palice/register.js - browser form of palice/js/src/register.js
   (port of register.c (register_all_handlers, DEFINE_DISPATCH)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const S = require('./handlers_stack');
const M = require('./handlers_math');
const T = require('./handlers_strings');
const A = require('./handlers_arrays');
const X = require('./exec');

// Single-rule dispatch operator: create the dispatch object, attach one
// rule, and bind it under name (port of the DEFINE_DISPATCH macro). For
// multi-rule operators (e.g. "+"), call newDispatch / addDispatchRule /
// loadDispatch directly instead.
function defineDispatch(state, name, handler, arity, ...typeLists) {
    const vm = state.vm;
    const d = vm.newDispatch(state);
    vm.addDispatchRule(state, d, handler, arity, ...typeLists);
    vm.loadDispatch(state, d, name);
}

// type shorthands matching the C (DispatchTypes){n, (int[]){...}} literals
const T_NUM = [C.TYPE_INT, C.TYPE_FLOAT];
// The host's numeric type joins the native pair wherever a word takes a
// number: an index, a count, a comparison operand. The bridge installs the
// Decimal rules for arithmetic and comparison at host level; the words whose
// rules live here (the indexed family) name the type directly.
const T_NUM_HOST = [C.TYPE_INT, C.TYPE_FLOAT, C.TYPE_DECIMAL];
const T_STR_ARR = [C.TYPE_STRING, C.TYPE_ARRAY];
const T_SEQ = [C.TYPE_STRING, C.TYPE_ARRAY, C.TYPE_CODE, C.TYPE_PACKED];

function registerAllHandlers(state) {
    const vm = state.vm;
    const rb = (name, handler, nump) => vm.registerBuiltin(state, name, handler, nump);
    const rbi = (name, value) => vm.registerBuiltinInt(state, name, value);

    // Dispatch & Math
    // "+" is numeric addition or concatenation: two rules on one object.
    // First matching rule wins, so the numeric rule is tried first.
    const addDispatch = vm.newDispatch(state);
    vm.addDispatchRule(state, addDispatch, M.addHandler, 2, T_NUM, T_NUM);
    vm.addDispatchRule(state, addDispatch, A.concatHandler, 2, T_STR_ARR, T_STR_ARR);
    vm.loadDispatch(state, addDispatch, '+');
    defineDispatch(state, '-', M.subHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '*', M.multHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '/', M.divHandler, 2, T_NUM, T_NUM);

    // Core & Stack
    rb('print',      S.printHandler, 1);
    rb('store',      A.storeHandler, 2);
    rb('fetch',      A.fetchHandler, 1);
    rb('name',       A.nameHandler, 1);
    rb('newdict',    A.newdictHandler, 0);
    defineDispatch(state, 'setdict', A.setdictHandler, 1, [C.TYPE_DICT]);
    rb('popdict',    A.popdictHandler, 0);
    rb('curdict',    A.curdictHandler, 0);
    rb('dictdepth',  A.dictdepthHandler, 0);
    rb('showstack',  S.showstackHandler, 0);
    rb('{',          X.codeStartHandler, 0);
    rb('[',          X.arrayStartHandler, 0);
    rb('}',          X.codeEndHandler, 0);
    rb(']',          X.arrayEndHandler, 0);
    defineDispatch(state, 'lambda', X.lambdaHandler, 1, [C.TYPE_ARRAY]);
    defineDispatch(state, 'exec', X.execHandler, 1, [C.TYPE_CODE]);
    defineDispatch(state, 'exec2', X.exec2Handler, 2, [C.TYPE_QUOTE], [C.TYPE_CODE]);
    rb('setlabel',   X.setlabelHandler, 2);
    rb('gc_collect', () => state.vm.heap.gcCollectHandler(), 0);
    // "get" and "set" are multi-rule: positional and dictionary forms on one
    // object each. Rule order is preserved from the original table.
    const getDispatch = vm.newDispatch(state);
    vm.addDispatchRule(state, getDispatch, A.getHandler, 2, T_NUM_HOST, T_SEQ);
    vm.addDispatchRule(state, getDispatch, A.dictFetchHandler, 2,
                       [C.TYPE_QUOTE], [C.TYPE_DICT]);
    vm.loadDispatch(state, getDispatch, 'get');

    const setDispatch = vm.newDispatch(state);
    // setHandler pops index, then value, then sequence (top first), so the
    // lists run index, value, sequence. (The upstream table had the value last,
    // which never matched the handler.)
    vm.addDispatchRule(state, setDispatch, A.setHandler, 3,
                       T_NUM_HOST, [C.TYPE_ANY], T_SEQ);
    // The rule's type lists are read top-of-stack first, and dictStoreHandler
    // pops key, then value, then dict - so the lists run in that order. (The
    // upstream table had them dict-first, which never matched the handler and
    // left the dictionary form of `set` unreachable.)
    vm.addDispatchRule(state, setDispatch, A.dictStoreHandler, 3,
                       [C.TYPE_QUOTE], [C.TYPE_ANY], [C.TYPE_DICT]);
    vm.loadDispatch(state, setDispatch, 'set');

    defineDispatch(state, 'append', A.appendHandler, 2, [C.TYPE_ANY], T_SEQ);

    // Stack Ops
    rb('dup',   S.dupHandler,   1);
    rb('drop',  S.dropHandler,  1);
    rb('swap',  S.swapHandler,  2);
    rb('over',  S.overHandler,  2);
    rb('rot',   S.rotHandler,   3);
    rb('nip',   S.nipHandler,   2);
    rb('tuck',  S.tuckHandler,  2);
    rb('depth', S.depthHandler, 0);
    rb('clear', S.clearHandler, 0);
    defineDispatch(state, 'index', S.indexHandler, 2, T_NUM_HOST, [C.TYPE_ANY]);
    defineDispatch(state, 'roll', S.rollHandler, 3, T_NUM_HOST, T_NUM_HOST, [C.TYPE_ANY]);

    // Introspection & Type
    defineDispatch(state, 'size', A.sizeHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'type', A.typeHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'settype', A.settypeHandler, 2, T_NUM_HOST, [C.TYPE_ANY]);
    defineDispatch(state, 'newtype', A.newtypeHandler, 1, [C.TYPE_STRING]);
    rbi('_TYPE_INT',    C.TYPE_INT);
    rbi('_TYPE_FLOAT',  C.TYPE_FLOAT);
    rbi('_TYPE_STRING', C.TYPE_STRING);
    rbi('_TYPE_ARRAY',  C.TYPE_ARRAY);
    rbi('_TYPE_FUNC',   C.TYPE_FUNC);
    rbi('_TYPE_DICT',   C.TYPE_DICT);
    rbi('_TYPE_CODE',   C.TYPE_CODE);
    rbi('_num_usertypes', 0);

    // Conversion & String
    defineDispatch(state, 'num2str', T.num2strHandler, 1, T_NUM);
    defineDispatch(state, 'str2num', T.str2numHandler, 1, [C.TYPE_STRING]);
    rb('dictstack',            A.dictstackHandler, 0);
    defineDispatch(state, '?:',         M.ternaryHandler, 3, [C.TYPE_ANY], [C.TYPE_ANY], [C.TYPE_ANY]);
    defineDispatch(state, '==',         M.eqHandler, 2, [C.TYPE_ANY], [C.TYPE_ANY]);
    defineDispatch(state, '!=',         M.neqHandler, 2, [C.TYPE_ANY], [C.TYPE_ANY]);
    defineDispatch(state, '<',          M.ltHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '>',          M.gtHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '<=',         M.leHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '>=',         M.geHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, '&&',         M.andHandler, 2, [C.TYPE_ANY], [C.TYPE_ANY]);
    defineDispatch(state, '||',         M.orHandler, 2, [C.TYPE_ANY], [C.TYPE_ANY]);
    defineDispatch(state, '!',          M.notHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'len',        A.lenHandler, 1, T_SEQ);
    defineDispatch(state, 'slice',      A.sliceHandler, 3, T_NUM, T_NUM, [C.TYPE_STRING, C.TYPE_ARRAY, C.TYPE_CODE]);
    defineDispatch(state, 'substr',     T.substrHandler, 3, T_NUM, T_NUM, [C.TYPE_STRING]);
    defineDispatch(state, 'indexof',    T.indexofHandler, 2, [C.TYPE_STRING], [C.TYPE_STRING]);
    defineDispatch(state, 'pop',        A.popHandler, 1, [C.TYPE_ARRAY]);
    defineDispatch(state, 'push',       A.pushHandler, 2, [C.TYPE_ANY], [C.TYPE_ARRAY]);
    defineDispatch(state, '%',          M.modHandler, 2, [C.TYPE_INT], [C.TYPE_INT]);
    defineDispatch(state, 'abs',        M.absHandler, 1, T_NUM);
    defineDispatch(state, 'min',        M.minHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, 'max',        M.maxHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, 'toupper',    T.toupperHandler, 1, [C.TYPE_STRING]);
    defineDispatch(state, 'tolower',    T.tolowerHandler, 1, [C.TYPE_STRING]);
    defineDispatch(state, 'trim',       T.trimHandler, 1, [C.TYPE_STRING]);
    defineDispatch(state, 'startswith', T.startswithHandler, 2, [C.TYPE_STRING], [C.TYPE_STRING]);
    defineDispatch(state, 'endswith',   T.endswithHandler, 2, [C.TYPE_STRING], [C.TYPE_STRING]);
    defineDispatch(state, 'first',      A.firstHandler, 1, [C.TYPE_ARRAY]);
    defineDispatch(state, 'last',       A.lastHandler, 1, [C.TYPE_ARRAY]);
    defineDispatch(state, 'reverse',    A.reverseHandler, 1, [C.TYPE_ARRAY]);
    defineDispatch(state, 'keys',       A.keysHandler, 1, [C.TYPE_DICT]);
    defineDispatch(state, 'values',     A.valuesHandler, 1, [C.TYPE_DICT]);
    defineDispatch(state, 'has_key?',   A.hasKeyPHandler, 2, [C.TYPE_QUOTE], [C.TYPE_DICT]);
    defineDispatch(state, 'to_int',     A.toIntHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'to_float',   A.toFloatHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'to_string',  A.toStringHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'packed_new', A.packedNewHandler, 1, T_NUM);
    defineDispatch(state, 'bsize',      A.bsizeHandler, 1, [C.TYPE_ANY]);
    defineDispatch(state, 'bytes_to_int',    A.bytesToIntHandler, 3, T_NUM, T_NUM, [C.TYPE_PACKED]);
    defineDispatch(state, 'int_to_bytes',    A.intToBytesHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, 'bytes_to_float',  A.bytesToFloatHandler, 3, T_NUM, T_NUM, [C.TYPE_PACKED]);
    defineDispatch(state, 'float_to_bytes',  A.floatToBytesHandler, 2, T_NUM, T_NUM);
    defineDispatch(state, 'bytes_fill',      A.bytesFillHandler, 2, T_NUM, [C.TYPE_PACKED]);
}

module.exports = { registerAllHandlers };

    window.Pal['register'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
