/* palice/host.js - Phase 0 read-only bridge: boots the Palice kernel inside
   the page and exposes it for validation (window.PalHost). Nothing here
   touches engine.js, the PocketRPN stack, or the LCD - the kernel runs on its
   own dataStack until merge-plan Phase 1 unifies them. Loads after every
   other palice file; defines no kernel behavior of its own. */
'use strict';

(function () {
    const Pal = window.Pal;

    // Port of main.js's vmBoot(): the startup control words, then a blank
    // working dictionary with the floor locked below it so top-level stores
    // never land in the root. main.js itself (REPL, fs, readline) is not
    // ported - the PWA has no REPL; the entry line is host-driven.
    //
    // PocketRPN's constant library rides the same boot (Phase 5a, owner
    // decision): the kernel's startup sequence already runs
    // execute_tokens(STARTUP_CODE, state), and a loop over the engine's
    // constant list feeds "<value> @<name> store" so each constant becomes a
    // quoted name bound to its Decimal in the blank working dictionary. A bare
    // word and its @quote intern to the same symbol id, so 'pi' and '@pi'
    // both resolve. The values are the engine's Decimals at full precision,
    // stored as TYPE_DECIMAL slots (the exact-text literal path), so a
    // 40-digit constant survives intact.
    function bootConstants(state) {
        const engine = (typeof RPN !== 'undefined' && RPN.Engine) ? RPN.Engine : null;
        if (!engine || !engine.constantIds) return;
        const C = Pal.constants;
        // Bind one name to a constant's exact-text value. A name the kernel
        // already binds to a CALLABLE - a function, verb, operator or dispatch
        // object - is left alone: functions win over constants, the precedence
        // the engine's own tokenizer uses. 'gamma' is the collision this guards
        // against: the factorial function is bound under the ASCII 'gamma', so
        // the constant's ASCII id is skipped and only its glyph γ binds - the
        // function stays, the constant stays reachable by its symbol.
        const bind = (name, text) => {
            const existing = state.vm.resolveName(state, name);
            if (existing >= 0) {
                const o = state.vm.heap.obj(existing);
                if (o && (o.type === C.TYPE_FUNC || o.type === C.TYPE_DISPATCH)) return;
            }
            // The literal path reads the exact text into a TYPE_DECIMAL slot;
            // '@name store' files it under the interned name. A name the parser
            // cannot read is skipped rather than booting broken.
            Pal.parser.executeTokens(text + ' @' + name + ' store', state);
        };
        for (const id of engine.constantIds()) {
            const text = engine.constantText(id);
            if (text === undefined) continue;
            // The SYMBOL is what the keypad files (the pi key inserts π) and
            // what the engine resolves, so it binds first and is the essential
            // one. The ASCII id binds too as a script convenience (pi, c_light)
            // unless it collides with a function or verb.
            const sym = engine.constSymbol ? engine.constSymbol(id) : null;
            if (sym) bind(sym, text);
            if (sym !== id) bind(id, text);
        }
    }

    function vmBoot(state) {
        // The startup control words (@int? @while @ifelse ...) bind into the
        // root dict (pos0) while it is the current one. The floor is raised to
        // protect root during startup, but pos1 (the calculator's mutable dict)
        // is NOT pushed here: the bridge's calculator built-ins must register
        // into root (pos0) while it is current, and that only happens later,
        // from app.js, once the engine exists. setupScriptDicts() pushes pos1,
        // raises the floor above it, and binds the constants - see below.
        state.dictMinDepth = state.dictStack.top;   // protect root[0] during STARTUP
        Pal.parser.executeTokens(Pal.boot.STARTUP_CODE, state);
    }

    // Set up the three-owner dictionary layout (merge plan 6.2), called from
    // app.js AFTER the bridge has installed its calculator built-ins into the
    // root (pos0):
    //   pos0  root          - stable built-ins (Palice native + the bridge's
    //                         calculator ops + the startup control words)
    //   pos1  calculator    - MUTABLE: the constants and the FSTO user functions
    //                         (bound at store time, removed at delete time)
    //   (floor above pos1)  - dictMinDepth, so dictPop never drops below pos1
    //   pos2  blank user    - pushed fresh per CMD line by scriptRun, popped after
    // Idempotent: re-running re-binds the constants (store overwrites) and
    // re-raises the floor, so a precision change can re-copy the constants.
    function setupScriptDicts() {
        const state = mainState();
        const vm = state.vm;
        // Push pos1 (the calculator's mutable dict) above the root, and raise
        // the floor above it so dictPop can never drop below pos1.
        vm.dictSetCurrent(state, vm.heap.allocDict());
        state.dictMinDepth = state.dictStack.top;
        // Bind the constant library into pos1 (now the current dict).
        bootConstants(state);
        // Bind every user function restored from persistent storage into pos1,
        // then install the change hook so later FSTO stores/deletes keep pos1 in
        // step (bind-at-store-time, merge plan 6.2). The engine stays ignorant
        // of the kernel; the hook owns the dict sync.
        bindAllUserFunctions();
        const engine = (typeof RPN !== 'undefined' && RPN.Engine) ? RPN.Engine : null;
        if (engine && engine.setUfnChangeHook) {
            engine.setUfnChangeHook((name, body) => { bindUserFunction(name, body); });
        }
        // A precision change rebuilds the engine's CONST_VALS cache, but pos1
        // holds INDEPENDENT Decimals parsed from text at the old precision -
        // stale until re-copied. The hook re-binds the constants into pos1 (the
        // current dict at rest is pos1, below the per-entry scope) so the script
        // dialect always reads constants at the live precision.
        if (engine && engine.setPrecisionChangeHook) {
            engine.setPrecisionChangeHook(() => { bootConstants(mainState()); });
        }
        // A stored function's body is Palice source saved from CMD, so it runs
        // through the kernel's executor - the SAME one the CMD line uses - not
        // the engine's cmdRun, which rejects @name and { } as unknown tokens.
        // Installed here so the Functions-menu / RPN / ALG call paths (ufnRunBody)
        // and the CMD line share one executor. The mode-frame / depth / undo
        // discipline stays in ufnRunBody; only the inner runner swaps.
        if (engine && engine.setBodyRunner) {
            engine.setBodyRunner((body) => scriptRun(body));
        }
    }

    // Bind PocketRPN's constant library into the script dialect. Idempotent:
    // a second call re-stores the same names (the store overwrites), so it is
    // safe to call after a precision change rebuilds the constants too.
    function bootLibrary() {
        bootConstants(mainState());
    }

    function createVM() {
        const vm = new Pal.vm.VM();
        const state = vm.initState(null);
        Pal.register.registerAllHandlers(state);
        vmBoot(state);
        return { vm: vm, state: state };
    }

    // Run one line of Palice source against a VM (validation helper; the
    // LCD keypad path arrives in Phase 1).
    function runLine(state, line) {
        Pal.parser.executeTokens(line, state);
    }

    // Render the top of the kernel's data stack as text (read-only; the LCD
    // renderer is Phase 1). Ints print exactly (BigInt); floats as JS numbers.
    // The label for a NON-Decimal heap object - the type tags the LCD paints
    // when a script leaves a code block, array, dict or quote on the stack.
    // Shared by stackTopText and the EngineStack facade's slotText.
    function heapObjectLabel(heap, idx, type) {
        const C = Pal.constants;
        switch (type) {
            case C.TYPE_STRING: { const o = heap.obj(idx); return '"' + (o && o.data ? o.data.strVal : '') + '"'; }
            case C.TYPE_CODE: return '<code @' + idx + '>';
            case C.TYPE_ARRAY: return '<array @' + idx + '>';
            case C.TYPE_DICT: return '<dict @' + idx + '>';
            case C.TYPE_QUOTE: return '@' + Pal.heap.heapName(heap.vm, idx);
            case C.TYPE_LABEL: return '<label @' + idx + '>';
            case C.TYPE_INT: { const o = heap.obj(idx); return o && o.data ? o.data.intVal.toString() : '<int @' + idx + '>'; }
            case C.TYPE_FLOAT: { const o = heap.obj(idx); return o && o.data ? String(o.data.floatVal) : '<float @' + idx + '>'; }
            default: return '<type ' + type + ' @' + idx + '>';
        }
    }

    function stackTopText(state) {
        if (state.dataStack.top === 0) return '<empty>';
        const idx = state.dataStack.items[state.dataStack.top - 1];
        const o = state.vm.heap.obj(idx);
        if (o && o.data && o.data.decVal !== undefined) {
            // A Decimal: the engine formats it; the host has no Decimal here,
            // so fall back to its stored text.
            return String(o.data.decVal);
        }
        return heapObjectLabel(state.vm.heap, idx, o ? o.type : Pal.constants.TYPE_NONE);
    }

    // The one VM the host drives (merge plan section 3): its dataStack IS the
    // calculator's stack. Created on first use, reused thereafter.
    let _main = null;
    function mainState() {
        if (!_main) _main = createVM();
        return _main.state;
    }

    // The engine's register stack, re-hosted over a Palice dataStack (merge
    // plan sections 3 and 5). Decimals live in TYPE_DECIMAL heap slots, so the
    // calculator and the scripting engine share ONE stack with heap-backed
    // identity. The facade speaks the array surface engine.js uses; the Proxy
    // below adds bracket access (STACK[i] read/write, STACK.length = 0) so no
    // call site in engine.js changes shape. Palice Stack.pop leaves stale tail
    // entries above `top`, so every walk here is bounded by top, never by
    // items.length; splice tracks the top delta instead of resyncing to length.
    class EngineStack {
        constructor(state) {
            this._st = state.dataStack;
            this._heap = state.vm.heap;
        }
        _dec(idx) {
            const o = this._heap.obj(idx);
            if (o && o.data && o.data.decVal !== undefined) {
                // A TYPE_DECIMAL slot. When the value carries a user type (a
                // word tag, an IP tag - Phase 4), expose it to the display path
                // as a non-enumerable __ut property on the Decimal itself: the
                // formatter decides width/base from it, and no call signature
                // changes (fmtDisplay only ever receives the Decimal). The
                // property is non-enumerable so it never appears in Object.keys,
                // and arithmetic returns NEW Decimals that start untagged - a
                // computed result never inherits an operand's tag, which is the
                // correct semantics (the tag belongs to the stored value).
                const dec = o.data.decVal;
                const ut = o.usertype;
                if (ut) {
                    try {
                        Object.defineProperty(dec, '__ut', {
                            value: ut, enumerable: false, configurable: true, writable: true,
                        });
                    } catch (e) { /* a frozen Decimal: the tag is simply absent */ }
                }
                return dec;
            }
            // A non-Decimal heap object (a code block, array, dict, quote, the
            // kernel's native int/float/string): the numeric pipeline cannot
            // hold it, so hand the display layer a marker that carries the
            // object's heap index and type. The engine's formatters render the
            // marker as a type label; arithmetic that meets one refuses (the
            // bridge's coerce() already turns it into a 'needs numbers' error).
            if (!o) return undefined;
            return { __heapObj: true, idx, type: o.type };
        }
        // The display text for a slot: the Decimal's own formatting when it is
        // one, else the heap object's type label. Used by the selftest reader
        // and any host that wants a row's text without the LCD's markup.
        slotText(idx) {
            const v = this._dec(idx);
            if (v === undefined) return '';
            if (v && v.__heapObj) return heapObjectLabel(this._heap, v.idx, v.type);
            return String(v);
        }
        get length() { return this._st.top; }
        set length(n) {
            n = Math.max(0, n | 0);
            this._st.items.length = n;
            this._st.top = n;
        }
        push(v) {
            const idx = this._heap.allocDecimal(v);
            // A Decimal carrying a user type (__ut - a stamped word/IP tag) keeps it
            // across the push: the heap slot's usertype is the single source of truth
            // the kernel's word rules read, and allocDecimal zeroes it. Without this,
            // an undo/redo that re-pushes a tagged value would leave the display
            // showing the tag (it reads __ut off the Decimal) while scripts saw none
            // (they read the slot). Arithmetic returns fresh untagged Decimals, so a
            // pushed Decimal with __ut always intends to carry it.
            if (v && v.__ut) this._heap.obj(idx).usertype = v.__ut;
            this._st.push(idx);
            return this._st.top;
        }
        pop() {
            if (this._st.top === 0) return undefined;
            return this._dec(this._st.pop());
        }
        shift() {
            if (this._st.top === 0) return undefined;
            const idx = this._st.items.shift();
            this._st.top--;
            return this._dec(idx);
        }
        unshift(v) {
            this._st.items.unshift(this._heap.allocDecimal(v));
            this._st.top++;
        }
        peekAt(i) {
            const j = i < 0 ? this._st.top + i : i;
            if (j < 0 || j >= this._st.top) return undefined;
            return this._dec(this._st.items[j]);
        }
        setAt(i, v) {
            const j = i < 0 ? this._st.top + i : i;
            if (j < 0 || j >= this._st.top) return;
            this._st.items[j] = this._heap.allocDecimal(v);
        }
        slice(a, b) {
            const out = [];
            const n = this._st.top;
            const s = a === undefined ? 0 : (a < 0 ? Math.max(0, n + a) : Math.min(a, n));
            const e = b === undefined ? n : (b < 0 ? Math.max(0, n + b) : Math.min(b, n));
            for (let i = s; i < e; i++) out.push(this._dec(this._st.items[i]));
            return out;
        }
        map(fn) {
            const out = [];
            for (let i = 0; i < this._st.top; i++) {
                out.push(fn(this._dec(this._st.items[i]), i));
            }
            return out;
        }
        splice(start, deleteCount, ...items) {
            const arr = this._st.items;
            const n = this._st.top;
            const s = start < 0 ? Math.max(0, n + start) : Math.min(start, n);
            const del = (deleteCount === undefined) ? n - s
                : Math.max(0, Math.min(deleteCount, n - s));
            const removed = [];
            for (let i = 0; i < del; i++) removed.push(this._dec(arr[s + i]));
            const fresh = items.map((v) => this._heap.allocDecimal(v));
            arr.splice(s, del, ...fresh);
            this._st.top += fresh.length - del;   // never resync to arr.length:
                                                  // the stale tail stays stale
            return removed;
        }
    }

    function makeEngineStack(state) {
        const target = new EngineStack(state);
        return new Proxy(target, {
            get(t, key) {
                if (typeof key !== 'string') return t[key];
                const v = t[key];
                if (typeof v === 'function') return v.bind(t);
                const i = Number(key);
                if (key !== '' && !Number.isNaN(i)) return t.peekAt(i);
                return v;                        // 'length' and internals
            },
            set(t, key, value) {
                if (key === 'length') { t.length = value; return true; }
                const i = Number(key);
                if (typeof key === 'string' && key !== '' && !Number.isNaN(i)) {
                    t.setAt(i, value);
                    return true;
                }
                t[key] = value;
                return true;
            },
        });
    }

    // --- host roots -------------------------------------------------------
    // The host holds heap indices outside the kernel's stacks - a register's
    // value, a stored procedure's code object, an undo snapshot. The GC marks
    // them (heap.gcMarkHostRoots), so they survive a collection instead of being
    // swept and their slot reused. hold()/release() own membership; the caller
    // decides what a "hold" is (a register store, a stored body, a snapshot).
    // hold() returns the index unchanged so it reads inline.
    function hold(idx) {
        if (idx >= 0) mainState().vm.heap.addHostRoot(idx);
        return idx;
    }
    function release(idx) {
        if (idx >= 0) mainState().vm.heap.removeHostRoot(idx);
        return idx;
    }

    // --- the script runner (merge plan Phase 5a) ----------------------------
    // One line of script text through the KERNEL's executor (executeTokens),
    // atomic the way cmdRun is: the stack and Lst X are snapshotted first, and
    // a refusal rolls them back exactly. The kernel reports errors by writing to
    // process.stderr (the shim routes it to Pal.io.sink), never by throwing, so
    // the capture here swaps in a sink that records the first error and stops
    // the line - matching cmdRun's "first refusal wins, position parked" shape.
    //
    // Returns { ok: true } or { ok: false, error, pos }. `pos` is the source
    // offset of the token that failed when the kernel can name one, else 0: the
    // entry line parks the cursor on it. The engine's own stack snapshot surface
    // (snapshotNow/restoreSnapshot) is used so the rollback goes through the one
    // path the rest of the machine uses - no second notion of "the stack".
    // Bind ONE user function into the calculator's mutable dict (pos1) as a
    // TYPE_CODE object, so a script resolves it as a first-class Palice name.
    // The body is bare token text; wrapping it in { } and running it through the
    // parser leaves a code object on the stack (the addDispatchProcedureRule
    // trick). The code object is popped after binding - the dict holds the index,
    // the stack must be exactly as it was found. body === null removes the name
    // (a deleted function). This is BIND-AT-STORE-TIME (merge plan 6.2): the
    // engine's ufnSet/ufnDelete fire the host hook (setUfnChangeHook), which calls
    // this, so the dict is the single source of truth for FSTO and no per-entry
    // re-bind is needed. Returns true when the dict was updated.
    function bindUserFunction(name, body) {
        const state = mainState();
        const vm = state.vm;
        const calcDictIdx = state.dictStack.items[state.dictMinDepth - 1];
        if (body === null || body === undefined) {
            return vm.dictUnbindSym(state, calcDictIdx, name);
        }
        const stackBefore = state.dataStack.top;
        let ok = true;
        try {
            // The newline before the wrap's '}' is structural: a body whose
            // last line carries a '#' comment would otherwise swallow the
            // closing brace (a comment runs to the end of its line, and the
            // end of input is a line too).
            Pal.parser.executeTokens('{ ' + body + '\n}', state);
        } catch (e) { ok = false; }
        // The body is wrapped in '{ ... }', but a body that itself carries an
        // unbalanced brace leaves the construction latch raised; clear the
        // transient flags so a bad store cannot poison the next entry.
        resetTransientState(state);
        if (ok && state.dataStack.top === stackBefore + 1) {
            const codeIdx = state.dataStack.items[stackBefore];
            vm.dictBindSym(state, calcDictIdx, name, codeIdx);
            // Pop the code object: dictBindSym stored the index, but the object
            // is still ON the stack. Leaving it would corrupt the caller's operand
            // order. The binding holds the index; the stack is left as found.
            state.dataStack.top = stackBefore;
            return true;
        }
        // a body that left the wrong number of objects: restore the stack
        state.dataStack.top = stackBefore;
        return false;
    }

    // Bind every existing user function into pos1 (used at setup, after the
    // engine is loaded, so functions restored from persistent storage are
    // visible). Bind-at-store-time handles later changes via the hook.
    function bindAllUserFunctions() {
        const engine = (typeof RPN !== 'undefined' && RPN.Engine) ? RPN.Engine : null;
        if (!engine || !engine.ufnEntries) return 0;
        let n = 0;
        for (const [name, body] of engine.ufnEntries()) {
            if (bindUserFunction(name, body)) n++;
        }
        return n;
    }

    // Stamp the TOP stack value with a user-type code (the arrow carousel's
    // "Typed" state). The engine's push has already allocated the value's heap
    // slot; setting the slot's usertype here is the single source of truth - the
    // EngineStack facade reads it into the Decimal's __ut for the display, and
    // the kernel's settype/type/word rules read it for scripts. Returns true when
    // a value was stamped, false on an empty stack. The code is an in-code word
    // type (Eng.wordTypeEncode); 0 or a negative code clears the stamp.
    function stampTopType(code) {
        const state = mainState();
        if (state.dataStack.top === 0) return false;
        const idx = state.dataStack.items[state.dataStack.top - 1];
        const o = state.vm.heap.obj(idx);
        if (!o) return false;
        o.usertype = (code && code > 0) ? code : 0;
        return true;
    }

    // Reset the interpreter's transient execution state so no flag leaks from one
    // run into the next. The kernel is a line-at-a-time REPL: a construction left
    // open ('{' without its '}') stays open for the following line, and the exec
    // trampoline leaves its frame counter and status flags set. Each CMD entry and
    // each user-function run here is its own program, so every run clears the latch
    // and the counters on the way out - an unbalanced block's start marker on the
    // data stack is undone by the caller's rollback, and the flags are cleared here
    // so the next entry starts cold either way. The dictionary stack is the caller's
    // to release (it pops to the floor); this covers the rest.
    function resetTransientState(state) {
        state.vm.constructionMode = 0;
        state.isYield = 0;
        state.runstat = 0;
        state.r = 0;
        state.loopcount = 0;
        state.callStack.reset();
    }

    function scriptRun(line) {
        const engine = (typeof RPN !== 'undefined' && RPN.Engine) ? RPN.Engine : null;
        const state = mainState();
        if (!engine) return { ok: false, error: 'Engine unavailable', pos: 0 };
        const before = engine.snapshotNow();
        // Phase 6.2: each entry runs in a CLEAN dictionary scope. The calculator
        // owns pos1 below the floor (the constants and the FSTO user functions,
        // bound at store time by the engine's change hook); the Palice
        // interpreter owns the root (pos0). A fresh blank dict (pos2) is pushed
        // above the floor for this entry, user code stores into it and above, and
        // it is popped after - so a `@x store` here never leaks into the next
        // entry, and the entry is idempotent. The STACK (and the heap it lives in)
        // is shared and persists: the entry operates on the stack the user sees.
        // The FSTO functions are NOT re-bound per entry any more - the dict is
        // the single source of truth, kept in step by setUfnChangeHook.
        const vm = state.vm;
        // Push the per-entry blank dict above the floor.
        const entryDict = vm.heap.allocDict();
        vm.dictSetCurrent(state, entryDict);
        // Capture the kernel's first error. The shim pushes to io.output and
        // calls io.sink; we install a sink that records, then restore the old
        // one so nothing else that runs later is affected.
        const io = window.Pal && window.Pal.io;
        const prevSink = io ? io.sink : null;
        let firstErr = null;
        if (io) io.sink = (text, isErr) => {
            if (isErr && firstErr === null) firstErr = String(text).trim();
        };
        let threw = null;
        try {
            Pal.parser.executeTokens(line, state);
            // An unbalanced construction: the line opened a code or array block
            // ('{' or '[') it never closed. The kernel is a line-at-a-time REPL,
            // so it leaves the construction open for the next line - but each CMD
            // entry here is its own program, and the next entry must not inherit
            // a half-built block. The open construction also left its start
            // marker (-1 / -2) and any partial values on the data stack, which
            // the display cannot render; treating it as an error rolls the whole
            // entry back (restoreSnapshot below) so neither the marker nor the
            // leaked flag survives into the next line.
            if (!threw && vm.constructionMode > 0) {
                firstErr = firstErr || 'Error: unbalanced block - missing } or ]';
            }
        } catch (e) {
            threw = e;   // the kernel should not throw, but never let one escape
        } finally {
            if (io) io.sink = prevSink;
            // Pop the per-entry dict back to the floor, whatever happened. The
            // stack is NOT touched here - scriptRun's caller owns the rollback
            // (restoreSnapshot on failure); the dict scope is always released.
            while (state.dictStack.top > state.dictMinDepth) vm.dictPop(state);
            // Clear the interpreter's transient flags (the construction latch and
            // the exec counters) so nothing leaks into the next entry.
            resetTransientState(state);
        }
        if (threw) {
            engine.restoreSnapshot(before);
            return { ok: false, error: String(threw && threw.message || threw), pos: 0 };
        }
        if (firstErr) {
            engine.restoreSnapshot(before);
            return { ok: false, error: firstErr, pos: 0 };
        }
        return { ok: true };
    }

    window.PalHost = { createVM, runLine, stackTopText, vmBoot, mainState,
                       makeEngineStack, EngineStack, hold, release, scriptRun,
                       stampTopType,
                       bootLibrary, setupScriptDicts, bindUserFunction,
                       bindAllUserFunctions, heapObjectLabel };
})();
