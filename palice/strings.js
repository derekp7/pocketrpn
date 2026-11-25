/* palice/strings.js - browser form of palice/js/src/strings.js
   (port of main.c (process_escapes) / vm_core.c (utf8 helpers)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');

// C's is_number: optional leading '-', then one or more digits/dots only.
// A bare "-" is not a number; "1.2.3" passes (permissive, fed to atof).
function isNumber(str) {
    if (str[0] === '-') str = str.slice(1);
    if (str.length === 0) return 0;
    // Base-prefixed literal: 0x/0X/0b/0B/0o/0O followed by at least one digit
    // of that base. The prefix names the radix; the digits are read in it.
    if (str.length > 2 && str[0] === '0' && 'xXbBoO'.indexOf(str[1]) >= 0) {
        const radix = (str[1] === 'x' || str[1] === 'X') ? 16
                  : (str[1] === 'b' || str[1] === 'B') ? 2 : 8;
        const ok = radix === 16 ? /[0-9a-fA-F]/ : radix === 2 ? /[01]/ : /[0-7]/;
        const body = str.slice(2);
        if (body.length === 0) return 0;
        for (const ch of body) if (!ok.test(ch)) return 0;
        return 1;
    }
    // Exponent literal: digits, one dot, then e/E with optional sign and
    // digits (1e3, 2.5E-2). The mantissa is the ordinary digit/dot scan.
    const eAt = str.search(/[eE]/);
    if (eAt > 0) {
        const mant = str.slice(0, eAt), expo = str.slice(eAt + 1);
        if (!/^[0-9]*\.?[0-9]*$/.test(mant) || !/^[+-]?[0-9]+$/.test(expo)) return 0;
        if (!/[0-9]/.test(mant)) return 0;
        return 1;
    }
    for (const ch of str) {
        if (!((ch >= '0' && ch <= '9') || ch === '.')) return 0;
    }
    return 1;
}

// Canonicalise a literal for the numeric paths: a base-prefixed token (0x1F,
// 0b101, 0o17) becomes its plain decimal spelling; an exponent literal and a
// bare number pass through untouched. The sign rides in front of the value.
// Returns the canonical text, or null when the token is not a literal this
// function knows how to read.
function canonNumber(str) {
    if (str.length > 2 && str[0] === '0' && 'xXbBoO'.indexOf(str[1]) >= 0) {
        const radix = (str[1] === 'x' || str[1] === 'X') ? 16
                  : (str[1] === 'b' || str[1] === 'B') ? 2 : 8;
        const neg = str[0] === '-';
        // BigInt cannot infer the radix from a bare string; parse explicitly.
        let n = 0n;
        for (const ch of str.slice(2)) {
            const d = parseInt(ch, radix);
            n = n * BigInt(radix) + BigInt(d);
        }
        return (neg ? '-' : '') + n.toString();
    }
    return str;   // decimal and exponent literals are already canonical
}

function utf8CharCount(str) {
    // count code points, matching C's UTF-8 character counting
    let count = 0;
    for (const _ of str) count++;
    return count;
}

function utf8BytePos(str, charIndex) {
    // C returns a byte offset; here we return a code-point offset, which is
    // the direct analogue for JS strings.
    if (charIndex <= 0) return 0;
    const cps = [...str];
    return Math.min(charIndex, cps.length);
}

// Process C-style escapes exactly as process_escapes() in main.c does.
function processEscapes(src) {
    let out = '';
    let i = 0;
    const len = src.length;
    while (i < len) {
        const ch = src[i];
        if (ch === '\\' && i + 1 < len) {
            const c = src[i + 1];
            switch (c) {
                case 'a':  out += '\a'; i += 2; break;
                case 'b':  out += '\b'; i += 2; break;
                case 'f':  out += '\f'; i += 2; break;
                case 'n':  out += '\n'; i += 2; break;
                case 'r':  out += '\r'; i += 2; break;
                case 't':  out += '\t'; i += 2; break;
                case 'v':  out += '\v'; i += 2; break;
                case '\\': out += '\\'; i += 2; break;
                case '\'': out += "'"; i += 2; break;
                case '"':  out += '"';  i += 2; break;
                case '?':  out += '?';  i += 2; break;
                case '\n': i += 2; break; // line continuation: swallow
                case 'x': {
                    let val = 0, digits = 0, k = i + 2;
                    while (k < len && digits < 2 && /[0-9a-fA-F]/.test(src[k])) {
                        val = (val << 4) + parseInt(src[k], 16);
                        k++; digits++;
                    }
                    if (digits > 0) { out += String.fromCharCode(val); i = k; }
                    else { out += c; i += 2; }
                    break;
                }
                default:
                    if (c >= '0' && c <= '7') {
                        let val = 0, digits = 0, k = i + 1;
                        while (k < len && digits < 3 && src[k] >= '0' && src[k] <= '7') {
                            val = (val << 3) + (src[k].charCodeAt(0) - 48);
                            k++; digits++;
                        }
                        out += String.fromCharCode(val);
                        i = k;
                    } else {
                        out += c; i += 2;
                    }
                    break;
            }
        } else {
            out += ch;
            i++;
        }
    }
    return out;
}

// num2float() from handlers_math.c
function num2float(obj) {
    if (!obj) return 0.0;
    if (obj.type === C.TYPE_INT) return Number(obj.data.intVal);
    if (obj.type === C.TYPE_FLOAT) return obj.data.floatVal;
    // The host's numeric type (decimal.js): the kernel's own helpers - the
    // logic words, the comparisons - have to read it too, or a script that
    // typed its literals as Decimals would compare as zero. Past 2^53 the
    // double is inexact, which is why the arithmetic itself stays in the
    // bridge and this is only ever a truth-value or comparison reading.
    if (obj.type === C.TYPE_DECIMAL && obj.data && obj.data.decVal) {
        return obj.data.decVal.toNumber();
    }
    process.stderr.write('Error: Numeric operation requires number\n');
    return 0.0;
}

module.exports = { isNumber, canonNumber, utf8CharCount, utf8BytePos, processEscapes, num2float };

    window.Pal['strings'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
