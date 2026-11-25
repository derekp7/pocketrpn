/* palice/handlers_math.js - browser form of palice/js/src/handlers_math.js
   (port of handlers_math.c).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const { OBJ } = require('./vm');
const { istackPush, istackPop } = require('./stack');
const { num2float } = require('./strings');

// Operation codes for mathHandlerInternal (vm.h MATH_ADD/SUB/MUL/DIV).
const MATH_ADD = 0;
const MATH_SUB = 1;
const MATH_MUL = 2;
const MATH_DIV = 3;

function mathHandlerInternal(state, op) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const a = OBJ(state, aIdx);
    const b = OBJ(state, bIdx);

    let resIdx;
    if (a.type === C.TYPE_INT && b.type === C.TYPE_INT && op !== MATH_DIV) {
        // INT+INT stays INT (except division, which is always FLOAT)
        if (op === MATH_ADD)      resIdx = state.vm.heap.allocInt(a.data.intVal + b.data.intVal);
        else if (op === MATH_SUB) resIdx = state.vm.heap.allocInt(a.data.intVal - b.data.intVal);
        else if (op === MATH_MUL) resIdx = state.vm.heap.allocInt(a.data.intVal * b.data.intVal);
        else                      resIdx = state.vm.heap.allocInt(0n);
    } else {
        const fa = num2float(a), fb = num2float(b);
        if (op === MATH_ADD)      resIdx = state.vm.heap.allocFloat(fa + fb);
        else if (op === MATH_SUB) resIdx = state.vm.heap.allocFloat(fa - fb);
        else if (op === MATH_MUL) resIdx = state.vm.heap.allocFloat(fa * fb);
        else if (op === MATH_DIV) resIdx = state.vm.heap.allocFloat(fa / fb);
        else                      resIdx = state.vm.heap.allocFloat(0.0);
    }
    istackPush(state.dataStack, resIdx);
}

// Arithmetic builtin wrappers around mathHandlerInternal.
function addHandler(state, name) { mathHandlerInternal(state, MATH_ADD); }
function subHandler(state, name) { mathHandlerInternal(state, MATH_SUB); }
function multHandler(state, name) { mathHandlerInternal(state, MATH_MUL); }
function divHandler(state, name) { mathHandlerInternal(state, MATH_DIV); }

function ternaryHandler(state) {
    const falseIdx = istackPop(state.dataStack);
    const trueIdx  = istackPop(state.dataStack);
    const condIdx  = istackPop(state.dataStack);

    const o = OBJ(state, condIdx);
    let condVal = 0.0;
    if (o.type === C.TYPE_INT)        condVal = Number(o.data.intVal);
    else if (o.type === C.TYPE_FLOAT) condVal = o.data.floatVal;

    if (condVal !== 0.0) istackPush(state.dataStack, trueIdx);
    else                 istackPush(state.dataStack, falseIdx);
}

function eqHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const a = OBJ(state, aIdx);
    const b = OBJ(state, bIdx);

    let result = 0;
    if (a.type === b.type) {
        switch (a.type) {
            case C.TYPE_INT:    result = (a.data.intVal === b.data.intVal) ? 1 : 0; break;
            case C.TYPE_FLOAT:  result = (a.data.floatVal === b.data.floatVal) ? 1 : 0; break;
            case C.TYPE_STRING: result = (a.data.strVal === b.data.strVal) ? 1 : 0; break;
            // The host's numeric type compares by VALUE, not by slot: two
            // separate Decimal slots holding 2 are equal, which is what a
            // script reading its own literals expects.
            case C.TYPE_DECIMAL: result = a.data.decVal.equals(b.data.decVal) ? 1 : 0; break;
            default:            result = (aIdx === bIdx) ? 1 : 0; break;
        }
    }
    istackPush(state.dataStack, state.vm.heap.allocInt(result));
}

function neqHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const a = OBJ(state, aIdx);
    const b = OBJ(state, bIdx);

    let result = 1;
    if (a.type === b.type) {
        switch (a.type) {
            case C.TYPE_INT:    result = (a.data.intVal !== b.data.intVal) ? 1 : 0; break;
            case C.TYPE_FLOAT:  result = (a.data.floatVal !== b.data.floatVal) ? 1 : 0; break;
            case C.TYPE_STRING: result = (a.data.strVal !== b.data.strVal) ? 1 : 0; break;
            case C.TYPE_DECIMAL: result = a.data.decVal.equals(b.data.decVal) ? 0 : 1; break;
            default:            result = (aIdx !== bIdx) ? 1 : 0; break;
        }
    } else {
        result = 1;
    }
    istackPush(state.dataStack, state.vm.heap.allocInt(result));
}

function compareFactory(op) {
    return function (state) {
        const bIdx = istackPop(state.dataStack);
        const aIdx = istackPop(state.dataStack);
        const valA = num2float(OBJ(state, aIdx));
        const valB = num2float(OBJ(state, bIdx));
        let result;
        switch (op) {
            case '<':  result = valA <  valB; break;
            case '>':  result = valA >  valB; break;
            case '<=': result = valA <= valB; break;
            case '>=': result = valA >= valB; break;
        }
        istackPush(state.dataStack, state.vm.heap.allocInt(result ? 1 : 0));
    };
}

function andHandler(state) {
    // Short-circuit: the left operand decides, and the right one is only read
    // when the left cannot. With values on the stack the observable difference
    // is that a right-hand error (a non-numeric operand) is never raised when
    // the left already answers - which is what makes these safe to compose
    // with side-effecting code objects later.
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const valA = num2float(OBJ(state, aIdx));
    let result = 0;
    if (valA !== 0.0) result = (num2float(OBJ(state, bIdx)) !== 0.0) ? 1 : 0;
    istackPush(state.dataStack, state.vm.heap.allocInt(result));
}

function orHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const valA = num2float(OBJ(state, aIdx));
    let result = 0;
    if (valA === 0.0) result = (num2float(OBJ(state, bIdx)) !== 0.0) ? 1 : 0;
    istackPush(state.dataStack, state.vm.heap.allocInt(result));
}

function notHandler(state) {
    const idx = istackPop(state.dataStack);
    const val = num2float(OBJ(state, idx));
    istackPush(state.dataStack, state.vm.heap.allocInt(val === 0.0 ? 1 : 0));
}

function modHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const a = OBJ(state, aIdx);
    const b = OBJ(state, bIdx);

    if (a.type !== C.TYPE_INT || b.type !== C.TYPE_INT) {
        process.stderr.write('Error: % requires two integers\n');
        return;
    }
    const valB = b.data.intVal;
    if (valB === 0n) {
        process.stderr.write('Error: modulo by zero\n');
        return;
    }
    istackPush(state.dataStack, state.vm.heap.allocInt(a.data.intVal % valB));
}

function absHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    if (o.type === C.TYPE_INT) {
        const val = o.data.intVal;
        istackPush(state.dataStack, state.vm.heap.allocInt(val < 0n ? -val : val));
    } else if (o.type === C.TYPE_FLOAT) {
        const val = o.data.floatVal;
        istackPush(state.dataStack, state.vm.heap.allocFloat(val < 0 ? -val : val));
    } else {
        process.stderr.write('Error: abs requires number\n');
    }
}

function minMaxFactory(isMin) {
    return function (state) {
        const bIdx = istackPop(state.dataStack);
        const aIdx = istackPop(state.dataStack);
        const a = OBJ(state, aIdx);
        const b = OBJ(state, bIdx);
        const valA = num2float(a);
        const valB = num2float(b);

        const result = isMin
            ? (valA < valB ? valA : valB)
            : (valA > valB ? valA : valB);

        if (a.type === C.TYPE_INT && b.type === C.TYPE_INT)
            istackPush(state.dataStack, state.vm.heap.allocInt(BigInt(Math.trunc(result))));
        else
            istackPush(state.dataStack, state.vm.heap.allocFloat(result));
    };
}

module.exports = {
    mathHandlerInternal, addHandler, subHandler, multHandler, divHandler,
    ternaryHandler, eqHandler, neqHandler,
    ltHandler: compareFactory('<'), gtHandler: compareFactory('>'),
    leHandler: compareFactory('<='), geHandler: compareFactory('>='),
    andHandler, orHandler, notHandler, modHandler, absHandler,
    minHandler: minMaxFactory(true), maxHandler: minMaxFactory(false),
};

    window.Pal['handlers_math'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
