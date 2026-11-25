/* PocketRPN built-in self-test: the vector data and the runner, in one file.
   Loaded by a plain <script src> after app.js (the file:// rule that shapes
   docs.js and decimal.min.js), publishing window.RPN_SELFTEST for the menu
   shells in app.js to call. Everything machine-side - the lets in app.js that
   are not window properties - is reached ONLY through the window.__selftest
   bridge in app.js, so this file stays testable in isolation and the
   pop-out's function-only global re-publish still carries it.

   How a case works:

     A case is a list of key references plus what the LCD must show after the
     last press. Keys are named by CSS selector against the live keypad
     (digits by data-reg, function keys by data-func, the latch keys and
     ENTER by class), so one case text drives any key face and any host the
     device is in - the bridge resolves the selector against the live host
     document at press time.

     The press itself goes through the app's own pointer state machine: the
     .pressed class goes on the key, the haptic tick fires, and the app
     synthesises the click - the real activation path, not a back-door call
     into the handler.

     The oracle is the SCREEN: rendered stack rows and the entry line are read
     back from the DOM through the bridge and compared as text. A formatting
     regression must fail the suite, never agree with itself.

   Persistence (the reason this is not just a loop):

     One localStorage blob, rpn-selftest-report-v1, written at the START of
     every case and again at the end of the run, and it carries the pre-run
     calculator snapshot. A kill mid-run - or an exception that takes the page
     down - therefore leaves on disk: which cases passed, which was in flight
     (result unknown), and the state needed to repair the machine. The menu's
     Report screen tells that story; recovery of the calculator state rides
     on the same blob.

   The vectors below are a handful of hand-checkable SAMPLES: they prove the
   plumbing end to end (snapshot, known state, real presses, LCD comparison,
   refusal detection, persistence, restore). Growing the suite is adding
   CASES, not machinery - see tools/selftest-gen.py for the intended flow. */

'use strict';

var RPN_SELFTEST = (function () {

    var REPORT_KEY = 'rpn-selftest-report-v1';
    var SUITE_VERSION = 'full-1';

    // The full case list: the hand-written samples in this file plus the
    // generated vector set (selftest-vectors.js, published as RPN_VECTORS).
    // Resolved at call time, so the vectors file may load before or after
    // this one, and its absence degrades to the samples instead of breaking.
    function allCases() {
        return CASES.concat(window.RPN_VECTORS || [],
                            window.RPN_CYCLE_VECTORS || []);
    }

    // Key-name helpers. Digits are the most-pressed keys; everything else is
    // a selector into the keypad spec (keypad.js). The ENTER key and the
    // latches carry classes; function keys carry data-func.
    function kDigit(d)    { return '.btn-num[data-reg="' + d + '"]'; }
    var K_ENTER   = '.btn-enter';
    var K_INV     = '.btn-inv';
    var K_FN      = '.btn-fn';
    function kFunc(name)  { return '.keypad button[data-func="' + name + '"]'; }

    // ------------------------------------------------------------------
    // The vector data (SAMPLE SET - see header).
    //
    //   id       unique; the report and failures key on it
    //   group    report bucket (future: coverage grouping)
    //   keys     key references in press order
    //   setup    optional pre-press setup, applied through the bridge:
    //              mode: { inv: bool, fn: bool }  latch the modifier faces
    //   expect   what the LCD must show once the last press settles:
    //              line:  rendered stack rows, level 0 first; '' means the
    //                     row must be absent (stack no deeper)
    //              entry: rendered entry-line text ('' = empty)
    //              depth: stack depth
    //              err:   true = ERR lamp lit (refusal test);
    //                     false/absent = ERR must NOT be lit
    //   source   'derived' (computed independently ahead of time) or
    //            { published: 'citation' } for standards vectors
    // ------------------------------------------------------------------
    // Every case carries `desc`: a plain-English sentence saying what the
    // test does. It is DATA, not a comment - the report embeds the case
    // definitions so an external formatter can render a full validation
    // report from the stored blob alone, with no access to this file.
    var CASES = [
        {
            id: 'trig.sin.90deg',
            group: 'trig',
            desc: 'Sine of 90 degrees equals 1: type 90, press sin, commit with ENTER.',
            keys: [kDigit(9), kDigit(0), kFunc('sin'), K_ENTER],
            expect: { line: ['1'], depth: 1, err: false },
            source: 'derived',
        },
        {
            id: 'arith.add.chain',
            group: 'arith',
            desc: 'Chained arithmetic: 2 ENTER 3 + equals 5, through the real operator key.',
            setup: { fresh: true },
            keys: [kDigit(2), K_ENTER, kDigit(3), kFunc('add')],
            expect: { line: ['5'], depth: 1, err: false },
            source: 'derived',
        },
        {
            id: 'inv.asin.0.5',
            group: 'inv',
            desc: 'Inverse face check: with Inv latched the sin key shows asin, and asin(0.5) equals 30 degrees.',
            setup: { fresh: true, mode: { inv: true } },
            keys: [kDigit(0), '#key-dot', kDigit(5), K_ENTER, kFunc('sin')],
            expect: { line: ['30'], depth: 1, err: false },
            source: 'derived',
        },
        {
            id: 'refuse.add.empty',
            group: 'refuse',
            desc: 'Refusal: pressing + on an empty stack must light ERR and move nothing.',
            setup: { fresh: true },
            keys: [kFunc('add')],
            expect: { line: [''], depth: 0, err: true },
            source: 'derived',
        },
        {
            id: 'refuse.asin.90',
            group: 'refuse',
            desc: 'Domain refusal: asin(90) has no real value; ERR lights and the refusal undo returns the typed 90 to the entry line.',
            setup: { fresh: true, mode: { inv: true } },
            keys: [kDigit(9), kDigit(0), kFunc('sin')],
            expect: { line: [''], depth: 0, entry: '90', err: true },
            source: 'derived',
        },
        {
            id: 'stack.nip',
            group: 'stack',
            desc: 'Fn-face stack mover: with Fn latched the dup key is nip, which deletes Y (the level below the top), leaving [8] from 7 ENTER 8.',
            setup: { fresh: true, mode: { fn: true } },
            keys: [kDigit(7), K_ENTER, kDigit(8), kFunc('dup')],
            expect: { line: ['8'], depth: 1, err: false },
            source: 'derived',
        },
        {
            id: 'reg.sto.rcl',
            group: 'reg',
            desc: 'Register store/recall via the armed-pick overlay: 42 STO 1 stores the stack top into register 1, then Inv-STO 1 recalls it into the entry line.',
            setup: { fresh: true },
            keys: [kDigit(4), kDigit(2), K_ENTER, kFunc('sto'), kDigit(1),
                   K_INV, kFunc('sto'), kDigit(1)],
            expect: { line: ['42'], depth: 1, entry: '42', err: false },
            source: 'derived',
        },
        // --- line-mode history: the Inv cursor pair and hardware arrows ----
        {
            id: 'hist.alg.walk',
            group: 'hist',
            desc: 'ALG formula history walk: commit 2+3 and 10-4 (the minus key files the true minus glyph), edit jumps to the newest, Inv+left (up, the terminal way) steps to the older formula, Inv+right (down) returns to the newest.',
            setup: { fresh: true, conds: { entry: 'alg' } },
            keys: [kDigit(2), kFunc('add'), kDigit(3), K_ENTER,
                   kDigit(1), kDigit(0), kFunc('sub'), kDigit(4), K_ENTER,
                   kFunc('edit'), K_INV, kFunc('curL'), kFunc('curR')],
            expect: { line: ['6', '5'], depth: 2, entry: '10\u22124', err: false },
            source: 'derived',
        },
        {
            id: 'hist.alg.freshout',
            group: 'hist',
            desc: 'ALG down at the head returns to the fresh slot: edit recalls the newest formula (stashing the blank line), Inv+right (down, toward the newer) steps back out to it.',
            setup: { fresh: true, conds: { entry: 'alg' } },
            keys: [kDigit(2), kFunc('add'), kDigit(3), K_ENTER,
                   kFunc('edit'), K_INV, kFunc('curR')],
            expect: { line: ['5'], depth: 1, entry: '', err: false },
            source: 'derived',
        },
        {
            id: 'hist.alg.roundtrip',
            group: 'hist',
            desc: 'ALG partial-line round trip: with 2+3 committed to the ring, type the partial 5+, step up into the ring (the partial is stashed), step down again - the partial comes back verbatim.',
            setup: { fresh: true, conds: { entry: 'alg' } },
            keys: [kDigit(2), kFunc('add'), kDigit(3), K_ENTER,
                   kDigit(5), kFunc('add'),
                   K_INV, kFunc('curL'), kFunc('curR')],
            expect: { line: ['5'], depth: 1, entry: '5+', err: false },
            source: 'derived',
        },
        {
            id: 'hist.cmd.walk',
            group: 'hist',
            desc: 'CMD line history walk: run the postfix lines 3 4 + and 2 3 +, edit jumps to the newest line, Inv+left (up, the terminal way) steps to the older line, Inv+right (down) returns to the newest.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kDigit(3), K_ENTER, kDigit(4), kFunc('add'),
                   K_FN, K_ENTER, K_FN,
                   kDigit(2), K_ENTER, kDigit(3), kFunc('add'),
                   K_FN, K_ENTER, K_FN,
                   kFunc('edit'), K_INV, kFunc('curL'), kFunc('curR')],
            expect: { line: ['5', '7'], depth: 2, entry: '2 3 +', err: false },
            source: 'derived',
        },
        {
            id: 'fn.fsto.frcl',
            group: 'fn',
            desc: 'User functions, end to end in CMD: the line 3 4 + is captured by FSTO, the naming field opens over the alpha keypad, f-o-o commits under ENTER into the description field, s-u-m files it there, a second ENTER files the bare name into the line, C clears it, then Inv+FRCL opens the User Functions list and ENTER splices the stored BODY back in.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kDigit(3), K_ENTER, kDigit(4), kFunc('add'),
                   kFunc('sto'),                              // FSTO: capture + naming field
                   'button[data-func="sto"]',                 // alpha f
                   'button[data-func="sqrt"]',                // alpha o
                   'button[data-func="sqrt"]',                // alpha o
                   K_ENTER,                                    // name commits: the description field opens
                   '.btn-num[data-reg="7"]',                  // alpha s
                   '.btn-num[data-reg="9"]',                  // alpha u
                   'button[data-func="ln"]',                  // alpha m
                   K_FN, K_ENTER,                              // Fn+ENTER: the description commits (ENTER itself is the space key)
                   K_ENTER,                                    // menuOk: the name joins the line
                   kFunc('clear'),
                   K_INV, kFunc('sto'),                        // FRCL: the list opens
                   K_ENTER],                                   // menuOk: the body joins the line
            expect: { line: [''], depth: 0, entry: '3 4 + ', err: false, sto: null,
                      menu: false, ufuncs: [['foo', '3 4 +', 'sum']] },
            source: 'derived',
        },
        {
            id: 'fn.desc.skip',
            group: 'fn',
            desc: 'The description is optional: FSTO captures the line 3, the field names it baz, and ENTER on the EMPTY description field commits the skip - the function files with no description and the menu lands on the list.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kDigit(3), K_ENTER,
                   kFunc('sto'),                              // FSTO: capture + naming field
                   'button[data-func="over"]',                // alpha b
                   'button[data-func="dup"]',                 // alpha a
                   '.btn-num[data-reg="2"]',                  // alpha z
                   K_ENTER,                                    // name commits: the description field opens
                   K_ENTER],                                   // empty description: the skip, files baz
            expect: { line: [''], depth: 0, entry: '3 ', err: false, sto: null,
                      menu: true, ufuncs: [['baz', '3', '']] },
            source: 'derived',
        },
        {
            id: 'fn.fsto.empty',
            group: 'fn',
            desc: 'User functions: FSTO on a blank line is a refusal - there is no body to name. ERR flashes, no field opens, the line stays blank.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kFunc('sto')],
            expect: { line: [''], depth: 0, entry: '', err: true, sto: null, menu: false },
            source: 'derived',
        },
        {
            id: 'fn.ufname.taken',
            group: 'fn',
            desc: 'The naming field\u0027s taken-probe: FSTO captures the line, the alpha keypad spells sin (s on the 7 key, i on pct, n on log), and ENTER refuses the name the machine already speaks - ERR flashes and the field stays open, nothing filed.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kDigit(3), K_ENTER,
                   kFunc('sto'),
                   '.btn-num[data-reg="7"]',
                   'button[data-func="pct"]',
                   'button[data-func="log"]',
                   K_ENTER],
            expect: { line: [''], depth: 0, entry: '3 ', err: true, sto: null,
                      menu: true },
            source: 'derived',
        },
        {
            id: 'hist.cmd.roundtrip',
            group: 'hist',
            desc: 'CMD partial-line round trip: run 3 4 +, type the partial 5, step up into the ring (the partial is stashed), step down again - the partial comes back verbatim.',
            setup: { fresh: true, conds: { entry: 'cmd' } },
            keys: [kDigit(3), K_ENTER, kDigit(4), kFunc('add'),
                   K_FN, K_ENTER, K_FN,
                   kDigit(5),
                   K_INV, kFunc('curL'), kFunc('curR')],
            expect: { line: ['7'], depth: 1, entry: '5', err: false },
            source: 'derived',
        },
    ];

    // The definition embedded in the report: everything an external formatter
    // needs to render a full validation report WITHOUT this file - what the
    // test does (desc), the initial conditions (setup, plus the run-level
    // known-state note below), the key sequence, the expected result, and the
    // provenance. Selectors are the key names; they resolve against any
    // keypad built from the same spec.
    function caseDigest(c) {
        return {
            id: c.id, group: c.group, desc: c.desc || null,
            setup: c.setup || null,
            keys: c.keys.slice(),
            expect: c.expect,
            source: c.source || 'derived',
        };
    }

    // ------------------------------------------------------------------
    // Report persistence. One blob, validated on load like the prefs.
    // ------------------------------------------------------------------
    function loadReport() {
        try {
            var raw = localStorage.getItem(REPORT_KEY);
            if (!raw) return null;
            var r = JSON.parse(raw);
            if (!r || typeof r !== 'object' || !r.counts) return null;
            return r;
        } catch (e) { return null; }
    }
    function saveReport(r) {
        try { localStorage.setItem(REPORT_KEY, JSON.stringify(r)); }
        catch (e) { /* quota or blocked storage: memory copy still serves the menu */ }
    }
    function freshReport() {
        return {
            runId: 'r' + Date.now(),
            suiteVersion: SUITE_VERSION,
            startedAt: Date.now(), endedAt: null,
            status: 'running',        // running | complete | aborted
            snapshotOk: false,        // a valid pre-run snapshot is held
            counts: { pass: 0, fail: 0, skip: 0, widthTrunc: 0 },
            // The window and character budget the run happened in; filled in
            // by runAll from the first read after knownState().
            viewport: null,
            current: null,            // case in flight (result unknown if we die here)
            results: [],              // [id, 'p'|'F'|'s', note?, actual?]
            failures: [],             // { id, note, expected, actual }
            // The suite AS RUN, embedded: every case's description, initial
            // conditions (setup), key sequence, expected result and provenance.
            // A formatter holding only this blob can render a full validation
            // report - "what the test does, from what state, expecting what,
            // and what actually happened" - with no access to selftest.js and
            // no reliance on the suite version matching anything.
            cases: allCases().map(caseDigest),
            // The machine's state at the moment the run began (filled in by
            // runAll right after knownState()): the initial conditions every
            // setup.fresh case starts from, as observed, not as described.
            knownState: null,
            snapshot: null,           // calculator state, for repair
        };
    }

    // ------------------------------------------------------------------
    // The runner.
    //
    // Failures are never fatal: every case runs inside the promise chain, a
    // throw becomes a case failure, and the runner always reaches its
    // restore phase. The window-level crash handlers below are the backstop
    // for the one thing a case cannot contain - the page itself dying.
    // ------------------------------------------------------------------
    var running = false;

    function runAll(report, dwellMs) {
        var st = window.__selftest;
        var ALL = allCases();
        var i = 0;

        // The session/prefs gate goes up FIRST, before anything mutates or
        // repaints: the menu close and knownState() both repaint, and a
        // repaint saves the session - a gate raised later would let the
        // run's first acts stamp the user's blob with test state (the
        // known-state empty stack, the pinned display settings). The
        // snapshot below is a read and needs no gate.
        st.holdSession(true);

        // Phase 1: save the machine, then put it in the known initial state.
        // The run is normally kicked off FROM the menu (the confirm screen's
        // action fires while the menu still owns the LCD - and the menu
        // repaints ENTER as menuOk() and swallows other keys), so the very
        // first act is to close it. Closing is pure UI: the snapshot below
        // captures calculator state, which the menu never touches.
        if (st.read().menuOpen) st.menu('close');
        report.snapshot = st.state();
        report.snapshotOk = true;
        saveReport(report);
        st.knownState();
        // The initial conditions, as OBSERVED: the formatter can show what
        // the machine actually looked like at the start of the run, not just
        // what the runner claims to have set. The read also carries the live
        // character budget and window size, recorded below as the run's
        // viewport context: a width-truncation pass is only meaningful next
        // to the budget that caused it.
        report.knownState = st.read();
        report.viewport = { w: report.knownState.viewport.w,
                            h: report.knownState.viewport.h,
                            dpr: report.knownState.viewport.dpr,
                            fitChars: report.knownState.fitChars };

        function finish(status) {
            report.status = status;
            report.endedAt = Date.now();
            report.current = null;
            saveReport(report);
            // Phase 3: put the machine back exactly as saved, THEN lift the
            // session gate - the restore's own repaint must not leak either.
            try { st.restore(report.snapshot); } catch (e) { /* repair best-effort */ }
            st.holdSession(false);
            running = false;
            // The LCD's own voice: the run happened behind the scenes; this is
            // the one place it speaks. Menu > Self-test > Report has the rest.
            // No 'Self-test:' prefix - the glass just showed the Run row - and
            // four-digit counts still fit the LCD notice's glyph budget.
            st.toast(report.counts.pass + ' pass, ' + report.counts.fail + ' fail',
                     2200);
        }

        function nextCase() {
            if (i >= ALL.length) return finish('complete');
            // A refusal in the previous case must not light the next case's
            // 'err: false' expectation: the blink is cleared here, before the
            // new case's first press, and never between a case's last press
            // and its oracle read (see settle).
            clearErrLamp();
            // Defensive: a case that opens the menu (a doorway face pressed
            // by accident, or a future menu-navigation case) must not leak
            // its open menu into the next case. Closing is pure UI state;
            // the machine itself was never in the menu's keeping. Best-effort
            // by construction: a throw here must never abort the run - the
            // per-case containment is the contract, the menu check is a favour.
            try { if (st.read().menuOpen) st.menu('close'); } catch (e) { }
            var c = ALL[i];
            report.current = c.id;
            // Checkpoint BEFORE the case: a crash here names the case in
            // flight, so a partial report can be read correctly.
            saveReport(report);

            // Every case starts from clean latches: setup.mode may set them,
            // and a case with no setup must not inherit the previous case's.
            st.setMode(c.setup && c.setup.mode ? c.setup.mode : null);
            // Display/mode conditions: setup.conds over the known-state
            // defaults (conditions() resets every field it owns first, so a
            // RAD case can never leak into the next case's DEG expectation).
            st.conditions(c.setup && c.setup.conds ? c.setup.conds : null);
            // setup.fresh: cases that assert on absolute stack contents clear
            // the stack first. Cases WITHOUT it deliberately inherit whatever
            // the previous case left - shared-machine chaining is a feature
            // (the full suite will use it), but expectations must then be
            // written against the inherited state, never against an assumed
            // empty stack.
            if (c.setup && c.setup.fresh) st.fresh();

            var j = 0;
            function pressNext() {
                if (j >= c.keys.length) return settle();
                var sel = c.keys[j++];
                st.press(sel, dwellMs).then(pressNext, function (err) {
                    caseFail(c, 'press error on ' + sel + ': ' + err);
                });
            }
            // ERR is a 1.4s blink, not a state. The lamp is cleared between
            // cases (see clearErrLamp) so a refusal never bleeds into the
            // next case's 'err: false' expectation - but WITHIN a case the
            // oracle must read while the blink is still lit, so the read
            // happens immediately after the last press, with no gap.
            function settle() {
                var got = null, bad = null;
                try {
                    got = st.read();
                    bad = compare(c.expect, got);
                } catch (e) {
                    bad = 'oracle error: ' + e;
                }
                // A width-truncated pass: the value is right, the window hid
                // part of it. Counted as a pass, with the circumstance in the
                // note so the report never hides it.
                var viaWidth = (bad && typeof bad === 'object') ? bad : null;
                if (bad && !viaWidth) return caseFail(c, bad, got);
                report.counts.pass++;
                if (viaWidth) report.counts.widthTrunc =
                    (report.counts.widthTrunc || 0) + 1;
                // The observed result rides along on every case, pass or fail:
                // a validation report shows what happened, not only what
                // didn't match. Compact by design - the LCD lines, the entry
                // line, the depth and the ERR lamp, nothing else.
                report.results.push([c.id, 'p',
                    viaWidth ? viaWidth.note : null, observedOf(got)]);
                i++;
                saveReport(report);
                // The lamp clearing happens before the NEXT case's first
                // press, inside nextCase - never between a case's last press
                // and its oracle read.
                setTimeout(nextCase, 0);
            }
            pressNext();
        }

        // A failed case never stops the run: record, advance, persist.
        // The failure carries the structured trio - expected (from the case
        // digest), actual (as observed) and the prose diff - so an external
        // formatter never has to re-derive any of it.
        function caseFail(c, note, got) {
            report.counts.fail++;
            report.results.push([c.id, 'F', String(note), got ? observedOf(got) : null]);
            report.failures.push({
                id: c.id, note: String(note),
                expected: c.expect || null,
                actual: got ? observedOf(got) : null,
            });
            i++;
            saveReport(report);
            nextCase();
        }

        // The observed slice of a bridge read(): what a formatter needs, minus
        // the mode flags (they live in the case's setup) and menuOpen (never
        // true mid-run).
        function observedOf(got) {
            return {
                lines: got.lines.slice(),
                entry: got.entry,
                depth: got.depth,
                err: got.annunciators.err,
            };
        }

        nextCase();
    }

    // Extinguish the ERR blink between cases. The lamp is the app's; the
    // bridge does not expose flashErr, but clearing the class and cancelling
    // the app's own timer is exactly what its timeout would do - the only
    // side effect skipped is the blink animation restarting, which no test
    // observes. Done through the DOM, not the engine, so the oracle still
    // reads what the screen shows.
    function clearErrLamp() {
        // Through the bridge, not the bare document: in a pop-out the device
        // lives in another document and document.getElementById finds nothing,
        // which silently failed to clear the lamp and let one refusal bleed
        // ERR into every later case.
        window.__selftest.clearErr();
    }

    // Compare an expectation against a bridge read(). Returns null when the
    // case passes, or a short human-readable mismatch for the report.
    // Does a rendered line disagree with its expectation ONLY because the row
    // is too narrow to print the full value? The fit loop writes a value
    // SHORTER (fewer significant digits) when it cannot fit; the truncation
    // is therefore a prefix of the wide form, down to the last printed digit,
    // and the deep copy (what tapping the level label copies - full stored
    // precision, width-independent) still carries every digit of the
    // expectation. Both conditions together mean: the machine computed the
    // right value, the window only hid part of it. Anything else - a deep copy
    // that disagrees, a truncated line that is not a prefix - is a real
    // failure and stays one.
    function widthTruncated(want, have, wide, deep) {
        if (!have || !wide || !deep) return false;
        // The rendered line must be the wide form SHORTENED - the fit loop's
        // own doing. Two shortening styles exist and both are legitimate:
        // dropping trailing digits (a prefix), or re-rounding at the shorter
        // precision (0.666...667 at 15 digits becomes 0.666...7 at 10). The
        // prefix test alone misses the re-rounded kind, so accept either:
        // have is a prefix of wide, OR have is wide re-rounded to have's
        // length (which the numeric check below covers anyway).
        var isPrefix = wide.slice(0, have.length) === have;
        // The decisive test is NUMERIC, not textual: the stored value must
        // equal the expectation at the expectation's own precision. The deep
        // copy carries every digit the machine holds; rounding it to the
        // expectation's significant-digit count must reproduce the expectation.
        // This is what separates a width-limited render of the RIGHT value
        // from a wrong value that happens to look truncated - and it is immune
        // to the re-rounding difference, because both sides round the same way.
        var agree = numericAgreement(want, deep);
        return (isPrefix || have.length < wide.length) && agree;
    }

    // Does the stored value (deep copy, full precision) round to the
    // expectation at the expectation's significant-digit count? The deep copy
    // is PLAIN notation (storedText never uses an exponent), so the comparison
    // is mantissa-only: the expectation's MANTISSA digits, rounded to its own
    // significant-digit count, must equal the deep value's leading digits.
    // The exponent is deliberately ignored - both forms describe the same
    // magnitude, and the deep form's plain digits already carry it. (Stripping
    // ALL digits from an exponent-form expectation would splice the exponent's
    // digits into the mantissa and compare the wrong numbers; this is why the
    // mantissa is split out first.)
    function numericAgreement(want, deep) {
        if (!want || !deep) return false;
        // Non-numeric expectations (fractions, 'NaN', '-Infinity') have no
        // digit string to compare; they cannot be rescued, and should not be.
        if (!/^-?[0-9.]/.test(want) || !/^-?[0-9.]/.test(deep)) return false;
        var wSign = want.charAt(0) === '-';
        var dSign = deep.charAt(0) === '-';
        if (wSign !== dSign) return false;
        // Mantissa of the expectation: everything before any exponent marker.
        var wMant = want.split(/[eE]/)[0];
        var wDigits = wMant.replace(/[^0-9]/g, '').replace(/^0+/, '');
        var dDigits = deep.replace(/[^0-9]/g, '').replace(/^0+/, '');
        if (!wDigits.length || !dDigits.length) return wDigits === dDigits;
        // Round the deep digits to the expectation's mantissa length
        // (half-even, the formatter's rule) and compare the leading run.
        var keep = wDigits.length;
        if (dDigits.length <= keep) return dDigits === wDigits;
        var head = dDigits.slice(0, keep);
        var next = dDigits.charCodeAt(keep);
        if (next > 57 /* '9'+1 */) return head === wDigits;
        var digit = next - 48;   /* '0' */
        if (digit > 5) head = bump(head);
        else if (digit === 5) {
            var rest = dDigits.slice(keep + 1);
            if (!/[^0]/.test(rest)) {
                // exactly half: round half to even
                if (head.charCodeAt(head.length - 1) % 2 === 1) head = bump(head);
            } else if (digit >= 5) head = bump(head);
        }
        return head === wDigits;
    }
    function bump(s) {
        var i = s.length - 1;
        while (i >= 0 && s.charCodeAt(i) === 57 /* '9' */) { 
            s = s.slice(0, i) + '0' + s.slice(i + 1);
            i--;
        }
        if (i < 0) return '1' + s;   // 999.. -> 1000..
        return s.slice(0, i) + String.fromCharCode(s.charCodeAt(i) + 1) + s.slice(i + 1);
    }

    // Returns null when the case passes, a short human-readable mismatch for
    // the report, or an object { note, truncated } when it passes ONLY
    // through the deep-copy rescue - the note records which lines were
    // width-limited, so the result row says "pass (width-truncated)" rather
    // than hiding the circumstance.
    function compare(exp, got) {
        var truncated = [];   // line indexes that passed via the deep copy
        if (exp.line !== undefined) {
            for (var i = 0; i < exp.line.length; i++) {
                var want = exp.line[i];
                var have = (got.lines[i] !== undefined) ? got.lines[i] : '';
                if (want !== have) {
                    var deep = (got.deep && got.deep[i] !== undefined)
                        ? got.deep[i] : '';
                    var wide = (got.wide && got.wide[i] !== undefined)
                        ? got.wide[i] : '';
                    if (widthTruncated(want, have, wide, deep)) {
                        truncated.push(i);
                        continue;   // width-limited render: the value is right
                    }
                    return 'line ' + i + ': expected "' + want +
                           '", got "' + have + '"';
                }

            }
        }
        if (exp.depth !== undefined && got.depth !== exp.depth)
            return 'depth: expected ' + exp.depth + ', got ' + got.depth;
        if (exp.entry !== undefined && got.entry !== exp.entry)
            return 'entry: expected "' + exp.entry + '", got "' + got.entry + '"';
        var wantErr = (exp.err === true);
        if (got.annunciators.err !== wantErr)
            return 'ERR lamp: expected ' + (wantErr ? 'lit' : 'dark') +
                   ', got ' + (got.annunciators.err ? 'lit' : 'dark');
        // Latch and armed-pick observables: cases that press the Inv/Fn keys
        // themselves (rather than setting up through the bridge) assert the
        // machine's mode state directly, so a latch that fails to light its
        // LED is a failure, not a silent pass.
        if (exp.inv !== undefined && !!got.invMode !== !!exp.inv)
            return 'Inv latch: expected ' + exp.inv + ', got ' + got.invMode;
        if (exp.fn !== undefined && !!got.fnMode !== !!exp.fn)
            return 'Fn latch: expected ' + exp.fn + ', got ' + got.fnMode;
        if (exp.sto !== undefined && (got.stoMode || null) !== (exp.sto || null))
            return 'armed pick: expected "' + exp.sto + '", got "' + got.stoMode + '"';
        // The user-function store: cases that name a function assert the
        // pairs it holds, so a file that vanishes on the way in fails here.
        if (exp.ufuncs !== undefined) {
            var wantU = JSON.stringify(exp.ufuncs);
            var gotU = JSON.stringify(got.ufuncs || []);
            if (wantU !== gotU)
                return 'user functions: expected ' + wantU + ', got ' + gotU;
        }
        // Menu-doorway cases: the observable IS the open menu. The runner's
        // defensive close between cases cleans up after them.
        if (exp.menu !== undefined && !!got.menuOpen !== !!exp.menu)
            return 'menu: expected ' + exp.menu + ', got ' + got.menuOpen;
        // Caret position, for cases that edit mid-number.
        if (exp.cursor !== undefined && got.cursorAt !== exp.cursor)
            return 'cursor: expected ' + exp.cursor + ', got ' + got.cursorAt;
        if (truncated.length)
            return { note: 'pass (width-truncated lines: ' +
                          truncated.join(', ') + ')', truncated: truncated };
        return null;
    }

    // Crash containment: the page dying mid-run is the one failure a case
    // cannot catch. These handlers mark the stored report and attempt the
    // repair from the snapshot it carries.
    function onCrash(detail) {
        if (!running) return;
        running = false;
        var rep = loadReport() || freshReport();
        rep.status = 'aborted';
        rep.endedAt = Date.now();
        rep.current = null;
        rep.results.push(['<runner>', 'F', detail]);
        saveReport(rep);
        try {
            if (rep.snapshotOk && rep.snapshot) window.__selftest.restore(rep.snapshot);
        } catch (e) { /* nothing left to try */ }
        try { window.__selftest.holdSession(false); } catch (e) { }
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('error', function (ev) {
            onCrash(String((ev && (ev.message || (ev.error && ev.error.message))) || 'error'));
        });
        window.addEventListener('unhandledrejection', function (ev) {
            onCrash(String((ev && ev.reason && ev.reason.message) || ev.reason || 'rejection'));
        });
    }

    // ------------------------------------------------------------------
    // Menu shells (called by the MENU_TREE entries in app.js).
    // ------------------------------------------------------------------
    function stRun() {
        if (running) return;               // one run at a time; the LCD shows the state
        running = true;
        var rep = freshReport();
        saveReport(rep);
        // Deferred one macrotask on purpose. The normal kickoff is the menu's
        // confirm screen: menuOk() calls the action, THEN re-renders and backs
        // out - which repaints the softkey profile (ENTER becomes menuOk(),
        // the top row becomes Exit/Back/arrows) AFTER the action returned. A
        // synchronous start would close the menu and then have those follow-up
        // renders re-paint the bed underneath the running suite. One tick
        // later the menu flow is complete, and runAll's own menu-close (if
        // any) is final.
        setTimeout(function () { runAll(rep, 0); }, 0);   // 0 = fast mode; observe passes dwell
    }

    function stMenuItems() {
        var rep = loadReport();
        var items = [
            ['Run self-test', 'st_run'],
            ['Report', 'st_report'],
        ];
        if (rep && rep.failures && rep.failures.length) items.push(['Failures', 'st_fails']);
        items.push(['Copy report', 'st_copy']);
        items.push(['Save to file', 'st_file']);
        items.push(['Clear results', 'st_clear']);
        return items;
    }

    function esc(s) {
        return String(s).replace(/[&<>]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c];
        });
    }
    function fmtAge(at) {
        var s = Math.max(0, Math.round((Date.now() - at) / 1000));
        if (s < 90) return s + 's ago';
        if (s < 5400) return Math.round(s / 60) + 'm ago';
        if (s < 172800) return Math.round(s / 3600) + 'h ago';
        return Math.round(s / 86400) + 'd ago';
    }

    function stReportLines() {
        var rep = loadReport();
        if (!rep)
            return '<p>No self-test has been run on this device.</p>' +
                   '<p class="menu-hint">Menu \\u203A Self-test \\u203A Run self-test starts one.</p>';
        var c = rep.counts;
        var html = '<p><b>' + esc(rep.status.toUpperCase()) + '</b> &middot; suite ' +
                   esc(rep.suiteVersion) + ' &middot; ' + fmtAge(rep.startedAt) + '</p>' +
                   '<p>pass <b>' + c.pass + '</b> &nbsp; fail <b>' + c.fail + '</b>' +
                   (c.skip ? ' &nbsp; skip <b>' + c.skip + '</b>' : '') +
                   ' &nbsp; of <b>' + allCases().length + '</b></p>';
        // Width-truncated passes are passes, but the circumstance belongs on
        // the screen: a narrow window that shortened some lines is exactly
        // what a reader needs to know to trust the count.
        if (c.widthTrunc)
            html += '<p class="menu-hint">' + c.widthTrunc +
                    ' passed via the deep copy \u2014 the row was too narrow to print ' +
                    'the full value, the stored one is correct.</p>';
        if (rep.viewport)
            html += '<p class="menu-hint">run in ' + rep.viewport.w + '\u00D7' +
                    rep.viewport.h + ' @ ' + rep.viewport.dpr +
                    'x, ' + rep.viewport.fitChars + ' chars per row</p>';
        if (rep.status === 'running')
            html += '<p class="menu-hint">A run is in flight: ' + esc(String(rep.current)) +
                    '. Results shown are what reached storage before it.</p>';
        if (rep.status === 'aborted')
            html += '<p class="menu-hint">The run ended early \\u2014 the page or script died ' +
                    'mid-case. Everything above is stored; the calculator was repaired from ' +
                    'its snapshot if one was held.</p>';
        return html;
    }

    function stFailPage() {
        var rep = loadReport();
        if (!rep || !rep.failures || !rep.failures.length)
            return '<p>No failures in the stored report.</p>';
        return rep.failures.map(function (f) {
            return '<p><b>' + esc(f.id) + '</b><br>' +
                   '<span class="menu-hint">' + esc(f.note || '') + '</span></p>';
        }).join('');
    }

    // Clipboard export: the readable story first, then the raw blob after a
    // marker, so pasting it anywhere carries both halves.
    function reportText() {
        var rep = loadReport() || freshReport();
        var head = 'PocketRPN self-test report\n' +
                   'status: ' + rep.status + '   suite: ' + rep.suiteVersion +
                   '   run: ' + rep.runId + '\n' +
                   'pass ' + rep.counts.pass + '   fail ' + rep.counts.fail +
                   '   skip ' + rep.counts.skip + '\n\n';
        var lines = (rep.results || []).map(function (r) {
            return r[1] + '  ' + r[0] + (r[2] ? '   -- ' + r[2] : '');
        }).join('\n');
        return head + lines + '\n\n--- RAW ---\n' + JSON.stringify(exportable(rep));
    }

    // What leaves the device: everything a formatter needs, minus the
    // pre-run calculator snapshot. The snapshot is recovery data - it lives
    // in localStorage for the crash path and the repair, and it holds the
    // user's own stack and registers, which have no business riding along in
    // a report pasted into some other tool.
    function exportable(rep) {
        var o = {};
        for (var k in rep) if (k !== 'snapshot') o[k] = rep[k];
        return o;
    }

    function stCopyReport() {
        var text = reportText();
        var done = function () { flashCpy(); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () {
                if (legacyCopy(text)) done();
            });
        } else if (legacyCopy(text)) done();
    }
    function legacyCopy(text) {
        try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }
    // The CPY lamp is the app's own confirmation idiom. Through the bridge's
    // host-aware lamp access, not the bare document: in a pop-out the device
    // lives in another document and document.getElementById finds nothing.
    function flashCpy() {
        window.__selftest.flashLamp('ann-cpy', 1200);
    }

    function stSaveFile() {
        try {
            var rep = loadReport() || freshReport();
            var blob = new Blob([JSON.stringify(exportable(rep), null, 1)],
                                { type: 'application/json' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'pocketrpn-selftest-' + rep.runId + '.json';
            document.body.appendChild(a);
            a.click();
            setTimeout(function () {
                URL.revokeObjectURL(a.href);
                if (a.parentNode) a.parentNode.removeChild(a);
            }, 0);
            // The download is the action's feedback; a single tap means no
            // confirm screen, so the LCD says what happened.
            if (window.__selftest && window.__selftest.toast)
                window.__selftest.toast('Report saved', 1400);
        } catch (e) { /* blocked: the clipboard route covers it */ }
    }

    function stClearReport() {
        try { localStorage.removeItem(REPORT_KEY); } catch (e) { }
    }

    // A stored report whose run never finished: the menu surfaces this, the
    // snapshot inside it repairs the machine. No dialog - the Report screen
    // says it plainly.
    function interruptedReport() {
        var rep = loadReport();
        return (rep && rep.status === 'running') ? rep : null;
    }

    // Boot: a stored report whose status is 'running' belongs to a page that
    // no longer exists - this script only runs at load, and a run can only be
    // in flight on the page that started it. Mark it aborted so the Report
    // screen tells the truth ("ended early") instead of claiming a run is in
    // flight that cannot be. The calculator itself needs no repair from here:
    // session and prefs saves are held off during a run, so the user's stored
    // session is pre-run state and the normal boot restores it intact.
    (function staleRunCheck() {
        var rep = loadReport();
        if (rep && rep.status === 'running') {
            rep.status = 'aborted';
            rep.endedAt = rep.endedAt || Date.now();
            rep.current = null;
            rep.results.push(['<runner>', 'F',
                'interrupted by app restart - results up to this point are stored']);
            saveReport(rep);
        }
    })();

    return {
        CASES: CASES,
        allCases: allCases,
        SUITE_VERSION: SUITE_VERSION,
        stRun: stRun,
        stMenuItems: stMenuItems,
        stReportLines: stReportLines,
        stFailPage: stFailPage,
        stCopyReport: stCopyReport,
        stSaveFile: stSaveFile,
        stClearReport: stClearReport,
        interruptedReport: interruptedReport,
        reportText: reportText,
    };
})();
