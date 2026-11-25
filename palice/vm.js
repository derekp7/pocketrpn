/* palice/vm.js - browser form of palice/js/src/vm.js
   (port of vm_core.c / dict_scope.c / register.c (VMState, VM, dispatch)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const { Stack, istackPop } = require('./stack');
const { Heap, cAtoll } = require('./heap');
const { SymTab } = require('./symtab');

// vm.h cache tunables
const RESOLVE_CACHE_SIZE = 256;
const DICT_GET_CACHE_SIZE = 256;
// Fibonacci-style hashing to spread regularly-strided heap indices across
// buckets (C uses the same golden-ratio multiply; Math.imul keeps it 32-bit).
function resolveHash(labelIdx) {
    return (Math.imul(labelIdx >>> 0, 2654435761) >>> 24) & (RESOLVE_CACHE_SIZE - 1);
}
// FNV-1a over a short key string, for the dict_get_value cache index
function keyHash(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

// OBJ(index) equivalent: `state` is captured by the closure of every handler,
// which receives it as its first argument.
function OBJ(state, index) {
    return state.vm.heap.obj(index);
}

// CallFrame: { codeIdx, ip, label } where label is a Stack of TYPE_QUOTE heap
// indices or null until first push (C keeps it NULL until first push).
function newCallFrame() {
    return { codeIdx: -1, ip: 0, label: null };
}

class VMState {
    constructor(vm) {
        this.vm = vm;
        this.dataStack = new Stack();
        this.callStack = new Stack();   // holds CallFrame objects
        this.dictStack = new Stack();   // heap indices of TYPE_DICT
        this.threadId = 0;
        this.parentThreadId = -1;
        this.dictMinDepth = 0;
        this.isYield = 0;
        this.runstat = 0;
        this.r = 0;
        this.loopcount = 0;
        // Cached name-resolution locations and dispatch-key lookups; gen 0
        // never matches vm.resolveGen (which starts at 1), so the caches
        // start cold.
        this.resolveCache = new Array(RESOLVE_CACHE_SIZE).fill(null)
            .map(() => ({ labelIdx: -1, dictIdx: -1, slot: -1, gen: 0 }));
        this.getCache = new Array(DICT_GET_CACHE_SIZE).fill(null)
            .map(() => ({ dictIdx: -1, key: null, valueIdx: -1, gen: 0 }));
    }
}

class VM {
    constructor() {
        // Symbol table first: everything below (and the whole boot sequence)
        // may intern names.
        this.syms = new SymTab(256);
        // Pre-intern the names the exec engine compares against on every
        // instruction, and remember their ids for strcmp-free checks.
        this.symReturn = this.syms.intern('return');
        this.symReturn2 = this.syms.intern('return2');
        this.symExec = this.syms.intern('exec');
        this.symExec2 = this.syms.intern('exec2');
        this.symParentdict = this.syms.intern('parentdict');
        this.symProcedure = this.syms.intern('_procedure');
        this.symBreak = this.syms.intern('_break');
        this.symContinue = this.syms.intern('_continue');

        this.heap = new Heap(this);
        this.stateStack = [];            // C: Stack of VMState; main thread at [0]
        this.nextThreadId = 0;
        // generation counter guarding the per-state resolve caches; starts
        // at 1 so zeroed cache entries never match
        this.resolveGen = 1;
        this.constructionMode = 0;
        this.nextUsertype = C.MIN_USERTYPE;
        // default procedure boundary label; exec/return fall back to it
        this.defaultLabelIdx = this.heap.allocQuote('_procedure');
    }

    // Port of the launcher==NULL branch of alloc_state(): single-threaded,
    // root dictionary only. (spawn/threads are out of scope for this port.)
    initState(launcher) {
        const state = new VMState(this);
        state.threadId = this.nextThreadId++;
        if (launcher === null) {
            state.parentThreadId = -1;
            const newdict = this.heap.allocDict();
            state.dictStack.push(newdict);
            // main.c raises the floor to the root dictionary once startup code runs
        } else {
            state.parentThreadId = launcher.threadId;
        }
        this.stateStack.push(state);
        return state;
    }

    // --- dict_scope.c ---

    dictNew(state, capacity) {
        return this.heap.allocDict();
    }

    dictSetCurrent(state, heapIdx) {
        state.dictStack.push(heapIdx);
        this.resolveGen++;  /* dict stack shape changed */
    }

    dictPop(state) {
        // never pop below the floor: losing the root dictionary kills the session
        if (state.dictStack.top <= state.dictMinDepth) return;
        state.dictStack.pop();
        this.resolveGen++;  /* dict stack shape changed */
    }

    // Walk the dictionary stack (innermost first) for the key whose interned
    // symbol equals sym; on a hit return the paired value heap index.
    // All dict keys are TYPE_QUOTE objects carrying a symbol id.
    dictLookupSym(state, sym) {
        for (let i = state.dictStack.top - 1; i >= 0; i--) {
            const dictHeapIdx = state.dictStack.items[i];
            const dict = OBJ(state, dictHeapIdx);
            if (!dict || dict.type !== C.TYPE_DICT) {
                process.stderr.write('Not a dict\n');
                continue;
            }
            const ad = dict.data.arrayData;
            for (let j = 0; j < ad.arrayCount; j += 2) {
                const key = OBJ(state, ad.indicesPtr[j]);
                if (!key || key.type !== C.TYPE_QUOTE) continue;
                if (Number(key.data.intVal) === sym) {
                    return ad.indicesPtr[j + 1];
                }
            }
        }
        return -1; // C: return 0 on failure; -1 keeps "not found" distinct
    }

    resolveName(state, name) {
        // the caller has text (a bare word or a string name); intern it to a
        // symbol and match dict keys by id
        const sym = this.syms.intern(String(name));
        return this.dictLookupSym(state, sym);
    }

    // resolve_label: name resolution for a TYPE_LABEL heap index, identical
    // in semantics to resolveName but with a per-state cache of the resolved
    // *location* (dict + key slot). The value is always re-read from the
    // dict, so `@x store`-style in-place value updates stay visible through
    // the cache; only structural changes (tracked by vm.resolveGen, bumped
    // in dictSetCurrent/dictPop/storeValue/dictStoreHandler/allocLabel and
    // the in-place string mutators) invalidate entries.
    resolveLabel(state, labelIdx) {
        const vm = this;
        const e = state.resolveCache[resolveHash(labelIdx)];

        if (e.gen === vm.resolveGen && e.labelIdx === labelIdx &&
            e.dictIdx >= 0 && e.dictIdx < vm.heap.heapCount &&
            e.slot >= 0) {
            const dict = vm.heap.obj(e.dictIdx);
            const lbl = vm.heap.obj(labelIdx);
            if (dict && lbl &&
                dict.type === C.TYPE_DICT &&
                e.slot + 1 < dict.data.arrayData.arrayCount &&
                lbl.type === C.TYPE_LABEL) {
                return dict.data.arrayData.indicesPtr[e.slot + 1];
            }
        }

        // the label carries an interned symbol id; dict keys are quotes
        // carrying the same ids, so the walk matches on the id directly
        if (labelIdx < 0 || labelIdx >= vm.heap.heapCount) return -1;
        const label = vm.heap.obj(labelIdx);
        if (!label || label.type !== C.TYPE_LABEL) return -1;
        const sym = Number(label.data.intVal);

        for (let i = state.dictStack.top - 1; i >= 0; i--) {
            const dictHeapIdx = state.dictStack.items[i];
            const dict = OBJ(state, dictHeapIdx);
            if (!dict || dict.type !== C.TYPE_DICT) {
                process.stderr.write('Not a dict\n');
                continue;
            }
            const ad = dict.data.arrayData;
            for (let j = 0; j < ad.arrayCount; j += 2) {
                const key = OBJ(state, ad.indicesPtr[j]);
                if (!key || key.type !== C.TYPE_QUOTE) continue;
                if (Number(key.data.intVal) === sym) {
                    const valIdx = ad.indicesPtr[j + 1];
                    e.labelIdx = labelIdx;
                    e.dictIdx = dictHeapIdx;
                    e.slot = j;
                    e.gen = vm.resolveGen;
                    return valIdx;
                }
            }
        }
        return -1;
    }

    // store_value: key_idx must be a TYPE_QUOTE carrying the interned name;
    // the quote object itself becomes the dict key, and lookups match on its
    // symbol id.
    storeValue(state, keyIdx, valueIdx) {
        const dictHeapIdx = state.dictStack.items[state.dictStack.top - 1];
        const dict = OBJ(state, dictHeapIdx);
        if (!dict || dict.type !== C.TYPE_DICT) return;
        if (keyIdx < 0 || keyIdx >= this.heap.heapCount ||
            dict === null || OBJ(state, keyIdx).type !== C.TYPE_QUOTE) {
            process.stderr.write('Error: store requires a quote name\n');
            return;
        }

        const keySym = Number(OBJ(state, keyIdx).data.intVal);
        const ad = dict.data.arrayData;
        for (let j = 0; j < ad.arrayCount; j += 2) {
            const existing = OBJ(state, ad.indicesPtr[j]);
            if (existing && existing.type === C.TYPE_QUOTE &&
                Number(existing.data.intVal) === keySym) {
                ad.indicesPtr[j + 1] = valueIdx;
                return;
            }
        }

        if (ad.arrayCount + 2 >= ad.capacity) {
            arrayGrow(dict, ad.arrayCount + 4);
        }
        ad.indicesPtr[ad.arrayCount++] = keyIdx;
        ad.indicesPtr[ad.arrayCount++] = valueIdx;
        this.resolveGen++;  /* dict gained a key */
    }

    // Bind valueIdx under a plain string name: intern it into a quote key
    // object, then store. Used by the boot-time registration helpers.
    dictBindName(state, valueIdx, name) {
        const keyIdx = this.heap.allocQuote(name);
        if (keyIdx >= 0) this.storeValue(state, keyIdx, valueIdx);
    }

    // --- dict-targeted bind / unbind (Phase 6.1) --------------------------
    // storeValue and dictBindName write into the CURRENT (top) dict; these
    // write into (and remove from) a SPECIFIC dict by heap index. The calculator
    // owns one dict below the per-entry scope and needs to bind new FSTO user
    // functions into it and remove deleted ones, without disturbing the Palice
    // interpreter's root dict or the user's per-entry dict. Keys are quote
    // objects carrying interned symbol ids; matching is by id.

    // Bind valueIdx under `name` into the dict at dictIdx (create-or-replace).
    dictBindSym(state, dictIdx, name, valueIdx) {
        if (dictIdx < 0) return false;
        const dict = OBJ(state, dictIdx);
        if (!dict || dict.type !== C.TYPE_DICT) return false;
        const keyIdx = this.heap.allocQuote(name);
        if (keyIdx < 0) return false;
        const keySym = Number(OBJ(state, keyIdx).data.intVal);
        const ad = dict.data.arrayData;
        for (let j = 0; j < ad.arrayCount; j += 2) {
            const existing = OBJ(state, ad.indicesPtr[j]);
            if (existing && existing.type === C.TYPE_QUOTE &&
                Number(existing.data.intVal) === keySym) {
                ad.indicesPtr[j + 1] = valueIdx;   // replace in place
                this.resolveGen++;
                return true;
            }
        }
        if (ad.arrayCount + 2 >= ad.capacity) arrayGrow(dict, ad.arrayCount + 4);
        ad.indicesPtr[ad.arrayCount++] = keyIdx;
        ad.indicesPtr[ad.arrayCount++] = valueIdx;
        this.resolveGen++;
        return true;
    }

    // Remove `name` from the dict at dictIdx (no-op when absent). Returns true
    // when a binding was removed. The kernel has no other delete path; this is
    // the calculator's tool for keeping its dict in step with a deleted FSTO.
    dictUnbindSym(state, dictIdx, name) {
        if (dictIdx < 0) return false;
        const dict = OBJ(state, dictIdx);
        if (!dict || dict.type !== C.TYPE_DICT) return false;
        const sym = this.syms.intern(String(name));
        const ad = dict.data.arrayData;
        for (let j = 0; j < ad.arrayCount; j += 2) {
            const key = OBJ(state, ad.indicesPtr[j]);
            if (key && key.type === C.TYPE_QUOTE && Number(key.data.intVal) === sym) {
                // remove the key/value pair, shifting the tail down
                ad.indicesPtr.splice(j, 2);
                ad.arrayCount -= 2;
                this.resolveGen++;
                return true;
            }
        }
        return false;
    }

    // --- register.c ---

    registerBuiltin(state, name, handler, nump) {
        const idx = this.heap.allocFunc(handler, name, nump);
        // The name is interned into a quote key (dictBindName -> allocQuote),
        // so the builtin's vocabulary entry and its symbol id are created
        // together, before the first instruction runs.
        this.dictBindName(state, idx, name);
    }

    registerBuiltinInt(state, name, value) {
        const idx = this.heap.allocInt(value);
        if (idx >= 0) this.dictBindName(state, idx, name);
        else process.stderr.write(`Error: Failed to allocate builtin variable '${name}'\n`);
    }

    // --- data-driven dispatch (dict_scope.c) ---
    // A dispatch object (TYPE_DISPATCH) holds a "rules" array; each rule is
    // a dict with "matches" (per-argument type-code arrays, top of stack
    // first) and "handler" (a TYPE_FUNC or TYPE_CODE index).

    // Set valueIdx under a plain string key in a dict-like object (a dict or a
    // dispatch object's metadata). This is the dispatch-metadata writer - the
    // 'rules', 'ut_lo', 'ut_hi', and per-rule 'matches'/'handler' keys all go
    // through here; it is string-keyed, unlike storeValue which is the quote-
    // keyed 'store' operator. Ported from the kernel's dict_set_value: scan for
    // an existing entry BEFORE allocating (allocating first could hand the
    // allocator's own fresh slot to a later scan), and bump resolveGen on both
    // the replace and the append path so cached dict_get_value entries can't go
    // stale.
    dictSetValue(state, dictIdx, key, valueIdx) {
        if (dictIdx < 0) return;
        const dict = this.heap.obj(dictIdx);
        if (!dict || (dict.type !== C.TYPE_DICT && dict.type !== C.TYPE_DISPATCH)) return;

        const ad = dict.data.arrayData;
        for (let j = 0; j < ad.arrayCount; j += 2) {
            const keyObj = this.heap.obj(ad.indicesPtr[j]);
            if (keyObj && keyObj.type === C.TYPE_STRING && keyObj.data.strVal === key) {
                ad.indicesPtr[j + 1] = valueIdx;
                this.resolveGen++;
                return;
            }
        }

        const keyIdx = this.heap.allocString(key);
        if (keyIdx < 0) {
            process.stderr.write(`Error: Failed to allocate dictionary key '${key}'\n`);
            return;
        }
        if (ad.arrayCount + 2 >= ad.capacity) {
            arrayGrow(dict, ad.arrayCount + 4);
        }
        ad.indicesPtr[ad.arrayCount++] = keyIdx;
        ad.indicesPtr[ad.arrayCount++] = valueIdx;
        this.resolveGen++;
    }

    // Look up the heap index stored under key in a dict-like object.
    // Memoized through the per-state getCache (see vm.h DictGetEntry): the
    // same static keys hit repeatedly; entries stay valid for the VM's
    // lifetime because the cached values are GC roots, and vm.resolveGen
    // guards them against dict restructuring.
    dictGetValue(state, dictIdx, key) {
        if (dictIdx < 0) return -1;
        const vm = this;
        const e = state.getCache[
            ((Math.imul(dictIdx >>> 0, 2654435761) ^ keyHash(key)) >>> 0) & (DICT_GET_CACHE_SIZE - 1)];

        if (e.gen === vm.resolveGen && e.dictIdx === dictIdx &&
            e.key === key && e.valueIdx >= 0 && e.valueIdx < vm.heap.heapCount) {
            return e.valueIdx;
        }

        const dict = vm.heap.obj(dictIdx);
        if (!dict || (dict.type !== C.TYPE_DICT && dict.type !== C.TYPE_DISPATCH)) return -1;

        const ad = dict.data.arrayData;
        for (let j = 0; j < ad.arrayCount; j += 2) {
            const keyObj = vm.heap.obj(ad.indicesPtr[j]);
            if (!keyObj || keyObj.type !== C.TYPE_STRING) continue;
            if (keyObj.data.strVal === key) {
                const valIdx = ad.indicesPtr[j + 1];
                e.dictIdx = dictIdx;
                e.key = key;
                e.valueIdx = valIdx;
                e.gen = vm.resolveGen;
                return valIdx;
            }
        }
        return -1;
    }

    // Create an empty dispatch object; the name is bound later by loadDispatch.
    newDispatch(state) {
        const dispatchIdx = this.heap.allocDict(C.INITIAL_ARRAY_CAPACITY);
        if (dispatchIdx < 0) {
            process.stderr.write('Error: Failed to allocate dispatch object\n');
            return -1;
        }
        OBJ(state, dispatchIdx).type = C.TYPE_DISPATCH;

        const rulesIdx = this.heap.allocArray(0);
        if (rulesIdx < 0) {
            process.stderr.write('Error: Failed to allocate rules array\n');
            return -1;
        }
        const keyIdx = this.heap.allocString('rules');
        if (keyIdx < 0) {
            process.stderr.write("Error: Failed to allocate dictionary key 'rules'\n");
            return -1;
        }
        const ad = OBJ(state, dispatchIdx).data.arrayData;
        if (ad.arrayCount + 2 >= ad.capacity) {
            arrayGrow(OBJ(state, dispatchIdx), ad.arrayCount + 4);
        }
        ad.indicesPtr[ad.arrayCount++] = keyIdx;
        ad.indicesPtr[ad.arrayCount++] = rulesIdx;
        this.resolveGen++;  /* dict gained a key (direct write) */

        return dispatchIdx;
    }

    // Append one dispatch rule whose handler is a C function (JS handler).
    // Each element of typeLists is an array of acceptable type codes.
    addDispatchRule(state, dispatchIdx, handler, argCount, ...typeLists) {
        const handlerIdx = this.heap.allocFunc(handler, null, argCount);
        if (handlerIdx < 0) {
            process.stderr.write('Error: Failed to allocate dispatch handler\n');
            return -1;
        }
        return this.addDispatchRuleIdx(state, dispatchIdx, handlerIdx, argCount, typeLists);
    }

    // Append one dispatch rule whose handler is a user procedure given as
    // source text (e.g. "{ ... } @foo setlabel", without a trailing
    // "@foo store"). The text is run through executeTokens; the procedure
    // object it leaves on the stack becomes the rule's handler (it must leave
    // exactly one object). Ported from the kernel's add_dispatch_procedure_rule.
    addDispatchProcedureRule(state, dispatchIdx, procedureSrc, argCount, ...typeLists) {
        const stackBefore = state.dataStack.top;
        require('./parser').executeTokens(procedureSrc, state);
        if (state.dataStack.top !== stackBefore + 1) {
            process.stderr.write('Error: procedure source did not leave exactly one object on the stack\n');
            return -1;
        }
        const handlerIdx = istackPop(state.dataStack);
        return this.addDispatchRuleIdx(state, dispatchIdx, handlerIdx, argCount, typeLists);
    }

    // The shared rule-append: builds the rule dict (per-argument type lists +
    // the handler index) and links it onto the dispatch object's rules array.
    // Both addDispatchRule (JS handler) and addDispatchProcedureRule (procedure
    // source) funnel through here, so the uint32 storage semantics live in one
    // place.
    addDispatchRuleIdx(state, dispatchIdx, handlerIdx, argCount, typeLists) {
        if (dispatchIdx < 0 || OBJ(state, dispatchIdx).type !== C.TYPE_DISPATCH)
            return -1;

        const rulesIdx = this.dictGetValue(state, dispatchIdx, 'rules');
        if (rulesIdx < 0) {
            process.stderr.write('Error: Dispatch object has no rules array\n');
            return -1;
        }

        const ruleIdx = this.heap.allocDict(C.INITIAL_ARRAY_CAPACITY);
        if (ruleIdx < 0) {
            process.stderr.write('Error: Failed to allocate dispatch rule\n');
            return -1;
        }

        const matchesIdx = this.heap.allocArray(argCount);
        if (matchesIdx < 0) {
            process.stderr.write('Error: Failed to allocate matches array\n');
            return -1;
        }

        for (let i = 0; i < argCount; i++) {
            const types = typeLists[i];
            const typesIdx = this.heap.allocArray(types.length > 0 ? types.length : 1);
            if (typesIdx < 0) {
                process.stderr.write('Error: Failed to allocate type list\n');
                return -1;
            }
            const ta = OBJ(state, typesIdx).data.arrayData;
            // C stores these as uint32 in an int array, so codes wrap into
            // signed range: USER_TYPE_BIT|8192 becomes -2147475456 and
            // USERTYPE_ANY becomes -1 (both are reproduced exactly; the only
            // consumer is dispatch matching, which compares numerically).
            for (let t = 0; t < types.length; t++) ta.indicesPtr[t] = Math.trunc(types[t]) | 0;
            ta.arrayCount = types.length;

            const ma = OBJ(state, matchesIdx).data.arrayData;
            if (ma.arrayCount >= ma.capacity) {
                arrayGrow(OBJ(state, matchesIdx), ma.arrayCount + 4);
            }
            ma.indicesPtr[ma.arrayCount++] = typesIdx;
        }

        const matchesKey = this.heap.allocString('matches');
        const handlerKey = this.heap.allocString('handler');
        if (matchesKey < 0 || handlerKey < 0) {
            process.stderr.write('Error: Failed to allocate dictionary key\n');
            return -1;
        }

        const ra = OBJ(state, ruleIdx).data.arrayData;
        if (ra.arrayCount + 4 >= ra.capacity) {
            arrayGrow(OBJ(state, ruleIdx), ra.arrayCount + 4);
        }
        ra.indicesPtr[ra.arrayCount++] = matchesKey;
        ra.indicesPtr[ra.arrayCount++] = matchesIdx;
        ra.indicesPtr[ra.arrayCount++] = handlerKey;
        ra.indicesPtr[ra.arrayCount++] = handlerIdx;

        const rla = OBJ(state, rulesIdx).data.arrayData;
        if (rla.arrayCount >= rla.capacity) {
            arrayGrow(OBJ(state, rulesIdx), rla.arrayCount + 4);
        }
        rla.indicesPtr[rla.arrayCount++] = ruleIdx;

        return dispatchIdx;
    }

    // Bind dispatchIdx into the current dictionary under name.
    loadDispatch(state, dispatchIdx, name) {
        if (dispatchIdx < 0) return -1;
        // bind the operator (+, %, get, set, ...) under its name as an
        // interned quote key, same as builtins
        this.dictBindName(state, dispatchIdx, name);
        return dispatchIdx;
    }

    // Set the dispatch object's user-type range [lo, hi] (inclusive). While
    // the range is enabled, an operand whose usertype falls within it
    // presents as that user type (tagged) for matching; otherwise the base
    // type is used. Calling with lo > hi disables user-type matching for
    // this table (the default). Returns dispatchIdx so calls compose.
    setDispatchUsertypeRange(state, dispatchIdx, lo, hi) {
        if (dispatchIdx < 0 || OBJ(state, dispatchIdx).type !== C.TYPE_DISPATCH)
            return -1;

        const loIdx = this.heap.allocInt(lo);
        const hiIdx = this.heap.allocInt(hi);
        if (loIdx < 0 || hiIdx < 0) {
            process.stderr.write('Error: Failed to allocate user-type range\n');
            return -1;
        }

        this.dictSetValue(state, dispatchIdx, 'ut_lo', loIdx);
        this.dictSetValue(state, dispatchIdx, 'ut_hi', hiIdx);
        return dispatchIdx;
    }

    // Match the stack against the dispatch object's rules; returns the index
    // of the matching rule, -1 for no match, or DISPATCH_UNDERFLOW when the
    // stack is too shallow for every rule. Each argument's type list is an OR;
    // all arguments must match. Comparison uses the effective type (usertype
    // when set, else type).
    dispatchMatchRule(state, dispatchIdx) {
        if (dispatchIdx < 0 || OBJ(state, dispatchIdx).type !== C.TYPE_DISPATCH) return -1;

        const stack = state.dataStack;
        const rulesIdx = this.dictGetValue(state, dispatchIdx, 'rules');
        if (rulesIdx < 0) return -1;

        const rla = OBJ(state, rulesIdx).data.arrayData;

        // Underflow is its own diagnosis, not a type mismatch: when the stack
        // holds fewer items than the SHALLOWEST rule needs, no rule could ever
        // have matched, so saying "type mismatch" would blame the operands the
        // line never got around to speaking. The deepest arity is tracked so a
        // multi-rule operator (+ is numeric, then concat) still matches on the
        // rules that fit; only a stack too shallow for ALL of them reports.
        let shallowest = -1;
        for (let i = 0; i < rla.arrayCount; i++) {
            const ruleIdx = rla.indicesPtr[i];
            if (OBJ(state, ruleIdx).type !== C.TYPE_DICT) continue;
            const mla = OBJ(state, this.dictGetValue(state, ruleIdx, 'matches'))
                .data.arrayData;
            if (shallowest < 0 || mla.arrayCount < shallowest) shallowest = mla.arrayCount;
        }
        // A stack too shallow for every rule is underflow, and the caller
        // reports it by name (resolveAndExecute knows the word; this method
        // does not).
        if (shallowest >= 0 && stack.top < shallowest) return C.DISPATCH_UNDERFLOW;

        // Read the table's user-type range once. Enabled when lo <= hi; when
        // disabled (the default), operands present their base type and user
        // types are ignored entirely. Threaded into the matcher so a rule can
        // match an in-range user type (tagged) or USERTYPE_ANY.
        const utLoIdx = this.dictGetValue(state, dispatchIdx, 'ut_lo');
        const utHiIdx = this.dictGetValue(state, dispatchIdx, 'ut_hi');
        let utEnabled = 0;
        let utLo = 0, utHi = 0;
        if (utLoIdx >= 0 && utHiIdx >= 0 &&
            OBJ(state, utLoIdx).type === C.TYPE_INT && OBJ(state, utHiIdx).type === C.TYPE_INT) {
            utLo = Number(OBJ(state, utLoIdx).data.intVal);
            utHi = Number(OBJ(state, utHiIdx).data.intVal);
            utEnabled = (utLo <= utHi) ? 1 : 0;
        }
        return this.matchRuleByTypes(state, rla, utEnabled, utLo, utHi);
    }

    // First rule whose per-argument type lists all match the effective types
    // on the stack. Rules needing more than the stack holds are skipped: with
    // the underflow case already handled above, a skip here means the operand
    // TYPES are wrong, which is the mismatch the caller reports.
    matchRuleByTypes(state, rla, utEnabled, utLo, utHi) {
        const stack = state.dataStack;
        for (let ruleIndex = 0; ruleIndex < rla.arrayCount; ruleIndex++) {
            const ruleIdx = rla.indicesPtr[ruleIndex];
            if (OBJ(state, ruleIdx).type !== C.TYPE_DICT) continue;

            const matchesIdx = this.dictGetValue(state, ruleIdx, 'matches');
            const handlerIdx = this.dictGetValue(state, ruleIdx, 'handler');
            if (matchesIdx < 0 || handlerIdx < 0) continue;

            const mla = OBJ(state, matchesIdx).data.arrayData;
            const argCount = mla.arrayCount;
            if (stack.top < argCount) continue;

            let typesMatch = 1;
            for (let arg = 0; arg < argCount; arg++) {
                const typesIdx = mla.indicesPtr[arg];
                const stackPos = stack.top - 1 - arg;
                const itemIdx = stack.items[stackPos];
                const item = OBJ(state, itemIdx);

                // Determine the operand's effective type for matching. When
                // the table honors user types and the operand carries one
                // within the range, it presents as that (tagged) user type;
                // otherwise the base type is used. The range is read once per
                // operand from the dispatch object this rule belongs to.
                let itemType;
                const ut = item.usertype;
                if (utEnabled && ut !== 0 && ut >= utLo && ut <= utHi)
                    itemType = ut | C.USER_TYPE_BIT;
                else
                    itemType = item.type;

                let typeMatch = 0;
                const tla = OBJ(state, typesIdx).data.arrayData;
                for (let t = 0; t < tla.arrayCount; t++) {
                    const code = tla.indicesPtr[t];
                    if (code === C.TYPE_ANY || code === itemType) {
                        typeMatch = 1;
                        break;
                    }
                    // USERTYPE_ANY (stored as int -1 via uint32 wrap) matches
                    // when the table's user-type range is enabled and this
                    // operand carries an in-range user type, regardless of the
                    // specific code.
                    if (code === -1 && utEnabled && ut !== 0 &&
                        ut >= utLo && ut <= utHi) {
                        typeMatch = 1;
                        break;
                    }
                }

                if (!typeMatch) {
                    typesMatch = 0;
                    break;
                }
            }

            if (typesMatch) {
                return ruleIndex;
            }
        }

        return -1;
    }

    // Call the handler of the rule at ruleIndex within the dispatch object.
    // TYPE_FUNC handlers are invoked directly; TYPE_CODE handlers are exec'd.
    dispatchCallRule(state, name, dispatchIdx, ruleIndex) {
        const rulesIdx = this.dictGetValue(state, dispatchIdx, 'rules');
        if (rulesIdx < 0 || ruleIndex < 0 ||
            ruleIndex >= OBJ(state, rulesIdx).data.arrayData.arrayCount) {
            process.stderr.write(`Error: Dispatch rule not found for '${name}'\n`);
            return;
        }

        const ruleIdx = OBJ(state, rulesIdx).data.arrayData.indicesPtr[ruleIndex];
        const handlerIdx = this.dictGetValue(state, ruleIdx, 'handler');
        if (handlerIdx < 0) {
            process.stderr.write(`Error: Dispatch rule for '${name}' has no handler\n`);
            return;
        }

        const handler = OBJ(state, handlerIdx);
        if (handler.type === C.TYPE_FUNC) {
            handler.data.funcData.handler(state, name);
        } else if (handler.type === C.TYPE_CODE) {
            state.dataStack.push(handlerIdx);
            require('./exec').execHandler(state, name);
        } else {
            process.stderr.write(`Error: Dispatch handler for '${name}' is not executable\n`);
        }
    }
}

// array_grow from dict_scope.c (used by storeValue); array_utils.js keeps the
// richer growth helpers.
function arrayGrow(obj, minCapacity) {
    if (obj.type !== C.TYPE_ARRAY && obj.type !== C.TYPE_DICT && obj.type !== C.TYPE_CODE) return;
    const ad = obj.data.arrayData;
    let newCapacity = ad.capacity * 2;
    if (newCapacity < minCapacity) newCapacity = minCapacity;
    ad.indicesPtr.length = newCapacity;
    ad.capacity = newCapacity;
}

module.exports = { VM, VMState, newCallFrame, OBJ, arrayGrow, cAtoll };

    window.Pal['vm'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
