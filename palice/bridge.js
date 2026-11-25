/* palice/bridge.js - the Decimal math bridge (merge plan sections 3-4.1).
   Registers Palice dispatch rules that route arithmetic over TYPE_DECIMAL
   slots to the PocketRPN engine's own operations. Registered HERE, at host
   level, after registerAllHandlers() has run: first-match-wins lets these
   rules shadow the kernel's native int/float rules per operator, so
   register.js stays byte-identical to the port template.

   Since Phase 1 the engine's global stack IS the kernel's dataStack, so the
   bridge does not strip the stack: it guarantees the operands are TYPE_DECIMAL
   (converting native ints/floats when they ride alongside) and forwards to the
   engine op, which reads the same stack, applies its refusal semantics
   (atomic on failure, LASTX per HP convention) and pushes the snapped result.
   Refusals (Div by zero, the complex-number log, ...) surface through the
   kernel's error path, which the host rides on the ERR lamp (app.js io.sink).
   Loads after decimal.min.js and engine.js; installBridge() runs at app start. */
'use strict';

(function () {
    // The engine's whole unary alphabet (Engine.UNARY_FNS) and two-operand
    // alphabet (Engine.TWO_OP_FNS): every named function the keys and the
    // tokenizers know, forwarded as-is.
    const UNARY_EXTRA = ['neg', 'pct', 'ran'];        // negate/percent/pushDepth: no alphabet
    const BINARY_OPS = { '+': '+', '-': '-', '*': '*', '/': '/' };

    function installBridge() {
        if (typeof PalHost === 'undefined' || typeof Pal === 'undefined') return false;
        if (!window.Decimal || typeof RPN === 'undefined' || !RPN.Engine) return false;

        const state = PalHost.mainState();
        const vm = state.vm;
        const C = Pal.constants;
        const engine = RPN.Engine;

        // Decimal factory for the parser's literal path: exact text, refusing
        // what the engine's enter() would refuse.
        const makeDecimal = (text) => {
            let v;
            try { v = new window.Decimal(text); } catch (e) { return null; }
            if (v.isNaN()) return null;
            return v;
        };
        window.Pal.setDecimalFactory(makeDecimal);

        const decOf = (idx) => {
            const o = vm.heap.obj(idx);
            return (o && o.type === C.TYPE_DECIMAL) ? o.data.decVal : undefined;
        };

        // --- word types: the programmer bed's widths as USER TYPES ----------
        // Width and signedness live ON the value (merge plan 4.3/7.1), so a
        // word's arithmetic wraps at the value's OWN width instead of the
        // machine's live setting - enforcement travels with the data. The codes
        // sit in the in-code band (256..1023): family tag 0x100, bit 0 = signed,
        // bits 1-2 = width code (0=8, 1=16, 2=32, 3=64). Deterministic; newtype
        // never allocates here, and settype refuses to stamp them from a script
        // (the tagging words below are the only route in).
        const WORD_BAND = 256;                    // 0x100: the in-code band FLOOR
        const WORD_WIDTHS = [8, 16, 32, 64];
        // The bit-field layout (Phase 4b, mirrors the engine's wordTypeEncode/
        // wordDecode - a shared contract, both sides keep their own copy because
        // the engine loads before the bridge):
        //   bits 0-2 width (0=w0, 1=w8, 2=w16, 3=w32, 4=w64)
        //   bit  3   signed
        //   bits 4-6 base  (0=DEC 1=HEX 2=OCT 3=BIN 4=IP)
        //   code = FLOOR | width | (signed << 3) | (base << 4)
        const UTYPE_SIGNED_BIT = 3;
        const UTYPE_BASE_BITS = 4;
        const wordCode = (width, signed) => {
            const wc = WORD_WIDTHS.indexOf(width);
            return wc < 0 ? -1 : (WORD_BAND | (wc + 1) | ((signed ? 1 : 0) << UTYPE_SIGNED_BIT));
        };
        const wordDecode = (code) => {
            if (code < WORD_BAND || code >= WORD_BAND + 256) return null;
            const wi = code & 7;
            return { width: wi === 0 ? 0 : (WORD_WIDTHS[wi - 1] || 0), signed: ((code >> UTYPE_SIGNED_BIT) & 1) === 1 };
        };
        // Any numeric slot as a Decimal (native int/float convert; anything
        // else is not a number and yields null).
        const numericValue = (o) => {
            if (!o) return null;
            if (o.type === C.TYPE_DECIMAL) return o.data.decVal;
            if (o.type === C.TYPE_INT) return new window.Decimal(o.data.intVal.toString());
            if (o.type === C.TYPE_FLOAT) return new window.Decimal(String(o.data.floatVal));
            return null;
        };
        // The eight word codes, for dispatch type lists.
        const WORD_CODES = [];
        for (const w of WORD_WIDTHS) { WORD_CODES.push(wordCode(w, false), wordCode(w, true)); }

        // Guarantee both operands (or the one operand) are TYPE_DECIMAL slots.
        // A native int/float is converted in place - the value is exact enough
        // to survive the Decimal round-trip - so mixed lines keep working.
        // Returns false (with the stack untouched) when a slot holds something
        // the bridge cannot speak Decimal to.
        function coerce(arity) {
            const top = state.dataStack.top;
            for (let k = 0; k < arity; k++) {
                const idx = state.dataStack.items[top - 1 - k];
                const o = vm.heap.obj(idx);
                if (!o) return false;
                if (o.type === C.TYPE_DECIMAL) continue;
                if (o.type === C.TYPE_INT) {
                    o.type = C.TYPE_DECIMAL;
                    o.data = { decVal: new window.Decimal(o.data.intVal.toString()) };
                } else if (o.type === C.TYPE_FLOAT) {
                    o.type = C.TYPE_DECIMAL;
                    o.data = { decVal: new window.Decimal(String(o.data.floatVal)) };
                } else {
                    return false;   // string/array/code: not arithmetic operands
                }
            }
            return true;
        }

        // Register one dispatch operator. Rules match the effective type, so
        // a TYPE_DECIMAL rule here wins over register.js's native rules for
        // the same name; mixed or non-decimal operands fall through to the
        // native rules unchanged.
        function bridge(name, arity, fn) {
            const d = vm.newDispatch(state);
            const lists = [];
            for (let i = 0; i < arity; i++) lists.push([C.TYPE_DECIMAL]);
            vm.addDispatchRule(state, d, fn, arity, ...lists);
            vm.loadDispatch(state, d, name);
        }

        // Register one dispatch operator whose operands may be ANY numeric type -
        // the host's TYPE_DECIMAL slots AND the kernel's native TYPE_INT / TYPE_
        // FLOAT. Dispatch matching happens BEFORE the handler runs, so a rule
        // that lists only TYPE_DECIMAL never fires on a TYPE_INT operand (the
        // utype_* names are native ints) - the coerce() inside forward() converts
        // in place, but only once the rule has matched. The width-aware script
        // bitwise ops use this so `utype_w32 utype_unsigned utype_ip or or`
        // composes type codes from native-int operands. (Phase 4b.)
        const NUM_TYPES = [C.TYPE_INT, C.TYPE_FLOAT, C.TYPE_DECIMAL];
        function bridgeNum(name, arity, fn) {
            const d = vm.newDispatch(state);
            const lists = [];
            for (let i = 0; i < arity; i++) lists.push(NUM_TYPES);
            vm.addDispatchRule(state, d, fn, arity, ...lists);
            vm.loadDispatch(state, d, name);
        }

        // Forward to an engine op: coerce, run, and turn any refusal into a
        // kernel error (the ERR lamp carries it). The engine op is atomic on
        // failure, so the stack is already whole when it refuses.
        //
        // The engine reports a refusal TWO ways and both must surface: the ops
        // wrapped in attempt() RETURN { ok: false, error } (they do not throw -
        // that is the whole point of attempt), while a few paths throw Refused
        // directly. Catching only the throw silently swallowed every returned
        // refusal: the rule reported success while the engine had already
        // restored the stack ("-1 sqrt" read as ok [-1], "1 0 /" as ok [1,0]).
        // So the return value is checked too, not just the exception.
        function forward(st, opName, arity, fn) {
            if (!coerce(arity)) {
                process.stderr.write(`Error: '${opName}' needs numbers\n`);
                return;
            }
            let r;
            try { r = fn(); }
            catch (e) {
                process.stderr.write(String((e && e.message) || e) + '\n');
                return;
            }
            if (r && r.ok === false) {
                process.stderr.write(`Error: ${r.error || opName}\n`);
            }
        }

        // One dispatch object per operator name, holding several rules: the
        // Decimal rule and (for the arithmetic four) a word-type rule. Binding
        // a name REPLACES any earlier operator, so the rules must share one
        // object; first match wins, and the two rules match disjoint effective
        // types (a word-typed slot's effective type is its code, not Decimal),
        // so their order cannot change which one fires.
        function bridgeMulti(name, rules) {
            const d = vm.newDispatch(state);
            for (const r of rules) vm.addDispatchRule(state, d, r.fn, r.arity, ...r.types);
            vm.loadDispatch(state, d, name);
        }

        // Word arithmetic at the operands' OWN tagged width: both operands must
        // carry the SAME word code (mixed widths refuse rather than guess), the
        // engine's wordArith reduces the exact result into that word, and the
        // result stays tagged so a chain keeps living in the word.
        const wordArithRule = (op) => ({
            arity: 2,
            types: [WORD_CODES, WORD_CODES],
            fn: (st) => {
                const bIdx = st.dataStack.pop();
                const aIdx = st.dataStack.pop();
                const oa = vm.heap.obj(aIdx), ob = vm.heap.obj(bIdx);
                if (oa.usertype !== ob.usertype) {
                    st.dataStack.push(aIdx); st.dataStack.push(bIdx);
                    process.stderr.write('Error: word operands must carry the same type\n');
                    return;
                }
                const wd = wordDecode(oa.usertype);
                let res;
                try { res = engine.wordArith(op, oa.data.decVal, ob.data.decVal, wd.width, wd.signed); }
                catch (e) {
                    st.dataStack.push(aIdx); st.dataStack.push(bIdx);
                    process.stderr.write(String((e && e.message) || e) + '\n');
                    return;
                }
                const idx = vm.heap.allocDecimal(res.value);
                vm.heap.obj(idx).usertype = oa.usertype;
                st.dataStack.push(idx);
            },
        });

        // Binary arithmetic: the engine's binaryOp switch (word wrap and all)
        // for plain Decimals, plus the tagged-width rule above.
        //
        // Binding a name REPLACES its dispatch object, so a native MULTI-rule
        // operator would lose the rules the bridge does not re-state. '+' is the
        // one such operator the bridge shadows: natively it carried a numeric
        // rule AND a concat rule (string/array). The bridge's Decimal + word
        // rules cover the numeric side; the native concat rule is re-added here
        // so string/array concatenation survives the shadow. (get/set/append
        // are NOT bridge-registered, so their native rules are untouched.)
        const A = Pal.handlers_arrays;
        for (const [palName, op] of Object.entries(BINARY_OPS)) {
            const rules = [
                { arity: 2, types: [[C.TYPE_DECIMAL], [C.TYPE_DECIMAL]],
                  fn: (st) => forward(st, palName, 2, () => engine.binaryOp(op)) },
                wordArithRule(op),
            ];
            if (palName === '+') {
                rules.push({ arity: 2, types: [[C.TYPE_STRING, C.TYPE_ARRAY],
                                               [C.TYPE_STRING, C.TYPE_ARRAY]],
                             fn: (st) => A.concatHandler(st, '+') });
            }
            bridgeMulti(palName, rules);
        }

        // Comparisons (merge plan 6.2): ported to decimal.js with TWO versions
        // per operator, routed by dispatch rules - one for numbers, one for
        // strings (owner decision). The number rule reads via numericValue at
        // full register precision (decimal.js compares exactly; routing through
        // a double would lose the last digits of two 40-digit values that
        // differ only there) and reads WITHOUT in-place coercion, so a stable
        // pos0 constant is never mutated. The string rule orders lexicographically
        // (code-unit order, the port's character semantics). Both answer a
        // Decimal 0/1 - every number in the dialect is a Decimal now.
        const d01 = (b) => vm.heap.allocDecimal(b ? new window.Decimal(1) : new window.Decimal(0));
        const CMP = { '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' };
        for (const [name, kind] of Object.entries(CMP)) {
            const numRule = {
                arity: 2,
                types: [NUM_TYPES, NUM_TYPES],
                fn: (st) => {
                    const bIdx = st.dataStack.pop();
                    const aIdx = st.dataStack.pop();
                    const a = numericValue(vm.heap.obj(aIdx));
                    const b = numericValue(vm.heap.obj(bIdx));
                    if (a === null || b === null) {
                        st.dataStack.push(aIdx); st.dataStack.push(bIdx);
                        process.stderr.write(`Error: '${name}' needs numbers\n`);
                        return;
                    }
                    let res;
                    if (kind === 'lt') res = a.lt(b);
                    else if (kind === 'gt') res = a.gt(b);
                    else if (kind === 'le') res = a.lte(b);
                    else res = a.gte(b);
                    st.dataStack.push(d01(res));
                },
            };
            const strRule = {
                arity: 2,
                types: [[C.TYPE_STRING], [C.TYPE_STRING]],
                fn: (st) => {
                    const bIdx = st.dataStack.pop();
                    const aIdx = st.dataStack.pop();
                    const sa = vm.heap.obj(aIdx).data.strVal;
                    const sb = vm.heap.obj(bIdx).data.strVal;
                    let res;
                    if (kind === 'lt') res = sa < sb;
                    else if (kind === 'gt') res = sa > sb;
                    else if (kind === 'le') res = sa <= sb;
                    else res = sa >= sb;
                    st.dataStack.push(d01(res));
                },
            };
            bridgeMulti(name, [numRule, strRule]);
        }

        // == / !=: the number version compares by VALUE (two separate slots
        // holding 2 are equal - what a script reading its own literals
        // expects), the string version by text, and an identity fallback for
        // everything else (arrays, code, dicts) keeps Palice's total contract:
        // == never errors on type, it just compares - mixed or non-numeric
        // operands fall to slot identity, exactly as the kernel's default case
        // did. A NaN operand never equals anything (IEEE, and what the kernel's
        // double comparison gave). Answers are Decimals.
        const eqNeq = (name, wantEq) => {
            bridgeMulti(name, [
                { arity: 2, types: [NUM_TYPES, NUM_TYPES],
                  fn: (st) => {
                      const bIdx = st.dataStack.pop();
                      const aIdx = st.dataStack.pop();
                      const a = numericValue(vm.heap.obj(aIdx));
                      const b = numericValue(vm.heap.obj(bIdx));
                      if (a === null || b === null) {
                          st.dataStack.push(aIdx); st.dataStack.push(bIdx);
                          st.dataStack.push(d01(wantEq ? false : true));
                          return;
                      }
                      // cmp of a NaN answers NaN, which never === 0
                      const same = a.cmp(b) === 0;
                      st.dataStack.push(d01(same === wantEq));
                  } },
                { arity: 2, types: [[C.TYPE_STRING], [C.TYPE_STRING]],
                  fn: (st) => {
                      const bIdx = st.dataStack.pop();
                      const aIdx = st.dataStack.pop();
                      const same = vm.heap.obj(aIdx).data.strVal === vm.heap.obj(bIdx).data.strVal;
                      st.dataStack.push(d01(same === wantEq));
                  } },
                { arity: 2, types: [[C.TYPE_ANY], [C.TYPE_ANY]],
                  fn: (st) => {
                      const bIdx = st.dataStack.pop();
                      const aIdx = st.dataStack.pop();
                      const same = aIdx === bIdx;
                      st.dataStack.push(d01(same === wantEq));
                  } },
            ]);
        };
        eqNeq('==', true);
        eqNeq('!=', false);

        // && / || / !: truth values on the Decimal reading - 0 is false, non-0
        // is true (owner decision), and NaN reads false like every other truth
        // test in the dialect. The operands are read without coercion, so a
        // stable constant is never mutated; a non-numeric operand reads false,
        // the kernel's num2float-returns-0 behavior. Answers are Decimals.
        bridgeMulti('&&', [{ arity: 2, types: [[C.TYPE_ANY], [C.TYPE_ANY]],
            fn: (st) => {
                const bIdx = st.dataStack.pop();
                const aIdx = st.dataStack.pop();
                st.dataStack.push(d01(truthOf(vm.heap.obj(aIdx)) && truthOf(vm.heap.obj(bIdx))));
            } }]);
        bridgeMulti('||', [{ arity: 2, types: [[C.TYPE_ANY], [C.TYPE_ANY]],
            fn: (st) => {
                const bIdx = st.dataStack.pop();
                const aIdx = st.dataStack.pop();
                st.dataStack.push(d01(truthOf(vm.heap.obj(aIdx)) || truthOf(vm.heap.obj(bIdx))));
            } }]);
        bridgeMulti('!', [{ arity: 1, types: [[C.TYPE_ANY]],
            fn: (st) => {
                const aIdx = st.dataStack.pop();
                st.dataStack.push(d01(!truthOf(vm.heap.obj(aIdx))));
            } }]);

        // --- conversions + type: Decimal ports (merge plan 6.2) -------------
        // str2num: text -> Decimal, parsed by the SAME factory the literal path
        // uses (exact text, no double round-trip) after the SAME canonNumber
        // normalization, so a base-prefixed string (0x1F) converts exactly as
        // the literal 0x1F would. Unparseable text is a refusal that leaves the
        // operand standing (atomic), where the kernel's native version consumed
        // it. num2str: the inverse - a number's exact decimal text, so
        // str2num(num2str(x)) == x at full register precision. Both read/write
        // Decimals; num2str accepts any numeric slot (native int/float convert).
        bridgeMulti('str2num', [{ arity: 1, types: [[C.TYPE_STRING]],
            fn: (st) => {
                const idx = st.dataStack.pop();
                const o = vm.heap.obj(idx);
                const raw = (o && o.data.strVal !== undefined) ? o.data.strVal : null;
                if (raw === null) {
                    st.dataStack.push(idx);
                    process.stderr.write("Error: 'str2num' needs a string\n");
                    return;
                }
                const dec = window.Pal.makeDecimal
                    ? window.Pal.makeDecimal(Pal.strings.canonNumber(raw)) : null;
                if (dec === null || dec === undefined) {
                    st.dataStack.push(idx);
                    process.stderr.write(`Error: String '${raw}' is not a valid number\n`);
                    return;
                }
                st.dataStack.push(vm.heap.allocDecimal(dec));
            } }]);
        bridgeMulti('num2str', [{ arity: 1, types: [NUM_TYPES],
            fn: (st) => {
                const idx = st.dataStack.pop();
                const d = numericValue(vm.heap.obj(idx));
                if (d === null) {
                    st.dataStack.push(idx);
                    process.stderr.write("Error: 'num2str' needs a number\n");
                    return;
                }
                st.dataStack.push(vm.heap.allocString(d.toString()));
            } }]);

        // type: the effective type code as a Decimal (usertype when stamped,
        // else the base type). The kernel's native type pushed a native int;
        // the owner decision ports it to Decimal so everything downstream -
        // ==, settype's typeCodeOf, the boot predicates - reads a decimal.js
        // entry. _TYPE_DECIMAL (13) joins the _TYPE_* family so a script can
        // ask "is this a calculator number?" by name instead of hardcoding 13.
        vm.registerBuiltinInt(state, '_TYPE_DECIMAL', C.TYPE_DECIMAL);
        bridgeMulti('type', [{ arity: 1, types: [[C.TYPE_ANY]],
            fn: (st) => {
                const idx = st.dataStack.pop();
                const o = vm.heap.obj(idx);
                const typeCode = (o && o.usertype !== 0) ? o.usertype : (o ? o.type : C.TYPE_NONE);
                st.dataStack.push(vm.heap.allocDecimal(new window.Decimal(typeCode)));
            } }]);

        // --- drop list (merge plan 6.2): Palice-only words the calculator does
        // not want. Nothing here is ported to Decimal; the calculator's own
        // versions win on every overlap:
        //   '%'  - already shadowed above by the bridge's Decimal mod (the %
        //          key's own definition); Palice's INT-only rule is replaced.
        //   'abs'- already shadowed by the UNARY_FNS forwarding loop above, so
        //          the engine's Decimal abs is the live one.
        //   'pow'- never in the dialect at all; the calculator spells power '**'.
        // 'to_int' / 'to_float' are the only two that are still bound: the
        // kernel registers them TYPE_ANY, they mint NATIVE int/float (which the
        // calculator never wants on the stack), and on a Decimal operand - the
        // only number that exists here - they can only error. The owner ruled
        // them "no need in the calculator", so they are unbound from the root
        // (pos0) where register.js placed them; the word simply no longer
        // resolves. register.js stays byte-identical - the removal is a host
        // level adjustment, the same layer that shadows and rebinds.
        const rootDict = state.dictStack.items[0];
        vm.dictUnbindSym(state, rootDict, 'to_int');
        vm.dictUnbindSym(state, rootDict, 'to_float');

        // --- ternary + min/max: Decimal ports (merge plan 6.2) --------------
        // The ternary ?: is the basis of the boot's @if / @ifelse / @while. The
        // kernel's native ternary reads its condition as int/float only, so a
        // Decimal condition always read as false - control flow broke the moment
        // a script's numbers became Decimals. This Decimal-aware ternary reads
        // the condition's truth (0 false, non-0 true) across Decimal, int and
        // float, and pushes the chosen branch UNCHANGED (the branches are
        // arbitrary heap objects - code, numbers, strings). Stack order matches
        // the kernel's contract: cond (deepest), true, false (top).
        const truthOf = (o) => {
            if (!o) return false;
            if (o.type === C.TYPE_DECIMAL && o.data.decVal) {
                const d = o.data.decVal;
                return !d.isZero() && !d.isNaN();
            }
            if (o.type === C.TYPE_INT) return Number(o.data.intVal) !== 0;
            if (o.type === C.TYPE_FLOAT) return o.data.floatVal !== 0;
            return false;
        };
        bridgeMulti('?:', [{
            arity: 3,
            types: [[C.TYPE_ANY], [C.TYPE_ANY], [C.TYPE_ANY]],
            fn: (st) => {
                const falseIdx = st.dataStack.pop();
                const trueIdx = st.dataStack.pop();
                const condIdx = st.dataStack.pop();
                st.dataStack.push(truthOf(vm.heap.obj(condIdx)) ? trueIdx : falseIdx);
            },
        }]);

        // min / max: Decimal comparison returning the chosen operand. Useful in
        // scripts and the Menu->Functions list (owner decision). The operands
        // coerce to Decimal first, so a native int/float rides along too.
        const minMaxRule = (isMin) => ({
            arity: 2,
            types: [[C.TYPE_DECIMAL], [C.TYPE_DECIMAL]],
            fn: (st) => {
                if (!coerce(2)) {
                    process.stderr.write(`Error: '${isMin ? 'min' : 'max'}' needs numbers\n`);
                    return;
                }
                const bIdx = st.dataStack.pop();
                const aIdx = st.dataStack.pop();
                const a = decOf(aIdx), b = decOf(bIdx);
                if (a === undefined || b === undefined) {
                    st.dataStack.push(aIdx); st.dataStack.push(bIdx);
                    return;
                }
                st.dataStack.push(vm.heap.allocDecimal(engine.minMaxDec(a, b, isMin)));
            },
        });
        bridgeMulti('min', [minMaxRule(true)]);
        bridgeMulti('max', [minMaxRule(false)]);

        // '**' is power, x below and y on top - the very operation the x^y key
        // runs. Spelled '**' rather than '^' because C's '^' is bitwise XOR to
        // the C crowd and exponent to everyone else; '**' is unambiguous, and
        // the tokenizer already reads it as one word.
        bridge('**', 2, (st) => forward(st, '**', 2, () => engine.binaryOp('^')));

        // The stack verbs, spelled the way the keypad and the CMD line spell
        // them (merge plan 7.1): the engine's functions are the master, so a
        // script speaks the same words the keys do. Palice's own roll/index
        // primitives stay in the kernel but are not the script surface - their
        // operand order differs from the engine's. These move stack levels, so
        // they run WITHOUT the numeric coercion the arithmetic bridge does:
        // an n-word's count is a level number, not a Decimal operand.
        const VERBS = [
            ['rollDown', 0], ['rollUp', 0], ['rotDown', 0], ['rotUp', 0],
            ['nPick', 1], ['nDrop', 1], ['nRollDown', 1], ['nRollUp', 1],
        ];
        for (const [name, arity] of VERBS) {
            if (typeof engine[name] !== 'function') continue;
            const fn = engine[name];
            bridge(name, arity, (st) => {
                if (st.dataStack.top < arity) {
                    process.stderr.write(`Error: '${name}' needs ${arity} item(s), stack depth ${st.dataStack.top}\n`);
                    return;
                }
                try { fn(); }
                catch (e) {
                    process.stderr.write(String((e && e.message) || e) + '\n');
                }
            });
        }

        // The unary alphabet: unaryFunc(name) for every engine function name.
        for (const name of engine.UNARY_FNS) {
            bridge(name, 1, (st) => forward(st, name, 1, () => engine.unaryFunc(name)));
        }
        // negate / percent / ran: engine ops with their own names.
        bridge('neg', 1, (st) => forward(st, 'neg', 1, () => engine.negate()));
        // '%' is the remainder of pos 1 over pos 0 (entry order), the same
        // operation as the % key and the engine's mod: pos 0 is the divisor.
        // Decimals route through the engine's one definition; native ints
        // fall through to Palice's native modulo rule, which now agrees.
        bridge('%', 2, (st) => forward(st, '%', 2, () => engine.func2('mod')));
        bridge('ran', 0, (st) => forward(st, 'ran', 0, () => engine.ran()));

        // The two-operand alphabet: func2(name), plus root/logBase/percentChange
        // which are their own engine ops.
        for (const name of engine.TWO_OP_FNS) {
            bridge(name, 2, (st) => forward(st, name, 2, () => engine.func2(name)));
        }
        bridge('root', 2, (st) => forward(st, 'root', 2, () => engine.root()));
        bridge('logBase', 2, (st) => forward(st, 'logBase', 2, () => engine.logBase()));
        bridge('pctChg', 2, (st) => forward(st, 'pctChg', 2, () => engine.percentChange()));

        // --- tagging words: stamp a value with a word type ------------------
        // w8s w8u w16s w16u w32s w32u w64s w64u. Each takes X, checks it is a
        // whole number that FITS the word (the bed's eligibility gate - a mask
        // would silently rewrite an operand), stores it as a Decimal, and stamps
        // the code. Refusals leave X untouched. These are the only route into
        // the in-code band; settype still refuses it from a script.
        const TAGS = [
            ['w8s', 8, true], ['w8u', 8, false],
            ['w16s', 16, true], ['w16u', 16, false],
            ['w32s', 32, true], ['w32u', 32, false],
            ['w64s', 64, true], ['w64u', 64, false],
        ];
        for (const [name, width, signed] of TAGS) {
            const code = wordCode(width, signed);
            const d = vm.newDispatch(state);
            vm.addDispatchRule(state, d, (st) => {
                const aIdx = st.dataStack.pop();
                const o = vm.heap.obj(aIdx);
                const dec = numericValue(o);
                if (dec === null || !dec.isInteger()) {
                    st.dataStack.push(aIdx);
                    process.stderr.write(`Error: '${name}' needs a whole number\n`);
                    return;
                }
                if (!engine.progFitsW(dec, width, signed)) {
                    st.dataStack.push(aIdx);
                    process.stderr.write(`Error: value does not fit in ${name}\n`);
                    return;
                }
                if (o.type !== C.TYPE_DECIMAL) { o.type = C.TYPE_DECIMAL; o.data = { decVal: dec }; }
                o.usertype = code;
                st.dataStack.push(aIdx);
            }, 1, [C.TYPE_ANY]);
            vm.loadDispatch(state, d, name);
        }

        // --- the CMD vocabulary the kernel did not have yet (Phase 5a) -------
        // PocketRPN already drives every one of these through an engine op; the
        // bridge registers them under the same names so a script line and the
        // CMD line speak one vocabulary. Each forwards through forward(), which
        // coerces the operands to Decimal, runs the engine op (atomic on
        // failure) and turns a refusal into a kernel error for the ERR lamp.

        // Mode verbs: zero-argument, set machine state where they sit. w0..w64
        // (the width ring), set_signed/set_unsigned, set_deg/set_rad.
        const MODE_VERBS = ['w0', 'w8', 'w16', 'w32', 'w64',
                            'set_signed', 'set_unsigned', 'set_deg', 'set_rad'];
        for (const name of MODE_VERBS) {
            const d = vm.newDispatch(state);
            vm.addDispatchRule(state, d, (st) => {
                const r = engine.modeVerb(name);
                if (!r.ok) process.stderr.write(`Error: ${r.error}\n`);
            }, 0);
            vm.loadDispatch(state, d, name);
        }

        // Bit operations: and/or/xor take two, not takes one, shl/shr take two
        // (value, count), nshl/nshr take a count off the stack first. All run
        // at the LIVE width (the machine-state width the owner keeps) and
        // refuse under w0 with the engine's own 'No word width'.
        // or/and/xor are the WIDTH-AWARE script ops (Phase 4b): they run the word
        // op when a width is live and fall back to the exact integer bitwise op
        // when it is not, so a script can compose user-type codes
        // (`utype_w32 utype_unsigned utype_ip or or settype`) with no width set.
        // not/shl/shr/nshl/nshr stay word-only - a shift or complement without a
        // width is meaningless, and they have no type-composition role.
        // or/and/xor take ANY numeric operand (bridgeNum) so native-int utype
        // codes compose; not/shl/shr/nshl/nshr stay TYPE_DECIMAL word ops.
        const BIT_OPS = [
            ['not', 1, () => engine.bitNot()],
            ['shl', 2, () => engine.bitShl()],
            ['shr', 2, () => engine.bitShr()],
            ['nshl', 2, () => engine.bitNshl()],
            ['nshr', 2, () => engine.bitNshr()],
        ];
        for (const [name, arity, fn] of BIT_OPS) {
            bridge(name, arity, (st) => forward(st, name, arity, fn));
        }
        const SCRIPT_BIT_OPS = [
            ['and', 2, () => engine.scriptBitAnd()],
            ['or',  2, () => engine.scriptBitOr()],
            ['xor', 2, () => engine.scriptBitXor()],
        ];
        for (const [name, arity, fn] of SCRIPT_BIT_OPS) {
            bridgeNum(name, arity, (st) => forward(st, name, arity, fn));
        }

        // Register verbs: SSTO files Y into the register X names (consuming
        // both), SRCL swaps X for the value the register number names, SCLR
        // clears the register X names and drops it. The engine's own routines.
        bridge('SSTO', 2, (st) => forward(st, 'SSTO', 2, () => engine.cmdSsto()));
        bridge('SRCL', 1, (st) => forward(st, 'SRCL', 1, () => engine.cmdSrcl()));
        bridge('SCLR', 1, (st) => forward(st, 'SCLR', 1, () => engine.cmdSclr()));

        // --- stack verbs: PocketRPN's HP convention (Phase 5a, owner decision)
        // A mover given too few levels is a SILENT NO-OP, not a refusal - the
        // machine's long-standing contract, and what the suite encodes. The
        // kernel's native stack verbs refuse on underflow (the argc check in
        // resolveAndExecute, and the dispatch underflow diagnosis), so the
        // engine's own guarded verbs are re-registered here in their place.
        // Each is a TYPE_FUNC builtin declared with argc 0, so NEITHER
        // underflow check fires; the handler forwards to the engine function,
        // which does its own depth guard and no-ops when the stack is short.
        // Binding a name REPLACES the kernel's native verb, so the refusal
        // path is never reached for these.
        const STACK_VERBS = [
            ['dup', () => engine.dup()],
            ['over', () => engine.over()],
            ['drop', () => engine.drop()],
            ['nip', () => engine.nip()],
            ['tuck', () => engine.tuck()],
            ['swap', () => engine.swap()],
            ['rollDown', () => engine.rollDown()],
            ['rollUp', () => engine.rollUp()],
            ['rotDown', () => engine.rotDown()],
            ['rotUp', () => engine.rotUp()],
            ['nPick', () => engine.nPick()],
            ['nDrop', () => engine.nDrop()],
            ['nRollDown', () => engine.nRollDown()],
            ['nRollUp', () => engine.nRollUp()],
            ['depth', () => engine.pushDepth()],
        ];
        for (const [name, fn] of STACK_VERBS) {
            vm.registerBuiltin(state, name, (st) => {
                const r = fn();
                if (r && r.ok === false) process.stderr.write(`Error: ${r.error || name}\n`);
            }, 0);
        }

        // --- the internal user types, by name (Phase 4b, owner decision) -------
        // The in-code display types are exposed as named integer values so a
        // Palice script can compose a tag by OR-ing the fields and stamp it with
        // settype:  utype_w32 utype_unsigned utype_IP or or settype
        // The utype_ prefix is the convention that says "this is a type, and a
        // user type"; no code depends on the name. Each is the bare field code
        // (the floor OR-ed with just that field), so OR-ing a width + signed +
        // base yields the combined tag. settype accepts the in-code band (the
        // restriction is removed - user types may overlap built-ins; nothing
        // depends on them not overlapping).
        const UTYPE_FLOOR = 256;
        const UTYPE_SIGNED = 1 << 3;
        // The base field is shifted by one (Phase 4b, owner decision): 0 is
        // reserved as "untyped" (defer to the bed) and DEC is 1, so a utype_dec
        // stamp FORCES decimal against any bed instead of falling through. The
        // engine's UTYPE_BASE_INDEX mirrors this.
        const UTYPE_BASE = { DEC: 1, HEX: 2, OCT: 3, BIN: 4, IP: 5 };
        const UTYPE_WIDTH = { W0: 0, W8: 1, W16: 2, W32: 3, W64: 4 };
        for (const [n, w] of Object.entries(UTYPE_WIDTH))
            vm.registerBuiltinInt(state, 'utype_' + n.toLowerCase(), UTYPE_FLOOR | w);
        vm.registerBuiltinInt(state, 'utype_unsigned', UTYPE_FLOOR);
        vm.registerBuiltinInt(state, 'utype_signed', UTYPE_FLOOR | UTYPE_SIGNED);
        for (const [n, b] of Object.entries(UTYPE_BASE))
            vm.registerBuiltinInt(state, 'utype_' + n.toLowerCase(), UTYPE_FLOOR | (b << 4));

        return true;
    }

    window.PalBridge = { installBridge };
})();
