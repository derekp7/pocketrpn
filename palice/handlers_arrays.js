/* palice/handlers_arrays.js - browser form of palice/js/src/handlers_arrays.js
   (port of handlers_array_dict.c).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const { OBJ, arrayGrow } = require('./vm');
const { istackPush, istackPop, istackPeek } = require('./stack');
const { arrayPush, arrayPop, arrayGet } = require('./array_utils');
const { utf8CharCount } = require('./strings');
const { cAtoll, cAtof, dec } = require('./heap');
const { cFloatFmt } = require('./handlers_strings');

function numIdx(o) {
    // C's (int) cast of INT/FLOAT to int
    if (o.type === C.TYPE_INT) return Math.trunc(Number(o.data.intVal));
    if (o.type === C.TYPE_FLOAT) return Math.trunc(o.data.floatVal);
    // The host's numeric type indexes too: a script that typed its literals as
    // Decimals would otherwise find every indexed word refusing its own index.
    if (o.type === C.TYPE_DECIMAL && o.data && o.data.decVal) {
        return Math.trunc(o.data.decVal.toNumber());
    }
    return null;
}

// --- Introspection & Type ---

function sizeHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    let count = 0;
    switch (o.type) {
        case C.TYPE_INT:
        case C.TYPE_FLOAT:
            count = 1; break;
        case C.TYPE_STRING:
            count = utf8CharCount(o.data.strVal); break;
        case C.TYPE_ARRAY:
        case C.TYPE_CODE:
            count = o.data.arrayData.arrayCount; break;
        case C.TYPE_DICT:
            count = Math.floor(o.data.arrayData.arrayCount / 2); break;
        case C.TYPE_PACKED:
            count = o.data.packedData.size; break;
        default:
            process.stderr.write('Error: size not supported for this type\n');
            return;
    }
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(count)));
}

function typeHandler(state) {
    // Consumes the item and pushes its effective type code: every unary word
    // in the dialect takes one and leaves one, so `type` is no exception (the
    // boot predicates only read the code, so they are unaffected).
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    const typeCode = (o.usertype !== 0) ? o.usertype : o.type;
    const resIdx = state.vm.heap.allocInt(typeCode);
    istackPush(state.dataStack, resIdx);
}

// Read a user-type code from a heap object of ANY numeric type. A type code is
// conceptually a small non-negative integer, but it can arrive as a native int
// (a literal utype_w32), a float, or - most often after composition - a Decimal
// (the result of `utype_w32 utype_unsigned utype_ip or or`). Type codes are far
// below 2^53, so toNumber()/Number() are exact. Returns -1 for a non-numeric
// object or a non-whole number (the caller refuses).
function typeCodeOf(o) {
    if (!o) return -1;
    if (o.type === C.TYPE_INT) return Number(o.data.intVal);
    if (o.type === C.TYPE_FLOAT) {
        const n = o.data.floatVal;
        return Number.isInteger(n) ? n : -1;
    }
    if (o.type === C.TYPE_DECIMAL) {
        const d = o.data.decVal;
        return (d && d.isInteger && d.isInteger()) ? d.toNumber() : -1;
    }
    return -1;
}

function settypeHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const b = OBJ(state, bIdx);
    const typeCode = typeCodeOf(b);
    // Type-code bands (merge plan 4.5, Phase 4b owner decision): a script may
    // stamp the host's in-code band (256..1023 - the word/display user types)
    // AND the runtime band (>= MIN_USERTYPE, newtype's allocation base). The two
    // bands may explicitly overlap built-in types: nothing depends on them not
    // overlapping (the old "in-code is not stampable" guard predates the current
    // data-driven dispatch rules and is removed). What stays refused: 0 (the "no
    // user type" sentinel), 255 (the TYPE_ANY wildcard), and the base type codes
    // below the in-code floor (< 256) - those are not user types. A refused stamp
    // restores both arguments untouched.
    if (typeCode <= 0 || typeCode === C.TYPE_ANY || typeCode < C.INCODE_TYPE_BASE) {
        istackPush(state.dataStack, aIdx);
        istackPush(state.dataStack, bIdx);
        process.stderr.write('Error: settype needs a user type (in-code 256..1023 or runtime >= ' + C.MIN_USERTYPE + ')\n');
        return;
    }
    OBJ(state, aIdx).usertype = typeCode;
    istackPush(state.dataStack, aIdx);
}

function newtypeHandler(state) {
    const nameIdx = istackPop(state.dataStack);
    const o = OBJ(state, nameIdx);
    if (o.type !== C.TYPE_STRING) {
        process.stderr.write('Error: newtype requires string name\n');
        return;
    }
    const typeCode = state.vm.nextUsertype++;
    const varName = `_TYPE_${o.data.strVal}`;
    const resIdx = state.vm.heap.allocDecimal(dec(typeCode));
    state.vm.dictBindName(state, resIdx, varName);
    istackPush(state.dataStack, resIdx);
}

function lenHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    if (o.type === C.TYPE_STRING || o.type === C.TYPE_ARRAY ||
        o.type === C.TYPE_CODE   || o.type === C.TYPE_PACKED) {
        let count;
        if (o.type === C.TYPE_STRING) count = utf8CharCount(o.data.strVal);
        else if (o.type === C.TYPE_ARRAY || o.type === C.TYPE_CODE) count = o.data.arrayData.arrayCount;
        else count = o.data.packedData.size;
        istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(count)));
    } else {
        process.stderr.write('Error: len requires string, array, or packed\n');
    }
}

function sliceHandler(state) {
    const endIdx   = istackPop(state.dataStack);
    const startIdx = istackPop(state.dataStack);
    const objIdx   = istackPop(state.dataStack);

    const so = OBJ(state, startIdx);
    const eo = OBJ(state, endIdx);
    let start = numIdx(so) ?? 0;
    let end = numIdx(eo) ?? 0;
    if (start < 0) start = 0;
    if (end < 0) end = 0;

    const o = OBJ(state, objIdx);
    if (o.type === C.TYPE_STRING) {
        const len = utf8CharCount(o.data.strVal);
        if (start >= len) {
            istackPush(state.dataStack, state.vm.heap.allocString(''));
            return;
        }
        if (end > len) end = len;
        const result = [...o.data.strVal].slice(start, end).join('');
        istackPush(state.dataStack, state.vm.heap.allocString(result));
    } else if (o.type === C.TYPE_ARRAY || o.type === C.TYPE_CODE) {
        const ad = o.data.arrayData;
        if (start >= ad.arrayCount) {
            istackPush(state.dataStack, state.vm.heap.allocArray(0));
            return;
        }
        if (end > ad.arrayCount) end = ad.arrayCount;
        const sliceLen = end - start;
        const resIdx = state.vm.heap.allocArray(sliceLen);
        const rad = OBJ(state, resIdx).data.arrayData;
        for (let i = 0; i < sliceLen; i++) rad.indicesPtr[i] = ad.indicesPtr[start + i];
        rad.arrayCount = sliceLen;
        istackPush(state.dataStack, resIdx);
    } else {
        process.stderr.write('Error: slice requires string or array\n');
    }
}

function concatHandler(state) {
    const bIdx = istackPop(state.dataStack);
    const aIdx = istackPop(state.dataStack);
    const a = OBJ(state, aIdx);
    const b = OBJ(state, bIdx);

    if (a.type !== b.type) {
        process.stderr.write('Error: concat requires both operands to be same type\n');
        return;
    }
    if (a.type === C.TYPE_STRING) {
        const result = a.data.strVal + b.data.strVal;
        istackPush(state.dataStack, state.vm.heap.allocString(result));
    } else if (a.type === C.TYPE_ARRAY) {
        const aa = a.data.arrayData, ba = b.data.arrayData;
        const total = aa.arrayCount + ba.arrayCount;
        const resIdx = state.vm.heap.allocArray(total);
        const rad = OBJ(state, resIdx).data.arrayData;
        for (let i = 0; i < aa.arrayCount; i++) rad.indicesPtr[i] = aa.indicesPtr[i];
        for (let i = 0; i < ba.arrayCount; i++) rad.indicesPtr[aa.arrayCount + i] = ba.indicesPtr[i];
        rad.arrayCount = total;
        istackPush(state.dataStack, resIdx);
    } else {
        process.stderr.write('Error: concat requires string or array\n');
    }
}

function popHandler(state) {
    const arrIdx = istackPop(state.dataStack);
    const valIdx = arrayPop(OBJ(state, arrIdx)); // -1 if empty
    if (valIdx < 0) return;
    istackPush(state.dataStack, valIdx);
}

function pushHandler(state) {
    const valIdx = istackPop(state.dataStack);
    const arrIdx = istackPop(state.dataStack);
    arrayPush(OBJ(state, arrIdx), valIdx);
    istackPush(state.dataStack, arrIdx);
}

function firstHandler(state) {
    // Reads the ends without eating the array: a word that consumes its
    // operand says so (drop, nip, pop); first and last do not.
    const arrIdx = istackPeek(state.dataStack);
    const o = OBJ(state, arrIdx);
    if (o.data.arrayData.arrayCount <= 0) {
        process.stderr.write('Error: first on empty array\n');
        return;
    }
    istackPush(state.dataStack, o.data.arrayData.indicesPtr[0]);
}

function lastHandler(state) {
    const arrIdx = istackPeek(state.dataStack);
    const o = OBJ(state, arrIdx);
    if (o.data.arrayData.arrayCount <= 0) {
        process.stderr.write('Error: last on empty array\n');
        return;
    }
    const count = o.data.arrayData.arrayCount;
    istackPush(state.dataStack, o.data.arrayData.indicesPtr[count - 1]);
}

function reverseHandler(state) {
    const arrIdx = istackPop(state.dataStack);
    const ad = OBJ(state, arrIdx).data.arrayData;
    const count = ad.arrayCount;
    for (let i = 0; i < Math.floor(count / 2); i++) {
        const temp = ad.indicesPtr[i];
        ad.indicesPtr[i] = ad.indicesPtr[count - 1 - i];
        ad.indicesPtr[count - 1 - i] = temp;
    }
    istackPush(state.dataStack, arrIdx);
}

function getHandler(state) {
    const idxObjIdx = istackPop(state.dataStack);
    const objIdx     = istackPop(state.dataStack);

    const io = OBJ(state, idxObjIdx);
    const idx = numIdx(io);
    if (idx === null) {
        process.stderr.write('Error: Index must be integer or float\n');
        return;
    }

    const o = OBJ(state, objIdx);
    if (o.type === C.TYPE_STRING) {
        const cps = [...o.data.strVal];
        if (idx < 0 || idx >= cps.length) {
            process.stderr.write('Error: String index out of bounds\n');
            return;
        }
        istackPush(state.dataStack, state.vm.heap.allocString(cps[idx]));
    } else if (o.type === C.TYPE_ARRAY || o.type === C.TYPE_CODE) {
        // Refuse out of range rather than answer -1: a bogus index that looks
        // like a value is worse than a refusal, and the string and packed
        // branches above already refuse.
        if (idx < 0 || idx >= o.data.arrayData.arrayCount) {
            process.stderr.write(`Error: Array index out of bounds (${idx} of ${o.data.arrayData.arrayCount})\n`);
            return;
        }
        istackPush(state.dataStack, o.data.arrayData.indicesPtr[idx]);
    } else if (o.type === C.TYPE_PACKED) {
        if (idx < 0 || idx >= o.data.packedData.size) {
            process.stderr.write('Error: Packed index out of bounds\n');
            return;
        }
        istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(o.data.packedData.dataPtr[idx])));
    } else {
        process.stderr.write('Error: get requires string, array, or packed\n');
    }
}

function setHandler(state) {
    const idxObjIdx = istackPop(state.dataStack);
    const valIdx     = istackPop(state.dataStack);
    const objIdx     = istackPop(state.dataStack);

    const io = OBJ(state, idxObjIdx);
    const idx = numIdx(io);
    if (idx === null) {
        process.stderr.write('Error: Index must be integer or float\n');
        return;
    }

    const o = OBJ(state, objIdx);
    if (o.type === C.TYPE_STRING) {
        const v = OBJ(state, valIdx);
        if (v.type !== C.TYPE_STRING) {
            process.stderr.write('Error: put on string requires string value\n');
            return;
        }
        const cps = [...o.data.strVal];
        if (idx < 0 || idx >= cps.length) {
            process.stderr.write('Error: String index out of bounds\n');
            return;
        }
        // C replaces a whole character (may change length)
        cps[idx] = v.data.strVal;
        o.data.strVal = cps.join('');
        state.vm.resolveGen++;  /* strings can be dict keys (via `keys`) */
    } else if (o.type === C.TYPE_ARRAY || o.type === C.TYPE_CODE) {
        if (idx < 0 || idx >= o.data.arrayData.arrayCount) {
            process.stderr.write('Error: Array index out of bounds\n');
            return;
        }
        o.data.arrayData.indicesPtr[idx] = valIdx;
    } else if (o.type === C.TYPE_PACKED) {
        if (idx < 0 || idx >= o.data.packedData.size) {
            process.stderr.write('Error: Packed index out of bounds\n');
            return;
        }
        const v = OBJ(state, valIdx);
        let byteVal = 0;
        if (v.type === C.TYPE_INT)       byteVal = Number(v.data.intVal & 0xFFn);
        else if (v.type === C.TYPE_FLOAT) byteVal = Math.trunc(v.data.floatVal) & 0xFF;
        o.data.packedData.dataPtr[idx] = byteVal & 0xFF;
    } else {
        process.stderr.write('Error: put requires string, array, or packed\n');
    }
}

function appendHandler(state) {
    const valIdx = istackPop(state.dataStack);
    const objIdx = istackPop(state.dataStack);
    const o = OBJ(state, objIdx);
    const v = OBJ(state, valIdx);

    if (o.type === C.TYPE_STRING) {
        if (v.type !== C.TYPE_STRING) {
            process.stderr.write('Error: append on string requires string value\n');
            return;
        }
        o.data.strVal = o.data.strVal + v.data.strVal;
        state.vm.resolveGen++;  /* strings can be dict keys (via `keys`) */
    } else if (o.type === C.TYPE_ARRAY || o.type === C.TYPE_CODE) {
        const ad = o.data.arrayData;
        if (ad.arrayCount + 1 >= ad.capacity) {
            arrayGrow(o, ad.arrayCount + 2);
        }
        const newIdx = ad.arrayCount++;
        ad.indicesPtr[newIdx] = valIdx;
    } else if (o.type === C.TYPE_PACKED) {
        const pd = o.data.packedData;
        if (v.type === C.TYPE_INT || v.type === C.TYPE_FLOAT) {
            const byteVal = (v.type === C.TYPE_INT)
                ? Number(v.data.intVal & 0xFFn) : (Math.trunc(v.data.floatVal) & 0xFF);
            if (pd.size >= pd.dataPtr.length) {
                const bigger = new Uint8Array(pd.dataPtr.length * 2);
                bigger.set(pd.dataPtr);
                pd.dataPtr = bigger;
            }
            pd.dataPtr[pd.size] = byteVal & 0xFF;
            pd.size++;
        } else if (v.type === C.TYPE_PACKED) {
            const vd = v.data.packedData;
            const newData = new Uint8Array(pd.size + vd.size);
            newData.set(pd.dataPtr.subarray(0, pd.size));
            newData.set(vd.dataPtr.subarray(0, vd.size), pd.size);
            pd.dataPtr = newData;
            pd.size += vd.size;
        } else {
            process.stderr.write('Error: append on packed requires int or packed\n');
            return;
        }
    } else {
        process.stderr.write('Error: append requires string, array, or packed\n');
        return;
    }
    istackPush(state.dataStack, objIdx);
}

function keysHandler(state) {
    const dictIdx = istackPop(state.dataStack);
    const ad = OBJ(state, dictIdx).data.arrayData;
    const pairCount = Math.floor(ad.arrayCount / 2);
    if (pairCount <= 0) { istackPush(state.dataStack, state.vm.heap.allocArray(0)); return; }
    const resIdx = state.vm.heap.allocArray(pairCount);
    const rad = OBJ(state, resIdx).data.arrayData;
    for (let i = 0; i < pairCount; i++) rad.indicesPtr[i] = ad.indicesPtr[i * 2];
    rad.arrayCount = pairCount;
    istackPush(state.dataStack, resIdx);
}

function valuesHandler(state) {
    const dictIdx = istackPop(state.dataStack);
    const ad = OBJ(state, dictIdx).data.arrayData;
    const pairCount = Math.floor(ad.arrayCount / 2);
    if (pairCount <= 0) { istackPush(state.dataStack, state.vm.heap.allocArray(0)); return; }
    const resIdx = state.vm.heap.allocArray(pairCount);
    const rad = OBJ(state, resIdx).data.arrayData;
    for (let i = 0; i < pairCount; i++) rad.indicesPtr[i] = ad.indicesPtr[i * 2 + 1];
    rad.arrayCount = pairCount;
    istackPush(state.dataStack, resIdx);
}

function hasKeyPHandler(state) {
    const keyIdx  = istackPop(state.dataStack);
    const dictIdx = istackPop(state.dataStack);
    const dict = OBJ(state, dictIdx);
    const key = OBJ(state, keyIdx);
    if (dict.type !== C.TYPE_DICT || key.type !== C.TYPE_QUOTE) {
        process.stderr.write('Error: has_key? requires dictionary and string key\n');
        return;
    }
    // keys are quotes carrying interned symbol ids: match on the id
    const keySym = Number(key.data.intVal);
    const pairCount = Math.floor(dict.data.arrayData.arrayCount / 2);
    for (let i = 0; i < pairCount; i++) {
        const existingKey = OBJ(state, dict.data.arrayData.indicesPtr[i * 2]);
        if (!existingKey || existingKey.type !== C.TYPE_QUOTE) continue;
        if (Number(existingKey.data.intVal) === keySym) {
            istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(1)));
            return;
        }
    }
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(0)));
}

// --- Conversions ---

function toIntHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    let result;
    if (o.type === C.TYPE_INT)        result = o.data.intVal;
    else if (o.type === C.TYPE_FLOAT) result = BigInt(Math.trunc(o.data.floatVal));
    else if (o.type === C.TYPE_STRING) {
        const isFloat = o.data.strVal.includes('.');
        result = isFloat ? BigInt(Math.trunc(cAtof(o.data.strVal))) : cAtoll(o.data.strVal);
    } else {
        process.stderr.write('Error: to_int requires number or string\n');
        return;
    }
    istackPush(state.dataStack, state.vm.heap.allocInt(result));
}

function toFloatHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    let result;
    if (o.type === C.TYPE_INT)        result = Number(o.data.intVal);
    else if (o.type === C.TYPE_FLOAT) result = o.data.floatVal;
    else if (o.type === C.TYPE_STRING) {
        const isFloat = o.data.strVal.includes('.');
        result = isFloat ? cAtof(o.data.strVal) : Number(cAtoll(o.data.strVal));
    } else {
        process.stderr.write('Error: to_float requires number or string\n');
        return;
    }
    istackPush(state.dataStack, state.vm.heap.allocFloat(result));
}

function toStringHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    switch (o.type) {
        case C.TYPE_INT:
            istackPush(state.dataStack, state.vm.heap.allocString(o.data.intVal.toString())); break;
        case C.TYPE_FLOAT:
            istackPush(state.dataStack, state.vm.heap.allocString(cFloatFmt(o.data.floatVal))); break;
        case C.TYPE_STRING:
            istackPush(state.dataStack, state.vm.heap.allocString(o.data.strVal)); break;
        case C.TYPE_ARRAY:  istackPush(state.dataStack, state.vm.heap.allocString('[ARRAY]')); break;
        case C.TYPE_CODE:   istackPush(state.dataStack, state.vm.heap.allocString('[CODE]')); break;
        case C.TYPE_DICT:   istackPush(state.dataStack, state.vm.heap.allocString('[DICT]')); break;
        case C.TYPE_FUNC:   istackPush(state.dataStack, state.vm.heap.allocString('[FUNC]')); break;
        case C.TYPE_PACKED: {
            // raw bytes as a string, same as C
            const size = o.data.packedData.size;
            if (size === 0) { istackPush(state.dataStack, state.vm.heap.allocString('')); return; }
            const bytes = o.data.packedData.dataPtr.subarray(0, size);
            istackPush(state.dataStack, state.vm.heap.allocString(Buffer.from(bytes).toString('latin1')));
            return;
        }
        default:
            istackPush(state.dataStack, state.vm.heap.allocString('[UNKNOWN]')); break;
    }
}

// --- Packed (byte) data ---

function packedNewHandler(state) {
    const sizeIdx = istackPop(state.dataStack);
    const o = OBJ(state, sizeIdx);
    if (o.type !== C.TYPE_INT && o.type !== C.TYPE_FLOAT) {
        process.stderr.write('Error: packed_new requires integer size\n');
        return;
    }
    let size = o.type === C.TYPE_INT ? Number(o.data.intVal) : Math.trunc(o.data.floatVal);
    if (size < 0) size = 0;
    const packedIdx = state.vm.heap.allocPacked(size);
    const pd = OBJ(state, packedIdx).data.packedData;
    pd.dataPtr.fill(0, 0, size);
    pd.size = size;
    istackPush(state.dataStack, packedIdx);
}

function bsizeHandler(state) {
    const idx = istackPop(state.dataStack);
    const o = OBJ(state, idx);
    let byteSize;
    switch (o.type) {
        case C.TYPE_INT:    byteSize = 8; break; // sizeof(long long)
        case C.TYPE_FLOAT:  byteSize = 8; break; // sizeof(double)
        case C.TYPE_STRING: byteSize = [...o.data.strVal].reduce((n, ch) => n + Buffer.byteLength(ch, 'utf8'), 0) + 1; break;
        case C.TYPE_ARRAY:
        case C.TYPE_CODE:
        case C.TYPE_DICT:   byteSize = o.data.arrayData.capacity * 4; break; // sizeof(int)
        case C.TYPE_PACKED: byteSize = o.data.packedData.size; break;
        default:
            process.stderr.write('Error: bsize not supported for this type\n');
            return;
    }
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(byteSize)));
}

function bytesToIntHandler(state) {
    const lenIdx    = istackPop(state.dataStack);
    const startIdx  = istackPop(state.dataStack);
    const packedIdx = istackPop(state.dataStack);
    const o = OBJ(state, packedIdx);
    if (o.type !== C.TYPE_PACKED) {
        process.stderr.write('Error: bytes_to_int requires packed array\n');
        return;
    }
    let start = numIdx(OBJ(state, startIdx)) ?? 0;
    let len = numIdx(OBJ(state, lenIdx)) ?? 0;
    if (start < 0 || start + len > o.data.packedData.size) {
        process.stderr.write('Error: bytes_to_int range out of bounds\n');
        return;
    }
    if (len > 8) len = 8;
    const dp = o.data.packedData.dataPtr;
    let result = 0n;
    for (let i = 0; i < len; i++) result = (result << 8n) | BigInt(dp[start + i]);
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(result)));
}

function intToBytesHandler(state) {
    const lenIdx = istackPop(state.dataStack);
    const valIdx = istackPop(state.dataStack);
    const v = OBJ(state, valIdx);
    if (v.type !== C.TYPE_INT && v.type !== C.TYPE_FLOAT) {
        process.stderr.write('Error: int_to_bytes requires number\n');
        return;
    }
    let len = numIdx(OBJ(state, lenIdx)) ?? 0;
    if (len > 8) len = 8;
    if (len < 1) len = 1;
    let val = v.type === C.TYPE_INT ? v.data.intVal : BigInt(Math.trunc(v.data.floatVal));
    const packedIdx = state.vm.heap.allocPacked(len);
    const dp = OBJ(state, packedIdx).data.packedData;
    for (let i = len - 1; i >= 0; i--) {
        dp.dataPtr[i] = Number(val & 0xFFn);
        val >>= 8n;
    }
    dp.size = len;
    istackPush(state.dataStack, packedIdx);
}

function bytesToFloatHandler(state) {
    const lenIdx    = istackPop(state.dataStack);
    const startIdx  = istackPop(state.dataStack);
    const packedIdx = istackPop(state.dataStack);
    const o = OBJ(state, packedIdx);
    if (o.type !== C.TYPE_PACKED) {
        process.stderr.write('Error: bytes_to_float requires packed array\n');
        return;
    }
    let start = numIdx(OBJ(state, startIdx)) ?? 0;
    let len = numIdx(OBJ(state, lenIdx)) ?? 0;
    if (start < 0 || start + len > o.data.packedData.size) {
        process.stderr.write('Error: bytes_to_float range out of bounds\n');
        return;
    }
    if (len !== 4 && len !== 8) {
        process.stderr.write('Error: bytes_to_float requires 4 or 8 bytes\n');
        return;
    }
    const dp = o.data.packedData.dataPtr;
    let result;
    if (len === 4) {
        const buf = Buffer.alloc(4);
        for (let i = 0; i < 4; i++) buf[i] = dp[start + i];
        result = buf.readFloatBE(0);
    } else {
        const buf = Buffer.alloc(8);
        for (let i = 0; i < 8; i++) buf[i] = dp[start + i];
        result = buf.readDoubleBE(0);
    }
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(result)));
}

function floatToBytesHandler(state) {
    const lenIdx = istackPop(state.dataStack);
    const valIdx = istackPop(state.dataStack);
    const v = OBJ(state, valIdx);
    if (v.type !== C.TYPE_INT && v.type !== C.TYPE_FLOAT) {
        process.stderr.write('Error: float_to_bytes requires number\n');
        return;
    }
    let len = numIdx(OBJ(state, lenIdx)) ?? 0;
    if (len !== 4 && len !== 8) {
        process.stderr.write('Error: float_to_bytes requires 4 or 8 bytes\n');
        return;
    }
    const val = v.type === C.TYPE_INT ? Number(v.data.intVal) : v.data.floatVal;
    const packedIdx = state.vm.heap.allocPacked(len);
    const dp = OBJ(state, packedIdx).data.packedData;
    if (len === 4) {
        // C stores a float (single precision), then big-endian
        const buf = Buffer.alloc(4);
        buf.writeFloatBE(Math.fround(val));
        dp.dataPtr.set(buf, 0);
    } else {
        const buf = Buffer.alloc(8);
        buf.writeDoubleBE(val);
        dp.dataPtr.set(buf, 0);
    }
    dp.size = len;
    istackPush(state.dataStack, packedIdx);
}

function bytesFillHandler(state) {
    const byteValIdx = istackPop(state.dataStack);
    const packedIdx = istackPop(state.dataStack);
    const o = OBJ(state, packedIdx);
    if (o.type !== C.TYPE_PACKED) {
        process.stderr.write('Error: bytes_fill requires packed array\n');
        return;
    }
    const v = OBJ(state, byteValIdx);
    let val = 0;
    if (v.type === C.TYPE_INT)        val = Number(v.data.intVal & 0xFFn);
    else if (v.type === C.TYPE_FLOAT) val = Math.trunc(v.data.floatVal) & 0xFF;
    o.data.packedData.dataPtr.fill(val & 0xFF, 0, o.data.packedData.size);
    istackPush(state.dataStack, packedIdx);
}

// --- Dictionary scope handlers ---

function storeHandler(state) {
    const nameIdx = istackPop(state.dataStack);
    const valIdx  = istackPop(state.dataStack);

    // Per the language definition, the only valid store name is a @quote.
    // The quote object becomes the dict key directly (its interned symbol
    // id is the match key); string-literal names are no longer accepted.
    if (OBJ(state, nameIdx).type !== C.TYPE_QUOTE) {
        process.stderr.write('Error: Store requires a quote name (@name)\n');
        return;
    }
    state.vm.storeValue(state, nameIdx, valIdx);
}

function fetchHandler(state) {
    const nameIdx = istackPop(state.dataStack);

    // Per the language definition, fetch takes a @quote name only -- the
    // dynamic counterpart of store. Resolve by the quote's interned symbol
    // id; anything else (string, label, other type) is an error.
    if (OBJ(state, nameIdx).type !== C.TYPE_QUOTE) {
        process.stderr.write('Error: fetch requires a quote name (@name)\n');
        return;
    }

    const valIdx = state.vm.dictLookupSym(state, Number(OBJ(state, nameIdx).data.intVal));
    if (valIdx !== -1) {
        istackPush(state.dataStack, valIdx);
    } else {
        const kn = state.vm.syms.name(Number(OBJ(state, nameIdx).data.intVal));
        process.stderr.write(`Error1: Undefined Name '${kn ? kn : '?'}'\n`);
    }
}

function nameHandler(state) {
    const idx = istackPop(state.dataStack);

    // the string text of an interned name: ( quote|label -- string )
    const o = OBJ(state, idx);
    if (o.type !== C.TYPE_QUOTE && o.type !== C.TYPE_LABEL) {
        process.stderr.write('Error: name requires a quote or label\n');
        return;
    }
    let s = state.vm.syms.name(Number(o.data.intVal));
    if (!s) s = '';
    istackPush(state.dataStack, state.vm.heap.allocString(s));
}

function newdictHandler(state) {
    const heapIdx = state.vm.dictNew(state, C.INITIAL_ARRAY_CAPACITY);
    if (heapIdx >= 0) istackPush(state.dataStack, heapIdx);
}

function setdictHandler(state) {
    const idx = istackPop(state.dataStack);
    if (OBJ(state, idx).type !== C.TYPE_DICT) {
        process.stderr.write('Error: setdict requires dictionary object\n');
        return;
    }
    state.vm.dictSetCurrent(state, idx);
}

function popdictHandler(state) {
    state.vm.dictPop(state);
}

function dictdepthHandler(state) {
    istackPush(state.dataStack, state.vm.heap.allocDecimal(dec(state.dictStack.top)));
}

function curdictHandler(state) {
    if (state.dictStack.isEmpty()) return;
    istackPush(state.dataStack, state.dictStack.peek());
}

function dictstackHandler(state) {
    if (state.dictStack.isEmpty()) return;
    let count = state.dictStack.top;
    if (count > C.ARRAY_MAX_SIZE) count = C.ARRAY_MAX_SIZE;
    const arrIdx = state.vm.heap.allocArray(count);
    const ad = OBJ(state, arrIdx).data.arrayData;
    for (let i = 0; i < count; i++) ad.indicesPtr[i] = state.dictStack.items[i];
    ad.arrayCount = count;
    istackPush(state.dataStack, arrIdx);
}

function dictStoreHandler(state) {
    const keyIdx  = istackPop(state.dataStack);
    const valIdx  = istackPop(state.dataStack);
    const dictIdx = istackPop(state.dataStack);
    const ad = OBJ(state, dictIdx).data.arrayData;

    for (let j = 0; j < ad.arrayCount; j += 2) {
        const existingKey = OBJ(state, ad.indicesPtr[j]);
        if (!existingKey || existingKey.type !== C.TYPE_QUOTE) {
            process.stderr.write('Corrupted dictionary\n');
            continue;
        }
        // keys are quotes carrying interned symbol ids: match on the id
        if (existingKey.data.intVal === OBJ(state, keyIdx).data.intVal) {
            ad.indicesPtr[j + 1] = valIdx;
            return;
        }
    }
    arrayPush(OBJ(state, dictIdx), keyIdx);
    arrayPush(OBJ(state, dictIdx), valIdx);
    state.vm.resolveGen++;  /* dict gained a key */
}

function dictFetchHandler(state) {
    const keyIdx  = istackPop(state.dataStack);
    const dictIdx = istackPop(state.dataStack);
    const keySym = OBJ(state, keyIdx).data.intVal;
    const ad = OBJ(state, dictIdx).data.arrayData;

    for (let j = 0; j < ad.arrayCount; j += 2) {
        const existingKey = OBJ(state, ad.indicesPtr[j]);
        if (!existingKey || existingKey.type !== C.TYPE_QUOTE) continue;
        if (existingKey.data.intVal === keySym) {
            istackPush(state.dataStack, ad.indicesPtr[j + 1]);
            return;
        }
    }
    process.stderr.write('Error: Key not found in dictionary\n');
}

module.exports = {
    sizeHandler, typeHandler, settypeHandler, newtypeHandler, lenHandler,
    sliceHandler, concatHandler, popHandler, pushHandler, firstHandler,
    lastHandler, reverseHandler, getHandler, setHandler, appendHandler,
    keysHandler, valuesHandler, hasKeyPHandler, nameHandler,
    toIntHandler, toFloatHandler, toStringHandler,
    packedNewHandler, bsizeHandler, bytesToIntHandler, intToBytesHandler,
    bytesToFloatHandler, floatToBytesHandler, bytesFillHandler,
    storeHandler, fetchHandler, newdictHandler, setdictHandler, popdictHandler,
    dictdepthHandler, curdictHandler, dictstackHandler,
    dictStoreHandler, dictFetchHandler,
};

    window.Pal['handlers_arrays'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
