/* palice/shim.js - browser shims the kernel needs before anything else loads.
   The ported sources still name process.stdout/stderr on their error paths
   (and process.abort on the fatal-message path); routing those to the LCD is
   merge-plan Phase 1. Until then this captures the writes instead of letting
   a missing global take the page down. Load ahead of every other palice file. */
'use strict';

window.Pal = window.Pal || {};
window.Pal.io = {
    output: [],        // captured writes: { stream: 'stdout'|'stderr', text }
    sink: null,        // host hook: function(text, isErr) - set to route live
};

function palWrite(isErr, text) {
    const io = window.Pal.io;
    io.output.push({ stream: isErr ? 'stderr' : 'stdout', text: String(text) });
    if (io.sink) {
        try { io.sink(String(text), isErr); } catch (e) { /* a host hook must never break the kernel */ }
    }
}

if (typeof window.process === 'undefined') {
    window.process = {
        stdout: { write: (t) => palWrite(false, t) },
        stderr: { write: (t) => palWrite(true, t) },
        abort: () => { throw new Error('palice: process.abort() called'); },
    };
}

/* Decimal plumbing for the math bridge (merge plan section 4.1). The kernel
   itself never names Decimal; the host injects the constructor here and the
   bridge (palice/bridge.js) reads it. setDecimalFactory installs the hook the
   parser's literal path uses: numeric literals become TYPE_DECIMAL slots from
   their exact text, so a 40-digit literal never round-trips through a double.
   Until a factory is installed, literals keep the kernel's native int/float
   typing. */
window.PalDecimal = (typeof window.Decimal !== 'undefined') ? window.Decimal : null;
window.Pal.makeDecimal = null;          // (text) -> Decimal, or null if unparseable
window.Pal.setDecimalFactory = function (makeDecimal) {
    window.Pal.makeDecimal = makeDecimal;
    if (makeDecimal) {
        try { window.PalDecimal = makeDecimal('0').constructor; } catch (e) { /* keep default */ }
    }
};
