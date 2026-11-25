/* palice/parser.js - browser form of palice/js/src/parser.js
   (port of main.c (resolve_and_execute, execute_tokens)).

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
const { istackPush } = require('./stack');
const { isNumber, canonNumber, processEscapes } = require('./strings');
const { cAtoll, cAtof } = require('./heap');
const { execHandler, lambdaHandler, codeStartHandler, codeEndHandler,
        arrayStartHandler, arrayEndHandler } = require('./exec');

function resolveAndExecute(token, state) {
    const stack = state.dataStack;

    if (token[0] === '@') {
        const name = token.slice(1);
        const quoteIdx = state.vm.heap.allocQuote(name);
        istackPush(state.dataStack, quoteIdx);
        return;
    }

    if (state.vm.constructionMode) {
        const labelIdx = state.vm.heap.allocLabel(token);
        istackPush(state.dataStack, labelIdx);
        return;
    }

    const valIdx = state.vm.resolveName(state, token);
    if (valIdx !== -1) {
        const o = OBJ(state, valIdx);
        if (o.type === C.TYPE_FUNC) {
            // reject underflow: the handler declares the depth it needs
            if (o.data.funcData.argc > stack.top) {
                process.stderr.write(`Error: '${token}' needs ${o.data.funcData.argc} argument(s), stack depth ${stack.top}\n`);
                return;
            }
            o.data.funcData.handler(state, token);
        } else if (o.type === C.TYPE_DISPATCH) {
            const ruleIdx = state.vm.dispatchMatchRule(state, valIdx);
            if (ruleIdx >= 0) {
                state.vm.dispatchCallRule(state, token, valIdx, ruleIdx);
            } else if (ruleIdx === C.DISPATCH_UNDERFLOW) {
                // The operands were never spoken: say so, rather than blaming
                // types on a stack that ran out of items.
                process.stderr.write(`Error: '${token}' needs an argument, stack depth ${stack.top}\n`);
            } else {
                process.stderr.write(`Error: Type mismatch for operator '${token}'\n`);
                process.stderr.write(`Stack depth: ${stack.top}\n`);
            }
        } else if (o.type === C.TYPE_CODE) {
            istackPush(state.dataStack, valIdx);
            execHandler(state, 'exec');
        } else {
            istackPush(state.dataStack, valIdx);
        }
    } else {
        process.stderr.write(`Error3: Undefined Name '${token}'\n`);
    }
}

function isWhitespace(ch) {
    return /\s/.test(ch);
}

// Operator glyph -> ASCII dispatch name. The keypad's operator faces file these
// glyphs; the dictionary binds the ASCII spelling. Single characters only - a
// multi-character glyph is not an operator token. Declared ahead of
// executeTokens so the map is live the moment the function can run.
const OP_GLYPH = {
    '\u2212': '-',    // minus sign      -> subtract
    '\u00D7': '*',    // multiplication  -> multiply
    '\u00F7': '/',    // division sign   -> divide
};

// The operator characters that END a token, so a fused keypad line (3%, the %
// key's tight glyph) reads the same as the spaced form. This is the engine's
// cmdTokenize boundary set: the arithmetic operators and the three glyphs the
// operator keys file. Comparison and logic operators (== < > && ...) are NOT
// here - they are space-separated script words, and splitting on their marks
// would break them. Declared ahead of executeTokens.
const OP_CHARS = ['+', '-', '*', '/', '%', '^', '\u2212', '\u00D7', '\u00F7'];

function executeTokens(line, state) {
    let i = 0;

    state.vm.heap.gcCollectIfNeeded();
    while (i < line.length) {
        // '#' starts a comment: the scan resumes after the next newline, so a
        // comment ends one LINE of a multi-line program, never the program
        // itself (merge plan section 5: the host's line is no longer the whole
        // input - a stored body or a pasted script carries newlines).
        if (line[i] === '#') {
            while (i < line.length && line[i] !== '\n') i++;
            continue;
        }

        if (isWhitespace(line[i])) { i++; continue; }

        let token = '';
        if (line[i] === '"') {
            i++;
            while (line[i] !== '"' && i < line.length) {
                // Preserve backslash escapes verbatim so that \" does not
                // terminate the string here; processEscapes() decodes later.
                if (line[i] === '\\' && i + 1 < line.length) {
                    token += line[i];
                    i++;
                }
                token += line[i];
                i++;
            }
            if (line[i] === '"') i++;

            const processed = processEscapes(token);
            const idx = state.vm.heap.allocString(processed);
            istackPush(state.dataStack, idx);
        } else if (line[i] === '{') {
            i++;
            state.vm.constructionMode++;
            codeStartHandler(state, 'code_start');
        } else if (line[i] === '}') {
            i++;
            if (state.vm.constructionMode > 0) state.vm.constructionMode--;
            codeEndHandler(state, 'code_end');
        } else {
            // Scan one token. It ends at whitespace, a brace, or an OPERATOR
            // character: the engine's CMD tokenizer treats every operator as its
            // own token, so a keypad line with fused operators (3%, 2+3 - the %
            // key files its glyph with no delimiter) reads the same here. Two
            // exceptions keep number syntax intact: a leading sign ('-5', '+3.2')
            // belongs to the number, and '**' is one power token, not two stars.
            while (i < line.length && !isWhitespace(line[i]) &&
                   line[i] !== '{' && line[i] !== '}') {
                const ch = line[i];
                if (OP_CHARS.indexOf(ch) >= 0) {
                    // An EXPONENT sign ('e+' / 'e-', ASCII - the engine's number
                    // scan admits no glyph here) is part of the number, not a
                    // boundary: 2e+3 and 2.5E-2 are one literal. The token must
                    // already hold digits before its e/E, so a lone 'e' never
                    // grabs a sign.
                    if ((ch === '+' || ch === '-') && /[eE]$/.test(token) &&
                        /\d/.test(token.slice(0, -1))) {
                        token += ch; i++; continue;
                    }
                    if (token === '') {
                        // The token STARTS at an operator character.
                        if ((ch === '-' || ch === '+' || ch === '\u2212') &&
                            i + 1 < line.length && /[0-9.]/.test(line[i + 1])) {
                            token += ch; i++; continue;      // a sign: part of the number
                        }
                        if (ch === '*' && line[i + 1] === '*') { token += '**'; i += 2; break; }
                        token += ch; i++; break;             // the operator token itself
                    }
                    break;                                   // an operator ends the token
                }
                token += ch;
                i++;
            }
            if (isNumber(token)) {
                let idx = -1;
                // A base-prefixed literal (0x1F, 0b101, 0o17) is read in its own
                // radix and canonicalised to plain decimal text first, so every
                // numeric path below - the Decimal factory, the float and int
                // fallbacks - sees one shape. Exponent and bare literals pass
                // through untouched. (Owner decision, Phase 5a: a feature to
                // back-port to the Palice C source later.)
                const canon = canonNumber(token);
                // Decimal bridge (merge plan 4.1): when the host installed a
                // Decimal factory, a numeric literal becomes a TYPE_DECIMAL
                // slot built from its exact TEXT - no double round-trip, so a
                // 40-digit literal survives intact. Unparseable text and the
                // no-factory case both fall back to the native int/float
                // typing below.
                if (window.Pal && window.Pal.makeDecimal) {
                    const dec = window.Pal.makeDecimal(canon);
                    if (dec) idx = state.vm.heap.allocDecimal(dec);
                }
                if (idx === -1) {
                    const isFloat = canon.includes('.') || /[eE]/.test(canon);
                    if (isFloat) {
                        idx = state.vm.heap.allocFloat(cAtof(canon));
                    } else {
                        idx = state.vm.heap.allocInt(cAtoll(canon));
                    }
                }
                istackPush(state.dataStack, idx);
            } else {
                // The keypad files its operator GLYPHS into the line (the minus
                // key files U+2212, the multiply key U+00D7, the divide key
                // U+00F7), and the dictionary spells them in ASCII. A glyph
                // token is mapped to its ASCII name before resolution, so the
                // line the keys type and the line a script writes speak one
                // vocabulary. (Phase 5a: the engine's cmdTokenize did this
                // mapping; the kernel's parser learns it here.)
                resolveAndExecute(OP_GLYPH[token] || token, state);
            }
        }
    }
}

module.exports = { executeTokens, resolveAndExecute };

    window.Pal['parser'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
