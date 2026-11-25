/* palice/stack.js - browser form of palice/js/src/stack.js
   (port of stacks.c).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
class Stack {
    constructor() {
        this.items = [];
        this.capacity = 0;
        this.top = 0;
    }

    push(item) {
        if (this.top === this.items.length) this.capacity = this.items.length;
        this.items[this.top] = item;
        this.top++;
        return 0;
    }

    // C's stack_pop returns a pointer into the buffer; here it returns the value.
    pop() {
        if (this.top === 0) return undefined;
        this.top--;
        return this.items[this.top];
    }

    peek() {
        if (this.top === 0) return undefined;
        return this.items[this.top - 1];
    }

    isEmpty() {
        return this.top === 0;
    }

    // stack_reset: reuse without releasing the allocation, just rewind top.
    reset() {
        this.top = 0;
        this.items.length = 0; // extra: help the JS GC drop stale references
    }
}

function istackPush(stack, val) { stack.push(val); }
function istackPop(stack) { return stack.pop(); }
function istackPeek(stack) { return stack.peek(); }

module.exports = { Stack, istackPush, istackPop, istackPeek };

    window.Pal['stack'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
