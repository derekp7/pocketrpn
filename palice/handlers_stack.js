/* palice/handlers_stack.js - browser form of palice/js/src/handlers_stack.js
   (port of vm_core.c (stack ops, print)).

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
const { istackPush, istackPop, istackPeek } = require('./stack');
const { heapName } = require('./heap');

// Stack operands are spoken before the word that eats them, so a word asked
// for more than the stack holds is a refusal, not a silent no-op: the machine
// says what it needed and leaves the stack exactly as it was.
function refuseUnderflow(state, name, need) {
    process.stderr.write(`Error: '${name}' needs ${need} item(s), stack depth ${state.dataStack.top}\n`);
}

function dupHandler(state) {
    if (state.dataStack.top < 1) { refuseUnderflow(state, 'dup', 1); return; }
    const idx = istackPeek(state.dataStack);
    istackPush(state.dataStack, idx);
}

function dropHandler(state) {
    if (state.dataStack.isEmpty()) { refuseUnderflow(state, 'drop', 1); return; }
    istackPop(state.dataStack);
}

function swapHandler(state) {
    if (state.dataStack.top < 2) { refuseUnderflow(state, 'swap', 2); return; }
    const idxB = istackPop(state.dataStack);
    const idxA = istackPop(state.dataStack);
    istackPush(state.dataStack, idxB);
    istackPush(state.dataStack, idxA);
}

function overHandler(state) {
    if (state.dataStack.top < 2) { refuseUnderflow(state, 'over', 2); return; }
    const idx = state.dataStack.items[state.dataStack.top - 2];
    istackPush(state.dataStack, idx);
}

function rotHandler(state) {
    if (state.dataStack.top < 3) { refuseUnderflow(state, 'rot', 3); return; }
    const idxA = istackPop(state.dataStack);
    const idxB = istackPop(state.dataStack);
    const idxC = istackPop(state.dataStack);
    istackPush(state.dataStack, idxB);
    istackPush(state.dataStack, idxA);
    istackPush(state.dataStack, idxC);
}

function nipHandler(state) {
    if (state.dataStack.top < 2) { refuseUnderflow(state, 'nip', 2); return; }
    const idxB = istackPop(state.dataStack); // top stays
    istackPop(state.dataStack);              // second item discarded
    istackPush(state.dataStack, idxB);
}

function tuckHandler(state) {
    if (state.dataStack.top < 2) { refuseUnderflow(state, 'tuck', 2); return; }
    const idxB = istackPop(state.dataStack);
    const idxA = istackPop(state.dataStack);
    istackPush(state.dataStack, idxB);
    istackPush(state.dataStack, idxA);
    istackPush(state.dataStack, idxB);
}

function depthHandler(state) {
    const resIdx = state.vm.heap.allocInt(state.dataStack.top);
    istackPush(state.dataStack, resIdx);
}

function clearHandler(state) {
    while (!state.dataStack.isEmpty()) {
        istackPop(state.dataStack);
    }
}

function indexHandler(state) {
    if (state.dataStack.top < 2) { refuseUnderflow(state, 'index', 2); return; }
    const idx = istackPop(state.dataStack);

    const obj = OBJ(state, idx);
    if (obj.type !== C.TYPE_INT) {
        process.stderr.write('Error: Index must be integer\n');
        istackPush(state.dataStack, idx);
        return;
    }

    const depth = Number(obj.data.intVal);

    if (depth < 0 || depth >= state.dataStack.top) {
        process.stderr.write('Error: Index out of range\n');
        istackPush(state.dataStack, idx);
        return;
    }
    const itemIdx = state.dataStack.items[state.dataStack.top - 1 - depth];
    istackPush(state.dataStack, itemIdx);
}

function rollHandler(state) {
    const idxJ = istackPop(state.dataStack);
    const idxN = istackPop(state.dataStack);

    const n = Number(OBJ(state, idxN).data.intVal);
    const j = Number(OBJ(state, idxJ).data.intVal);
    const items = state.dataStack.items;
    for (let k = 0; k < Math.abs(j); k++) {
        if (j > 0) {
            const p = items[state.dataStack.top - n];
            for (let d = n; d > 1; d--) {
                items[state.dataStack.top - d] = items[state.dataStack.top - d + 1];
            }
            items[state.dataStack.top - 1] = p;
        }
        if (j < 0) {
            const p = items[state.dataStack.top - 1];
            for (let d = 1; d < n; d++) {
                items[state.dataStack.top - d] = items[state.dataStack.top - d - 1];
            }
            items[state.dataStack.top - n] = p;
        }
    }
}

function printHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    switch (o.type) {
        case C.TYPE_FLOAT:  process.stdout.write(`${o.data.floatVal.toFixed(6)}\n`); break;
        case C.TYPE_INT:    process.stdout.write(`${o.data.intVal.toString()}\n`); break;
        case C.TYPE_STRING: process.stdout.write(`${o.data.strVal}\n`); break;
        case C.TYPE_FUNC:   process.stdout.write('[FUNCTION]\n'); break;
        case C.TYPE_DICT:   process.stdout.write('[DICTIONARY]\n'); break;
        case C.TYPE_ARRAY:  process.stdout.write('[ARRAY]\n'); break;
        case C.TYPE_CODE:   process.stdout.write('[CODE]\n'); break;
        default:            process.stdout.write('[UNKNOWN]\n'); break;
    }
}

function showstackHandler(state) {
    process.stdout.write(`Stack Contents (${state.dataStack.top} items):\n`);
    for (let i = 0; i < state.dataStack.top; i++) {
        const idx = state.dataStack.items[i];
        if (idx < 0) { process.stdout.write(`  [${i}] [MARKER:${idx}]\n`); continue; }
        const o = OBJ(state, idx);
        process.stdout.write(`  [${i}] `);
        switch (o.type) {
            case C.TYPE_FLOAT:    process.stdout.write(o.data.floatVal.toFixed(6)); break;
            case C.TYPE_INT:      process.stdout.write(o.data.intVal.toString()); break;
            case C.TYPE_STRING:   process.stdout.write(`"${o.data.strVal}"`); break;
            case C.TYPE_FUNC:     process.stdout.write('[FUNCTION]'); break;
            case C.TYPE_DICT:     process.stdout.write('[DICTIONARY]'); break;
            case C.TYPE_ARRAY:    process.stdout.write('[ARRAY]'); break;
            case C.TYPE_CODE:     process.stdout.write('[CODE]'); break;
            case C.TYPE_LABEL:    process.stdout.write(`[LABEL:${heapName(state.vm, idx)}]`); break;
            case C.TYPE_QUOTE:    process.stdout.write(`[QUOTE:${heapName(state.vm, idx)}]`); break;
            default:              process.stdout.write(`[UNKNOWN] ${o.type}`); break;
        }
        process.stdout.write('\n');
    }
}

module.exports = {
    dupHandler, dropHandler, swapHandler, overHandler, rotHandler, nipHandler,
    tuckHandler, depthHandler, clearHandler, indexHandler, rollHandler,
    printHandler, showstackHandler,
};

    window.Pal['handlers_stack'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
