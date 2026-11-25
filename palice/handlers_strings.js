/* palice/handlers_strings.js - browser form of palice/js/src/handlers_strings.js
   (port of handlers_string.c).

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
const { utf8CharCount, isNumber } = require('./strings');
const { cAtoll, cAtof, dec } = require('./heap');

function cAtoi(v) { return Math.trunc(v); } // C (int) cast semantics

function substrHandler(state) {
    const lenIdx   = istackPop(state.dataStack);
    const startIdx = istackPop(state.dataStack);
    const strIdx   = istackPop(state.dataStack);

    const strObj = OBJ(state, strIdx);
    if (strObj.type !== C.TYPE_STRING) {
        process.stderr.write('Error: substr requires string\n');
        return;
    }

    const so = OBJ(state, startIdx);
    const lo = OBJ(state, lenIdx);
    let start = (so.type === C.TYPE_INT || so.type === C.TYPE_FLOAT)
        ? cAtoi(so.type === C.TYPE_INT ? Number(so.data.intVal) : so.data.floatVal) : 0;
    let length = (lo.type === C.TYPE_INT || lo.type === C.TYPE_FLOAT)
        ? cAtoi(lo.type === C.TYPE_INT ? Number(lo.data.intVal) : lo.data.floatVal) : 0;

    const str = strObj.data.strVal;
    const strLen = utf8CharCount(str);

    if (start < 0) start = 0;
    if (start >= strLen) {
        istackPush(state.dataStack, state.vm.heap.allocString(''));
        return;
    }
    if (length < 0) length = 0;
    if (start + length > strLen) length = strLen - start;

    const result = [...str].slice(start, start + length).join('');
    istackPush(state.dataStack, state.vm.heap.allocString(result));
}

function indexofHandler(state) {
    const substrIdx = istackPop(state.dataStack);
    const strIdx    = istackPop(state.dataStack);

    const s = OBJ(state, strIdx);
    const sub = OBJ(state, substrIdx);
    if (s.type !== C.TYPE_STRING || sub.type !== C.TYPE_STRING) {
        process.stderr.write('Error: indexof requires two strings\n');
        return;
    }

    const str = s.data.strVal;
    const substr = sub.data.strVal;
    const byteIdx = str.indexOf(substr);
    if (byteIdx === -1) {
        istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(-1)));
        return;
    }
    // C converts the byte offset to a character index; do the same in code points
    const charIndex = utf8CharCount(str.slice(0, byteIdx));
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(charIndex)));
}

function isAsciiUpper(c) { return c >= 'A' && c <= 'Z'; }
function asciiToLower(c) { return isAsciiUpper(c) ? String.fromCharCode(c.charCodeAt(0) + 32) : c; }
function isAsciiLower(c) { return c >= 'a' && c <= 'z'; }
function asciiToUpper(c) { return isAsciiLower(c) ? String.fromCharCode(c.charCodeAt(0) - 32) : c; }

function caseHandler(toUpper) {
    return function (state) {
        const idx = istackPop(state.dataStack);
        const o = OBJ(state, idx);
        if (o.type !== C.TYPE_STRING) {
            process.stderr.write(`Error: ${toUpper ? 'toupper' : 'tolower'} requires string\n`);
            return;
        }
        const fold = toUpper ? asciiToUpper : asciiToLower;
        let result = '';
        for (const ch of o.data.strVal) result += fold(ch);
        istackPush(state.dataStack, state.vm.heap.allocString(result));
    };
}

function trimHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    if (o.type !== C.TYPE_STRING) {
        process.stderr.write('Error: trim requires string\n');
        return;
    }
    // C uses isspace(); JS trim() strips a slightly wider whitespace set,
    // which covers the same practical cases.
    istackPush(state.dataStack, state.vm.heap.allocString(o.data.strVal.trim()));
}

function startswithHandler(state) {
    const prefixIdx = istackPop(state.dataStack);
    const strIdx    = istackPop(state.dataStack);
    const s = OBJ(state, strIdx);
    const p = OBJ(state, prefixIdx);
    if (s.type !== C.TYPE_STRING || p.type !== C.TYPE_STRING) {
        process.stderr.write('Error: startswith requires two strings\n');
        return;
    }
    const result = s.data.strVal.startsWith(p.data.strVal) ? 1 : 0;
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(result)));
}

function endswithHandler(state) {
    const suffixIdx = istackPop(state.dataStack);
    const strIdx    = istackPop(state.dataStack);
    const s = OBJ(state, strIdx);
    const f = OBJ(state, suffixIdx);
    if (s.type !== C.TYPE_STRING || f.type !== C.TYPE_STRING) {
        process.stderr.write('Error: endswith requires two strings\n');
        return;
    }
    const result = s.data.strVal.endsWith(f.data.strVal) ? 1 : 0;
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(result)));
}

// C's printf("%f") => 6 decimal places
function cFloatFmt(v) { return v.toFixed(6); }

function num2strHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    let str;
    if (o.type === C.TYPE_INT)       str = o.data.intVal.toString();
    else if (o.type === C.TYPE_FLOAT) str = cFloatFmt(o.data.floatVal);
    else {
        process.stderr.write('Error: num2str requires number\n');
        return;
    }
    istackPush(state.dataStack, state.vm.heap.allocString(str));
}

function str2numHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    if (o.type !== C.TYPE_STRING) {
        process.stderr.write('Error: str2num requires string\n');
        return;
    }
    const str = o.data.strVal;
    const isFloat = str.includes('.');

    if (!isNumber(str)) {
        process.stderr.write(`Error: String '${str}' is not a valid number\n`);
        return;
    }
    if (isFloat) istackPush(state.dataStack, state.vm.heap.allocFloat(cAtof(str)));
    else         istackPush(state.dataStack, state.vm.heap.allocInt(cAtoll(str)));
}

module.exports = {
    substrHandler, indexofHandler,
    toupperHandler: caseHandler(true), tolowerHandler: caseHandler(false),
    trimHandler, startswithHandler, endswithHandler,
    num2strHandler, str2numHandler, cFloatFmt,
};

    window.Pal['handlers_strings'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
