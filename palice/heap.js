/* palice/heap.js - browser form of palice/js/src/heap.js
   (port of heap_gc.c).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const { message } = require('./messages');

class HeapObject {
    constructor() {
        this.type = C.TYPE_NONE;
        this.usertype = 0;
        this.data = {};
        this.isFree = 0;
        this.isMarked = 0;
        // Lambda-conversion cache (meaningful on TYPE_ARRAY only). When the
        // exec engine converts a nested code block -- an array of instruction
        // indices followed by the "lambda" label -- into a code object, the
        // resulting code object is remembered here so a later conversion of
        // the *same, unmodified* array can reuse it instead of allocating a
        // fresh code object. lamDict/lamPd record what the conversion
        // captured: the dictionary `parentdict` resolved to (lamDict), and
        // whether any parentdict label was present at all (lamPd). A cache
        // hit requires the cached object to still be live code of the same
        // length, the array elements to compare equal (a parentdict label
        // matches when the cached code captured it to lamDict), and -- when
        // parentdict was captured -- the dictionary stack top to still be
        // lamDict. lamCode is reset to -1 whenever the slot is (re)allocated.
        this.lamCode = -1;
        this.lamDict = -1;
        this.lamPd = 0;
    }
}

// heap_name() from vm.h: display name for a name-carrying heap object.
// TYPE_STRING carries its text directly; TYPE_LABEL/TYPE_QUOTE carry an
// interned symbol id whose text lives in the VM's symbol table.
function heapName(vm, objIdx) {
    const o = vm.heap.obj(objIdx);
    if (!o) return null;
    if (o.type === C.TYPE_STRING) return o.data.strVal;
    if (o.type === C.TYPE_LABEL || o.type === C.TYPE_QUOTE)
        return vm.syms.name(Number(o.data.intVal));
    return null;
}

// C's atoll/atof are lenient: parse a leading number, ignore trailing junk,
// yield 0 if nothing parses. JS throws on bad BigInt()/parses oddly, so we
// reproduce C semantics here.
function cAtoll(str) {
    const m = /^\s*[+-]?\d+/.exec(str);
    return m ? BigInt(m[0].trim()) : 0n;
}

function cAtof(str) {
    // parseFloat("1.2.3") === 1.2 matches C's atof; parseFloat ignores junk too.
    const v = parseFloat(str);
    return Number.isNaN(v) ? 0.0 : v;
}

// Build a Decimal from a plain JS number/bigint/string. The kernel's own words
// (counts, type codes, boolean answers, byte values) used to allocate a native
// TYPE_INT/TYPE_FLOAT; the calculator wants every number to be a Decimal, so
// these helpers construct the Decimal a kernel word should push. window.Decimal
// is installed by decimal.min.js ahead of every handler, so it is always present
// at call time. Falls back to 0 only if Decimal is somehow absent (never in the
// browser, where this runs).
function dec(v) {
    if (typeof window !== 'undefined' && window.Decimal) return new window.Decimal(v);
    return { decVal: 0 };   // unreachable in practice; keeps the type honest
}

class Heap {
    constructor(vm) {
        this.vm = vm;
        this.globalHeap = new Array(C.HEAP_INITIAL_CAPACITY).fill(null);
        this.heapCapacity = C.HEAP_INITIAL_CAPACITY;
        this.heapCount = 0;
        // Number of non-free slots, maintained incrementally (findFreeSlot
        // bumps it when it hands out a slot, gcSweepUnmarked decrements it
        // per freed object) so the GC water-mark check is O(1).
        this.heapUsed = 0;
        // Head of the singly-linked free list threaded through free slots
        // via data.freeNext (-1 for none). O(1) allocation; the list is
        // rebuilt by the sweeper.
        this.freeHead = -1;
        // Heap indices the host holds outside every state's stacks (registers,
        // stored procedures, undo snapshots). The GC marks these as roots; the
        // host owns membership via addHostRoot/removeHostRoot (see host.js).
        this.hostRoots = new Set();
    }

    findFreeSlot() {
        // Fast path: pop a slot off the free list (O(1)). The next-pointer
        // lives in the free slot's data.freeNext; callers overwrite the data
        // right after, so this is safe.
        if (this.freeHead >= 0) {
            const idx = this.freeHead;
            const o = this.globalHeap[idx];
            this.freeHead = o.data.freeNext;
            o.isFree = 0;
            o.isMarked = 0;
            o.lamCode = -1;
            this.heapUsed++;
            return idx;
        }
        if (this.heapCount >= this.heapCapacity) {
            if (this.growHeap(this.heapCapacity + 1) < 0) return -1;
        }
        const idx = this.heapCount++;
        const obj = new HeapObject();
        obj.type = C.TYPE_INT;
        obj.isFree = 0;
        obj.isMarked = 0;
        this.globalHeap[idx] = obj;
        this.heapUsed++;
        return idx;
    }

    growHeap(minCapacity) {
        let newCapacity = this.heapCapacity * C.HEAP_GROW_FACTOR;
        if (newCapacity < minCapacity) newCapacity = minCapacity;
        // JS arrays grow implicitly; we only track the bookkeeping value.
        this.heapCapacity = newCapacity;
        console.log(`Heap grown to ${this.heapCapacity} slots`);
        return 0;
    }

    obj(index) {
        return this.globalHeap[index];
    }

    // --- allocators (port of alloc_* in heap_gc.c) ---

    allocInt(val) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_INT;
        // C's long long is 64-bit with wrapping arithmetic; emulate with asIntN
        o.data = { intVal: BigInt.asIntN(64, typeof val === 'bigint' ? val : BigInt(Math.trunc(val))) };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocFloat(val) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_FLOAT;
        o.data = { floatVal: val };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocString(str) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_STRING;
        o.data = { strVal: String(str) };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    // TYPE_DECIMAL (merge plan section 3): the host's Decimal, stored as-is.
    // usertype is reset explicitly - a recycled slot must never carry a stale
    // tag into the host's numeric type.
    allocDecimal(val) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_DECIMAL;
        o.data = { decVal: val };
        o.usertype = 0;
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocLabel(name) {
        const index = this.findFreeSlot();
        // a label heap slot may have been recycled from a swept label that a
        // resolve cache still names; invalidate all such caches
        this.vm.resolveGen++;
        // Labels carry the interned symbol id, not a string: the name lives
        // in the VM's symbol table, and data.intVal holds the id.
        const sym = this.vm.syms.intern(String(name));
        const o = this.globalHeap[index];
        o.type = C.TYPE_LABEL;
        o.data = { intVal: BigInt(sym) };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocQuote(name) {
        const index = this.findFreeSlot();
        // Quotes carry the interned symbol id, exactly like labels: @foo and
        // foo intern to the SAME id, so a quote and a label for the same
        // name are interchangeable by symbol.
        const sym = this.vm.syms.intern(String(name));
        const o = this.globalHeap[index];
        o.type = C.TYPE_QUOTE;
        o.data = { intVal: BigInt(sym) };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocFunc(handler, name, argc) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_FUNC;
        // dispatch-rule handlers are allocated with a NULL name in C
        o.data = { funcData: { handler, name: name === null || name === undefined ? '' : name, argc } };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocDict() {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_DICT;
        o.data = { arrayData: { indicesPtr: [], capacity: C.INITIAL_ARRAY_CAPACITY, arrayCount: 0 } };
        o.usertype = 0;
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocArray(count) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_ARRAY;
        let cap = count < C.INITIAL_ARRAY_CAPACITY ? C.INITIAL_ARRAY_CAPACITY : count;
        o.data = { arrayData: { indicesPtr: new Array(cap), capacity: cap, arrayCount: 0 } };
        o.usertype = 0;
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocCode(count) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_CODE;
        let cap = count < C.INITIAL_ARRAY_CAPACITY ? C.INITIAL_ARRAY_CAPACITY : count;
        // code objects default to the "_procedure" boundary label; -1 means
        // "use vm.defaultLabelIdx". setlabelHandler may override this.
        o.data = { arrayData: { indicesPtr: new Array(cap), capacity: cap, arrayCount: 0, deflabel: -1 } };
        o.usertype = 0;
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    allocPacked(size) {
        const index = this.findFreeSlot();
        const o = this.globalHeap[index];
        o.type = C.TYPE_PACKED;
        const cap = size < C.INITIAL_ARRAY_CAPACITY ? C.INITIAL_ARRAY_CAPACITY : size;
        o.data = { packedData: { dataPtr: new Uint8Array(cap), size: 0 } };
        o.isFree = 0; o.isMarked = 0;
        return index;
    }

    // --- GC: mark & sweep, port of gc_mark_all_roots / gc_sweep_unmarked ---

    getHeapUsagePercent() {
        // O(1): heapUsed is maintained incrementally by findFreeSlot (slot
        // handed out) and gcSweepUnmarked (slot freed).
        if (this.heapCapacity === 0) return 0;
        return Math.floor((this.heapUsed * 100) / this.heapCapacity);
    }

    gcMarkReferences(obj) {
        switch (obj.type) {
            case C.TYPE_ARRAY:
            case C.TYPE_DICT:
            case C.TYPE_CODE:
            case C.TYPE_DISPATCH: {
                const ad = obj.data.arrayData;
                for (let i = 0; i < ad.arrayCount; i++) {
                    const itemIdx = ad.indicesPtr[i];
                    if (itemIdx >= 0 && itemIdx < this.heapCount) {
                        if (!this.globalHeap[itemIdx].isMarked) {
                            this.globalHeap[itemIdx].isMarked = 1;
                            this.gcMarkReferences(this.globalHeap[itemIdx]);
                        }
                    }
                }
                // a code object's default execution label (set by setlabel)
                // lives in no other root: without this it could be swept and
                // the slot reused while a frame still references it
                if (obj.type === C.TYPE_CODE) {
                    const lbl = ad.deflabel;
                    if (lbl >= 0 && lbl < this.heapCount) {
                        if (!this.globalHeap[lbl].isMarked) {
                            this.globalHeap[lbl].isMarked = 1;
                            this.gcMarkReferences(this.globalHeap[lbl]);
                        }
                    }
                }
                // a cached lambda conversion lives in no other root either:
                // keep it alive while its source array lives so repeated
                // conversions of the same block keep hitting the cache
                if (obj.type === C.TYPE_ARRAY) {
                    const lc = obj.lamCode;
                    if (lc >= 0 && lc < this.heapCount &&
                        !this.globalHeap[lc].isFree && !this.globalHeap[lc].isMarked) {
                        this.globalHeap[lc].isMarked = 1;
                        this.gcMarkReferences(this.globalHeap[lc]);
                    }
                }
                break;
            }
            default:
                break;
        }
    }

    // --- host roots -------------------------------------------------------
    // A Set of heap indices the host holds outside the kernel's own stacks.
    // Membership is the host's to manage (add on hold, delete on release);
    // the GC only reads it. markHostReference walks an object's children so a
    // rooted container keeps its contents alive, exactly as the stack pass does.
    addHostRoot(idx) {
        if (typeof idx === 'number' && idx >= 0) this.hostRoots.add(idx);
    }
    removeHostRoot(idx) {
        this.hostRoots.delete(idx);
    }
    clearHostRoots() {
        this.hostRoots.clear();
    }
    gcMarkHostRoots() {
        for (const idx of this.hostRoots) {
            if (idx >= 0 && idx < this.heapCount) {
                const o = this.globalHeap[idx];
                if (o && !o.isFree && !o.isMarked) {
                    o.isMarked = 1;
                    this.gcMarkReferences(o);
                }
            }
        }
    }

    gcMarkDictionaryStack(state) {
        for (let i = 0; i < state.dictStack.top; i++) {
            const dictHeapIdx = state.dictStack.items[i];
            const dict = this.obj(dictHeapIdx);
            if (!dict || dict.type !== C.TYPE_DICT) continue;
            dict.isMarked = 1;
            const ad = dict.data.arrayData;
            for (let j = 0; j < ad.arrayCount; j++) {
                const itemIdx = ad.indicesPtr[j];
                if (itemIdx >= 0 && itemIdx < this.heapCount) {
                    if (!this.globalHeap[itemIdx].isMarked) {
                        this.gcMarkReferences(this.globalHeap[itemIdx]);
                        this.globalHeap[itemIdx].isMarked = 1;
                    }
                }
            }
            dict.isMarked = 1;
        }
    }

    gcMarkCallStack(state) {
        for (let i = 0; i < state.callStack.top; i++) {
            const frame = state.callStack.items[i];
            const idx = frame.codeIdx;
            if (idx >= 0 && idx < this.heapCount) {
                if (!this.globalHeap[idx].isMarked) {
                    this.gcMarkReferences(this.globalHeap[idx]);
                    this.globalHeap[idx].isMarked = 1;
                }
            }
            if (frame.label) {
                for (let j = 0; j < frame.label.top; j++) {
                    const lidx = frame.label.items[j];
                    if (lidx >= 0 && lidx < this.heapCount) {
                        this.globalHeap[lidx].isMarked = 1;
                    }
                }
            }
        }
    }

    gcMarkAllRoots(vm) {
        // the default label quote exists before any frame references it
        if (vm.defaultLabelIdx >= 0 && vm.defaultLabelIdx < this.heapCount) {
            this.obj(vm.defaultLabelIdx).isMarked = 1;
        }
        // HOST ROOTS: heap indices the host holds outside every state's stacks
        // - a register value, a stored procedure, an undo snapshot. Without
        // this pass the sweep would free them and reuse the slot, corrupting
        // whatever the host still points at. addHostRoot/gcMarkHostRoots own
        // the set; the host (host.js) is the only writer.
        this.gcMarkHostRoots();
        for (let i = 0; i < vm.stateStack.length; i++) {
            const state = vm.stateStack[i];
            const stack = state.dataStack;
            for (let j = 0; j < stack.top; j++) {
                const idx = stack.items[j];
                if (idx >= 0 && idx < this.heapCount) {
                    if (!this.globalHeap[idx].isMarked) {
                        this.gcMarkReferences(this.globalHeap[idx]);
                        this.globalHeap[idx].isMarked = 1;
                    }
                }
            }
            this.gcMarkDictionaryStack(state);
            this.gcMarkCallStack(state);
        }
    }

    // Sweep: same as C, except "freeing" means dropping our JS reference to
    // the payload -- the engine's GC takes it from there.
    gcSweepUnmarked() {
        let freedCount = 0;
        for (let i = 0; i < this.heapCount; i++) {
            const obj = this.globalHeap[i];
            if (!obj.isMarked) {
                if (obj.isFree) continue;  /* already on the free list */

                // LABEL and QUOTE no longer own their name text: data holds
                // the interned symbol id, and the string lives in the symbol
                // table. Freeing it here would corrupt the interner.
                if (obj.type === C.TYPE_STRING && obj.data.strVal) {
                    obj.data.strVal = null;
                }
                if ((obj.type === C.TYPE_ARRAY || obj.type === C.TYPE_DICT ||
                     obj.type === C.TYPE_CODE || obj.type === C.TYPE_DISPATCH) &&
                    obj.data.arrayData) {
                    obj.data.arrayData.indicesPtr = null;
                }
                if (obj.type === C.TYPE_PACKED && obj.data.packedData) {
                    obj.data.packedData.dataPtr = null;
                }

                obj.isFree = 1;
                // link the slot onto the free list (next pointer via the data
                // union; any payload pointers were just freed and nulled)
                obj.data = { freeNext: this.freeHead };
                this.freeHead = i;
                this.heapUsed--;
                freedCount++;
            } else {
                obj.isMarked = 0;
            }
        }
        message(C.MSG_GC, `GC Freed ${freedCount} objects\n`);
    }

    gcCollectIfNeeded() {
        const usage = this.getHeapUsagePercent();
        if (usage >= C.GC_HIGH_WATER_MARK && this.heapCount > 0) {
            message(C.MSG_GC, `GC Triggered: Heap Usage ${usage}%\n`);
            this.gcMarkAllRoots(this.vm);
            this.gcSweepUnmarked();
            message(C.MSG_GC, `GC Complete: Heap Usage ${this.getHeapUsagePercent()}%\n`);
            return 1;
        }
        return 0;
    }

    gcCollectHandler() {
        console.log('Manual GC Triggered...');
        this.gcMarkAllRoots(this.vm);
        this.gcSweepUnmarked();
        console.log(`GC Complete: Heap Usage ${this.getHeapUsagePercent()}%`);
    }
}

module.exports = { Heap, HeapObject, cAtoll, cAtof, heapName, dec };

    window.Pal['heap'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
