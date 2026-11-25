/* palice/array_utils.js - browser form of palice/js/src/array_utils.js
   (port of array_utils.c).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');

function isArrayLike(obj) {
    return obj.type === C.TYPE_ARRAY || obj.type === C.TYPE_DICT || obj.type === C.TYPE_CODE;
}

// Growth policy: 50% increase of current capacity, never below min_needed.
function arrayEnsureCapacity(obj, minNeeded) {
    if (!isArrayLike(obj)) {
        process.stderr.write('Error: array_ensure_capacity called on non-array type\n');
        return;
    }
    const ad = obj.data.arrayData;
    if (ad.capacity >= minNeeded) return;

    let newCapacity = ad.capacity + Math.floor(ad.capacity / 2);
    if (newCapacity < minNeeded) newCapacity = minNeeded;
    if (newCapacity === 0) newCapacity = C.INITIAL_ARRAY_CAPACITY;

    ad.indicesPtr.length = newCapacity;
    ad.capacity = newCapacity;
}

function arrayPush(obj, valueIdx) {
    if (!isArrayLike(obj)) {
        process.stderr.write('Error: array_push called on non-array type\n');
        return;
    }
    const ad = obj.data.arrayData;
    arrayEnsureCapacity(obj, ad.arrayCount + 1);
    const newIdx = ad.arrayCount++;
    ad.indicesPtr[newIdx] = valueIdx;
}

function arrayPop(obj) {
    if (!isArrayLike(obj)) {
        process.stderr.write('Error: array_pop called on non-array type\n');
        return -1;
    }
    const ad = obj.data.arrayData;
    if (ad.arrayCount <= 0) return -1;
    return ad.indicesPtr[--ad.arrayCount];
}

function arrayGet(obj, index) {
    if (!isArrayLike(obj)) {
        process.stderr.write('Error: array_get called on non-array type\n');
        return -1;
    }
    const ad = obj.data.arrayData;
    if (index < 0 || index >= ad.arrayCount) {
        process.stderr.write(`Error: Array index out of bounds (${index} of ${ad.arrayCount})\n`);
        return -1;
    }
    return ad.indicesPtr[index];
}

function arraySet(obj, index, valueIdx) {
    if (!isArrayLike(obj)) {
        process.stderr.write('Error: array_set called on non-array type\n');
        return;
    }
    const ad = obj.data.arrayData;
    if (index < 0 || index >= ad.arrayCount) {
        process.stderr.write(`Error: Array index out of bounds (${index} of ${ad.arrayCount})\n`);
        return;
    }
    ad.indicesPtr[index] = valueIdx;
}

function arrayCount(obj) {
    if (!isArrayLike(obj)) return 0;
    return obj.data.arrayData.arrayCount;
}

module.exports = { isArrayLike, arrayEnsureCapacity, arrayPush, arrayPop, arrayGet, arraySet, arrayCount };

    window.Pal['array_utils'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
