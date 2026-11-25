/* PocketRPN user interface: the LCD, the keypad, the menu, and the wiring to the
   engine.

   Classic script (not a module) so inline onclick= handlers work and file://
   launches work. Load order: decimal.min.js, engine.js, then this file.
   All math, constants, snapping and formatting live in engine.js. */
    /** The numeric core; see engine.js for what each member does. */
    const Eng = RPN.Engine;

    // The documentation renderer; see md.js. The markdown subset, the docs.js
    // parser, and escHtml (shared with the stack/register/user-function markup)
    // all live there now; app.js aliases them so the call sites below stay as
    // they were. None of these is an inline-onclick target - docLink is, and it
    // stays a function declaration here - so script-scoped aliases are safe.
    const { escHtml, md, mdInline, docChannel, DOCS, DOCS_LOADED, docHtml } = RPN.MD;

    // Live view of the engine's stack array (mutated in place, never reassigned;
    // use Eng.clearStack() to empty it).
    const stack = Eng.stackRef();
    let currentInput = "";
    let cursorPos = 0;
    let fnMode = false;
    let invMode = false;
    let pendingNegative = false;
    let lastCalc = false;
    let maxSeenHeight = 0;   // tallest visible height ever measured = real full-screen height
    let refWidth = 0;        // width that reference was taken at (orientation guard)
    let chromeHeight = 0;    // browser UI (URL bar/toolbar) currently covering the page
    let lastLayoutKey = '';

    // Character budget of one LCD row; measured by fitToViewport, passed to the
    // engine with Eng.setFitChars.
    let LCD_FIT_CHARS = Infinity;


    // Armed modifier: null | 'sto' | 'rcl'. While set, digit keys select a
    // register instead of typing, and every digit key shows a corner tag.
    let stoMode = null;

    // All arithmetic uses decimal.js (vendored), not IEEE 754 doubles:
    // exact decimal representation, guard digits kept across chained
    // operations, and no fixed exponent range.


    // --- Preferences store ---------------------------------------------------
    // One JSON blob in localStorage, validated and clamped on load; a corrupt
    // blob silently yields defaults. All writes go through savePrefs(), and
    // storage failures (private mode, quota) are swallowed.
    const PREFS_KEY = 'rpn-prefs-v1';

    // Pref fields that live on `prefs` (the formatter and lamps read them there)
    // but are persisted in the SESSION blob under a 'Remember ...' flag. Map of
    // pref field -> owning flag; savePrefs strips them, loadPrefs deletes stored
    // copies whose flag is off.
    const SESSION_OWNED = { engNotation: 'rememberNotation', fracMode: 'rememberFrac',
                            entryMode: 'rememberEntryMode' };
    // ---------------------------------------------------------------------
    // LCD shape constants and detents. Declared up here because MENU_TREE reads
    // LCD_RATIO_LABELS at build time.
    // ---------------------------------------------------------------------
    const LCD_RATIO_DEFAULT = 1.75;      // 7:4, w:h
    const LCD_RATIO_MIN = 1.30;
    const LCD_RATIO_MAX = 3.20;
    // Fixed detent list (no free numeric entry); MIN/MAX clamp stored values.
    const LCD_RATIO_VALUES = [1.30, 1.50, 1.75, 2.00, 2.40, 2.80];
    const LCD_RATIO_LABELS = ['13:10', '3:2', '7:4', '2:1', '12:5', '14:5'];
    // Landscape hosts only the flat end of the ratio family (a tall panel there
    // squeezes the function block). Fixed, hand-approved list.
    const LCD_RATIO_WIDE_VALUES = [2.00, 2.40, 2.80];
    const LCD_RATIO_WIDE_LABELS = ['2:1', '12:5', '14:5'];
    function lcdRatioName(v) {
        let best = 0, bd = Infinity;
        for (let i = 0; i < LCD_RATIO_VALUES.length; i++) {
            const dd = Math.abs(LCD_RATIO_VALUES[i] - v);
            if (dd < bd) { bd = dd; best = i; }
        }
        return LCD_RATIO_LABELS[best];
    }

    // Key-feedback modes. Declared up here because MENU_TREE (built at load,
    // long before the buzz section runs) names them in its row definitions.
    const HAPTIC_MODES = ['off', 'vibrate', 'click', 'auto'];
    const HAPTIC_MODE_LABELS = ['Off', 'Vibrate', 'Click', 'Auto'];
    function hapticModeName(m) {
        const i = HAPTIC_MODES.indexOf(m);
        return i < 0 ? HAPTIC_MODE_LABELS[3] : HAPTIC_MODE_LABELS[i];
    }

    const PREFS_DEFAULTS = {
        displayDigits: 15,     // significant digits the LCD shows (1..30)
        internalDigits: 40,    // guard digits kept internally (8..64)
        sciLargeAt: 15,        // integer positions before scientific (1..64)
        sciSmallZeros: 5,      // leading zeros tolerated before scientific (0..30)
        editSciZeros: 0,       // edit-window padding zeros before exponent form (0 = never)
        engNotation: false,    // engineering exponents (multiples of 3)
        // Stack display form: 'dec' decimal, 'mix' mixed number (1 3/4),
        // 'impr' improper fraction (7/4). Display only.
        fracMode: 'dec',
        // Entry mode: 'rpn' stack machine, or 'alg' algebraic expression entry.
        entryMode: 'rpn',
        lcdBright: 3,          // LCD backlight detent 1-5 (3 = x1.00, the factory look)
        lcdContrast: 3,        // LCD contrast detent 1-5 (3 = x1.00, the factory look)
        // Key-press feedback: 'off', 'vibrate', 'click', or 'auto' - the
        // factory choice, motor where the platform has one, click elsewhere.
        hapticMode: 'auto',
        kbdHints: false,       // corner badges naming each key's computer-key shortcut
        stackLines: 5,         // requested LCD stack levels (3..9)
        // Menu copy line count (the menu's own pinch detent; MENU_LINES table).
        // Always persisted - there is no settings row and no remember-flag for
        // it: the gesture is the control, the memory is invisible.
        menuLines: 4,          // detent index into MENU_LINES (10 copy lines)
        // LCD shape, width:height ratio. A fixed value per orientation keeps
        // every proportion (panel -> stack window -> row pitch -> font) on one
        // source. Retunable under Menu > Preferences > Screen.
        lcdRatioPortrait: 1.75,
        // Landscape only hosts the flat shapes (LCD_RATIO_WIDE_VALUES).
        lcdRatioLandscape: 2.40,
        // 'Stored settings' family - what the app remembers across launches.
        rememberZoom: true,    // pinch writes through to stackLines
        rememberAngle: true,   // Deg/Rad returns; off = always start Deg
        rememberNotation: true,// Sci/Eng returns; off = always start Scientific
        rememberFrac: true,    // DEC/MIX/FRA returns; off = always start Decimal
        rememberEntryMode: true, // RPN/ALG returns; off = always start RPN
        rememberRegisters: true, // STO registers return; off = ten empty slots
        rememberStack: true,   // the stack itself returns; off = empty LCD
        rememberHistory: true, // the ALG formula and CMD line rings return; off = both empty
        rememberFunctions: true, // the named user functions return; off = all empty
        welcomeArmed: true,    // fresh machine: the card shows until a key is used
    };
    let prefs = Object.assign({}, PREFS_DEFAULTS);
    // Write gate: savePrefs() refuses to run before loadPrefs() has loaded the
    // stored blob, so factory defaults can never be written over it.
    let prefsLoaded = false;

    function clampPrefs(p) {
        const n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
        const b = (v, d) => (typeof v === 'boolean') ? v : d;
        p.displayDigits = Math.max(1, Math.min(30, Math.round(n(p.displayDigits, PREFS_DEFAULTS.displayDigits))));
        p.internalDigits = Math.max(8, Math.min(64, Math.round(n(p.internalDigits, PREFS_DEFAULTS.internalDigits))));
        p.sciLargeAt = Math.max(1, Math.min(64, Math.round(n(p.sciLargeAt, PREFS_DEFAULTS.sciLargeAt))));
        p.sciSmallZeros = Math.max(0, Math.min(30, Math.round(n(p.sciSmallZeros, PREFS_DEFAULTS.sciSmallZeros))));
        p.editSciZeros = Math.max(0, Math.min(60, Math.round(n(p.editSciZeros, PREFS_DEFAULTS.editSciZeros))));
        // Internal digits must exceed display digits by a margin.
        if (p.internalDigits < p.displayDigits + 2)
            p.internalDigits = Math.min(64, p.displayDigits + 2);
        p.engNotation = b(p.engNotation, PREFS_DEFAULTS.engNotation);
        if (['dec', 'mix', 'impr'].indexOf(p.fracMode) < 0)
            p.fracMode = PREFS_DEFAULTS.fracMode;
        if (['rpn', 'alg', 'cmd'].indexOf(p.entryMode) < 0)
            p.entryMode = PREFS_DEFAULTS.entryMode;
        p.lcdBright = Math.max(1, Math.min(5, Math.round(n(p.lcdBright, PREFS_DEFAULTS.lcdBright))));
        p.lcdContrast = Math.max(1, Math.min(5, Math.round(n(p.lcdContrast, PREFS_DEFAULTS.lcdContrast))));
        if (HAPTIC_MODES.indexOf(p.hapticMode) < 0)
            p.hapticMode = PREFS_DEFAULTS.hapticMode;
        p.kbdHints = b(p.kbdHints, PREFS_DEFAULTS.kbdHints);
        // Stack levels: the LCD_STEPS table runs 3..9; a glass too short for
        // the stored count simply shows fewer lines (see lcdLayout).
        p.stackLines = Math.max(3, Math.min(9, Math.round(n(p.stackLines, PREFS_DEFAULTS.stackLines))));
        // The menu-line detent lives as an INDEX into MENU_LINES (11 default),
        // never as a raw line count - the table owns the legal set.
        p.menuLines = Math.max(0, Math.min(MENU_LINES.length - 1,
            Math.round(n(p.menuLines, PREFS_DEFAULTS.menuLines))));
        // Stored shapes are clamped into the legal band.
        p.lcdRatioPortrait = Math.max(LCD_RATIO_MIN, Math.min(LCD_RATIO_MAX,
            n(p.lcdRatioPortrait, PREFS_DEFAULTS.lcdRatioPortrait)));
        // Landscape shapes snap to the nearest entry of the fixed list
        // (log-space distance).
        {
            const want = n(p.lcdRatioLandscape, PREFS_DEFAULTS.lcdRatioLandscape);
            let best = LCD_RATIO_WIDE_VALUES[0], bd = Infinity;
            for (let i = 0; i < LCD_RATIO_WIDE_VALUES.length; i++) {
                const dd = Math.abs(Math.log(LCD_RATIO_WIDE_VALUES[i] / want));
                if (dd < bd) { bd = dd; best = LCD_RATIO_WIDE_VALUES[i]; }
            }
            p.lcdRatioLandscape = best;
        }
        p.rememberZoom = b(p.rememberZoom, PREFS_DEFAULTS.rememberZoom);
        p.rememberAngle = b(p.rememberAngle, PREFS_DEFAULTS.rememberAngle);
        p.rememberNotation = b(p.rememberNotation, PREFS_DEFAULTS.rememberNotation);
        p.rememberFrac = b(p.rememberFrac, PREFS_DEFAULTS.rememberFrac);
        p.rememberEntryMode = b(p.rememberEntryMode, PREFS_DEFAULTS.rememberEntryMode);
        p.rememberRegisters = b(p.rememberRegisters, PREFS_DEFAULTS.rememberRegisters);
        p.rememberStack = b(p.rememberStack, PREFS_DEFAULTS.rememberStack);
        p.rememberHistory = b(p.rememberHistory, PREFS_DEFAULTS.rememberHistory);
        p.rememberFunctions = b(p.rememberFunctions, PREFS_DEFAULTS.rememberFunctions);
        // Migrate the retired showWelcome flag to welcomeArmed.
        if ('showWelcome' in p) {
            if (p.showWelcome === false) p.welcomeArmed = false;
            delete p.showWelcome;
        }
        p.welcomeArmed = b(p.welcomeArmed, PREFS_DEFAULTS.welcomeArmed);
        return p;
    }

    function loadPrefs() {
        // Clean up retired storage key.
        try { localStorage.removeItem('rpn-orient-shapes-v1'); } catch (e) { }
        try {
            const raw = localStorage.getItem(PREFS_KEY);
            if (raw) {
                const stored = JSON.parse(raw);
                // The retired boolean haptics pref becomes the mode dial:
                // on was always auto's job, off stays off.
                if (stored.hapticMode === undefined && stored.haptics !== undefined)
                    stored.hapticMode = stored.haptics ? 'auto' : 'off';
                delete stored.haptics;
                const o = Object.assign({}, PREFS_DEFAULTS, stored);
                // Drop session-owned fields whose remember-flag is off, so a
                // stale copy in the prefs blob cannot leak back in.
                for (const k in SESSION_OWNED) {
                    if (!o[SESSION_OWNED[k]]) delete o[k];
                }
                prefs = clampPrefs(o);
            }
        } catch (e) { /* absent, blocked, or corrupt: defaults stand */ }
        // Open the write gate; if storage was unreadable, defaults are the truth.
        prefsLoaded = true;
    }

    function savePrefs() {
        // Session-owned fields are stripped here - see SESSION_OWNED.
        if (!prefsLoaded) return;   // before loadPrefs() every write is a clobber
        // A self-test run mutates prefs in memory (knownState pins, per-case
        // conditions) and key-driven cases press the very toggles that save
        // here - Fn+degRad, Fn+cursor - so without this gate a run could
        // leave ENG notation or a changed fraction view persisted in the
        // user's blob after restart. The run's snapshot restores memory; the
        // persisted blob must never have been written in the first place.
        if (selfTestRunning) return;
        try {
            const o = Object.assign({}, prefs);
            for (const k in SESSION_OWNED) delete o[k];
            localStorage.setItem(PREFS_KEY, JSON.stringify(o));
        } catch (e) { }
    }

    // --- Session store -------------------------------------------------------
    // The 'Stored settings' toggles govern this separate blob. Each remembered
    // thing is one field, written only while its flag is on; turning a flag off
    // deletes its field on the next save, and restoreSession skips fields whose
    // flag is off. New mode-style prefs must join SESSION_OWNED and grow a flag.
    const SESSION_KEY = 'rpn-session-v1';
    // Boot guard: saves are disabled until boot completes, so the startup
    // repaint cannot stamp an empty stack over the stored one.
    let sessionBooting = true;
    // Self-test guard: while a built-in run is in flight, session saves are
    // held off so test state never reaches the user's stored session. The
    // runner (selftest.js) sets this through the bridge; declared here
    // because saveSession reads it.
    var selfTestRunning = false;

    function loadSessionRaw() {
        try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || {}; }
        catch (e) { return {}; }
    }

    // Cheap and idempotent: reads the existing blob, overwrites only the
    // fields the flags allow, writes back.
    function saveSession() {
        if (sessionBooting) return;
        // A self-test run holds the machine in a known state of its own; the
        // user's session must not be stamped with test-stack numbers. The
        // runner lifts this at the end, after restore().
        if (selfTestRunning) return;
        try {
            const s = loadSessionRaw();
            if (prefs.rememberAngle) s.angle = Eng.getAngleMode();
            else delete s.angle;
            if (prefs.rememberNotation) s.eng = prefs.engNotation;
            else delete s.eng;
            if (prefs.rememberFrac) s.frac = prefs.fracMode;
            else delete s.frac;
            if (prefs.rememberEntryMode) s.entry = prefs.entryMode;
            else delete s.entry;
            // Keyed and extended registers are saved or deleted together.
            if (prefs.rememberRegisters) {
                s.regs = Array.from({ length: Eng.KEYED_REGISTERS },
                    (_, i) => { const v = Eng.regGet(i); return v === null ? null : storedText(v); });
                // Extended registers serialized as [key, value] pairs, so the
                // blob stays proportional to how many are filled.
                s.xregs = Eng.extRegEntries()
                    .map(function (kv) { return [kv[0], storedText(kv[1])]; });
            } else {
                delete s.regs;
                delete s.xregs;
            }
            if (prefs.rememberStack)
                s.stack = stack.map(v => storedText(v));
            else delete s.stack;
            // The line-mode history rings ride the same flag family: the
            // entries are plain strings (the line's own text, glyphs and
            // all), capped at the ring maximums on the way out.
            if (prefs.rememberHistory) {
                s.algHist = algHistory.slice(0, ALG_HISTORY_MAX);
                s.cmdHist = cmdHistory.slice(0, CMD_HISTORY_MAX);
            } else {
                delete s.algHist;
                delete s.cmdHist;
            }
            // Named user functions ride their own flag: [name, body, desc]
            // triples, sorted by name.
            if (prefs.rememberFunctions) {
                s.ufns = Eng.ufnEntries();
            } else {
                delete s.ufns;
            }
            localStorage.setItem(SESSION_KEY, JSON.stringify(s));
        } catch (e) { }
    }

    // Runs once at startup, after loadPrefs/applyPrefs and before the first
    // paint. Each field is validated independently.
    function restoreSession() {
        const s = loadSessionRaw();
        if (prefs.rememberAngle && (s.angle === 'deg' || s.angle === 'rad'))
            Eng.setAngleMode(s.angle);
        if (prefs.rememberNotation && typeof s.eng === 'boolean')
            prefs.engNotation = s.eng;
        if (prefs.rememberEntryMode &&
            (s.entry === 'rpn' || s.entry === 'alg' || s.entry === 'cmd'))
            prefs.entryMode = s.entry;
        // Validated against the mode ring rather than trusted: a hand-edited or
        // half-written blob must not be able to put fracMode somewhere the
        // formatter has no branch for.
        if (prefs.rememberFrac && ['dec', 'mix', 'impr'].indexOf(s.frac) >= 0)
            prefs.fracMode = s.frac;
        if (prefs.rememberRegisters && Array.isArray(s.regs)) {
            for (let i = 0; i < 10 && i < s.regs.length; i++) {
                if (s.regs[i] === null || s.regs[i] === undefined) continue;
                try { Eng.regSet(i, new Decimal(s.regs[i])); } catch (e) { }
            }
        }
        // SSTO/SRCL registers. Each pair validated on its own, in the same
        // refuse-the-bad-item-keep-the-rest spirit as the fields above: one
        // corrupt key or value must not sink the bank. A key is accepted only if
        // it really is a safe integer and really is stored as a finite number -
        // localStorage is editable, and regSet would happily file nonsense that
        // SRCL then hands out as a value.
        if (prefs.rememberRegisters && Array.isArray(s.xregs)) {
            for (const kv of s.xregs) {
                if (!Array.isArray(kv) || kv.length !== 2) continue;
                const k = Number(kv[0]);
                if (!Number.isSafeInteger(k)) continue;
                try { Eng.regSet(k, new Decimal(kv[1])); } catch (e) { }
            }
        }
        if (prefs.rememberStack && Array.isArray(s.stack)) {
            for (const v of s.stack) {
                try { stack.push(new Decimal(v)); } catch (e) { break; }
            }
        }
        // The history rings, refuse-the-bad-entry-keep-the-rest like every
        // field above: one corrupt entry must not sink the ring. Entries are
        // the line's own text - any non-empty string is a valid formula or
        // command line; the tokenizer judges them at commit time, exactly as
        // it judges a freshly typed line.
        if (prefs.rememberHistory) {
            algHistory = ringFromStored(s.algHist, ALG_HISTORY_MAX);
            cmdHistory = ringFromStored(s.cmdHist, CMD_HISTORY_MAX);
        }
        // Named user functions: [name, body, desc] triples (older blobs may
        // carry [name, body] pairs - the description loads empty). The name
        // must still satisfy the identifier rule and still be unspoken (a
        // name that has become a built-in word since the blob was written is
        // dropped, not loaded into shadow); the body a non-empty string, like
        // every stored line; the description any string.
        if (prefs.rememberFunctions && Array.isArray(s.ufns)) {
            for (const pair of s.ufns) {
                if (!Array.isArray(pair) || (pair.length !== 2 && pair.length !== 3)) continue;
                const name = pair[0];
                if (typeof name !== 'string' || !Eng.ufnNameOk(name)) continue;
                if (Eng.ufnNameTaken(name)) continue;
                if (typeof pair[1] !== 'string' || pair[1] === '') continue;
                const desc = (pair.length === 3 && typeof pair[2] === 'string') ? pair[2] : '';
                Eng.ufnSet(name, pair[1], desc);
            }
        }
    }

    // A stored ring: an array of non-empty strings, capped at the ring
    // maximum, anything else (a corrupt blob, a foreign field) an empty ring.
    function ringFromStored(v, max) {
        if (!Array.isArray(v)) return [];
        const out = [];
        for (const e of v) {
            if (typeof e !== 'string' || e === '') continue;
            out.push(e);
            if (out.length >= max) break;
        }
        return out;
    }

    // ------------------------------------------------------------------
    // THE KEYPAD - data, not markup.
    //
    // Every key is described once, in the RPN_KEYPAD spec in keypad.js
    // (loaded ahead of this file): classes, data attributes, inline handler
    // string, the four modifier faces (Normal / Inv / Fn / Fn+Inv), and the
    // keyboard shortcut character per face. buildKeypad() instantiates the
    // spec into #keys-fn / #keys-num before anything reads a button; the
    // modifier painter, the menu softkeys, the shortcut maps and the hint
    // marks all derive from that one spec.
    //
    // Handler strings, not function references: the pop-out window moves the
    // live nodes into another document and re-publishes the globals there,
    // and an inline attribute travels with the node.
    // ------------------------------------------------------------------
    function keypadCells() {
        const cells = [];
        for (const grp of RPN_KEYPAD.groups)
            for (const cell of grp.cells) {
                if (cell.buttons) cells.push(...cell.buttons);
                else cells.push(cell);
            }
        return cells;
    }
    const KEYPAD_CELLS = keypadCells();

    /** The spec entry for a data-func name, or null. */
    function keyById(id) {
        for (const k of KEYPAD_CELLS) if (k.func === id) return k;
        return null;
    }

    // The keypad as a flat key list, for coverage checks and the self-test
    // suite: every key the spec defines, in DOM order, with the faces it can
    // show. Self-test cases name keys through this (see selftest.js), so a
    // renamed or removed key is caught by the suite's own bookkeeping rather
    // than by a case silently pressing nothing.
    function keypadKeys() {
        const out = [];
        for (const grp of RPN_KEYPAD.groups)
            for (const cell of grp.cells) {
                const cells = cell.subgrid ? cell.buttons : [cell];
                for (const k of cells) out.push(k);
            }
        return out;
    }

    // Markup labels allowed through as HTML at build time (the log base-y
    // subscript and the mode-key pairs); a stray '<' stays text. Mirrors
    // LABEL_HTML_ALLOWLIST and must stay equal to it.
    const BUILD_LABEL_HTML = [
        /^log<sub>y<\/sub>\(x\)$/,
        /^<span class="mode-text deg">Deg<\/span>\/<span class="mode-text rad">Rad<\/span>$/,
        /^<span class="mode-text sci">Sci<\/span>\/<span class="mode-text eng">Eng<\/span>$/,
        /^<span class="mode-text rpn">RPN<\/span>\/<span class="mode-text alg">ALG<\/span>$/,
        /^<span class="mode-text cmd">CMD<\/span>$/,
    ];
    function buildKeyEl(k) {
        const btn = document.createElement('button');
        if (k.cls) btn.className = k.cls;
        if (k.id) btn.id = k.id;
        if (k.func) btn.setAttribute('data-func', k.func);
        if (k.reg !== undefined && k.reg !== null) btn.setAttribute('data-reg', String(k.reg));
        if (k.onclick) btn.setAttribute('onclick', k.onclick);
        if (k.title) btn.title = k.title;
        if (k.aria) btn.setAttribute('aria-label', k.aria);
        const face = k.faces ? k.faces[0] : null;
        const label = face ? face[0] : k.label;
        if (label !== undefined && label !== null) {
            const text = String(label);
            if (BUILD_LABEL_HTML.some(re => re.test(text))) btn.innerHTML = text;
            else btn.textContent = text;
        }
        return btn;
    }
    function buildKeypad() {
        for (const grp of RPN_KEYPAD.groups) {
            const host = document.getElementById(grp.id);
            if (!host) continue;
            for (const cell of grp.cells) {
                if (cell.subgrid) {
                    const div = document.createElement('div');
                    div.setAttribute('style', cell.style);
                    for (const k of cell.buttons) div.appendChild(buildKeyEl(k));
                    host.appendChild(div);
                } else {
                    host.appendChild(buildKeyEl(cell));
                }
            }
        }
    }
    buildKeypad();

    // Repaint list for updateButtonStates(): [dataFunc, normal, inv, fn, fnInv],
    // each face a [label, handler] pair or null.
    const KEYFACE_LIST = KEYPAD_CELLS
        .filter(k => k.faces)
        .map(k => [k.func,
                   k.faces[0] || null, k.faces[1] || null,
                   k.faces[2] || null, k.faces[3] || null]);

    updateDegRadBtnState();


    const stackDisplay = hostId('stack');
    // Entry line: scroll window, text child, overflow chips (.entry-view in CSS).
    const entryView = hostId('entry-view');
    const entryText = hostId('entry-text');
    const ovfLeft = hostId('ovf-left');
    const ovfRight = hostId('ovf-right');

    // Width reserved for the '…' overflow chips when keeping the cursor in view.
    const OVF_W = 16;

    // Update the UI
    function updateDisplay() {
        // Render Stack with Position Numbers aligned to bottom
        let html = '';
        const stackSize = stack.length;
        
//        stack.forEach((val, index) => {
	for (let i = stackSize - 1; i >= 0; i--) {
	    const val = stack[i];
            const level = stackSize - i - 1; 
	    // data-level drives the deep-copy tap on the label (the copy listener
	    // resolves it against the live stack, so re-renders can never go stale).
	    if (level == 0 && lastCalc == true)
		html += `<div class="stack-item"><span class="stack-pos copy-rail" data-level="${level}">${level}:</span><span class="stack-val stack-0-val">${Eng.fmtDisplay(val)}</span></div>`;
	    else
		html += `<div class="stack-item"><span class="stack-pos copy-rail" data-level="${level}">${level}:</span><span class="stack-val">${Eng.fmtDisplay(val)}</span></div>`;
        }
        stackDisplay.innerHTML = html;
        
        // Render Current Input with cursor position indicator and pending negative sign
        const beforeCursor = currentInput.substring(0, cursorPos);
        const afterCursor = currentInput.substring(cursorPos);

        // Cursor is an empty span drawn by CSS (#caret), measured by
        // keepCursorInView().
        const minus = (pendingNegative && currentInput === "") ? '-' : '';
        entryText.innerHTML = escHtml(minus + beforeCursor) +
                              '<span id="caret"></span>' + escHtml(afterCursor);
        keepCursorInView();
        saveSession();
    }

    // A stored function's row preview: the body truncated to one line's worth
    // of tokens, the same right-aligned grammar the register browser's rowText
    // uses. A line is already plain text - no formatting, no truncation of
    // digits - just the row's width limit.
    const FN_PREVIEW_MAX = 22;
    function fnPreview(body) {
        const s = String(body);
        return s.length > FN_PREVIEW_MAX ? s.slice(0, FN_PREVIEW_MAX - 1) + '\u2026' : s;
    }

    // Scroll the entry window so the cursor stays visible, with room for the
    // overflow chips.
    function keepCursorInView() {
        if (!entryView || !entryText) return;
        const caret = hostId('caret');
        const over = entryView.scrollWidth - entryView.clientWidth;
        if (over <= 0) {
            entryView.scrollLeft = 0;      // everything fits: auto margin right-aligns
        } else if (caret) {
            const cr = caret.getBoundingClientRect();
            const vr = entryView.getBoundingClientRect();
            if (cr.left < vr.left + OVF_W) {
                entryView.scrollLeft -= (vr.left + OVF_W - cr.left);
            } else if (cr.right > vr.right - OVF_W) {
                entryView.scrollLeft += (cr.right - vr.right + OVF_W);
            }
        }
        updateOvf();
    }

    // Light the chips only over edges where text really continues.
    function updateOvf() {
        if (!entryView || !ovfLeft || !ovfRight) return;
        const over = entryView.scrollWidth - entryView.clientWidth;
        const sl = entryView.scrollLeft;
        ovfLeft.classList.toggle('on', over > 0 && sl > 1);
        ovfRight.classList.toggle('on', over > 0 && sl < over - 1);
    }

    // Anchor the entry view at the front of a programmatically placed value
    // (pi, e, recalls): if the text overflows, park the cursor before the
    // most-significant digit so the head of the number stays visible. Typed
    // keystrokes keep riding the right edge.
    function anchorEntryStart() {
        updateDisplay();          // must render first: overflow measures in DOM
        if (entryView &&
            entryView.scrollWidth > entryView.clientWidth && cursorPos > 0) {
            // After the sign for negatives, so a keystroke cannot splice in
            // ahead of it.
            cursorPos = signLen();
            updateDisplay();      // re-render with the caret at the MSB
        }
    }

    // Canonical text form of a value: what the session blob stores and what
    // recall writes into the entry line. Plain digits whenever every significant
    // digit fits the register; exponent form only for values that genuinely
    // cannot be written out (more significant digits than the register holds, or
    // magnitude past twice the register width).
    function storedText(v) {
        if (!(v instanceof Decimal)) v = new Decimal(v);
        if (v.isNaN() || !v.isFinite() || v.isZero()) return v.toString();
        if (v.sd() > Eng.getPrecision()) return v.toString();
        const limit = 2 * Eng.getPrecision();
        if (v.e > limit || (-v.e - 1) > limit) return v.toString();
        // toFixed(n) gives n DECIMAL PLACES, not n significant digits: a small
        // value like 6.62607015e-34 needs 33 leading zeros before its first
        // significant digit, so 40 places hold only 7 of its 9 digits. When
        // the plain form cannot carry every significant digit, fall back to
        // toString() - exponent form is lossless at any magnitude. Without
        // this guard the session blob and the self-test's deep copy both
        // silently lose digits for very small (or, via the e > limit arm,
        // very large) values.
        const placesNeeded = v.sd() + Math.max(0, -v.e - 1);
        if (placesNeeded > Eng.getPrecision()) return v.toString();
        let s = v.toFixed(Eng.getPrecision());
        if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
        return s;
    }

    // Count of placeholder zeros in a value's plain text (trailing and after
    // the decimal point; zeros between significant digits do not count).
    function padZeros(v) {
        const trailing = Math.max(0, v.e + 1 - v.sd());
        const leading = v.e < 0 ? (-v.e - 1) : 0;
        return trailing + leading;
    }

    // Exponent form at full internal precision (not the display width).
    function sciFullText(v) {
        const dp = Math.max(0, v.sd() - 1);       // sd-1 places == all sig digits
        let s = v.toExponential(dp);
        const at = s.indexOf('e');
        let m = s.slice(0, at);
        if (m.indexOf('.') >= 0) m = m.replace(/0+$/, '').replace(/\.$/, '');
        return m + s.slice(at);
    }

    // Text for a value recalled into the edit window: storedText() plus one
    // rule - when the plain form is mostly placeholder zeros (above the
    // EDIT_SCI_ZEROS threshold), write it in exponent form instead
    // (20000000000000000000 -> '2e+19'). Applied on recall only; typed text is
    // never reformatted. EDIT_SCI_ZEROS = 0 disables compaction (0 means OFF,
    // not 'tolerate no zeros').
    function recallText(v) {
        if (!(v instanceof Decimal)) v = new Decimal(v);
        if (EDIT_SCI_ZEROS > 0 && !v.isNaN() && v.isFinite() && !v.isZero()
            && padZeros(v) > EDIT_SCI_ZEROS) {
            return sciFullText(v);
        }
        return storedText(v);
    }

    // Put a stored value into the entry line at full internal precision
    // (edit -> enter, RCL -> enter, Lst X -> enter round-trip all guard digits).
    function recallToEntry(v) {
        currentInput = recallText(v);
        cursorPos = currentInput.length;   // fits-case: caret after the value
        pendingNegative = false;           // a '-' in the text is the value's own
        anchorEntryStart();
    }

    // Entry line gestures, one state machine:
    //   tap        -> cursor under the finger
    //   drag       -> pan the window sideways
    //   hold       -> paste the clipboard (LONG_PRESS_MS discriminates tap
    //                 from hold)
    // Text selection is suppressed (touch-action:none, user-select:none).
    const LONG_PRESS_MS = 450;
    (function attachEntryPan() {
        if (!entryView) return;
        let startX = 0, startScroll = 0, pid = null, panning = false, downAt = 0;
        let holdTimer = null, pasted = false;

        // Hold fires on the timer (box darkens at the moment of the action) and
        // is cancelled by the first move over the drag threshold.
        const disarmHold = () => { clearTimeout(holdTimer); holdTimer = null; };

        entryView.addEventListener('pointerdown', (e) => {
            if (pid !== null) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            startX = e.clientX; startScroll = entryView.scrollLeft;
            pid = e.pointerId; panning = false; pasted = false;
            downAt = Date.now();
            disarmHold();                         // one clean timeline per press
            holdTimer = setTimeout(() => {
                holdTimer = null;
                if (panning || pid === null) return;
                pasted = true;                    // remember it for pointerup
                entryView.classList.add('paste-armed');
                setTimeout(() => entryView.classList.remove('paste-armed'), 180);
                pasteIntoEntry();
            }, LONG_PRESS_MS);
        });
        entryView.addEventListener('pointermove', (e) => {
            if (e.pointerId !== pid) return;
            const dx = e.clientX - startX;
            if (!panning) {
                if (Math.abs(dx) < 6) return;      // a tap, not a drag
                panning = true;
                disarmHold();                      // it is a pan now, not a hold
                entryView.setPointerCapture(pid);
            }
            entryView.scrollLeft = startScroll - dx;
            updateOvf();
            e.preventDefault();
        });
        // A release that never crossed the drag threshold and never reached the
        // hold time was a tap: put the cursor where it landed.
        entryView.addEventListener('pointerup', (e) => {
            if (e.pointerId === pid) {
                // Read the timer before clearing it: holdTimer being null means
                // the hold already fired (a paste keeps the cursor it set).
                const held = holdTimer !== null;
                disarmHold();
                if (!panning && !pasted && held) placeCursorAt(e.clientX);
            }
            if (e.pointerId === pid) pid = null;
        });
        entryView.addEventListener('pointercancel', (e) => {
            if (e.pointerId === pid) { disarmHold(); pid = null; }
        });

        // Mouse wheel pans the entry window (overflow:hidden means no native
        // scrolling). ctrl+wheel is left to the LCD zoom handler.
        entryView.addEventListener('wheel', (e) => {
            if (e.ctrlKey) return;             // pinch: the glass handler owns it
            const over = entryView.scrollWidth - entryView.clientWidth;
            if (over <= 0) return;             // nothing to pan
            const dx = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            const px = dx * (e.deltaMode === 1 ? 16
                            : e.deltaMode === 2 ? entryView.clientWidth
                                                : 1);
            if (px === 0) return;
            e.preventDefault();
            entryView.scrollLeft = Math.max(0, Math.min(over, entryView.scrollLeft + px));
            updateOvf();
        }, { passive: false });
    })();

    // --- the copy rail -------------------------------------------------------
    // Tap the rail at the left of the stack rows (or the entry line) to copy a
    // value to the clipboard at full stored precision.
    const entryCopyBtn = hostId('entry-copy');

    function entryCopyText() {
        if (currentInput !== '') return currentInput;
        // Nothing typed: copy the top of the stack instead.
        const v = stack[stack.length - 1];
        return v === undefined ? '' : storedText(v);
    }

    function copyEntryValue() {
        const text = entryCopyText();
        if (text === '') return;                   // nothing anywhere to copy
        copyToClipboard(text).then(ok =>
            ok ? flashLamp(['ann-full', 'ann-cpy'], 1200) : flashErr());
    }

    // One press, one copy - deliberately NOT attachAutoRepeat, whose contract is
    // 'fire on press and swallow the click'. That is right for a cursor key, but
    // this is a <button>, and a button already knows how to say 'the gesture was
    // abandoned': drag off or pointercancel and it never fires a click at all.
    // Copying on pointerdown would write the clipboard for a press the user took
    // back, so the action rides the click and only the shade follows the finger.
    if (entryCopyBtn) {
        // The shade lives on .pressed (set here, cleared by the window-level
        // pointerup below), NOT on :active: a press that is cancelled - which is
        // what a scroll or a drag-off does to a button - must leave no trace.
        const press = () => entryCopyBtn.classList.add('pressed');
        const lift  = () => entryCopyBtn.classList.remove('pressed');
        entryCopyBtn.addEventListener('pointerdown', (e) => {
            // The rail is the one part of the entry strip that is NOT a gesture
            // surface, so its press never enters the pan/tap state machine - and
            // it must not start a text-selection drag along the edge either.
            e.preventDefault(); e.stopPropagation();
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            press();
        });
        // Bound to the HOST window so the listener still fires in the pop-out.
        hostWindow().addEventListener('pointerup', lift);
        hostWindow().addEventListener('pointercancel', lift);
        // Copy rides the click (covers finger, mouse and keyboard activation).
        entryCopyBtn.addEventListener('click', (e) => {
            e.preventDefault();
            copyEntryValue();
            entryCopyBtn.blur();      // keep later Enter/Space from re-firing it
        });
    }

    // --- clipboard in and out of the edit line ------------------------------
    function sanitizeClipboardText(raw) {
        // Split into [sign][mantissa][exponent] and rebuild only legal parts:
        // a paste must never become a different number or leave the line in an
        // untypable state.
        let s = String(raw).replace(/[^0-9.eE+-]/g, '');   // digits, dot, exponent, sign
        if (!/[0-9]/.test(s)) return '';
        const neg = s.startsWith('-');
        const eAt = s.toLowerCase().indexOf('e');
        let mant = eAt < 0 ? s : s.slice(0, eAt);
        let expo = eAt < 0 ? '' : s.slice(eAt + 1);
        // Mantissa: at most one '.', no signs inside it.
        mant = mant.replace(/[-+]/g, '');
        const dAt = mant.indexOf('.');
        if (dAt >= 0) mant = mant.slice(0, dAt + 1) + mant.slice(dAt + 1).replace(/\./g, '');
        // Exponent: optional sign and digits; a malformed exponent is discarded
        // whole rather than repaired into a different value.
        const em = /^(e|E)?([+-]?)(\d+)/.exec(expo);
        expo = (em && em[3]) ? (em[2] || '') + em[3] : '';
        if (!/[0-9]/.test(mant)) {
            // '.5' is legal, but an exponent with no mantissa is not.
            if (!expo || !/\d/.test(expo)) return '';
            mant = '1';
        }
        s = mant + (expo ? 'e' + expo : '');
        return (neg && /[0-9]/.test(s) ? '-' : '') + s;
    }

    // The ALG paste alphabet: everything the tokenizer accepts, kept verbatim
    // (the tokenizer normalizes at ENTER). Must grow with the expression
    // alphabet. A clipboard with nothing numeric in it pastes as nothing.
    const ALG_PASTE_SYMS = '\u03C0\u03C4\u03C6\u03B3\u221A\u0127\u03C3\u03B5\u03BC\u03B1\u2080\u2091\u209A\u2098\u2090';
    function sanitizeAlgClipboardText(raw) {
        let s = String(raw).replace(new RegExp('[^0-9a-zA-Z.eE+\u2212\u00D7\u00F7^(),\t -' + ALG_PASTE_SYMS + ']', 'g'), '');
        if (!new RegExp('[0-9' + ALG_PASTE_SYMS + ']').test(s)) return '';
        return s;
    }

    // Paste into the entry line. `raw` is the text when the caller already has
    // it; otherwise read the clipboard ourselves. A rejected read suggests
    // Ctrl-V.
    function pasteIntoEntry(raw) {
        const finish = (v) => {
            // Sanitize before committing anything, so an unusable clipboard
            // never pushes the entry onto the stack.
            if (algOn()) {
                // ALG paste splices at the cursor like typing; ENTER's tokenizer
                // judges the line.
                const aText = sanitizeAlgClipboardText(v == null ? '' : v);
                if (aText === '') { flashErr(); return; }
                currentInput = currentInput.slice(0, cursorPos) + aText + currentInput.slice(cursorPos);
                cursorPos += aText.length;
                updateDisplay();
                return;
            }
            const text = sanitizeClipboardText(v == null ? '' : v);
            if (text === '') { flashErr(); return; }   // nothing usable to paste
            // Commit, then land: a paste is a whole value ("12" + paste "34" =
            // two stack entries), never spliced into the current number.
            // handleEnter() rather than commitForOp(): nothing can refuse after
            // this point, and a pending commit would be handed back by the next
            // unrelated refusal.
            if (currentInput !== "" && currentInput !== "-") handleEnter();
            appendNum(text);
        };
        if (raw !== undefined) { finish(raw); return; }
        const byHand = () =>
            // Permission refused, insecure context, or no readText support.
            () => { flashErr(); showToast('Hold again, or use Ctrl-V', 1800); };
        if (navigator.clipboard && navigator.clipboard.readText) {
            navigator.clipboard.readText().then(finish, byHand());
        } else {
            byHand()();
        }
    }

    // Read-only clipboard read for the Ctrl-V fallback. Returns a promise of
    // string-or-null; never throws, never writes.
    function readClipboardText() {
        if (navigator.clipboard && navigator.clipboard.readText)
            return navigator.clipboard.readText().catch(() => null);
        return Promise.resolve(null);
    }

    // Map a horizontal screen position in the entry line to a cursor index by
    // walking character-boundary Range rects over the text nodes.
    function placeCursorAt(clientX) {
        if (currentInput === '') return;           // only one place for it
        const el = hostId('entry-text');
        if (!el) return;
        const nodes = [];
        for (const n of el.childNodes)
            if (n.nodeType === 3 && n.data.length) nodes.push(n);
        if (!nodes.length) return;

        let best = 0, bestD = Infinity, acc = 0;   // acc: input chars consumed
        const r = document.createRange();
        for (const n of nodes) {
            for (let i = 0; i <= n.data.length; i++) {
                let x;
                if (i < n.data.length) {           // left edge of char i
                    r.setStart(n, i); r.setEnd(n, i + 1);
                    x = r.getBoundingClientRect().left;
                } else {                           // right edge of the last char
                    r.setStart(n, i - 1); r.setEnd(n, i);
                    x = r.getBoundingClientRect().right;
                }
                const d = Math.abs(x - clientX);
                if (d < bestD) { bestD = d; best = acc + i; }
            }
            acc += n.data.length;
        }
        // Exponent markers are atomic tokens: land after the pair, never
        // between 'e' and its sign.
        if (markerAt(currentInput, best - 1)) best++;
        // Never left of a leading sign (same wall as the ← key).
        cursorPos = Math.max(signLen(), Math.min(currentInput.length, best));
        updateDisplay();                           // keepCursorInView scrolls to it
    }

    /**
     * Append one key or whole value to the entry line at the cursor.
     * Multi-character inserts (constants, pastes) anchor the view at the
     * value's front.
     */
    function appendNum(num) {
        if (algOn()) {
            // ALG: insert at the cursor; the tokenizer judges the line at ENTER.
            algExitSelection();        // typing ends formula selection
            const char = String(num);
            currentInput = currentInput.slice(0, cursorPos) + char + currentInput.slice(cursorPos);
            cursorPos += char.length;
            updateDisplay();
            return;
        }
        if (cmdOn()) {
            // CMD: the character lands at the cursor exactly as typed. The
            // line is space-delimited, so there is no leading-zero rewrite
            // and no pending sign: a token's own text is what it is, and the
            // spacing around it is the user's job (or the token keys'
            // auto-spacing's). A real edit ends the history walk.
            cmdExitSelection();
            const char = String(num);
            currentInput = currentInput.slice(0, cursorPos) + char + currentInput.slice(cursorPos);
            cursorPos += char.length;
            updateDisplay();
            return;
        }
        // One decimal point per number, mantissa only.
        if (num === '.') {
            const eAt = currentInput.indexOf('e');
            const mantissa = eAt < 0 ? currentInput : currentInput.substring(0, eAt);
            if (mantissa.indexOf('.') >= 0) return;      // this number has one already
            if (eAt >= 0 && cursorPos > eAt) return;     // cursor is inside the exponent
        }

        if (currentInput === "0" && num !== "." && typeof num === 'string' &&
            num != "e+" && num != "e-") currentInput = "";
        
        const char = String(num);
        currentInput = currentInput.substring(0, cursorPos) + char + currentInput.substring(cursorPos);
        cursorPos += char.length;

        // Apply a pending minus when real digits arrive.
        if (pendingNegative && /^[0-9.]/.test(char)) {
            if (!currentInput.startsWith('-')) {
                currentInput = "-" + currentInput;
                cursorPos++;
            }
            pendingNegative = false;
        }

        // Multi-char inserts anchor at the front (see anchorEntryStart);
        // single keystrokes keep the right-edge scroll.
        if (char.length > 1) anchorEntryStart();
        else updateDisplay();
    }


    // --- undo for a refused operation ---------------------------------------
    // Operators and stack operations commit the entry line before working. A
    // refusal must undo that commit too: `5 +` on an empty stack lights ERR and
    // hands the 5 back in the entry line rather than eating it. commitForOp()
    // replaces the commit line and remembers the push, and runRefused() wraps
    // the operation so a refusal hands the value back through Edit's own route.
    // ERR means nothing happened, including to your typing.
    let pendingCommit = null;      // { value, refused } while an op is in flight
    let commitUndoArmed = false;   // true only inside a runRefused() body

    // Drop-in replacement for `if (currentInput !== "") handleEnter();`.
    // A lone "-" counts as EMPTY (a sign in progress, not an entry).
    function commitForOp() {
        if (currentInput === "" || currentInput === "-") return false;
        handleEnter();
        // Only if it really landed: ENTER drops a malformed line (the orphaned
        // marker left by backspacing "5e+3"), and that should stay dropped.
        if (stack.length > 0) pendingCommit = { value: stack[stack.length - 1] };
        return true;
    }

    // Mark the in-flight commit as refused; called by flashErr(). No-op when
    // nothing is armed.
    function commitUndo() {
        if (commitUndoArmed && pendingCommit !== null) pendingCommit.refused = true;
    }

    // Run an operation body with the undo armed; on refusal the committed value
    // is recalled into the entry line.
    function runRefused(body) {
        commitUndoArmed = true;
        try {
            body();
        } finally {
            if (pendingCommit !== null && pendingCommit.refused) {
                recallFromStack(pendingCommit.value);
            }
            commitUndoArmed = false; pendingCommit = null;
        }
    }

    // Edit's move: pop, then recall at full precision. The pop is identity-
    // guarded so a mismatched top of stack is left alone.
    function recallFromStack(v) {
        if (stack.length > 0 && stack[stack.length - 1] === v) stack.pop();
        recallToEntry(v);
        updateDisplay();
    }

    // Insert a library constant (π/e keys and every Constants-menu row). A
    // constant is a VALUE: a pending entry line is committed first ("2 pi" =
    // two stack entries). A lone '-' is the exception - it is the head of the
    // negative constant being typed, so appendNum inserts into it.
    function insertConst(num) {
        if (cmdOn()) {
            // CMD: the constant's symbol when it has one (the line's tokenizer
            // resolves it back to the library value), decimal text otherwise -
            // inserted auto-spaced like any other token.
            let txt = String(num);
            const sym = Eng.symbolForText(txt);
            if (sym) txt = sym;
            cmdInsertToken(txt);
            return;
        }
        if (algOn()) {
            // ALG: insert the constant's expression token when it has one
            // (CONST_SYMBOLS); the tokenizer resolves it back to the library
            // value at ENTER. Constants without an unambiguous token arrive as
            // decimal text.
            algExitSelection();
            let txt = String(num);
            const sym = Eng.symbolForText(txt);
            if (sym) txt = sym;
            currentInput = currentInput.slice(0, cursorPos) + txt + currentInput.slice(cursorPos);
            cursorPos += txt.length;
            updateDisplay();
            return;
        }
        if (currentInput !== "" && currentInput !== "-") handleEnter();
        appendNum(num);
    }

    // --- ALG/CMD register tokens: SSTO( and SRCL( -----------------------------
    // In the line modes the registers are the NON-interactive verbs: insert
    // the call token at the cursor; the engine resolves SSTO(n, v) and
    // SRCL(n) at ENTER. 'SSTO(' / 'SRCL(' are atomic to backspace and the
    // cursor. The interactive STO/RCL pair is the RPN side's alone.
    function insertRegToken(fn) {
        algExitSelection();        // typing ends formula selection
        currentInput = currentInput.slice(0, cursorPos) + fn + currentInput.slice(cursorPos);
        cursorPos += fn.length;
        updateDisplay();
    }

    // Clear Current Entry (C)
    function handleClear() {
        cancelStoArm();   // 'stop what you're doing' also covers an armed pick
        algExitSelection();
        cmdExitSelection();
        currentInput = "";
        cursorPos = 0;
        pendingNegative = false;
        updateDisplay();
    }

    // All Clear - clears stack and input, including a pending minus sign.
    function handleAllClear() {
        cancelStoArm();   // an armed pick pointing at a stack that no longer
        Eng.clearStack();   // exists must not survive it; registers do
        Eng.setLastX(null);
        algExitSelection();
        cmdExitSelection();
        currentInput = "";
        cursorPos = 0;
        pendingNegative = false;
        updateDisplay();
    }

    // Edit - pop from stack into edit window. A mover: it does NOT touch lastX
    // (only consuming operators store into Lst X, per the HP rule).
    function handleEdit() {
        if (cmdOn()) {
            // CMD: edit jumps to the ring's head - the newest command line -
            // stashing the line at the fresh slot (the same idiom ALG uses).
            // Inv + the cursor pair or the hardware arrows walk the ring
            // (see cmdHistStep), so the stack-verb top row stays the
            // stack-verb top row here.
            if (cmdHistory.length > 0) {
                if (!cmdSelecting) cmdFresh = currentInput;
                cmdSelecting = true;
                cmdHistIdx = 0;
                currentInput = cmdHistory[0];
                cursorPos = currentInput.length;
                updateDisplay();
            }
            return;
        }
        if (algOn()) {
            // ALG edit: jump to the ring's head - the newest formula -
            // stashing whatever was in the line at the fresh slot. A second
            // press re-jumps (idempotent); up steps back out to the stash.
            // An empty history recalls nothing.
            if (algHistory.length === 0) return;
            if (!algSelecting) algFresh = currentInput;
            algSelecting = true;
            algHistIdx = 0;
            algLoadFormula(0);
            return;
        }
        if (currentInput !== "") {
            handleEnter();
        }
        
        if (stack.length > 0) recallToEntry(stack.pop());
    }

    /* --- keypad operations -------------------------------------------------
       Every stack-changing key: commit the entry line, run the engine
       operation, repaint (updateDisplay also saves the session). A refusal
       leaves the stack unchanged and lights ERR. */

    /** Run one engine operation and repaint; a refusal reports itself first. */
    function runOp(op) {
        const r = op();
        // Engine operations report refusal as a returned value; refuse() lights
        // ERR and arms the entry-line undo via flashErr().
        if (!r.ok) refuse(r.error);
        updateDisplay();
        return r;
    }

    function handleEnter() {
        if (algOn()) { algEnter(); return; }
        if (cmdOn()) {
            // ENTER is SPACE on the command line - the delimiter between
            // tokens. Fn on it runs the whole line through the engine.
            if (fnMode) cmdCommitLine();
            else cmdInsertSpace();
            return;
        }
        // ENTER commits the entry line; half-typed exponent forms are trimmed
        // ("2e+", "-e-15") and a line that still will not parse is dropped.
        if (currentInput === '') { updateDisplay(); return; }
        const entry = currentInput.replace(/^(-?)e[+-]/, '$1').replace(/e[+-]?$/i, '');
        if (!Eng.enter(entry).ok) pendingNegative = false;
        currentInput = ''; cursorPos = 0;
        updateDisplay();
    }

    function handleOp(operator) {
        if (algOn()) { algInsertOp(operator); return; }   // infix token, no commit
        if (cmdOn()) { cmdInsertToken(ALG_OP_GLYPH[operator] || operator); return; }
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.binaryOp(operator)); } finally { lastCalc = false; }
        });
    }

    function calcFunc(name) {
        if (algOn()) {
            // Root/power keys insert their operator glyphs (√, ³√, ^2, ^3);
            // everything else inserts a function-call token 'name(' with the
            // cursor inside. No auto-close paren. '^' chains are right-
            // associative, and the buffer holds exactly what the display shows.
            algExitSelection();
            const ALG_GLYPH = { sqrt: '\u221A', cbrt: '\u00B3\u221A',
                                pow2: '^2', pow3: '^3' };
            const txt = ALG_GLYPH[name] || (name + '(');
            currentInput = currentInput.slice(0, cursorPos) + txt + currentInput.slice(cursorPos);
            cursorPos += txt.length;
            updateDisplay();
            return;
        }
        if (cmdOn()) {
            // CMD: the function's NAME is the token - postfix, no parentheses.
            // The flat spellings the engine speaks (sqrt, pow2, ...) go in
            // exactly as typed, auto-spaced like any other token.
            cmdInsertToken(name);
            return;
        }
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.unaryFunc(name)); } finally { lastCalc = false; }
        });
    }

    // The Functions menu's binary twin of calcFunc: the same commit/refuse/
    // repaint discipline, operands off the stack in spoken order (Y first, X
    // last), Lst X following X exactly as arithmetic does.
    function calcFunc2(name) {
        if (algOn()) {
            // The Functions menu's binary half: in ALG the key inserts the
            // call token - name( - and the arguments are typed with the
            // expression row's comma between them, exactly like root( and
            // logBase(. The stack is never touched.
            algExitSelection();
            algInsertFuncText(name + '(');
            return;
        }
        if (cmdOn()) { cmdInsertToken(name); return; }
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.func2(name)); } finally { lastCalc = false; }
        });
    }

    // Run a stored function body from the RPN side: the operands are already
    // on the stack (the user placed them), so selecting the function executes
    // its body against them. Same commit/refuse/repaint discipline as calcFunc:
    // a pending entry commits first, and a refusal hands it back. The body is
    // a CMD line, so it runs through the engine's cmdRun - atomic, with the
    // machine's own refusal wording.
    function runStoredBody(body) {
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.cmdRun(body)); } finally { lastCalc = false; }
        });
    }
    // A User Functions row (RPN) runs its body against the stack.
    function runUserFunction(name) {
        const body = Eng.ufnGet(name);
        if (body === null) { flashErr(); return; }   // vanished under us
        runStoredBody(body);
    }

    /* Movers cannot refuse (an HP machine does nothing when given too few
       levels), so ERR stays dark for them. */
    function mover(op) {
        if (algOn()) {
            // ALG: a pending expression commits by evaluation first; a
            // malformed expression refuses and the stack does not move.
            if (!algCommitExpression()) return;
            runOp(op);
            return;
        }
        // CMD: the top row files the mover's VERB into the line - the engine
        // word the operation speaks (dup, drop, rollDown, nPick, ...), which
        // is what the line's tokenizer reads back at run time. The cap wears
        // the glyph (roll\u2193); the line carries the word (rollDown), the same
        // way the sin key's cap says 'sin' and the line receives the token.
        // A macro is a stack sequence, and the row is where the verbs live;
        // the stack itself is untouched until the line runs.
        if (cmdOn()) {
            const word = CMD_MOVER_WORD.get(op);
            if (word) cmdInsertToken(word);
            return;
        }
        if (currentInput !== '') handleEnter();
        runOp(op);
    }

    // The engine word each stack operation files into a CMD line. The engine
    // function uniquely names the verb - the face that produced it is already
    // encoded in which function fired - so no face lookup is needed here.
    const CMD_MOVER_WORD = new Map([
        [Eng.dup, 'dup'],        [Eng.over, 'over'],
        [Eng.swap, 'swap'],      [Eng.drop, 'drop'],
        [Eng.nip, 'nip'],        [Eng.tuck, 'tuck'],
        [Eng.rollDown, 'rollDown'], [Eng.rollUp, 'rollUp'],
        [Eng.rotDown, 'rotDown'],   [Eng.rotUp, 'rotUp'],
        [Eng.nPick, 'nPick'],    [Eng.nDrop, 'nDrop'],
        [Eng.nRollDown, 'nRollDown'], [Eng.nRollUp, 'nRollUp'],
        [Eng.pushDepth, 'depth'], [Eng.negate, 'neg'],
    ]);

    function handleDup() { mover(Eng.dup); }
    function handleOver() { mover(Eng.over); }
    function handleSwap() { mover(Eng.swap); }
    function handleDrop() { mover(Eng.drop); }
    function handleNip() { mover(Eng.nip); }
    function handleTuck() { mover(Eng.tuck); }
    function handleRollDown() { mover(Eng.rollDown); }
    function handleRollUp() { mover(Eng.rollUp); }
    function handleRotDown() { mover(Eng.rotDown); }
    function handleRotUp() { mover(Eng.rotUp); }
    function handleDepth() { mover(Eng.pushDepth); }
    function handleNegateStack() { mover(Eng.negate); }
    // ALG percent family: '%' is a postfix operator read as divide-by-100
    // (200% = 2); Inv inserts '*100'; %Δ inserts the pctChg( call.
    function handlePercent() {
        if (algOn()) {
            algExitSelection();
            currentInput = currentInput.slice(0, cursorPos) + '%' + currentInput.slice(cursorPos);
            cursorPos++;
            updateDisplay();
            return;
        }
        if (cmdOn()) { cmdInsertToken('%'); return; }
        mover(Eng.percent);
    }
    function handlePercentInv() {
        if (algOn()) {
            algExitSelection();
            currentInput = currentInput.slice(0, cursorPos) + '*100' + currentInput.slice(cursorPos);
            cursorPos += 4;
            updateDisplay();
            return;
        }
        if (cmdOn()) {
            // CMD: the multiply-by-100 files as the postfix pair "100 *" -
            // the operands in the order the stack consumes them.
            cmdInsertToken('100 *');
            return;
        }
        mover(Eng.percentInv);
    }

    /* Operations that take their count or second operand off the stack first.
       They can refuse (a bad index, a zero base), so they arm the entry-line
       undo like arithmetic. */
    function countedOp(op) {
        if (algOn()) {
            // Evaluate the pending expression first; a malformed one refuses
            // and the counted op does not run.
            if (!algCommitExpression()) return;
            runRefused(() => { runOp(op); });
            return;
        }
        if (cmdOn()) { runRefused(() => { runOp(op); }); return; }
        commitForOp();
        runRefused(() => { runOp(op); });
    }

    // The n-variants are top-row faces too, so in CMD they file their verb
    // like every other stack key (the count is a token of the line / a value
    // on the stack when the line runs), rather than acting on the stack the
    // instant the key is pressed.
    function handleNPick() { if (cmdOn()) { cmdInsertToken('nPick'); return; } countedOp(Eng.nPick); }
    function handleNDrop() { if (cmdOn()) { cmdInsertToken('nDrop'); return; } countedOp(Eng.nDrop); }
    function handleNRollDown() { if (cmdOn()) { cmdInsertToken('nRollDown'); return; } countedOp(Eng.nRollDown); }
    function handleNRollUp() { if (cmdOn()) { cmdInsertToken('nRollUp'); return; } countedOp(Eng.nRollUp); }
    function handlePctChange() {
        if (algOn()) { algInsertFuncText('pctChg('); return; }
        if (cmdOn()) { cmdInsertToken('pctChg'); return; }
        countedOp(Eng.percentChange);
    }
    // x'th root (Inv on xʸ): in ALG it is the two-argument function
    // root(index, radicand), index typed first; in CMD the word, with the
    // operands spoken onto the stack in order.
    function handleRoot() {
        if (algOn()) { algInsertFuncText('root('); return; }
        if (cmdOn()) { cmdInsertToken('root'); return; }
        countedOp(Eng.root);
    }
    // log base y of x (Fn on xʸ): the two-argument function logBase(base, x)
    // in ALG; the word in CMD, argument first and base last as the stack
    // consumes them.
    function handleLogY() {
        if (algOn()) { algInsertFuncText('logBase('); return; }
        if (cmdOn()) { cmdInsertToken('logBase'); return; }
        countedOp(Eng.logBase);
    }

    /** Insert a function-call token ("name(") at the cursor as one unit. */
    function algInsertFuncText(txt) {
        currentInput = currentInput.slice(0, cursorPos) + txt + currentInput.slice(cursorPos);
        cursorPos += txt.length;
        updateDisplay();
    }

    // Recall Last X
    function handleLastX() {
        if (cmdOn()) {
            // CMD: the last result's value joins the line as a token, at full
            // precision, auto-spaced like any other.
            if (Eng.getLastX() !== null) cmdInsertToken(recallText(Eng.getLastX()));
            return;
        }
        if (algOn()) {
            // ALG: inserts the last result's value into the expression at the
            // cursor, at full precision.
            if (Eng.getLastX() !== null) {
                algExitSelection();
                const txt = recallText(Eng.getLastX());
                currentInput = currentInput.slice(0, cursorPos) + txt + currentInput.slice(cursorPos);
                cursorPos += txt.length;
                updateDisplay();
            }
            return;
        }
        if (Eng.getLastX() !== null) recallToEntry(Eng.getLastX());
    }

    // --- STO / RCL ---------------------------------------------------------
    // STO arms a store, Inv-STO (RCL) arms a recall. Arming puts the keypad into
    // register-pick mode: every digit button grows a corner tag coloured by
    // occupancy (orange = holds a value, dim = empty). Invalid picks are silent
    // no-ops that keep the arm. While STO is armed '.' grows a 'Clear' tag;
    // digits then clear single registers and ⌫ wipes all ten.
    // Store leaves the value on the stack and never touches lastX; recall writes
    // into the entry line, replacing whatever was being typed.
    function armSto(mode) {
        stoMode = mode;
        const rootEl = hostRoot();
        rootEl.classList.toggle('sto-armed', mode === 'sto');
        rootEl.classList.toggle('rcl-armed', mode === 'rcl');
        rootEl.classList.toggle('clr-armed', mode === 'clr');
        paintRegTags();
    }

    // Mirror register occupancy onto the digit buttons (.reg-filled) whenever a
    // pick is armed. Digit buttons only name 0-9; clearing the extended
    // registers is clearEveryRegister()'s job.
    function paintRegTags() {
        hostAll('.btn-num[data-reg]').forEach((b) => {
            b.classList.toggle('reg-filled',
                                Eng.regGet(Number(b.dataset.reg)) !== null);
        });
    }

    function cancelStoArm() {
        if (stoMode === null) return;
        armSto(null);
    }

    // STO: commit a pending entry first, then arm. Arming is unconditional
    // (even with an empty stack) because the armed state is also how you reach
    // clearing registers ('.' -> Clear).
    function handleSto() {
        // ALG: insert the SSTO( call token; no arming. The line modes carry
        // the NON-interactive register verbs on the main and Inv faces (see
        // MODE_OVERLAYS); the interactive STO/RCL pair is the RPN side's alone.
        if (algOn()) { insertRegToken('SSTO('); return; }
        // CMD: the key's main face is FSTO (see MODE_OVERLAYS.cmd), so this
        // branch is the hardware 'S' shortcut's route - it captures the line
        // and opens the naming field (see handleFsto).
        if (cmdOn()) { handleFsto(); return; }
        if (stoMode === 'sto') { cancelStoArm(); return; }   // pressing it again disarms
        if (currentInput !== "") {
            handleEnter();
        }
        armSto('sto');
    }

    function handleRcl() {
        if (algOn()) { insertRegToken('SRCL('); return; }   // ALG: see handleSto
        // CMD: the key's Inv face is FRCL; the hardware 'S' under Inv opens
        // the function recall's list too.
        if (cmdOn()) { handleFrcl(); return; }    // CMD: see handleSto
        if (stoMode === 'rcl') { cancelStoArm(); return; }
        if (currentInput !== "") {
            handleEnter();
        }
        armSto('rcl');
    }

    // --- FSTO / FRCL: user functions. FSTO captures the CURRENT LINE
    // (the whole edit window, trimmed) and opens the menu's naming flow -
    // the alpha keypad over the LCD - where the line is filed under a name
    // the machine can speak (the engine's user-function space, never the
    // registers), then through an optional description field. A blank line
    // is a refusal: there is no body to name. The row's e mark runs the
    // same two fields over an existing function. FRCL opens the User
    // Functions list in pull-body mode: selecting a
    // row splices its body into the entry line at the cursor, auto-spaced
    // like any token. The line is never committed or cleared by either.
    function handleFsto() {
        if (!cmdOn()) { cmdInsertToken('FSTO'); return; }   // unreachable: faces gate this
        const line = currentInput.trim();
        if (line === '') { refuse('Nothing to store - the line is empty'); return; }
        ufnPendingBody = line;
        ufnPendingName = null;
        ufnEditName = null;              // a creation visit, never an edit
        ufnCase = false; ufnFn = false;
        ufnPullBody = false;
        menuTextFor = null;                 // force a fresh empty buffer
        openMenu();
        menuPath.push('functions', 'uf_name');
        menuSel = 0;
        renderMenu();
    }

    function handleFrcl() {
        if (!cmdOn()) { cmdInsertToken('FRCL'); return; }   // unreachable: faces gate this
        ufnCase = false; ufnFn = false;
        ufnPullBody = true;
        openMenu();
        menuPath.push('functions', 'uf_list');
        menuSel = 0;
        renderMenu();
    }

    // --- SSTO / SRCL: register number from the stack ------------------------
    // SSTO and RCL take their register from a digit key (0-9); these take it
    // from X, so any integer names a register. Direct actions, no arming.
    //
    // SSTO  Y value, X number -> registers[X] = Y, BOTH consumed   (stack -2)
    // SRCL  X number          -> X replaced by registers[X]        (depth same)
    //
    // Neither touches lastX. Every failure is flashErr() with the stack exactly
    // as it was: these peek and validate before removing anything.
    function regNumberFromStack(v) {
        // Validate a candidate register number; returns null if it cannot name
        // one. Must be the Decimal isInteger() method, not Number.isInteger().
        if (!v.isInteger()) return null;
        // Bound to MAX_SAFE_INTEGER: past it two distinct values can collapse
        // to one JS number and silently share a register.
        const n = v.toNumber();
        return Number.isSafeInteger(n) ? n : null;
    }

    function handleSsto() {
        cancelStoArm();                 // a direct action cannot leave a pick armed
        // ALG: SSTO is a stack verb with no stack to verb; the SSTO( token
        // subsumes it.
        if (algOn()) { insertRegToken('SSTO('); return; }
        // CMD: the verb joins the line; the number is a token of the line too.
        if (cmdOn()) { cmdInsertToken('SSTO'); return; }
        commitForOp();
        runRefused(() => {
            if (stack.length < 2) { flashErr(); return; }     // need value AND number
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }           // not an integer: nothing moved
            Eng.regSet(n, stack[stack.length - 2]);              // Y is the value
            stack.length -= 2;                               // consume both
            updateDisplay();
            showLcdNotice('Sto ' + n, 1200);
        });
    }

    // SCLR - Inv on C. Consumes X as a register number and empties that
    // register: the stack loses exactly one level.
    //
    // Clearing an already-empty register succeeds (unlike SRCL, which must
    // refuse an empty register). Errors: nothing on the stack, or a number
    // that cannot name a register - both leave the stack untouched.
    function handleSclr() {
        cancelStoArm();                          // a direct action leaves no pick armed
        // CMD: the verb joins the line; the number is a token of the line too.
        if (cmdOn()) { cmdInsertToken('SCLR'); return; }
        // ALG: SCLR consumes the register number off the stack (countedOp
        // pattern).
        if (algOn()) {
            if (!algCommitExpression()) return;
            runRefused(() => {
                if (stack.length < 1) { flashErr(); return; }
                const n = regNumberFromStack(stack[stack.length - 1]);
                if (n === null) { flashErr(); return; }
                stack.pop();
                Eng.regSet(n, null);
                updateDisplay();
            });
            return;
        }
        commitForOp();
        runRefused(() => {
            if (stack.length < 1) { flashErr(); return; }
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }   // cannot name a register: X survives
            stack.pop();                         // the number is consumed either way
            Eng.regSet(n, null);                     // clearing an empty one succeeds
            updateDisplay();
        });
    }

    function handleSrcl() {
        // CMD: the SRCL face arms the REGISTER recall pick - the digit keys
        // grow Rcl tags and a digit recalls that register's value into the
        // command line, to edit and re-save (FRCL is the function recall:
        // it opens the User Functions list and splices a body in).
        // Pressing it again disarms. The SSTO face still files its token; the
        // SRCL token route stays in the engine for lines that carry it.
        if (cmdOn()) {
            if (stoMode === 'rcl') { cancelStoArm(); return; }
            armSto('rcl');
            return;
        }
        cancelStoArm();                 // a direct action cannot leave a pick armed
        // ALG: the SRCL( token is the only register recall (see handleSsto).
        if (algOn()) { insertRegToken('SRCL('); return; }
        commitForOp();
        runRefused(() => {
            if (stack.length < 1) { flashErr(); return; }
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }
            // Checked before consuming: an empty register means X survives.
            const v = Eng.regGet(n);
            if (v === null) { flashErr(); return; }
            stack[stack.length - 1] = v;    // consume the number, push the value
            updateDisplay();
        });
    }

    // The digit that finishes an armed pick. Shared by the keypad listener
    // below and the keyboard handler. Failure paths stay armed silently.
    function completeStoArm(n) {
        if (stoMode === 'sto') {
            if (stack.length < 1) return;               // nothing to store: stay armed
            Eng.regSet(n, stack[stack.length - 1]);         // value stays on the stack
            cancelStoArm();                             // tags vanish...
            showLcdNotice('Sto ' + n, 1200);            // ...the glass echoes Sto n
        } else if (stoMode === 'rcl') {
            const v = Eng.regGet(n);
            if (v === null) return;                     // empty register: stay armed
            recallToEntry(v);                           // full digits into the entry line
            if (cmdOn()) cmdExitSelection();            // a recall is a real edit: end the walk
            cancelStoArm();
        } else if (stoMode === 'clr') {
            // Stay in clear mode: the tag dimming is the confirmation.
            Eng.regSet(n, null);
            paintRegTags();
            return;
        }
        updateDisplay();
    }

    // ⌫ while in clear mode: empty the ten keyed registers (0-9) only. Stays
    // armed so all ten tags dim at once. The wider wipe (every register,
    // including SSTO numbers) lives behind Menu > Registers > Clear all.
    function clearKeyedRegisters() {
        Eng.clearKeyedRegisters();
        paintRegTags();
    }

    // Capture-phase listener for keypad taps while a register pick is armed:
    //   digit button  -> complete/clear the pick
    //   '.'           -> store flow: toggle clear mode
    //   ⌫             -> clear mode: clear the ten keyed registers
    //   STO key       -> its own handler decides
    //   anything else -> disarm, then the key acts normally
    hostEl('.keypad').addEventListener('click', (e) => {
        if (stoMode === null) return;
        const btn = e.target.closest ? e.target.closest('button') : null;
        if (!btn) return;
        if (btn.dataset && btn.dataset.func === 'sto') return;   // handleSto/handleRcl decide
        if (btn.id === 'key-dot' && stoMode !== 'rcl') {
            e.stopPropagation();
            armSto(stoMode === 'sto' ? 'clr' : 'sto');  // '.' toggles Clear <-> Store pick
            return;
        }
        if (btn.id === 'key-bs' && stoMode === 'clr') {
            e.stopPropagation();
            clearKeyedRegisters();
            return;
        }
        if (btn.dataset && btn.dataset.reg !== undefined) {
            e.stopPropagation();
            completeStoArm(Number(btn.dataset.reg));
        } else {
            cancelStoArm();                                      // then the key acts as usual
        }
    }, true);
    // --- Menu mode ---------------------------------------------------------
    // A modal that takes over the LCD (see .menu-display CSS), reached via the
    // Menu key. The stack keeps its state underneath. While open: the top row
    // is a softkey strip, every other key dims inert, and the keyboard routes
    // here first.
    let menuOpen = false;
    let menuPath = [];        // stack of screen ids; empty = main menu
    let menuSel = 0;          // highlighted row (keyboard/softkey selection)
    // A description page open over a row. Not a menuPath level: it is a view
    // of the row you are already on, so Back/Exit/Up/Down keep their meaning.
    let menuInspect = false;

    // Menu tree. Screens are either a list (items -> id) or a page whose copy
    // is named by doc: (see docs.js); nesting is arbitrary. Value-bearing list
    // rows ([label, id, valueFn]) render the live value right-aligned.
    // Editor screens carry type/get/set/min/max/hint; the setters own their
    // cross-field invariants.
    const MENU_TREE = {
        main: { title: 'Menu', items: [
            ['About', 'about'],
            ['Preferences', 'prefs'],
            ['Constants\u2026', 'constants'],
            ['Functions\u2026', 'functions'],
            ['Registers\u2026', 'registers'],
            ['Self-test', 'st_main'],
//            ['Last error', 'last_err'],
            ['Help', 'help'],
        ]},
        // ---- Constants library -------------------------------------------
        // Domain submenus over a flat registry of named values. A 'const'
        // row inserts its value into the entry line and leaves the menu,
        // like the π and e keys. Domains with no entries yet say so.
        constants: { title: 'Constants', items: [
            ['Math',                   'c_math'],
            ['Physics & Mechanics',    'c_phys'],
            ['Electromagnetism',       'c_em'],
            ['Chemistry',              'c_chem'],
            ['Engineering',            'c_eng'],
            ['Conversions',            'c_conv'],
            ['Time',                   'c_time'],
        ]},
        c_math: { title: 'Math', items: [
            // Order is deliberate: the two constants that also have keys come
            // first, where muscle memory expects them; then the ones whose
            // symbol a user is most likely hunting for.
            ['Pi (\u03C0)',                     'k_pi',    () => Eng.preview('pi')],
            ['Euler\u2019s number (e)',         'k_e',     () => Eng.preview('e')],
            ['Tau (\u03C4)',                    'k_tau',   () => Eng.preview('tau')],
            ['Golden ratio (\u03C6)',           'k_phi',   () => Eng.preview('phi')],
            ['Euler\u2013Mascheroni (\u03B3)',  'k_gamma', () => Eng.preview('gamma')],
            ['Pythagoras\u2019 constant (\u221A2)', 'k_sqrt2', () => Eng.preview('sqrt2')],
            ['Cube diagonal (\u221A3)',         'k_sqrt3', () => Eng.preview('sqrt3')],
        ]},
        c_phys: { title: 'Physics & Mechanics', items: [
            // Ordered by how often they get looked up rather than by size or
            // symbol: the two everyday ones first, then quantum, then the pair
            // of particle masses people actually need.
            ['Speed of light (c)',       'k_c',     () => Eng.preview('c_light')],
            ['Standard gravity (g)',     'k_g',     () => Eng.preview('g_std')],
            ['Planck constant (h)',      'k_h',     () => Eng.preview('h_planck')],
            ['Reduced Planck (\u0127)',    'k_hbar',  () => Eng.preview('hbar')],
            ['Stefan\u2013Boltzmann (\u03C3)', 'k_sigma', () => Eng.preview('sigma_sb')],
            ['Gravitation (G)',          'k_G',     () => Eng.preview('G_newton')],
            ['Electron mass (m\u2091)',       'k_me',    () => Eng.preview('m_e')],
            ['Proton mass (m\u209A)',       'k_mp',    () => Eng.preview('m_p')],
        ]},
        c_em: { title: 'Electromagnetism', items: [
            // Elementary charge first (exact, and by far the most looked up),
            // then the three vacuum constants that share one uncertainty, then
            // alpha - which is what that uncertainty actually is.
            ['Elementary charge (q\u2091)',      'k_qe',    () => Eng.preview('q_e')],
            ['Vacuum permittivity (\u03B5\u2080)', 'k_eps0',  () => Eng.preview('eps0')],
            ['Vacuum permeability (\u03BC\u2080)', 'k_mu0',   () => Eng.preview('mu0')],
            ['Impedance of free space (Z\u2080)', 'k_z0',    () => Eng.preview('z0')],
            ['Fine-structure (\u03B1)',          'k_alpha', () => Eng.preview('alpha')],
        ]},
        c_chem: { title: 'Chemistry', items: [
            // The four exact ones first (and the two composites people actually
            // type: R for gas laws, F for electrochemistry), then the number
            // that carries a convention, then the only measured entry here.
            ['Avogadro constant (N\u2090)',      'k_na',     () => Eng.preview('na')],
            ['Boltzmann constant (k)',    'k_kb',     () => Eng.preview('k_boltz')],
            ['Gas constant (R)',          'k_rgas',   () => Eng.preview('r_gas')],
            ['Faraday constant (F)',      'k_fara',   () => Eng.preview('f_faraday')],
            ['Molar volume (0\u00B0C, 1 atm)', 'k_vmolar', () => Eng.preview('vmolar')],
            ['Atomic mass (u)',           'k_uatm',   () => Eng.preview('u_atom')],
            ['Standard atmosphere (atm)', 'k_atm',    () => Eng.preview('atm_pa')],
        ]},
        c_eng: { title: 'Engineering', items: [
            // Both horsepowers ship as labelled rows. Labels carry the
            // conversion pair (W/hp); c_p water is a substance property, so
            // its parenthesis holds units: J/(kg·K).
            ['Horsepower, mechanical (W/hp)', 'k_hp',  () => Eng.preview('hp_mech')],
            ['Horsepower, metric (W/PS)',     'k_ps',  () => Eng.preview('ps_metric')],
            ['British thermal unit (J/Btu)',  'k_btu', () => Eng.preview('btu_it')],
            ['Calorie (J/cal)',               'k_cal', () => Eng.preview('cal_it')],
            // c_p water is the IT-convention value.
            ['Specific heat of water (J/(kg\u00B7K))', 'k_cpwater', () => Eng.preview('cp_water')],
        ]},
        c_conv: { title: 'Conversions', items: [
            // Labels carry the conversion pair (target per source): "Inch
            // (cm/in)" inserts 2.54. Reciprocals are absent (1/x inverts);
            // ambiguous names get both readings as rows (gallons).
            ['Inch (cm/in)',               'k_inch',  () => Eng.preview('inch_cm')],
            ['Foot (m/ft)',                'k_foot',  () => Eng.preview('foot_m')],
            ['Yard (m/yd)',                'k_yard',  () => Eng.preview('yard_m')],
            ['Mile (km/mi)',               'k_mile',  () => Eng.preview('mile_km')],
            ['Nautical mile (km/nmi)',     'k_nmi',   () => Eng.preview('nmi_km')],
            ['Astronomical unit (km/au)',  'k_au',    () => Eng.preview('au_km')],
            ['Light-year (km/ly)',         'k_ly',    () => Eng.preview('ly_km')],
            ['Ounce (g/oz)',               'k_oz',    () => Eng.preview('oz_g')],
            ['Pound (kg/lb)',              'k_lb',    () => Eng.preview('lb_kg')],
            ['Short ton (t/ton)',          'k_tonus', () => Eng.preview('ton_us_t')],
            ['Metric ton (kg/t)',          'k_tonne', () => Eng.preview('tonne_kg')],
            ['Gallon, US (L/gal)',         'k_galus', () => Eng.preview('gal_us_L')],
            ['Gallon, imperial (L/gal)',   'k_galimp',() => Eng.preview('gal_imp_L')],
            ['Acre (ha/acre)',             'k_acre',  () => Eng.preview('acre_ha')],
            ['Bar (kPa/bar)',              'k_bar',   () => Eng.preview('bar_kPa')],
            ['PSI (kPa/psi)',              'k_psi',   () => Eng.preview('psi_kPa')],
            ['Kilowatt hour (MJ/kWh)',     'k_kwh',   () => Eng.preview('kwh_MJ')],
            ['Miles per hour ((km/h)/mph)', 'k_mph',  () => Eng.preview('mph_kmh')],
            ['Knot ((km/h)/kn)',            'k_knot', () => Eng.preview('knot_kmh')],
        ]},
        c_time: { title: 'Time', items: [
            // Ascending order. Calendar months/years (other than Julian)
            // are absent - their lengths are bookkeeping that changes.
            ['Minute (min)',      'k_min',   () => Eng.preview('t_minute')],
            ['Hour (h)',          'k_hour',  () => Eng.preview('t_hour')],
            ['Day (d)',           'k_day',   () => Eng.preview('t_day')],
            ['Week (wk)',         'k_week',  () => Eng.preview('t_week')],
            ['Julian year (a)',   'k_jyear', () => Eng.preview('t_jyear')],
        ]},
        // ---- Functions library ------------------------------------------
        // The functions counterpart of the constants library. A 'const' row
        // INSERTS a value; an 'fn' row RUNS: closes the menu and executes
        // like a key press, operands off the stack top in spoken order
        // (Y first, X last), Lst X following X. The row's right-aligned value
        // is the function signature. Adding a function: one engine case, one
        // row here, one entry in the engine's function table.
        functions: { title: 'Functions', items: [
            ['Math',          'f_math'],
            ['Trigonometry',  'f_trig'],
            ['Integers',      'f_ints'],
            ['User Functions',    'uf_list'],
        ]},
        // ---- User Functions -----------------------------------------------
        // NAMED functions: saved CMD lines under a name the
        // machine can speak, each with an optional description. The name IS
        // the call - RPN runs it from this list, CMD files the bare name,
        // ALG files name( - so it must be a C-identifier shape (a letter or
        // _ first, then letters, digits and _), which the naming screen
        // enforces character by character and the engine re-probes on
        // commit. Rows carry the name and the body preview; the '?' page
        // describes the function the way a built-in's does; the e mark
        // edits it (name and description); the x deletes (the registers'
        // idiom - one visible value, recoverable by naming the line again).
        // FRCL opens this same list in pull-body mode (ufnPullBody):
        // selecting a row splices the BODY into the entry line instead of
        // filing the name.
        uf_list: {
            title: 'User Functions',
            get items() {
                const rows = [];
                for (const [name, body] of Eng.ufnEntries()) {
                    rows.push([name, 'uf:' + name, () => fnPreview(body)]);
                }
                if (!rows.length) rows.push(['(no user functions)', 'uf:none']);
                return rows;
            },
            // Tap a row = put the function to work, in the mode's own shape:
            // RPN runs the body against the stack, CMD files the bare name,
            // ALG files name( for the arguments. In pull-body mode (FRCL)
            // the BODY joins the entry line instead, auto-spaced like any
            // token. The menu closes so the result is visible; the line or
            // the stack IS the confirmation.
            act(name) {
                const body = Eng.ufnGet(name);
                if (body === null) { flashErr(); return; }   // vanished under us
                // The mode and the pull flag are read BEFORE closeMenu():
                // cmdOn()/algOn() are false while the menu owns the LCD.
                const mode = prefs.entryMode;
                const pull = ufnPullBody;
                closeMenu();
                if (pull) {
                    // FRCL's route: the body itself joins the line at the
                    // cursor - a shortcut to the function's text, not its name.
                    cmdExitSelection();
                    cmdInsertToken(body);
                    return;
                }
                if (mode === 'cmd') {
                    cmdExitSelection();
                    cmdInsertToken(name);
                    return;
                }
                if (mode === 'alg') {
                    algExitSelection();
                    algInsertFuncText(name + '(');
                    return;
                }
                runUserFunction(name);
            },
            // The row's secondary actions (the '?' grammar): e opens the
            // edit flow - the naming field seeded with the stored name, then
            // the description - and x deletes. Neither fires on the row's own
            // tap, which stays the run/file action.
            mark(i) {
                const row = this.items[i];
                if (!row || row[1].indexOf('uf:') !== 0) return '';
                const name = row[1].slice(3);
                // ...but never on the placeholder, which is a uf: row with no
                // function behind it - there would be nothing for the marks
                // to act on (the registers browser's own guard, same shape).
                if (Eng.ufnGet(name) === null) return '';
                // The attribute is double-quoted, so the name rides in it
                // single-quoted (JSON's double quotes would close the
                // attribute mid-name and truncate the call). Names are
                // identifier-shaped - no quote can appear in one - so the
                // single-quoting is always safe.
                return `<span class="menu-q" title="Edit ${escHtml(name)}" ` +
                       `onclick="ufnEdit(event, '${escHtml(name)}')">e</span>` +
                       `<span class="menu-q menu-del" title="Delete ${escHtml(name)}" ` +
                       `onclick="ufnDel(event, '${escHtml(name)}')">\u00D7</span>`;
            },
        },
        // The naming screen: the first field of the naming flow and of the
        // edit flow. FSTO opens it with the pending line riding in
        // ufnPendingBody; the row's e mark opens it SEEDED with the stored
        // name (ufnEditName). Commit does not file - it carries the typed
        // name to the description field behind it, where the function is
        // written in one piece.
        uf_name: { type: 'text', title: 'Name function',
                   // The edit seed: the stored name when editing, empty for
                   // new work. The buffer reseeds on every entry (menuTextFor
                   // dies on Back), so a walk-back to the field never greets
                   // with a stale half-typed name.
                   get seed() { return ufnEditName !== null ? ufnEditName : ''; },
                   // The hint is static text on purpose: it passes through
                   // the markdown renderer, and the body preview would be
                   // user text rendered as markdown (an underscore pair in
                   // a stored line would italicize). The body is visible in
                   // User Functions after the commit.
                   get hint() {
                       return 'a letter or an underscore first, then letters, digits and underscores';
                   },
                   // The character gate: identifier shape, position-aware.
                   charOk(ch, cur) {
                       if (cur.length >= 20) return false;
                       if (!/^[A-Za-z0-9_]$/.test(ch)) return false;
                       return cur.length > 0 || /[A-Za-z_]/.test(ch);
                   },
                   // Full validation at commit: the shape again (cheap),
                   // then the taken-probe - a name the machine already
                   // speaks, or another user function's, is refused. An edit
                   // may keep its own name (it is taken - by itself).
                   // A refusal records its reason in the ERR log (Menu >
                   // Last error) and the lamp's tooltip, so the flash is not
                   // a silent shrug.
                   valid(s) {
                       if (!Eng.ufnNameOk(s)) {
                           refuse('Name: letters, digits and underscores only');
                           return false;
                       }
                       if (ufnEditName !== null && s === ufnEditName) return true;
                       if (Eng.ufnNameTaken(s)) {
                           refuse('Name "' + s + '" is already spoken');
                           return false;
                       }
                       return true;
                   },
                   commit(s) {
                       // A creation visit needs its captured body; an edit
                       // reads the body from the store at the description
                       // commit, so ufnPendingBody stays null there.
                       if (ufnEditName === null && (ufnPendingBody === null || ufnPendingBody === '')) {
                           refuse('Nothing to name - capture a line first');
                           return;                              // no body to name
                       }
                       ufnPendingName = s;
                       menuTextFor = null;                      // fresh buffer for the description
                       ufnCase = false; ufnFn = false;          // the alpha page is local to each field
                       menuPath.push('uf_desc');
                       menuSel = 0;
                       renderMenu();
                   },
        },
        // The description screen: the second field of both flows. Optional -
        // an empty commit files the function with no description. ENTER is
        // the space key where the field takes one (menuTextEnter's rule), so
        // an empty field's ENTER commits - the skip - and a started
        // description's ENTER spaces; Fn+ENTER and the hardware Enter always
        // commit. The page shows it the way a built-in's shows its def.
        uf_desc: { type: 'text', title: 'Description',
                   // The edit seed: the stored description when editing,
                   // empty for new work.
                   get seed() {
                       return ufnEditName !== null ? Eng.ufnDescGet(ufnEditName) : '';
                   },
                   get hint() {
                       return 'optional - what the function does. ENTER adds a space; Fn+ENTER is done';
                   },
                   // The character gate: printable ASCII up to the cap; a
                   // space only mid-description, so an empty field's ENTER
                   // is the commit (the skip) rather than a leading space.
                   charOk(ch, cur) {
                       if (cur.length >= 80) return false;
                       if (ch === ' ') return cur.length > 0;
                       return ch >= ' ' && ch <= '~';
                   },
                   // Anything passes at commit: charOk already gated every
                   // character, and an empty description is the skip. (The
                   // field's commit path refuses a screen with no valid -
                   // this is the field saying "nothing more to check".)
                   valid() { return true; },
                   commit(s) {
                       // Trailing spaces are keystroke noise, not part of the
                       // description: the skip's ENTER and the commit's ENTER
                       // both land here, and a description should not carry a
                       // space the user typed by accident.
                       const desc = s.replace(/\s+$/, '');
                       if (ufnEditName !== null) {
                           // Edit: the body rides the rename; a same-name
                           // commit just updates the description. The old
                           // name leaves with any line that called it - the
                           // name IS the call.
                           const body = Eng.ufnGet(ufnEditName);
                           if (body === null) { refuse('That function is gone'); return; }
                           if (ufnEditName !== ufnPendingName) Eng.ufnDelete(ufnEditName);
                           Eng.ufnSet(ufnPendingName, body, desc);
                       } else {
                           const body = ufnPendingBody;
                           if (body === null || body === '') { flashErr(); return; }
                           Eng.ufnSet(ufnPendingName, body, desc);
                       }
                       saveSession();
                       // Land on the list the function now shows in: the row
                       // IS the confirmation.
                       ufnPendingBody = null; ufnPendingName = null; ufnEditName = null;
                       menuTextFor = null;
                       menuPath = ['functions', 'uf_list'];
                       menuSel = 0;
                       renderMenu();
                   },
        },
        f_math: { title: 'Math', items: [
            ['Absolute value (|x|)',  'f_abs',   () => 'abs(x)'],
            ['Sign (sign x)',         'f_sign',  () => 'sign(x)'],
            ['Integer part (int x)',  'f_trunc', () => 'int(x)'],
            ['Fractional part (f/x)', 'f_frac',  () => 'frac(x)'],
            ['Round (round x)',       'f_round', () => 'round(x)'],
            ['Floor',                 'f_floor', () => 'floor(x)'],
            ['Ceiling',               'f_ceil',  () => 'ceil(x)'],
            ['Hypotenuse',            'f_hypot', () => 'hypot(x, y)'],
            ['Random (RAN#)',         'f_ran',   () => 'RAN#'],
        ]},
        f_trig: { title: 'Trigonometry', items: [
            // The reciprocal trig functions and the arctangent that knows
            // its quadrant - the trig the s/c/t keys and their faces stop
            // short of.
            ['Secant (sec x)',             'f_sec',   () => 'sec(x)'],
            ['Cosecant (csc x)',           'f_csc',   () => 'csc(x)'],
            ['Cotangent (cot x)',          'f_cot',   () => 'cot(x)'],
            ['Four-quadrant arctan',       'f_atan2', () => 'atan2(y, x)'],
        ]},
        f_ints: { title: 'Integers', items: [
            // Whole-number territory: modulo, the Euclid pair, and the
            // combinatorics. Every row here refuses a non-whole operand
            // rather than truncating it into an answer.
            ['Modulo',                     'f_mod',  () => 'mod(x, y)'],
            ['Greatest common divisor',    'f_gcd',  () => 'gcd(x, y)'],
            ['Least common multiple',      'f_lcm',  () => 'lcm(x, y)'],
            ['Permutations (nPr)',         'f_npr',  () => 'nPr(n, r)'],
            ['Combinations (nCr)',         'f_ncr',  () => 'nCr(n, r)'],
        ]},
        // Type 'fn' rows never render a screen of their own either: menuOk
        // intercepts them, closes the menu, and runs apply() - the same path
        // a key press takes (commit, refuse, repaint). 'sig' is the signature
        // the row shows and the description page opens with; 'def' makes the
        // row explainable, exactly as it does for a constant.
        f_abs: { type: 'fn', title: 'Absolute value (|x|)', sym: '|x|', sig: 'abs(x)',
                 apply: () => calcFunc('abs'),
                 def: 'The distance of x from zero with the sign stripped: |\u22123| = 3, |3| = 3, |0| = 0. The HP 41C called it ABS.',
                 src: 'The magnitude of the register value - exact at every digit it holds.' },
        f_sign: { type: 'fn', title: 'Sign (sign x)', sym: 'sgn', sig: 'sign(x)',
                  apply: () => calcFunc('sign'),
                  def: 'Which side of zero x sits on: \u22121 below it, 0 at it, +1 above. The HP 41C called it SIGN.',
                  src: 'A three-valued comparison - exact, with nothing to round.' },
        f_trunc: { type: 'fn', title: 'Integer part (int x)', sym: 'INT', sig: 'int(x)',
                   apply: () => calcFunc('int'),
                   def: 'The integer part of x, TOWARD zero: int(2.7) = 2 and int(\u22122.7) = \u22122. The HP 41C called it INT; floor and ceil below are the pair that goes by size instead.',
                   src: 'Truncation of the register value - exact.' },
        f_frac: { type: 'fn', title: 'Fractional part (f/x)', sym: 'f/x', sig: 'frac(x)',
                  apply: () => calcFunc('frac'),
                  def: 'x minus its integer part, the sign following x: f/x(2.25) = 0.25 and f/x(\u22122.25) = \u22120.25. The HP 41C called it f/x.',
                  src: 'Computed as x \u2212 int(x) - exact.' },
        f_round: { type: 'fn', title: 'Round (round x)', sym: 'RND', sig: 'round(x)',
                   apply: () => calcFunc('round'),
                   def: 'The nearest whole number, halves away from zero: round(2.5) = 3 and round(\u22122.5) = \u22123.',
                   src: 'Rounding of the register value - exact.' },
        f_floor: { type: 'fn', title: 'Floor', sym: '\u230Ax\u230B', sig: 'floor(x)',
                   apply: () => calcFunc('floor'),
                   def: 'The largest integer not greater than x: floor(2.7) = 2 and floor(\u22122.7) = \u22123. The one that rounds DOWN by size, negatives and all.',
                   src: 'Rounding of the register value - exact.' },
        f_ceil: { type: 'fn', title: 'Ceiling', sym: '\u2308x\u2309', sig: 'ceil(x)',
                  apply: () => calcFunc('ceil'),
                  def: 'The smallest integer not less than x: ceil(2.1) = 3 and ceil(\u22122.1) = \u22122. The one that rounds UP by size.',
                   src: 'Rounding of the register value - exact.' },
        f_hypot: { type: 'fn', title: 'Hypotenuse', sym: 'hypot', sig: 'hypot(x, y)',
                   apply: () => calcFunc2('hypot'),
                   def: 'The length of the vector (x, y): \u221a(x\u00b2 + y\u00b2) - the hypotenuse of a right triangle with legs x and y. Enter x first, y last; the order does not matter, hypot is symmetric.',
                   src: 'Computed as \u221a(x\u00b2 + y\u00b2) at working precision.' },
        f_ran: { type: 'fn', title: 'Random (RAN#)', sym: 'RAN#', sig: 'RAN#',
                 apply: () => countedOp(Eng.ran),
                 def: 'Pushes one uniform pseudo-random value in [0,1), a digit per place at the current internal precision. The stack keeps every level it had - RAN# pushes, it does not consume X. The HP 41C and 48 called it RAN#. Pseudo-random, not random: it drives off Math.random, so it is no good for anything that needs real randomness.',
                 src: 'Math.random, one digit per register place - independent calls, no seed to set.' },
        f_sec: { type: 'fn', title: 'Secant (sec x)', sym: 'sec', sig: 'sec(x)',
                 apply: () => calcFunc('sec'),
                 def: '1/cos(x), in the live angle mode. Refuses at the poles - every odd multiple of 90\u00b0 (or \u03c0/2) - where cos is zero; exact \u00b11 at the even ones.',
                 src: 'Computed as 1/cos at working precision, angle mode applied; the quarter turns snap exactly, as tan\u2019s do.' },
        f_csc: { type: 'fn', title: 'Cosecant (csc x)', sym: 'csc', sig: 'csc(x)',
                 apply: () => calcFunc('csc'),
                 def: '1/sin(x), in the live angle mode. Refuses at every multiple of 180\u00b0 (or \u03c0), where sin is zero; exact \u00b11 at the odd quarter turns.',
                 src: 'Computed as 1/sin at working precision, angle mode applied; the quarter turns snap exactly.' },
        f_cot: { type: 'fn', title: 'Cotangent (cot x)', sym: 'cot', sig: 'cot(x)',
                 apply: () => calcFunc('cot'),
                 def: 'cos(x)/sin(x), in the live angle mode. Refuses where sin is zero - every multiple of 180\u00b0 (or \u03c0); exact zero at every odd multiple of 90\u00b0.',
                 src: 'Computed as 1/tan at working precision, angle mode applied; the quarter turns snap exactly.' },
        f_atan2: { type: 'fn', title: 'Four-quadrant arctangent', sym: 'atan2', sig: 'atan2(y, x)',
                   apply: () => calcFunc2('atan2'),
                   def: 'The angle of the point (x, y) - the arctangent that knows which quadrant it is in, spanning the whole circle instead of (\u221290\u00b0, 90\u00b0). Enter y first, x last: 1 ENTER 1 gives 45\u00b0, and 1 ENTER \u22121 gives 135\u00b0. atan2(0, 0) answers 0.',
                   src: 'Built from atan at working precision with full quadrant logic - no double-precision shortcut anywhere in it.' },
        f_mod: { type: 'fn', title: 'Modulo', sym: 'mod', sig: 'mod(x, y)',
                 apply: () => calcFunc2('mod'),
                 def: 'The remainder of x \u00f7 y taking the sign of the DIVISOR: mod(\u22127, 3) = 2 and mod(7, \u22123) = \u22122, the convention a calculator\u2019s MOD key uses. Enter x first, y last. Refuses y = 0.',
                 src: 'Floored modulo at working precision - whole numbers or fractions alike.' },
        f_gcd: { type: 'fn', title: 'Greatest common divisor', sym: 'GCD', sig: 'gcd(x, y)',
                 apply: () => calcFunc2('gcd'),
                 def: 'The largest whole number that divides both x and y, by Euclid\u2019s algorithm. Whole numbers only - a fraction refuses rather than being truncated into an answer. gcd(0, 0) = 0.',
                 src: 'Euclid\u2019s algorithm on the register values - exact for every whole number they hold.' },
        f_lcm: { type: 'fn', title: 'Least common multiple', sym: 'LCM', sig: 'lcm(x, y)',
                 apply: () => calcFunc2('lcm'),
                 def: 'The smallest whole number that both x and y divide into. lcm(0, y) = 0, as zero is the multiple of everything.',
                 src: 'Euclid\u2019s algorithm for the gcd, then |x| \u00f7 gcd \u00d7 |y| - exact.' },
        f_npr: { type: 'fn', title: 'Permutations (nPr)', sym: 'nPr', sig: 'nPr(n, r)',
                 apply: () => calcFunc2('npr'),
                 def: 'The number of ways to order r items out of n: x! / (n\u2212r)!. Enter n first, r last - 5 ENTER 2 gives 20. Refuses non-whole counts, negative counts, and r > n.',
                 src: 'An exact integer product - the falling n \u00d7 (n\u22121) \u00d7 \u2026 - never a rounded float.' },
        f_ncr: { type: 'fn', title: 'Combinations (nCr)', sym: 'nCr', sig: 'nCr(n, r)',
                 apply: () => calcFunc2('ncr'),
                 def: 'The number of ways to choose r items out of n, order ignored: x! / (r!(n\u2212r))!. Enter n first, r last - 52 ENTER 5 gives exactly 2598960, the number of poker hands.',
                 src: 'The same exact integer walk as nPr, divided by r! stepwise so every intermediate stays whole.' },
        // 'const' rows never render a screen: menuOk intercepts them, inserts
        // value() into the entry line, and closes the menu. A row carrying
        // 'def' also gets a '?' opening its description page; a constant with
        // no def has no '?'.
        k_pi: { type: 'const', title: 'Pi (\u03C0)', sym: '\u03C0',
                value: () => Eng.constantText('pi'),
                def: 'The ratio of any circle\u2019s circumference to its diameter. Half the period of sine, and the area of the unit circle.',
                unit: 'Dimensionless',
                src: 'Computed by the engine as acos(-1) at the current internal-digit precision - the same text the \u03C0 key inserts.' },
        k_e:  { type: 'const', title: 'Euler\u2019s number (e)', sym: 'e',
                value: () => Eng.constantText('e'),
                def: 'The base of the natural logarithm: exp(1), and the limit of (1 + 1/n)^n as n grows. The value a quantity at 100% continuous growth reaches in one period.',
                unit: 'Dimensionless',
                src: 'Computed by the engine as exp(1) at the current internal-digit precision - the same text the e key inserts.' },
        k_tau: { type: 'const', title: 'Tau (\u03C4)', sym: '\u03C4',
                 value: () => Eng.constantText('tau'),
                 def: 'The radian measure of one full turn: twice \u03C0. Sine and cosine complete a cycle every \u03C4 radians, so formulas built around whole turns read more naturally with it - a quarter turn is \u03C4/4, not \u03C0/2.',
                 unit: 'Dimensionless',
                 src: 'Computed by the engine as 2 \u00D7 acos(-1) at the current internal-digit precision.' },
        k_phi: { type: 'const', title: 'Golden ratio (\u03C6)', sym: '\u03C6',
                 value: () => Eng.constantText('phi'),
                 def: 'Two quantities are in golden ratio when the whole is to the larger as the larger is to the smaller. That single property makes \u03C6\u00B2 = \u03C6 + 1, and makes ratios of consecutive Fibonacci numbers converge to it; seed heads and spiral shells follow the same rule.',
                 unit: 'Dimensionless',
                 src: 'Computed by the engine as (1 + \u221A5) / 2 at the current internal-digit precision.' },
        k_gamma: { type: 'const', title: 'Euler\u2013Mascheroni (\u03B3)', sym: '\u03B3',
                   value: () => Eng.constantText('gamma'),
                   def: 'What is left of the harmonic series 1 + \u00BD + \u2153 + \u2026 once ln n is subtracted, as n grows without bound. It recurs in logarithmic integrals and in expansions of the gamma function - but it is not \u0393(x) itself (that lives on the ln key), and nobody has yet proved whether it is rational.',
                   unit: 'Dimensionless',
                   src: 'Stored to 75 digits and rounded down to the current precision - no closed form exists, and no key on the pad computes it.' },
        k_sqrt2: { type: 'const', title: 'Pythagoras\u2019 constant (\u221A2)', sym: '\u221A2',
                   value: () => Eng.constantText('sqrt2'),
                   def: 'The diagonal of a unit square - historically the first number proved irrational. Two everyday faces: A-series paper keeps its proportions when halved because the sides stand 1 : \u221A2, and an AC waveform\u2019s RMS value is its peak divided by \u221A2.',
                   unit: 'Dimensionless',
                   src: 'Computed with the engine\u2019s square root - identical to typing 2 then pressing \u221A, and kept only for the name.' },
        k_sqrt3: { type: 'const', title: 'Cube diagonal (\u221A3)', sym: '\u221A3',
                   value: () => Eng.constantText('sqrt3'),
                   def: 'The diagonal through the interior of a unit cube. The factor three-phase power runs on: line-to-line voltage is \u221A3 times phase-to-neutral, which is why the same grid is 400 V between lines and 230 V to neutral.',
                   unit: 'Dimensionless',
                   src: 'Computed with the engine\u2019s square root - identical to typing 3 then pressing \u221A, and kept only for the name.' },

        // ---- Physics & Mechanics -------------------------------------
        k_c: { type: 'const', title: 'Speed of light in vacuum (c)', sym: 'c',
               value: () => Eng.constantText('c_light'),
               def: 'The invariant speed of special relativity, not merely how fast light happens to travel: it is the speed limit on causality, and the conversion between mass and energy in E = mc\u00B2. Exact by definition since 2019 - the metre is now defined as the distance light travels in 1/299 792 458 of a second.',
               unit: 'm/s',
               src: 'Exact by SI definition, so every digit shown is certain. One light-second is therefore exactly 299 792 458 m.' },
        k_g: { type: 'const', title: 'Standard gravity (g)', sym: 'g',
               value: () => Eng.constantText('g_std'),
               def: 'The conventional free-fall acceleration adopted for weighing things on Earth\u2019s surface. It is an agreed reference, not a measurement: true gravity runs from about 9.78 m/s\u00B2 at the equator to 9.83 at the poles, and falls with altitude. Use it for textbook problems and unit definitions (the \u201Cg-force\u201D, specific weight), not for surveying.',
               unit: 'm/s\u00B2',
               src: 'Adopted by the CGPM in 1901; exact as a convention. For a real location use a local model such as WGS 84 instead.' },
        k_h: { type: 'const', title: 'Planck constant (h)', sym: 'h',
               value: () => Eng.constantText('h_planck'),
               def: 'Energy per cycle of frequency: E = hf. Since 2019 it defines the kilogram, which makes it the most precisely known quantity in this menu - a mass is now whatever corresponds to exactly this many hertz of energy.',
               unit: 'J\u00B7s',
               src: 'Exact by SI definition. Multiply by a frequency in hertz for photon energy in joules.' },
        k_hbar: { type: 'const', title: 'Reduced Planck constant (\u0127)', sym: '\u0127',
                  value: () => Eng.constantText('hbar'),
                  def: 'h divided by 2\u03C0 - the quantum of action per radian instead of per cycle, so it appears wherever angles are used: E = \u0127\u03C9, p = \u0127k, and the uncertainty principle \u0394x\u0394p \u2265 \u0127/2. Choosing h versus \u0127 is choosing cycles versus radians; mixing the two is a 2\u03C0 error waiting to happen.',
                  unit: 'J\u00B7s',
                  src: 'Derived as h / 2\u03C0 from exact constants, so it is exact too and prints to every digit of the internal-digit setting - NIST marks its uncertainty as (exact).' },
        k_sigma: { type: 'const', title: 'Stefan\u2013Boltzmann constant (\u03C3)', sym: '\u03C3',
                   value: () => Eng.constantText('sigma_sb'),
                   def: 'Total power radiated per unit area by a black body is \u03C3T\u2074 - radiated heat grows with the fourth power of absolute temperature, which is why cooling accelerates so sharply and why a surface near room temperature sheds roughly 460 W/m\u00B2. Multiply by T\u2074 (in kelvin) for W/m\u00B2; real surfaces emit a fraction \u03B5 of that.',
                   unit: 'W\u00B7m\u207B\u00B2\u00B7K\u207B\u2074',
                   src: 'Derived as 2\u03C0\u2075k\u2074 / (15h\u00B3c\u00B2) from exact constants, so it is exact and prints to every digit of the internal-digit setting.' },
        k_G: { type: 'const', title: 'Newtonian constant of gravitation (G)', sym: 'G',
               value: () => Eng.constantText('G_newton'),
               def: 'The proportionality in F = Gm\u2081m\u2082/r\u00B2. The least precisely known constant anyone has measured: its relative uncertainty is about 2 \u00D7 10\u207B\u2075, some 70 000 times worse than the electron mass beside it, because the pull between laboratory-scale masses is so feeble. Do not confuse it with g, which is Earth\u2019s local field strength.',
               unit: 'm\u00B3\u00B7kg\u207B\u00B9\u00B7s\u207B\u00B2',
               src: 'CODATA 2022: 6.674 30(15) \u00D7 10\u207B\u00B9\u00B9. The figure in parentheses is the one-standard-deviation uncertainty in the last two digits, so only six significant figures mean anything here.' },
        k_me: { type: 'const', title: 'Electron mass (m\u2091)', sym: 'm\u2091',
                value: () => Eng.constantText('m_e'),
                def: 'The lightest charged particle, and the mass that sets the scale of atoms - about 1/1836 of a proton\u2019s, which is why atomic masses ignore electrons and chemistry runs on this one\u2019s smallness.',
                unit: 'kg',
                src: 'CODATA 2022: 9.109 383 7139(28) \u00D7 10\u207B\u00B3\u00B9 kg; uncertain in the 11th significant figure.' },
        k_mp: { type: 'const', title: 'Proton mass (m\u209A)', sym: 'm\u209A',
                value: () => Eng.constantText('m_p'),
                def: 'The mass of the hydrogen nucleus, and within 0.1% the mass of any nucleon - so it is the divisor that turns a molar mass into a per-particle one. Roughly 1836 electron masses, which is why ordinary matter\u2019s mass is almost entirely proton and neutron.',
                unit: 'kg',
                src: 'CODATA 2022: 1.672 621 925 95(52) \u00D7 10\u207B\u00B2\u2077 kg; uncertain in the 12th significant figure.' },

        // ---- Electromagnetism ----------------------------------------
        k_qe: { type: 'const', title: 'Elementary charge (q\u2091)', sym: 'q\u2091',
                value: () => Eng.constantText('q_e'),
                def: 'The charge of one proton, and the magnitude an electron carries with the sign reversed. Free charges come in whole multiples of it - nothing with a fraction of this charge has ever been isolated - which is what \u201Cquantised\u201D means in practice. Not Euler\u2019s number: this calculator holds both, and writes this one q\u2091 so the two never look alike.',
                unit: 'C',
                src: 'Exact by SI definition since 2019 - the coulomb is now built on it, not the other way round. One mole of elementary charges is the Faraday constant, exact at 96 485.332 12\u2026 C/mol.' },
        k_eps0: { type: 'const', title: 'Vacuum permittivity (\u03B5\u2080)', sym: '\u03B5\u2080',
                  value: () => Eng.constantText('eps0'),
                  def: 'How readily vacuum permits an electric field - the constant that sets how hard two charges pull on each other, sitting in Coulomb\u2019s law as F = q\u2081q\u2082 / (4\u03C0\u03B5\u2080r\u00B2). A material with a higher permittivity weakens that force, which is exactly what the dielectric between capacitor plates is doing to raise capacitance.',
                  unit: 'F\u00B7m\u207B\u00B9',
                  src: 'CODATA 2022: 8.854 187 8188(14) \u00D7 10\u207B\u00B9\u00B2 F/m; uncertain in the 11th digit. No longer exact since 2019 - it follows from \u03B1, e, h and c, so it inherits \u03B1\u2019s uncertainty rather than being defined.' },
        k_mu0: { type: 'const', title: 'Vacuum permeability (\u03BC\u2080)', sym: '\u03BC\u2080',
                 value: () => Eng.constantText('mu0'),
                 def: 'How much magnetic field a current produces in vacuum - the constant behind the force between parallel wires and behind inductance. The textbook case of a constant that stopped being exact: until May 2019 \u03BC\u2080 was exactly 4\u03C0 \u00D7 10\u207B\u2077, because the ampere was defined in terms of it. Redefining the ampere around the elementary charge turned that definition into a measurement.',
                 unit: 'N\u00B7A\u207B\u00B2',
                 src: 'CODATA 2022: 1.256 637 061 27(20) \u00D7 10\u207B\u2076 N/A\u00B2. The old exact 4\u03C0 \u00D7 10\u207B\u2077 = 1.256 637 061 44\u2026 \u00D7 10\u207B\u2076 still appears in pre-2019 references and differs from this in the 11th digit.' },
        k_z0: { type: 'const', title: 'Impedance of free space (Z\u2080)', sym: 'Z\u2080',
                value: () => Eng.constantText('z0'),
                def: 'The ratio of electric to magnetic field in a travelling radio wave: every plane wave in vacuum carries them in this proportion. Familiar as \u201Cabout 377 ohms\u201D in antenna and transmission-line work, though it is not a resistance - no current flows through empty space and nothing is dissipated.',
                unit: '\u03A9',
                src: 'CODATA 2022: 376.730 313 412(59) \u03A9; uncertain in the 12th digit. It is \u03BC\u2080c, so it lost its exactness in 2019 along with \u03BC\u2080. The common \u201C120\u03C0 \u03A9\u201D is a mnemonic from rounding c to 3 \u00D7 10\u2078 - the true value sits about 0.26 \u03A9 away from 120\u03C0.' },
        k_alpha: { type: 'const', title: 'Fine-structure constant (\u03B1)', sym: '\u03B1',
                   value: () => Eng.constantText('alpha'),
                   def: 'The strength of the electromagnetic interaction, expressed as a pure number - about 1/137. Being dimensionless it can be measured extraordinarily well, and it is why atoms are the size they are and why spectral lines split. Since 2019 it also carries the uncertainty that used to live in \u03BC\u2080, \u03B5\u2080 and Z\u2080: e, h and c became definitions, leaving \u03B1 as the measured link between them.',
                   unit: 'Dimensionless',
                   src: 'CODATA 2022: 7.297 352 5643(11) \u00D7 10\u207B\u00B3, relative uncertainty 1.6 \u00D7 10\u207B\u00B9\u2070 - the source of the last-digit fuzz in the three vacuum constants above.' },

        // ---- Chemistry -----------------------------------------------
        k_na: { type: 'const', title: 'Avogadro constant (N\u2090)', sym: 'N\u2090',
                value: () => Eng.constantText('na'),
                def: 'Exactly this many entities per mole - atoms, molecules, electrons, whatever the substance of the count is. Since 2019 it is a definition rather than a measurement: a mole is now \u201Cthe amount containing 6.022 140 76 \u00D7 10\u00B2\u00B3 things\u201D, no longer tied to the mass of carbon. It is the bridge between counting particles and weighing grams.',
                unit: 'mol\u207B\u00B9',
                src: 'Exact by SI definition. Multiplying it by another exact constant gives the two composites below, so those are exact too.' },
        k_kb: { type: 'const', title: 'Boltzmann constant (k)', sym: 'k',
                value: () => Eng.constantText('k_boltz'),
                def: 'Energy per particle per kelvin - the per-particle face of the gas constant, and the reason temperature is an energy: kT is about 4.1 \u00D7 10\u207B\u00B2\u00B9 J at room temperature, and each quadratic term in a system\u2019s energy carries \u00BDkT. You will often see it typeset with a subscript B - Unicode has no subscript capital letters at all, which is why this row and its symbol keep the plain spelling.',
                unit: 'J\u00B7K\u207B\u00B9',
                src: 'Exact by SI definition since 2019 - the kelvin is now defined through it.' },
        k_rgas: { type: 'const', title: 'Molar gas constant (R)', sym: 'R',
                  value: () => Eng.constantText('r_gas'),
                  def: 'Boltzmann\u2019s k scaled up to a mole instead of a particle - the constant in the ideal gas law PV = nRT. The same physics at laboratory scale: where kT costs 4.1 \u00D7 10\u207B\u00B2\u00B9 J per molecule, RT costs about 2.5 kJ per mole at room temperature.',
                  unit: 'J\u00B7mol\u207B\u00B9\u00B7K\u207B\u00B9',
                  src: 'Derived as N\u2090 \u00D7 k, both exact by definition, so R is exact and prints every digit of the internal-digit setting - NIST marks it (exact). Its full exact value has fifteen digits: 8.314 462 618 153 24.' },
        k_fara: { type: 'const', title: 'Faraday constant (F)', sym: 'F',
                  value: () => Eng.constantText('f_faraday'),
                  def: 'The charge carried by one mole of electrons - the conversion between electricity and chemistry. Electroplating or coulometry in practice: depositing a mole of a monovalent element takes one faraday, roughly 96 485 coulombs; a two-valent element takes two.',
                  unit: 'C\u00B7mol\u207B\u00B9',
                  src: 'Derived as N\u2090 \u00D7 q\u2091, both exact by definition, so F is exact too - its full value is 96 485.332 123 310 018 4 C/mol.' },
        k_vmolar: { type: 'const', title: 'Molar volume (0\u00B0C, 1 atm)', sym: 'V\u2098',
                    value: () => Eng.constantText('vmolar'),
                    def: 'The volume one mole of an ideal gas occupies at the freezing point of water and standard sea-level pressure - the \u201C22.4 litres\u201D of stoichiometry, close enough to what real gases do at those conditions to be worth remembering. It is R\u00D7T/P with two conventions already chosen for you, which is why it changes with them: at IUPAC\u2019s standard pressure of 1 bar the same calculation gives 22.711 litres.',
                    unit: 'L\u00B7mol\u207B\u00B9',
                    src: 'Derived as R \u00D7 273.15 K / 101 325 Pa, converted to litres per mole - exact inputs throughout, so it prints to every digit of the internal-digit setting. Insert in litres; at 1 bar (IUPAC since 1982) it is 22.710 95\u2026' },
        k_uatm: { type: 'const', title: 'Atomic mass constant (u)', sym: 'u',
                  value: () => Eng.constantText('u_atom'),
                  def: 'One twelfth of the mass of a carbon-12 atom - the yardstick atomic and molecular masses are quoted against (the dalton, Da, is the same quantity). It used to follow that N\u2090 \u00D7 u was exactly one gram; since 2019 the kilogram is defined independently of carbon, so that identity is only approximately true any more - it misses by about one part in a billion.',
                  unit: 'kg',
                  src: 'CODATA 2022: 1.660 539 068 92(52) \u00D7 10\u207B\u00B2\u2077 kg; measured, uncertain in the 12th significant figure.' },
        k_atm: { type: 'const', title: 'Standard atmosphere (atm)', sym: 'atm',
                 value: () => Eng.constantText('atm_pa'),
                 def: 'A reference pressure of exactly 101 325 pascals - mean sea-level pressure on Earth, rounded to a defined number so \u201Cstandard conditions\u201D means the same thing in every table. Insert it as a multiplier to convert pressures given in atm to pascals. The bar (exactly 10\u2075 Pa) is the rounder alternative, and IUPAC\u2019s chosen standard state.',
                 unit: 'Pa',
                 src: 'Exact by definition (10th CGPM, 1954) - a convention, not a measurement of the weather.' },
        k_hp: { type: 'const', title: 'Horsepower, mechanical (W/hp)', sym: 'hp',
                value: () => Eng.constantText('hp_mech'),
                def: 'Watt\u2019s sales figure for steam engines: the work of lifting 550 pounds one foot in one second. Because the foot, the pound and standard gravity are each defined numbers, this horsepower is exact to its seventeenth digit - no measurement enters the chain, only conventions. Boiler-era marketing that outlived the boilers.',
                unit: 'W',
                src: 'Exact by convention, derived as 550 \u00D7 ft \u00D7 lb \u00D7 standard gravity: international foot (exactly 0.3048 m) and pound (exactly 0.45359237 kg) from the 1959 agreement, g = 9.80665 m/s\u00B2 (CGPM 1901). Full exact value: 745.69987158227022 W.' },
        k_ps: { type: 'const', title: 'Horsepower, metric (W/PS)', sym: 'PS',
                value: () => Eng.constantText('ps_metric'),
                def: 'The metric horsepower - Pferdest\u00E4rke in German, still used for cars across Europe - defined as exactly 75 kilogram-force metres per second. About 1.4% smaller than the mechanical horsepower above; when a table says just \u201Chp\u201D it is worth checking which one it means, which is why both have rows here.',
                unit: 'W',
                src: 'Exact by convention: 75 \u00D7 9.80665 (a kilogram-force is standard gravity acting on one kilogram). Full exact value: 735.49875 W.' },
        k_btu: { type: 'const', title: 'British thermal unit (J/Btu)', sym: 'Btu',
                 value: () => Eng.constantText('btu_it'),
                 def: 'The heat to raise one pound of water by one degree Fahrenheit - the currency of furnaces, boilers and air conditioners, on the International Table convention (\u201CIT\u201D) since 1956. A thermochemical Btu, built on a different exact calorie, differs in the fourth significant figure; appliance ratings use this one.',
                 unit: 'J',
                 src: 'Exact by convention, derived as cal_IT \u00D7 453.59237 g/lb \u00D7 5/9 (Fahrenheit intervals to Celsius): 1055.05585262 J. NIST SP 811 lists the same factor rounded to 1.055056 \u00D7 10\u00B3 J.' },
        k_cal: { type: 'const', title: 'Calorie (J/cal)', sym: 'cal',
                 value: () => Eng.constantText('cal_it'),
                 def: 'Once \u201Cthe heat to raise one gram of water by 1 \u00B0C\u201D - fixed at exactly 4.1868 joules since 1956, because that much heat turned out to depend on the water\u2019s temperature. The food Calorie, capital C, is a thousand of these; the thermochemical calorie is a rival exact convention at 4.184 J.',
                 unit: 'J',
                 src: 'Exact by definition (First International Steam Table Conference, 1956); NIST SP 811 prints the factor bold as an exact one.' },
        k_cpwater: { type: 'const', title: 'Specific heat of water (J/(kg\u00B7K))', sym: 'c\u209A',
                     value: () => Eng.constantText('cp_water'),
                     def: 'How much energy warms one kilogram of liquid water by one kelvin - about 4187 joules, the same IT convention as the calorie above carried up to the kilogram. Exact as a definition; measured heat capacity drifts slightly with temperature, which is precisely why fixed conventions replaced the water experiment.',
                     unit: 'J\u00B7kg\u207B\u00B9\u00B7K\u207B\u00B9',
                     src: 'Exact by convention: the IT calorie per gram-degree Celsius is 4186.8 J/(kg\u00B7K) (NIST SP 811, bold/exact); derived here as cal_IT \u00D7 1000.' },
        k_inch: { type: 'const', title: 'Inch (cm/in)', sym: 'in',
                  value: () => Eng.constantText('inch_cm'),
                  def: 'Exactly 2.54 cm - fixed by the 1959 agreement that also fixed the foot, ending decades in which Britain and the US used slightly different inches. Multiply a length in inches by this number to get centimetres.',
                  unit: 'cm',
                  src: 'Exact by definition (1959 International Yard and Pound Agreement); derived here as one twelfth of the international foot, in centimetres.' },
        k_foot: { type: 'const', title: 'Foot (m/ft)', sym: 'ft',
                  value: () => Eng.constantText('foot_m'),
                  def: 'The international foot: exactly 0.3048 m, agreed in 1959 by the US, UK and partners so the yard no longer meant two things at once. Multiply feet by this number to get metres.',
                  unit: 'm',
                  src: 'Exact by definition (1959 agreement); NIST SP 811 prints the factor bold as exact. The separate US survey foot - a hair longer, used in American land records - was retired by NIST at the end of 2022 and is not offered here.' },
        k_yard: { type: 'const', title: 'Yard (m/yd)', sym: 'yd',
                  value: () => Eng.constantText('yard_m'),
                  def: 'Three feet exactly, hence exactly 0.9144 m - just shy of a metre, which is why yard-to-metre conversions land so close to one. Multiply yards by this number to get metres.',
                  unit: 'm',
                  src: 'Exact by definition (1959 agreement): derived as 3 \u00D7 the international foot.' },
        k_mile: { type: 'const', title: 'Mile (km/mi)', sym: 'mi',
                  value: () => Eng.constantText('mile_km'),
                  def: 'The statute mile: 5280 feet, hence exactly 1.609344 km. Multiply a distance in miles by this number to get kilometres.',
                  unit: 'km',
                  src: 'Exact by convention: derived as 5280 \u00D7 the international foot (exactly 0.3048 m, 1959), in kilometres.' },
        k_nmi: { type: 'const', title: 'Nautical mile (km/nmi)', sym: 'nmi',
                 value: () => Eng.constantText('nmi_km'),
                 def: 'One minute of latitude, rounded to exactly 1852 m - 1.852 km - by international agreement in 1929 so that charts, radar and flight plans all mean the same step. Multiply distances in nautical miles by this number to get kilometres.',
                 unit: 'km',
                 src: 'Exact by definition (international agreement, 1929): 1852 m, expressed in km.' },
        k_au: { type: 'const', title: 'Astronomical unit (km/au)', sym: 'au',
                value: () => Eng.constantText('au_km'),
                def: 'The yardstick of the solar system, fixed by the IAU in 2012 at exactly this many kilometres - close to the mean Earth-Sun distance. It became a defined number so planetary ephemerides stopped depending on an ever-refining measurement.',
                unit: 'km',
                src: 'Exact by definition (IAU 2012, Resolution B2): 149 597 870 700 m, expressed in km.' },
        k_ly: { type: 'const', title: 'Light-year (km/ly)', sym: 'ly',
                value: () => Eng.constantText('ly_km'),
                def: 'How far light goes in one Julian year: c \u00D7 365.25 days, exactly 9.46 trillion km - exact because both inputs are defined numbers, no measurement of starlight required. Multiply distances in light-years by this number to get kilometres.',
                unit: 'km',
                src: 'Derived as 299 792 458 \u00D7 31 557 600 (the Julian year in seconds), both exact, divided by 1000 for km: 9 460 730 472 580.8 km exactly.' },
        k_oz: { type: 'const', title: 'Ounce (g/oz)', sym: 'oz',
                value: () => Eng.constantText('oz_g'),
                def: 'The avoirdupois ounce: one sixteenth of a pound, hence exactly 28.349523125 g - the kitchen-scale number behind "an ounce". Multiply ounces by this number to get grams. Precious metals weigh by a different ounce (troy, about 31.1 g), which has its own history.',
                unit: 'g',
                src: 'Exact by convention: derived as one sixteenth of the international pound (exactly 0.45359237 kg), in grams.' },
        k_lb: { type: 'const', title: 'Pound (kg/lb)', sym: 'lb',
                value: () => Eng.constantText('lb_kg'),
                def: 'The avoirdupois pound: exactly 0.45359237 kg since the same 1959 agreement that fixed the foot - which is why the digits look arbitrary; they were chosen to end a two-sided argument, not to be round. Multiply a mass in pounds by this number to get kilograms.',
                unit: 'kg',
                src: 'Exact by definition (1959 International Yard and Pound Agreement); NIST SP 811 prints it bold as exact.' },
        k_tonus: { type: 'const', title: 'Short ton (t/ton)', sym: 'ton',
                   value: () => Eng.constantText('ton_us_t'),
                   def: 'The US short ton: exactly 2000 pounds - just under a metric tonne, at 0.90718474 t. Multiply short tons by this number to get tonnes. The British long ton (2240 lb) was exactly 1.0160469088 t; three "tons" within 12 percent of each other, so tables should always say which.',
                   unit: 't',
                   src: 'Exact by convention: derived as 2000 \u00D7 the international pound (exactly 0.45359237 kg), expressed in tonnes.' },
        k_tonne: { type: 'const', title: 'Metric ton (kg/t)', sym: 't',
                   value: () => Eng.constantText('tonne_kg'),
                   def: 'Exactly 1000 kilograms - the metric ton, spelled with an e and written t precisely to keep it out of the short-ton/long-ton argument. Multiply tonnes by this number to get kilograms.',
                   unit: 'kg',
                   src: 'Exact by definition (SI accepts the tonne as a special name for 1000 kg).' },
        k_galus: { type: 'const', title: 'Gallon, US (L/gal)', sym: 'gal',
                   value: () => Eng.constantText('gal_us_L'),
                   def: 'The US liquid gallon: exactly 231 cubic inches - a Tudor-era wine measure frozen in place - hence exactly 3.785 411 784 litres. Multiply US gallons by this number to get litres.',
                   unit: 'L',
                   src: 'Exact by convention, derived as 231 \u00D7 (foot/12)\u00B3 with the 1959 foot; NIST SP 811 lists 3.785 412 L to seven figures.' },
        k_galimp: { type: 'const', title: 'Gallon, imperial (L/gal)', sym: 'gal',
                    value: () => Eng.constantText('gal_imp_L'),
                    def: 'The imperial gallon of Britain and Commonwealth usage: exactly 4.54609 litres, about a fifth larger than the US gallon above - the reason "miles per gallon" needs an accent. Multiply imperial gallons by this number to get litres.',
                    unit: 'L',
                    src: 'Exact by definition in UK law (Weights and Measures Act 1963): 4.54609 L.' },
        k_acre: { type: 'const', title: 'Acre (ha/acre)', sym: 'acre',
                  value: () => Eng.constantText('acre_ha'),
                  def: 'The international acre: 43 560 square feet exactly - a hundred chains by a chain of medieval ploughing, rounded into exact metric terms at 0.40468564224 hectares. Multiply acres by this number to get hectares.',
                  unit: 'ha',
                  src: 'Exact by convention: derived as 43 560 \u00D7 (international foot)\u00B2 / 10 000, the hectare.' },
        k_bar: { type: 'const', title: 'Bar (kPa/bar)', sym: 'bar',
                 value: () => Eng.constantText('bar_kPa'),
                 def: 'Exactly 100 kilopascals - the pressure unit meteorologists meet as the millibar. Sea-level standard atmosphere is exactly 1.01325 bar, so weather maps and this row are a rounding apart by design. Multiply bars by this number to get kilopascals.',
                 unit: 'kPa',
                 src: 'Exact by definition; NIST SP 811 prints 1.0 E+05 Pa bold as exact.' },
        k_psi: { type: 'const', title: 'PSI (kPa/psi)', sym: 'psi',
                 value: () => Eng.constantText('psi_kPa'),
                 def: 'Pound-force per square inch - the tyre and compressed-air unit, about 6.9 kilopascals. Every input is a defined number, so this ratio is exact; but it does not terminate (an inch-squared goes into a pound-force an infinite number of times as a decimal), so the row fills however many internal digits you have set rather than ending.',
                 unit: 'kPa',
                 src: 'Derived as lb \u00D7 g\u2099 / in\u00B2 from defined inputs (0.45359237 kg, 9.80665 m/s\u00B2, 0.0254 m), in kPa: exact value 4.4482216152605 N / 6.4516 cm\u00B2.' },
        k_kwh: { type: 'const', title: 'Kilowatt hour (MJ/kWh)', sym: 'kWh',
                 value: () => Eng.constantText('kwh_MJ'),
                 def: 'One kilowatt flowing for one hour: exactly 3.6 megajoules - the unit of electricity bills, and a reminder that a watt-hour is energy, not power. Multiply kWh by this number to get megajoules.',
                 unit: 'MJ',
                 src: 'Exact by definition: 1000 W \u00D7 3600 s = 3.6 MJ, both defined numbers.' },
        k_mph: { type: 'const', title: 'Miles per hour ((km/h)/mph)', sym: 'mph',
                 value: () => Eng.constantText('mph_kmh'),
                 def: 'Exactly 1.609344 km/h per mile per hour - the same number as miles to kilometres, because both time units are already hours. Multiply a speed in mph by this number to get km/h.',
                 unit: 'km/h',
                 src: 'Exact by convention: derived as 5280 \u00D7 0.3048 / 1000 - the mile-to-km factor, unchanged because hours cancel.' },
        k_knot: { type: 'const', title: 'Knot ((km/h)/kn)', sym: 'kn',
                  value: () => Eng.constantText('knot_kmh'),
                  def: 'One nautical mile per hour: exactly 1.852 km/h - a knot is already "per hour", so the hours cancel and the answer is just the nautical mile in km. About 1.15 mph.',
                  unit: 'km/h',
                  src: 'Exact by definition: 1852 m/h expressed in km/h. (In m/s the same ratio recurs forever; choosing km/h as the target makes it terminate.)' },
        k_min: { type: 'const', title: 'Minute (min)', sym: 'min',
                 value: () => Eng.constantText('t_minute'),
                 def: 'Sixty seconds - a Babylonian inheritance, like the hour\u2019s 60 and the circle\u2019s 360. Since 1967 the second is defined by cesium rather than by the sky, which makes the minute exactly this many SI seconds: no measurement of Earth\u2019s wobble enters the number.',
                 unit: 's',
                 src: 'Exact by definition: 60 s. The second is the SI base unit - it has no row here because there is nothing to convert it with.' },
        k_hour: { type: 'const', title: 'Hour (h)', sym: 'h',
                  value: () => Eng.constantText('t_hour'),
                  def: 'Sixty minutes, 3600 seconds - one twenty-fourth of a day exactly as the day is defined today. The symbol is h in SI usage; hr survives only in tables that never read the brochure.',
                  unit: 's',
                  src: 'Exact by definition: 60 \u00D7 60 s, derived from the minute above.' },
        k_day: { type: 'const', title: 'Day (d)', sym: 'd',
                 value: () => Eng.constantText('t_day'),
                 def: 'Exactly 86 400 SI seconds - a day defined by the clock, not the sky. Earth\u2019s actual rotation wanders around that figure by milliseconds (and is slowly lengthening), which is why civil time occasionally takes whole-second corrections; for arithmetic, though, the day is this integer and nothing else.',
                 unit: 's',
                 src: 'Exact by convention (the day is defined as 86 400 SI seconds; SI accepts d as a unit of time). Derived here as 24 \u00D7 3600.' },
        k_week: { type: 'const', title: 'Week (wk)', sym: 'wk',
                  value: () => Eng.constantText('t_week'),
                  def: 'Seven days - the one row whose length is a social fact rather than nature, but exact as a count regardless: whatever the calendar is doing, a week is 604 800 seconds. Multiply weeks by this number to get seconds.',
                  unit: 's',
                  src: 'Exact by definition: 7 \u00D7 86 400 s, derived from the day above.' },
        k_jyear: { type: 'const', title: 'Julian year (a)', sym: 'a',
                   value: () => Eng.constantText('t_jyear'),
                   def: 'The astronomer\u2019s year: exactly 365.25 days, a convention chosen so a \u201Cyear\u201D in a formula is a fixed number of seconds instead of the calendar\u2019s 365/366 shuffle - and the yardstick the parsec and light-year are measured against. Not a tropical year (which drifts through the seasons) or a calendar year; when a paper says \u201Cyr\u201D this is usually what it means.',
                   unit: 's',
                   src: 'Exact by convention (IAU): 365.25 \u00D7 86 400 = 31 557 600 s. The Conversions light-year is this number times c.' },
        // ---- Register browser --------------------------------------------
        // Every register that holds a value - the ten keyed slots plus any
        // number an SSTO filed (42, -1, ...).
        //
        // `items` is a GETTER so the list is always live, including right
        // after a delete from this screen.
        registers: {
            title: 'Registers',
            get items() {
                const rows = [];
                for (let n = 0; n < Eng.KEYED_REGISTERS; n++) {
                    const v = Eng.regGet(n);
                    if (v !== null) rows.push([String(n), 'reg:' + n, () => Eng.rowText(v)]);
                }
                // Extended registers, merged in NUMERIC order. Sorting the keys
                // rather than trusting Map insertion order matters: without it
                // 42 could sit above -1 just because of when each was first
                // stored, and a list you cannot scan is not a browser.
                Array.from(Eng.extRegEntries())
                    .sort((a, b) => a[0] - b[0])
                    .forEach(([n, v]) => rows.push([String(n), 'reg:' + n, () => Eng.rowText(v)]));
                // Numeric order across keyed and extended registers.
                rows.sort((a, b) => Number(a[1].slice(4)) - Number(b[1].slice(4)));
                // Placeholder row keeps the shape of every other row.
                if (!rows.length) rows.push(['(all registers empty)', 'reg:none']);
                rows.push(['Clear all registers', 'regs_clear']);
                return rows;
            },
            // Tap a register row = recall. Pushed onto the STACK rather than
            // written to the entry line like RCL, for one reason that outranks
            // consistency: recallToEntry REPLACES whatever is being typed, and a
            // browser is exactly where you would be looking away from a half-typed
            // entry. A push cannot destroy an edit; it commits one first (like
            // every other mover) so ordering stays what you expect.
            act(n) {
                // Not a register number: the only such row is the '(all registers
                // empty)' placeholder, whose id is 'reg:none' and so arrives here as
                // NaN. It must not ERR - nothing was wrong - and it must not be a
                // silent dead row either, so it answers with its own line.
                if (!Number.isFinite(n)) { showToast('Nothing stored yet', 1400); return; }
                const v = Eng.regGet(n);
                if (v === null) { flashErr(); renderMenu(); return; }   // vanished under us
                if (currentInput !== "") handleEnter();
                stack.push(v);
                closeMenu();
                updateDisplay();
                showLcdNotice('Rcl ' + n, 1200);
            },
            // Delete sits on its own target inside the row - the '?' grammar -
            // so tapping the row recalls and never deletes by accident. No
            // confirm: one visible value, named on the line you are aiming at,
            // and recoverable by storing it again. "Clear all" IS confirmed, two
            // rows below, because that one takes everything.
            mark(i) {
                const row = this.items[i];
                if (!row || row[1].indexOf('reg:') !== 0) return '';
                const n = Number(row[1].slice(4));
                // ...but never on the placeholder, which is a reg: row with no
                // register behind it - there would be nothing for its x to clear.
                if (!Number.isFinite(n)) return '';
                return `<span class="menu-q menu-del" title="Clear register ${escHtml(String(n))}" ` +
                       `onclick="regsDel(event, ${JSON.stringify(n)})">\u00D7</span>`;
            },
        },
        regs_clear: { type: 'confirm', title: 'Clear all registers',
                      text: 'Empty EVERY register - the ten keyed slots and any wider numbers named by SSTO. The stack, the entry line and your settings are untouched. This cannot be undone.',
                      done: 'All registers cleared',
                      action: () => { Eng.clearEveryRegister(); paintRegTags(); updateDisplay(); } },
        prefs: { title: 'Preferences', items: [
            ['Display digits',  'p_disp',  () => String(prefs.displayDigits)],
            ['Internal digits', 'p_int',   () => String(prefs.internalDigits)],
            ['Large \u2192 sci at', 'p_scill', () => String(prefs.sciLargeAt)],
            ['Small \u2192 sci at', 'p_scis',  () => String(prefs.sciSmallZeros)],
            ['Edit zeros \u2192 sci', 'p_editz', () => prefs.editSciZeros ? String(prefs.editSciZeros) : 'Off'],
            ['Screen\u2026',      'screen'],
            ['Key feedback',    'p_haptic', () => hapticModeName(prefs.hapticMode)],
            ['Key shortcuts',   'p_kbdhints', () => prefs.kbdHints ? 'On' : 'Off'],
            ['Stored settings', 'stored'],
        ]},
        // How the glass looks, one drawer: two tone detents and the glass
        // shape. The tone and shape screens preview as you move (see the
        // live-preview note at menuChoiceStep). No line-count row lives here
        // any more: pinch (and Ctrl+wheel) is the control for both the stack
        // and the menu copy, and their detents persist without one.
        screen: { title: 'Screen', items: [
            ['LCD brightness', 'p_bright', () => String(prefs.lcdBright)],
            ['LCD contrast',   'p_contrast', () => String(prefs.lcdContrast)],
            // The glass SHAPE, one per orientation. These exist because the shape is
            // the single number every proportion hangs from, and hardware we cannot
            // test on may want a different one - not as a layout toy for the user to
            // juggle. Both preview live (the panel re-resolves as you step) and both
            // refuse a value that would strand keys off screen or starve the history
            // window, so a wrong turn cannot make the calculator unusable.
            ['Glass shape',    'p_ratiop', () => lcdRatioName(prefs.lcdRatioPortrait)],
            ['Shape (landscape)', 'p_ratiol', () => lcdRatioName(prefs.lcdRatioLandscape)],
        ]},
        // What the app may remember across launches. One submenu so the
        // question is asked in one place; every entry defaults to remembering,
        // and the last entry can wipe ALL stored state (prefs included) with
        // a two-press OK - no dialogs on this calculator, armed-OK is the
        // confirm idiom the register Clear flow already uses.
        stored: { title: 'Stored settings', items: [
            ['Remember zoom',      's_zoom',   () => prefs.rememberZoom ? 'On' : 'Off'],
            ['Remember angle',     's_angle',  () => prefs.rememberAngle ? 'On' : 'Off'],
            ['Remember notation',  's_notat',  () => prefs.rememberNotation ? 'On' : 'Off'],
            ['Remember fraction',  's_frac',   () => prefs.rememberFrac ? 'On' : 'Off'],
            ['Remember entry mode','s_entry',  () => prefs.rememberEntryMode ? 'On' : 'Off'],
            ['Remember registers', 's_regs',   () => prefs.rememberRegisters ? 'On' : 'Off'],
            ['Remember stack',     's_stack',  () => prefs.rememberStack ? 'On' : 'Off'],
            ['Remember history',   's_hist',   () => prefs.rememberHistory ? 'On' : 'Off'],
            ['Remember functions', 's_fns',    () => prefs.rememberFunctions ? 'On' : 'Off'],
            ['Reset all storage',  's_reset'],
        ]},
        s_zoom: { type: 'toggle', title: 'Remember zoom',
                  hint: 'On: the stack pinch detent is saved and returns on the next launch. Off: every launch starts at the factory line count. The MENU\u2019s own copy zoom always persists, whatever this is set to.',
                  labels: ['Session only', 'Remember'],
                  get: () => prefs.rememberZoom, set: v => { prefs.rememberZoom = v; } },
        s_angle: { type: 'toggle', title: 'Remember angle',
                   hint: 'On: Deg/Rad returns to wherever you left it. Off: every launch starts in Degrees.',
                   labels: ['Always Deg', 'Remember'],
                   get: () => prefs.rememberAngle, set: v => { prefs.rememberAngle = v; } },
        s_notat: { type: 'toggle', title: 'Remember notation',
                   hint: 'On: Scientific/Engineering returns as left. Off: every launch starts Scientific.',
                   labels: ['Always Scientific', 'Remember'],
                   get: () => prefs.rememberNotation, set: v => { prefs.rememberNotation = v; } },
        // Sits with the other display-mode toggles: the fraction view is a mode
        // reached from the keypad (Fn + a cursor key), not data you typed.
        s_frac: { type: 'toggle', title: 'Remember fraction',
                  hint: 'On: the fraction view returns as left - whichever of DEC, MIX or FRA the LCD lamp read when you closed the app. Off: every launch starts Decimal. The mode itself is set with Fn + a cursor key; there is no row for it under Preferences.',
                  labels: ['Always Decimal', 'Remember'],
                  get: () => prefs.rememberFrac, set: v => { prefs.rememberFrac = v; } },
        s_entry: { type: 'toggle', title: 'Remember entry mode',
                   hint: 'On: RPN/ALG returns to wherever you left it. Off: every launch starts in RPN. The mode itself is set with Inv on the Deg/Rad key; CMD mode joins with Fn+Inv on it (RPN side only).',
                   labels: ['Always RPN', 'Remember'],
                   get: () => prefs.rememberEntryMode, set: v => { prefs.rememberEntryMode = v; } },
        s_regs: { type: 'toggle', title: 'Remember registers',
                  hint: 'On: the ten STO registers return with their values. Off: they hold nothing at launch.',
                  labels: ['Empty at launch', 'Remember'],
                  get: () => prefs.rememberRegisters, set: v => { prefs.rememberRegisters = v; } },
        s_stack: { type: 'toggle', title: 'Remember stack',
                   hint: 'On: the stack itself returns at launch, exactly as left. Off: the LCD starts empty.',
                   labels: ['Empty at launch', 'Remember'],
                   get: () => prefs.rememberStack, set: v => { prefs.rememberStack = v; } },
        s_hist: { type: 'toggle', title: 'Remember history',
                  hint: 'On: the ALG formula and CMD line history rings (the last 50 of each) return at launch. Off: both rings start empty at every launch. The rings are separate from the stack and the registers, and AC never clears them - only this setting, and Reset all storage, empty them.',
                  labels: ['Empty at launch', 'Remember'],
                  get: () => prefs.rememberHistory, set: v => { prefs.rememberHistory = v; } },
        s_fns: { type: 'toggle', title: 'Remember functions',
                 hint: 'On: the named user functions return at launch, bodies exactly as stored. Off: every function starts empty. The function store is separate from the registers and the history rings; Reset all storage empties it.',
                 labels: ['Empty at launch', 'Remember'],
                 get: () => prefs.rememberFunctions, set: v => { prefs.rememberFunctions = v; } },
        s_reset: { type: 'confirm', title: 'Reset all storage',
                   text: 'Erase every stored preference and remembered value on this device, and clear the calculator to match. This cannot be undone.',
                   done: 'Defaults restored',
                   action: () => {
                       try {
                           localStorage.removeItem(PREFS_KEY);
                           localStorage.removeItem(SESSION_KEY);
                       } catch (e) { }
                       prefs = Object.assign({}, PREFS_DEFAULTS);
                       // Memory must follow storage: leaving the live stack
                       // and registers in place would have updateDisplay's
                       // session snapshot immediately re-save exactly what
                       // was just erased. Factory state means factory now.
                       Eng.clearStack();
                       Eng.clearEveryRegister();   // keyed AND SSTO/SRCL slots
                       Eng.setLastX(null);
                       currentInput = ''; cursorPos = 0; pendingNegative = false;
                       // The history rings are stored state too: factory means
                       // both rings empty, in memory as well as on disk.
                       algHistory = [];
                       cmdHistory = [];
                       algHistIdx = 0; algSelecting = false; algFresh = null;
                       cmdHistIdx = 0; cmdSelecting = false; cmdFresh = null;
                       // The named functions are stored state too: factory
                       // means every one empty, in memory as well as on disk.
                       Eng.clearUserFns();
                       Eng.setAngleMode('deg');
                       updateDegRadBtnState();
                       applyPrefs();
                       // Factory prefs means welcomeArmed again - and the slip
                       // appears at the moment its words are true. The confirm
                       // screen still owns the LCD right now, so this parks as
                       // pending and paints when the menu closes.
                       showWelcomeCard();
                   } },
        p_disp: { type: 'num', title: 'Display digits',
                  hint: 'Significant digits the LCD shows (1-30). Stored values keep every internal digit; only the display rounds.',
                  min: 1, max: 30,
                  get: () => prefs.displayDigits,
                  set: v => { prefs.displayDigits = v;
                              if (prefs.internalDigits < v + 2)
                                  prefs.internalDigits = Math.min(64, v + 2); } },
        p_int: { type: 'num', title: 'Internal digits',
                 hint: 'Guard digits kept for every value (8-64, at least display + 2). Existing results keep their old precision.',
                 min: () => Math.min(prefs.displayDigits + 2, 64), max: 64,
                 get: () => prefs.internalDigits,
                 set: v => { prefs.internalDigits = v; } },
        // Five-detent choice screens. Same mechanism as a two-label toggle -
        // the scratch buffer is already an index into labels, and `values`
        // (present here, absent on booleans) maps indices back to stored
        // numbers. Level 3 is x1.00 on both axes: no filter at all, exactly
        // the pre-feature rendering, so an upgrade changes nobody's screen.
        p_bright: { type: 'toggle', title: 'LCD brightness',
                    hint: 'Backlight level (1 dim - 5 bright); 3 is the factory look. The change previews as you move - OK keeps it, Cancel puts it back.',
                    labels: ['1', '2', '3', '4', '5'], values: [1, 2, 3, 4, 5],
                    preview: v => setLcdTone(v, null),
                    get: () => prefs.lcdBright, set: v => { prefs.lcdBright = v; } },
        p_contrast: { type: 'toggle', title: 'LCD contrast',
                      hint: 'Digit legibility (1 faded - 5 hard); 3 is the factory look. The field shifts a little as you turn it, like real LCD hardware. Previews as you move - OK keeps it, Cancel puts it back.',
                      labels: ['1', '2', '3', '4', '5'], values: [1, 2, 3, 4, 5],
                      preview: v => setLcdTone(null, v),
                      get: () => prefs.lcdContrast, set: v => { prefs.lcdContrast = v; } },
        // Stepped detents, not a numeric field: this calculator takes all input from
        // its own keypad and owns no text-entry dialog for settings, and a stepped
        // list cannot produce a degenerate value. Names are the familiar shape names
        // because 'ratio 1.750' means nothing to read off an LCD line.
        p_ratiop: { type: 'toggle', title: 'Glass shape',
                    hint: 'Portrait panel shape, width to height. Every proportion follows it: a flatter glass leaves more room for keys, a taller one gives the stack more room. Changing the shape moves the line-count detent to hold the type size steady, so digits per row stay put - a taller glass shows MORE lines at the same digit size, never bigger digits. Previews as you step; every portrait shape is offered - all of them fit.',
                    labels: LCD_RATIO_LABELS, values: LCD_RATIO_VALUES,
                    preview: v => previewLcdRatio(v, false),
                    get: () => prefs.lcdRatioPortrait,
                    set: v => { prefs.lcdRatioPortrait = v; relayoutNow(); ratioCommitted(); } },
        p_ratiol: { type: 'toggle', title: 'Shape (landscape)',
                    hint: 'Panel shape when the phone is on its side. The glass is only half the screen width there and shares a short screen with the function keys, so landscape offers only the flat shapes: 2:1 (the tallest it can host), 12:5 and 14:5. Previews as you step.',
                    labels: LCD_RATIO_WIDE_LABELS, values: LCD_RATIO_WIDE_VALUES,
                    preview: v => previewLcdRatio(v, true),
                    get: () => prefs.lcdRatioLandscape,
                    set: v => { prefs.lcdRatioLandscape = v; relayoutNow(); ratioCommitted(); } },
        p_haptic: { type: 'toggle', title: 'Key feedback',
                    hint: 'What confirms a key press. Auto (the factory choice) gives each press the tick the platform can actually deliver: a vibration on phones and tablets, a quiet synthesised click on iPhone and desktop browsers, which have no motor to drive. Vibrate insists on the motor and stays silent where there is none; Click always plays the synthesised click, even on a phone. Off is silent. On a phone, sliding a press off the key cancels the tick.',
                    labels: HAPTIC_MODE_LABELS, values: HAPTIC_MODES,
                    get: () => prefs.hapticMode, set: v => { prefs.hapticMode = v; } },
        p_kbdhints: { type: 'toggle', title: 'Key shortcuts',
                    hint: 'Shows each key\u2019s computer-keyboard shortcut - the letter underlined in the label where one exists, a corner mark where it does not - always for the face the key is showing right now, so latching Fn moves the ln key\u2019s mark from n to G with its label. The \u201c?\u201d key toggles this setting from anywhere outside the Menu. A desktop learning aid; off by default. A phone with a Bluetooth keyboard can switch it on too. Hides while the Menu owns the screen.',
                    labels: ['Off', 'On'],
                    get: () => prefs.kbdHints, set: v => { prefs.kbdHints = v; } },
        // No Notation or Fraction-view rows here: Sci/Eng (Fn on Deg/Rad)
        // and Fn + a cursor key already control both, with the lamps showing
        // the state. The prefs (engNotation, fracMode) are unchanged.
        p_scill: { type: 'num', title: 'Large \u2192 sci at',
                   hint: 'Integer digits a plain number may occupy before the stack switches to scientific notation. At 15: 123456789012345 is plain, 1234567890123456 reads 1.23456789012346e+15. Raise it to see longer integers written out; nothing is ever shown with placeholder zeros - values rounded off past the display digits go scientific regardless. The edit window always shows every stored digit.',
                   min: 1, max: 64,
                   get: () => prefs.sciLargeAt,
                   set: v => { prefs.sciLargeAt = v; } },
        p_scis: { type: 'num', title: 'Small \u2192 sci at',
                  hint: 'Zeros tolerated after the decimal point before small numbers switch to scientific notation. At 5: 0.000001 stays plain, 0.0000001 reads 1e-7. Lower it to send smaller magnitudes scientific; at 0 anything with a leading zero goes (0.5 stays plain).',
                  min: 0, max: 30,
                  get: () => prefs.sciSmallZeros,
                  set: v => { prefs.sciSmallZeros = v; } },
        p_editz: { type: 'num', title: 'Edit zeros \u2192 sci',
                   hint: 'Recall into the edit window writes a number in exponent form once its PLACEHOLDER zeros exceed this. 20000000000000000000 (nineteen trailing zeros) reads 2e+19, while 12345678901234567891 keeps all twenty digits - interior zeros count as digits, not padding. Leading zeros count the same way: 0.0000000000000052 reads 5.2e-15. Every significant digit is still written out, and the exponent edits like any other value. Off (0): recall always shows every digit in full - nothing is ever abbreviated.',
                   min: 0, max: 60,
                   get: () => prefs.editSciZeros,
                   set: v => { prefs.editSciZeros = v; } },
        about: { title: 'About', doc: 'about' },
        // ---- Built-in self-test (data and runner: selftest.js) ----------
        // Every screen here is a thin shell: the row labels, values and pages
        // come from window.RPN_SELFTEST (stMenuItems/stReportLines/stFailPage/
        // stNoSuitePage), and the actions hand straight to stRun/stClear.
        // If selftest.js failed to load or parse the menu still opens and says
        // so - a broken suite must never take the menu with it.
        st_main: { title: 'Self-test', items: () =>
            (window.RPN_SELFTEST && window.RPN_SELFTEST.stMenuItems) ? RPN_SELFTEST.stMenuItems() : [
                ['Suite unavailable', null],
            ],
            // A row with no destination explains itself instead of navigating
            // nowhere: the suite file did not load, and this says so.
            act: (i) => {
                const row = menuScreen().items[i];
                if (row && row[1] === null) refuse('Self-test suite unavailable');
            }},
        // Run is a single tap, like Copy and Save: it saves the machine, runs
        // the suite, and restores it - every persistent write is held off for
        // the whole run, so nothing stored is touched even temporarily, and
        // the operation is reversible by definition. The armed-OK confirm is
        // for actions that destroy stored data or send it off-device; a run
        // does neither. The notice at the end IS the confirmation.
        st_run: { type: 'fn', title: 'Run self-test',
                  apply: () => {
                      if (window.RPN_SELFTEST && window.RPN_SELFTEST.stRun) RPN_SELFTEST.stRun();
                      else { refuse('Suite unavailable'); }
                  } },
        st_report: { title: 'Report', page: () =>
            (window.RPN_SELFTEST && window.RPN_SELFTEST.stReportLines) ? RPN_SELFTEST.stReportLines()
              : '<p>The self-test suite (selftest.js) did not load, so there is no report. ' +
                'Reload the page; if it persists, the suite file is missing or damaged.</p>' },
        st_fails: { title: 'Failures', page: () =>
            (window.RPN_SELFTEST && window.RPN_SELFTEST.stFailPage) ? RPN_SELFTEST.stFailPage() : '<p>No suite.</p>' },
        // Copy and save are single-tap actions, not confirms: overwriting the
        // clipboard (or downloading a file) is what the user asked for, no
        // other app asks twice, and the expectation is that a copy request
        // replaces the clipboard. The CPY lamp / download IS the feedback.
        // Only Run and Clear results keep the armed-OK confirm - one touches
        // the machine, the other destroys stored data.
        // (The toast at the end IS the confirmation.)
        st_copy: { type: 'fn', title: 'Copy report',
                  apply: () => {
                      if (window.RPN_SELFTEST && window.RPN_SELFTEST.stCopyReport) RPN_SELFTEST.stCopyReport();
                      else { refuse('Suite unavailable'); }
                  } },
        st_file: { type: 'fn', title: 'Save report to file',
                  apply: () => {
                      if (window.RPN_SELFTEST && window.RPN_SELFTEST.stSaveFile) RPN_SELFTEST.stSaveFile();
                      else { refuse('Suite unavailable'); }
                  } },
        st_clear: { type: 'confirm', title: 'Clear results',
                  text: 'Erase the stored self-test report on this device. This cannot be undone.',
                  done: 'Self-test results cleared',
                  armAgain: 'OK again to clear',
                  action: () => {
                      if (window.RPN_SELFTEST && window.RPN_SELFTEST.stClearReport) RPN_SELFTEST.stClearReport();
                  } },
        // `page` is a FUNCTION so the screen is rebuilt each time it opens
        // (timestamps stay fresh).
        last_err: { title: 'Last error', page: () => errLogPage() },
        // List labels are PLAIN TEXT (rendered through escHtml); page bodies
        // are HTML.
        help: { title: 'Help', items: [
            ['Navigating the display', 'h_navigate'],
            ['How the stack works', 'h_stack'],
            ['Stack manipulation keys', 'h_stackkeys'],
            ['Trig, power and log keys', 'h_trigpow'],
            ['Other keys', 'h_other'],
            ['Algebraic (ALG) mode', 'h_alg'],
            ['Command line (CMD) mode', 'h_cmd'],
            ['Keyboard shortcuts', 'h_keyboard'],
            ['Fraction view', 'h_frac'],
            ['STO / RCL registers', 'h_sto'],
            ['Menu and settings', 'h_menu'],
            ['Constants library', 'h_consts'],
            ['Functions library', 'h_funcs'],
            ['Built-in self-test', 'h_selftest'],
        ]},

        // ---- 1. Navigating the display ----------------------------------
        h_navigate: { title: 'Navigating the display', doc: 'h_navigate' },

        // ---- Built-in self-test ------------------------------------------
        h_selftest: { title: 'Built-in self-test', doc: 'h_selftest' },

        // ---- 2. How the stack works ----------------------------------------
        h_stack: { title: 'How the stack works', doc: 'h_stack' },

        // ---- 3. Stack manipulation keys ----------------------------------
        h_stackkeys: { title: 'Stack manipulation keys', doc: 'h_stackkeys' },

        // ---- 4. Trig, power and log keys ---------------------------------
        h_trigpow: { title: 'Trig, power and log keys', doc: 'h_trigpow' },

        // ---- 5. Other keys -----------------------------------------------
        h_other: { title: 'Other keys', doc: 'h_other' },

        // ---- Algebraic (ALG) mode -----------------------------------------
        h_alg: { title: 'Algebraic (ALG) mode', doc: 'h_alg' },

        // ---- Command line (CMD) mode ---------------------------------------
        h_cmd: { title: 'Command line (CMD) mode', doc: 'h_cmd' },

        // ---- Keyboard shortcuts (hardware keymap) -------------------------
        h_keyboard: { title: 'Keyboard shortcuts', doc: 'h_keyboard' },

        // ---- Fraction view (decimal / mixed / improper) -------------------
        h_frac: { title: 'Fraction view', doc: 'h_frac' },

        // ---- 6. STO / RCL registers --------------------------------------
        // Covers the Registers browser too: which key writes where, and what
        // each of the four ways to clear actually clears, is one story about
        // the same ten slots - told in two places it always goes stale.
        h_sto: { title: 'STO / RCL registers', doc: 'h_sto' },

        // ---- 7. Menu and settings ----------------------------------------
        h_menu: { title: 'Menu and settings', doc: 'h_menu' },
        // The constants chapter is deliberately structural (what the library
        // is, how rows behave, what the labels mean) - never a list of the
        // values themselves. The menus and their ? pages are the list; a
        // second copy here would go stale on the next group edit.
        h_consts: { title: 'Constants library', doc: 'h_consts' },
        // The functions chapter is structural for the same reason (how rows
        // behave, what a signature means) - the menus and their ? pages are
        // the list of functions.
        h_funcs: { title: 'Functions library', doc: 'h_funcs' },
    };


    // Measure the exact vertical area the stack + entry line occupy BEFORE
    // they are hidden (offsetHeight includes borders; margins must be added
    // by hand - getComputedStyle values are strings and can be 'auto'/empty
    // in edge states, hence the isFinite guards). The result becomes
    // --menu-h so the menu fills that area to the pixel: the panel height
    // never changes when the menu opens, on any layout or zoom state.
    function measureLcdArea() {
        const stackEl = hostId('stack');
        const entryEl = hostId('input-line');
        if (!stackEl || !entryEl) return;
        const marg = (el, side) => {
            const v = parseFloat(getComputedStyle(el)['margin' + side]);
            return isFinite(v) ? v : 0;
        };
        const h = stackEl.offsetHeight + marg(stackEl, 'Bottom')
                + entryEl.offsetHeight + marg(entryEl, 'Bottom');
        // A zero or implausibly small reading means the layout was not ready;
        // leave --menu-h unset so the CSS calc() fallback stands.
        if (!(isFinite(h) && h > LCD_WINDOW_H / 3)) return;
        hostRoot().style.setProperty('--menu-h', h + 'px');
    }

    // Re-measure while the menu is open (the open-time snapshot may predate
    // the final viewport). The stack and entry line are display:none under
    // .menu-open, so they come back for the measurement within a single JS
    // task - no intermediate frame paints. Scroll position is preserved.
    function remeasureMenuHeight() {
        const rootEl = hostRoot();
        const el = hostId('menu');
        const keepTop = el ? el.scrollTop : 0;
        const had = rootEl.classList.contains('menu-open');
        if (had) rootEl.classList.remove('menu-open');
        measureLcdArea();
        if (had) rootEl.classList.add('menu-open');
        if (el) el.scrollTop = keepTop;
    }

    function openMenu() {
        cancelStoArm();
        fnMode = false; invMode = false;   // drop modifiers on the way in
        measureLcdArea();                  // before .menu-open hides anything
        syncMenuStep();                    // window fresh: park into its range
        applyMenuFont();                   // --menu-h just moved: re-resolve type
        menuOpen = true; menuPath = []; menuSel = 0; menuInspect = false;
        hostRoot().classList.add('menu-open');
        // Restore normal key faces/tints before painting the softkey profile.
        updateButtonStates();
        renderMenu();      // paints the keypad profile for the opening screen too
    }

    // Open the menu standing at a top-level screen (Fn on π -> Constants,
    // Fn on EE -> Functions). An unknown id is ignored; the main menu stands.
    function openMenuTo(id) {
        openMenu();
        if (!MENU_TREE[id]) return;
        menuPath.push(id);
        menuSel = 0;
        renderMenu();
    }

    function closeMenu() {
        menuEditFor = null; menuChoiceFor = null;
        menuTextFor = null; ufnCase = false; ufnFn = false;
        ufnPendingBody = null; ufnPendingName = null; ufnEditName = null;
        ufnPullBody = false;
        menuConfirmArmed = false; menuConfirmFor = null;
        menuInspect = false;
        setLcdTone(prefs.lcdBright, prefs.lcdContrast); // Exit discards any tone preview
        clearLcdRatioPreview();            // uncommitted glass-shape preview reverts
        // Drop the measured height; the next open re-measures.
        hostRoot().style.removeProperty('--menu-h');
        menuOpen = false;
        hostRoot().classList.remove('menu-open');
        // The menu overlay is gone; one full recompute puts every key back.
        updateButtonStates();   // restores every relabelled key's face + tint
        // Re-run the LCD geometry: prefs may have changed under the menu.
        lastLayoutKey = '';
        fitToViewport();
        updateDisplay();
        // A card waiting out a menu (Reset all storage arms one while the
        // confirm screens still own the LCD) paints now - if nothing used a
        // key meanwhile; showWelcomeCard re-checks armed and emptiness.
        if (welcomePending) { welcomePending = false; showWelcomeCard(); }
    }

    // Keypad profiles. Which keys are live while the menu owns the LCD depends
    // on the screen type, so painting is per-screen: applyKeypadForScreen()
    // rebuilds the bed from updateButtonStates(), writes the softkey faces for
    // the current screen, and marks the live keys .soft-live; everything else
    // stays dim and inert. On exit closeMenu() calls updateButtonStates() alone,
    // which puts every key back - there is no stash to restore.
    // ------------------------------------------------------------------
    // Key labels: written as HTML only if they match this allowlist exactly,
    // otherwise set as text. The exceptions are the log face and the mode key
    // faces (span pairs CSS lights); none is built from user input.
    const LABEL_HTML_ALLOWLIST = [
        /^log<sub>y<\/sub>\(x\)$/,      // Fn on xʸ: log base y of x
        // The mode key's two faces. Each word is a span so CSS can light it (see
        // .mode-text), and each face is spelled out exactly - not pattern-matched -
        // because "which markup may reach the DOM" is the whole point of this list.
        /^<span class="mode-text deg">Deg<\/span>\/<span class="mode-text rad">Rad<\/span>$/,
        /^<span class="mode-text sci">Sci<\/span>\/<span class="mode-text eng">Eng<\/span>$/,
        /^<span class="mode-text rpn">RPN<\/span>\/<span class="mode-text alg">ALG<\/span>$/,
        /^<span class="mode-text cmd">CMD<\/span>$/,
    ];
    function setLabel(btn, label) {
        const text = String(label);
        if (LABEL_HTML_ALLOWLIST.some(re => re.test(text))) btn.innerHTML = text;
        else btn.textContent = text;
        scheduleFitLabels();   // a new face may need a new fit factor
    }

    // --- The menu keypad profile (declarative) ------------------------------
    // The menu overlay, in the same recompute shape as the mode overlays:
    // paintMenuProfile() rebuilds the whole bed from updateButtonStates() and
    // then writes the softkey faces for the screen that is showing, so nothing
    // is painted on top of a previous pass and nothing needs stashing. On exit
    // closeMenu() calls updateButtonStates() alone, which puts every key back.
    //
    // Screen-type -> softkey strip. The five top-row movers are always
    // Exit/Back; the middle three slots and the number pad follow the screen:
    //   list   [Exit][Back][ up ][ OK ][down]      + ENTER = OK
    //   page   [Exit][Back][ -  ][ -  ][ - ]
    //   toggle [Exit][Cancel][up][ OK ][down]
    //   num    [Exit][Cancel][ - ][ OK ][ - ]      + digits . BS C live, ENTER commits
    function menuSoftkeyFaces(scr) {
        const faces = [];
        const add = (sel, label, handler) => faces.push({ sel, label, handler });
        add('button[data-func="dup"]',  'Exit', 'closeMenu()');
        // Cancel where leaving the screen throws away an edit; Back otherwise.
        add('button[data-func="over"]',
            (scr.type === 'num' || scr.type === 'toggle') ? 'Cancel' : 'Back',
            'menuBack()');
        if (scr.items) {
            add('button[data-func="swap"]', '\u25B2', 'menuMove(-1)');
            // Side keys carry the row's second action: '?' opens a description;
            // the left key closes it again.
            if (menuInspect) add('button[data-func="curL"]', '\u2190', 'menuBack()');
            else if (menuRowInfo(scr, menuSel))
                add('button[data-func="curR"]', '?', 'menuRowOpen(null, null)');
            // Over a description, OK inserts the value (or runs the function).
            if (menuInspect) {
                const info = menuRowInfo(menuScreen(), menuSel);
                add('button[data-func="roll"]',
                    info && info.type === 'fn' ? 'Run' : 'Insert', 'menuOk()');
            } else {
                add('button[data-func="roll"]', 'OK', 'menuOk()');
            }
            add('button[data-func="drop"]', '\u25BC', 'menuMove(1)');
        } else if (scr.type === 'toggle') {
            // Arrows step through the choices, OK writes one.
            add('button[data-func="swap"]', '\u25B2', 'menuMove(-1)');
            add('button[data-func="roll"]', 'OK',    'menuOk()');
            add('button[data-func="drop"]', '\u25BC', 'menuMove(1)');
        } else if (scr.type === 'confirm') {
            add('button[data-func="roll"]', 'OK', 'menuOk()');
        } else if (scr.type === 'text') {
            // The alpha bed owns the whole key bed (paintAlphaLayout); the
            // controls stay put: C clears, BS deletes, +/- is the escape hatch
            // (Back a level), Inv/Fn shift the letter page through alpha-local
            // state. The orange operators and the cursor pair sleep.
            add('button[data-func="clear"]', null, 'menuTextClear()');
            add('#key-bs',   null, 'menuTextBackspace()');
            // The sign key is the field's escape hatch, and it says so.
            add('button[data-func="neg"]',  'Esc', 'menuBack()');
            add('.btn-inv', 'Inv', 'alphaShift()');
            add('.btn-fn',  'Fn',  'alphaFn()');
        } else if (scr.type === 'num') {
            add('button[data-func="roll"]', 'OK', 'menuOk()');
            // The number pad joins: digits append, BS deletes, C clears.
            // Labels never change, only handlers.
            for (let d = 0; d <= 9; d++)
                add(`.btn-num[data-reg="${d}"]`, null, `menuEditKey('${d}')`);
            add('#key-bs',   null, 'menuEditBackspace()');
            add('button[data-func="clear"]', null, 'menuEditClear()');
        } else {
            // Doc page: the movers scroll the text one line at a time.
            add('button[data-func="swap"]', '\u25B2', 'menuScrollStep(-1)');
            add('button[data-func="drop"]', '\u25BC', 'menuScrollStep(1)');
        }
        return faces;
    }

    function applyKeypadForScreen() {
        // A fresh bed first: the menu overlay is written on top of the base
        // faces, never on top of the last screen's overlay.
        updateButtonStates();
        hostAll('.keypad button').forEach((b) => b.classList.remove('soft-live'));
        const scr = menuScreen();
        if (typeof scr.items === 'function') scr.items = scr.items();
        for (const f of menuSoftkeyFaces(scr)) {
            const btn = hostEl(f.sel);
            if (!btn) continue;
            if (f.label !== null) setLabel(btn, f.label);
            if (f.handler !== null) btn.setAttribute('onclick', f.handler);
            btn.classList.add('soft-live');
        }
        if (scr.type === 'text') {
            // The alpha keypad: the bed becomes the field's keyboard.
            paintAlphaLayout();
        } else if (scr.type === 'num') {
            // Labels never change on the number pad, only handlers - the base
            // faces above already carry them; just make the pad soft-live.
            for (let d = 0; d <= 9; d++) {
                const b = hostEl(`.btn-num[data-reg="${d}"]`);
                if (b) b.classList.add('soft-live');
            }
            const dot = hostEl('#key-dot');
            if (dot) dot.classList.add('soft-live');
        }
        // ENTER duplicates OK - except on a text field, where the key takes
        // its alpha role: a SPACE unshifted (the layout has no space key of
        // its own), and the commit (OK) under Fn. The cap wears the face the
        // press answers to. The hardware Enter keeps the field's route
        // (menuKeyHandler), so keyboard users never need the Fn.
        const enter = hostEl('.btn-enter');
        if (enter) {
            enter.classList.add('soft-live');
            if (scr.type === 'text') {
                enter.setAttribute('onclick', 'menuTextEnter()');
                // With the alpha-local Fn lit the cap reads ENTER (the commit);
                // otherwise the field's gate decides - a space the field takes
                // means SPACE, anything else means ENTER.
                setLabel(enter, (!ufnFn && scr.charOk && scr.charOk(' ', menuText))
                            ? 'SPACE' : 'ENTER');
            } else {
                enter.setAttribute('onclick', 'menuOk()');
                setLabel(enter, 'ENTER');
            }
        }
    }

    function menuScreen() { return MENU_TREE[menuPath[menuPath.length - 1] || 'main']; }

    // Numeric-editor scratch buffer: what is typed but not yet committed.
    // Initialised from the pref when an editor opens (tracked via menuPath),
    // so Back/Cancel mid-type simply never writes it anywhere.
    let menuEdit = '';
    let menuEditFor = null;      // menuPath signature that owns menuEdit

    // Text-field scratch (the alpha keypad's own buffer) and the alpha page
    // state: case (Inv) and the digit/symbol page (Fn), LOCAL to the field -
    // the machine's own latches are never touched, so leaving the field can
    // never leave a modifier armed. The naming flow's state: ufnPendingBody
    // is the line FSTO captured for the field (set at the key press, consumed
    // by the description commit); ufnPendingName is the name the field typed
    // (set at the name commit); ufnEditName is the function being edited -
    // null on a creation visit, the stored name on an edit, where it seeds
    // the fields and the commit re-keys under it. ufnPullBody marks the User
    // Functions list opened by FRCL, where selecting a row splices the BODY
    // into the line instead of the name. All die with the menu or with the
    // step that ends the visit, so no stale state leaks.
    let menuText = '';
    let menuTextFor = null;      // menuPath signature that owns menuText
    let ufnCase = false, ufnFn = false;
    let ufnPendingBody = null;
    let ufnPendingName = null;
    let ufnEditName = null;
    let ufnPullBody = false;

    // Choice screens (toggles) keep a scratch selection for exactly the same
    // reason, and with the same lifetime: it is seeded from the pref when the
    // screen opens, moved by the arrows, written by OK - and simply never
    // reaches the pref if the user leaves by Cancel/Back. Stored as an index
    // into scr.labels rather than a boolean so a screen with three or more
    // choices needs no new machinery.
    let menuChoice = 0;
    let menuChoiceFor = null;    // menuPath signature that owns menuChoice

    // The pending index, seeded from the stored value on first ask (which is
    // renderMenu's - but calling it from anywhere is safe).
    function menuChoiceVal(scr) {
        const sig = menuPath.join('/');
        if (menuChoiceFor !== sig) {
            // Boolean toggles: index 0/1. Value lists (`values`): the index
            // of the stored value, so a five-detent screen needs no new state.
            menuChoice = scr.values
                ? Math.max(0, scr.values.indexOf(scr.get()))
                : (scr.get() ? 1 : 0);
            menuChoiceFor = sig;
        }
        return menuChoice;
    }

    // Step the pending choice. Value lists (`values`) are a rotary dial with
    // hard stops at the ends; boolean toggles wrap (both arrows flip them).
    function menuChoiceStep(d) {
        const scr = menuScreen();
        const n = Math.max(2, (scr.labels || []).length);
        menuChoiceVal(scr);
        if (scr.values) {
            const j = menuChoice - d;
            if (j >= 0 && j < n) menuChoice = j;
        } else menuChoice = (menuChoice + d + n) % n;
        // Live preview: screens that draw on the glass apply the PENDING value
        // immediately. OK still commits, Cancel/Back discards; prefs are
        // untouched until OK.
        if (scr.preview) scr.preview(scr.values ? scr.values[menuChoice] : menuChoice !== 0);
        renderMenu();
    }

    function renderMenu() {
        const scr = menuScreen();
        // Lazy list screens (see menuOk): resolve before anything reads .items.
        if (typeof scr.items === 'function') scr.items = scr.items();
        const el = hostId('menu');
        // Breadcrumb: Menu › Help - context survives going deep, so a page
        // never leaves you wondering where you are.
        const trail = ['main', ...menuPath]
            .map(id => MENU_TREE[id].title).join(' \u203A ');
        // A description replaces the list it was opened from, rather than
        // stacking under it - one screen of digits at a time is all the LCD has.
        // The page comes from the row's resolver: the static tree, or the
        // store for a user-function row.
        if (menuInspect) {
            const dest = menuRowInfo(scr, menuSel);
            if (dest) {
                renderConstInfo(el, trail, dest);
                applyKeypadForScreen();
                el.scrollTop = 0;
                return;
            }
        }
        if (scr.items) {
            // Item triples [label, id, valueFn]: the third element renders a
            // live right-aligned value (Preferences), plain pairs do not.
            el.innerHTML = `<div class="menu-title">${trail}</div>` + scr.items.map(
                ([label, id, val], i) => {
                    // The '?' is a separate target from the row and stops the
                    // tap dead: a constant row means INSERT when tapped, and
                    // that must stay true even if the finger lands on the mark.
                    const q = menuRowInfo(scr, i)
                        ? `<span class="menu-q" onclick="menuRowOpen(event, ${i})">?</span>` : '';
                    // A screen may hang its own marker on the row - the same
                    // separate-tap-target grammar as '?', so a row keeps ONE
                    // meaning when tapped and offers secondary actions only on
                    // their own target. Used by the register browser's delete.
                    const mk = scr.mark ? scr.mark(i) : '';
                    return `<div class="menu-item${i === menuSel ? ' sel' : ''}"
                       onclick="menuPick(${i})"><span class="menu-num">${i + 1}</span>${escHtml(label)}${
                       val ? `<span class="menu-val">${escHtml(String(val()))}</span>` : ''}${q}${mk}</div>`;
                }
            ).join('');
        } else if (scr.type === 'num') {
            const sig = menuPath.join('/');
            if (menuEditFor !== sig) { menuEdit = String(scr.get()); menuEditFor = sig; }
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-edit-val">${menuEdit === '' ? '&nbsp;' : escHtml(menuEdit)}<span class="menu-caret">|</span></div>` +
                           `<div class="menu-hint">${mdInline(scr.hint)}</div>`;
        } else if (scr.type === 'text') {
            // The text field: what is typed, with the caret, over the alpha
            // keypad. The buffer seeds on every entry from the screen's seed
            // (a name field seeds empty for new work, the stored name for an
            // edit) and dies on exit.
            const sig = menuPath.join('/');
            if (menuTextFor !== sig) {
                menuText = scr.seed ? String(scr.seed) : '';
                menuTextFor = sig;
            }
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-edit-val">${menuText === '' ? '&nbsp;' : escHtml(menuText)}<span class="menu-caret">|</span></div>` +
                           `<div class="menu-hint">${mdInline(scr.hint)}</div>`;
        } else if (scr.type === 'toggle') {
            // Shows the PENDING choice, not the stored one - what is on the LCD
            // is what OK will write. Tapping the value steps it (a touch route
            // to the same place the arrows and the ▲/▼ softkeys lead).
            const idx = menuChoiceVal(scr);
            const shown = scr.labels[Math.min(idx, scr.labels.length - 1)];
            const storedIdx = scr.values
                ? Math.max(0, scr.values.indexOf(scr.get()))
                : (scr.get() ? 1 : 0);
            const dirty = idx !== storedIdx;
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           // Nothing is stored until OK, so the one moment that
                           // needs saying is when there is something to commit.
                           // It sits ABOVE the value rather than under the hint:
                           // the shortest LCD (landscape) clips the bottom of
                           // this screen, and a warning you have to scroll to
                           // read is a warning missed.
                           (dirty ? `<div class="menu-hint menu-keys">Changed &middot; <b>OK</b> saves, <b>Cancel</b> discards</div>` : '') +
                           // Tap steps like ▲ does (up = increase on a value
                           // list), which is menuMove(-1) in row-move terms.
                           `<div class="menu-toggle-val" onclick="menuMove(-1)">${escHtml(shown)}</div>` +
                           `<div class="menu-hint">${mdInline(scr.hint)}</div>`;
        } else if (scr.type === 'confirm') {
            // Armed-OK confirmation, the register-Clear idiom: the first OK
            // re-arms the button (label AND body change - unmistakable), the
            // second executes. Leaving the screen disarms. No dialogs.
            // The prompt sits ABOVE the body, for the same reason the toggle
            // screen's "Changed" hint does: at narrow widths the body wraps
            // tall and pushes a below-it line off the visible panel - and the
            // first OK's feedback (the label change) is exactly what a narrow
            // screen would hide. A warning you must scroll to read is a
            // warning missed. Screens whose action is not an erasure say so
            // in their own words via arm/armAgain.
            const sig = menuPath.join('/');
            if (menuConfirmFor !== sig) { menuConfirmFor = sig; menuConfirmArmed = false; }
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-toggle-val${menuConfirmArmed ? ' armed' : ''}" onclick="menuOk()">${
                            menuConfirmArmed ? (scr.armAgain || 'OK again to ERASE')
                                             : (scr.arm || 'OK to confirm')}</div>` +
                           `<div class="menu-page"><p>${mdInline(scr.text)}</p></div>`;
        } else {
            // Pages get a tappable '< back' header: the softkey strip is one
            // tap away, but a touch user mid-scroll should not have to hunt
            // for it. (Keyboard OK/Back already does this; menuOk on a page
            // calls menuBack.)
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-back" onclick="menuBack()">\u2039 back</div>` +
                           `<div class="menu-page">${scr.doc ? docHtml(scr.doc)
                             : (typeof scr.page === 'function' ? scr.page()
                                                                : (scr.page || ''))}</div>`;
        }
        applyKeypadForScreen();     // profile follows the screen just rendered
        // New screen starts at its top - never mid-scroll of the last one.
        el.scrollTop = 0;
    }

    function menuMove(d) {
        const scr = menuScreen();
        // On a choice screen the arrows aim at the value, not at rows.
        if (scr.type === 'toggle') { menuChoiceStep(d); return; }
        if (!scr.items) return;                 // pages scroll natively; no rows
        menuSel = (menuSel + d + scr.items.length) % scr.items.length;
        renderMenu();
        // keep the highlighted row in view when the list overflows the panel
        const sel = hostEl('#menu .menu-item.sel');
        if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
    }

    // Armed-confirmation state for destructive screens (Reset all storage).
    let menuConfirmArmed = false, menuConfirmFor = null;

    // ------------------------------------------------------------------
    // Welcome card: paints over the stack window (see #welcome-card in the
    // stylesheet) while the machine stays fully live: every key registers
    // normally AND clears the card in the same press.
    //   prefs.welcomeArmed  persisted; "this machine is unused since reset".
    //   welcomeShowing      runtime; the card is on screen. Gates LCD zoom,
    //                       and the timeout fade clears only this bit.
    const WELCOME_MS = 10000;
    let welcomeShowing = false, welcomeTimer = null, welcomePending = false;

    function showWelcomeCard() {
        if (!prefs.welcomeArmed) return;
        // The card never covers someone's numbers. Armed-but-non-empty is a
        // can't-happen (only a debugger re-arm or hand-edited blob gets here);
        // the honest cleanup is to treat the moment as passed: disarm, and let
        // the stack show.
        if (stack.length > 0 || currentInput !== '') {
            prefs.welcomeArmed = false; savePrefs(); return;
        }
        // Called while a real menu owns the LCD (Reset all storage does exactly
        // this): stand in the wings and paint when the menu closes. Same for a
        // notice on the glass - the confirmation answers the user's last act,
        // the card waits for it to retire. Any key used meanwhile disarms, and
        // the pending show simply evaporates.
        if (menuOpen || lcdNoticeShowing) { welcomePending = true; return; }
        const el = hostId('welcome-card');
        if (!el) return;
        welcomeShowing = true;
        el.classList.remove('fading');
        el.hidden = false;
        // Timed from this paint, not from boot: restore/apply/layout run first,
        // and seconds spent before the card is readable are not reading time.
        clearTimeout(welcomeTimer);
        welcomeTimer = setTimeout(hideWelcomeCard, WELCOME_MS);
    }

    function hideWelcomeCard() {
        if (!welcomeShowing) return;
        welcomeShowing = false;         // gates lift now; the fade is only pixels
        clearTimeout(welcomeTimer);
        const el = hostId('welcome-card');
        if (!el) return;
        el.classList.add('fading');     // ~0.45s: "this was a notice, not a mode"
        setTimeout(() => { el.hidden = true; }, 500);
    }

    // One press of any real input says the machine is in use: the card goes
    // (if it was up) and the flag goes with it, persisted. Called BEFORE the
    // key's own action runs, so a digit types into the entry line and dismisses
    // the card as one gesture - which is the whole point of the design.
    function markUsage() {
        // Disarm FIRST: hiding the notice can hand the glass to a pending
        // welcome card (hideLcdNotice drains it), and a press is exactly the
        // usage that retires the card for good - it must not repaint itself.
        if (prefs.welcomeArmed) { prefs.welcomeArmed = false; savePrefs(); }
        hideWelcomeCard();
        hideLcdNotice();
    }

    // LCD notice: the machine's own voice for in-device feedback (Sto/Rcl
    // echoes, menu confirmations, self-test results). One line painted on the
    // glass just under the annunciator strip, sized to its text, opaque so it
    // reads over whatever stack row is beneath it; the rest of the stack stays
    // visible. Cleared by any key press (markUsage) or by its timer. Messages
    // are written inside the LCD_NOTICE_MAX glyph budget so even a 350px
    // pop-out never ellipses one; the CSS overflow rule is the safety net, not
    // the design. level 'confirm' paints orange: a destructive act,
    // acknowledged - the same colour family as the level-0 answer highlight.
    const LCD_NOTICE_MAX = 28;
    let lcdNoticeTimer = null, lcdNoticeShowing = false;

    function showLcdNotice(msg, ms, level) {
        const el = hostId('lcd-notice');
        if (!el) return;
        // The notice wins the glass over a welcome card already painted:
        // the confirmation answers the user's actual last act.
        hideWelcomeCard();
        msg = String(msg);
        if (msg.length > LCD_NOTICE_MAX)
            msg = msg.slice(0, LCD_NOTICE_MAX - 1) + '\u2026';
        el.textContent = msg;
        el.classList.toggle('confirm', level === 'confirm');
        el.hidden = false;
        lcdNoticeShowing = true;
        clearTimeout(lcdNoticeTimer);
        lcdNoticeTimer = setTimeout(hideLcdNotice, ms || 2500);
    }

    function hideLcdNotice() {
        clearTimeout(lcdNoticeTimer);
        lcdNoticeShowing = false;
        const el = hostId('lcd-notice');
        if (el) el.hidden = true;
        // The glass is free: a welcome card that waited behind this notice
        // (Reset all storage arms both) paints now. showWelcomeCard re-checks
        // armed and emptiness - a key press meanwhile disarmed it for good.
        if (welcomePending) { welcomePending = false; showWelcomeCard(); }
    }
    // Inline links inside help chapters ('[Help](#h_navigate)') open their
    // target through the menu: the path built is identical to Menu > Help >
    // <chapter>, which is what gives Back and Exit their normal meaning - back
    // from a chapter lands on the Help list, Exit leaves the menu outright.
    // Links can be tapped from an About page already inside the menu, hence
    // openMenu() only when one is not up; openMenu resets menuPath, so the
    // path follows it.
    function docLink(chapterId) {
        if (!menuOpen) openMenu();
        menuPath = ['help'];
        if (chapterId && MENU_TREE[chapterId]) { menuPath.push(chapterId); }
        menuSel = 0;
        renderMenu();
    }

    // The row's own x target. Separate from act() because it must NOT close the
    // menu - you are tidying the list, not finished with it - and it re-renders
    // through the items getter, so the line you cleared is gone on the next
    // paint and the selection lands where your eye still is.
    function regsDel(ev, n) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (Eng.regGet(n) === null) return;          // already empty: nothing to do
        Eng.regSet(n, null);
        paintRegTags();                          // digit-key tags agree with the list
        updateDisplay();                         // session snapshot follows
        // Keep the highlight on a real row after the list shrinks by one.
        const len = menuScreen().items.length;
        if (menuSel >= len) menuSel = Math.max(0, len - 1);
        renderMenu();
    }

    function menuOk() {
        const scr = menuScreen();
        // A list screen may build its rows on the fly (the Self-test menu's
        // rows depend on the stored report). Resolve lazily so every reader
        // - this function, renderMenu, menuMove, menuRowInfo - sees the same
        // list; plain arrays pass through untouched.
        if (typeof scr.items === 'function') scr.items = scr.items();
        if (scr.type === 'num')    return menuEditCommit();
        if (scr.type === 'text')   return menuTextCommit();
        if (scr.type === 'confirm') {
            if (!menuConfirmArmed) { menuConfirmArmed = true; renderMenu(); return; }
            scr.action();
            menuConfirmArmed = false; menuConfirmFor = null;
            // The notice belongs to the screen: each confirm carries its own
            // done text, painted on the glass in orange - a destructive act,
            // acknowledged. The menu exits all the way out (not one level
            // back): the notice lives ON the LCD, and a menu still open over
            // it would swallow the confirmation. Notice first, exit second -
            // a welcome card armed by the action itself then waits behind the
            // notice (showWelcomeCard's pending path) and paints when it
            // retires.
            showLcdNotice(scr.done || 'Storage erased', 1800, 'confirm');
            closeMenu();
            return;
        }
        // Leaving this screen for another: invalidate any editor scratch so
        // RE-entering an editor reseeds from the stored pref - validity cannot
        // be keyed on the path string alone, because leave-and-return gives the
        // SAME string and a stale typed buffer would greet the user.
        menuEditFor = null; menuTextFor = null;
        if (scr.type === 'toggle') {              // commit the choice the arrows
            const i = menuChoiceVal(scr);         // landed on, then leave - the
            scr.set(scr.values ? scr.values[i] : i !== 0);
            applyPrefs(); savePrefs();            // number editor's flow: OK
            menuBack();                           // writes, Cancel does not
            return;
        }
        if (!scr.items) { menuBack(); return; }   // ENTER on a page = back out
        const target = scr.items[menuSel][1];
        // Rows whose id carries the 'reg:' prefix are ACTIONS on live register
        // state, not destinations - same precedent as a 'const' row below, which
        // inserts instead of navigating. Dispatched here rather than by giving
        // each row its own onclick because rows are generated: this is the one
        // place that knows which row was chosen, for keyboard and touch alike.
        if (scr.act && typeof target === 'string' && target.indexOf('reg:') === 0) {
            scr.act(Number(target.slice(4)));
            return;
        }
        // The same dispatch for the Stored Functions browser: an 'sf:' row is
        // an action (insert the stored line), not a destination.
        if (scr.act && typeof target === 'string' && target.indexOf('sf:') === 0) {
            scr.act(Number(target.slice(3)));
            return;
        }
        // And the same for the User Functions list: a 'uf:' row's id carries
        // the NAME (a string, not a number), and the row's act puts it to work.
        if (scr.act && typeof target === 'string' && target.indexOf('uf:') === 0) {
            scr.act(target.slice(3));
            return;
        }
        // Rows with no destination (a null id) are explanatory only: the row's
        // own act hook, if it has one, answers the tap; otherwise nothing
        // happens, which is the correct response to "there is nothing here".
        if (target === null || target === undefined) {
            if (scr.act) scr.act(menuSel);
            return;
        }
        const dest = MENU_TREE[target];
        if (dest && dest.type === 'const') {
            // A constant row is an action, not a screen: hand the value to
            // the entry line exactly as the π / e keys do, then leave the
            // menu so the user sees what landed. Anchor semantics (head of
            // the 40-digit string in view) come free with appendNum. The
            // value on the entry line IS the confirmation - no notice.
            const text = dest.value();
            closeMenu();
            insertConst(text);
            return;
        }
        if (dest && dest.type === 'fn') {
            // A function row is an action, not a screen - the twin of the
            // const row above with the verb swapped: close the menu, then
            // run the function exactly like a key press, operands coming
            // off the stack top in spoken order. The result IS the repaint,
            // so unlike an insertion it needs no toast; a refusal lands on
            // the LCD through refuse() like any other key refusal.
            closeMenu();
            dest.apply();
            return;
        }
        if (dest) { menuPath.push(target); menuSel = 0; renderMenu(); }
    }

    // --- numeric editor keys ----------------------------------------------
    function menuEditKey(ch) {
        if (menuEdit === '0') menuEdit = '';       // typing over the seed zero
        if (menuEdit.length < 3) menuEdit += ch;   // <=3 digits: clamped anyway
        renderMenu();                              // taps need a repaint too
    }
    function menuEditBackspace() { menuEdit = menuEdit.slice(0, -1); renderMenu(); }
    function menuEditClear()     { menuEdit = ''; renderMenu(); }
    function menuEditCommit() {
        const scr = menuScreen();
        const v = parseInt(menuEdit, 10);
        if (isNaN(v)) { flashErr(); return; }      // empty field: stay and show ERR
        let min = typeof scr.min === 'function' ? scr.min() : scr.min;
        const clamped = Math.max(min, Math.min(scr.max, v));
        scr.set(clamped);                          // setter owns its invariants
        applyPrefs(); savePrefs();
        menuBack();                                // committed: back to the list
    }

    // --- the alpha keypad --------------------------------------------------
    // A text field owns the LCD, so the bed becomes its keyboard: the 29
    // usable slots (everything but C, Menu, the orange operators, the cursor
    // pair, Inv, Fn, Deg/Rad, ENTER, backspace and +/-) carry a-z in DOM
    // order, with the three leftovers holding the symbols a name needs:
    // "0" is the underscore, the dot key stays a dot, and "3" keeps its
    // digit as the plain-face spare. Inv shifts the page to A-Z; Fn shifts
    // it to the digits (the ten number keys) and symbols; Fn+Inv combines.
    // Each entry is [selector, base, inv, fn, fnInv]; the handler appends the
    // FACE that is showing, so a key means what its cap says on every page.
    // The four faces, in DOM order: base (a-z, with @ _ . on the three
    // symbol keys), Inv (A-Z plus # " , on those keys), Fn (the digit pad
    // plus the 18 program symbols on the letter slots), and Fn+Inv (the 8
    // operator symbols from the top left, then blanks - a key with no face
    // on this page paints blank and dim, its old cap never showing). The
    // number keys and the dot stay live on every page.
    const UFN_ALPHA = [
        ['button[data-func="dup"]',   'a', 'A', '{', '~'],
        ['button[data-func="over"]',  'b', 'B', '}', '^'],
        ['button[data-func="swap"]',  'c', 'C', '[', '-'],
        ['button[data-func="roll"]',  'd', 'D', ']', '+'],
        ['button[data-func="drop"]',  'e', 'E', '<', '='],
        ['button[data-func="sto"]',   'f', 'F', '>', ';'],
        ['button[data-func="edit"]',  'g', 'G', '(', ':'],
        ['button[data-func="pow"]',   'h', 'H', ')', '?'],
        ['button[data-func="pct"]',   'i', 'I', '`', ''],
        ['button[data-func="sin"]',   'j', 'J', '\'', ''],
        ['button[data-func="cos"]',   'k', 'K', '|', ''],
        ['button[data-func="tan"]',   'l', 'L', '\\', ''],
        ['button[data-func="ln"]',    'm', 'M', '/', ''],
        ['button[data-func="log"]',   'n', 'N', '!', ''],
        ['button[data-func="sqrt"]',  'o', 'O', '$', ''],
        ['button[data-func="recip"]', 'p', 'P', '%', ''],
        ['button[data-func="pi"]',    'q', 'Q', '&', ''],
        ['button[data-func="EE"]',    'r', 'R', '*', ''],
        ['.btn-num[data-reg="7"]',    's', 'S', '7', '7'],
        ['.btn-num[data-reg="8"]',    't', 'T', '8', '8'],
        ['.btn-num[data-reg="9"]',    'u', 'U', '9', '9'],
        ['.btn-num[data-reg="4"]',    'v', 'V', '4', '4'],
        ['.btn-num[data-reg="5"]',    'w', 'W', '5', '5'],
        ['.btn-num[data-reg="6"]',    'x', 'X', '6', '6'],
        ['.btn-num[data-reg="1"]',    'y', 'Y', '1', '1'],
        ['.btn-num[data-reg="2"]',    'z', 'Z', '2', '2'],
        ['.btn-num[data-reg="3"]',    '@', '#', '3', '3'],
        ['.btn-num[data-reg="0"]',    '_', '"', '0', '0'],
        ['#key-dot',                   '.', ',', '.', '.'],
        // The cursor pair joins the layout as display-only: left/right on
        // the base and symbol pages, up/down under Inv (the keypad's own
        // Inv faces). The field is append-at-end, so they type nothing.
        ['button[data-func="curL"]', '\u2190', '\u2191', '\u2190', '\u2190'],
        ['button[data-func="curR"]', '\u2192', '\u2193', '\u2192', '\u2192'],
    ];

    // Paint the page that is showing. The face is chosen from the LOCAL
    // ufnCase/ufnFn state, never the machine's latches. A key whose face on
    // this page is empty ('') paints blank and DIM - no soft-live, so the
    // bed's own dimmed styling shows and the key is inert - rather than
    // wearing its old cap, which would only confuse.
    function paintAlphaLayout() {
        for (const [sel, base, inv, fn, fnInv] of UFN_ALPHA) {
            const btn = hostEl(sel);
            if (!btn) continue;
            const face = ufnFn ? (ufnCase ? fnInv : fn)
                     : ufnCase ? inv : base;
            const isArrow = sel.indexOf('curL') >= 0 || sel.indexOf('curR') >= 0;
            if (face === '') {
                // No face on this page: blank and dim, the old cap never showing.
                setLabel(btn, '');
                btn.setAttribute('onclick', 'alphaIdle()');
            } else if (isArrow) {
                // The cursor pair wears its glyph but types nothing (the field
                // is append-at-end): dim and inert, visible but not a key to type.
                setLabel(btn, face);
                btn.setAttribute('onclick', 'alphaIdle()');
            } else {
                setLabel(btn, face);
                btn.setAttribute('onclick', `menuTextKey(${JSON.stringify(face)})`);
                btn.classList.add('soft-live');
            }
        }
        // The Inv/Fn LEDs follow the local page state, repainted every pass
        // so the lamp can never disagree with the cap after a re-render.
        const ib = hostEl('.btn-inv'), fb = hostEl('.btn-fn');
        if (ib) ib.classList.toggle('mod-armed', ufnCase);
        if (fb) fb.classList.toggle('mod-armed', ufnFn);
    }

    // A no-op for the keys that wear a glyph but type nothing (the cursor
    // pair) - they stay dim and inert.
    function alphaIdle() {}

    // Inv: the case page. Fn: the digit/symbol page. Both flip a local flag
    // and repaint (the LEDs follow in paintAlphaLayout); the machine's
    // invMode/fnMode stay untouched.
    function alphaShift() { ufnCase = !ufnCase; renderMenu(); }
    function alphaFn()    { ufnFn = !ufnFn; renderMenu(); }

    // --- text-field keys ----------------------------------------------------
    // The screen's own gate (charOk) decides what appends: a name field
    // refuses anything but identifier shape, so the space and dot faces on
    // the alpha bed simply do nothing here (they live for future label
    // fields). A refused key is silent - the caret not moving IS the answer.
    function menuTextKey(ch) {
        const scr = menuScreen();
        if (scr.charOk && !scr.charOk(ch, menuText)) return;
        menuText += ch;
        renderMenu();
    }
    function menuTextBackspace() { menuText = menuText.slice(0, -1); renderMenu(); }
    function menuTextClear()     { menuText = ''; renderMenu(); }

    // The ENTER key on a text field. Unshifted it is the SPACE key - the
    // alpha bed has no space of its own, and a program line needs one - but
    // only where the field takes a space: an identifier field never does, so
    // there ENTER falls back to its other face and commits. Fn+ENTER commits
    // on every field, and the hardware Enter always commits (menuKeyHandler).
    function menuTextEnter() {
        if (ufnFn) { menuOk(); return; }
        const scr = menuScreen();
        if (scr.charOk && scr.charOk(' ', menuText)) { menuTextKey(' '); return; }
        menuOk();
    }

    // OK on a text field: validate the whole string, then let the screen's
    // commit write it. A refusal stays on the field - the edit survives -
    // and the screen records the reason itself (refuse()), so the flash is
    // never a silent shrug. Empty text is the screens' own business: a name
    // refuses it, the description field takes it as the skip.
    function menuTextCommit() {
        const scr = menuScreen();
        if (scr.valid && !scr.valid(menuText)) return;
        scr.commit(menuText);
    }

    // The User Functions row's x: delete the named function. No confirm -
    // the registers' idiom: one visible value, named on the row you are
    // aiming at, and recoverable by naming the line again.
    function ufnDel(ev, name) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (Eng.ufnGet(name) === null) return;   // already gone: nothing to do
        Eng.ufnDelete(name);
        updateDisplay();                         // session snapshot follows
        const len = menuScreen().items.length;
        if (menuSel >= len) menuSel = Math.max(0, len - 1);
        renderMenu();
    }

    // The User Functions row's e mark: edit the function. The naming field
    // opens SEEDED with the stored name (and, a step behind it, the stored
    // description); the commit re-files under whatever the fields now hold -
    // a rename re-keys the store, and lines that called the old name refuse
    // from then on (the name IS the call). Created and edited visits run
    // through the same two fields; ufnEditName is what tells them apart.
    function ufnEdit(ev, name) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (Eng.ufnGet(name) === null) return;   // already gone: nothing to do
        ufnEditName = name;
        ufnPendingBody = null;              // the edit reads the body from the store
        ufnPendingName = null;
        ufnPullBody = false;                // the list is no longer in pull mode
        ufnCase = false; ufnFn = false;
        menuTextFor = null;                 // force a fresh (seeded) buffer
        menuPath = ['functions', 'uf_name'];
        menuSel = 0;
        renderMenu();
    }

    function menuPick(i) {                       // touch: highlight + select at once
        menuSel = i;
        menuOk();
    }

    // --- constant / function descriptions ---------------------------------
    // The description screen behind a list row, or null when that row has
    // nothing to explain. 'def' is what makes a row describable; a const or fn
    // with no def gets no '?' and renders as an ordinary row.
    function menuRowInfo(scr, i) {
        if (!scr.items || !scr.items[i]) return null;
        const id = scr.items[i][1];
        const dest = MENU_TREE[id];
        if (dest && (dest.type === 'const' || dest.type === 'fn') && dest.def) return dest;
        // User-function rows describe themselves: there is no static tree
        // entry, the page is built from the store (name, body, description).
        if (typeof id === 'string' && id.indexOf('uf:') === 0) return ufnInfoPage(id.slice(3));
        return null;
    }

    // A user function's description page, in the built-ins' own shape: the
    // name where the symbol sits, the body where the signature does, the
    // description as the def paragraph. The footer speaks the live mode's
    // route to the function (the list row's act is the same action), read
    // NOW - the page is rendered in the mode the menu was opened under.
    function ufnInfoPage(name) {
        const body = Eng.ufnGet(name);
        if (body === null) return null;               // vanished: no page
        const desc = Eng.ufnDescGet(name);
        const foot = prefs.entryMode === 'cmd'
            ? '<br><b>OK</b> files the bare name into the line - running the line executes the body.'
            : prefs.entryMode === 'alg'
                ? '<br><b>OK</b> files the name and its open paren - the arguments are typed inside, and the result is a value the expression can use.'
                : '<br><b>OK</b> runs the body against the stack - the operands come off the levels you placed, and the result comes back on X.';
        return { type: 'fn', title: name, sym: '', sig: body,
                 def: desc !== '' ? desc
                      : 'No description yet - the row\u0027s \u0065 mark adds one.',
                 foot: foot };
    }

    // The on-screen cursor keys, aimed at the menu. Reached only through
    // cursorKey's menu branch - see the note there for why these two keys cannot
    // be rewired by attribute like the rest of the bed.
    function menuCursorKey(dir) {
        if (menuInspect) {
            // Left walks out of the description. Right has nowhere further to go:
            // a description is one level deep, and inventing a second page under
            // it would leave Back with two things to undo.
            if (dir < 0) { menuInspect = false; renderMenu(); }
            return;
        }
        if (dir > 0) { menuRowOpen(null, null); return; }   // '?' on a describable row
        // Left on a plain list does nothing: these keys are not row movers (that
        // is what ▲/▼ are for), and the rows they could describe are already
        // described by pressing right.
    }

    // Open a description. Two routes in, one per input style: the row's own '?'
    // (touch, event passed so the tap does not also insert) and the '?' softkey
    // or right arrow (no event, acts on the highlighted row).
    function menuRowOpen(ev, i) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const scr = menuScreen();
        const row = (i === null || i === undefined) ? menuSel : i;
        if (!menuRowInfo(scr, row)) return;
        menuSel = row;
        menuInspect = true;
        renderMenu();
    }

    // One constant, fully: what it is, every digit the engine holds of it at
    // the current precision, its units, and where those digits came from. The
    // value line is live text (CONST_VALS / piText), so it re-renders at the
    // precision the user set rather than showing a frozen 40 digits.
    function renderConstInfo(el, trail, c) {
        // Constants and functions share this page. A constant shows its value
        // and ends with what INSERT does; a function shows its signature and
        // ends with what OK does - the arity line picked from the signature
        // itself (a comma means two operands; RAN# consumes nothing), so the
        // page can never disagree with the row it explains.
        const isFn = c.type === 'fn';
        // A page may carry its own footer (the user-function page speaks the
        // live mode's route); the built-ins' footer is picked from the shape.
        const footer = c.foot !== undefined ? c.foot : !isFn
            // Worth saying out loud once per page: a unit is a
            // label, not part of the number. Nothing in the app
            // tracks units, so inserting g gives 9.80665 and it
            // is on the user to keep the system straight - the
            // line above is what says which system that is.
            ? `<br><b>Insert</b> puts every digit above in the entry line` +
              (c.unit && c.unit !== 'Dimensionless'
                  ? ` - the unit is a label and does not travel with it.`
                  : `.`)
            : c.sig === 'RAN#'
                ? `<br><b>OK</b> closes the menu and pushes one fresh random value - the stack keeps every level it had.`
                : c.sig.indexOf(',') >= 0
                    ? `<br><b>OK</b> closes the menu and runs the function: operands come off the stack in spoken order (Y said first, X on top), and Lst X follows X.`
                    : `<br><b>OK</b> closes the menu and runs the function on X: the value goes in, the result comes back on X.`;
        el.innerHTML = `<div class="menu-title">${trail}</div>` +
                       `<div class="menu-back" onclick="menuBack()">\u2039 back</div>` +
                       `<div class="menu-page">` +
                       `<p class="const-sym">${escHtml(c.sym || '')} ` +
                           `<span class="const-name">${escHtml(c.title)}</span></p>` +
                       `<p class="const-val">${escHtml(String(isFn ? c.sig : c.value()))}</p>` +
                       `<p>${mdInline(c.def)}</p>` +
                       `<p class="const-meta">` +
                           (c.unit ? `${mdInline(c.unit)}` : '') +
                           (c.src ? `<br><b>Source:</b> ${mdInline(c.src)}` : '') +
                           footer + `</p>` +
                       `</div>`;
    }

    function menuBack() {
        // A description is showing: Back closes the page and leaves the list
        // exactly where it was - same screen, same row highlighted.
        if (menuInspect) { menuInspect = false; renderMenu(); return; }
        menuEditFor = null; menuChoiceFor = null;      // scratch buffers die on
        menuTextFor = null; ufnCase = false; ufnFn = false;   // exit, so a re-entry
                                                       // reseeds from storage
        // Pull mode dies with the list - Back leaves whatever screen shows,
        // so the flag never outlives the visit that set it. The naming
        // flow's state dies only when the NAME field is left: a Back from
        // the description steps back to the field with the captured line
        // and the edit target intact - the visit is not over until the
        // field itself is walked out of.
        ufnPullBody = false;
        if ((menuPath[menuPath.length - 1] || '') === 'uf_name') {
            ufnPendingBody = null; ufnPendingName = null; ufnEditName = null;
        }
        setLcdTone(prefs.lcdBright, prefs.lcdContrast); // Cancel a live tone preview
        if (menuPath.length) { menuPath.pop(); menuSel = 0; renderMenu(); }
        else closeMenu();                        // Back at the top level exits
    }

    // Hardware keyboard while the menu is open. The grammar mirrors the
    // softkeys painted on the top row: ENTER = OK; Escape / Backspace / Left
    // walk back one step (which IS Cancel where a Cancel key is painted -
    // menuBack tears down editor scratch either way); X exits from any depth;
    // Up/Down move rows, or scroll a page where there are no rows; Right opens
    // a description. Everything else is swallowed; nothing reaches the
    // calculator handlers behind the curtain.
    function menuKeyHandler(event) {
        const k = event.key;
        const scr = menuScreen();
        // Editors take their keys first: digits append, BS deletes, C clears.
        // (No cursor keys - the field is append-at-end by design.)
        if (scr.type === 'num') {
            if (/^[0-9]$/.test(k)) { event.preventDefault(); menuEditKey(k); return; }
            if (k === 'Backspace') { event.preventDefault(); menuEditBackspace(); return; }
            if (k === 'c' || k === 'C') { event.preventDefault(); menuEditClear(); return; }
        }
        // Text fields take their keys too: any plain character appends
        // (the screen's own gate decides what a name may hold), Backspace
        // deletes, C clears. Case follows the hardware - typing 'A' types
        // 'A' - which is the keyboard's answer to the Inv page.
        if (scr.type === 'text') {
            // ENTER takes the field's own route - the alpha role (the space
            // key where the field takes one, the commit under Fn) - so the
            // hardware Enter and the ENTER softkey agree on every field.
            if (k === 'Enter') { event.preventDefault(); menuTextEnter(); return; }
            if (k.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault(); menuTextKey(k); return;
            }
            if (k === 'Backspace') { event.preventDefault(); menuTextBackspace(); return; }
            if (k === 'c' || k === 'C') { event.preventDefault(); menuTextClear(); return; }
        }
        // X exits outright from any depth - the one key that never walks back,
        // it just leaves.
        if (k === 'x' || k === 'X') { event.preventDefault(); closeMenu(); return; }
        // Escape and Backspace walk out ONE step: a description closes before
        // the screen behind it does (the key never jumps past what the user is
        // looking at), and menuBack's scratch teardown is exactly the promise
        // the Cancel softkey makes - discard the edit, leave the stored value.
        // At the top level Back exits, because there is nothing left to back up.
        if (k === 'Escape' || k === 'Backspace') {
            event.preventDefault();
            if (menuInspect) { menuInspect = false; renderMenu(); }
            else menuBack();
            return;
        }
        // ENTER = OK, the same action the on-screen ENTER softkey duplicates:
        // open the selected row on a list, commit the pending choice on an
        // editor or toggle, back out of a page.
        if (k === 'Enter') { event.preventDefault(); menuOk(); return; }
        // Paging keys scroll the panel itself - help chapters run longer than
        // the LCD. The mouse wheel already does this natively (the menu is an
        // overflow surface and the glass wheel handler declines while the menu
        // owns the screen); PageUp/PageDown are its keyboard twins, Home/End
        // its endpoints.
        const el = hostId('menu');
        if (k === 'PageUp' || k === 'PageDown') {
            event.preventDefault();
            if (el) el.scrollTop += (k === 'PageUp' ? -1 : 1) * el.clientHeight * 0.85;
            return;
        }
        if (k === 'Home' || k === 'End') {
            event.preventDefault();
            if (el) el.scrollTop = (k === 'End' ? el.scrollHeight : 0);
            return;
        }
        // Right opens a description on a describable row.
        if (k === 'ArrowRight' && !menuInspect && menuRowInfo(scr, menuSel)) {
            event.preventDefault(); menuRowOpen(null, null);
            return;
        }
        // Left is Back - the same step as the second softkey (and closes an
        // open description first).
        if (k === 'ArrowLeft') {
            event.preventDefault();
            if (menuInspect) { menuInspect = false; renderMenu(); }
            else menuBack();
            return;
        }
        // Up/Down move rows - but on a page there are no rows, so they scroll
        // the text one line at a time instead (the softkey triangles agree).
        const isPage = !scr.items && scr.type !== 'toggle' &&
                       scr.type !== 'num' && scr.type !== 'confirm';
        if (k === 'ArrowUp') {
            event.preventDefault();
            if (isPage) menuScrollStep(-1); else menuMove(-1);
            return;
        }
        if (k === 'ArrowDown') {
            event.preventDefault();
            if (isPage) menuScrollStep(1); else menuMove(1);
            return;
        }
        event.preventDefault();
    }

    // One press = one line of text, measured from the panel's own computed
    // style so it matches whatever size this screen resolved to. A page hop is
    // PageUp/PageDown territory (handled by the caller); these steps are for
    // careful reading, and they are what the on-screen triangles do too.
    function menuScrollStep(dir) {
        const el = hostId('menu');
        if (!el) return;
        let lh = NaN;
        try { lh = parseFloat(getComputedStyle(el).lineHeight); } catch (e) {}
        if (!(lh > 0)) lh = (parseFloat(getComputedStyle(el).fontSize) || 17) * 1.6;
        el.scrollTop += dir * Math.round(lh);
    }

    function toggleFn() {
        cancelStoArm();     // faces are about to change; an armed pick must not
        fnMode = !fnMode;   // survive with stale labels on screen
        updateButtonStates();
    }

    // Toggle Inv mode - lightweight state change + update buttons
    function toggleInv() {
        cancelStoArm();
        invMode = !invMode;
        updateButtonStates();
    }

    // Update all button states based on current fnMode/invMode combination
    // --- The declarative keypad painter ------------------------------------
    // The bed is a pure function of state. Every repaint recomputes every
    // key's face from the spec (keypad.js) plus the active mode's overlay and
    // writes the result; nothing is painted on top of a previous pass, so
    // nothing needs stashing or restoring, and a mode that turns off simply
    // stops overriding - the base pass puts every key back. That is what
    // removes the stale-cap and leaked-class bugs: there is no incremental
    // state left to fall out of step.
    //
    // An overlay names the keys whose face it changes and how. A face override
    // is one of:
    //   { label, handler }    a static face - set both
    //   { label: fn }         a dynamic label; the handler stays the base's
    //   { face: fn }          fn() -> [label, handler]; set both
    //   { blank: true }       blank the key and retire its handler
    // plus add/strip class lists applied to the key.
    const MODE_OVERLAYS = {
        alg: {
            faces: {
                dup:  { label: '(', handler: "handleAlgParen('(')",
                        add: ['alg-soft'], strip: ['btn-fn-a'] },
                over: { label: ')', handler: "handleAlgParen(')')",
                        add: ['alg-soft'], strip: ['btn-fn-a'] },
                swap: { label: ',', handler: 'handleAlgComma()',
                        add: ['alg-soft'], strip: ['btn-fn-a'] },
                // SSTO/SRCL: the label follows Inv; the handler stays the
                // base's (handleSto/handleRcl are ALG-aware and file the
                // matching token). The expression row's faces do not move with
                // the modifiers, so the Fn tint is stripped; Inv's tint stays.
                sto:  { label: () => invMode ? 'SRCL' : 'SSTO',
                        strip: ['btn-fn-a'] },
                // ALG never touches the stack, so the stack verbs blank out and
                // go inert; a tinted blank key would promise a function that is
                // not there, so both tints strip.
                roll: { blank: true, add: ['alg-blank'],
                        strip: ['btn-fn-a', 'btn-inv-a'] },
                drop: { blank: true, add: ['alg-blank'],
                        strip: ['btn-fn-a', 'btn-inv-a'] },
            },
        },
        cmd: {
            faces: {
                // The user-function store's four faces: FSTO/FRCL on the main
                // pair, SSTO/SRCL on the Fn pair (their RPN non-CMD location).
                sto: { face: () => fnMode
                         ? (invMode ? ['SRCL', 'handleSrcl()']
                                    : ['SSTO', 'handleSsto()'])
                         : (invMode ? ['FRCL', 'handleFrcl()']
                                    : ['FSTO', 'handleFsto()']) },
                // The ENTER cap wears the face the press answers to: SPACE
                // while it delimits the line, ENTER under Fn. The handler never
                // changes (handleEnter reads the live mode and the Fn latch).
                enter: { label: () => fnMode ? 'ENTER' : 'SPACE' },
            },
        },
    };
    // The classes an overlay may add. Swept off every key at the start of each
    // repaint, so a mode that turned off never leaves one behind.
    const OVERLAY_CLASSES = ['alg-soft', 'alg-blank'];

    function updateButtonStates() {
        const stateIndex = 1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0);
        const overlay = algOn() ? MODE_OVERLAYS.alg
                      : cmdOn() ? MODE_OVERLAYS.cmd : null;

        // Sweep the overlay classes off first: the bed is recomputed, not
        // painted on top of, so a stale class cannot survive into this pass.
        hostAll('.keypad button').forEach((b) => {
            for (const c of OVERLAY_CLASSES) b.classList.remove(c);
        });

        // Base pass: every keyed face from the spec, with the fallback chain.
        KEYFACE_LIST.forEach((item) => {
            const btnName = item[0];
            const btn = hostEl(`button[data-func="${btnName}"]`);
            if (!btn) return;

            // 1=Normal, 2=Inv, 3=Fn, 4=Both. Fall back when this key has no
            // entry for the combination, preferring to drop Fn before Inv: a
            // key like EE defines only Normal/Inv, so with both modifiers on it
            // must still show its Inv form, which an Inv-first decrement would
            // have skipped past.
            let idx = stateIndex;
            if (!item[idx]) {
                if (idx === 4) {
                    if (item[3]) idx = 3;
                    else if (item[2]) idx = 2;
                } else if (idx === 3) {
                    if (item[1]) idx = 1;
                } else if (idx === 2) {
                    idx = 1;
                }
            }
            // The degRad key's Fn+Inv face is CMD's doorway and exists only on
            // the RPN side: in ALG both modifiers together fall back to the
            // key's Fn face (Sci/Eng), exactly as the cap's own promise reads.
            if (btnName === 'degRad' && idx === 4 && prefs.entryMode === 'alg')
                idx = 3;

            const face = item[idx];
            if (!face) return;

            let label = face[0];
            // The cursor pair's Inv face: the step arrows live only in the line
            // modes, where Inv reroutes the pair to the history walk. In RPN the
            // face is dead, so it wears the plain glyph - the cap never promises
            // a step that cannot happen. Computed here; the spec is never
            // mutated.
            if ((btnName === 'curL' || btnName === 'curR') && idx === 2 &&
                !algOn() && !cmdOn()) {
                label = btnName === 'curL' ? '\u2190' : '\u2192';
            }

            setLabel(btn, label);
            btn.setAttribute('onclick', face[1]);
            // Fn tint from state 3+, Inv tint from the odd states (2 = Inv only,
            // 4 = both). A key that fell back to its normal form stays plain.
            updateButtonVisuals(btn, idx > 2 ? fnMode : null,
                                (idx - 1) % 2 === 1 ? invMode : false);
        });

        // Overlay pass: the active mode's face overrides.
        if (overlay) {
            for (const func of Object.keys(overlay.faces)) {
                if (func === 'enter') continue;     // the ENTER cap, handled below
                const ov = overlay.faces[func];
                const btn = hostEl(`button[data-func="${func}"]`);
                if (!btn) continue;
                if (ov.blank) {
                    btn.removeAttribute('onclick');
                    btn.innerHTML = '';
                } else if (ov.face) {
                    const f = ov.face();
                    if (f) {
                        setLabel(btn, f[0]);
                        btn.setAttribute('onclick', f[1]);
                    }
                } else {
                    if (ov.label !== undefined)
                        setLabel(btn, typeof ov.label === 'function' ? ov.label() : ov.label);
                    if (ov.handler !== undefined)
                        btn.setAttribute('onclick', ov.handler);
                }
                for (const c of (ov.add || [])) btn.classList.add(c);
                for (const c of (ov.strip || [])) btn.classList.remove(c);
            }
            // The ENTER cap: it carries no data-func of its own. The overlay
            // changes only the LABEL (CMD's SPACE/ENTER); the handler is the
            // spec base here too, because a key the menu repainted to
            // menuOk()/menuTextEnter() would otherwise keep that handler and
            // the calculator's ENTER would never fire.
            const enter = hostEl('.btn-enter');
            if (enter) {
                enter.setAttribute('onclick', 'handleEnter()');
                if (overlay.faces.enter) setLabel(enter, overlay.faces.enter.label());
            }
        } else {
            // No mode overlay: the ENTER cap wears its base face. The handler
            // is reset too - ENTER has no data-func, so the keyed-face pass
            // above never touches it, and an overlay (the menu's OK, a text
            // field's commit) that left a handler behind would otherwise stick.
            const enter = hostEl('.btn-enter');
            if (enter) {
                setLabel(enter, 'ENTER');
                enter.setAttribute('onclick', 'handleEnter()');
            }
        }

        // The Fn/Inv keys themselves: light their corner LED while locked, and
        // reset their handler. They carry no data-func (selected by class), so
        // the keyed-face pass above never touches them - an overlay (the alpha
        // field's alphaShift/alphaFn) that left a handler behind would otherwise
        // stick, and the latches would stop working after the menu closed.
        const fnBtn = hostEl('button.btn-fn');
        const invBtn = hostEl('button.btn-inv');
        if (fnBtn) {
            fnBtn.classList.toggle('mod-armed', fnMode);
            fnBtn.setAttribute('onclick', 'toggleFn()');
        }
        if (invBtn) {
            invBtn.classList.toggle('mod-armed', invMode);
            invBtn.setAttribute('onclick', 'toggleInv()');
        }

        // The keys the keyed-face pass above does NOT cover: those with no
        // data-func (the digits, the dot, the backspace) and the latch keys
        // (Inv/Fn, handled above). The alpha bed repaints the digits and the
        // dot to menuTextKey(...), which would otherwise stick and leave the
        // number pad dead after the menu closed - the spec's own onclick and
        // label are the source of truth for the restore. The latch keys keep
        // their LED state from the pass above, so they are skipped here.
        KEYPAD_CELLS.forEach((k) => {
            if (k.func || !k.onclick) return;          // data-func keys: done above
            if (k.cls === 'btn-inv' || k.cls === 'btn-fn') return;   // LEDs: done above
            const sel = k.id ? `#${k.id}`
                      : (k.reg !== undefined && k.reg !== null)
                        ? `.btn-num[data-reg="${k.reg}"]` : null;
            if (!sel) return;
            const btn = hostEl(sel);
            if (!btn) return;
            btn.setAttribute('onclick', k.onclick);
            if (k.label !== undefined && k.label !== null) setLabel(btn, k.label);
        });

        // Shortcut badges follow the face that was just painted - same index,
        // same moment, so cap and badge can never be seen disagreeing.
        paintKbdHints(stateIndex);
    }

    // Visual indicator for individual function buttons (based on global modes)
    function updateButtonVisuals(btn, fnActive, invActive) {
        // Remove all mode classes first
        btn.classList.remove('btn-fn-a', 'btn-inv-a');

	if (fnActive) btn.classList.add('btn-fn-a');
	if (invActive) btn.classList.add('btn-inv-a');
    }





    // The exponent marker ('e+' / 'e-') is ONE editing token: the cursor steps
    // over both characters at once and backspace removes both.
    function markerAt(s, i) {
        return s[i] === 'e' && (s[i + 1] === '+' || s[i + 1] === '-');
    }

    // A leading '-' in currentInput is a WALL: the cursor's leftmost stop is
    // index 1 whenever an entry carries one (backspace cannot reach past it
    // either). Only a '-' written into the text counts; the PENDING minus flag
    // is drawn by updateDisplay() and never occupies a position.
    function signLen() {
        // ALG has no sign wall: a leading '\u2212' is a NEG token the parser
        // resolves by context. CMD's leading sign belongs to its number token
        // the same way - no wall there either.
        if (algOn() || cmdOn()) return 0;
        return currentInput.startsWith('-') ? 1 : 0;
    }

    // Press-and-hold auto-repeat: the action fires on the press, then after an
    // initial pause keeps firing on an interval until release. The synthesized
    // click of an acted-on press is swallowed (capture-phase stopPropagation).
    const REPEAT_DELAY_MS = 420, REPEAT_EVERY_MS = 75;
    // canRepeat (optional): re-asked before the repeat starts and on every
    // tick. The cursor keys pass !fnMode so the Fn mode ring advances one
    // cycle per deliberate press, never on auto-repeat.
    function attachAutoRepeat(btn, action, canRepeat) {
        const repeatOK = canRepeat || (() => true);
        let timer = null, interval = null, downAt = 0;
        const halt = () => {
            clearTimeout(timer); clearInterval(interval);
            timer = interval = null;
        };
        btn.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            downAt = Date.now();
            action();
            halt();                               // one clean timeline per press
            timer = setTimeout(() => {
                if (!repeatOK()) return;
                interval = setInterval(() => {
                    if (!repeatOK()) { halt(); return; }
                    action();
                }, REPEAT_EVERY_MS);
            }, REPEAT_DELAY_MS);
        });
        btn.addEventListener('pointerup', halt);
        btn.addEventListener('pointercancel', halt);
        // Window-level halt: a mouse released outside the button never fires
        // pointerup on it. Bound to the HOST window so it works in the pop-out.
        hostWindow().addEventListener('pointerup', halt);
        hostWindow().addEventListener('pointercancel', halt);
        // Swallow the synthesized click of a press this handler already acted
        // on, keyed on press time with a 2s expiry so an abandoned gesture
        // cannot eat a later keyboard-activated click.
        btn.addEventListener('click', (e) => {
            if (!downAt || Date.now() - downAt > 2000) return;
            downAt = 0;
            e.stopPropagation(); e.preventDefault();
        }, true);
    }

    // Single dispatcher behind the two cursor keys, every path: the auto-repeat
    // closure calls here and reads fnMode/invMode live; the onclick rewrite
    // (keyboard Enter/Space) names this same function, so both paths agree.
    function cursorKey(dir) {
        // While the menu owns the LCD these keys belong to the menu.
        if (menuOpen) { menuCursorKey(dir); return; }
        if (fnMode)            { cycleFracMode(dir); return; }
        // Inv is the line-mode history step: the pair's Inv caps read as the
        // arrows they step with - up (-1) steps INTO older history, down (+1)
        // back toward the newer entries and your own line, the terminal's way
        // round. Fn keeps precedence above; in RPN the pair's Inv face stays
        // dead.
        if (invMode && (algOn() || cmdOn())) {
            if (cmdOn()) { cmdHistStep(dir); return; }
            algHistStep(dir); return;
        }
        moveCursor(dir);
    }

    // Move cursor left or right in edit window (a marker counts as one step; a
    // leading sign is the wall it cannot pass - see signLen).
    function moveCursor(direction) {
        if (cmdOn()) { cmdMoveCursor(direction); return; }
        if (algOn()) { algMoveCursor(direction); return; }
        const lo = signLen();
        if (direction > 0) {
            cursorPos += markerAt(currentInput, cursorPos) ? 2 : 1;
        } else {
            // At the wall: no step, no repaint (auto-repeat must not churn).
            if (cursorPos <= lo) return;
            cursorPos -= markerAt(currentInput, cursorPos - 2) ? 2 : 1;
            // Never come to rest between 'e' and its sign.
            if (markerAt(currentInput, cursorPos - 1)) cursorPos--;
        }
        if (cursorPos < lo) cursorPos = lo;
        if (cursorPos > currentInput.length) cursorPos = currentInput.length;
        updateDisplay();
    }
    // Toggle sign of current input value or set pending negative flag.
    function toggleSign() {
        if (algOn() || cmdOn()) { algFlipSign(); return; }
        // A pending flag and a lone '-' in the text are the SAME state;
        // normalise to the flag and toggle it (backspace deliberately cannot
        // remove a lone '-', so ± must stay able to).
        if (currentInput === "" || currentInput === "-") {
            const armed = pendingNegative || currentInput === "-";
            currentInput = "";
            cursorPos = 0;
            pendingNegative = !armed;
            updateDisplay();
        } else {
            // Digits already entered, negate the current value. Exact, and
            // normalising like the parseFloat round trip always did: '2e+3'
            // becomes '-2000'. storedText so a long integer keeps its digits
            // rather than flipping to exponent form mid-edit.
            try {
                currentInput = storedText(new Decimal(currentInput).neg());
                cursorPos = currentInput.length;
                pendingNegative = false; // Clear pending flag since we have a value now
                anchorEntryStart();      // the flip keeps whatever overflow there was
            } catch (e) { /* unparseable entry: leave it alone */ }
        }
    }

    // EE - exponent entry, HP style. Inserts 'e+' at the cursor; with Inv (shown
    // as 'EE−') inserts 'e-'. If the number already carries an exponent, both
    // forms flip that sign instead of inserting a second marker. Needs a
    // mantissa, so it is inert on an empty entry.
    function handleExponent(negative) {
        if (algOn() || cmdOn()) {
            // ALG: EE attaches to the number the cursor sits against - a
            // letter elsewhere in the expression ('sec(' owns its e) is never
            // touched. The marker lands as text and ENTER's tokenizer judges
            // it, so a half-typed 'e+' ERRs on its own token until digits
            // complete it.
            const i = cursorPos - 1;
            if (i < 0 || !/[0-9.]/.test(currentInput[i])) return;
            algExitSelection();
            const ins = negative ? 'e-' : 'e+';
            currentInput = currentInput.slice(0, cursorPos) + ins + currentInput.slice(cursorPos);
            cursorPos += ins.length;
            updateDisplay();
            return;
        }
        const marker = currentInput.toLowerCase().indexOf('e');

        if (marker !== -1) {
            // Already has an exponent: set/flip its sign, leave the cursor sane.
            const after = currentInput.substring(marker + 1);
            const sign = negative ? '-' : '+';
            currentInput = currentInput.substring(0, marker + 1) + sign +
                           (/^[+-]/.test(after) ? after.substring(1) : after);
            cursorPos = Math.min(cursorPos, currentInput.length);
            updateDisplay();
            return;
        }

        // No mantissa yet - nothing sensible to attach an exponent to.
        if (currentInput === '' || currentInput === '-' || /\.$/.test(currentInput)) return;

        const ins = negative ? 'e-' : 'e+';
        currentInput = currentInput.substring(0, cursorPos) + ins + currentInput.substring(cursorPos);
        cursorPos += ins.length;
        updateDisplay();
    }


    // Backspace - delete one character to the left of the cursor, or the whole
    // exponent marker when its two characters are what sits there. A leading sign
    // is never among them (see signLen): ± owns it.
    function handleBackspace() {
        if (cmdOn()) { cmdBackspace(); return; }
        if (algOn()) { algBackspace(); return; }
        const lo = signLen();
        if (cursorPos <= lo) return;      // at the wall, or on an empty line

        const s = currentInput;
        let n = 1;
        if (markerAt(s, cursorPos - 2)) {
            n = 2;                                  // cursor at the pair's right edge
        } else if (markerAt(s, cursorPos - 1)) {
            // Defensive: cursor sitting between 'e' and its sign. No key sequence
            // reaches that state (moveCursor steps over the pair), but tap-to-position
            // or a future edit might - delete the whole pair rather than half of it.
            cursorPos++;
            n = 2;
        }
        currentInput = s.substring(0, cursorPos - n) + s.substring(cursorPos);
        cursorPos -= n;

        // A marker needs digits in front of it to exponentiate. Deleting the last
        // mantissa character can orphan one: "5e+3" -> "e+3", or (with a leading
        // minus) "-4e-15" -> "-e-15". parseFloat() reads both as NaN, so take the
        // orphaned marker along and keep whatever remains - including the '-'.
        const orphan = /^(-?)(e[+-])/.exec(currentInput);
        if (orphan) {
            // Remove only the 'e[+-]' part. Group 1 is a minus we want to keep, so
            // its length must be stepped over rather than counted as removed -
            // otherwise "-e+1" came out as "+1".
            const at = orphan.index + orphan[1].length;
            currentInput = currentInput.substring(0, at) + currentInput.substring(at + 2);
        }
        if (cursorPos > currentInput.length) cursorPos = currentInput.length;

        // The last digit the sign was standing on is gone. The sign itself does NOT
        // go - backspace cannot touch it - so revert to the pending-negative state,
        // which updateDisplay() renders as exactly the same '-' at the left edge.
        // Same pixels, one representation instead of two, and ± still owns it:
        // a lone '-' in the TEXT would be a sign toggleSign() cannot parse away.
        if (currentInput === "-") {
            currentInput = "";
            cursorPos = 0;
            pendingNegative = true;
        }
        updateDisplay();
    }


    // Toggle Angle Mode (Deg/Rad)
    function toggleAngleMode() {
        Eng.setAngleMode(Eng.getAngleMode() === 'deg' ? 'rad' : 'deg');
        updateAnnunciators();   // repaints the lamps AND this key's lit word
        updateDisplay();       // its saveSession() now records the angle too
    }

    // ==================================================================
    // LINE-MODE SKELETON HELPERS - the idioms both line modes share.
    //
    // The ring walk: ALG and CMD each keep their own ring of committed lines
    // and their own walk state, but the idiom is one: the walk starts at a
    // "fresh slot" holding the half-typed line, steps INTO older history one
    // line at a time, steps back toward the newer and finally the fresh slot,
    // and clamps at both ends - nothing is invented past the newest or the
    // oldest line. These two helpers own that idiom once. Each mode's thin
    // wrapper (algHistStep / cmdHistStep) assigns a returned plan back to
    // its own variables, fires its own repaint hook (ALG's expression row
    // follows the walk; CMD's top row stays the stack's), and applies the
    // line action.
    // ==================================================================

    // One committed line into a ring: newest first, no consecutive
    // duplicates, capped at the ring maximum. Mutates the array in place -
    // a ring variable is only ever reassigned at session restore, never here.
    function ringPush(lines, max, line) {
        if (!line) return;
        if (lines[0] === line) return;
        lines.unshift(line);
        if (lines.length > max) lines.length = max;
    }

    // The step idiom, as a plan. dir: -1 steps INTO older history, +1 back
    // toward the newer entries and the fresh slot (the terminal's way round;
    // the Inv caps and the hardware arrows both map onto this). Returns the
    // next walk state plus the line action - {load: idx} shows a ring entry,
    // {restore: text} returns to the fresh slot - or null when the step is a
    // no-op (empty ring, nothing newer than the fresh slot, clamped at the
    // tail). `line` is the half-typed text stashed when the walk begins.
    function histStepPlan(dir, selecting, idx, fresh, lines, line) {
        if (lines.length === 0) return null;
        if (!selecting) {
            if (dir > 0) return null;              // nothing newer than the fresh slot
            return { selecting: true, idx: 0, fresh: line, load: 0 };
        }
        if (dir > 0) {
            if (idx === 0) {                       // toward the newer: the fresh slot
                return { selecting: false, idx: idx, fresh: null,
                         restore: fresh === null ? '' : fresh };
            }
            return { selecting: true, idx: idx - 1, fresh: fresh, load: idx - 1 };
        }
        if (idx >= lines.length - 1) return null;  // clamped at the tail
        return { selecting: true, idx: idx + 1, fresh: fresh, load: idx + 1 };
    }

    // The mode-switch tail: neither ring's walk survives the switch - the
    // selection flags and the stashed fresh lines reset together. The caller
    // repaints afterwards (updateButtonStates / updateAnnunciators /
    // updateDisplay).
    function exitLineWalks() {
        algSelecting = false;      // selection does not survive the mode
        cmdSelecting = false;      // CMD's ring walk does not either
        algFresh = null; cmdFresh = null;   // and neither do the stashes
    }

    // ==================================================================
    // ALG MODE - the algebraic (PEMDAS) entry worksheet. Design doc:
    // tools/alg-mode-design.md. The entry line becomes an expression
    // buffer; ENTER runs the engine's evaluator (Eng.algEvaluate) and
    // pushes ONE result. Stack, registers, angle mode, notation and fraction
    // view are untouched.
    //
    // The buffer is TEXT: the engine's tokenizer is the single source of
    // truth for what is atomic (function names, constants) and what is
    // malformed, so cursor-skips, backspace units and the ERR cursor-jump
    // all agree with what ENTER evaluates.
    // ==================================================================

    /** ALG mode is live on the BED only: the menu owns the LCD while open. */
    function algOn() {
        return prefs.entryMode === 'alg' && !menuOpen;
    }

    // --- formula history -------------------------------------------------
    // A ring of evaluated expressions, newest first. edit recalls the head;
    // Inv + the cursor pair (or the hardware arrows) walks it. AC does NOT
    // clear it. In-memory only.
    const ALG_HISTORY_MAX = 50;
    let algHistory = [];
    // Render-state for formula selection: live flag + the ring index being
    // shown (0 = newest). var, not let, for the same reason pipOpen is var:
    // updateDisplay() can run while this file is still being parsed.
    var algSelecting = false;
    var algHistIdx = 0;
    var algFresh = null;    // the line stashed at the fresh slot while walking

    function algPushHistory(expr) {
        ringPush(algHistory, ALG_HISTORY_MAX, expr);
    }

    // --- the tokenizer as editing oracle ---------------------------------
    // The SAME tokenizer ENTER evaluates with, so cursor skips, backspace
    // units and ERR positions agree with the parser. A half-typed line
    // tokenizes to nothing: callers fall back to character-wise editing.
    function algTokens() {
        const r = Eng.algTokenize(currentInput);
        return r.ok ? r.toks : null;
    }

    /** True when the token covering source index i is a multi-char ATOMIC
     *  unit - the things the cursor skips and backspace removes whole. */
    function algAtomicAt(toks, i) {
        if (!toks) return null;
        for (const t of toks) {
            if (i >= t.pos && i < t.pos + t.len) {
                // Function names, constant glyphs and multi-character operators
                // are atomic; single-character operators stay character-wise.
                return (t.kind === 'fn1' || t.kind === 'fn2' || t.kind === 'const' ||
                        (t.kind === 'op' && t.len > 1)) ? t : null;
            }
        }
        return null;
    }

    /** The 'name(' unit: a function token plus its '(' treated as one
     *  (backspace on '(' removes the whole call opener). {cut, end} or null. */
    function algFnParenAt(toks, i) {
        if (!toks || currentInput[i] !== '(') return null;
        for (const t of toks) {
            if ((t.kind === 'fn1' || t.kind === 'fn2') && t.pos + t.len === i)
                return { cut: t.pos, end: i + 1 };
        }
        return null;
    }

    // --- backspace: whole atomic units, else one character ---------------
    function algBackspace() {
        if (cursorPos <= 0) return;
        const s = currentInput;
        const toks = algTokens();
        const at = algAtomicAt(toks, cursorPos - 1);
        const fp = at ? null : algFnParenAt(toks, cursorPos - 1);
        if (at) {
            // Inside or after a function name / constant glyph: the whole token.
            currentInput = s.slice(0, at.pos) + s.slice(at.pos + at.len);
            cursorPos = at.pos;
        } else if (fp) {
            // A '(' that belongs to a function name takes the name with it.
            currentInput = s.slice(0, fp.cut) + s.slice(fp.end);
            cursorPos = fp.cut;
        } else if (markerAt(s, cursorPos - 2)) {
            // The exponent marker 'e+'/'e-' deletes as the pair it is - RPN's
            // own rule, reused: an edit can never leave what no key could type.
            currentInput = s.slice(0, cursorPos - 2) + s.slice(cursorPos);
            cursorPos -= 2;
        } else {
            currentInput = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
            cursorPos--;
        }
        updateDisplay();
    }

    // --- cursor: skips atomic units whole, walks everything else ----------
    function algMoveCursor(dir) {
        const toks = algTokens();
        let pos = cursorPos;
        if (toks) {
            if (dir < 0) {
                const at = algAtomicAt(toks, cursorPos - 1);
                const fp = at ? null : algFnParenAt(toks, cursorPos - 1);
                if (at) pos = at.pos;
                else if (fp) pos = fp.cut;
                else pos = cursorPos - 1;
            } else {
                // Inside (or just before) an atomic unit: jump past the WHOLE
                // unit. A function's '(' belongs to its name - 'sin(' is one
                // unit, so a right-step from in front of it clears all four
                // characters, never landing the cursor between the name and
                // its paren (a state no key sequence could have typed).
                const at = algAtomicAt(toks, cursorPos);
                if (at && (at.kind === 'fn1' || at.kind === 'fn2') &&
                    currentInput[at.pos + at.len] === '(') {
                    pos = at.pos + at.len + 1;
                } else if (at) {
                    pos = at.pos + at.len;
                } else {
                    // Just before a function's '(' (cursor between name and
                    // paren, reachable by tap): skip the paren as the unit's tail.
                    let jumped = false;
                    for (const t of toks) {
                        if ((t.kind === 'fn1' || t.kind === 'fn2') &&
                            cursorPos === t.pos + t.len && currentInput[cursorPos] === '(') {
                            pos = cursorPos + 1;
                            jumped = true;
                            break;
                        }
                    }
                    if (!jumped) pos = cursorPos + 1;
                }
            }
        } else {
            pos = cursorPos + dir;
        }
        cursorPos = Math.max(0, Math.min(currentInput.length, pos));
        updateDisplay();
    }

    // --- operators: infix tokens, never commits ---------------------------
    // The keypad's glyph labels and the engine's ASCII operators are two
    // spellings of one thing (the keypad's own minus-key convention: the LABEL
    // is U+2212, the handler receives '-'). The buffer stores the GLYPH -
    // what the user sees is what the cap says - and the tokenizer normalizes.
    const ALG_OP_GLYPH = { '+': '+', '-': '\u2212', '*': '\u00D7', '/': '\u00F7', '^': '^' };
    const ALG_OP_CHARS = ['+', '\u2212', '\u00D7', '\u00F7', '^'];

    function algInsertOp(operator) {
        algExitSelection();        // an operator types INTO the recalled formula
        const g = ALG_OP_GLYPH[operator] || operator;
        // D5: an operator typed right after an operator REPLACES it - except a
        // minus, which after an operator is a SIGN (5\u00D7\u22123), never a
        // replacement. Only at the line's end: mid-expression the cursor
        // places, so the glyph lands exactly where the caret is.
        const atEnd = cursorPos === currentInput.length;
        if (atEnd && cursorPos > 0 && g !== '\u2212' &&
            ALG_OP_CHARS.indexOf(currentInput[cursorPos - 1]) >= 0) {
            currentInput = currentInput.slice(0, cursorPos - 1) + g;
        } else {
            currentInput = currentInput.slice(0, cursorPos) + g + currentInput.slice(cursorPos);
            cursorPos++;
        }
        updateDisplay();
    }

    // --- ENTER: evaluate, push, remember ----------------------------------
    // D3: a malformed expression flashes ERR, KEEPS the text, and parks the
    // cursor on the problem token (the evaluator reports its source offset;
    // the red highlight arrives with the span renderer). A lone number
    // behaves like a plain RPN push - the engine decides Lst X (D14).
    function algCommitExpression() {
        const expr = currentInput.trim();
        if (expr === '') return true;          // nothing pending: the op proceeds
        const r = Eng.algEvaluate(expr);
        if (!r.ok) {
            refuse(r.error);
            cursorPos = Math.max(0, Math.min(currentInput.length, r.pos));
            updateDisplay();
            return false;
        }
        lastCalc = true;
        try { Eng.push(r.value); } finally { lastCalc = false; }
        algPushHistory(expr);
        algExitSelection();          // a committed formula ends selection
        algHistIdx = 0;               // the ring's head is the newest again
        currentInput = ''; cursorPos = 0;
        updateDisplay();
        return true;
    }

    function algEnter() {
        // D13: an empty line's ENTER is the no-op it always was.
        if (currentInput.trim() === '') { updateDisplay(); return; }
        algCommitExpression();
    }

    // --- \u00B1: flip the sign of the number under the cursor --------------
    // ALG has no negative LITERALS (design \u00A79): a leading '\u2212' is a NEG
    // token the parser resolves by context, so flipping means adding or
    // removing that token in front of the number - '-2^2' flips to '2^2'
    // (4), never to a stored negative.
    function algFlipSign() {
        const toks = algTokens();
        if (!toks) return;                     // mid-edit line: nothing to flip
        let num = null;
        for (const t of toks) {
            if (t.kind === 'num' && cursorPos >= t.pos && cursorPos <= t.pos + t.len) {
                num = t; break;
            }
        }
        if (!num) {
            for (const t of toks) {
                if (t.kind === 'num' && t.pos + t.len === cursorPos) { num = t; break; }
            }
        }
        if (!num) return;                      // nothing under the cursor: silent
        const j = num.pos;
        if (j > 0 && (currentInput[j - 1] === '\u2212' || currentInput[j - 1] === '-')) {
            currentInput = currentInput.slice(0, j - 1) + currentInput.slice(j);
            if (cursorPos >= j) cursorPos--;
        } else {
            currentInput = currentInput.slice(0, j) + '\u2212' + currentInput.slice(j);
            if (cursorPos >= j) cursorPos++;
        }
        updateDisplay();
    }

    // --- the expression row: top-key repaint (design \u00A73/Q4) -------------
    // The three movers are repainted as ( ) , ; the other two go BLANK -
    // The hardware shortcuts for the expression row: the CAPS are ( ) , and
    // the hardware answers to the caps (the spec's kbd map is built once from
    // the RPN faces and never sees the repaint). The keydown handler consults
    // this map FIRST while ALG is live; the movers' own letters sleep for the
    // duration (a 'd' behind a '(' cap would be a lie).
    const ALG_ROW_KEY = {
        '(': handleAlgParenOpen,
        ')': handleAlgParenClose,
        ',': handleAlgCommaKey,
    };
    // --- formula selection --------------------------------------------------
    // The ring is a cursor with three kinds of positions: the FRESH slot
    // (position -1 - blank or a half-typed line, not in the ring), and the
    // ring entries 0..n-1 (0 = newest). edit jumps to the head, stashing
    // whatever was in the line; up steps INTO older history (entering at the
    // head from the fresh slot); down steps back toward the newer entries,
    // and past the head returns to the fresh slot, restoring the stashed
    // line verbatim - the terminal's way round, and the accidental-up-arrow
    // case is recoverable. Real edits, a committed ENTER, C and the mode
    // switch end the walk; the ends clamp. The same idiom CMD uses.
    function algExitSelection() {
        if (algSelecting) algSelecting = false;
        algFresh = null;
    }

    function algLoadFormula(idx) {
        algHistIdx = Math.max(0, Math.min(algHistory.length - 1, idx));
        currentInput = algHistory[algHistIdx];
        cursorPos = currentInput.length;
        updateDisplay();
    }

    // The step behind both doors: Inv + the cursor pair (the arrow the cap
    // wears is the step it takes - up = -1 steps into older history, down =
    // +1 back toward the newer) and the hardware's own ArrowUp/ArrowDown.
    // The idiom itself lives in histStepPlan; this wrapper assigns the plan
    // back to ALG's walk state, repaints the expression row (it follows the
    // walk), and applies the line action.
    function algHistStep(dir) {
        if (!algOn()) return;
        const p = histStepPlan(dir, algSelecting, algHistIdx, algFresh,
                               algHistory, currentInput);
        if (!p) return;
        algSelecting = p.selecting;
        algHistIdx = p.idx;
        algFresh = p.fresh;
        if (p.load !== undefined) {
            algLoadFormula(p.load);
        } else {
            currentInput = p.restore;
            cursorPos = currentInput.length;
            updateDisplay();
        }
    }

    function handleAlgParen(ch) {
        algExitSelection();
        currentInput = currentInput.slice(0, cursorPos) + ch + currentInput.slice(cursorPos);
        cursorPos++;
        updateDisplay();
    }

    // The hardware-key routes: same insertions the row's onclick handlers run.
    function handleAlgParenOpen() { handleAlgParen('('); }
    function handleAlgParenClose() { handleAlgParen(')'); }
    function handleAlgCommaKey() { handleAlgComma(); }

    function handleAlgComma() {
        algExitSelection();
        currentInput = currentInput.slice(0, cursorPos) + ',' + currentInput.slice(cursorPos);
        cursorPos++;
        updateDisplay();
    }

    // --- the toggle itself -------------------------------------------------
    // RPN -> ALG carries the entry line over untouched. ALG -> RPN evaluates
    // first: a valid expression pushes and clears; a malformed one refuses the
    // switch (ERR, cursor on the problem token, text kept).
    function toggleEntryMode() {
        cancelStoArm();
        if (prefs.entryMode === 'cmd') {
            // CMD -> ALG: a pending line runs first; a refusal blocks the
            // switch and keeps the text for editing.
            if (currentInput.trim() !== '' && !cmdCommitLine()) return;
            prefs.entryMode = 'alg';
        } else if (prefs.entryMode === 'rpn') {
            prefs.entryMode = 'alg';
        } else {
            if (currentInput.trim() !== '') {
                const expr = currentInput.trim();
                const r = Eng.algEvaluate(expr);
                if (!r.ok) {
                    refuse(r.error);
                    cursorPos = Math.max(0, Math.min(currentInput.length, r.pos));
                    updateDisplay();
                    return;
                }
                lastCalc = true;
                try { Eng.push(r.value); } finally { lastCalc = false; }
                algPushHistory(expr);
                currentInput = ''; cursorPos = 0;
            }
            algHistIdx = 0;           // the ring's head is the newest again
            prefs.entryMode = 'rpn';
        }
        exitLineWalks();
        updateButtonStates();     // repaints the mode key's lit word AND the row
        updateAnnunciators();     // the ALG lamp agrees with the key
        updateDisplay();          // the session snapshot records the new mode
    }

    // ==================================================================
    // CMD MODE - the command-line entry worksheet. The third entry mode,
    // reached with Fn+Inv on the Deg/Rad key (the key's Fn+Inv face, painted
    // on the RPN side only). The entry line becomes a space-delimited
    // POSTFIX command line: tokens in, ENTER to run (Fn+ENTER), the stack
    // answering as it does in RPN. Design rationale: the first step toward
    // macro recording and long-sequence editing - "1 2 + 3 *" reads exactly
    // the way the stack runs it, and the whole line can be recalled and
    // re-edited with edit.
    //
    // The top row stays the stack's own row (no expression-row repaint: the
    // line needs the stack operators live beside it). Editing is whole-token:
    // the engine's own cmdTokenize is the oracle, so the cursor steps over
    // and backspace removes exactly the tokens the line's grammar defines -
    // numbers, names, operators - with the spaces between them moving one
    // character at a time. A half-typed line the tokenizer cannot read falls
    // back to character-wise, exactly as ALG does.
    // ==================================================================

    /** CMD mode is live on the BED only: the menu owns the LCD while open. */
    function cmdOn() {
        return prefs.entryMode === 'cmd' && !menuOpen;
    }

    // --- command history --------------------------------------------------
    // CMD's own ring of executed lines, newest first - the alphabet differs
    // from ALG's, so the rings stay separate. edit recalls the head; the ring
    // is in-memory only and AC does not clear it.
    const CMD_HISTORY_MAX = 50;
    let cmdHistory = [];
    var cmdSelecting = false;   // the ring walk is live (Inv arrows / hardware)
    var cmdHistIdx = 0;         // live ring index while selected
    var cmdFresh = null;        // the line stashed at the fresh slot while walking

    function cmdPushHistory(line) {
        ringPush(cmdHistory, CMD_HISTORY_MAX, line);
    }

    // --- token insertion: auto-spacing on both sides -----------------------
    // The line is space-delimited, so a token never abuts its neighbour:
    // what was typed before the cursor earns a space, and the token's own
    // trailing space lets the next operator or digit just flow. The line's
    // edges excepted - no leading space is ever invented on an empty line.
    function cmdInsertToken(txt) {
        cmdExitSelection();        // a real edit ends the history walk
        const before = currentInput.slice(0, cursorPos);
        const after = currentInput.slice(cursorPos);
        let ins = (before !== '' && !/\s$/.test(before) ? ' ' : '') + txt + ' ';
        currentInput = before + ins + after;
        cursorPos += ins.length;
        updateDisplay();
    }

    // ENTER's plain job in CMD: the delimiter itself, at the cursor. The line
    // is space-DELIMITED, so one space is one delimiter: a second space in a
    // row is refused (ERR), never swallowed - deliberate, not collapsed. The
    // tokenizer already ignores runs of spaces; the refusal is about the line
    // reading exactly as typed.
    function cmdInsertSpace() {
        if (currentInput[cursorPos - 1] === ' ' || currentInput[cursorPos] === ' ')
        {
            refuse('Double space');
            return;
        }
        cmdExitSelection();        // a real edit ends the history walk
        currentInput = currentInput.slice(0, cursorPos) + ' ' + currentInput.slice(cursorPos);
        cursorPos++;
        updateDisplay();
    }

    // --- editing: whole tokens, spaces between them one character at a time --
    // The SAME tokenizer Fn+ENTER executes with, so cursor-skips and
    // backspace units agree with the run. Every CMD token is atomic (a number,
    // a name, an operator); a half-typed line tokenizes to nothing and the
    // editors fall back to character-wise.
    function cmdTokens() {
        const r = Eng.cmdTokenize(currentInput);
        return r.ok ? r.toks : null;
    }

    function cmdBackspace() {
        if (cursorPos <= 0) return;
        cmdExitSelection();        // a real edit ends the history walk
        const s = currentInput;
        const toks = cmdTokens();
        let cut = null;
        if (toks) {
            if (cursorPos === s.length) {
                // At the line's end: the auto-spacing leaves every token key
                // a trailing space, so one press removes the last token AND
                // the spaces trailing it - the undo-the-last-token feel. A
                // line with no trailing space removes the token alone.
                let a = cursorPos;
                while (a > 0 && s[a - 1] === ' ') a--;
                let tok = null;
                for (const t of toks) if (t.pos + t.len === a) tok = t;
                if (tok) cut = a < cursorPos ? [tok.pos, cursorPos]
                                             : [tok.pos, tok.pos + tok.len];
            } else {
                for (const t of toks) {
                    // The cursor sits inside or just past a token: the WHOLE
                    // token. Mid-line, a space is a character of its own.
                    if (cursorPos > t.pos && cursorPos <= t.pos + t.len) {
                        cut = [t.pos, t.pos + t.len];
                        break;
                    }
                }
            }
        }
        if (cut) {
            currentInput = s.slice(0, cut[0]) + s.slice(cut[1]);
            cursorPos = cut[0];
        } else {
            // A space (or an unreadable stretch): one character.
            currentInput = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
            cursorPos--;
        }
        updateDisplay();
    }

    function cmdMoveCursor(dir) {
        const s = currentInput;
        const toks = cmdTokens();
        let pos = cursorPos;
        if (toks) {
            if (dir < 0) {
                // Step over the space run, then over the WHOLE token before it.
                let j = cursorPos;
                while (j > 0 && s[j - 1] === ' ') j--;
                let hit = null;
                for (const t of toks) if (t.pos + t.len === j) hit = t;
                pos = hit ? hit.pos : (j > 0 ? j - 1 : 0);
            } else {
                // Step over the space run, then over the WHOLE token after it.
                let j = cursorPos;
                while (j < s.length && s[j] === ' ') j++;
                let hit = null;
                for (const t of toks) if (t.pos === j) hit = t;
                pos = hit ? hit.pos + hit.len : (j < s.length ? j + 1 : s.length);
            }
        } else {
            pos = cursorPos + dir;
        }
        cursorPos = Math.max(0, Math.min(currentInput.length, pos));
        updateDisplay();
    }

    // --- the ENTER cap becomes SPACE -----------------------------------------
    // In CMD the ENTER key's plain job is the delimiter, so the cap says so.
    // Stash-and-restore in its OWN list, like the ALG expression row's, so the
    // two mechanisms can never restore over each other. The Fn+ENTER job (run
    // the line) survives the relabel: handleEnter still reads the live mode
    // and the Fn latch. The hardware's own Enter key runs the line whatever
    // the cap reads (see the keydown handler).
    // --- run: the line IS the program; Fn+ENTER executes it ---------------
    // ALG's D3 discipline, borrowed: a refused line flashes ERR, KEEPS the
    // text and parks the cursor on the offending token. The engine's cmdRun
    // is atomic - a refusal leaves the stack and Lst X exactly as they were.
    function cmdCommitLine() {
        const line = currentInput.trim();
        if (line === '') { currentInput = ''; cursorPos = 0; updateDisplay(); return true; }
        cmdExitSelection();          // a run ends selection either way
        lastCalc = true;
        let r;
        try { r = Eng.cmdRun(line); } finally { lastCalc = false; }
        if (!r.ok) {
            refuse(r.error);
            cursorPos = Math.max(0, Math.min(currentInput.length, r.pos));
            updateDisplay();
            return false;
        }
        cmdPushHistory(line);
        cmdHistIdx = 0;              // the ring's head is the newest again
        currentInput = ''; cursorPos = 0;
        updateDisplay();
        return true;
    }

    // --- line history stepping ----------------------------------------------
    // edit is the door in (it recalls the newest line); Inv + the cursor pair
    // walks the ring - the arrow the cap wears is the step it takes
    // (up/newer, down/older) - and the hardware's own ArrowUp/ArrowDown step
    // the same ring without Inv, the way a shell's arrow history does.
    // Selection is the live ring walk: a step ends on any edit (a half-typed
    // line steps from where its edit began), on the run, on C, or on the mode
    // switch. The ends clamp: nothing is invented past the newest line or the
    // oldest one. cmdHistIdx is the live index while selected; after an edit
    // recall (no step taken yet) it is the head, index 0.
    function cmdExitSelection() { cmdSelecting = false; cmdFresh = null; }

    // The step behind both doors: Inv + the cursor pair and the hardware's
    // own ArrowUp/ArrowDown - the terminal's way round. The idiom itself
    // lives in histStepPlan; this wrapper assigns the plan back to CMD's walk
    // state and applies the line action. CMD's top row stays the stack's own
    // row, so there is no repaint hook here (ALG's expression row has one).
    function cmdHistStep(dir) {
        if (!cmdOn()) return;
        const p = histStepPlan(dir, cmdSelecting, cmdHistIdx, cmdFresh,
                               cmdHistory, currentInput);
        if (!p) return;
        cmdSelecting = p.selecting;
        cmdHistIdx = p.idx;
        cmdFresh = p.fresh;
        currentInput = (p.load !== undefined) ? cmdHistory[p.load] : p.restore;
        cursorPos = currentInput.length;
        updateDisplay();
    }

    // --- the toggle itself -------------------------------------------------
    // Fn+Inv on the Deg/Rad key, painted ONLY on the RPN side: RPN -> CMD
    // carries the entry line over as the line's first tokens; CMD -> RPN runs
    // a pending line first, and a refusal blocks the switch (the text stays
    // for editing). In ALG the key keeps its Sci/Eng Fn face, so the same
    // press there is the Fn face's own action - the hardware shortcut 'X'
    // under both modifiers lands here and is routed the same way.
    function toggleCmdMode() {
        if (prefs.entryMode === 'alg') { toggleEng(); return; }
        cancelStoArm();
        if (prefs.entryMode !== 'cmd') {
            prefs.entryMode = 'cmd';
        } else {
            if (currentInput.trim() !== '' && !cmdCommitLine()) return;
            prefs.entryMode = 'rpn';
        }
        exitLineWalks();
        updateButtonStates();
        updateAnnunciators();
        updateDisplay();
    }

    // Update button states (including angle mode indicator)

    // Paint the mode key's lit word - both pairs it can show: Deg/Rad normally,
    // Sci/Eng while Fn holds the key swapped (see keypad.js). Exactly one class
    // of each pair is on at all times; the classes live on the button and outlive
    // the label swap. Called from updateAnnunciators() so the key agrees with
    // the lamps.
    function updateDegRadBtnState() {
        const degRadBtn = hostEl('button[data-func="degRad"]');
        if (!degRadBtn) return;
        degRadBtn.classList.toggle('deg-active', Eng.getAngleMode() === 'deg');
        degRadBtn.classList.toggle('rad-active', Eng.getAngleMode() === 'rad');
        degRadBtn.classList.toggle('sci-active', !prefs.engNotation);
        degRadBtn.classList.toggle('eng-active', !!prefs.engNotation);
        // The RPN/ALG pair - the key's Inv face. CMD counts as the RPN side,
        // so the pair stays honest about which paradigm the machine is in.
        degRadBtn.classList.toggle('rpn-active', prefs.entryMode !== 'alg');
        degRadBtn.classList.toggle('alg-active', prefs.entryMode === 'alg');
        // CMD's own word - the key's Fn+Inv face - lights while the mode is
        // live, agreeing with the annunciator's CMD lamp.
        degRadBtn.classList.toggle('cmd-active', prefs.entryMode === 'cmd');
    }


    // ------------------------------------------------------------------
    // Viewport + edge auto-detection - measured, never guessed
    //
    // Two measurements feed the CSS custom properties:
    //   1. how much of the screen is visible -> --app-height (min of
    //      innerHeight and visualViewport.height: correct on both Chrome and
    //      Firefox, which move different readings).
    //   2. how much is covered by hardware/browser UI (cutout, status bar,
    //      gesture bar) -> --top-floor etc., read back out of
    //      env(safe-area-inset-*) with a probe element.
    // ==================================================================
    // THE HOST - which window/document the calculator currently lives in.
    //
    // The desktop pop-out (Document Picture-in-Picture) MOVES the live
    // calculator node into a second browsing context. Three accessors:
    //
    //   hostWindow()  whose innerHeight / visualViewport / resize events are
    //                 the ones being measured;
    //   hostRoot()    which <html> carries the layout classes and CSS custom
    //                 properties (they do not cross document boundaries);
    //   onHostDoc()/onHostWin() which window/document input must be listened
    //                 for; bound at start-up, mirrored onto the pop-out.
    //
    // Anything that is NOT the calculator - the install chip, the landing page,
    // the Fullscreen-API target, service-worker registration - stays on
    // `document`: those belong to the tab, not to the device.
    // ==================================================================
    // `var`, not `let`: updateDisplay() runs while this file is still being
    // parsed and reaches isImmersive(); a hoisted var avoids a TDZ error.
    var pipWin = null;                     // the pop-out window, or null
    function pipOpen() { return !!(pipWin && !pipWin.closed); }
    function hostWindow() { return pipOpen() ? pipWin : window; }
    function hostDoc() { return hostWindow().document; }
    function hostRoot() { return hostDoc().documentElement; }
    // Element lookups follow the calculator into the pop-out. Tab-only things
    // (installChip, landing-copy, install-cta) keep calling `document`.
    function hostId(name) { return hostDoc().getElementById(name); }

    // Input guard: listeners are mirrored onto BOTH documents (bindHost), so
    // an event from a document that is not the current host is ignored.
    // Covers both document and window listeners (currentTarget differs).
    function fromHost(event) {
        const t = event.currentTarget;
        return t === hostDoc() || t === hostWindow();
    }
    function hostEl(sel) { return hostDoc().querySelector(sel); }
    function hostAll(sel) { return hostDoc().querySelectorAll(sel); }

    // Listeners the calculator needs wherever it lives. Recorded so opening a
    // pop-out binds the same set and closing it removes exactly that set.
    const hostListeners = [];
    function onHostDoc(type, fn, opts) {
        hostListeners.push({ where: 'doc', type, fn, opts });
        document.addEventListener(type, fn, opts);
    }
    function onHostWin(type, fn, opts) {
        hostListeners.push({ where: 'win', type, fn, opts });
        window.addEventListener(type, fn, opts);
    }
    function bindHost(targetDoc, targetWin, add) {
        for (const l of hostListeners) {
            const t = l.where === 'doc' ? targetDoc : targetWin;
            if (t) t[(add ? 'add' : 'remove') + 'EventListener'](l.type, l.fn, l.opts);
        }
    }

    // Machine-state classes on <html> (menu-open, armed register pick). Must
    // be re-asserted on the new root when the device moves between documents.
    // --menu-h is NOT copied: it is per-window geometry, recomputed by the
    // remeasure pass - hence sync BEFORE the fit.
    function syncHostRootState(leaveRoot) {
        const DEVICE = ['menu-open', 'sto-armed', 'rcl-armed', 'clr-armed'];
        if (leaveRoot && leaveRoot !== hostRoot())
            for (const c of DEVICE) leaveRoot.classList.remove(c);
        const root = hostRoot();
        root.classList.toggle('menu-open', menuOpen);
        root.classList.toggle('sto-armed', stoMode === 'sto');
        root.classList.toggle('rcl-armed', stoMode === 'rcl');
        root.classList.toggle('clr-armed', stoMode === 'clr');
    }

    // Keypad taps: capture phase on the HOST document so native and
    // synthesised clicks both mark usage; fromHost keeps tab-side clicks out.
    onHostDoc('click', (e) => {
        if (!fromHost(e)) return;
        if (e.target && e.target.closest && e.target.closest('.keypad')) markUsage();
    }, true);

    // Focus never parks on a key after a pointer press (Chrome would paint a
    // focus ring on the next keystroke). Capture-phase on both host
    // documents; blurs on RELEASE rather than preventing focus at press, so
    // the keypad's pointerdown defaults stay intact. Keyboard activation
    // (Enter/Space) is untouched: a Tab-focused key keeps its ring.
    onHostDoc('pointerup', (e) => {
        if (!fromHost(e)) return;
        const btn = e.target && e.target.closest && e.target.closest('button');
        if (!btn) return;
        if (!hostRoot().contains(btn)) return;
        const active = hostDoc() && hostDoc().activeElement;
        if (active && typeof active.blur === 'function'
            && hostRoot().contains(active) && active.tagName === 'BUTTON')
            active.blur();
    }, { capture: true });

    const visualVP = window.visualViewport;   // Visual Viewport API

    function measureVisibleHeight() {
        // The HOST's numbers; visualVP only applies to the main page (a PiP
        // window has no browser UI).
        const w = hostWindow();
        const vp = (w === window) ? visualVP : (w.visualViewport || null);
        const h = vp ? Math.min(w.innerHeight, vp.height) : w.innerHeight;
        return Math.max(0, Math.round(h));
    }

    // --- edge (safe area) probe ---------------------------------------------
    const insetProbe = document.createElement('div');
    insetProbe.setAttribute('aria-hidden', 'true');
    insetProbe.style.cssText =
        'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;' +
        'pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px);' +
        'padding-bottom:env(safe-area-inset-bottom,0px);' +
        'padding-left:env(safe-area-inset-left,0px);' +
        'padding-right:env(safe-area-inset-right,0px);';
    document.body.appendChild(insetProbe);

    function readInset(side) {                 // 'Top' | 'Bottom' | 'Left' | 'Right'
        if (!window.getComputedStyle) return 0;
        const v = parseFloat(window.getComputedStyle(insetProbe)['padding' + side]);
        return isFinite(v) ? v : 0;
    }

    // Largest inset ever reported per orientation. Remembered because a 0
    // reading is not proof that nothing overlaps (Chromium resets safe areas
    // on frame changes; full screen hides the gesture bar and reports 0).
    // Floors are learned in both modes; CSS applies them only under
    // html.immersive.
    let floorTop = 0, floorBottom = 0, floorSide = 0, floorOrientation = '';

    function updateInsetFloors() {
        const t = readInset('Top'), b = readInset('Bottom');
        const side = Math.max(readInset('Left'), readInset('Right'));
        // Key on orientation only; a tucking toolbar must not discard floors.
        const hw = hostWindow();
        const orient = hw.innerWidth > hw.innerHeight ? 'landscape' : 'portrait';

        if (orient !== floorOrientation) {
            // Rotation: the cutout moves to another edge, so start over.
            floorOrientation = orient;
            floorTop = t; floorBottom = b; floorSide = side;
        } else {
            if (t > floorTop) floorTop = t;
            if (b > floorBottom) floorBottom = b;
            if (side > floorSide) floorSide = side;
        }
        return { top: Math.round(floorTop), bottom: Math.round(floorBottom), side: Math.round(floorSide) };
    }

    // --- one column or two? -------------------------------------------------
    // Past this aspect ratio the keypad splits into the two-column landscape
    // layout (html.wide in CSS); below it stays a single tall column.
    // WIDE_MIN_W: below it the two halves would be too narrow.
    const WIDE_RATIO = 1.3;      // width / height at or above which we split
    const WIDE_MIN_W = 560;      // below this the two halves are too narrow

    /* ==================================================================
       THE SHAPE OF THE GLASS - the invariant every proportion hangs from.

       The LCD panel is a fixed ASPECT RATIO, not a fixed height, so every
       measurement has one source:

         width -> panel height (CSS aspect-ratio)
               -> stack window (measured here)
               -> row pitch -> font size

       Everything is read off the WIDTH alone: two phones of the same width
       render identically and a bigger phone gets bigger type. 7:4 (1.75) is
       the reference shape; tunable per orientation under Menu > Preferences >
       Screen.

       Declaration order matters: fitToViewport() runs from the bottom of
       <body>, so everything it reaches must be declared above that line.
       ================================================================== */
    // (The ratio constants and detents live up with PREFS_DEFAULTS.)
    // ---------------------------------------------------------------------
    // ONE PROPORTIONAL MODEL FOR THE GLASS.
    //
    // Every vertical dimension is a fraction of the panel height (= width/ratio),
    // so line pitch and digits-per-row come out the same on every device at a
    // given detent. No fixed pixels are mixed into the scaled quantity.
    //
    // THE GLASS DIVIDES AS ROWS, NOTHING ELSE: at N stack lines the panel
    // splits into exactly N + LCD_INPUT_HMULT equal units (the entry line is
    // LCD_INPUT_HMULT of a stack row):
    //
    //     rowH = (panelH - chrome) / (N + MULT)
    //
    // Type fills its own row at LCD_FONT_OF_ROW, so a taller glass (smaller
    // ratio) prints bigger digits. Chrome fractions are of panel height.
    const LCD_PAD_FRAC   = 0.037;   // glass padding, per side    (~8px at 220)
    const LCD_LAMP_FRAC  = 0.082;   // annunciator strip          (~18px)
    const LCD_GAP_FRAC   = 0.036;   // rule + gap under the stack (~8px)
    // The entry line's height, in stack rows (sets both the box and the type
    // relationship: entry type = MULT x stack type).
    const LCD_INPUT_HMULT = 1.27;
    // Stack/entry type as a fraction of its row's height, leading included.
    const LCD_FONT_OF_ROW = 0.847;

    // Live preview for Menu > Preferences > Screen, held OUTSIDE prefs so the
    // menu's Cancel reverts by clearing it.
    let ratioPreview = null;
    // THE FONT ANCHOR OF A PREVIEW. Type is a fraction of the row, the row a
    // fraction of the panel - so the same detent prints BIGGER on a taller
    // glass, quietly shrinking the digits per row. Rather than let a shape
    // change resize the type, the detent MOVES: the shape's extra height is
    // spent on more stack lines at the anchored type size. The anchor is the
    // type size at the moment the first preview step lands, so stepping back
    // and forth through shapes cannot drift the size away from it. BOTH
    // surfaces anchor together - the stack digits and the menu copy ride the
    // same shape change, so both keep their size and give the extra height
    // to their own line counts.
    let ratioSnap = null;      // { step, font, menuStep, menuFs } pre-preview
    // Set by the committed glass-shape setters: applyPrefs() re-syncs the
    // stack detent from the stackLines pref, and that re-sync must not
    // clobber the detent the shape change just anchored. Consumed once.
    // (The menu detent needs no shield: it persists unconditionally, so the
    // re-sync and the anchor can never disagree.)
    let stepKeep = false;
    function previewLcdRatio(v, landscape) {
        if (ratioSnap === null && lcdActual.font > 0)
            ratioSnap = { step: lcdStep, font: lcdActual.font,
                          menuStep: menuStep, menuFs: menuActualFs };
        ratioPreview = { v: v, landscape: landscape };
        stabilizeStepToFont(ratioSnap.font);
        stabilizeMenuToFont(ratioSnap.menuFs);
        relayoutNow();
    }
    function clearLcdRatioPreview() {
        if (ratioPreview === null && ratioSnap === null) return;
        if (ratioSnap !== null) {            // Cancel undoes the detent moves
            lcdStep = ratioSnap.step;
            menuStep = ratioSnap.menuStep;
            ratioSnap = null;
        }
        ratioPreview = null;
        relayoutNow();
    }

    // Pick the detent whose rendered type comes closest to fontPx under the
    // CURRENT glass shape (preview or committed - lcdLayout() reads whatever
    // ratio is live). Pure session state: prefs.stackLines is written only by
    // the commit path, mirroring pinch's remember-zoom write-through.
    function stabilizeStepToFont(fontPx) {
        if (!(fontPx > 0)) return;
        const g = lcdLayout();
        const avail = Math.max(LCD_MIN_ROW,
            g.panelH - 2 * g.padY - g.lampH - g.gapH);
        let best = lcdStep, bestErr = Infinity;
        for (let i = 0; i < LCD_STEPS.length; i++) {
            // Mirror lcdLayout's division for this detent: the shown clamp and
            // the ceiling decide the type this step would actually print.
            let shown = LCD_STEPS[i].lines;
            while (shown > 1 && avail / (shown + LCD_INPUT_HMULT) < LCD_MIN_ROW) shown--;
            const rowH = Math.max(LCD_MIN_ROW,
                Math.floor(avail / (shown + LCD_INPUT_HMULT)));
            const ceiling = Math.max(LCD_MIN_FONT,
                                     LCD_STEPS[i].font * (g.W / GLASS_REF_W));
            const f = Math.max(LCD_MIN_FONT,
                Math.min(ceiling, rowH * LCD_FONT_OF_ROW / LCD_LINE_FACTOR));
            // Log distance keeps the scale honest; the nudge against type
            // larger than the anchor is the whole point of the feature: a
            // shape change should never print bigger digits.
            const err = Math.abs(Math.log(f / fontPx)) + (f > fontPx ? 0.02 : 0);
            if (err < bestErr - 1e-9) { bestErr = err; best = i; }
        }
        lcdStep = best;      // no relayout in here: the caller owns one
    }

    // The menu twin of stabilizeStepToFont: pick the menu detent whose
    // rendered type comes closest to fontPx under the CURRENT glass shape.
    // The candidate sizes use the PREDICTED window (the layout's own
    // stack+gap+entry at the previewed ratio), because --menu-h still holds
    // the pre-preview measurement until the relayout the caller owns runs.
    // Only the CURRENTLY OFFERED range is a candidate: a shape change never
    // steers onto a detent this window cannot render distinctly.
    function stabilizeMenuToFont(fontPx) {
        if (!(fontPx > 0)) return;
        const g = lcdLayout();
        const win = g.stackH + g.gapH + g.entryH;
        const b = menuStepBounds(win);
        let best = Math.max(b[0], Math.min(b[1], menuStep)), bestErr = Infinity;
        for (let i = b[0]; i <= b[1]; i++) {
            const f = win / (MENU_LINES[i] * MENU_LINE_FACTOR);
            const err = Math.abs(Math.log(f / fontPx)) + (f > fontPx ? 0.02 : 0);
            if (err < bestErr - 1e-9) { bestErr = err; best = i; }
        }
        menuStep = best;
    }

    // The committed half of a glass-shape change (Menu OK): the anchored
    // detent persists like any pinch detent when Remember zoom is on, and
    // stepKeep shields it from applyPrefs' re-sync when it is off. The
    // snapshot and the preview both end here - prefs carry the value now,
    // and a snapshot left standing would make the NEXT menu close undo the
    // committed detent as if it were a cancel.
    function ratioCommitted() {
        if (prefs.rememberZoom)
            prefs.stackLines = LCD_STEPS[lcdStep].lines;
        // The menu detent ALWAYS persists (no remember-flag exists for it):
        // the anchored step IS prefs.menuLines now.
        prefs.menuLines = menuStep;
        stepKeep = true;
        ratioSnap = null;
        ratioPreview = null;
    }

    // The shapes each orientation offers come from the two detent lists near
    // the top of this file (LCD_RATIO_VALUES / LCD_RATIO_WIDE_VALUES) - a
    // fixed, hand-approved list, never measured from the live viewport.
    // Re-run the viewport arbitration from scratch: fitToViewport() memoises
    // on a layout key, so clearing it forces a relayout a settings change needs.
    function relayoutNow() {
        lastLayoutKey = '';
        fitToViewport();
    }

    function lcdRatio() {
        if (ratioPreview && (ratioPreview.landscape ===
                hostRoot().classList.contains('wide')))
            return ratioPreview.v;
        // One value per orientation.
        const v = hostRoot().classList.contains('wide')
            ? prefs.lcdRatioLandscape : prefs.lcdRatioPortrait;
        return (typeof v === 'number' && isFinite(v) && v > 0)
            ? v : LCD_RATIO_DEFAULT;
    }

    // Panel height for a box of width w at the current ratio - for PLANNING only
    // (the desktop frame solve, the settings guard); live layout measures the
    // real box.
    function lcdPanelH(w) { return w / lcdRatio(); }

    // Width of the LCD panel as laid out right now (half the frame in the
    // two-column landscape layout); before first layout, falls back to the
    // calculator's content width.
    function glassW(calc) {
        const sc = hostEl('.screen-container');
        // offsetWidth, NOT getBoundingClientRect(): this arithmetic must be
        // zoom-invariant.
        const w = sc ? sc.offsetWidth : 0;
        if (w > 40) return w;
        const cs = window.getComputedStyle ? getComputedStyle(calc) : null;
        const inner = calc.clientWidth
            - (cs ? (parseFloat(cs.paddingLeft) || 0)
                    + (parseFloat(cs.paddingRight) || 0) : 0);
        return Math.max(160, inner);
    }

    // THE WHOLE GLASS, COMPUTED FROM WIDTH ALONE.
    //
    // One function, no measurement: every number is a fraction of the panel
    // height (width/ratio), so the entire interior scales with width and
    // digits-per-row is the same on every device at a given detent.
    //
    // Vertical budget, top to bottom:
    //   padTop | lamp strip | STACK WINDOW (shown x rowH) | gap+rule | entry line | padBot
    // and it sums to panelH EXACTLY: rounding remainder pixels cannot be left over,
    // because the rows are what the box is composed FROM (stackH = shown * rowH) and
    // the sub-pixel slack of flooring goes into the two paddings, never into a row.
    const GLASS_REF_W = 377;        // glass width on the reference phone
    // Horizontal chrome of a stack row: the '99:' label column plus the row's
    // horizontal insets (~48px on the reference glass).
    const LCD_ROW_CHROME_FRAC = 0.1273;   // ~48px at GLASS_REF_W
    // Glass padding on the left/right, as a fraction of glass WIDTH (the vertical
    // fractions are of panel height; both come to the same pixels at the reference).
    const LCD_PAD_X_FRAC = 0.0212;        // ~8px at GLASS_REF_W
    const LCD_LABEL_FONT_FRAC = 0.0371;   // ~14px at GLASS_REF_W

    // THE DESKTOP CAP - WIDER, NOT TALLER.
    //
    // An installed desktop window can be dragged arbitrarily tall; pure width/ratio
    // would grow the glass without bound and push the keypad below the fold. The
    // reference width is capped as if the window had the ideal portrait shape
    // (1 wide : 2 tall), so the glass draws wider but keeps its height:
    //
    //     panelH = min(W, visibleH / CARD_ASPECT_HW) / ratio
    //
    // Applies to an immersive window on a NON-phone screen that is not in the
    // two-column bed (phones are excluded by the device check and by the
    // arithmetic; tablets share the desktop treatment).
    function glassRefW(W) {
        const root = hostRoot().classList;
        if (!root.contains('immersive') || root.contains('wide')) return W;
        if (isPhoneScreen()) return W;
        return Math.min(W, measureVisibleHeight() / CARD_ASPECT_HW);
    }

    function lcdLayout() {
        const W = glassW(hostEl('.calculator'));
        const ratio = lcdRatio();
        // Panel height is DERIVED (reference width / ratio), never measured.
        const panelH = Math.max(60, Math.round(glassRefW(W) / ratio));
        // Chrome: fractions of PANEL height.
        const padY   = Math.max(2, Math.floor(panelH * LCD_PAD_FRAC));
        const lampH  = Math.max(10, Math.floor(panelH * LCD_LAMP_FRAC));
        const gapH   = Math.max(2, Math.floor(panelH * LCD_GAP_FRAC));
        const avail = Math.max(LCD_MIN_ROW,
            panelH - 2 * padY - lampH - gapH);

        // THE DIVISION: N stack rows + MULT entry rows of equal unit; floor
        // everywhere so the rounding surplus lands in the paddings.
        const want = LCD_STEPS[lcdStep].lines;
        let shown = want;
        // Show fewer lines rather than rows too short to read.
        while (shown > 1 && avail / (shown + LCD_INPUT_HMULT) < LCD_MIN_ROW) shown--;
        const rowH = Math.max(LCD_MIN_ROW,
            Math.floor(avail / (shown + LCD_INPUT_HMULT)));
        const entryH = Math.max(14, Math.floor(rowH * LCD_INPUT_HMULT));
        const stackH = rowH * shown;            // exact tiling: no remainder to clip
        const slack = Math.max(0, avail - stackH - entryH);
        const padTop = padY + Math.ceil(slack / 2);
        const padBot = padY + (slack - Math.ceil(slack / 2));

        // Type comes from the row it sits in; no width clamp (a too-wide number
        // is overflow to scroll or chip, not a reason to shrink digits). Type
        // stays unrounded so size is exactly proportional to the row.
        const hFit = (rowH * LCD_FONT_OF_ROW) / LCD_LINE_FACTOR;
        const chromeW = Math.max(14, W * LCD_ROW_CHROME_FRAC);
        // Per-detent ceilings guard a huge desktop glass; they do not bind on a
        // phone.
        const ceiling = Math.max(LCD_MIN_FONT,
                                 LCD_STEPS[lcdStep].font * (W / GLASS_REF_W));
        const font = Math.max(LCD_MIN_FONT, Math.min(ceiling, hFit));
        // Entry digits fill their own row at the same factor: entry type =
        // LCD_INPUT_HMULT x stack type unless pinned by the ceiling.
        const eFit = (entryH * LCD_FONT_OF_ROW) / LCD_LINE_FACTOR;
        const entryFont = Math.max(LCD_MIN_FONT, Math.min(font * LCD_INPUT_HMULT, eFit));
        return {
            W: W, panelH: panelH, padY: padY, padTop: padTop, padBot: padBot,
            lampH: lampH, entryH: entryH, gapH: gapH, chromeW: chromeW,
            lines: shown, wantLines: want, rowH: rowH,
            stackH: stackH,
            font: font, entryFont: entryFont
        };
    }

    // --- phone or desktop? -------------------------------------------------
    // THE PRIMARY TEST IS HOW THE APP IS RUNNING, NOT HOW BIG ITS WINDOW IS.
    //
    // Installed (standalone / minimal-ui / window-controls-overlay) or
    // fullscreen means the app owns the whole viewport: fill it, always, at any
    // CSS width (this survives the Android 'Display size' slider, which moves
    // the CSS viewport in both directions).

    // WEB-BROWSER MODE DECISION - viewport geometry only.
    //
    // A browser tab is PHONE (full-bleed) unless its viewport is at least
    // DESKTOP_MIN_VIEWPORT_W wide AND DESKTOP_MIN_VIEWPORT_H tall; everything
    // else is the desktop web view. Deliberately NOT used: screen.* dimensions
    // (they move with the Display size setting), pointer:coarse/maxTouchPoints
    // (they cannot tell desktop-site requests from real desktops), and UA
    // sniffing (Chrome's desktop-mode toggle rewrites the UA). The height test
    // carries rotated landscape phones, which stay full-bleed.
    const DESKTOP_MIN_VIEWPORT_W = 640;   // below this: full-bleed phone column
    const DESKTOP_MIN_VIEWPORT_H = 500;   // short window: landscape-phone shape

    // Pure (w, h) -> phone?, split out so the rule is testable without a
    // device: window-scope function declarations are reachable from tests,
    // innerWidth/innerHeight are not.
    function phoneViewport(w, h) {
        if (!(w > 0) || !(h > 0)) return false;     // unmeasurable: stay desktop
        return w < DESKTOP_MIN_VIEWPORT_W || h < DESKTOP_MIN_VIEWPORT_H;
    }

    function isPhoneMode(immersive, w, h) {
        if (immersive) return true;      // installed / fullscreen: always full-bleed
        return phoneViewport(w, h);
    }
    // Smallest screen dimension, in CSS px, of the DEVICE rather than the tab.
    // Orientation-independent (a phone reports the same min either way), so one
    // threshold separates phones from tablets and monitors cleanly. The ceiling
    // sits between Accessibility 'Small' phones (~480-540) and the smallest
    // tablet (768).
    const PHONE_SCREEN_MAX_CSS = 560;

    // The phone-screen verdict, asked only by the installed/fullscreen glass cap
    // (the LAYOUT decision reads the viewport via phoneViewport). Routed through
    // functions so the check is testable.
    function phoneScreenCss() {
        const s = window.screen;
        if (!s) return Infinity;
        const a = Math.abs(s.width || 0), b = Math.abs(s.height || 0);
        if (!(a > 0 && b > 0)) return Infinity;
        return Math.min(a, b);
    }
    function isPhoneScreen() {
        return phoneScreenCss() <= PHONE_SCREEN_MAX_CSS;
    }

    // THE FRAMED CARD - ONE IDEAL DEVICE, FIXED SIZE.
    //
    // A desktop browser tab shows the calculator as a fixed-size card at the
    // idealized 1:2 shape (CARD_IDEAL_W wide, height derived from the same
    // constant glassRefW caps by). A smaller window scales the whole device
    // uniformly (--dev-zoom); below the zoom floor the page scrolls instead of
    // shrinking the labels into illegibility.
    const CARD_IDEAL_W = 350;      // framed card width - THE one tunable
    const CARD_ASPECT_HW = 2;      // height / width: the idealized 1:2 device
    const FRAME_MARGIN = 24;       // breathing room around the device on the desk
    const DEVICE_ZOOM_MIN = 0.46;  // zoom floor; below it the page scrolls
    const KEY_ROWS_N = 9;      // nine rows of keys: the shape of the bed

    function isWideLayout(w, h) {
        if (h <= 0) return false;
        return w >= WIDE_MIN_W && (w / h) >= WIDE_RATIO;
    }

    // Should THIS window be laid out in two columns? Only a phone asks that
    // question - installed/fullscreen counts as one, a desktop browser tab does not.
    function wantWideLayout(phoneMode, w, h) {
        if (!phoneMode) return false;
        return isWideLayout(w, h);
    }

    // --- one proportional scale for the whole bed ---------------------------
    // Key size - gutter, type, corner radius - derives from ONE measured
    // number: the width of an actual KEY CELL (not the device width, so the
    // column count is a measured input and every layout gets its tuned ratio).
    // Measuring a rendered key cannot feed back on itself: tracks are
    // minmax(0, 1fr) with a zero floor, so a track's width never depends on
    // what is drawn in it.
    const KEY_W_DEFAULT = 94;        // tuned reference: phone cell (5 cols)
    function syncDeviceScale() {
        // A digit key: present in every layout, padding-free horizontally, so
        // its box IS its grid track.
        const key = hostEl('.keypad .btn-num');
        const w = key ? key.getBoundingClientRect().width : 0;
        // Hidden or not laid out yet: keep the current scale.
        if (!(w > KEY_W_DEFAULT / 8)) return;
        const rs = hostRoot().style;
        rs.setProperty('--key-gutter', 'clamp(2px, ' + (w * 0.0638) + 'px, 10px)');
        // Face type: cell width x 0.261 (~24.5px at the reference cell). The
        // two-word faces (Deg/Rad, log-base-y, n roll-down, Sci/Eng) are
        // trimmed by fitLabels(). Op keys ride --key-font (x1.625).
        rs.setProperty('--key-font', 'clamp(9px, ' + (w * 0.261) + 'px, 39.6px)');
        rs.setProperty('--op-font', 'calc(var(--key-font) * 1.625)');
        rs.setProperty('--key-radius', 'clamp(3px, ' + (w * 0.05319) + 'px, 9px)');
    }

    // ------------------------------------------------------------------
    // Label fit: nothing may draw outside its own key.
    //
    // With uniform tracks (minmax(0,1fr)) a label too wide for its cell
    // overflows visibly instead of widening the column, so this measures each
    // face against its own cell and shrinks just that key's font-size until it
    // fits, down to a floor below which overflow beats an unreadable glyph.
    // font-size is used rather than transform:scale() because scaling makes
    // the button the containing block for its absolutely positioned
    // descendants (register tags) and blurs glyphs at fractional factors.
    //
    // Measured with an off-flow probe styled from each button's computed font:
    // the keys hold markup and out-of-flow chips that pollute element-width
    // readings.
    const LBL_FIT_MIN = 0.6;         // below this, overflow beats unreadable
    const LBL_FIT_PAD = 3;           // px of breathing room on each side
    let fitProbe = null;

    // A label's real rendered width via a Range over the button's contents
    // (covers markup: child spans, subscripts); the probe is the fallback.
    function labelWidth(btn, label) {
        try {
            const r = document.createRange();
            r.selectNodeContents(btn);
            const w = r.getBoundingClientRect().width;
            if (w > 0) return w;
        } catch (e) { /* fall through to the probe */ }
        if (!label) return 0;
        if (!fitProbe || fitProbe.ownerDocument !== hostDoc()) {
            fitProbe = hostDoc().createElement('span');
            fitProbe.className = 'lbl-probe';
            hostDoc().body.appendChild(fitProbe);
        }
        const cs = getComputedStyle(btn);
        const p = fitProbe;
        p.style.fontFamily = cs.fontFamily;
        p.style.fontSize = cs.fontSize;
        p.style.fontWeight = cs.fontWeight;
        p.style.fontStyle = cs.fontStyle;
        p.style.letterSpacing = cs.letterSpacing;
        p.textContent = label;
        return p.getBoundingClientRect().width;
    }

    function fitLabels() {
        const keys = hostAll('.keypad button');
        if (!keys.length) return;
        // Every factor is cleared first, so each pass measures the UNshrunk
        // face: ratios are derived from scratch and can never compound down.
        for (const b of keys) b.style.removeProperty('--lbl-fit');
        for (const b of keys) {
            const label = (b.textContent || '').trim();
            if (!label) continue;
            const avail = b.clientWidth;
            if (!avail) continue;              // not laid out (menu owns the LCD)
            const need = labelWidth(b, label);
            if (!(need > 0)) continue;
            const room = avail - LBL_FIT_PAD * 2;
            if (need > room && room > 0) {
                const f = Math.max(LBL_FIT_MIN, (room - 0.5) / need);
                if (f < 1) b.style.setProperty('--lbl-fit', f.toFixed(3));
            }
        }
    }

    // Coalesced: every relabel schedules one pass on the next frame, so a
    // modifier switch that repaints 45 faces measures once.
    let fitScheduled = false;
    function scheduleFitLabels() {
        if (fitScheduled) return;
        fitScheduled = true;
        const run = () => { fitScheduled = false; fitLabels(); };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
        else setTimeout(run, 16);
    }

    function fitToViewport() {
        const visible = measureVisibleHeight();
        if (visible === 0) return;   // not measurable right now, keep current layout

        const immersive = isImmersive();
        const floors = updateInsetFloors();
        // The HOST's width (the pop-out window while popped out, not the tab).
        const vw = Math.round(hostWindow().innerWidth);

        // How much window the browser UI is covering right now; informational,
        // and always 0 when immersive (there is no toolbar left to cover us).
        if (immersive) {
            chromeHeight = 0;
        } else {
            const w = vw;
            if (w !== refWidth) { refWidth = w; maxSeenHeight = visible; }
            else if (visible > maxSeenHeight) maxSeenHeight = visible;
            chromeHeight = maxSeenHeight - visible;
        }

        // Phone or desktop - decided FIRST (see isPhoneMode()).
        const phone = isPhoneMode(immersive, vw, Math.round(hostWindow().innerHeight));
        // Two columns is a PHONE question (see wantWideLayout).
        const wide = wantWideLayout(phone, vw, Math.round(hostWindow().innerHeight));

        const key = (immersive ? 'F' : 'W') + (phone ? 'P' : 'D') + (wide ? '2' : '1')
                    + ':' + vw + ':' + visible
                    + ':' + floors.top + '/' + floors.bottom + '/' + floors.side;
        if (key === lastLayoutKey) return;           // nothing moved -> no restyle
        lastLayoutKey = key;

        const rootEl = hostRoot();
        rootEl.classList.toggle('immersive', immersive);
        // Layout mode: exactly one of .phone / .desktop is on.
        rootEl.classList.toggle('phone', phone);
        rootEl.classList.toggle('desktop', !phone);
        // One column or two; set before fitKeys() so it measures the layout
        // this decision produces.
        rootEl.classList.toggle('wide', wide);

        const rootStyle = rootEl.style;
        rootStyle.setProperty('--app-height', visible + 'px');
        rootStyle.setProperty('--chrome-height', chromeHeight + 'px');
        rootStyle.setProperty('--top-floor', floors.top + 'px');
        rootStyle.setProperty('--bottom-floor', floors.bottom + 'px');
        rootStyle.setProperty('--side-floor', floors.side + 'px');

        // On a phone, clear any stale desktop frame/zoom vars (desktopFit()
        // writes them inside fitKeys()).
        if (phone) {
            rootStyle.removeProperty('--frame-w');
            rootStyle.removeProperty('--frame-h');
            rootStyle.removeProperty('--dev-zoom');
        }

        syncDeviceScale();          // key-relative scale, read from a live
        fitKeys();                  // track, so it must run before the fit
        // The viewport moved: re-measure an open menu panel's height, park
        // the detent into the fresh window's range, then re-resolve type.
        if (menuOpen) { remeasureMenuHeight(); syncMenuStep(); applyMenuFont(); }
        scheduleFitLabels();   // cells just changed width; faces may need refit
        syncLandingScroll();   // prose re-wraps at the new column width
    }

    // The page does not scroll, so nothing may stick out past the bottom safe
    // area: on a short viewport give space back in a fixed order - first the
    // stack history window, then the key height.
    const KEY_BASE_PAD = 14;   // matches the CSS default
    // Resting pad for the function block in the two-column layout; smaller on
    // purpose so flatter function keys buy more lines of stack.
    const KEY_BASE_PAD_WIDE = 11;
    const KEY_MIN_PAD = 5;
    const KEY_MAX_PAD = 20;   // spacing ceiling
    // Mirrors lcdActual.panelH; the sanity bound remeasureMenuHeight() checks
    // readings against.
    let LCD_WINDOW_H = 185;

    // ------------------------------------------------------------------
    // LCD font / line-count zoom (pinch on the display).
    //
    // A detent says "show N stack levels"; the window's height decides the row
    // pitch and the type is sized to fill that row. 3..9 levels, default 5.
    // The tall end of the table is what a tall glass offers; a glass too short
    // for a detent's lines shows fewer rather than cutting a line in half (see
    // lcdLayout). `font` is a CEILING: the actual size comes from the row.
    const LCD_STEPS = [
        { lines: 3, font: 48 },   // biggest type, fewest lines
        { lines: 4, font: 36 },
        { lines: 5, font: 28 },   // default
        { lines: 6, font: 24 },
        { lines: 7, font: 21 },   // the tall-glass extension: more lines
        { lines: 8, font: 19 },   // at a type size the flat end never needs
        { lines: 9, font: 17 }
    ];
    const LCD_ROW_PAD = 2;        // must match --lcd-row-pad / .stack-0-val
    const LCD_MIN_FONT = 11;

    // How tightly the type fills its row: (row height - padding) / font size.
    const LCD_LINE_FACTOR = 1.1;

    // The part of a row a number cannot use (label column + padding + inset).
    const LCD_ROW_CHROME_W = 36;

    // Smallest readable row. A detent asking for more lines than fit shows
    // fewer rather than a partially cut line.
    const LCD_MIN_ROW = 16;
    const LCD_DEFAULT_STEP = 2;   // -> 5 lines
    let lcdStep = LCD_DEFAULT_STEP;
    let lcdActual = { lines: 5, rowH: 33, font: 23 };   // last applied geometry

    // ------------------------------------------------------------------
    // MENU COPY ZOOM - the menu's own line-count detent.
    //
    // The menu is a line-grid display like the stack: the detent says "fit N
    // body lines in the menu window" and the type size falls out of the line
    // height (MENU_FS = menuWindowH / (lines * MENU_LINE_FACTOR), clamped).
    // The window's height is set by the STACK detent and the glass shape, and
    // is detent-stable to within a couple of pixels, so the menu's own zoom
    // never moves the stack - two independent knobs, exactly as the stack's
    // never moves the menu.
    //
    // The line counts ASCEND with the index, exactly like LCD_STEPS, in the
    // same ~1.2x geometric cadence: spread (fewer lines) = BIGGER text on
    // both surfaces, one gesture grammar for the whole glass. The index is
    // what persists (prefs.menuLines) and what the detent holds; the table
    // only ever gains or loses entries at the ENDS, so an index keeps
    // meaning the same rendered size across releases.
    const MENU_LINES = [6, 7, 8, 9, 10, 12, 14, 17];
    const MENU_DEFAULT_STEP = 4;      // -> 10 copy lines: ~17px on the
                                      // reference phone glass, the factory look
    // The calibration constant between a detent's "lines" and the type size:
    // a detent's lines ARE rendered body lines (row padding rides with the
    // type, so the window tiles at fs * this factor). 1.37 is tuned, not
    // measured from any CSS line-height: it puts the default detent (10
    // lines) at ~17px on the reference phone glass - the factory look, to
    // the pixel.
    const MENU_LINE_FACTOR = 1.37;
    const MENU_FS_MIN = 11, MENU_FS_MAX = 30;
    let menuStep = MENU_DEFAULT_STEP;
    // Last type size applied to the menu surface (0 until the first paint);
    // the glass-shape stabilization anchors against it.
    let menuActualFs = 0;

    // The menu's own "one path every gesture takes": clamp, write the
    // always-persisted pref, and re-apply. Always writes (no remember-flag:
    // the gesture is the control and the memory is invisible, by design).
    // THE AVAILABLE RANGE for a window: the first and last detent whose
    // UNCLAMPED size falls inside [MENU_FS_MIN, MENU_FS_MAX]. A window too
    // small for the smallest detents simply does not offer them: a clamped
    // detent renders IDENTICALLY to its neighbour, and scrolling through
    // identical sizes is a dead zone the user pays an extra notch to leave
    // in each direction. Refusing the step at the edge (rather than pinning
    // the size) is what keeps every notch either visible or spent.
    function menuStepBounds(win) {
        let lo = 0, hi = MENU_LINES.length - 1;
        while (lo < hi && win / (MENU_LINES[lo] * MENU_LINE_FACTOR) > MENU_FS_MAX) lo++;
        while (hi > lo && win / (MENU_LINES[hi] * MENU_LINE_FACTOR) < MENU_FS_MIN) hi--;
        return [lo, hi];
    }

    function setMenuStep(target) {
        const g = lcdLayout();
        const b = menuStepBounds(menuWindowH(g));
        target = Math.max(b[0], Math.min(b[1], target));
        if (target === menuStep) return false;
        menuStep = target;
        prefs.menuLines = target;
        savePrefs();
        applyMenuFont(g);
        return true;
    }

    // THE MENU WINDOW'S HEIGHT - what a line of body copy must tile into.
    // Live while the menu is open it is the measured --menu-h; closed, the
    // stack+gap+entry prediction stands in (they agree to within a pixel or
    // two - the borders measureLcdArea picks up).
    function menuWindowH(g) {
        const mh = parseFloat(
            hostRoot().style.getPropertyValue('--menu-h')) || 0;
        if (mh > 40) return mh;
        return g.stackH + g.gapH + g.entryH;
    }

    // The type size the current detent resolves to on the CURRENT glass:
    // the window divided into whole body lines at MENU_LINE_FACTOR. This is
    // the one number the menu surface consumes (--menu-fs); every menu
    // element is an em of it, so the whole surface scales as one picture.
    function applyMenuFont(g) {
        g = g || lcdLayout();
        const lines = MENU_LINES[menuStep] || MENU_LINES[MENU_DEFAULT_STEP];
        const fs = Math.max(MENU_FS_MIN, Math.min(MENU_FS_MAX,
            menuWindowH(g) / (lines * MENU_LINE_FACTOR)));
        menuActualFs = fs;
        hostRoot().style.setProperty('--menu-fs', fs.toFixed(2) + 'px');
    }

    // Park the detent inside the range the current window can render
    // distinctly. RUNTIME ONLY - the stored pref keeps the user's chosen
    // index, so a transient resize (orientation flip, devtools, a preview
    // relayout that runs before the window is re-measured) cannot destroy
    // it: the next open on a normal window restores the choice. Called only
    // where the menu window's height is fresh (openMenu, after a remeasure);
    // NOT from applyLcdStep, which runs against a stale --menu-h mid-relayout
    // and would overwrite a stabilization pick with a stale-range park.
    function syncMenuStep(g) {
        g = g || lcdLayout();
        const b = menuStepBounds(menuWindowH(g));
        menuStep = Math.max(b[0], Math.min(b[1], menuStep));
    }

    // Characters a stack row holds right now: the value box's width divided by
    // one glyph's advance, both measured (the box moves with the glass; the
    // advance depends on the font). Monospace: every printed glyph shares one
    // advance in regular and bold. The canvas measure is cached per font.
    let advCacheKey = '', advCache = 0;
    function lcdFitChars() {
        const sd = hostId('stack');
        if (!sd || !window.getComputedStyle) return Infinity;
        const cs = getComputedStyle(sd);
        const fontPx = parseFloat(cs.fontSize);
        if (!(fontPx > 0)) return Infinity;
        // The row is: [pad-left][label/rail][value box][padding-right]. clientWidth
        // includes padding, so subtract the pieces that are not the value box.
        const padL = parseFloat(cs.paddingLeft) || 0;
        const rail = parseFloat(
            hostRoot().style.getPropertyValue('--copy-rail-w')) || 0;
        const item = sd.querySelector('.stack-item');
        const padR = item ? (parseFloat(getComputedStyle(item).paddingRight) || 0) : 4;
        let box = sd.clientWidth - padL - rail - padR;

        // The answer highlight insets level 0's text by --lcd-hi-inset-x, so
        // reserve it unconditionally (level 0 can always be highlighted).
        const hiInset = parseFloat(getComputedStyle(hostRoot())
            .getPropertyValue('--lcd-hi-inset-x')) || 6;   // CSS default
        box -= hiInset;

        // Then take the narrowest real content box on screen.
        const rows = sd.querySelectorAll('.stack-val');
        for (let i = 0; i < rows.length; i++) {
            const rcs = getComputedStyle(rows[i]);
            const content = rows[i].clientWidth -
                (parseFloat(rcs.paddingLeft) || 0) -
                (parseFloat(rcs.paddingRight) || 0);
            if (content > 0 && content < box) box = content;
        }
        if (!(box > 0)) return Infinity;
        const key = fontPx + '|' + cs.fontFamily;
        if (key !== advCacheKey) {
            advCacheKey = key;
            advCache = 0;
            if (document.createElement('canvas').getContext) {
                const x = document.createElement('canvas').getContext('2d');
                x.font = 'bold ' + fontPx + 'px ' + cs.fontFamily;
                const w = x.measureText('0').width;
                // Fall back to 0.6em if the canvas measure is unusable.
                if (isFinite(w) && w > 0) advCache = w;
            }
        }
        const adv = advCache || (fontPx * 0.6);
        return Math.max(1, Math.floor(box / adv));
    }

    // Re-print every stack line under the current budget; the flag stops a
    // re-entrant loop (updateDisplay -> applyLcdStep -> updateDisplay).
    let inRefit = false;
    function refitStackText() {
        if (inRefit) return;
        inRefit = true;
        try { updateDisplay(); } finally { inRefit = false; }
    }

    function applyLcdStep() {
        const g = lcdActual = lcdLayout();
        const rs = hostRoot().style;
        // Publish the layout snapshot; CSS consumes results only.
        rs.setProperty('--lcd-panel-h', g.panelH + 'px');
        rs.setProperty('--lcd-pad-t', g.padTop + 'px');
        rs.setProperty('--lcd-pad-b', g.padBot + 'px');
        rs.setProperty('--lcd-lamp-h', g.lampH + 'px');
        rs.setProperty('--lcd-gap-h', g.gapH + 'px');
        rs.setProperty('--lcd-entry-h', g.entryH + 'px');
        rs.setProperty('--lcd-entry-font', g.entryFont.toFixed(2) + 'px');
        rs.setProperty('--lcd-label-w', g.chromeW + 'px');
        // The copy-rail column IS the row chrome: same number, one variable.
        rs.setProperty('--copy-rail-w', g.chromeW + 'px');
        // Horizontal padding scales with the glass; --lcd-u is 1% of glass width
        // for CSS proportionality.
        rs.setProperty('--lcd-pad-x',
                       Math.max(4, Math.round(g.W * LCD_PAD_X_FRAC)) + 'px');
        rs.setProperty('--lcd-u', (g.W / 100).toFixed(3) + 'px');
        rs.setProperty('--lcd-label-font',
                       Math.max(7, g.W * LCD_LABEL_FONT_FRAC).toFixed(2) + 'px');
        rs.setProperty('--lcd-font', g.font.toFixed(2) + 'px');
        // Leading fills the row's content box exactly: this is what tiles the
        // window and centres each line.
        rs.setProperty('--lcd-line-h', (g.rowH - LCD_ROW_PAD * 2) + 'px');
        rs.setProperty('--lcd-row-h', g.rowH + 'px');
        rs.setProperty('--lcd-lines', String(g.lines));
        // --stack-h is the STACK WINDOW ITSELF (shown * rowH).
        rs.setProperty('--stack-h', g.stackH + 'px');
        LCD_WINDOW_H = g.panelH;
        // The row's character budget changed with width/type; re-print the
        // stack if it moved.
        const fit = lcdFitChars();
        if (fit !== LCD_FIT_CHARS) {
            LCD_FIT_CHARS = fit;
            Eng.setFitChars(fit);
            if (!inRefit && typeof stack !== 'undefined' && stack.length)
                refitStackText();
        }
        // Re-check the cursor window and chips after a font change.
        keepCursorInView();
        // The menu surface follows the same relayout pass (its window is the
        // area just re-flowed). Cheap and idempotent; openMenu() and
        // fitToViewport()'s remeasure call it again where --menu-h moved.
        applyMenuFont(g);
    }

    applyLcdStep();   // set the CSS vars before the first fitToViewport()

    // ------------------------------------------------------------------
    // LCD tone detents (Menu > Preferences > Screen). Five steps per axis,
    // level 3 exactly x1.00 - the factory look with no filter applied.
    // Brightness tops out at 1.35 because past that the green washes to
    // grey-white; contrast extremes stay readable-but-characteristic.
    const LCD_BRIGHT = [0.60, 0.80, 1.00, 1.18, 1.35];
    const LCD_CONTRAST = [0.75, 0.88, 1.00, 1.15, 1.30];
    // One axis at a time (null = leave the other). Writes CSS vars only -
    // prefs are the record, and applyPrefs() rewrites both from prefs.
    function setLcdTone(brightLevel, contrastLevel) {
        const st = hostRoot().style;
        if (brightLevel !== null)
            st.setProperty('--lcd-bright', LCD_BRIGHT[brightLevel - 1]);
        if (contrastLevel !== null)
            st.setProperty('--lcd-contrast', LCD_CONTRAST[contrastLevel - 1]);
    }

    // --- key press: haptics, and touch activation the app owns -------------
    // One short tick as a key registers; an abandoned press (slide off) is
    // silent. HAPTIC_TICK_MS stays short so real motors read it as a tick.
    // The tick is a 6 ms vibration where the platform has a motor, or the
    // click's audio twin where it does not; the Key feedback pref picks
    // between the two (auto is the factory choice). Never both on one press.
    const HAPTIC_TICK_MS = 6;

    // The audio twin, synthesised - no sample files to ship. A short noise
    // burst through a bandpass with a fast decay: the shape of a plastic key
    // click, kept quiet on purpose. Built lazily on the first press: a
    // browser only lets an AudioContext start from a user gesture, and a
    // pointerdown is one.
    let clickCtx = null, clickNoise = null;
    function clickTick() {
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;
            if (!clickCtx) {
                clickCtx = new AC();
                // One reused noise buffer; every click reads a slice of it.
                const n = Math.floor(clickCtx.sampleRate * 0.05);
                clickNoise = clickCtx.createBuffer(1, n, clickCtx.sampleRate);
                const d = clickNoise.getChannelData(0);
                for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
            }
            if (clickCtx.state === 'suspended') clickCtx.resume();
            const t = clickCtx.currentTime;
            const src = clickCtx.createBufferSource();
            src.buffer = clickNoise;
            const bp = clickCtx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = 2400;
            bp.Q.value = 0.9;
            const g = clickCtx.createGain();
            g.gain.setValueAtTime(0.12, t);
            g.gain.exponentialRampToValueAtTime(0.0004, t + 0.03);
            src.connect(bp); bp.connect(g); g.connect(clickCtx.destination);
            // A random slice start keeps rapid repeats from phase-locking.
            src.start(t, Math.random() * 0.01);
            src.stop(t + 0.05);
        } catch (e) { /* feedback is never a failure path */ }
    }

    // Auto cannot ask the hardware: desktop Chrome exposes navigator.vibrate
    // and accepts every pattern with no motor behind it, so the API's
    // presence proves nothing. The only honest signal is the pointer - a
    // coarse primary pointer means a finger, and fingers belong to phones
    // and tablets, the machines that carry a motor. A touchscreen laptop's
    // primary pointer is still a mouse, and it gets the click, which is
    // what it lacks.
    function motorLikely() {
        if (!navigator.vibrate) return false;
        try {
            return matchMedia('(pointer: coarse)').matches &&
                   !matchMedia('(pointer: fine)').matches;
        } catch (e) {
            return 'ontouchstart' in window;
        }
    }

    function buzz(ms) {
        // A run's presses are simulated, not the user's fingers: the tick
        // confirms a HUMAN press landed, and a few hundred of them per run
        // is noise, battery, and a phone that looks like it is malfunctioning
        // in a pocket. The visual depress is the run's feedback; the buzz is
        // not. Gated here so every press path (real or synthetic) stays quiet
        // while a run is in flight.
        if (selfTestRunning) return;
        const mode = prefs.hapticMode;
        if (mode === 'off') return;
        if (mode === 'click') { clickTick(); return; }
        // 'vibrate' insists on the motor and stays silent where there is
        // none; 'auto' picks whichever tick this platform can deliver.
        if (mode === 'vibrate' || motorLikely()) vibrateTick(ms);
        else if (mode === 'auto') clickTick();
    }
    function vibrateTick(ms) {
        if (!navigator.vibrate) return;
        // Pre-activation: queue the tick for the press's release instead of
        // firing a call Chrome would drop.
        if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
            pendingTickMs = ms;
            return;
        }
        navigator.vibrate(ms);
    }
    // Chrome grants 'sticky user activation' only after the first tap
    // completes; buzzWarm() asks the gate to open during the press, and any
    // still-pre-activation tick is deferred to its pointerup (pendingTickMs).
    let pendingTickMs = null;
    function buzzWarm() {
        if (selfTestRunning) return;
        if (navigator.vibrate) navigator.vibrate(0);
    }

    // Touch on the keypad is app-owned. The touchstart preventDefault (buttons
    // only) retires Chrome's long-press takeover whole (haptic buzz, context
    // menu, pointercancel); a hold is just a slow key.
    const keypadEl = hostEl('.keypad');
    keypadEl.addEventListener('contextmenu', (e) => e.preventDefault());
    keypadEl.addEventListener('touchstart', (e) => {
        if (e.target.closest && e.target.closest('button')) e.preventDefault();
    }, { passive: false });

    // The prevented touchstart means no native click for a touch tap, so press
    // state and activation are driven from pointer events - TOUCH POINTERS
    // ONLY; mouse keeps every native behaviour.
    const keyPresses = new Map();      // pointerId -> { btn, rect }
    function releaseAllPresses() {
        // Host change (pop-out opening/closing): end every live press so the
        // tracking entries cannot outlive the window they began in.
        for (const p of keyPresses.values()) p.btn.classList.remove('pressed');
        keyPresses.clear();
    }
    const overPress = (p, e) => {
        const r = p.rect;
        return e.clientX >= r.left && e.clientX <= r.right &&
               e.clientY >= r.top  && e.clientY <= r.bottom;
    };
    keypadEl.addEventListener('pointerdown', (e) => {
        // Warm the vibration gate before any early return: no native click
        // follows a touch press.
        buzzWarm();
        // A new gesture starts here: disarm the one-shot compat-click guard so
        // a deliberate second press of the same key is never eaten.
        swallowedClick = null;
        const btn = e.target.closest ? e.target.closest('button') : null;
        if (!btn) return;
        if (e.pointerType === 'mouse') {
            // Mouse keeps every native behaviour; the press still confirms
            // itself with the platform's tick (motor or click).
            buzz(HAPTIC_TICK_MS);
            return;
        }
        // The target is only a CANDIDATE (mobile hit-testing snaps taps near
        // controls onto them); the point must lie inside the key's box.
        const rect = btn.getBoundingClientRect();
        if (!overPress({ rect }, e)) return;
        // A second finger on a key that is already down is a chord.
        for (const p of keyPresses.values())
            if (p.btn === btn) return;
        keyPresses.set(e.pointerId, { btn, rect });
        btn.classList.add('pressed');
        buzz(HAPTIC_TICK_MS);          // the tick fires at the press itself
    });
    // Touch pointers are implicitly captured; coordinates against the press
    // rect decide inside/outside, so sliding off lifts the key and sliding
    // back re-arms it.
    keypadEl.addEventListener('pointermove', (e) => {
        const p = keyPresses.get(e.pointerId);
        if (p) p.btn.classList.toggle('pressed', overPress(p, e));
    });
    // onHostWin: pointerup must arrive with the device (the touchstart
    // preventDefault travels with the keypad node).
    onHostWin('pointerup', (e) => {
        if (!fromHost(e)) return;      // the other window's gesture is not ours
        const p = keyPresses.get(e.pointerId);
        if (!p) return;                // mouse, or a press that started off-keys
        keyPresses.delete(e.pointerId);
        // Fire the first tap's deferred tick, if any.
        if (pendingTickMs !== null) {
            const ms = pendingTickMs;
            pendingTickMs = null;
            if (navigator.vibrate) navigator.vibrate(ms);
        }
        const inside = overPress(p, e);
        p.btn.classList.remove('pressed');
        // Release inside = the tap: synthesise the click the prevented
        // touchstart took away.
        if (inside) {
            p.btn.click();
            // Engines differ on whether they ALSO deliver a compatibility
            // click for this gesture; arm a one-shot swallow for a trusted
            // click so one tap is never two activations. Only e.isTrusted
            // clicks are eaten; any new press disarms it.
            swallowedClick = { btn: p.btn, at: Date.now() };
        }
    });
    // One-shot guard for the compatibility click: capture phase, armed only
    // in the gap between our synthesised click and the next gesture.
    let swallowedClick = null;
    keypadEl.addEventListener('click', (e) => {
        const s = swallowedClick;
        if (!s) return;
        swallowedClick = null;
        if (e.isTrusted && (e.target === s.btn || s.btn.contains(e.target)) &&
            Date.now() - s.at <= 800) {
            e.stopPropagation();
            e.preventDefault();
        }
    }, true);
    onHostWin('pointercancel', (e) => {
        if (!fromHost(e)) return;
        const p = keyPresses.get(e.pointerId);
        if (!p) return;
        keyPresses.delete(e.pointerId);
        p.btn.classList.remove('pressed');   // abandoned: lift, no click, no buzz
    });

    /** Push every numeric preference into the engine. Precision goes first:
     *  it re-derives pi, e and the constant library. */
    function applyEnginePrefs() {
        Eng.setPrecision(prefs.internalDigits);
        Eng.setDisplayDigits(prefs.displayDigits);
        Eng.setSciCutoffs(prefs.sciLargeAt, prefs.sciSmallZeros);
        Eng.setNotation(prefs.engNotation ? 'eng' : 'dec');
        Eng.setFractionView(prefs.fracMode);
        EDIT_SCI_ZEROS = prefs.editSciZeros;   // entry-line text compaction (UI-side)
    }

    /** Applying preferences: numeric settings, then LCD geometry, then lamps. */
    function n2(v) { return (typeof v === 'number' && isFinite(v)) ? v : MENU_DEFAULT_STEP; }
    function applyPrefs() {
        applyEnginePrefs();
        // Lines pref <-> pinch detent (LCD_STEPS lines are unique, 3..9).
        // A just-committed glass-shape change anchored the detent itself
        // (see ratioCommitted); that anchor outranks the re-sync, once.
        const keep = stepKeep;
        stepKeep = false;
        if (!keep) {
            const si = LCD_STEPS.findIndex(s => s.lines === prefs.stackLines);
            if (si >= 0) lcdStep = si;
        }
        // The menu detent re-syncs unconditionally: prefs.menuLines is the
        // index and is always written (setMenuStep / ratioCommitted).
        menuStep = Math.max(0, Math.min(MENU_LINES.length - 1,
            Math.round(n2(prefs.menuLines))));
        applyLcdStep();
        setLcdTone(prefs.lcdBright, prefs.lcdContrast);
        updateAnnunciators();
        // Keyboard shortcut badges; paintKbdHints() clears them when the pref
        // is off.
        paintKbdHints(1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0));
        // Force a full re-measure after a line-count change.
        lastLayoutKey = '';
        fitToViewport();
        updateDisplay();      // re-render stack lines under new digits/notation
    }

    // ------------------------------------------------------------------
    // Annunciator strip: the small-lamp row along the top of the LCD. One lamp
    // per mode that has no key of its own to light; ERR flashes whenever
    // something refuses. The lamps stay lit over the menu too.
    function updateAnnunciators() {
        const set = (id, on) => {
            const el = hostId(id);
            if (el) el.classList.toggle('on', !!on);
        };
        // Every mode shows BOTH of its states: exactly one lamp of each pair
        // is always lit.
        set('ann-deg', Eng.getAngleMode() === 'deg');
        set('ann-rad', Eng.getAngleMode() === 'rad');
        set('ann-eng', prefs.engNotation);
        set('ann-sci', !prefs.engNotation);
        // The fraction-view lamp names its mode; it is never dark.
        const av = hostId('ann-view');
        if (av) av.textContent = FRAC_LABEL[prefs.fracMode] || 'DEC';
        // The entry-mode lamps: ALG and CMD are each lit only in their own
        // mode (RPN is the home mode and needs no lamp); the two never light
        // together - CMD is the RPN side's own entry mode.
        set('ann-alg', prefs.entryMode === 'alg');
        set('ann-cmd', prefs.entryMode === 'cmd');
        updateDegRadBtnState();
    }

    // The fraction-view ring, in the order the → key walks it (← steps back).
    const FRAC_MODES = ['dec', 'mix', 'impr'];
    // The word each mode wears on screen; the lamp and the cursor faces both
    // read this one map.
    const FRAC_LABEL = { dec: 'DEC', mix: 'MIX', impr: 'FRA' };

    // The label a cursor key's Fn face wears: the mode that press moves TO,
    // not the current one. Must stay in step with cycleFracMode()'s ring.
    function fracTargetLabel(dir) {
        const i = Math.max(0, FRAC_MODES.indexOf(prefs.fracMode));
        return FRAC_LABEL[FRAC_MODES[(i + dir + FRAC_MODES.length) % FRAC_MODES.length]];
    }

    // Write those labels into the cursor keys' Fn faces in the keypad spec
    // (keypad.js), which is what updateButtonStates() paints from. Writes the
    // spec only; callers repaint with updateButtonStates().
    function syncCursorFracLabels() {
        keyById('curL').faces[2][0] = fracTargetLabel(-1);   // ← steps back round the ring
        keyById('curR').faces[2][0] = fracTargetLabel(1);    // → steps forward
    }


    function cycleFracMode(dir) {
        const i = Math.max(0, FRAC_MODES.indexOf(prefs.fracMode));
        prefs.fracMode = FRAC_MODES[(i + dir + FRAC_MODES.length) % FRAC_MODES.length];
        // The engine's formatter carries its own copy of the view; hand the
        // new mode over before repainting.
        Eng.setFractionView(prefs.fracMode);
        savePrefs(); updateAnnunciators(); updateDisplay();
        // Repaint the caps: they name their new targets.
        syncCursorFracLabels(); updateButtonStates();
    }
    // The ring is the whole fraction-view control; there is no absolute
    // 'jump to decimal' entry point.

    // Notation toggle - the Fn face of the Deg/Rad key.
    function toggleEng() {
        prefs.engNotation = !prefs.engNotation;
        // The engine formats from its own notation copy; flip it here too.
        Eng.setNotation(prefs.engNotation ? 'eng' : 'dec');
        savePrefs();
        updateAnnunciators();
        updateDisplay();
    }

        let errTimer = null;
    function flashErr() {
        // ERR is the refusal signal, so it also arms the entry-line undo via
        // commitUndo() (a no-op outside a wrapped operation).
        commitUndo();
        const el = hostId('ann-err');
        if (!el) return;
        el.classList.remove('on');
        void el.offsetWidth;            // restart the blink animation
        el.classList.add('on');
        clearTimeout(errTimer);
        errTimer = setTimeout(() => el.classList.remove('on'), 1400);
    }

    // --- why a press refused -------------------------------------------------
    // No dialogs over the calculator: refuse() records the reason and lights
    // the lamp - read the text back from the lamp's tooltip or from Menu >
    // Last error (a ring of recent refusals).
    const ERR_LOG_MAX = 12;
    let errLog = [];             // { msg, at } newest first; empty until something refuses
    let lastErr = null;          // the newest entry - what the annunciator was about
    let errTimerHint = null;     // clears the lamp's tooltip with its blink

    function refuse(msg) {
        lastErr = { msg: String(msg), at: Date.now() };
        errLog.unshift(lastErr);
        if (errLog.length > ERR_LOG_MAX) errLog.length = ERR_LOG_MAX;
        // The reason also rides in the lamp's tooltip while ERR is lit.
        const el = hostId('ann-err');
        if (el) {
            clearTimeout(errTimerHint);
            el.title = lastErr.msg;
            errTimerHint = setTimeout(() => { el.title = ''; }, 1400);
        }
        flashErr();
    }

    // How long ago a refusal was, in coarse units.
    function errAge(at) {
        const s = Math.max(0, Math.round((Date.now() - at) / 1000));
        if (s < 60) return s + 's ago';
        if (s < 3600) return Math.round(s / 60) + 'min ago';
        return Math.round(s / 3600) + 'h ago';
    }

    // Menu > Last error: the refusal history, newest first.
    function errLogPage() {
        if (!errLog.length) {
            return '<p>Nothing has been refused since this session started.</p>' +
                   '<p class="menu-hint">When a press does nothing, ERR lights and ' +
                   'the reason is left here for later.</p>';
        }
        return errLog.map((e, i) =>
            `<p${i ? ' class="menu-hint"' : ''}>${escHtml(e.msg)}` +
            ` <span class="menu-hint">\u00b7 ${errAge(e.at)}</span></p>`).join('');
    }

    // --- stack copy gestures -------------------------------------------------
    // Tap a stack number -> clipboard gets what the row DISPLAYS. Tap the
    // level label at the left -> deep copy at full stored precision. A failed
    // write answers with ERR. Copy is read-only: it never commits a pending
    // entry.
    const lampTimers = {};
    function flashLamp(ids, ms) {
        // One id or an array; every lamp goes on first, then timers are armed.
        const els = (Array.isArray(ids) ? ids : [ids])
            .map(id => hostId(id)).filter(Boolean);
        els.forEach((el) => {
            el.classList.remove('on');
            void el.offsetWidth;        // restart any running blink
            el.classList.add('on');
        });
        els.forEach((el) => {
            clearTimeout(lampTimers[el.id]);
            lampTimers[el.id] = setTimeout(() => el.classList.remove('on'), ms);
        });
    }

    function legacyCopy(text) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            // Park it on-screen but invisible: off-screen coords and
            // display:none both void execCommand('copy') in some engines.
            ta.style.position = 'fixed';
            ta.style.top = '0'; ta.style.left = '-2em'; ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }

    // Resolves true/false. The async clipboard API needs a secure context;
    // the textarea path covers anything else.
    function copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(() => true,
                                                            () => legacyCopy(text));
        }
        return Promise.resolve(legacyCopy(text));
    }

    // One delegated listener survives updateDisplay's innerHTML re-renders.
    // Anywhere in a row except the level label copies the shown text, so the
    // whole line is the common target; the label alone is the deep copy.
    hostId('stack').addEventListener('click', (e) => {
        const row = e.target.closest('.stack-item');
        if (!row) return;
        const pos = e.target.closest('.stack-pos');
        if (pos) {
            const level = parseInt(pos.dataset.level, 10);
            const v = stack[stack.length - 1 - level];
            if (v === undefined) return;              // stale row mid-render
            copyToClipboard(storedText(v)).then(ok =>
                ok ? flashLamp(['ann-full', 'ann-cpy'], 1200) : flashErr());
            return;
        }
        const posEl = row.querySelector('.stack-pos');
        if (!posEl) return;
        const v = stack[stack.length - 1 - parseInt(posEl.dataset.level, 10)];
        // Copy the value's full displayed text (Eng.fmtDisplay with the wide
        // form), not the row's possibly-shortened textContent - copying
        // textContent would make zoom a precision loss.
        if (v === undefined) return;
        copyToClipboard(Eng.fmtDisplay(v, true)).then(ok =>
            ok ? flashLamp('ann-cpy', 1200) : flashErr());
    });
    // Safety net: no dialog is ever shown; an alert() from anywhere becomes
    // the in-app refusal feedback instead of a window over the calculator.
    window.alert = refuse;


    // Natural height of the whole layout minus what is on screen, measured by
    // forcing height:auto within one script turn (nothing flashes).
    //
    // ONLY valid where key height still comes from content (the wide/landscape
    // bed's auto-height keys). The phone bed's equivalent is bedDeficit().
    function layoutDeficit(calc) {
        calc.style.height = 'auto';
        const natural = calc.scrollHeight;
        calc.style.height = '';                        // back to var(--app-height)
        return Math.round(natural - calc.clientHeight);
    }

    // The phone bed's shortfall: does the keypad's grid exceed the box the
    // flex column gave it? Measured in situ.
    function bedDeficit() {
        const kp = hostEl('.keypad');
        if (!kp) return 0;
        return Math.max(0, kp.scrollHeight - kp.clientHeight);
    }

    // Natural (content) height of the card with its fixed height lifted.
    function measureNaturalH(calc) {
        calc.style.height = 'auto';
        const h = calc.scrollHeight;
        calc.style.height = '';
        return h;
    }

    // SIZE THE FIXED CARD, FLOW THE SPACING, ZOOM - never reshape.
    //
    // The glass draws at its own ratio inside the fixed 1:2 card; leftover
    // height flows into KEY SPACING (--btn-pad) within its clamps.
    function desktopFit(calc, visible) {
        const rootStyle = hostRoot().style;
        const cardW = CARD_IDEAL_W, cardH = CARD_IDEAL_W * CARD_ASPECT_HW;
        // Zoom must be at rest while measuring.
        rootStyle.setProperty('--dev-zoom', '1');
        rootStyle.setProperty('--frame-w', cardW + 'px');
        rootStyle.setProperty('--frame-h', cardH + 'px');
        applyLcdStep();

        // Resting spacing first, then flow the leftover height into key
        // spacing; nine rows absorb it, each row moving 2x the pad change.
        let pad = KEY_BASE_PAD;
        rootStyle.setProperty('--btn-pad', pad + 'px');
        pad = Math.max(KEY_MIN_PAD, Math.min(KEY_MAX_PAD,
                  pad + (cardH - measureNaturalH(calc)) / (2 * KEY_ROWS_N)));
        rootStyle.setProperty('--btn-pad', pad.toFixed(1) + 'px');

        // Still over even with spacing pinned at its floor? Let the card grow
        // rather than clip: a broken 1:2 is honest, a cut ENTER row never is.
        // Guarded on the FLOOR, not just an overflow re-measure: at resting pad
        // the content lands within a rounding pixel of the fixed height, and
        // that noise must not be what lifts --frame-h. (Every detent fits at 350
        // wide with pad to spare; this is for exotic ratios or a font change.)
        if (pad <= KEY_MIN_PAD + 0.05 && measureNaturalH(calc) > cardH + 1)
            rootStyle.setProperty('--frame-h', 'auto');

        // ZOOM TO FIT HEIGHT - the desktop equivalent of the spec's
        //   height: clamp(320px, calc(100dvh - 3rem), 700px); aspect-ratio: 1/2.
        // That CSS cannot be used literally here: clamping the box leaves its
        // CONTENT unscaled (the flex column just overflows), which is exactly
        // how ENTER landed below the fold in an earlier design. Uniform --dev-zoom
        // scales box and contents together, so the card shrinks proportionally
        // to 1:2 as the window gets short - same visible result, no clipping.
        let z = 1;
        const natH = calc.getBoundingClientRect().height;
        if (natH > 0) z = Math.min(1, (visible - FRAME_MARGIN) / natH);
        z = Math.floor(z * 1000) / 1000;
        // Below the floor (a card shorter than ~322px) scaling stops and the
        // page scrolls: smaller than that is a slideshow, not a calculator.
        if (z < DEVICE_ZOOM_MIN) {
            z = DEVICE_ZOOM_MIN;
            hostRoot().classList.add('needs-scroll');
        }
        rootStyle.setProperty('--dev-zoom', String(Math.max(0.05, z)));
    }

    // WHETHER THE LANDING COLUMN OVERFLOWS THE WINDOW.
    //
    // The prose scrolls the PAGE (see THE LANDING PAGE in styles.css). This
    // class stops the row being centred when the box is taller than the
    // window - centring would push its top out of reach.
    //
    // The TAB owns #landing (it never travels into a pop-out), so this reads
    // `document` deliberately, like buildLanding does.
    function syncLandingScroll() {
        const de = document.documentElement;
        const landing = document.getElementById('landing');
        if (!landing) return;
        const cs = window.getComputedStyle(document.body);
        const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        de.classList.toggle('landing-tall', landing.offsetHeight > de.clientHeight - pad);
    }

    function fitKeys() {
        const calc = hostEl('.calculator');
        const rootEl = hostRoot();
        if (!calc) return;
        const rootStyle = rootEl.style;
        rootEl.classList.remove('needs-scroll');   // re-decided from scratch

        // Ask the computed style, not the class: .calculator only computes to
        // grid when both the two-column rules hold.
        const wide = window.getComputedStyle &&
                     getComputedStyle(calc).display === 'grid';
        // Padding edges a --btn-pad change moves: one column = 9 rows x 2 sides;
        // two columns = the number pad's 5 rows x 2.
        const units = wide ? 10 : 18;
        const basePad = wide ? KEY_BASE_PAD_WIDE : KEY_BASE_PAD;
        // Publish the ratio; lcdLayout() derives the whole interior from it.
        rootStyle.setProperty('--lcd-ratio', lcdRatio().toFixed(3));
        applyLcdStep();
        rootStyle.setProperty('--btn-pad', basePad + 'px');
        // The wide bed's keys are content-sized (height-lift measurement);
        // the phone's fr-tracked bed is measured in place (bedDeficit).
        let deficit = wide ? layoutDeficit(calc) : bedDeficit();

        if (rootEl.classList.contains('desktop')) {
            // The fixed card: desktopFit() owns sizing and --btn-pad here.
            desktopFit(calc,
                parseFloat(rootStyle.getPropertyValue('--app-height'))
                || hostWindow().innerHeight);
            return;
        }

        if (deficit <= 0) return;                     // everything already fits

        if (!wide) {
            // The phone bed: flattening --btn-pad cannot buy anything back
            // (row height is 1fr over a fixed floor). A bed too short for nine
            // readable rows scrolls.
            rootEl.classList.add('needs-scroll');
            return;
        }

        // The glass never gives pixels back (row pitch stays pinned to width/ratio);
        // a short viewport flattens the keys instead, re-measuring after each
        // pass until the deficit is gone or the clamp is reached.
        let pad = basePad;
        for (let i = 0; i < 4 && deficit > 1; i++) {
            const room = pad - KEY_MIN_PAD;
            if (room <= 0.05) break;                  // keys already as flat as allowed
            const step = Math.min(room, Math.max(0.25, deficit / units));
            pad = Math.round((pad - step) * 100) / 100;
            rootStyle.setProperty('--btn-pad', pad + 'px');
            deficit = layoutDeficit(calc);
        }

        // Still not enough? Let the page scroll rather than bury the bottom
        // rows behind the curved corners.
        if (deficit > 1) rootEl.classList.add('needs-scroll');

    }

    // PREFS BEFORE THE FIRST PAINT: the early fit below reads the glass
    // shapes, and loadPrefs() must precede anything that could savePrefs()
    // (the prefsLoaded gate).
    loadPrefs();

    // Fit immediately (script is at the end of <body>) and then follow the viewport.
    fitToViewport();

    // resize covers Chrome; visualViewport events cover Firefox/Safari. Both
    // are cheap (fitToViewport() returns early when nothing changed).
    // `this` is the window that fired: ignore resizes from the non-host window.
    function hostResizeSignal() {
        if (this !== hostWindow()) return;
        fitToViewport();
    }
    onHostWin('resize', hostResizeSignal);
    onHostWin('orientationchange', hostResizeSignal);
    if (visualVP) {
        visualVP.addEventListener('resize', fitToViewport);
        visualVP.addEventListener('scroll', fitToViewport);
    }
    // Safety net for engines that fire no event for a collapsing toolbar.
    setInterval(fitToViewport, 500);

    // ------------------------------------------------------------------
    // Pinch-to-zoom on the LCD: changes font size / line count, snapping to
    // detents. Spread = zoom in = fewer lines, bigger type - on BOTH
    // surfaces: with the Menu open the gesture steers the menu's own copy
    // zoom (MENU_LINES) and never touches the stack detent; closed, it
    // steers the stack (LCD_STEPS). One gesture grammar, two independent
    // knobs, decided by which surface owns the glass at touchstart.
    function attachLcdPinch() {
        const el = hostEl('.screen-container');
        if (!el) return;
        let startDist = 0, startStep = lcdStep, active = false, toMenu = false;

        const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX,
                                       t[0].clientY - t[1].clientY);

        el.addEventListener('touchstart', (e) => {
            // The welcome card owns the glass: no zoom there.
            if (welcomeShowing) return;
            if (e.touches.length === 2) {
                active = true;
                toMenu = menuOpen;
                startDist = dist(e.touches);
                startStep = menuOpen ? menuStep : lcdStep;
                e.preventDefault();
            }
        }, { passive: false });

        el.addEventListener('touchmove', (e) => {
            if (!active || welcomeShowing || e.touches.length < 2) return;
            e.preventDefault();
            const ratio = dist(e.touches) / (startDist || 1);
            // Spread = zoom in = LOWER step index; the setters clamp to the
            // table. toMenu is fixed at touchstart so a menu opening or
            // closing mid-gesture cannot flip the target underneath the
            // fingers.
            const delta = Math.round(Math.log(ratio) / Math.log(1.18));
            if (toMenu) setMenuStep(startStep - delta);
            else if (!menuOpen) setLcdStep(startStep - delta);
        }, { passive: false });

        const end = () => { active = false; };
        el.addEventListener('touchend', end);
        el.addEventListener('touchcancel', end);
    }
    attachLcdPinch();

    // The one path every zoom gesture takes (pinch or wheel): owns the clamp,
    // the write-through to prefs, and the re-arbitration of the layout.
    // Returns true when the detent moved. The re-flowed stack IS the
    // feedback - a notice would only cover what the gesture just changed.
    function setLcdStep(target) {
        target = Math.max(0, Math.min(LCD_STEPS.length - 1, target));
        if (target === lcdStep) return false;
        lcdStep = target;
        // Write-through: with 'remember zoom' on, the detent IS the
        // stackLines pref.
        if (prefs.rememberZoom) {
            prefs.stackLines = LCD_STEPS[target].lines;
            savePrefs();
        }
        // Drop the cached layout key so fitToViewport() re-measures.
        lastLayoutKey = '';
        fitToViewport();
        return true;
    }

    // ------------------------------------------------------------------
    // Ctrl+wheel over the glass: the desktop twin of pinch (every desktop
    // engine delivers a trackpad pinch as ctrl+wheel, so one listener covers
    // mouse+ctrl and trackpad alike). Plain wheel is left to .stack-display's
    // own scrolling.
    function attachLcdWheel() {
        const el = hostEl('.screen-container');
        if (!el) return;

        // Deltas accumulate in SIGNED normalized pixels; one NOTCH buys one
        // detent. The carry is never zeroed on a direction change: a reversal
        // cancels the opposing remainder with a SIGN-PRESERVING flip (-acc),
        // which both refunds any progress the old direction had banked and
        // guarantees the first physical notch of the new direction steps
        // (|remainder| < NOTCH, so |−remainder + notch| >= notch). A refused
        // step (the table's end) drains the entire carry, so zooming out past
        // the floor banks nothing that would eat the first notches of the way
        // back in. The idle timer is the gesture boundary (a stale carry must
        // never fire a step).
        let acc = 0, idle = null;
        const NOTCH = 120, IDLE_MS = 250;

        el.addEventListener('wheel', (e) => {
            if (!e.ctrlKey || welcomeShowing) return;
            e.preventDefault();
            const px = e.deltaY * (e.deltaMode === 1 ? 40
                                 : e.deltaMode === 2 ? (el.clientHeight || 300)
                                                     : 1);
            if (px === 0) return;
            // Reversal: cancel the opposing remainder, sign-preserving.
            if (Math.sign(px) !== Math.sign(acc) && acc !== 0) {
                acc = -acc;
            }
            acc += px;
            clearTimeout(idle);
            idle = setTimeout(() => { acc = 0; }, IDLE_MS);
            while (Math.abs(acc) >= NOTCH) {
                // Scroll UP = zoom IN = fewer lines, the same direction on
                // both surfaces: the menu open steers the menu's copy zoom,
                // closed the stack's.
                const dir = Math.sign(acc);
                acc -= dir * NOTCH;
                const moved = menuOpen ? setMenuStep(menuStep + dir)
                                       : setLcdStep(lcdStep + dir);
                if (!moved) { acc = 0; break; }
            }
        }, { passive: false });
    }
    attachLcdWheel();

    // ------------------------------------------------------------------
    // Gesture rejection: the browser zooming its own page is always wrong
    // for a fixed-size device, so gestures our own zoom does not spend are
    // swallowed. Two leak paths, both closed at document level:
    //
    //   1. Ctrl+wheel / trackpad pinch declined by the glass handler would
    //      otherwise zoom the tab. Claimed and swallowed here; preventDefault
    //      does not stop propagation, so attachLcdWheel() still gets the
    //      event when the stack is visible.
    //   2. Two-finger touch while the welcome card owns the glass, or a
    //      pinch the menu gesture has not claimed. preventDefault does not
    //      stop propagation, so the container handlers still receive these
    //      events: with the Menu open a two-finger pinch is the MENU's copy
    //      zoom (attachLcdPinch), not a browser zoom; one-finger pan is
    //      untouched.
    //
    // Both guards are capture-phase with passive:false.
    function attachGestureRejection() {
        onHostDoc('wheel', (e) => {
            if (e.ctrlKey) e.preventDefault();
        }, { capture: true, passive: false });

        const swallowPinch = (e) => {
            if ((menuOpen || welcomeShowing) && e.touches.length >= 2) {
                e.preventDefault();
            }
        };
        onHostDoc('touchstart', swallowPinch,
                  { capture: true, passive: false });
        onHostDoc('touchmove', swallowPinch,
                  { capture: true, passive: false });
    }
    attachGestureRejection();

    // Read-only probe for automated tests: lcdStep/menuOpen/welcomeShowing
    // are top-level lets - visible to inline handlers (functions) but not
    // properties of window, so a driver evaluating scripts can't see them.
    // Exposes snapshots only; nothing here can be written through.
    window.__probe = () => ({
        lcdStep, menuOpen, welcomeShowing,
        stackLines: prefs.stackLines,
        menuStep, menuFs: menuActualFs,
        linesShown: hostAll('#stack .stack-item').length
    });

    // --- self-test bridge --------------------------------------------------
    // The ONLY sanctioned way selftest.js touches the machine. The lets above
    // (invMode, fnMode, stoMode, currentInput, ...) are not window properties,
    // so the suite cannot see or write them directly - and the pop-out window
    // re-publishes only FUNCTIONS here (publishAppGlobals copies window's
    // function properties), which is exactly the boundary the built-in suite
    // runs across. Everything it needs goes through these named hooks; adding
    // a case that needs a new hook means extending this bridge deliberately.
    //
    //   state()      full snapshot: every piece of calculator state the suite
    //                must save before a run and restore after
    //   restore(s)   inverse of state(); re-validates each field the way
    //                restoreSession does, so a corrupt or foreign snapshot
    //                cannot strand the UI
    //   knownState() force the suite's known initial state (empty stack, no
    //                input, default display settings) WITHOUT touching the
    //                saved snapshot
    //   press(spec)  one real key press by its keypad.js selector, through
    //                the app's own pointer state machine (pressed class,
    //                haptics, synthesised click) - not a direct handler call
    //   key(selector, down/up)  the raw half of press(), for observe mode
    //                dwell time
    //   setMode({inv,fn})       latch the modifier keys directly (the suite
    //                may use these to SET UP a state it then verifies by
    //                press)
    //   read()       every observable the report compares: LCD lines, entry
    //                line, annunciators, stack depth, armed state
    //   menu()       open the menu at a tree id / back out (menu navigation
    //                during a run goes through here too)
    //   errLog()     copy of the refusal log (refuse() writes it)
    window.__selftest = {
        state: () => ({
            prefs: Object.assign({}, prefs),
            stack: stack.map(v => storedText(v)),
            lastX: Eng.getLastX() === null ? null : storedText(Eng.getLastX()),
            regs: Array.from({ length: Eng.KEYED_REGISTERS },
                (_, i) => { const v = Eng.regGet(i); return v === null ? null : storedText(v); }),
            xregs: Eng.extRegEntries().map(kv => [kv[0], storedText(kv[1])]),
            angle: Eng.getAngleMode(),
            currentInput, cursorPos, pendingNegative, lastCalc,
            invMode, fnMode, stoMode,
            stackLines: prefs.stackLines,
            // The history rings: the run commits lines of its own, and the
            // rings are stored state now - without them in the snapshot the
            // test entries would ride the post-run saves into the user's
            // session.
            algHistory: algHistory.slice(),
            cmdHistory: cmdHistory.slice(),
            // The named functions: [name, body, desc] triples, sorted by name.
            ufuncs: Eng.ufnEntries(),
        }),
        restore: (s) => {
            if (!s || typeof s !== 'object') return;
            // Prefs: through the same clamp as loadPrefs, so a foreign blob
            // cannot put fracMode somewhere the formatter has no branch for.
            if (s.prefs && typeof s.prefs === 'object')
                prefs = clampPrefs(Object.assign({}, PREFS_DEFAULTS, s.prefs));
            // Modes and engine config.
            if (s.angle === 'deg' || s.angle === 'rad') Eng.setAngleMode(s.angle);
            // Input line state.
            currentInput = typeof s.currentInput === 'string' ? s.currentInput : '';
            cursorPos = Number.isFinite(s.cursorPos)
                ? Math.max(0, Math.min(currentInput.length, s.cursorPos)) : currentInput.length;
            pendingNegative = !!s.pendingNegative;
            lastCalc = !!s.lastCalc;
            // Modifier latches and armed pick.
            invMode = !!s.invMode;
            fnMode = !!s.fnMode;
            stoMode = (s.stoMode === 'sto' || s.stoMode === 'rcl' || s.stoMode === 'clr')
                ? s.stoMode : null;
            // Registers, refuse-the-bad-item-keep-the-rest like restoreSession.
            Eng.clearEveryRegister();
            if (Array.isArray(s.regs))
                for (let i = 0; i < Eng.KEYED_REGISTERS && i < s.regs.length; i++) {
                    if (s.regs[i] === null || s.regs[i] === undefined) continue;
                    try { Eng.regSet(i, new Decimal(s.regs[i])); } catch (e) { }
                }
            if (Array.isArray(s.xregs))
                for (const kv of s.xregs) {
                    if (!Array.isArray(kv) || kv.length < 2) continue;
                    const k = Number(kv[0]);
                    if (!Number.isSafeInteger(k)) continue;
                    try { Eng.regSet(k, new Decimal(kv[1])); } catch (e) { }
                }
            // Stack and lastX, item by item.
            Eng.clearStack();
            Eng.setLastX(null);
            if (Array.isArray(s.stack))
                for (const v of s.stack) {
                    try { stack.push(new Decimal(v)); } catch (e) { break; }
                }
            // The history rings, validated like the stored blob: the run's
            // own entries must not survive into the user's session.
            algHistory = ringFromStored(s.algHistory, ALG_HISTORY_MAX);
            cmdHistory = ringFromStored(s.cmdHistory, CMD_HISTORY_MAX);
            // The named functions likewise: wipe them, then carry the
            // snapshot's pairs back through the same validation restoreSession
            // uses, so a corrupt pair cannot enter and a missing field means
            // empty (the factory state a fresh machine would have).
            Eng.clearUserFns();
            if (Array.isArray(s.ufuncs)) {
                for (const pair of s.ufuncs) {
                    if (!Array.isArray(pair) || (pair.length !== 2 && pair.length !== 3)) continue;
                    const name = pair[0];
                    if (typeof name !== 'string' || !Eng.ufnNameOk(name)) continue;
                    if (Eng.ufnNameTaken(name)) continue;
                    if (typeof pair[1] !== 'string' || pair[1] === '') continue;
                    const desc = (pair.length === 3 && typeof pair[2] === 'string') ? pair[2] : '';
                    Eng.ufnSet(name, pair[1], desc);
                }
            }
            // And the walk state: a run leaves no half-walk behind.
            algHistIdx = 0; algSelecting = false; algFresh = null;
            cmdHistIdx = 0; cmdSelecting = false; cmdFresh = null;
            if (s.lastX !== null && s.lastX !== undefined) {
                try { Eng.setLastX(new Decimal(s.lastX)); } catch (e) { }
            }
            // Repaint everything the snapshot owns.
            updateButtonStates();
            updateDegRadBtnState();
            syncCursorFracLabels();
            paintRegTags();
            updateAnnunciators();
            updateDisplay();
        },
        // Clear the stack and entry line only - the suite's per-case 'fresh'
        // setup. Distinct from knownState(), which also pins display settings
        // and runs once per RUN, not per case.
        fresh: () => {
            handleAllClear();
            cancelStoArm();
            // The user-function store is per-case state too: a case that
            // names a function must not leak it into the next one's oracle
            // (knownState clears it once per run; this isolates every case).
            Eng.clearUserFns();
            updateDisplay();
        },
        knownState: () => {
            // The display settings the suite pins; deliberately NOT every pref
            // (tone, hints, vibration are user's, not the machine's). The pins
            // come from PREFS_DEFAULTS itself so the suite never disagrees with
            // the machine about what "known" means.
            prefs.internalDigits = PREFS_DEFAULTS.internalDigits;
            prefs.displayDigits = PREFS_DEFAULTS.displayDigits;
            prefs.sciLargeAt = PREFS_DEFAULTS.sciLargeAt;
            prefs.sciSmallZeros = PREFS_DEFAULTS.sciSmallZeros;
            prefs.engNotation = PREFS_DEFAULTS.engNotation;
            prefs.fracMode = PREFS_DEFAULTS.fracMode;
            prefs.entryMode = PREFS_DEFAULTS.entryMode;
            // Both history rings start empty for the run, so a user's stored
            // entries cannot leak into the run's results (and the run's own
            // entries cannot ride the post-run saves into the user's session:
            // the snapshot carries the rings back at the end).
            algHistory.length = 0;
            cmdHistory.length = 0;
            // The named functions start empty too: a run must not see a
            // user's stored functions (and none of its own survive - the
            // snapshot carries the user's store back at the end).
            Eng.clearUserFns();
            // Registers must start EMPTY for the run to be deterministic: the
            // vector set has cases that recall an untouched register and
            // expect a refusal, which a user's stored values would break.
            // The run's snapshot carries the user's registers back at the end.
            Eng.clearEveryRegister();
            applyPrefs();
            handleAllClear();
            cancelStoArm();
            invMode = false; fnMode = false;
            updateButtonStates();
            updateDegRadBtnState();
            updateAnnunciators();
            updateDisplay();
        },
        setMode: (m) => {
            if (!m) { invMode = false; fnMode = false; }
            else { invMode = !!m.inv; fnMode = !!m.fn; }
            updateButtonStates();
        },
        // Per-case display/mode conditions. The runner calls this at the top
        // of every case with the case's conds merged over the known-state
        // defaults, so a case that needs RAD, FRA view, ENG notation, ALG
        // entry or a different digit count gets exactly those - and the next
        // case gets the defaults back, never an inherited surprise. Fields
        // are validated the way restoreSession validates them; anything
        // unrecognised is ignored rather than applied.
        conditions: (c) => {
            c = (c && typeof c === 'object') ? c : {};
            // Every field resets to its known-state default first, then the
            // case's own values override: a case never inherits the previous
            // case's angle, view, notation, digit count or entry mode.
            Eng.setAngleMode('deg');
            prefs.fracMode = PREFS_DEFAULTS.fracMode;
            prefs.engNotation = PREFS_DEFAULTS.engNotation;
            prefs.displayDigits = PREFS_DEFAULTS.displayDigits;
            prefs.internalDigits = PREFS_DEFAULTS.internalDigits;
            prefs.entryMode = PREFS_DEFAULTS.entryMode;
            if (c.angle === 'deg' || c.angle === 'rad') Eng.setAngleMode(c.angle);
            if (['dec', 'mix', 'impr'].indexOf(c.frac) >= 0) prefs.fracMode = c.frac;
            if (typeof c.eng === 'boolean') prefs.engNotation = c.eng;
            if (Number.isFinite(c.digits))
                prefs.displayDigits = Math.max(1, Math.min(30, c.digits | 0));
            if (Number.isFinite(c.internal))
                prefs.internalDigits = Math.max(8, Math.min(64, c.internal | 0));
            if (['rpn', 'alg', 'cmd'].indexOf(c.entry) >= 0) prefs.entryMode = c.entry;
            // The ring WALK state is reset (a case never inherits a half-walk);
            // the rings themselves are NOT cleared - the cycle suite chains
            // cases over a shared history, and the sample history cases rely
            // only on their own commits being the newest entries.
            algHistIdx = 0; algSelecting = false; algFresh = null;
            cmdHistIdx = 0; cmdSelecting = false; cmdFresh = null;
            // And no case inherits an armed pick: a case may end with one
            // armed (the empty-slot rule keeps the pick live), and the next
            // case's digits must type, not complete a stale store.
            cancelStoArm();
            // One repaint pass carries every changed field into the engine
            // and the LCD (annunciators, notation, fraction view, digit count).
            applyPrefs();
            // The entry mode may have changed: paint the keypad from the new
            // state so the line-mode overlay and the base faces agree with it.
            updateButtonStates();
        },
        // One key press through the real state machine. See press()/unpress()
        // below. dwellMs holds the key down (observe mode); 0/undefined is the
        // fast path, which still yields to the event loop between down and up
        // so the press is never collapsed into the click it synthesises.
        press: (sel, dwellMs) => {
            const btn = hostEl(sel);
            if (!btn) return Promise.reject(new Error('no key matches ' + sel));
            pressKey(btn);
            return new Promise((res) => setTimeout(() => {
                unpressKey(btn);
                // A macrotask AFTER release: the click-driven repaint has run,
                // the next case may read the LCD.
                setTimeout(res, 0);
            }, dwellMs || 0));
        },
        keyDown: (sel) => { const b = hostEl(sel); if (b) pressKey(b); return !!b; },
        keyUp:   (sel) => { const b = hostEl(sel); if (b) unpressKey(b); return !!b; },
        read: () => ({
            // Array.from: querySelectorAll returns a NodeList, not an Array,
            // and the oracle must survive every engine's quirks.
            lines: Array.from(hostAll('#stack .stack-item'))
                .map(el => { const v = el.querySelector('.stack-val'); return v ? v.textContent : ''; }),
            // The DEEP copy of each row: what tapping the level label would
            // put on the clipboard - storedText(v), full internal precision,
            // independent of the row's width. The oracle's width-independent
            // reference: when a narrow window truncates the rendered line, the
            // copied value still says what the machine actually holds.
            deep: stack.map(v => storedText(v)),
            // The WIDE copy of each row: what tapping the value area copies -
            // fmtDisplay(v, true), the uncapped display form. Distinguishes a
            // width-truncated line (deep agrees, wide agrees) from a value the
            // machine got wrong (deep disagrees).
            wide: stack.map(v => Eng.fmtDisplay(v, true)),
            entry: (() => { const t = hostId('entry-text'); return t ? t.textContent : ''; })(),
            // Caret position within the entry text, for cases that exercise
            // the cursor keys' editing effect (type, step, type again).
            cursorAt: cursorPos,
            depth: stack.length,
            // The live character budget (Eng.setFitChars) and the window it
            // was measured from: a run's report carries these so a
            // width-truncation pass is diagnosable from the blob alone.
            fitChars: LCD_FIT_CHARS,
            viewport: { w: window.innerWidth, h: window.innerHeight,
                        dpr: window.devicePixelRatio || 1 },
            annunciators: {
                deg: lampOn('ann-deg'), rad: lampOn('ann-rad'),
                sci: lampOn('ann-sci'), eng: lampOn('ann-eng'),
                view: (() => { const a = hostId('ann-view'); return a ? a.textContent : ''; })(),
                alg: lampOn('ann-alg'), cmd: lampOn('ann-cmd'), err: lampOn('ann-err'),
            },
            invMode, fnMode, stoMode,
            menuOpen,
            // The named functions: [name, body, desc] triples, sorted by
            // name - the store cases assert the file landed, not just the LCD.
            ufuncs: Eng.ufnEntries(),
        }),
        menu: (action, arg) => {
            if (action === 'open') openMenuTo(arg);
            else if (action === 'pick') menuPick(arg);
            else if (action === 'ok') menuOk();
            else if (action === 'back') menuBack();
            else if (action === 'close') closeMenu();
            else return false;
            return true;
        },
        errLog: () => errLog.slice(),
        // Extinguish the ERR blink. Host-aware (hostId, not document)
        // because the device may live in a pop-out document where the main
        // page's getElementById finds nothing - the suite reached into the
        // bare document before and silently failed to clear the lamp in the
        // pop-out, letting one refusal bleed ERR into every later case.
        clearErr: () => {
            const el = hostId('ann-err');
            if (el) el.classList.remove('on');
        },
        // Light a lamp for ms, then dark - the app's own confirmation idiom,
        // host-aware for the same reason as clearErr. The suite's copy-report
        // and save flows use this rather than reaching into the bare document.
        flashLamp: (id, ms) => {
            const el = hostId(id);
            if (!el) return;
            el.classList.add('on');
            setTimeout(() => el.classList.remove('on'), ms || 1200);
        },
        // Session-write gate for the runner: hold off saveSession() while a
        // run is in flight so test state never reaches the user's stored
        // session; the runner clears it after restore().
        holdSession: (on) => { selfTestRunning = !!on; },
        // The keypad spec as data, for the suite's coverage bookkeeping.
        keypadKeys,
        // The LCD's own announcement channel, for the runner's finish notes:
        // the notice is painted on the glass itself, exactly as its name says.
        toast: (msg, ms) => showLcdNotice(msg, ms || 1600),
    };

    // Lamp truth, read from the class rather than any engine call: the oracle
    // must agree with what the screen shows, not with what we think it shows.
    function lampOn(id) {
        const el = hostId(id);
        return !!(el && el.classList.contains('on'));
    }

    // The press itself: same class, same haptic, same synthesised click as a
    // human touch tap - the state machine's own handlers, driven directly,
    // because a synthetic PointerEvent would need a trusted pointerId the
    // browser would reject anyway. This is the one seam where the suite does
    // NOT simulate electrons; everything downstream of it is the real path.
    function pressKey(btn) {
        buzzWarm();
        swallowedClick = null;
        for (const p of keyPresses.values())
            if (p.btn === btn) return;          // already down (chord guard)
        keyPresses.set(-1 - pressSeq++, { btn, rect: btn.getBoundingClientRect() });
        btn.classList.add('pressed');
        buzz(HAPTIC_TICK_MS);
    }
    function unpressKey(btn) {
        for (const [id, p] of keyPresses) {
            if (p.btn !== btn) continue;
            keyPresses.delete(id);
            btn.classList.remove('pressed');
            if (!selfTestRunning && navigator.vibrate &&
                prefs.hapticMode !== 'off' && prefs.hapticMode !== 'click')
                navigator.vibrate(pendingTickMs || 0);
            pendingTickMs = null;
            btn.click();
            break;
        }
    }
    // Synthetic presses need unique pseudo pointerIds that cannot collide with
    // a real finger that happens to be on the glass at the same time.
    let pressSeq = 1;

    // ------------------------------------------------------------------
    // Full screen: the standard, documented way in.
    //
    // STATUS: dormant by design - no #fsBtn exists in the keypad, so nothing
    // calls this interactively; kept complete and wired.
    //
    // Routes to a chrome-free window: the Fullscreen API (not on iOS), the
    // manifest display mode (installed app), and Window Controls Overlay
    // (desktop). All detected by (display-mode: ...) media queries / the
    // Fullscreen API state, and all funnel into fitToViewport().
    const fsBtn = hostId('fsBtn');

    function mm(q) { return window.matchMedia ? window.matchMedia(q).matches : false; }

    // Is the Window Controls Overlay ACTIVE right now? Two authorities: the
    // display-mode media query (authoritative at window creation) and
    // navigator.windowControlsOverlay.visible (answers promptly to chevron
    // toggles, which the query may not re-fire). Either true means our title
    // bar shows beside the floating caption buttons; both false means Chrome
    // owns the title bar.
    function wcoActive() {
        if (mm('(display-mode: window-controls-overlay)')) return true;
        const api = navigator.windowControlsOverlay;
        return !!(api && api.visible);
    }

    // True when the browser has already handed us its whole window (the pop-out
    // counts: app-style layout rules, no landing page).
    function isImmersive() {
        return pipOpen() || !!(document.fullscreenElement || document.webkitFullscreenElement ||
                  navigator.standalone ||
                  mm('(display-mode: fullscreen)') ||
                  mm('(display-mode: standalone)') ||
                  mm('(display-mode: minimal-ui)') ||
                  mm('(display-mode: window-controls-overlay)'));
    }

    function showToast(msg, ms) {
        const t = hostId('toast');
        if (!t) return;
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(showToast._h);
        showToast._h = setTimeout(() => t.classList.remove('show'), ms || 4000);
    }

    function syncFsButton() {
        const apiFS = !!(document.fullscreenElement || document.webkitFullscreenElement);
        // html.app-mode hides the toggle in installed mode (cell kept, so the
        // keypad grid does not shift).
        hostRoot().classList.toggle('app-mode', runningInstalled() && !apiFS);
        // Fullscreen-API state draws under the cutout: own safe-area rules.
        hostRoot().classList.toggle('api-fs', apiFS);
        // Reveal #wco-titlebar only while the overlay is active (wcoActive()).
        // Every display-mode change funnels through this function.
        hostRoot().classList.toggle('wco', wcoActive());
        if (!fsBtn) return;
        fsBtn.setAttribute('aria-pressed', apiFS ? 'true' : 'false');
        fsBtn.textContent = apiFS ? 'Exit' : 'Full';
    }

    // Diagnostics: long-press (or right-click) the display window to see the
    // detected safe areas and layout. Gated behind DEBUG; when off, no handler
    // is attached at all so native text-selection is untouched.
    const DEBUG = false;
    const diagTarget = hostEl('.screen-container');
    if (DEBUG && diagTarget) {
        const reportMode = () => {
            let mode = 'browser';
            ['fullscreen', 'standalone', 'minimal-ui', 'window-controls-overlay',
             'picture-in-picture']
                .some(v => mm('(display-mode: ' + v + ')') && (mode = v));
            if (navigator.standalone && mode === 'browser') mode = 'standalone(iOS)';
            const apiFS = !!(document.fullscreenElement || document.webkitFullscreenElement);
            showToast('mode: ' + mode + (apiFS ? ' + Fullscreen API' : '') +
                      '\nreported insets T/B/L/R: ' + Math.round(readInset('Top')) + '/' +
                      Math.round(readInset('Bottom')) + '/' + Math.round(readInset('Left')) + '/' +
                      Math.round(readInset('Right')) +
                      '\nguards applied T/B: ' + getComputedStyle(hostEl('.calculator')).paddingTop +
                      '/' + getComputedStyle(hostEl('.calculator')).paddingBottom +
                      '  app-h: ' + measureVisibleHeight() +
                      // Which layout the aspect-ratio test picked, and why.
                      '\nlayout: ' + (hostRoot().classList.contains('wide') ? 'two-column' : 'one-column') +
                      '  (' + Math.round(hostWindow().innerWidth) + 'x' + Math.round(hostWindow().innerHeight) +
                      ', ratio ' + (hostWindow().innerHeight ? (hostWindow().innerWidth / hostWindow().innerHeight).toFixed(2) : '?') + ')', 7000);
        };
        let lpTimer = null;
        diagTarget.addEventListener('pointerdown', () => {
            lpTimer = setTimeout(() => { lpTimer = null; reportMode(); }, 550);
        });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
            diagTarget.addEventListener(ev, () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } }));
        diagTarget.addEventListener('contextmenu', (e) => { e.preventDefault(); reportMode(); });
    }

    function toggleFullscreen() {
        // The spec forbids fullscreen from a document-PiP window; say what is
        // true instead.
        if (pipOpen()) {
            showToast('The pop-out is already its own window.');
            return;
        }
        const el = document.documentElement;
        const running = document.fullscreenElement || document.webkitFullscreenElement;
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        const req = el.requestFullscreen || el.webkitRequestFullscreen;

        if (running && exit) {
            Promise.resolve(exit.call(document)).catch(e => showToast('Could not exit: ' + e.name));
            return;
        }
        if (!req) {
            // iOS / WebKit: no element fullscreen; point at Add to Home Screen.
            showToast(isImmersive()
                        ? 'Already full screen (installed app).'
                        : 'No full-screen API here - use "Add to Home Screen" to launch it full screen.');
            return;
        }
        if (document.fullscreenEnabled === false) {
            showToast('Full screen is blocked for this page (permissions policy).');
            return;
        }

        // navigationUI:'hide' asks the UA to drop its own bars.
        const attempt = () => {
            try { return req.call(el, { navigationUI: 'hide' }); }
            catch (e) { return req.call(el); }
        };
        let p;
        try { p = attempt(); } catch (e) { showToast('Full screen failed: ' + e.name); return; }
        if (p && p.catch) p.catch(e => showToast('Full screen failed: ' + e.name +
                                (e.name === 'NotAllowedError' ? ' (needs a direct tap, and permission)' : '')));
    }

    // Keep the button and the layout in step with every way in or out:
    // our own call, Esc, system back/gesture, app install mode changes.
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(t =>
        document.addEventListener(t, () => { syncFsButton(); fitToViewport(); }));
    ['fullscreenerror', 'webkitfullscreenerror'].forEach(t =>
        document.addEventListener(t, e => showToast('Full screen was refused by the browser.')));
    const dmQuery = window.matchMedia ?
        window.matchMedia('(display-mode: fullscreen), (display-mode: standalone), '
                          + '(display-mode: minimal-ui), (display-mode: browser), '
                          + '(display-mode: window-controls-overlay)') : null;
    if (dmQuery) {
        // One query covering every mode: a single listener catches entering
        // and leaving installed-app display modes.
        const onDm = () => { syncFsButton(); fitToViewport(); };
        dmQuery.addEventListener ? dmQuery.addEventListener('change', onDm)
                                 : dmQuery.addListener(onDm);   // older Safari
    }
    // Chrome/Linux can toggle the overlay WITHOUT re-firing display-mode;
    // geometrychange does fire for that toggle (and for restore/maximise).
    // Both handlers are memoised (fitToViewport bails when nothing moved).
    const wcoApi = navigator.windowControlsOverlay;
    if (wcoApi && wcoApi.addEventListener) {
        wcoApi.addEventListener('geometrychange', () => { syncFsButton(); fitToViewport(); });
    }
    syncFsButton();

    // ------------------------------------------------------------------
    // ==================================================================
    // THE POP-OUT - an app-shaped window without installing anything.
    //
    // Document Picture-in-Picture opens a small always-on-top window whose
    // content is this page's own DOM. The live nodes MOVE (not copied), so
    // there is one stack and one mode set with no synchronisation; the
    // pop-out behaves like the installed app (isImmersive() covers it).
    //
    // Sizing: the requested width/height are the pop-out's VIEWPORT (the title
    // bar sits outside them). The browser may clamp the request and the user
    // may resize afterwards, so nothing here trusts the number - the layout
    // measures the window it actually got.
    //
    // Support: Chromium desktops and Firefox desktop (Document PiP is
    // secure-context-only); not Safari. Hence feature detection plus the
    // Install CTA as the unsupported route. Only one pop-out at a time; fullscreen
    // is blocked inside it (see toggleFullscreen's guard).
    // ==================================================================

    // Two shapes at the same area: the portrait device and the landscape bed.
    const PIP_SHAPES = { portrait: [350, 700], landscape: [700, 350] };

    // Inline onclick= attributes compile against the global scope of the
    // window that owns the element, so every function a handler can name must
    // exist in the pop-out too - including the ones applyKeypadForScreen()/
    // updateButtonStates() write at runtime. So publish by construction: this
    // is a classic script, so every top-level `function` declaration is an own
    // property of window, and `name in win` separates ours from the pop-out's
    // natives. NOTE: a handler declared `const NAME =>` would NOT be an own
    // property and would silently miss; tools/popup_globals_test.mjs enforces
    // the function-declaration convention.
    function publishAppGlobals(win) {
        for (const name of Object.getOwnPropertyNames(window)) {
            if (name in win) continue;          // native: it has its own already
            let v = null;
            try { v = window[name]; } catch (e) { continue; }   // throwing getter
            if (typeof v === 'function') {
                try { win[name] = v; } catch (e) { /* non-writable: skip */ }
            }
        }
    }

    // Nodes that travel with the device: the calculator itself, and the toast
    // (a mode change or an error has to be reported where the user is looking).
    const POPUP_NODES = ['.calculator', '#toast'];

    function pipSupported() {
        return !!(window.documentPictureInPicture &&
                  window.documentPictureInPicture.requestWindow);
    }

    // Where each travelling node was in the tab, so restoring puts it back
    // exactly where CSS and any sibling-ordering assumption expects it.
    let popupRestore = [];

    function popOut(shape) {
        if (!pipSupported()) {
            showToast('This browser cannot pop out - use Install instead.');
            return;
        }
        const size = PIP_SHAPES[shape] || PIP_SHAPES.portrait;
        // Already open: resize it back to what this button names, then focus.
        // Firefox refuses scripted resizes of a PiP window, so check a beat
        // later and toast if the viewport is still wrong.
        if (pipOpen()) {
            sizePopoutWindow(pipWin, size[0], size[1]);
            pipWin.focus();
            setTimeout(() => {
                try {
                    if (!pipOpen()) return;
                    const off = Math.abs(pipWin.innerWidth - size[0]) > 2 ||
                                Math.abs(pipWin.innerHeight - size[1]) > 2;
                    if (off) showToast('This browser keeps the pop-out\'s remembered size - drag it to reshape.');
                } catch (e) { /* window gone mid-beat: nothing to report */ }
            }, 350);
            return;
        }

        window.documentPictureInPicture.requestWindow({
            width: size[0],
            height: size[1],
            // No "back to tab" button: there is nothing to go back to; close
            // lives on the window.
            disallowReturnToOpener: true,
            // Opt out of remembered geometry so each request opens at the
            // size asked for (the reuse-while-open path relies on resizeTo).
            preferInitialWindowPlacement: true,
        }).then((win) => openPopoutWindow(win, size)).catch((err) => {
            showToast('Could not open the pop-out window: ' + err.name);
        });
    }

    // Chrome thickness (outer minus inner), measured once at the first open.
    // resizeTo() sizes the OUTER window, so a requested VIEWPORT needs that
    // delta added.
    let pipChrome = null;
    function sizePopoutWindow(win, w, h) {
        try {
            if (pipChrome === null)
                pipChrome = { w: win.outerWidth - win.innerWidth,
                              h: win.outerHeight - win.innerHeight };
            if (win.innerWidth !== w || win.innerHeight !== h)
                win.resizeTo(w + pipChrome.w, h + pipChrome.h);
        } catch (e) { /* not resizable, or no geometry to trust: keep as-is */ }
    }

    function openPopoutWindow(win, size) {
        pipWin = win;
        const doc = win.document;

        // 1. Clone the stylesheet links so there is one source of truth for
        // how the device looks. (Root classes/vars follow via hostRoot().)
        document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
            doc.head.appendChild(node.cloneNode(true));
        });
        doc.title = 'PocketRPN';

        // 2. The globals inline handlers need, re-published in this scope.
        publishAppGlobals(win);

        // 3. Move the device; remembering parent + nextSibling makes the trip
        // reversible.
        popupRestore = [];
        for (const sel of POPUP_NODES) {
            const node = document.querySelector(sel);
            if (!node) continue;
            popupRestore.push({ node, parent: node.parentNode, next: node.nextSibling });
            doc.body.appendChild(node);
        }
        doc.body.classList.add('pip-body');

        // 3b. Shape the window while its inner sizes still equal the request.
        sizePopoutWindow(win, size[0], size[1]);

        // 4. Input and measurement follow the node, then the tab is told (and
        // re-laid out) so the page it left behind reads correctly.
        releaseAllPresses();
        bindHost(doc, win, true);
        win.addEventListener('pagehide', closePopout, { once: true });
        document.documentElement.classList.add('popped-out');
        syncPopoutUI();
        // Machine-state root classes follow the device; re-derive the
        // window-shaped classes before measuring.
        syncHostRootState(document.documentElement);
        syncFsButton();
        syncDeviceScale();
        fitToViewport();
        // A cloned <link> loads asynchronously, so the fits above may have
        // measured an unstyled document. Wait for the styles and re-fit;
        // clear the layout key first - window size did not change, only the
        // styles did, and fitToViewport() would otherwise short-circuit.
        whenStyled(doc, () => {
            if (!pipOpen() || hostDoc() !== doc) return;   // closed, or moved on
            lastLayoutKey = '';
            syncDeviceScale();
            fitToViewport();
        });
        win.focus();
    }

    // Run cb once the document's stylesheets are all applied (errors count as
    // settled). With nothing pending this still defers one frame so the node
    // move and class writes have landed.
    function whenStyled(doc, cb) {
        const pending = [...doc.querySelectorAll('link[rel="stylesheet"]')]
            .filter((l) => !l.sheet);
        if (pending.length) {
            let left = pending.length;
            const done = () => { if (--left <= 0) cb(); };
            pending.forEach((l) => {
                l.addEventListener('load', done, { once: true });
                l.addEventListener('error', done, { once: true });
            });
        }
        requestAnimationFrame(() => cb());
    }

    function closePopout(why) {
        if (!pipWin) return;
        const win = pipWin;
        // The X button tears down via pagehide (an event); the tab's Close
        // button acts without one and must close the window itself.
        const selfClosing = !!(why && why.type);
        pipWin = null;                       // host accessors fall back to the tab
        releaseAllPresses();                 // same rule coming home
        try { win.removeEventListener('pagehide', closePopout); } catch (e) {}
        bindHost(null, win, false);

        for (const item of popupRestore) {
            if (item.parent) item.parent.insertBefore(item.node, item.next);
        }
        popupRestore = [];
        document.documentElement.classList.remove('popped-out');
        syncPopoutUI();
        syncHostRootState(win.document.documentElement);  // device-state comes
        syncFsButton();                                   // home with the device
        // The cached layout key belongs to the window we just left; clear it
        // so the tab's fit does not short-circuit.
        lastLayoutKey = '';
        fitToViewport();                     // the tab has its calculator back
        if (!selfClosing) {
            // The pagehide listener was removed above, so win.close()'s own
            // pagehide finds no one left to run.
            try { win.close(); } catch (e) { /* already gone */ }
        }
    }

    // The CTA row reflects whether a pop-out is out (class-driven; browsers
    // without the API never see it - html.can-pip).
    function syncPopoutUI() {
        const root = document.documentElement;
        if (pipSupported()) root.classList.add('can-pip');
        root.classList.toggle('pip-open', pipOpen());
    }

    // Installation (PWA). Surfaces: the landing CTA (desktop tab), the floating
    // chip (phone/tablet tabs), and a guidance toast when the platform cannot
    // prompt. Two routes: 'beforeinstallprompt' (Chrome/Edge/Samsung/Firefox
    // Android) stashed for our own chip, and iOS/iPadOS Safari's "Share > Add
    // to Home Screen" words. Already-installed runs never get the chip.
    let deferredInstallPrompt = null;
    const installChip = document.getElementById('installChip');

    function runningInstalled() {
        return !!navigator.standalone ||
               mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') ||
               mm('(display-mode: minimal-ui)') ||
               mm('(display-mode: window-controls-overlay)');
    }

    function dismissInstallChip() {
        document.documentElement.classList.remove('can-install');
        try { sessionStorage.setItem('rpn-install-dismissed', '1'); } catch (e) {}
    }

    function installApp() {
        if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            deferredInstallPrompt.userChoice.then((choice) => {
                showToast(choice.outcome === 'accepted'
                            ? 'Installing - look for the app icon.'
                            : 'Maybe next time.');
                deferredInstallPrompt = null;
                dismissInstallChip();
            }).catch(() => {});
        } else {
            // No prompt event here - either this platform never fires one
            // (iOS) or this browser cannot install at all (Firefox, Safari on
            // desktop). Say how on THIS platform instead of a list for every
            // platform; the CTA was clicked, so answer the question that was
            // actually asked.
            showToast(installHowTo());
        }
    }

    // One line of install instructions for the platform we are actually on.
    // Names the browsers that CAN install here, because 'use a different
    // browser' is the real answer on desktop Safari/Firefox and hiding that
    // behind generic advice wastes everyone's afternoon.
    function installHowTo() {
        const ua = navigator.userAgent || '';
        if (/iPhone|iPad|iPod/.test(ua) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
            return 'iOS/iPadOS: tap the Share button, then "Add to Home Screen".';
        if (/Android/.test(ua))
            return 'Android: browser menu (\u22ee) > "Install app" / "Add to Home screen".';
        if (/Mac/.test(ua))
            return 'macOS: install with Chrome or Edge - click the install icon in the address bar, or menu (\u22ee) > "Install PocketRPN as an app".';
        if (/Windows|Linux|CrOS/.test(ua))
            return 'Windows/Linux/ChromeOS: install with Chrome or Edge - click the install icon in the address bar, or menu (\u22ee) > "Install PocketRPN as an app".';
        return 'To install, open this page in Chrome or Edge and use the browser menu > "Install PocketRPN as an app".';
    }

    syncPopoutUI();          // hides the pop-out CTA where the API is absent

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();                       // we show our own chip
        deferredInstallPrompt = e;
        let dismissed = false;
        try { dismissed = !!sessionStorage.getItem('rpn-install-dismissed'); } catch (err) {}
        if (!dismissed && !runningInstalled()) {
            document.documentElement.classList.add('can-install');
        }
    });

    // The landing page beside/under the framed desktop card (see #landing in
    // styles.css). Hybrid by design: chrome is static HTML (renders before JS,
    // crawlable - this tab IS the project's only landing page), the prose is
    // pulled from the same @about chapter the Menu shows, so one copy owns
    // both. Internal doc links still open the Menu reader; the Install CTA
    // reuses installApp(), and hides itself once the app IS installed.
    (function buildLanding() {
        const copy = document.getElementById('landing-copy');
        if (!copy) return;
        if (DOCS_LOADED && DOCS.about)
            copy.innerHTML = md(docChannel(String(DOCS.about), 'web')
                                    .replace(/^##[^\n]*\n+/, ''));
        if (runningInstalled()) {
            const cta = document.getElementById('install-cta');
            if (cta) cta.style.display = 'none';
        }
        // The prose is what decides whether the page scrolls at all, and it only
        // exists from this line on - so the tall/short question gets asked here
        // as well as on every later fit (fitToViewport skips its work when the
        // viewport has not moved, and right now nothing has moved yet).
        syncLandingScroll();
    })();

    window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        dismissInstallChip();
        showToast('Installed. Launch it from your home screen / app list.');
    });

    // No event but an installable-looking browser (iOS Safari): keep the chip as
    // a how-to hint, since Add to Home Screen is manual there.
    if (!runningInstalled() && typeof InstallPromptEvent === 'undefined' &&
        /iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.maxTouchPoints > 0) {
        let alreadyDismissed = false;
        try { alreadyDismissed = !!sessionStorage.getItem('rpn-install-dismissed'); } catch (e) {}
        if (!alreadyDismissed) {
            const label = installChip && installChip.querySelector('span');
            if (label) label.textContent = 'Full screen on iOS:';
            document.documentElement.classList.add('can-install');
        }
    }

    // Service worker: enables offline launches once installed. Ignored on http://
    // and file://, so guard rather than throw.
    if ('serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js', { scope: './' })
                .catch(() => { /* offline support absent; app still works */ });
        });
    }

    // Keyboard Support

    // Ctrl/Cmd + C and V on the edit line. They live in their own listener,
    // registered BEFORE the main one, because the main handler claims every
    // letter - 'c' is a shortcut for clear-entry there - and a shortcut that is
    // added as another branch inside it would depend on ordering with that.
    // Here only a chorded Ctrl/Cmd press is even considered, so nothing else can
    // be disturbed. stopPropagation once acted on keeps the main handler from
    // also treating 'c' or 'v' as a key.
    onHostDoc('keydown', (event) => {
        if (!fromHost(event)) return;
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const k = event.key.toLowerCase();
        // Ctrl-C with something already selected stays the browser's: on this
        // page that can only be help or menu text, where a real selection is
        // exactly what the user meant. Over the two display windows selection is
        // now suppressed, so there is no competition with our own copy.
        if (k === 'c' && !getSelection().isCollapsed) return;
        if (menuOpen) return;                 // the menu owns its own keys
        if (k === 'c') {
            event.preventDefault(); event.stopPropagation();
            copyEntryValue();
            return;
        }
        if (k === 'v') {
            // Deliberately NO preventDefault here: that cancels the browser's
            // own paste event, which is the one route that carries the clipboard
            // with no permission prompt (reading it ourselves via readText is
            // what makes Chrome pop its 'Paste' confirmation bubble). So the
            // keydown just re-arms the latch; the document 'paste' listener
            // below does the paste. Only if NO paste event follows - a browser
            // that withholds it from a non-editable page - does the delayed
            // fallback read the clipboard ourselves.
            event.stopPropagation();
            entryPasteSeen = false;
            const clipHint = event.clipboardData && event.clipboardData.getData('text');
            if (clipHint) { pasteIntoEntry(clipHint); return; }
            clearTimeout(entryPasteTimer);
            entryPasteTimer = setTimeout(() => {
                // Re-check BEFORE reading: the paste event may have landed in
                // the meantime, and it is the readText() CALL that pops the
                // bubble - pasting nothing is not enough to stand down.
                if (entryPasteSeen) return;
                readClipboardText().then((t) => {
                    // A native 'paste' event may have landed while the read was
                    // in flight. Whoever gets there first wins.
                    if (entryPasteSeen) return;
                    entryPasteSeen = true;
                    pasteIntoEntry(t == null ? '' : t);
                });
            }, 300);
        }
    });

    // Set by the paste listener below when the browser delivered clipboard data
    // itself, so the Ctrl-V fallback above does not paste a second time.
    let entryPasteSeen = false;
    let entryPasteTimer = null;   // pending readText fallback (cleared on repeat keys)
    onHostDoc('paste', (event) => {
        if (!fromHost(event)) return;
        markUsage();   // pasting is usage too (welcome card)
        // A paste event arrived, so this browser does hand Ctrl-V to the page:
        // cancel any pending readText() fallback outright. Leaving it armed
        // would pop Chrome's 'Paste' bubble after a paste that already worked -
        // the latch alone only stopped the second paste, not the prompt.
        clearTimeout(entryPasteTimer);
        entryPasteSeen = true;
        if (menuOpen) return;
        const t = event.clipboardData && event.clipboardData.getData('text');
        if (!t) return;                        // nothing we can read: leave it be
        event.preventDefault();                // and do not let it reach a form field
        pasteIntoEntry(t);
    });

    // Character shortcuts, one map per modifier face (index computed exactly
    // as updateButtonStates() computes it: 1 = Normal, 2 = Inv, 3 = Fn,
    // 4 = Fn+Inv). The maps are DERIVED from the keypad spec (keypad.js):
    // each key's kbd table names its character per face and the handler is
    // read from that face's entry through the same fallback chain the painter
    // uses, so a shortcut and the cap can never disagree.
    //
    // Matching is an exact hit on event.key; the app never inspects Shift
    // (latching is done by I and F). Layout: lowercase for math keys,
    // capitals for machine keys (C S P M X A I F).
    //
    // Each entry is { f: handler, b: selector }: the handler dispatch fires,
    // the selector tells paintKbdHints() which key wears this character.
    function kbdHandlerFor(k, stateIndex) {
        if (!k.faces) return k.onclick || null;
        // Mirror updateButtonStates()'s fallback chain exactly: Fn+Inv
        // prefers dropping Fn, then Inv; Fn alone and Inv alone fall to
        // Normal. A face that exists always has a handler.
        let s = stateIndex;
        if (!k.faces[s - 1]) {
            if (s === 4)      s = k.faces[2] ? 3 : (k.faces[1] ? 2 : 1);
            else if (s === 3) s = k.faces[0] ? 1 : s;
            else if (s === 2) s = 1;
        }
        const face = k.faces[s - 1];
        return face ? face[1] : null;
    }
    function kbdSelectorFor(k) {
        if (k.kbdSel) return 'button' + k.kbdSel;   // '.btn-inv' -> 'button.btn-inv'
        return k.func ? 'button[data-func="' + k.func + '"]' : null;
    }
    const kbdMaps = (function buildKbdMaps() {
        const maps = { 1: {}, 2: {}, 3: {}, 4: {} };
        for (const k of KEYPAD_CELLS) {
            if (!k.kbd) continue;
            for (let s = 1; s <= 4; s++) {
                const ch = k.kbd[s];
                if (!ch) continue;
                const src = kbdHandlerFor(k, s);
                if (!src) continue;
                maps[s][ch] = { f: new Function(src), b: k.noHint ? null : kbdSelectorFor(k) };
            }
        }
        return maps;
    })();
    // '?' toggles the hint display itself (Shift+/ on the US layout).
    const kbdCommon = {
        '?': { f: toggleKbdHints, b: null },
    };

    // The '?' shortcut: the on/off twin of Menu > Preferences > Key
    // shortcuts (same setter, paint path and persistence).
    function toggleKbdHints() {
        prefs.kbdHints = !prefs.kbdHints;
        applyPrefs();      // repaints the marks under the new setting
        savePrefs();
    }

    // Paint this face's shortcut characters onto the keys that carry them
    // (Menu > Preferences > Key shortcuts). Two marks:
    //
    //   UNDERLINE - when the shortcut letter is in the label with the same
    //   case (strict: 'A' does not underline the 'a' of "Rad").
    //   CORNER MARK - where no same-case letter exists (q on sqrt, markup
    //   faces like Deg/Rad).
    //
    // The marks come from kbdMaps and follow the painted face. Underlines
    // are rewritten from scratch on every pass (unwrap first), so a stale
    // span never outlives its label.
    function paintKbdHints(stateIndex) {
        // Unwrap last pass's underlines, restoring each label to plain text.
        hostAll('.keypad .kbd-ul').forEach((s) => {
            const parent = s.parentNode;
            while (s.firstChild) parent.insertBefore(s.firstChild, s);
            parent.removeChild(s);
            parent.normalize();
        });
        hostAll('.keypad [data-kbd]').forEach((b) => b.removeAttribute('data-kbd'));
        // The pi key wears its word form while hints are on: an isolated mark
        // cannot show case, but 'Pi' with the P underlined can - and it
        // answers "what does this symbol even read as?" for free. Only the
        // NORMAL face wears it: π's Fn face is the Constants doorway, and a
        // doorway cap must survive this pass untouched - so the rename fires
        // only between 'π' and 'Pi', never over any shifted face.
        const piBtn = hostEl('button[data-func="pi"]');
        if (piBtn) {
            if (prefs.kbdHints && piBtn.textContent === '\u03C0') setLabel(piBtn, 'Pi');
            else if (!prefs.kbdHints && piBtn.textContent === 'Pi') setLabel(piBtn, '\u03C0');
        }
        if (!prefs.kbdHints) return;
        const face = kbdMaps[stateIndex] || kbdMaps[1];
        // The ALG expression row's own hints: ( ) , are the caps the hardware
        // answers to while ALG is live, so they wear their marks like any other
        // bound key. The spec's map never sees the repaint, so this is a small
        // parallel pass over ALG_ROW_KEY; the movers' letters stay unmarked
        // (they sleep behind the repainted caps).
        if (algOn()) {
            for (const ch of Object.keys(ALG_ROW_KEY)) {
                // find the row key whose cap IS this character
                let target = null;
                hostAll('.keypad button.alg-soft').forEach((btn) => {
                    if (btn.textContent.trim() === ch) target = btn;
                });
                if (!target) continue;
                const label = target.textContent;
                const i = label.indexOf(ch);
                if (i < 0) { target.setAttribute('data-kbd', ch); continue; }
                target.innerHTML = escHtml(label.slice(0, i)) +
                    '<span class="kbd-ul">' + escHtml(ch) + '</span>' +
                    escHtml(label.slice(i + 1));
            }
        }
        for (const src of [face, kbdCommon]) {
            for (const ch of Object.keys(src)) {
                const sel = src[ch].b;
                if (!sel) continue;               // dispatches, stays unhinted
                const b = hostEl(sel);
                if (!b) continue;
                // Skip the ALG expression row: in this mode those keys are
                // ( ) , and the blanks, not the keys the badges name. The
                // blanked roll/drop cells are skipped for the same reason -
                // a badge on a blank key would be a lie.
                if (b.classList.contains('alg-soft')) continue;
                if (algOn() && (b.dataset.func === 'roll' || b.dataset.func === 'drop'))
                    continue;
                const label = b.textContent;
                const i = label.indexOf(ch);      // exact case - see note above
                if (i < 0 || b.innerHTML.indexOf('<') >= 0) {
                    b.setAttribute('data-kbd', ch);   // no letter to mark: corner
                    continue;
                }
                // Built here, not through setLabel(): the segments are escaped
                // and the only tag is ours. Same glyphs either way, so
                // fitLabels() measures an unchanged width.
                b.innerHTML = escHtml(label.slice(0, i)) +
                    '<span class="kbd-ul">' + escHtml(ch) + '</span>' +
                    escHtml(label.slice(i + 1));
            }
        }
    }

    onHostDoc('keydown', (event) => {
        if (!fromHost(event)) return;
        const key = event.key;
        markUsage();   // any keystroke means the machine is in use (welcome card)

        // Menu mode owns the keyboard completely - arrows/Enter/Escape route
        // to it, everything else is swallowed so nothing types into the
        // calculator hidden behind the menu.
        if (menuOpen) { menuKeyHandler(event); return; }

        // Ctrl/Cmd chords belong to the browser (copy/paste already went to
        // the listener above; find, print and reload are not the
        // calculator's business - 'P' is pi, but Ctrl+P must stay print),
        // and Alt is the keyboard layout's own prefix for composed
        // characters. Neither may fire a shortcut.
        if (event.ctrlKey || event.metaKey || event.altKey) return;

        // Armed store/recall swallows the next digit, exactly like a keypad
        // tap: Escape cancels, a digit completes (or no-ops and stays armed),
        // '.' toggles clear mode in the store flow, ⌫ clears the ten (0-9) while in
        // clear mode - anything else disarms and then does its normal job.
        if (stoMode !== null) {
            if (key === 'Escape') {
                event.preventDefault();
                cancelStoArm();
                return;
            }
            if (/^[0-9]$/.test(key)) {
                event.preventDefault();
                completeStoArm(Number(key));
                return;
            }
            if (key === '.') {
                // '.' toggles the clear mode inside the store flow; under a
                // recall it falls through - the pick cancels and '.' types.
                const tog = { sto: 'clr', clr: 'sto' }[stoMode];
                if (tog) { event.preventDefault(); armSto(tog); return; }
            }
            if (key === 'Backspace' && stoMode === 'clr') {
                event.preventDefault();
                clearKeyedRegisters();
                return;
            }
            cancelStoArm();
        }
        
        // Character shortcuts: one lookup against the face that is currently
        // showing, mode-specific map first, then the keys that mean the same
        // thing everywhere. Anything unmatched falls through to the
        // structural keys below; an unbound letter can never reach appendNum
        // (isNaN('a') is true), so the entry buffer stays safe.
        if (key.length === 1) {
            // ALG repaints the top row as the expression row (design §3/Q4):
            // ( ) , are the CAPS the hardware now answers to. The spec's kbd
            // map is built once from the RPN faces and never sees the repaint,
            // so the expression row's characters are consulted FIRST - a cap
            // that reads '(' must type '(', whatever the mover underneath is
            // called. The movers' own letters (d o w r p) sleep while the row
            // is repainted: 'd' behind a '(' cap would be a lie.
            if (algOn()) {
                const algAct = ALG_ROW_KEY[key];
                if (algAct) { event.preventDefault(); algAct(); return; }
                // The movers' letters sleep behind the ( ) , caps; roll/drop
                // keep their verbs here - nothing else in ALG files them.
                if (/^[dwrop]$/.test(key)) { event.preventDefault(); return; }
            }
            const face = kbdMaps[1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0)];
            const act = face[key] || kbdCommon[key];
            if (act) {
                event.preventDefault();
                act.f();
                return;
            }
        }
        // Structural keys - mode-independent, outside the shortcut table.
        // appendNum() reads the live mode (RPN appends, ALG inserts at the
        // expression's cursor).
        if (key !== ' ' && !isNaN(key)) appendNum(key);
        if (key === '.') appendNum('.');

        if (key === 'Enter') {
	    event.preventDefault();
	    // CMD: the physical ENTER key RUNS the line - whatever the bed's own
	    // ENTER cap reads (it wears SPACE in CMD, and the hardware answers to
	    // the action, not to the cap's word). Fn+ENTER on the bed and the
	    // physical Enter key are the two doors to the same run.
	    if (cmdOn()) cmdCommitLine();
	    else handleEnter();
	}
        // The SPACE key types the delimiter itself in the line-editing modes.
        // The hardware answers to the character whatever the caps show.
        if (key === ' ' && (algOn() || cmdOn())) {
            event.preventDefault();
            cmdInsertSpace();
        }
        // handleBackspace() honours the cursor position and keeps 'e+'/'e-'
        // atomic.
        if (key === 'Backspace') handleBackspace();
        // Through cursorKey (not moveCursor) so an armed Fn retargets these
        // keys exactly as the painted caps say.
        if (key === 'ArrowLeft') cursorKey(-1);
        if (key === 'ArrowRight') cursorKey(1);
        // Up/Down: the line-mode history rings, hardware keys, no Inv needed
        // - a shell's arrow history. cursorKey's Fn/menu branches still get
        // first refusal, so Inv+Fn on the pair keeps the fraction ring.
        if (key === 'ArrowUp') { if (cmdOn()) cmdHistStep(-1); else if (algOn()) algHistStep(-1); }
        if (key === 'ArrowDown') { if (cmdOn()) cmdHistStep(1); else if (algOn()) algHistStep(1); }
    });

    // Cursor keys repeat while held. Selected by handler rather than by id or
    // position so relabelling or moving the caps cannot silently unhook repeat
    // while the keys still look like they work.
    hostAll('.keypad [data-func="curL"], .keypad [data-func="curR"]').forEach((btn) => {
        const dir = btn.dataset.func === 'curR' ? 1 : -1;
        // Repeat is off on the Fn face (it cycles a mode ring) and while the
        // menu is open: one press, one deliberate action.
        attachAutoRepeat(btn, () => cursorKey(dir), () => !fnMode && !menuOpen);
    });

    // Initialize: prefs were loaded above the first fitToViewport(). What
    // remains is the remembered session, THEN the first paint - everything
    // lands before the user sees a number; the welcome card paints last.
    restoreSession();
    applyPrefs();
    // Must run after prefs/session restore: the faces depend on the pref.
    syncCursorFracLabels();
    // Paint the keypad from the restored state: the base faces, the line-mode
    // overlay when the session came back in ALG/CMD, and the shortcut badges.
    updateButtonStates();
    Eng.warmGamma();            // warm the Spouge coefficients at the live precision
    updateDegRadBtnState();
    updateDisplay();
    syncDeviceScale();          // gutters before the first fit: they are a size input
    fitToViewport();
    showWelcomeCard();
    sessionBooting = false;
    // One more fit once the browser has settled: on a first installed-app
    // launch the viewport is not final while this script runs, and
    // fitToViewport() caches its layout key. Covers any late viewport change
    // no event reported.
    requestAnimationFrame(() => { lastLayoutKey = ''; fitToViewport(); });
    // Belt for mobile: tab-discards can skip normal hooks; pagehide is the
    // reliable one there, beforeunload the classic desktop one.
    window.addEventListener('pagehide', saveSession);
    window.addEventListener('beforeunload', saveSession);
