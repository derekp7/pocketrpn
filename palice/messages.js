/* palice/messages.js - browser form of palice/js/src/messages.js
   (port of vm_core.c (message)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');

// msg_flags starts at 0 in the C VM (all message classes silenced).
const msgFlags = 0;

function message(type, text) {
    if ((msgFlags & type) === 0) return;
    switch (type) {
        case C.MSG_GC:
            process.stderr.write(`[GC] ${text}`); break;
        case C.MSG_TRACE:
            process.stderr.write(`[TRACE] ${text}`); break;
        case C.MSG_INTERNAL:
            process.stderr.write(`[BUG] ${text}`); break;
        case C.MSG_DUMP:
            process.stderr.write(`[ERROR] ${text}`); break;
        case C.MSG_FATAL:
            process.stderr.write(`[FATAL] ${text}`);
            process.abort();
            break;
        default:
            process.stderr.write(`[DEBUG] ${text}`); break;
    }
}

module.exports = { message, msgFlags };

    window.Pal['messages'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
