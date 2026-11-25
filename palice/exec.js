/* palice/exec.js - browser form of palice/js/src/exec.js
   (port of vm_core.c (exec_handler_internal, setlabel, lambda, brackets)).

   Wrapped in an IIFE with require/module shims so the CommonJS sources load
   as plain <script> tags with no build step; exports publish on window.Pal.
   require() resolves lazily from window.Pal, so the one cross-module edge
   that is not load-order (vm.js's inline require of exec.js) works as-is.
   Do not edit the ported body here without mirroring the decision in the
   merge plan (tools/pocketrpn-palice-merge-plan.md, section 5). */
'use strict';
(function (require, module) {
const C = require('./constants');
const { OBJ, newCallFrame } = require('./vm');
const { Stack, istackPush, istackPop, istackPeek } = require('./stack');
const { heapName } = require('./heap');

function stderr(s) { process.stderr.write(s); }

// Builtin wrappers for the exec and exec2 dispatch rules.
function execHandler(state, name) {
    execHandlerInternal(state, 0, 0);
}

// exec2 pops its boundary label (a quote) before the code object.
function exec2Handler(state, name) {
    if (state.dataStack.isEmpty()) {
        stderr("Error: 'exec2' needs an argument, stack is empty\n");
        return;
    }
    execHandlerInternal(state, istackPop(state.dataStack), 1);
}

// frame label stacks hold TYPE_QUOTE heap indices; null until first push
function framePushLabel(vm, frame, labelIdx) {
    if (labelIdx < 0) return;
    if (!frame.label) frame.label = new Stack();
    if (frame.label.top > 0) {
        const topIdx = frame.label.items[frame.label.top - 1];
        const topObj = vm.heap.obj(topIdx);
        const labObj = vm.heap.obj(labelIdx);
        // labels and quotes carry interned symbol ids: dedup is an int ==
        if (topObj && topObj.type === C.TYPE_QUOTE &&
            labObj && labObj.type === C.TYPE_QUOTE &&
            topObj.data.intVal === labObj.data.intVal)
            return;
    }
    frame.label.push(labelIdx);
}

// innermost frame whose current (top) label is this symbol. Frame labels are
// quotes carrying interned symbol ids, so the match is an int ==.
function findTopLabelFrame(state, sym) {
    for (let i = state.callStack.top - 1; i >= 0; i--) {
        const frame = state.callStack.items[i];
        if (!frame.label || frame.label.top === 0) continue;
        const idx = frame.label.items[frame.label.top - 1];
        if (idx < 0 || idx >= state.vm.heap.heapCount) continue;
        const o = OBJ(state, idx);
        if (o.type === C.TYPE_QUOTE && Number(o.data.intVal) === sym) return i;
    }
    return -1;
}

// innermost frame whose label stack holds a quote with this symbol
function findLabelFrame(state, sym) {
    for (let i = state.callStack.top - 1; i >= 0; i--) {
        const frame = state.callStack.items[i];
        if (!frame.label) continue;
        for (let j = frame.label.top - 1; j >= 0; j--) {
            const idx = frame.label.items[j];
            if (idx < 0 || idx >= state.vm.heap.heapCount) continue;
            const o = OBJ(state, idx);
            if (o.type === C.TYPE_QUOTE && Number(o.data.intVal) === sym) return i;
        }
    }
    return -1;
}

// pop frames up to and including the innermost frame labeled sym.
// resumeInTarget: pop frames above the target and resume the target frame
// itself (break/continue semantics). Otherwise pop through the target and
// resume in the frame below it (return semantics).
function unwindToLabel(state, sym, topOnly, resumeInTarget) {
    const target = topOnly ? findTopLabelFrame(state, sym)
                           : findLabelFrame(state, sym);
    if (target < 0) {
        const nm = state.vm.syms.name(sym);
        stderr(`Error: 'return' found no frame labeled '${nm ? nm : '?'}'\n`);
        return 0;
    }
    if (resumeInTarget) {
        // target frame survives at the end of its code (the loop-back step),
        // so the caller's for-increment completes the frame and pops it
        const popped = state.callStack.top - 1 - target;
        state.callStack.top = target + 1;
        const fr = state.callStack.peek();
        fr.ip = OBJ(state, fr.codeIdx).data.arrayData.arrayCount;
        state.r -= popped;
        return 1;
    }
    // return semantics: the target frame is popped too, so the number of
    // frames dropped here is (top - target), not (top - 1 - target).
    // Miscounting this leaves state.r one high, and the driver loop re-enters
    // with an empty call stack after the real frame 0 completes.
    const popped = state.callStack.top - target;
    state.callStack.top = target;
    state.r -= popped;
    // unwinding through frame 0 leaves no frame to resume; caller must stop
    return target > 0;
}

// determines if we are at the last instruction of user code;
// if so it will reuse the current call stack
function execHelperRecursion(state, length, objIdx, labelIdx) {
    // same default-label rule as execHandlerInternal's fresh-frame path
    if (labelIdx === state.vm.defaultLabelIdx &&
        objIdx >= 0 && objIdx < state.vm.heap.heapCount &&
        OBJ(state, objIdx).type === C.TYPE_CODE &&
        OBJ(state, objIdx).data.arrayData.deflabel >= 0 &&
        OBJ(state, objIdx).data.arrayData.deflabel < state.vm.heap.heapCount) {
        labelIdx = OBJ(state, objIdx).data.arrayData.deflabel;
    }
    const cf = state.callStack.peek();
    cf.ip++;
    if (cf.ip < length) {
        state.callStack.push(newCallFrame());
        state.r++;
    }
    const fr = state.callStack.peek();
    fr.codeIdx = objIdx;
    fr.ip = 0;
    framePushLabel(state.vm, fr, labelIdx);
}

// setlabel stamps a default execution boundary label onto a code object.
// Stack: ( code @label -- code ). The label is popped, the code object stays
// on the stack so it can be stored directly afterwards. Only quote labels are
// accepted; an explicit exec2 label always overrides this default, and
// setlabel is idempotent (re-stamping just replaces it).
function setlabelHandler(state, name) {
    if (state.dataStack.isEmpty()) {
        stderr("Error: 'setlabel' needs a label and a code object\n");
        return;
    }
    const labelIdx = istackPop(state.dataStack);
    if (OBJ(state, labelIdx).type !== C.TYPE_QUOTE) {
        stderr("Error: 'setlabel' requires a quote label\n");
        istackPush(state.dataStack, labelIdx);
        return;
    }
    if (state.dataStack.isEmpty()) {
        stderr("Error: 'setlabel' needs a code object\n");
        return;
    }
    const codeIdx = istackPeek(state.dataStack);
    if (OBJ(state, codeIdx).type !== C.TYPE_CODE) {
        stderr("Error: 'setlabel' requires a code object\n");
        return;
    }
    // keep the code object on the stack (peeked, not popped)
    OBJ(state, codeIdx).data.arrayData.deflabel = labelIdx;
}

// Core of the exec builtin: pushes a frame for the code object on top of
// the stack and runs it. explicitLabel: use labelIdx as the boundary label;
// otherwise fall back to the default (with setlabel override).
function execHandlerInternal(state, labelIdx, explicitLabel) {
    // Call-stack depth on entry. On a runtime error we discard every frame
    // this statement pushed, down to this depth. Without this, a failed
    // statement leaves stale frames (with their labels and saved ip) on the
    // call stack, and a later statement can resume into them -- e.g. a
    // 'return' that found no '_procedure' frame poisoning the next exec.
    const entryTop = state.callStack.top;
    // C's error_cleanup: drop frames pushed by this statement, reset r.
    const fail = () => {
        while (state.callStack.top > entryTop) {
            state.callStack.pop();
        }
        state.r = 0;
    };

    if (state.isYield === 0) {
        if (!explicitLabel)
            labelIdx = state.vm.defaultLabelIdx;
        if (state.dataStack.isEmpty()) {
            stderr("Error: 'exec' needs an argument, stack is empty\n");
            return;
        }
        state.callStack.push(newCallFrame());
        const codeIdx = istackPop(state.dataStack);
        // Guard against a non-code object reaching the frame: leftover
        // data-stack junk would otherwise be executed as code (its payload
        // read as heap indices). Fail the same way the other runtime errors do.
        if (codeIdx < 0 || codeIdx >= state.vm.heap.heapCount ||
            OBJ(state, codeIdx).type !== C.TYPE_CODE) {
            stderr("Error: 'exec' requires a code object\n");
            state.runstat = 0;
            fail();
            return;
        }
        const fr0 = state.callStack.peek();
        fr0.codeIdx = codeIdx;
        fr0.ip = 0;
        // setlabel override: a code object's stamped deflabel becomes the
        // boundary label, unless an explicit label was given.
        if (!explicitLabel &&
            codeIdx >= 0 && codeIdx < state.vm.heap.heapCount &&
            OBJ(state, codeIdx).type === C.TYPE_CODE &&
            OBJ(state, codeIdx).data.arrayData.deflabel >= 0 &&
            OBJ(state, codeIdx).data.arrayData.deflabel < state.vm.heap.heapCount &&
            OBJ(state, codeIdx).data.arrayData.deflabel !== state.vm.defaultLabelIdx) {
            labelIdx = OBJ(state, codeIdx).data.arrayData.deflabel;
        }
        framePushLabel(state.vm, fr0, labelIdx);
        state.r = 0;
        state.loopcount = 0;
    }
    if (state.isYield > 1) {
        const fr = state.callStack.peek();
        if (fr.ip >= state.isYield - 1)
            fr.ip -= (state.isYield - 1);
    }
    state.isYield = 0;

    // == port of: do { outer_loop_start: ... } while (state->r >= 0) ==
    outer: for (;;) {
        if (state.callStack.isEmpty()) {
            stderr('Error: call stack unwound past frame 0\n');
            state.runstat = 0;
            fail();
            return;
        }
        state.vm.heap.gcCollectIfNeeded();

        for (; state.callStack.peek().ip <
               OBJ(state, state.callStack.peek().codeIdx).data.arrayData.arrayCount;
             state.callStack.peek().ip++) {

            if (state.vm.stateStack.length > 1 &&
                ((++(state.loopcount)) % 256 === 0 || state.isYield >= 1)) {
                state.loopcount = 0;
                if (state.isYield === 0) state.isYield = 1;
                return;
            }

            const idx = state.callStack.peek().codeIdx;
            const ip = state.callStack.peek().ip;
            const codeObj = OBJ(state, idx);
            const itemIdx = codeObj.data.arrayData.indicesPtr[ip];

            if (OBJ(state, itemIdx).type === C.TYPE_LABEL) {
                // control-word checks: labels carry interned symbol ids, so
                // these are int == against the boot-time constants
                const itemSym = Number(OBJ(state, itemIdx).data.intVal);
                if (itemSym === state.vm.symReturn) {
                    // return is equivalent to '@_procedure return2': unwind
                    // to any frame carrying the boundary, resume below it
                    if (!unwindToLabel(state, state.vm.symProcedure, 0, 0)) {
                        state.runstat = 0;
                        fail();
                        return;
                    }
                    continue outer; // C: goto outer_loop_start
                }
                if (itemSym === state.vm.symReturn2) {
                    if (state.dataStack.isEmpty()) {
                        stderr("Error: 'return2' needs a target label, stack is empty\n");
                        fail();
                        return;
                    }
                    const targetLabelIdx = istackPop(state.dataStack);
                    if (OBJ(state, targetLabelIdx).type !== C.TYPE_QUOTE) {
                        stderr("Error: 'return2' target must be a quote\n");
                        fail();
                        return;
                    }
                    const targetSym = Number(OBJ(state, targetLabelIdx).data.intVal);
                    const resume = (targetSym === state.vm.symBreak ||
                                    targetSym === state.vm.symContinue);
                    if (!unwindToLabel(state, targetSym, 0, resume)) {
                        state.runstat = 0;
                        fail();
                        return;
                    }
                    continue outer; // C: goto outer_loop_start
                }

                const valIdx = state.vm.resolveLabel(state, itemIdx);
                if (valIdx !== -1) {
                    const vo = OBJ(state, valIdx);
                    if (vo.type === C.TYPE_FUNC) {
                        if (vo.data.funcData.name === 'exec' &&
                            (!state.dataStack.isEmpty() &&
                             OBJ(state, istackPeek(state.dataStack)).type === C.TYPE_CODE)) {
                            const length = codeObj.data.arrayData.arrayCount;
                            execHelperRecursion(state, length, istackPop(state.dataStack),
                                                state.vm.defaultLabelIdx);
                            continue outer; // C: goto outer_loop_start
                        } else {
                            // reject underflow: the handler declares the depth it needs
                            if (vo.data.funcData.argc > state.dataStack.top) {
                                stderr(`Error: '${vo.data.funcData.name}' needs ${vo.data.funcData.argc} argument(s), stack depth ${state.dataStack.top}\n`);
                                state.runstat = 0;
                                fail();
                                return;
                            }
                            vo.data.funcData.handler(state, vo.data.funcData.name);
                        }
                    } else if (vo.type === C.TYPE_DISPATCH) {
                        // the operator's symbol id comes from the code
                        // element (itemIdx), not the nameless dispatch object
                        const opSym = itemSym;

                        // exec/exec2 inline-recursion fast paths. The stack-shape
                        // checks identify the case; the symbol guard keeps other
                        // operators that also see TYPE_CODE/TYPE_QUOTE (get, set,
                        // has_key?) from taking this path.
                        if (opSym === state.vm.symExec &&
                            (!state.dataStack.isEmpty() &&
                             OBJ(state, istackPeek(state.dataStack)).type === C.TYPE_CODE)) {
                            const length = codeObj.data.arrayData.arrayCount;
                            execHelperRecursion(state, length, istackPop(state.dataStack),
                                                state.vm.defaultLabelIdx);
                            continue outer; // C: goto outer_loop_start
                        } else if (opSym === state.vm.symExec2 &&
                                   state.dataStack.top >= 2 &&
                                   OBJ(state, state.dataStack.items[state.dataStack.top - 1]).type === C.TYPE_QUOTE &&
                                   OBJ(state, state.dataStack.items[state.dataStack.top - 2]).type === C.TYPE_CODE) {
                            // inline path: label quote on top, code beneath
                            const inlineLabel = istackPop(state.dataStack);
                            const length = codeObj.data.arrayData.arrayCount;
                            execHelperRecursion(state, length, istackPop(state.dataStack), inlineLabel);
                            continue outer; // C: goto outer_loop_start
                        }

                        const ruleIdx = state.vm.dispatchMatchRule(state, valIdx);
                        if (ruleIdx >= 0) {
                            state.vm.dispatchCallRule(state, heapName(state.vm, itemIdx),
                                                      valIdx, ruleIdx);
                        } else {
                            const opName = heapName(state.vm, itemIdx);
                            stderr(`Error: Type mismatch for operator '${opName ? opName : '?'}'\n`);
                            state.runstat = 0;
                            fail();
                            return;
                        }
                    } else if (vo.type === C.TYPE_CODE) {
                        const length = codeObj.data.arrayData.arrayCount;
                        execHelperRecursion(state, length, valIdx, state.vm.defaultLabelIdx);
                        continue outer; // C: goto outer_loop_start
                    } else {
                        istackPush(state.dataStack, valIdx);
                    }
                } else {
                    const unName = heapName(state.vm, itemIdx);
                    stderr(`Error: Undefined Name '${unName ? unName : '?'}' in execution\n`);
                    // like every other runtime error here, end this exec:
                    // leaving runstat set would let the spawn scheduler
                    // re-enter on the leftover data stack
                    state.runstat = 0;
                    fail();
                    return;
                }
            } else {
                istackPush(state.dataStack, itemIdx);
            }
        }
        if (!state.callStack.isEmpty()) {
            state.callStack.pop(); // frame done; labels are garbage for JS's GC
        }
        state.r--;
        if (state.r < 0) break; // C: } while (state->r >= 0)
    }
    state.runstat = 0;
    return;
    // C: error_cleanup label -- the fail() closure above is the JS equivalent
}

function lambdaHandler(state) {
    const idx = istackPop(state.dataStack);

    if (OBJ(state, idx).type !== C.TYPE_ARRAY) {
        stderr('Error: lambda requires array object\n');
        return;
    }

    const n = OBJ(state, idx).data.arrayData.arrayCount;
    // the dictionary parentdict would capture if this array were converted
    // now (same value lambdaHandler has always used, guarded for an empty
    // dict stack)
    const curDict = state.dictStack.top > 0
        ? state.dictStack.items[state.dictStack.top - 1]
        : -1;

    // Cache fast path: a nested code block leaves an [array, "lambda" label]
    // pair inside the enclosing code object, so the same array is converted
    // over and over each time the enclosing code runs. When nothing
    // observable has changed since the last conversion, reuse the code
    // object it produced. Any mismatch falls through to a fresh conversion,
    // so mutated arrays and changed dictionary contexts (e.g. a closure
    // factory invoked repeatedly) always get correctly captured code.
    const srcObj = OBJ(state, idx);
    const cached = srcObj.lamCode;
    if (cached >= 0 && cached < state.vm.heap.heapCount) {
        const c = OBJ(state, cached);
        if (!c.isFree && c.type === C.TYPE_CODE &&
            c.data.arrayData.arrayCount === n &&
            (!srcObj.lamPd || srcObj.lamDict === curDict)) {
            const src = srcObj.data.arrayData.indicesPtr;
            const dst = c.data.arrayData.indicesPtr;
            let unchanged = 1;
            for (let i = 0; i < n; i++) {
                if (src[i] === dst[i]) continue;
                if (srcObj.lamPd &&
                    src[i] >= 0 && src[i] < state.vm.heap.heapCount &&
                    OBJ(state, src[i]).type === C.TYPE_LABEL &&
                    OBJ(state, src[i]).data.intVal === BigInt(state.vm.symParentdict) &&
                    dst[i] === srcObj.lamDict)
                    continue;
                unchanged = 0;
                break;
            }
            if (unchanged) {
                istackPush(state.dataStack, cached);
                return;
            }
        }
    }

    const codeIdx = state.vm.heap.allocCode(n);
    istackPush(state.dataStack, codeIdx);
    if (codeIdx >= 0) {
        const cd = OBJ(state, codeIdx).data.arrayData;
        const sd = srcObj.data.arrayData;
        for (let i = 0; i < n; i++) cd.indicesPtr[i] = sd.indicesPtr[i];
        cd.arrayCount = n;
        let pd = 0;
        for (let i = 0; i < cd.arrayCount; i++) {
            const itemIdx = cd.indicesPtr[i];
            const o = OBJ(state, itemIdx);
            if (o && o.type === C.TYPE_LABEL &&
                o.data.intVal === BigInt(state.vm.symParentdict)) {
                cd.indicesPtr[i] = curDict;
                pd = 1;
            }
        }
        srcObj.lamCode = codeIdx;
        srcObj.lamDict = curDict;
        srcObj.lamPd = pd;
    }
}

function codeStartHandler(state) {
    istackPush(state.dataStack, -1);
}

function arrayStartHandler(state) {
    istackPush(state.dataStack, -2);
}

function codeEndHandler(state) {
    let count = 0;
    const indices = [];

    while (!state.dataStack.isEmpty()) {
        const idx = istackPop(state.dataStack);
        if (idx === -1) break;

        if (count < C.ARRAY_MAX_SIZE) {
            indices[count++] = idx;
        } else {
            process.stderr.write('Error: Array too large for construction\n');
            return;
        }
    }

    const arrIdx = state.vm.heap.allocArray(count);
    if (arrIdx >= 0) {
        const ad = OBJ(state, arrIdx).data.arrayData;
        for (let i = 0; i < count; i++) ad.indicesPtr[i] = indices[count - 1 - i];
        ad.arrayCount = count;
        istackPush(state.dataStack, arrIdx);
    }
    OBJ(state, arrIdx).type = C.TYPE_ARRAY;
    if (state.vm.constructionMode === 0) {
        lambdaHandler(state, 'lambda');
    } else {
        istackPush(state.dataStack, state.vm.heap.allocLabel('lambda'));
    }
}

function arrayEndHandler(state) {
    let count = 0;
    const indices = [];

    while (!state.dataStack.isEmpty()) {
        const idx = istackPop(state.dataStack);
        if (idx === -2) break;

        if (count < C.ARRAY_MAX_SIZE) {
            indices[count++] = idx;
        } else {
            process.stderr.write('Error: Array too large for construction\n');
            return;
        }
    }

    const arrIdx = state.vm.heap.allocArray(count);
    if (arrIdx >= 0) {
        const ad = OBJ(state, arrIdx).data.arrayData;
        for (let i = 0; i < count; i++) ad.indicesPtr[i] = indices[count - 1 - i];
        ad.arrayCount = count;
        istackPush(state.dataStack, arrIdx);
    }
}

module.exports = {
    execHandler, exec2Handler, execHandlerInternal, setlabelHandler,
    lambdaHandler, codeStartHandler, codeEndHandler,
    arrayStartHandler, arrayEndHandler, execHelperRecursion,
    unwindToLabel, framePushLabel,
};

    window.Pal['exec'] = module.exports;
})(
function palRequire(p) {
    return window.Pal[p.replace(/^\.\//, '').replace(/\.js$/, '')];
},
{ exports: {} });
