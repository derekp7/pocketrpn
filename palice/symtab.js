/* palice/symtab.js - browser form of palice/js/src/symtab.js
   (port of symtab.h).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
class SymTab {
    constructor(initialBuckets) {
        this.names = [];              // id -> name (the table owns them)
        this.byName = new Map();      // name -> id
    }

    find(name) {
        const id = this.byName.get(name);
        return id === undefined ? -1 : id;
    }

    intern(name) {
        const existing = this.byName.get(name);
        if (existing !== undefined) return existing;
        const id = this.names.length;
        this.names.push(name);
        this.byName.set(name, id);
        return id;
    }

    name(id) {
        if (id < 0 || id >= this.names.length) return null;
        return this.names[id];
    }

    count() {
        return this.names.length;
    }
}

module.exports = { SymTab };

    window.Pal['symtab'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
