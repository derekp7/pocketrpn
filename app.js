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
    // The entry line's bit-flip bed (programmer only): Fn+'.' toggles it, and
    // the entry window becomes a grid of tappable bit cells instead of a text
    // line. Runtime state - a session never re-enters the grid mid-typing.
    let bitFlipOn = false;
    // The programmer bed's user-type carousel (Fn+Inv on the arrow pair): how
    // ENTERED values carry a user type, and how the display reads them. Three
    // states cycled in order U -> T -> O -> U, the cap naming the next one:
    //   0 = Untyped  - entered values carry no user type (the default).
    //   1 = Typed    - entered values are stamped with the bed's word type
    //                  (base + signed + width); DEC stamps as decimal too.
    //   2 = Override - the display IGNORES every value's tag and renders the
    //                  whole stack in the bed's current view, whatever the tags.
    // Transient runtime state (like the bit grid): dropped on reload and when
    // the programmer bed is left. The stamp belongs to the stored value - changing
    // the bed afterwards never re-tags a value already entered.
    const STAMP_MODES = ['U', 'T', 'O'];
    let stampMode = 0;
    // The alpha bed: the script keybed, a third bed reachable only under CMD.
    // alphaHome is the bed it was entered FROM (sci or prog), so leaving it
    // lands back where it came from. alphaCase/alphaFn are the bed's OWN page
    // latches - the four faces of the script alphabet - kept separate from the
    // machine's invMode/fnMode so the bed can show a symbol page without
    // lighting the calculator's modifier LEDs.
    let alphaHome = 'prog';
    let alphaCase = false;
    let alphaFn = false;
    // The IP view's word gate: the width/signedness the word wore BEFORE the
    // ring parked it at 32/unsigned. A ring artefact, never a stored setting -
    // restored on the way out of the view, dropped when the bed is left.
    // Memory alone: the save paths (savePrefs, saveSession, the state export)
    // swap the user's own word back in while the view is live, and applyPrefs
    // re-arms the gate over whatever was loaded, so a restart into the view
    // keeps the same restore-on-exit behavior cycling into it does.
    let ipGate = null;
    // The cell the cursor pair selects while the grid is live: an absolute bit
    // index (0 = LSB), null when no cell is selected yet. The pair walks it,
    // the digit keys set it, ENTER never disturbs it (the grid is a view, not a
    // mode - the selection rides along).
    let bitSel = null;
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
        // Calculator mode: 'sci' the scientific bed, or 'prog' the programmer
        // bed (integer words, hex entry, the bit operations). Chosen from
        // Menu > Mode; the two never share a key face.
        calcMode: 'sci',
        // Functions menu: false (the factory choice) hides the catalog rows
        // the current bed's keypad already reaches - the bit operations show
        // in Scientific, the trig family in Programmer. True shows every row.
        showAllFns: false,
        // Programmer state. The word width and the signedness decide which
        // values are eligible and how they read; the base is display only.
        progBits: 64,
        progSigned: true,      // 2's complement; false = unsigned
        progBase: 'dec',       // 'dec' | 'hex' | 'oct' | 'bin'
        // How a NEGATIVE word reads in a word base: 'mag' writes the magnitude
        // with a '-' in front (-4 reads as -0x4); 'twos' writes the 2's-complement
        // pattern (0xFC). The menu row is the "2's complement" setting - Off
        // (the default) is the magnitude, On is the pattern - but the stored
        // strings stay mag/twos: the row's name is presentation, the values are
        // persisted state.
        progNegForm: 'mag',    // 'mag' | 'twos'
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
        rememberCalcMode: true,  // Sci/Prog and the word state return; off = always Scientific/64
        rememberRegisters: true, // STO registers return; off = ten empty slots
        rememberStack: true,   // the stack itself returns; off = empty LCD
        rememberHistory: true, // the ALG formula and CMD line rings return; off = both empty
        rememberFunctions: true, // the named user functions return; off = all empty
        welcomeArmed: true,    // fresh machine: the card shows until a key is used
        // Phase 5a: the CMD/script line runs through the Palice kernel's
        // executor (executeTokens) instead of the engine's own cmdRun. The
        // kernel is a strict superset - it speaks the whole CMD vocabulary
        // plus the structural glyphs ({ } [ ] @ # ") the engine's tokenizer
        // refuses - so this is the scripting-language door. Off falls back to
        // cmdRun, the pre-merge executor, for a differential escape hatch.
        scriptEngine: true,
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
        if (['sci', 'prog'].indexOf(p.calcMode) < 0)
            p.calcMode = PREFS_DEFAULTS.calcMode;
        p.showAllFns = b(p.showAllFns, PREFS_DEFAULTS.showAllFns);
        if (Eng.PROG_WIDTHS.indexOf(p.progBits) < 0)
            p.progBits = PREFS_DEFAULTS.progBits;
        p.progSigned = b(p.progSigned, PREFS_DEFAULTS.progSigned);
        if (Eng.PROG_BASES.indexOf(p.progBase) < 0)
            p.progBase = PREFS_DEFAULTS.progBase;
        if (Eng.PROG_NEG_FORMS.indexOf(p.progNegForm) < 0)
            p.progNegForm = PREFS_DEFAULTS.progNegForm;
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
            // The IP view's gate lives in memory alone: while the view is
            // live, prefs carries the gated 32/unsigned word, but storage
            // always takes the user's own word, so a restart re-enters the
            // view with the gate re-armed (see applyPrefs) and cycling out
            // still restores what the word wore before entering.
            if (o.progBase === 'ip' && ipGate) {
                o.progBits = ipGate.bits;
                o.progSigned = ipGate.signed;
            }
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
            // Programmer state rides the mode: the mode, the word, the
            // signedness and the base all return together or not at all, because
            // a half-remembered word (hex base, 8-bit width) is a surprise.
            if (prefs.rememberCalcMode) {
                s.mode = prefs.calcMode;
                // The stored-word rule savePrefs keeps: the view's gate never
                // rides into storage - the user's own word does, and the
                // restore re-arms the gate over it.
                const w = (prefs.progBase === 'ip' && ipGate)
                    ? { bits: ipGate.bits, signed: ipGate.signed }
                    : { bits: prefs.progBits, signed: prefs.progSigned };
                s.progBits = w.bits;
                s.progSigned = w.signed;
                s.progBase = prefs.progBase;
                s.progNegForm = prefs.progNegForm;
            } else {
                delete s.mode; delete s.progBits;
                delete s.progSigned; delete s.progBase; delete s.progNegForm;
            }
            // Keyed and extended registers are saved or deleted together.
            if (prefs.rememberRegisters) {
                s.regs = Array.from({ length: Eng.KEYED_REGISTERS },
                    (_, i) => { const v = Eng.regGet(i); return v === null ? null : regEntryText(v); });
                // Extended registers serialized as [key, value] pairs, so the
                // blob stays proportional to how many are filled.
                s.xregs = Eng.extRegEntries()
                    .map(function (kv) { return [kv[0], regEntryText(kv[1])]; });
            } else {
                delete s.regs;
                delete s.xregs;
            }
            if (prefs.rememberStack)
                s.stack = stack.map(v => stackEntryText(v));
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
        // Same validation family: each field is checked against the legal set the
        // engine exposes, so a hand-edited blob cannot install a word width or a
        // base the formatter has no branch for.
        if (prefs.rememberCalcMode) {
            if (s.mode === 'sci' || s.mode === 'prog') prefs.calcMode = s.mode;
            if (Eng.PROG_WIDTHS.indexOf(s.progBits) >= 0) prefs.progBits = s.progBits;
            if (typeof s.progSigned === 'boolean') prefs.progSigned = s.progSigned;
            if (Eng.PROG_BASES.indexOf(s.progBase) >= 0) prefs.progBase = s.progBase;
            if (Eng.PROG_NEG_FORMS.indexOf(s.progNegForm) >= 0) prefs.progNegForm = s.progNegForm;
        }
        // Validated against the mode ring rather than trusted: a hand-edited or
        // half-written blob must not be able to put fracMode somewhere the
        // formatter has no branch for.
        if (prefs.rememberFrac && ['dec', 'mix', 'impr'].indexOf(s.frac) >= 0)
            prefs.fracMode = s.frac;
        if (prefs.rememberRegisters && Array.isArray(s.regs)) {
            for (let i = 0; i < 10 && i < s.regs.length; i++) {
                if (s.regs[i] === null || s.regs[i] === undefined) continue;
                restoreRegEntry(i, s.regs[i]);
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
                restoreRegEntry(k, kv[1]);
            }
        }
        if (prefs.rememberStack && Array.isArray(s.stack)) {
            for (const v of s.stack) {
                if (!pushStackEntry(v)) break;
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
    // A stack line's HTML, and the width it will occupy in character advances.
    //
    // In the scientific bed this is the formatted text and nothing else. In the
    // programmer bed the digits carry a base prefix and group separators, so the
    // line is built from pieces: the prefix in its own colour (annotation, not
    // value), the groups separated by a narrow span rather than a space character
    // (so the gap is a fraction of an advance and the digits stay copy-clean).
    //
    // A 64-bit binary word is the one case that does not fit one line at any
    // readable size, so it is doubled: two lines inside the SAME row. The row
    // height is the layout's unit and never changes, so nothing below this line
    // moves and no partial line can appear.
    function stackLine(val) {
        const raw = Eng.fmtDisplay(val);
        if (!progOn()) return { html: escHtml(raw), eff: raw.length, lines: 1 };
        // The IP view's line: dotted octets, no prefix and no grouping - the
        // dots ARE the separators, drawn as ink like the digits (a dotted word
        // is never wider than four octets plus three dots, so it never needs
        // the binary doubling or the shrink maths below).
        if (prefs.progBase === 'ip') {
            const oct = raw.split('.');
            const eff = oct.join('').length + (oct.length - 1);   // dots are ink
            return { html: escHtml(raw), eff: eff, lines: 1 };
        }
        // The sign is ink, not annotation: only the 0x/0o/0b itself is coloured.
        const m = /^(-?)(0[xob])\u2009?(.*)$/.exec(raw);
        if (!m) return { html: escHtml(raw), eff: raw.length, lines: 1 };
        const sign = m[1], prefix = m[2];
        const groups = m[3].split('\u2009');
        const digitCount = groups.join('').length;
        // Group gaps are narrower than a digit; count them at their real width so
        // the shrink maths below measures what the glass will actually draw. The
        // gap is a CSS width in EM (.grp { width: 0.22em }) but the budget speaks
        // in character advances, so convert through the live font's advance.
        const gaps = (groups.length - 1) * (0.22 / lcdAdvEm);
        const eff = digitCount + gaps + prefix.length + sign.length;
        const SEP = '<span class="grp"></span>';
        const run = (parts) => parts.map(p => escHtml(p)).join(SEP);
        const pre = escHtml(sign) + '<span class="base-prefix">' + escHtml(prefix) + '</span>';
        // Double only binary, and only when the word is wide enough that one line
        // would need type below the floor. The split is at half the bits, which is
        // always a byte boundary for every width this mode offers.
        if (prefix === '0b' && digitCount > 48) {
            const half = Math.ceil(digitCount / 2);
            // Re-split on digit boundaries, keeping every group intact.
            const flat = [];
            groups.forEach(g => { for (const ch of g) flat.push(ch); });
            const top = flat.slice(0, half).join('');
            const bot = flat.slice(half).join('');
            const regroup = (s, g) => {
                const out = [];
                for (let i = s.length; i > 0; i -= g) out.unshift(s.slice(Math.max(0, i - g), i));
                return run(out);
            };
            // The width of the pair is the WIDER half plus the prefix (the
            // prefix sits beside them, not above them), so that is the figure
            // the row's budget below measures.
            return {
                html: pre + '<span class="bits">' +
                      '<div>' + regroup(top, 8) + '</div>' +
                      '<div>' + regroup(bot, 8) + '</div></span>',
                eff: Math.max(top.length + gaps / 2, bot.length + gaps / 2)
                     + prefix.length + sign.length,
                lines: 2,
            };
        }
        return { html: pre + run(groups), eff: eff, lines: 1 };
    }

    // Shrink one line's type to fit the row, and only that line. The row height
    // is untouched - this is the per-line font adjustment the layout already
    // allows for, never a change to the row pitch or the number of lines.
    //
    // A doubled line's type is NOT a guess: two rows of glyphs must tile the row's
    // content box exactly, so the scale is measured from the geometry the layout
    // just published. rowH - 2*rowPad is the box; two lines at LCD_LINE_FACTOR
    // leading each want 2 * font * factor, so the factor that fits is
    // box / (2 * font * factor). Falling back to a fixed fraction keeps a line
    // readable on a glass too short for the pair.
    function progTwoLineScale(rowH) {
        const box = rowH - 2 * LCD_ROW_PAD;
        if (box <= 0 || lcdActual.font <= 0) return 0.5;
        const fit = box / (2 * lcdActual.font * LCD_LINE_FACTOR);
        return Math.max(0.34, Math.min(0.9, fit));
    }

    function stackValHtml(val, level) {
        const line = stackLine(val);
        let style = '';
        // The class and the inline size are ONE decision, and only programmer
        // lines can need it - the scientific formatter already reduces significant
        // digits to the row's budget, so a scientific line never carries a size.
        //
        // A doubled line (64-bit binary) must carry the shrink: two rows of bits
        // at full type cannot fit one row, and the digits are exact, so the type
        // is what gives. That height scale is the STARTING point and nothing
        // more: pinch-to-zoom down to a few stack lines makes the row type big
        // enough that the pair then runs off the RIGHT of the glass, so the same
        // budget a single line is measured against applies to the pair as well -
        // the smaller of the two scales wins, and the digits stay whole.
        // A single line shrinks by however much it overflows.
        const doubled = line.lines === 2;
        let scale = doubled ? progTwoLineScale(lcdActual.rowH) : 1;
        if (line.eff > LCD_FIT_CHARS && LCD_FIT_CHARS > 0)
            scale = Math.min(scale, LCD_FIT_CHARS / line.eff);
        if ((doubled || scale < 1) && scale > 0) {
            style = ` style="font-size:calc(var(--lcd-font) * ${scale.toFixed(3)})"`;
        }
        // The orange highlight marks the level-0 row ONLY while it holds the
        // result of a calculation. A value typed or recalled sits on level 0 too,
        // and highlighting that would make the lamp say "just computed" when
        // nothing was computed - so lastCalc gates it, exactly as it always has.
        const cls = 'stack-val' +
                    (level === 0 && lastCalc ? ' stack-0-val' : '') +
                    (doubled ? ' stack-2line' : '');
        return `<span class="${cls}"${style}>${line.html}</span>`;
    }

    function updateDisplay() {
        // Render Stack with Position Numbers aligned to bottom
        let html = '';
        const stackSize = stack.length;

	for (let i = stackSize - 1; i >= 0; i--) {
	    const val = stack[i];
            const level = stackSize - i - 1; 
	    // data-level drives the deep-copy tap on the label (the copy listener
	    // resolves it against the live stack, so re-renders can never go stale).
	    html += `<div class="stack-item"><span class="stack-pos copy-rail" data-level="${level}">${level}:</span>` +
                stackValHtml(val, level) + '</div>';
        }
        stackDisplay.innerHTML = html;
        
        // Render Current Input with cursor position indicator and pending negative sign.
        // In the bit-flip bed the line is not text at all: it is the grid of
        // tappable bit cells, and the caret/overflow machinery stands down.
        hostRoot().classList.toggle('bitflip', bitFlipActive());
        paintEntryRail();
        paintBitLamp();
        if (bitFlipActive()) {
            entryText.innerHTML = bitGridHtml();
        } else {
            // Cursor is an empty span drawn by CSS (#caret), measured by
            // keepCursorInView().
            const minus = (pendingNegative && currentInput === "") ? '-' : '';
            if (cmdOn()) {
                // CMD paints the sentinel-marked built-ins italic and hides the
                // prefix itself. The cursor is placed by splitting the line at
                // cursorPos, so a built-in straddling the caret still renders
                // whole (the caret span sits between the two halves).
                entryText.innerHTML = escHtml(minus) + cmdEntryHtml(0, cursorPos) +
                                      '<span id="caret"></span>' + cmdEntryHtml(cursorPos);
            } else {
                const beforeCursor = currentInput.substring(0, cursorPos);
                const afterCursor = currentInput.substring(cursorPos);
                entryText.innerHTML = escHtml(minus + beforeCursor) +
                                      '<span id="caret"></span>' + escHtml(afterCursor);
            }
        }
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
        // The bit grid fits the window by construction: no caret, no panning,
        // no chips - just park the window at its start.
        if (bitFlipActive()) {
            entryView.scrollLeft = 0;
            updateOvf();
            return;
        }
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
        // A non-Decimal heap object (a script code block, array, dict, quote)
        // has no stored numeric form: it copies and reads as its type label.
        if (v && v.__heapObj) return Eng.fmtDisplay(v, true);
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

    // A persisted numeric value's form, tag and all. storedText carries the number
    // but drops the user type a value was stamped with (the __ut the display and
    // the kernel's word rules read), so a stamped value would come back from a
    // restart as a plain number and lose its identity. valueText wraps a tagged
    // value as {v: <text>, ut: <code>}; an untagged value stays a bare string, so
    // old blobs (all strings) and untagged entries read exactly as before. The code
    // is the in-code word user type (Eng.wordTypeDecode's domain); 0/absent means
    // untyped. Shared by the stack and the registers - both persist stamped values
    // and both must bring the tag back.
    function valueText(v) {
        const text = storedText(v);
        const ut = (v && v.__ut) ? v.__ut : 0;
        return ut ? { v: text, ut: ut } : text;
    }
    // Parse a persisted entry back into a Decimal, carrying its tag when it has one.
    // A bare string is a plain number; an object is {v, ut}. Returns {dec, ut} or
    // null when the value will not parse or is NaN (the caller refuses it).
    function decimalFromEntry(entry) {
        let text, ut = 0;
        if (entry && typeof entry === 'object') {
            text = entry.v; ut = entry.ut || 0;
        } else {
            text = entry;
        }
        let dec;
        try { dec = new Decimal(text); } catch (e) { return null; }
        if (dec.isNaN()) return null;
        return { dec: dec, ut: ut };
    }
    // A stack entry's persisted form (see valueText).
    function stackEntryText(v) { return valueText(v); }
    // Push one persisted stack entry back, restoring its tag when it carries one.
    // The stack is heap-backed, so the tag lives on the heap slot: push the number,
    // then stamp the value just pushed (the top heap slot) so the display AND the
    // kernel's word rules both see it. Returns true on a successful push, false on
    // a value that will not parse (the caller breaks).
    function pushStackEntry(entry) {
        const parsed = decimalFromEntry(entry);
        if (!parsed) return false;
        stack.push(parsed.dec);
        if (parsed.ut && window.PalHost && window.PalHost.stampTopType) {
            window.PalHost.stampTopType(parsed.ut);
        }
        return true;
    }
    // A register's persisted form (see valueText). Registers hold the Decimal
    // directly (not a heap slot), so the tag rides on the Decimal itself.
    function regEntryText(v) { return valueText(v); }
    // Restore one persisted register entry under key k, tag and all. The register
    // holds the Decimal directly, so the tag is set on the Decimal before regSet -
    // the display reads it off the Decimal (fmtDisplay), and registers never reach
    // the kernel's word rules (scripts see the stack, not the register bank), so no
    // heap slot is involved. Returns true when a value was stored, false when the
    // entry would not parse (the caller skips it).
    function restoreRegEntry(k, entry) {
        const parsed = decimalFromEntry(entry);
        if (!parsed) return false;
        if (parsed.ut) {
            try {
                Object.defineProperty(parsed.dec, '__ut', {
                    value: parsed.ut, enumerable: false, configurable: true, writable: true,
                });
            } catch (e) { /* a frozen Decimal: the tag is simply absent */ }
        }
        Eng.regSet(k, parsed.dec);
        return true;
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
        // The programmer bed's line is a word literal: a recalled value enters
        // as the live base's pattern - the same grammar the bit grid, the base
        // ring and ENTER all read. Decimal text would be refused by the word
        // bases (and invisible to the grid), so '255' recalled under BIN would
        // silently vanish from the line.
        currentInput = (progOn() && v instanceof Decimal && v.isFinite())
            ? progEntryText(v) : recallText(v);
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
            // The bit grid owns the surface in flip mode: a press there is a
            // bit tap (its own listener), never a pan, a hold-paste or a caret
            // placement - there is no text under the finger.
            if (bitFlipActive()) return;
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
            if (e.pointerId !== pid || bitFlipActive()) return;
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
            if (e.pointerId === pid && !bitFlipActive()) {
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
            if (bitFlipActive()) return;       // the grid fits: nothing to pan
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

    // --- the bit-flip taps ----------------------------------------------------
    // While the bed is in flip mode the entry window is a grid of bit cells.
    // A cell takes the press shade on pointerdown (the copy rail's idiom: the
    // shade follows the finger, the action rides the click, so a press taken
    // back never flips) and the click flips that one bit. The pan/hold machine
    // above stands down in this mode, so the surface has no other gesture.
    (function attachBitTaps() {
        if (!entryView) return;
        entryView.addEventListener('pointerdown', (e) => {
            if (!bitFlipActive()) return;
            const cell = e.target.closest ? e.target.closest('.bit-cell') : null;
            if (!cell) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            cell.classList.add('pressed');
        });
        // Bound to the HOST window so the shade still lifts in the pop-out.
        const lift = () => {
            hostAll('.bit-cell.pressed').forEach(c => c.classList.remove('pressed'));
        };
        hostWindow().addEventListener('pointerup', lift);
        hostWindow().addEventListener('pointercancel', lift);
        entryView.addEventListener('click', (e) => {
            if (!bitFlipActive()) return;
            const cell = e.target.closest ? e.target.closest('.bit-cell') : null;
            if (!cell) return;
            e.preventDefault();
            const i = parseInt(cell.dataset.bit, 10);
            if (Number.isFinite(i)) flipBit(i);
        });
    })();

    // --- the copy rail -------------------------------------------------------
    // Tap the rail at the left of the stack rows (or the entry line) to copy a
    // value to the clipboard at full stored precision. While the bit grid is
    // live the entry rail wears the base name instead of '>>' (the grid dropped
    // its own 0b annotation - see bitGridHtml): the gutter names the view, and
    // the rail's copy still copies the whole value.
    const entryCopyBtn = hostId('entry-copy');

    function paintEntryRail() {
        if (!entryCopyBtn) return;
        const flip = bitFlipActive();
        entryCopyBtn.textContent = flip ? '0b' : '>>';
        entryCopyBtn.setAttribute('aria-label', flip
            ? 'Binary bit grid: copy the whole word'
            : 'Copy the whole number in the edit line');
        entryCopyBtn.classList.toggle('rail-base', flip);
    }

    function entryCopyText() {
        // The sentinel is editing furniture: a copy never carries it. The
        // clipboard holds plain text, so a paste back in re-adds the prefix by
        // looking each word up in the built-in vocabulary (pasteIntoEntry).
        if (currentInput !== '') return Eng.cmdStripSentinel(currentInput);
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

    // The CMD paste alphabet: everything the CMD tokenizer accepts, kept
    // verbatim (the tokenizer judges the line at run). The hidden sentinel is
    // stripped on the way in and re-added token by token below, so a clipboard
    // that already carries one (copied from another PocketRPN line, say) never
    // double-prefixes.
    const CMD_PASTE_SYMS = '{}[]@#"\\';
    function sanitizeCmdClipboardText(raw) {
        // A pasted program may span lines: CRLF and lone CR normalise to the
        // line's own newline (one structure, not two), and the newline itself
        // survives the character gate - it is the program's structure, exactly
        // like the comment marks beside it.
        let s = String(raw).replace(/\r\n?/g, '\n').replace(new RegExp(
            '[^0-9a-zA-Z.eE+\\u2212\\u00D7\\u00F7^%_ ,\\t\\n' + CMD_PASTE_SYMS + ']', 'g'), '');
        // Any sentinel that rode in from another line is furniture: drop it.
        return s.split('\uE000').join('');
    }

    // Re-add the hidden sentinel to every BUILT-IN word in a plain CMD line, so
    // a pasted line edits with the same atomicity a typed one has. Tokenized
    // first: a word only earns the prefix when the tokenizer reads it as a
    // built-in, so a user's label pastes as plain text and edits character-wise.
    function cmdReprefix(text) {
        const r = Eng.cmdTokenize(text);
        if (!r.ok) return text;               // unreadable: keep it verbatim
        // Walk the tokens back-to-front so the source offsets stay valid while
        // prefixes are spliced in.
        let out = text;
        for (let k = r.toks.length - 1; k >= 0; k--) {
            const t = r.toks[k];
            const word = (t.kind === 'verb' || t.kind === 'fn1' || t.kind === 'fn2' ||
                          t.kind === 'bit' || t.kind === 'mode') ? t.name : null;
            if (word && Eng.cmdIsBuiltin(word) && out[t.pos - 1] !== Eng.CMD_SENTINEL) {
                out = out.slice(0, t.pos) + Eng.CMD_SENTINEL + out.slice(t.pos);
            }
        }
        return out;
    }

    // Paste into the entry line. `raw` is the text when the caller already has
    // it; otherwise read the clipboard ourselves. A rejected read suggests
    // Ctrl-V.
    function pasteIntoEntry(raw) {
        const finish = (v) => {
            // Sanitize before committing anything, so an unusable clipboard
            // never pushes the entry onto the stack.
            if (cmdOn()) {
                // CMD paste splices at the cursor like typing; the built-in
                // words earn their sentinel back so they stay atomic.
                const cText = sanitizeCmdClipboardText(v == null ? '' : v);
                if (cText === '') { flashErr(); return; }
                const rep = cmdReprefix(cText);
                const before = currentInput.slice(0, cursorPos);
                const needSpace = before !== '' && !/\s$/.test(before);
                currentInput = before + (needSpace ? ' ' : '') + rep + currentInput.slice(cursorPos);
                cursorPos += (needSpace ? 1 : 0) + rep.length;
                updateDisplay();
                return;
            }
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
        // THE DOT KEY, DISPATCHED FIRST. Its job depends on the latch and the
        // bed, and every branch below would otherwise need its own copy of the
        // rule: Fn+'.' is the BIT GRID's door in every base of the programmer
        // bed (it opens AND closes the grid - the cap reads '0b' under Fn to
        // say so); unlatched, the dot is a character and only the IP view has
        // one (the octet separator). Everywhere else an unlatched dot is inert -
        // the key is dimmed there, so this is the belt for the hardware '.'
        // key, which has no dimming of its own.
        if (num === '.') {
            if (fnMode && progOn()) {
                // The grid is the pending WORD's bit view - a bed feature for
                // an entry line that holds a word. Under CMD the entry line is
                // the program, and there is no word to lay out: the door
                // stands down (the refusal names why, the way every pressed
                // key that does nothing says so).
                if (cmdOn()) { refuse('Bit grid is RPN-side'); return; }
                toggleBitFlip(); return;
            }
            if (bitFlipActive()) return;          // the grid is up: inert
            if (progOn()) {
                if (prefs.progBase !== 'ip') return;   // a word has no point
                appendIpDot();
                return;
            }
            // else: the scientific bed's decimal point - fall through.
        }
        // The bit grid owns 0 and 1 while it is live AND the cursor is parked
        // OVER A DIGIT (a cell selected): the digit is that cell's VALUE (set,
        // not typed), which is the grid's whole promise. Parked with nothing
        // selected, the grid has no cell to set and no literal to type into -
        // 0 and 1 are refused (dimmed by digitOkForBase), exactly as backspace
        // is. Every other digit (2-9, the hex letters) is dimmed and inert in
        // the grid - a bit has two values - so it never reaches here as a set;
        // the pad's own dimming is the report.
        if (bitFlipActive()) {
            if (num === '0' || num === '1') {
                if (bitSel !== null && bitSetDigit(String(num))) return;
                return;   // parked with no cell selected: 0/1 are inert
            }
            return;       // 2-9 and the hex letters: dimmed and inert
        }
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
            // In the programmer bed the base ring spells the line's new
            // numeric tokens: an out-of-base digit is inert (the pad's own
            // dimming said so), and the first digit of a token carries the
            // base's prefix - 0x, 0o or 0b - which belongs to the token: it
            // is inserted with the digit and removed with it (cmdBackspace
            // glues the pair). The line is never re-spelled: a token typed
            // under one base keeps its prefix when the ring moves, so a macro
            // can mix bases the way any language's source does.
            if (progOn()) {
                if (!digitOkForBase(char)) return;
                const pre = CMD_BASE_PREFIX[prefs.progBase] || '';
                if (pre && !cmdInNumToken()) {
                    currentInput = currentInput.slice(0, cursorPos) + pre +
                                   currentInput.slice(cursorPos);
                    cursorPos += pre.length;
                }
            }
            // A built-in is one unit and the caret never rests inside it: a
            // digit typed while the caret is STRICTLY inside a unit lands OUTSIDE
            // it, snapped to the unit's nearer edge - never wedged between the
            // word and its delimiter (the old "sin3" trap). The unit's edges are
            // free ground, and free text (a number, a user word) takes the digit
            // in place, character by character.
            const at = cmdUnitBoundary(cursorPos);
            currentInput = currentInput.slice(0, at) + char + currentInput.slice(at);
            cursorPos = at + char.length;
            updateDisplay();
            return;
        }
        // Programmer mode: the pad types the live base's digits and nothing
        // else, and the dot and the exponent have no meaning in a word. A digit
        // the base cannot show is inert - the pad's own dimming already told you,
        // so there is nothing to report.
        if (progOn()) {
            // The dot key's dispatch happens at the top of appendNum (before
            // the mode branches): Fn+'.' toggles the bit grid, an unlatched dot
            // types the IP view's octet separator, and everywhere else it is
            // inert - so nothing dot-shaped reaches this branch.
            if (!digitOkForBase(String(num))) return;
            // THE RANGE GATE. The programmer path is self-contained (it does its
            // own insert and repaint) so the gate can snapshot the line, apply
            // the digit, and refuse with ERR - restoring the line exactly - when
            // the word this edit produced does not fit the live width and
            // signedness. This is the defined behaviour for "a digit that exceeds
            // the word", in EVERY base, signed or unsigned: the word is the word,
            // the base only changes its spelling. 8-bit signed accepts up to 127
            // (and down to -128); any digit that would carry the line past it -
            // typed at the end, or with the cursor up against an existing digit -
            // flashes ERR and is refused.
            const snapIn = currentInput, snapCur = cursorPos, snapNeg = pendingNegative;
            // A lone "0" is replaced by the next digit, so the line reads "5",
            // not "05" (the scientific bed's leading-zero rule, same here).
            if (currentInput === "0") currentInput = "";
            currentInput = currentInput.substring(0, cursorPos) + num + currentInput.substring(cursorPos);
            cursorPos += num.length;
            // A pending minus lands as a '-' in front of the first digit.
            if (pendingNegative && !currentInput.startsWith('-')) {
                currentInput = "-" + currentInput;
                cursorPos++;
            }
            pendingNegative = false;
            const candidate = parseEntryText(currentInput);
            if (candidate === null || !Eng.progFits(candidate)) {
                currentInput = snapIn; cursorPos = snapCur; pendingNegative = snapNeg;
                flashErr();
                return;
            }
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

        // Apply a pending minus when real digits arrive. A hex digit counts as a
        // digit here too, or ± would silently strand itself in front of a word.
        if (pendingNegative && (progOn() ? /[0-9A-F]/i : /^[0-9.]/).test(char)) {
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
    let commitNoMark = false;      // true while commitForOp drives handleEnter

    // Drop-in replacement for `if (currentInput !== "") handleEnter();`.
    // A lone "-" counts as EMPTY (a sign in progress, not an entry).
    //
    // The commit does NOT mark the undo step itself. Every caller is immediately
    // followed by an operation that runs inside runRefused and marks the step -
    // runOp for the engine operations, an explicit markUndo for the register
    // verbs - and that mark covers the commit AND the operation together. Marking
    // here too would file two entries for one press (`5 +` would roll back the
    // push and the add as separate steps). handleEnter marks on its own for the
    // bare ENTER key; commitNoMark suppresses that mark for this commit-before-
    // an-operation route, where the operation owns the mark.
    function commitForOp() {
        if (currentInput === "" || currentInput === "-") return false;
        commitNoMark = true;
        try { handleEnter(); } finally { commitNoMark = false; }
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
        // AC resets the machine; the snapshot history of the old stack would be
        // time travel, not undo.
        Eng.clearUndoLog();
        algExitSelection();
        updateUndoDim();   // the logs just emptied: re-dim the faces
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
        // The whole RPN edit is ONE undo step: a pending entry commits first (a
        // push), then X is pulled into the line (a pop). Two stack moves, but one
        // press and one intent - so one mark around both, the way commitForOp +
        // an operation is one step. The markUndo snapshots BEFORE the commit, so
        // undoing the edit restores the machine to before both moves. commitNoMark
        // keeps handleEnter's own inner mark from filing a second entry; it is set
        // only around handleEnter, never around the markUndo (which must mark).
        // An empty stack with nothing pending is a no-op and files nothing.
        const doEdit = () => {
            if (currentInput !== "") {
                commitNoMark = true;
                try { handleEnter(); } finally { commitNoMark = false; }
            }
            if (stack.length > 0) recallToEntry(stack.pop());
        };
        if (currentInput !== "" || stack.length > 0) markUndo(doEdit);
        else doEdit();
    }

    /* --- keypad operations -------------------------------------------------
       Every stack-changing key: commit the entry line, run the engine
       operation, repaint (updateDisplay also saves the session). A refusal
       leaves the stack unchanged and lights ERR. */

    /** Run one engine operation and repaint; a refusal reports itself first. */
    function runOp(op) {
        // Undo marking. A snapshot is taken before the operation and filed as an
        // undo step only if the stack actually moved - the engine's comparison,
        // not a guess. A refusal restores the stack (the total-operation
        // contract), a mover given too few levels is a silent no-op, and a mode
        // verb touches neither the stack nor Lst X, so none of them leave an
        // entry behind. Recording suspended (a self-test run, or a user-function
        // body marking itself as one step at its own frame) files nothing.
        const before = Eng.snapshotsSuspended() ? null : Eng.snapshotNow();
        let r;
        try {
            r = op();
        } catch (e) {
            // The operation threw instead of reporting a refusal - a kernel body
            // that left the stack in a shape the machine cannot carry, say. The
            // machine's contract is a refusal, never a propagating exception:
            // roll the stack back to where the operation found it and light ERR.
            if (before !== null) Eng.restoreSnapshot(before);
            refuse('Error - operation rolled back');
            updateDisplay();
            updateAnnunciators();
            updateUndoDim();
            return { ok: false, error: 'operation rolled back' };
        }
        if (r.ok && before !== null && Eng.snapshotsDiffer(before, Eng.snapshotNow()))
            Eng.pushSnapshot(before);
        // Engine operations report refusal as a returned value; refuse() lights
        // ERR and arms the entry-line undo via flashErr().
        if (!r.ok) refuse(r.error);
        // The repaint carries the run's result. A run can leave a slot the glass
        // cannot render (a kernel marker whose heap lookup comes back empty);
        // that is a refusal too - roll the stack back and light ERR rather than
        // let the throw escape the key handler and freeze the machine.
        try {
            updateDisplay();
            // The OVF lamp reads the engine's wrap flag, which only an operation
            // sets or clears - so the strip repaints with the operation.
            updateAnnunciators();
        } catch (e) {
            if (before !== null) Eng.restoreSnapshot(before);
            refuse('Display error - operation rolled back');
            updateDisplay();
        }
        // A mark just filed (or the log is unchanged) - keep the undo/redo
        // dimming honest without paying for a full key repaint here.
        updateUndoDim();
        return r;
    }

    // --- undo / redo --------------------------------------------------------
    // markUndo: the same "mark the step" discipline runOp applies to engine
    // operations, for the interactive actions that move the stack WITHOUT going
    // through runOp - the ENTER push, edit's pull, the register verbs, the armed
    // STO pick. Snapshot before, run, and file the snapshot only if the stack
    // actually moved (the engine's comparison), so a refusal or a silent no-op
    // leaves no entry. Recording suspended (a self-test run, a user-function
    // body) files nothing.
    function markUndo(fn) {
        // commitNoMark suppresses the mark for the commit-before-an-operation
        // route (commitForOp): the operation that follows owns the combined mark,
        // so the commit push here must not file one of its own.
        if (commitNoMark) return fn();
        const before = Eng.snapshotsSuspended() ? null : Eng.snapshotNow();
        const r = fn();
        // snapshotsDiffer compares with .eq(), which a slot the display cannot
        // render (undefined, a bare marker index) takes down with it. The mark
        // is bookkeeping: a comparison failure must not throw out of the run,
        // so it reads as "the stack moved" - the snapshot is filed, the run's
        // own result stands.
        let moved = false;
        try { moved = before !== null && Eng.snapshotsDiffer(before, Eng.snapshotNow()); }
        catch (e) { moved = before !== null; }
        if (moved) Eng.pushSnapshot(before);
        return r;
    }

    // Repaint the glass with the throw caught: a run that left the stack in a
    // shape updateDisplay cannot render (a kernel marker whose heap lookup
    // comes back empty reaches fmtDisplay as undefined) lights ERR instead of
    // throwing out of the key handler - the machine's contract is a refusal,
    // never a frozen display. The stack itself is NOT touched here; the run's
    // own rollback owns the state. A repaint that fails a second time on the
    // rolled-back state is the machine's own problem and is left to throw.
    function safeRepaint() {
        try {
            updateDisplay();
            updateAnnunciators();
        } catch (e) {
            refuse('Display error - line rolled back');
            updateDisplay();
        }
    }

    // The Edit key's Fn faces. These step the stack-snapshot timeline; they are
    // NOT runOp operations, so they file no new mark - undo rides the existing
    // history (pushing the state it left onto the redo log) and never clears the
    // log it is walking. A refusal (nothing to undo / redo) lights ERR exactly
    // like any other refused press. The entry line is untouched either way: it
    // is typing in progress, not machine state.
    function handleUndo() {
        const r = Eng.undo();
        if (!r.ok) { refuse(r.error); return; }
        updateDisplay();
        updateButtonStates();   // the logs moved: refresh the undo/redo dimming
        updateAnnunciators();
    }
    function handleRedo() {
        const r = Eng.redo();
        if (!r.ok) { refuse(r.error); return; }
        updateDisplay();
        updateButtonStates();
        updateAnnunciators();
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
        // Programmer mode: the line is an integer literal in the live base, so it
        // is parsed as one and pushed whole - no exponent trimming, no point. The
        // range gate is the same one the digit keys use: a line the live word
        // cannot hold (only reachable by toggling signedness under it, or by a
        // paste) is refused with ERR and the line is LEFT for the user to fix,
        // rather than silently vanishing.
        if (progOn()) {
            const word = parseEntryText(currentInput);
            if (word === null || !Eng.progFits(word)) {
                flashErr();
                updateDisplay();
                return;
            }
            currentInput = ''; cursorPos = 0;
            lastCalc = true;
            // The push is a stack move like any other: mark it so undo can roll
            // it back. A word that will not fit never reaches here (the range
            // gate above returned), so the mark is always a real level. The bare
            // ENTER key marks; commitForOp's commitNoMark suppresses this because
            // the operation that follows owns the combined mark (markUndo honours it).
            markUndo(() => { try { Eng.push(word); } finally { lastCalc = false; } });
            // The user-type carousel's "Typed" state: stamp the value just pushed
            // with the bed's word type (base + signed + width), so it reads in
            // that view however the bed is later cycled. DEC stamps as decimal
            // too. The stamp belongs to the stored value; the Override state
            // leaves entry un-stamped (it is a display lens, not an entry rule).
            if (STAMP_MODES[stampMode] === 'T') {
                const code = Eng.wordTypeEncode(prefs.progBits, prefs.progSigned, prefs.progBase);
                if (code > 0 && window.PalHost && window.PalHost.stampTopType) {
                    window.PalHost.stampTopType(code);
                }
            }
            updateDisplay();
            return;
        }
        const entry = currentInput.replace(/^(-?)e[+-]/, '$1').replace(/e[+-]?$/i, '');
        markUndo(() => { if (!Eng.enter(entry).ok) pendingNegative = false; });
        currentInput = ''; cursorPos = 0;
        updateDisplay();
    }

    function handleOp(operator) {
        if (algOn()) { algInsertOp(operator); return; }   // infix token, no commit
        // CMD: the line speaks the dialect's vocabulary, and power is '**' -
        // the registered name of this very handler (bridge: '**' ->
        // binaryOp('^')). The xʸ key files '**', not the '^' glyph the ALG
        // line uses; '^' itself is not a script operator.
        if (cmdOn()) { cmdInsertToken(operator === '^' ? '**' : (ALG_OP_GLYPH[operator] || operator)); return; }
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
    // a CMD line, so it runs through the engine's ufnRunBody - atomic on the
    // stack, and inside a mode frame: the body's w/set_* changes live and die
    // with the call, exactly as they do for a CMD-name or ALG-name call.
    function runStoredBody(body) {
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.ufnRunBody(body)); } finally { lastCalc = false; }
            // A body can leave a slot the glass cannot render (a kernel marker
            // whose heap lookup comes back empty): a repaint that throws here
            // must not take the call with it - the engine's own rollback owns
            // the stack, and a second failure is the machine's own, not the
            // run's.
            try { syncWordState(); } catch (e) { /* ERR already lit */ }
            safeRepaint();
        });
    }
    // --- the mode verbs and the word-state sync ----------------------------
    // The Functions menu's route for the mode verbs (w0..w64, set_signed,
    // set_unsigned, set_deg, set_rad): operations with no key face that set
    // the machine's state. CMD files the bare token into the line - a mode
    // change belongs to the program being written - and RPN and ALG run it at
    // once, since neither has a line that could carry it as a token. RPN
    // commits a pending entry first, like every other operation; ALG leaves
    // the expression buffer alone.
    function runModeVerb(name) {
        if (cmdOn()) { cmdExitSelection(); cmdInsertToken(name); return; }
        if (!algOn()) commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.modeVerb(name)); } finally { lastCalc = false; }
            syncWordState();
        });
    }

    // A CMD line or a macro can move the word state (w8, set_unsigned, ...).
    // The engine owns it; the prefs are the bed's mirror of it - the width
    // cap, the signedness cap, the lamps and the next launch all read the
    // mirror. Pull the engine's choice back after anything that ran a line:
    // a cap showing the old width is a lie the next press corrects.
    function syncWordState() {
        const st = Eng.progState();
        let changed = false;
        if (st.bits !== prefs.progBits) { prefs.progBits = st.bits; changed = true; }
        if (st.signed !== prefs.progSigned) { prefs.progSigned = st.signed; changed = true; }
        if (!changed) return;
        savePrefs();
        // A grid selection is a bit index into the live word: narrowing the
        // word out from under it parks the cursor, the cycle's own rule.
        if (bitSel !== null && bitSel >= prefs.progBits) bitSel = null;
        updateButtonStates();
        updateAnnunciators();
        updateDisplay();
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
    // The % family: '%' is the remainder of pos 1 over pos 0 (entry order -
    // "7 3 %" is 1), the same operation in every mode: RPN runs it on the
    // stack, ALG and CMD file the '%' operator, whose evaluator runs the
    // engine's one definition, func2('mod'). The Inv face is null - reserved
    // (divmod/invmod are candidates) - so the key carries the normal face
    // with no red glow. %Δ inserts the pctChg( call as before.
    function handlePercent() {
        if (algOn() || cmdOn()) {
            algExitSelection();
            currentInput = currentInput.slice(0, cursorPos) + '%' + currentInput.slice(cursorPos);
            cursorPos++;
            updateDisplay();
            return;
        }
        mover(() => Eng.func2('mod'));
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
        // The stored body is plain text: the sentinel is editing furniture and
        // never rides into a saved function (the runner strips it too, so a
        // stored body runs the same whether it was typed or pasted).
        const line = Eng.cmdStripSentinel(currentInput).trim();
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
            // SSTO consumes Y and the number - a stack move, so it is marked. The
            // register write itself is NOT rolled back by undo (registers are
            // durable); undo restores the stack the store consumed.
            markUndo(() => {
                Eng.regSet(n, stack[stack.length - 2]);           // Y is the value
                stack.length -= 2;                                // consume both
            });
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
            // SCLR consumes the number - a stack move, so it is marked. The
            // register clear is not rolled back by undo.
            markUndo(() => {
                stack.pop();                         // the number is consumed either way
                Eng.regSet(n, null);                 // clearing an empty one succeeds
            });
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
            // SRCL replaces X with the register's value - a stack move, so it is
            // marked. The register read is not rolled back by undo.
            markUndo(() => { stack[stack.length - 1] = v; });   // consume the number, push the value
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
    // --- Export / Import (backup) -------------------------------------------
    // Every export is one JSON envelope - app, format version, kind, created,
    // data - so a single Import door serves every kind: the header says what
    // the payload is. Values travel in the session blob's own text forms and
    // import through the same validation the boot path uses.
    const BACKUP_APP = 'pocketrpn';
    const BACKUP_FORMAT = 1;
    const BACKUP_KINDS = ['all', 'state', 'settings', 'functions', 'function'];
    const BACKUP_KIND_LABEL = {
        all: 'All', state: 'State', settings: 'Settings', functions: 'User functions',
        function: 'One function',
    };
    const BACKUP_BLURB = {
        all: 'the whole machine: every preference, the stack, last X, the registers, both history rings, the user functions and the entry line as it stands',
        state: 'the machine as it stands: the stack, last X, the registers, both history rings, the angle mode and the entry line - not the settings, not the user functions',
        settings: 'every preference: display digits, notation thresholds, the screen, key feedback and the stored-settings flags',
        functions: 'the named user functions - each name, body and description - as stored',
        function: 'a single named user function - its name, body and description - as stored',
    };

    // The JSON an export screen currently shows: Copy and Save hand out
    // exactly what the LCD displays, never a rebuild with a fresh stamp.
    let backupOut = null;
    // The function a single-function export screen is showing (kind 'function').
    let backupUfnName = null;
    // The parsed payload waiting on the import confirm screen.
    let backupPending = null;
    let backupErrMsg = '';

    function backupDataFor(kind, fnName) {
        const s = window.__selftest.state();
        if (kind === 'all') return s;
        if (kind === 'function') {
            const body = Eng.ufnGet(fnName);
            return { ufuncs: [[fnName, body === null ? '' : body, Eng.ufnDescGet(fnName)]] };
        }
        if (kind === 'state') return {
            stack: s.stack, lastX: s.lastX, regs: s.regs, xregs: s.xregs,
            angle: s.angle, currentInput: s.currentInput, cursorPos: s.cursorPos,
            pendingNegative: s.pendingNegative,
            algHistory: s.algHistory, cmdHistory: s.cmdHistory,
        };
        if (kind === 'settings') return { prefs: s.prefs };
        return { ufuncs: s.ufuncs };
    }

    function backupTextFor(kind, fnName) {
        return JSON.stringify({
            app: BACKUP_APP, format: BACKUP_FORMAT, kind: kind,
            created: new Date().toISOString(), data: backupDataFor(kind, fnName),
        }, null, 1);
    }

    function backupPage(kind, fnName) {
        const text = backupTextFor(kind, fnName);
        backupOut = { kind: kind, text: text, fnName: fnName || null };
        const label = kind === 'function' && fnName
            ? 'Function \u2014 ' + escHtml(fnName) : BACKUP_KIND_LABEL[kind];
        return '<p><b>Export \u2014 ' + label + '</b> \u2014 ' +
               BACKUP_BLURB[kind] + '.</p>' +
               '<pre class="menu-json">' + escHtml(text) + '</pre>' +
               '<div class="menu-json-bar">' +
               '<span class="menu-act" onclick="backupCopy()">Copy</span>' +
               '<span class="menu-act" onclick="backupSave()">Save file</span></div>' +
               '<div class="menu-hint">Copy puts the JSON on the clipboard; Save writes it to a .txt file - JSON inside, .json without Android filing it out of the picker\u2019s view. Import reads either back.</div>';
    }

    function backupCopy() {
        if (!backupOut) return;
        copyToClipboard(backupOut.text).then(ok =>
            ok ? flashLamp('ann-cpy', 1200) : refuse('Clipboard blocked'));
    }

    function backupSave() {
        if (!backupOut) return;
        try {
            // Text, not application/json: Android's picker indexes text
            // downloads into its recents view, and blob downloads filed as
            // JSON do not - the export would be real but invisible there.
            const blob = new Blob([backupOut.text], { type: 'text/plain' });
            const a = hostDoc().createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'pocketrpn-' + backupOut.kind +
                         (backupOut.fnName ? '-' + backupOut.fnName : '') + '-' +
                         new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '') + '.txt';
            hostDoc().body.appendChild(a);
            a.click();
            setTimeout(() => {
                URL.revokeObjectURL(a.href);
                if (a.parentNode) a.parentNode.removeChild(a);
            }, 0);
            flashLamp('ann-cpy', 1200);
        } catch (e) { refuse('Save blocked'); }
    }

    // ---- Import ---------------------------------------------------------
    // The envelope's header is the whole routing table: app, format version
    // and kind are checked here; the payload itself is validated field by
    // field at apply time, refuse-the-bad-item-keep-the-rest like the boot.
    function backupParse(text) {
        let o;
        try { o = JSON.parse(text); } catch (e) { return { err: 'Not valid JSON' }; }
        if (!o || typeof o !== 'object' || Array.isArray(o) || o.app !== BACKUP_APP)
            return { err: 'Not a PocketRPN export' };
        if (typeof o.format !== 'number' || o.format < 1 || o.format > BACKUP_FORMAT)
            return { err: 'Unsupported format version: ' + String(o.format) };
        if (BACKUP_KINDS.indexOf(o.kind) < 0)
            return { err: 'Unrecognized export kind: ' + String(o.kind) };
        if (!o.data || typeof o.data !== 'object' || Array.isArray(o.data))
            return { err: 'The export carries no data' };
        if (o.kind === 'settings' && (!o.data.prefs || typeof o.data.prefs !== 'object'))
            return { err: 'The Settings section is missing' };
        if (o.kind === 'functions' && !Array.isArray(o.data.ufuncs))
            return { err: 'The User functions section is missing' };
        if (o.kind === 'function') {
            // A single-function file carries exactly one pair, and every field
            // of it is checked here: there is nothing else in the file to fall
            // back on, so a bad field is a refused file, not a skipped item.
            if (!Array.isArray(o.data.ufuncs) || o.data.ufuncs.length !== 1)
                return { err: 'A one-function export carries exactly one function' };
            const pair = o.data.ufuncs[0];
            if (!Array.isArray(pair) || pair.length < 2 || pair.length > 3)
                return { err: 'The function entry is malformed' };
            if (typeof pair[0] !== 'string' || !Eng.ufnNameOk(pair[0]))
                return { err: 'The function carries no usable name' };
            if (typeof pair[1] !== 'string' || pair[1] === '')
                return { err: 'The function carries no body' };
            if (pair.length === 3 && typeof pair[2] !== 'string')
                return { err: 'The function carries a malformed description' };
            // A name the machine itself speaks is a hard refusal (the FSTO
            // rule); a name another user function holds is an overwrite, and
            // the import confirm asks before it replaces.
            if (Eng.ufnGet(pair[0]) === null && Eng.ufnNameTaken(pair[0]))
                return { err: pair[0] + ' is a name the machine speaks' };
        }
        return { kind: o.kind, data: o.data,
                 created: typeof o.created === 'string' ? o.created : '' };
    }

    function backupImportPage() {
        return '<p>Bring in an export from <b>Menu &rsaquo; Export</b>: choose the saved ' +
               'export file, or paste the export text from the clipboard. The instrument ' +
               'reads the payload\u2019s own header to tell what it carries - everything, ' +
               'the machine state, the settings, or the user functions - and names it on ' +
               'the next screen. Nothing changes until that screen is confirmed.</p>' +
               '<div class="menu-json-bar">' +
               '<span class="menu-act" onclick="backupPickFile()">Choose file&hellip;</span>' +
               '<span class="menu-act" onclick="backupPasteImport()">Paste clipboard</span></div>';
    }

    function backupPickFile() {
        const doc = hostDoc();
        const inp = doc.createElement('input');
        inp.type = 'file';
        // No accept filter on purpose: Android's picker matches the Recents
        // tab by MIME type, and exported files are not indexed as
        // application/json there, so a filter empties the tab. Any file can
        // be chosen; the header check in backupParse refuses wrong ones.
        inp.style.display = 'none';
        inp.addEventListener('change', () => {
            const f = inp.files && inp.files[0];
            if (f) {
                const rd = new FileReader();
                rd.onload = () => backupImportText(String(rd.result || ''));
                rd.onerror = () => backupImportFail('The file could not be read');
                rd.readAsText(f);
            }
            if (inp.parentNode) inp.parentNode.removeChild(inp);
        });
        doc.body.appendChild(inp);
        inp.click();
    }

    function backupPasteImport() {
        if (!navigator.clipboard || !navigator.clipboard.readText) {
            refuse('Clipboard unavailable');
            return;
        }
        navigator.clipboard.readText().then(
            (t) => backupImportText(t || ''),
            () => refuse('Clipboard blocked'));
    }

    function backupImportText(text) {
        const p = backupParse(text);
        if (p.err) { backupImportFail(p.err); return; }
        backupPending = p;
        menuInspect = false;
        // A one-function file whose name is already a user function's goes
        // through the overwrite confirm first - it names the collision and the
        // stored function before the armed OK may replace it.
        menuPath = (p.kind === 'function' &&
                    Eng.ufnGet(p.data.ufuncs[0][0]) !== null)
            ? ['im_fnover'] : ['im_confirm'];
        menuSel = 0;
        renderMenu();
    }

    function backupImportFail(msg) {
        backupPending = null;
        backupErrMsg = msg;
        menuInspect = false;
        menuPath = ['im_err'];
        menuSel = 0;
        renderMenu();
    }

    // The collision gate for a one-function import: the name is another
    // user function's, so the confirm names what stands there - body and
    // description - before the armed OK may replace it. Same idiom as the
    // FSTO write-back's overwrite confirm.
    function backupFnOverText() {
        if (!backupPending) return 'Nothing to import.';
        const pair = backupPending.data.ufuncs[0];
        const name = pair[0];
        const body = Eng.ufnGet(name) || '';
        const desc = Eng.ufnDescGet(name);
        return '**' + escHtml(name) + '** already names a function on this device.' +
               (body === '' ? '' : '<br>Its body: ' + escHtml(fnPreview(body))) +
               (desc !== '' ? '<br>Its description: ' + escHtml(desc) : '') +
               '<br><br>The file\u2019s copy - name, body and description - replaces it.' +
               '<br>Every other function is untouched.';
    }

    function backupErrPage() {
        return '<p><b>Import refused.</b></p><p>' + escHtml(backupErrMsg) +
               '.</p><p>Nothing was changed.</p>';
    }

    // The confirm screen names the payload before it lands - how much of each
    // part it carries - so a wrong file is caught by reading, not by aftermath.
    function backupConfirmText() {
        if (!backupPending) return 'Nothing to import.';
        const d = backupPending.data;
        const n = (v) => (Array.isArray(v) ? v.length : 0);
        const regs = (Array.isArray(d.regs)
            ? d.regs.filter(v => v !== null && v !== undefined).length : 0) + n(d.xregs);
        let what;
        if (backupPending.kind === 'all') {
            what = '**Everything** - every preference, the stack (' + n(d.stack) +
                   ' values), the registers (' + regs + '), both history rings (' +
                   (n(d.algHistory) + n(d.cmdHistory)) + ' entries), the user functions (' +
                   n(d.ufuncs) + ') and the entry line.';
        } else if (backupPending.kind === 'state') {
            what = '**The machine state** - the stack (' + n(d.stack) + ' values), last X, ' +
                   'the registers (' + regs + '), both history rings, the angle mode and the ' +
                   'entry line. The settings and the user functions are not touched.';
        } else if (backupPending.kind === 'settings') {
            what = '**The settings** - every preference, replacing what this device stores.';
        } else if (backupPending.kind === 'function') {
            const pair = backupPending.data.ufuncs[0];
            what = '**One user function** - **' + escHtml(pair[0]) + '**' +
                   (pair.length === 3 && pair[2] ? ', with its description' : '') +
                   '. It joins the store; no other function is touched.';
        } else {
            what = '**The user functions** - ' + n(d.ufuncs) +
                   ' named functions, replacing the current store.';
        }
        const when = backupPending.created
            ? ' Exported ' + backupPending.created.slice(0, 16).replace('T', ' ') + ' UTC.'
            : '';
        return what + when + ' Import replaces this data on the device and cannot be undone.';
    }

    // The armed OK's action: apply the pending payload, then persist. Each
    // part goes through the validation the boot path uses.
    function backupApplyPending() {
        const p = backupPending;
        if (!p) return;
        backupPending = null;
        if (p.kind === 'all') {
            window.__selftest.restore(p.data);
            applyPrefs();
            savePrefs();
            saveSession();
        } else if (p.kind === 'state') {
            backupApplyState(p.data);
        } else if (p.kind === 'settings') {
            prefs = clampPrefs(Object.assign({}, PREFS_DEFAULTS, p.data.prefs));
            applyPrefs();
            savePrefs();
        } else if (p.kind === 'function') {
            // One function in, one name written - every other function on the
            // device is untouched, a collision already confirmed on the glass.
            const pair = p.data.ufuncs[0];
            Eng.ufnSet(pair[0], pair[1],
                (pair.length === 3 && typeof pair[2] === 'string') ? pair[2] : '');
            saveSession();
        } else {
            Eng.clearUserFns();
            for (const pair of p.data.ufuncs) {
                if (!Array.isArray(pair) || (pair.length !== 2 && pair.length !== 3)) continue;
                const name = pair[0];
                if (typeof name !== 'string' || !Eng.ufnNameOk(name)) continue;
                if (Eng.ufnNameTaken(name)) continue;
                if (typeof pair[1] !== 'string' || pair[1] === '') continue;
                Eng.ufnSet(name, pair[1],
                    (pair.length === 3 && typeof pair[2] === 'string') ? pair[2] : '');
            }
            saveSession();
        }
    }

    function backupApplyState(d) {
        if (d.angle === 'deg' || d.angle === 'rad') Eng.setAngleMode(d.angle);
        Eng.clearStack();
        Eng.setLastX(null);
        if (Array.isArray(d.stack))
            for (const v of d.stack) {
                if (!pushStackEntry(v)) break;
            }
        if (d.lastX !== null && d.lastX !== undefined) {
            try { Eng.setLastX(new Decimal(d.lastX)); } catch (e) { }
        }
        Eng.clearEveryRegister();
        if (Array.isArray(d.regs))
            for (let i = 0; i < Eng.KEYED_REGISTERS && i < d.regs.length; i++) {
                if (d.regs[i] === null || d.regs[i] === undefined) continue;
                restoreRegEntry(i, d.regs[i]);
            }
        if (Array.isArray(d.xregs))
            for (const kv of d.xregs) {
                if (!Array.isArray(kv) || kv.length < 2) continue;
                const k = Number(kv[0]);
                if (!Number.isSafeInteger(k)) continue;
                restoreRegEntry(k, kv[1]);
            }
        algHistory = ringFromStored(d.algHistory, ALG_HISTORY_MAX);
        cmdHistory = ringFromStored(d.cmdHistory, CMD_HISTORY_MAX);
        algHistIdx = 0; algSelecting = false; algFresh = null;
        cmdHistIdx = 0; cmdSelecting = false; cmdFresh = null;
        currentInput = typeof d.currentInput === 'string' ? d.currentInput : '';
        cursorPos = Number.isFinite(d.cursorPos)
            ? Math.max(0, Math.min(currentInput.length, d.cursorPos)) : currentInput.length;
        pendingNegative = !!d.pendingNegative;
        updateDegRadBtnState();
        syncCursorLabels();
        paintRegTags();
        updateAnnunciators();
        updateDisplay();
        saveSession();
    }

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

    // In-menu documentation: the copy behind the Menu's own screens - the
    // settings hints and the ? pages of the constants and functions libraries
    // - lives in docs.js as RPN_DOC_ENTRIES, keyed by the MENU_TREE ids below.
    // DE(group, id) reads a prefs hint; DE(group, id, field) reads one field
    // of a constants/functions entry. A missing entry reads as an empty string,
    // never a crash; tools/docs-test.js checks both directions so an entry and
    // its screen cannot drift apart.
    const DOC_ENTRIES = (typeof RPN_DOC_ENTRIES !== 'undefined' && RPN_DOC_ENTRIES) || {};
    function DE(group, id, field) {
        const e = DOC_ENTRIES[group] && DOC_ENTRIES[group][id];
        if (!e) return '';
        return field === undefined ? e : (e[field] || '');
    }

    // Menu tree. Screens are either a list (items -> id) or a page whose copy
    // is named by doc: (see docs.js); nesting is arbitrary. Value-bearing list
    // rows ([label, id, valueFn]) render the live value right-aligned.
    // Editor screens carry type/get/set/min/max/hint; the setters own their
    // cross-field invariants. The hint and ?-page copy itself is read from
    // docs.js through DE() - see above.
    const MENU_TREE = {
        main: { title: 'Menu', items: [
            ['About', 'about'],
            ['Mode', 'm_mode', () => prefs.calcMode === 'prog' ? 'Programmer' : 'Scientific'],
            ['Preferences', 'prefs'],
            ['Constants\u2026', 'constants'],
            ['Functions\u2026', 'functions'],
            ['Registers\u2026', 'registers'],
            ['Export\u2026', 'ex_main'],
            ['Import\u2026', 'im_main'],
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
        // The catalog's front door. Every category shows when it has rows
        // left after the reachability filter; a category with nothing to show
        // (Logic & Bits on the Programmer bed, say) does not get a row to
        // dead-end into. User Functions is never filtered - it is the user's
        // own shelf, not the machine's.
        functions: { title: 'Functions',
            get items() {
                const rows = [];
                for (const [id, label] of FN_GROUP_LIST)
                    if (MENU_TREE[id].items.length) rows.push([label, id]);
                rows.push(['User Functions', 'uf_list']);
                return rows;
            } },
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
                       `<span class="menu-q" title="Export ${escHtml(name)}" ` +
                       `onclick="ufnExport(event, '${escHtml(name)}')">\u2191</span>` +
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
                   // The edit seed: the stored name when editing, the
                   // overwrite target when the field is walked back to from
                   // the overwrite confirm (the typed name survives the
                   // detour), empty for new work. The buffer reseeds on
                   // every entry (menuTextFor dies on Back), so a walk-back
                   // to the field never greets with a stale half-typed name.
                   get seed() {
                       if (ufnEditName !== null) return ufnEditName;
                       return ufnOverwriteName !== null ? ufnOverwriteName : '';
                   },
                   // The hint is static text on purpose: it passes through
                   // the markdown renderer, and the body preview would be
                   // user text rendered as markdown (an underscore pair in
                   // a stored line would italicize). The body is visible in
                   // User Functions after the commit.
                   get hint() {
                       return 'a letter or an underscore first, then letters, digits and underscores';
                   },
                   // The character gate: identifier shape, position-aware.
                   // pos is the insertion point the caret marks (default: the
                   // end) - the first-character rule reads the text before
                   // the caret, so inserting at 0 still obeys it.
                   charOk(ch, cur, pos) {
                       if (cur.length >= 20) return false;
                       if (!/^[A-Za-z0-9_]$/.test(ch)) return false;
                       return (pos === undefined ? cur.length : pos) > 0 || /[A-Za-z_]/.test(ch);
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
                       // The edit visit: its own name stays; any other name
                       // is judged as a new one - an existing function's name
                       // refuses here too, because confirming it would MOVE
                       // the function onto the other's slot and silently lose
                       // it (the write-back visit below is the only route
                       // onto an existing slot).
                       if (ufnEditName !== null) {
                           if (s === ufnEditName) return true;
                           if (Eng.ufnNameTaken(s)) {
                               refuse('Name "' + s + '" is already spoken');
                               return false;
                           }
                           return true;
                       }
                       // A creation visit: an EXISTING USER FUNCTION's name is
                       // a slot to write back into, not a refusal - the commit
                       // routes to the overwrite confirmation. A name the
                       // machine itself speaks still refuses hard: a user
                       // function never shadows a built-in.
                       if (Eng.ufnGet(s) !== null) return true;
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
                       // The write-back visit: the name is an existing user
                       // function's, so the overwrite confirmation stands
                       // between the field and the description.
                       if (ufnEditName === null && Eng.ufnGet(s) !== null) {
                           ufnOverwriteName = s;
                           menuTextFor = null;
                           ufnCase = false; ufnFn = false;
                           menuPath.push('uf_over');
                           menuSel = 0;
                           renderMenu();
                           return;
                       }
                       ufnOverwriteName = null;
                       menuTextFor = null;                      // fresh buffer for the description
                       ufnCase = false; ufnFn = false;          // the alpha page is local to each field
                       menuPath.push('uf_desc');
                       menuSel = 0;
                       renderMenu();
                   },
        },
        // The overwrite confirmation: the write-back visit's gate. The name
        // field offered an existing user function's name; the confirm names
        // the slot, previews the stored body and description, and asks twice
        // - the import confirm's own idiom - before the line may replace the
        // body. A cont screen: the armed OK REPLACES this screen in the path
        // with the description field (ufnOverCommit), so Back from the
        // description walks on to the name field with the name reseeded,
        // never to a spent confirmation, and there is no done notice - the
        // visit is not over until the description commits.
        uf_over: { type: 'confirm', title: 'Overwrite',
                   arm: 'OK to overwrite', armAgain: 'OK again to overwrite',
                   cont: true,
                   get text() {
                       const body = Eng.ufnGet(ufnOverwriteName) || '';
                       const desc = Eng.ufnDescGet(ufnOverwriteName);
                       return '**' + escHtml(ufnOverwriteName) + '** already names a function.'
                           + (body === '' ? '' : ' Its body: ' + escHtml(fnPreview(body)))
                           + (desc !== '' ? '<br>Its description: ' + escHtml(desc) : '')
                           + '<br><br>OK again files the line in this slot, replacing the body.'
                           + '<br>The description field opens with the current text - OK there preserves it.';
                   },
                   action: () => ufnOverCommit() },
        // The description screen: the second field of both flows. Optional -
        // an empty commit files the function with no description. ENTER is
        // the space key where the field takes one (menuTextEnter's rule), so
        // an empty field's ENTER commits - the skip - and a started
        // description's ENTER spaces; Fn+ENTER and the hardware Enter always
        // commit. The page shows it the way a built-in's shows its def.
        uf_desc: { type: 'text', title: 'Description',
                   // The seed: the stored description when editing, the
                   // stored description of the slot being written back into
                   // on a write-back visit (so a bare commit PRESERVES it),
                   // and empty for new work.
                   get seed() {
                       if (ufnEditName !== null) return Eng.ufnDescGet(ufnEditName);
                       if (ufnOverwriteName !== null) return Eng.ufnDescGet(ufnOverwriteName);
                       return '';
                   },
                   // This field takes spaces, so its ENTER cap wears SPACE
                   // for the whole visit (ENTER under the alpha Fn latch,
                   // the commit). Declared here as data, NOT probed from the
                   // buffer: a cap that flipped with the field's contents or
                   // the caret is a face that can go stale against the edit.
                   takesSpace: true,
                   get hint() {
                       return 'optional - what the function does. ENTER adds a space; Fn+SUBMIT is done';
                   },
                   // The character gate: printable ASCII up to the cap; a
                   // space only mid-description, so an empty field's ENTER
                   // is the commit (the skip) rather than a leading space.
                   // pos is the insertion point the caret marks (default:
                   // the end) - a space refuses where the caret sits at 0.
                   charOk(ch, cur, pos) {
                       if (cur.length >= 80) return false;
                       if (ch === ' ') return (pos === undefined ? cur.length : pos) > 0;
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
                       if (ufnOverwriteName !== null) {
                           // Write-back: the captured line replaces the stored
                           // body in the confirmed slot; the description above
                           // carries the stored text forward (an edited one
                           // replaces it, a cleared one clears it on purpose).
                           // The store's change hook re-binds the script dict
                           // exactly as any FSTO does, so the new body is
                           // callable at once.
                           const body = ufnPendingBody;
                           if (body === null || body === '') { flashErr(); return; }
                           Eng.ufnSet(ufnOverwriteName, body, desc);
                       } else if (ufnEditName !== null) {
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
                       ufnOverwriteName = null;
                       menuTextFor = null;
                       menuPath = ['functions', 'uf_list'];
                       menuSel = 0;
                       renderMenu();
                   },
        },
        // The category screens. Each is the base rows that were always the
        // menu's own (no key wears them, so nothing hides) followed by the
        // catalog's generated rows for that category - filtered by what the
        // current bed's keypad already reaches (see fnRowsVisible). The base
        // rows live in the FN_*_BASE consts below MENU_TREE; the generated
        // rows ride FN_EXTRA, built from FN_CATALOG at load.
        f_math: { title: 'Math',
            get items() { return fnRowsVisible(FN_MATH_BASE.concat(FN_EXTRA.f_math)); } },
        f_trig: { title: 'Trigonometry',
            get items() { return fnRowsVisible(FN_TRIG_BASE.concat(FN_EXTRA.f_trig)); } },
        f_ints: { title: 'Integers',
            get items() { return fnRowsVisible(FN_INTS_BASE.concat(FN_EXTRA.f_ints)); } },
        f_logic: { title: 'Logic & Bits',
            get items() { return fnRowsVisible(FN_EXTRA.f_logic); } },
        f_modes: { title: 'Modes',
            get items() { return fnRowsVisible(FN_EXTRA.f_modes); } },
        // Type 'fn' rows never render a screen of their own either: menuOk
        // intercepts them, closes the menu, and runs apply() - the same path
        // a key press takes (commit, refuse, repaint). 'sig' is the signature
        // the row shows and the description page opens with; 'def' makes the
        // row explainable, exactly as it does for a constant.
        f_abs: { type: 'fn', title: 'Absolute value (|x|)', sym: '|x|', sig: 'abs(x)',
                 apply: () => calcFunc('abs'),
                 def: DE('fns', 'f_abs', 'def'),
                 src: DE('fns', 'f_abs', 'src') },
        f_sign: { type: 'fn', title: 'Sign (sign x)', sym: 'sgn', sig: 'sign(x)',
                  apply: () => calcFunc('sign'),
                  def: DE('fns', 'f_sign', 'def'),
                  src: DE('fns', 'f_sign', 'src') },
        f_trunc: { type: 'fn', title: 'Integer part (int x)', sym: 'INT', sig: 'int(x)',
                   apply: () => calcFunc('int'),
                   def: DE('fns', 'f_trunc', 'def'),
                   src: DE('fns', 'f_trunc', 'src') },
        f_frac: { type: 'fn', title: 'Fractional part (f/x)', sym: 'f/x', sig: 'frac(x)',
                  apply: () => calcFunc('frac'),
                  def: DE('fns', 'f_frac', 'def'),
                  src: DE('fns', 'f_frac', 'src') },
        f_round: { type: 'fn', title: 'Round (round x)', sym: 'RND', sig: 'round(x)',
                   apply: () => calcFunc('round'),
                   def: DE('fns', 'f_round', 'def'),
                   src: DE('fns', 'f_round', 'src') },
        f_floor: { type: 'fn', title: 'Floor', sym: '\u230Ax\u230B', sig: 'floor(x)',
                   apply: () => calcFunc('floor'),
                   def: DE('fns', 'f_floor', 'def'),
                   src: DE('fns', 'f_floor', 'src') },
        f_ceil: { type: 'fn', title: 'Ceiling', sym: '\u2308x\u2309', sig: 'ceil(x)',
                  apply: () => calcFunc('ceil'),
                  def: DE('fns', 'f_ceil', 'def'),
                   src: DE('fns', 'f_ceil', 'src') },
        f_hypot: { type: 'fn', title: 'Hypotenuse', sym: 'hypot', sig: 'hypot(x, y)',
                   apply: () => calcFunc2('hypot'),
                   def: DE('fns', 'f_hypot', 'def'),
                   src: DE('fns', 'f_hypot', 'src') },
        f_ran: { type: 'fn', title: 'Random (RAN#)', sym: 'RAN#', sig: 'RAN#',
                 apply: () => countedOp(Eng.ran),
                 def: DE('fns', 'f_ran', 'def'),
                 src: DE('fns', 'f_ran', 'src') },
        f_sec: { type: 'fn', title: 'Secant (sec x)', sym: 'sec', sig: 'sec(x)',
                 apply: () => calcFunc('sec'),
                 def: DE('fns', 'f_sec', 'def'),
                 src: DE('fns', 'f_sec', 'src') },
        f_csc: { type: 'fn', title: 'Cosecant (csc x)', sym: 'csc', sig: 'csc(x)',
                 apply: () => calcFunc('csc'),
                 def: DE('fns', 'f_csc', 'def'),
                 src: DE('fns', 'f_csc', 'src') },
        f_cot: { type: 'fn', title: 'Cotangent (cot x)', sym: 'cot', sig: 'cot(x)',
                 apply: () => calcFunc('cot'),
                 def: DE('fns', 'f_cot', 'def'),
                 src: DE('fns', 'f_cot', 'src') },
        f_atan2: { type: 'fn', title: 'Four-quadrant arctangent', sym: 'atan2', sig: 'atan2(y, x)',
                   apply: () => calcFunc2('atan2'),
                   def: DE('fns', 'f_atan2', 'def'),
                   src: DE('fns', 'f_atan2', 'src') },
        f_mod: { type: 'fn', title: 'Modulo', sym: 'mod', sig: 'mod(x, y)',
                 apply: () => calcFunc2('mod'),
                 def: DE('fns', 'f_mod', 'def'),
                 src: DE('fns', 'f_mod', 'src') },
        f_gcd: { type: 'fn', title: 'Greatest common divisor', sym: 'GCD', sig: 'gcd(x, y)',
                 apply: () => calcFunc2('gcd'),
                 def: DE('fns', 'f_gcd', 'def'),
                 src: DE('fns', 'f_gcd', 'src') },
        f_lcm: { type: 'fn', title: 'Least common multiple', sym: 'LCM', sig: 'lcm(x, y)',
                 apply: () => calcFunc2('lcm'),
                 def: DE('fns', 'f_lcm', 'def'),
                 src: DE('fns', 'f_lcm', 'src') },
        f_npr: { type: 'fn', title: 'Permutations (nPr)', sym: 'nPr', sig: 'nPr(n, r)',
                 apply: () => calcFunc2('npr'),
                 def: DE('fns', 'f_npr', 'def'),
                 src: DE('fns', 'f_npr', 'src') },
        f_ncr: { type: 'fn', title: 'Combinations (nCr)', sym: 'nCr', sig: 'nCr(n, r)',
                 apply: () => calcFunc2('ncr'),
                 def: DE('fns', 'f_ncr', 'def'),
                 src: DE('fns', 'f_ncr', 'src') },
        // 'const' rows never render a screen: menuOk intercepts them, inserts
        // value() into the entry line, and closes the menu. A row carrying
        // 'def' also gets a '?' opening its description page; a constant with
        // no def has no '?'.
        k_pi: { type: 'const', title: 'Pi (\u03C0)', sym: '\u03C0',
                value: () => Eng.constantText('pi'),
                def: DE('consts', 'k_pi', 'def'),
                unit: DE('consts', 'k_pi', 'unit'),
                src: DE('consts', 'k_pi', 'src') },
        k_e:  { type: 'const', title: 'Euler\u2019s number (e)', sym: 'e',
                value: () => Eng.constantText('e'),
                def: DE('consts', 'k_e', 'def'),
                unit: DE('consts', 'k_e', 'unit'),
                src: DE('consts', 'k_e', 'src') },
        k_tau: { type: 'const', title: 'Tau (\u03C4)', sym: '\u03C4',
                 value: () => Eng.constantText('tau'),
                 def: DE('consts', 'k_tau', 'def'),
                 unit: DE('consts', 'k_tau', 'unit'),
                 src: DE('consts', 'k_tau', 'src') },
        k_phi: { type: 'const', title: 'Golden ratio (\u03C6)', sym: '\u03C6',
                 value: () => Eng.constantText('phi'),
                 def: DE('consts', 'k_phi', 'def'),
                 unit: DE('consts', 'k_phi', 'unit'),
                 src: DE('consts', 'k_phi', 'src') },
        k_gamma: { type: 'const', title: 'Euler\u2013Mascheroni (\u03B3)', sym: '\u03B3',
                   value: () => Eng.constantText('gamma'),
                   def: DE('consts', 'k_gamma', 'def'),
                   unit: DE('consts', 'k_gamma', 'unit'),
                   src: DE('consts', 'k_gamma', 'src') },
        k_sqrt2: { type: 'const', title: 'Pythagoras\u2019 constant (\u221A2)', sym: '\u221A2',
                   value: () => Eng.constantText('sqrt2'),
                   def: DE('consts', 'k_sqrt2', 'def'),
                   unit: DE('consts', 'k_sqrt2', 'unit'),
                   src: DE('consts', 'k_sqrt2', 'src') },
        k_sqrt3: { type: 'const', title: 'Cube diagonal (\u221A3)', sym: '\u221A3',
                   value: () => Eng.constantText('sqrt3'),
                   def: DE('consts', 'k_sqrt3', 'def'),
                   unit: DE('consts', 'k_sqrt3', 'unit'),
                   src: DE('consts', 'k_sqrt3', 'src') },

        // ---- Physics & Mechanics -------------------------------------
        k_c: { type: 'const', title: 'Speed of light in vacuum (c)', sym: 'c',
               value: () => Eng.constantText('c_light'),
               def: DE('consts', 'k_c', 'def'),
               unit: DE('consts', 'k_c', 'unit'),
               src: DE('consts', 'k_c', 'src') },
        k_g: { type: 'const', title: 'Standard gravity (g)', sym: 'g',
               value: () => Eng.constantText('g_std'),
               def: DE('consts', 'k_g', 'def'),
               unit: DE('consts', 'k_g', 'unit'),
               src: DE('consts', 'k_g', 'src') },
        k_h: { type: 'const', title: 'Planck constant (h)', sym: 'h',
               value: () => Eng.constantText('h_planck'),
               def: DE('consts', 'k_h', 'def'),
               unit: DE('consts', 'k_h', 'unit'),
               src: DE('consts', 'k_h', 'src') },
        k_hbar: { type: 'const', title: 'Reduced Planck constant (\u0127)', sym: '\u0127',
                  value: () => Eng.constantText('hbar'),
                  def: DE('consts', 'k_hbar', 'def'),
                  unit: DE('consts', 'k_hbar', 'unit'),
                  src: DE('consts', 'k_hbar', 'src') },
        k_sigma: { type: 'const', title: 'Stefan\u2013Boltzmann constant (\u03C3)', sym: '\u03C3',
                   value: () => Eng.constantText('sigma_sb'),
                   def: DE('consts', 'k_sigma', 'def'),
                   unit: DE('consts', 'k_sigma', 'unit'),
                   src: DE('consts', 'k_sigma', 'src') },
        k_G: { type: 'const', title: 'Newtonian constant of gravitation (G)', sym: 'G',
               value: () => Eng.constantText('G_newton'),
               def: DE('consts', 'k_G', 'def'),
               unit: DE('consts', 'k_G', 'unit'),
               src: DE('consts', 'k_G', 'src') },
        k_me: { type: 'const', title: 'Electron mass (m\u2091)', sym: 'm\u2091',
                value: () => Eng.constantText('m_e'),
                def: DE('consts', 'k_me', 'def'),
                unit: DE('consts', 'k_me', 'unit'),
                src: DE('consts', 'k_me', 'src') },
        k_mp: { type: 'const', title: 'Proton mass (m\u209A)', sym: 'm\u209A',
                value: () => Eng.constantText('m_p'),
                def: DE('consts', 'k_mp', 'def'),
                unit: DE('consts', 'k_mp', 'unit'),
                src: DE('consts', 'k_mp', 'src') },

        // ---- Electromagnetism ----------------------------------------
        k_qe: { type: 'const', title: 'Elementary charge (q\u2091)', sym: 'q\u2091',
                value: () => Eng.constantText('q_e'),
                def: DE('consts', 'k_qe', 'def'),
                unit: DE('consts', 'k_qe', 'unit'),
                src: DE('consts', 'k_qe', 'src') },
        k_eps0: { type: 'const', title: 'Vacuum permittivity (\u03B5\u2080)', sym: '\u03B5\u2080',
                  value: () => Eng.constantText('eps0'),
                  def: DE('consts', 'k_eps0', 'def'),
                  unit: DE('consts', 'k_eps0', 'unit'),
                  src: DE('consts', 'k_eps0', 'src') },
        k_mu0: { type: 'const', title: 'Vacuum permeability (\u03BC\u2080)', sym: '\u03BC\u2080',
                 value: () => Eng.constantText('mu0'),
                 def: DE('consts', 'k_mu0', 'def'),
                 unit: DE('consts', 'k_mu0', 'unit'),
                 src: DE('consts', 'k_mu0', 'src') },
        k_z0: { type: 'const', title: 'Impedance of free space (Z\u2080)', sym: 'Z\u2080',
                value: () => Eng.constantText('z0'),
                def: DE('consts', 'k_z0', 'def'),
                unit: DE('consts', 'k_z0', 'unit'),
                src: DE('consts', 'k_z0', 'src') },
        k_alpha: { type: 'const', title: 'Fine-structure constant (\u03B1)', sym: '\u03B1',
                   value: () => Eng.constantText('alpha'),
                   def: DE('consts', 'k_alpha', 'def'),
                   unit: DE('consts', 'k_alpha', 'unit'),
                   src: DE('consts', 'k_alpha', 'src') },

        // ---- Chemistry -----------------------------------------------
        k_na: { type: 'const', title: 'Avogadro constant (N\u2090)', sym: 'N\u2090',
                value: () => Eng.constantText('na'),
                def: DE('consts', 'k_na', 'def'),
                unit: DE('consts', 'k_na', 'unit'),
                src: DE('consts', 'k_na', 'src') },
        k_kb: { type: 'const', title: 'Boltzmann constant (k)', sym: 'k',
                value: () => Eng.constantText('k_boltz'),
                def: DE('consts', 'k_kb', 'def'),
                unit: DE('consts', 'k_kb', 'unit'),
                src: DE('consts', 'k_kb', 'src') },
        k_rgas: { type: 'const', title: 'Molar gas constant (R)', sym: 'R',
                  value: () => Eng.constantText('r_gas'),
                  def: DE('consts', 'k_rgas', 'def'),
                  unit: DE('consts', 'k_rgas', 'unit'),
                  src: DE('consts', 'k_rgas', 'src') },
        k_fara: { type: 'const', title: 'Faraday constant (F)', sym: 'F',
                  value: () => Eng.constantText('f_faraday'),
                  def: DE('consts', 'k_fara', 'def'),
                  unit: DE('consts', 'k_fara', 'unit'),
                  src: DE('consts', 'k_fara', 'src') },
        k_vmolar: { type: 'const', title: 'Molar volume (0\u00B0C, 1 atm)', sym: 'V\u2098',
                    value: () => Eng.constantText('vmolar'),
                    def: DE('consts', 'k_vmolar', 'def'),
                    unit: DE('consts', 'k_vmolar', 'unit'),
                    src: DE('consts', 'k_vmolar', 'src') },
        k_uatm: { type: 'const', title: 'Atomic mass constant (u)', sym: 'u',
                  value: () => Eng.constantText('u_atom'),
                  def: DE('consts', 'k_uatm', 'def'),
                  unit: DE('consts', 'k_uatm', 'unit'),
                  src: DE('consts', 'k_uatm', 'src') },
        k_atm: { type: 'const', title: 'Standard atmosphere (atm)', sym: 'atm',
                 value: () => Eng.constantText('atm_pa'),
                 def: DE('consts', 'k_atm', 'def'),
                 unit: DE('consts', 'k_atm', 'unit'),
                 src: DE('consts', 'k_atm', 'src') },
        k_hp: { type: 'const', title: 'Horsepower, mechanical (W/hp)', sym: 'hp',
                value: () => Eng.constantText('hp_mech'),
                def: DE('consts', 'k_hp', 'def'),
                unit: DE('consts', 'k_hp', 'unit'),
                src: DE('consts', 'k_hp', 'src') },
        k_ps: { type: 'const', title: 'Horsepower, metric (W/PS)', sym: 'PS',
                value: () => Eng.constantText('ps_metric'),
                def: DE('consts', 'k_ps', 'def'),
                unit: DE('consts', 'k_ps', 'unit'),
                src: DE('consts', 'k_ps', 'src') },
        k_btu: { type: 'const', title: 'British thermal unit (J/Btu)', sym: 'Btu',
                 value: () => Eng.constantText('btu_it'),
                 def: DE('consts', 'k_btu', 'def'),
                 unit: DE('consts', 'k_btu', 'unit'),
                 src: DE('consts', 'k_btu', 'src') },
        k_cal: { type: 'const', title: 'Calorie (J/cal)', sym: 'cal',
                 value: () => Eng.constantText('cal_it'),
                 def: DE('consts', 'k_cal', 'def'),
                 unit: DE('consts', 'k_cal', 'unit'),
                 src: DE('consts', 'k_cal', 'src') },
        k_cpwater: { type: 'const', title: 'Specific heat of water (J/(kg\u00B7K))', sym: 'c\u209A',
                     value: () => Eng.constantText('cp_water'),
                     def: DE('consts', 'k_cpwater', 'def'),
                     unit: DE('consts', 'k_cpwater', 'unit'),
                     src: DE('consts', 'k_cpwater', 'src') },
        k_inch: { type: 'const', title: 'Inch (cm/in)', sym: 'in',
                  value: () => Eng.constantText('inch_cm'),
                  def: DE('consts', 'k_inch', 'def'),
                  unit: DE('consts', 'k_inch', 'unit'),
                  src: DE('consts', 'k_inch', 'src') },
        k_foot: { type: 'const', title: 'Foot (m/ft)', sym: 'ft',
                  value: () => Eng.constantText('foot_m'),
                  def: DE('consts', 'k_foot', 'def'),
                  unit: DE('consts', 'k_foot', 'unit'),
                  src: DE('consts', 'k_foot', 'src') },
        k_yard: { type: 'const', title: 'Yard (m/yd)', sym: 'yd',
                  value: () => Eng.constantText('yard_m'),
                  def: DE('consts', 'k_yard', 'def'),
                  unit: DE('consts', 'k_yard', 'unit'),
                  src: DE('consts', 'k_yard', 'src') },
        k_mile: { type: 'const', title: 'Mile (km/mi)', sym: 'mi',
                  value: () => Eng.constantText('mile_km'),
                  def: DE('consts', 'k_mile', 'def'),
                  unit: DE('consts', 'k_mile', 'unit'),
                  src: DE('consts', 'k_mile', 'src') },
        k_nmi: { type: 'const', title: 'Nautical mile (km/nmi)', sym: 'nmi',
                 value: () => Eng.constantText('nmi_km'),
                 def: DE('consts', 'k_nmi', 'def'),
                 unit: DE('consts', 'k_nmi', 'unit'),
                 src: DE('consts', 'k_nmi', 'src') },
        k_au: { type: 'const', title: 'Astronomical unit (km/au)', sym: 'au',
                value: () => Eng.constantText('au_km'),
                def: DE('consts', 'k_au', 'def'),
                unit: DE('consts', 'k_au', 'unit'),
                src: DE('consts', 'k_au', 'src') },
        k_ly: { type: 'const', title: 'Light-year (km/ly)', sym: 'ly',
                value: () => Eng.constantText('ly_km'),
                def: DE('consts', 'k_ly', 'def'),
                unit: DE('consts', 'k_ly', 'unit'),
                src: DE('consts', 'k_ly', 'src') },
        k_oz: { type: 'const', title: 'Ounce (g/oz)', sym: 'oz',
                value: () => Eng.constantText('oz_g'),
                def: DE('consts', 'k_oz', 'def'),
                unit: DE('consts', 'k_oz', 'unit'),
                src: DE('consts', 'k_oz', 'src') },
        k_lb: { type: 'const', title: 'Pound (kg/lb)', sym: 'lb',
                value: () => Eng.constantText('lb_kg'),
                def: DE('consts', 'k_lb', 'def'),
                unit: DE('consts', 'k_lb', 'unit'),
                src: DE('consts', 'k_lb', 'src') },
        k_tonus: { type: 'const', title: 'Short ton (t/ton)', sym: 'ton',
                   value: () => Eng.constantText('ton_us_t'),
                   def: DE('consts', 'k_tonus', 'def'),
                   unit: DE('consts', 'k_tonus', 'unit'),
                   src: DE('consts', 'k_tonus', 'src') },
        k_tonne: { type: 'const', title: 'Metric ton (kg/t)', sym: 't',
                   value: () => Eng.constantText('tonne_kg'),
                   def: DE('consts', 'k_tonne', 'def'),
                   unit: DE('consts', 'k_tonne', 'unit'),
                   src: DE('consts', 'k_tonne', 'src') },
        k_galus: { type: 'const', title: 'Gallon, US (L/gal)', sym: 'gal',
                   value: () => Eng.constantText('gal_us_L'),
                   def: DE('consts', 'k_galus', 'def'),
                   unit: DE('consts', 'k_galus', 'unit'),
                   src: DE('consts', 'k_galus', 'src') },
        k_galimp: { type: 'const', title: 'Gallon, imperial (L/gal)', sym: 'gal',
                    value: () => Eng.constantText('gal_imp_L'),
                    def: DE('consts', 'k_galimp', 'def'),
                    unit: DE('consts', 'k_galimp', 'unit'),
                    src: DE('consts', 'k_galimp', 'src') },
        k_acre: { type: 'const', title: 'Acre (ha/acre)', sym: 'acre',
                  value: () => Eng.constantText('acre_ha'),
                  def: DE('consts', 'k_acre', 'def'),
                  unit: DE('consts', 'k_acre', 'unit'),
                  src: DE('consts', 'k_acre', 'src') },
        k_bar: { type: 'const', title: 'Bar (kPa/bar)', sym: 'bar',
                 value: () => Eng.constantText('bar_kPa'),
                 def: DE('consts', 'k_bar', 'def'),
                 unit: DE('consts', 'k_bar', 'unit'),
                 src: DE('consts', 'k_bar', 'src') },
        k_psi: { type: 'const', title: 'PSI (kPa/psi)', sym: 'psi',
                 value: () => Eng.constantText('psi_kPa'),
                 def: DE('consts', 'k_psi', 'def'),
                 unit: DE('consts', 'k_psi', 'unit'),
                 src: DE('consts', 'k_psi', 'src') },
        k_kwh: { type: 'const', title: 'Kilowatt hour (MJ/kWh)', sym: 'kWh',
                 value: () => Eng.constantText('kwh_MJ'),
                 def: DE('consts', 'k_kwh', 'def'),
                 unit: DE('consts', 'k_kwh', 'unit'),
                 src: DE('consts', 'k_kwh', 'src') },
        k_mph: { type: 'const', title: 'Miles per hour ((km/h)/mph)', sym: 'mph',
                 value: () => Eng.constantText('mph_kmh'),
                 def: DE('consts', 'k_mph', 'def'),
                 unit: DE('consts', 'k_mph', 'unit'),
                 src: DE('consts', 'k_mph', 'src') },
        k_knot: { type: 'const', title: 'Knot ((km/h)/kn)', sym: 'kn',
                  value: () => Eng.constantText('knot_kmh'),
                  def: DE('consts', 'k_knot', 'def'),
                  unit: DE('consts', 'k_knot', 'unit'),
                  src: DE('consts', 'k_knot', 'src') },
        k_min: { type: 'const', title: 'Minute (min)', sym: 'min',
                 value: () => Eng.constantText('t_minute'),
                 def: DE('consts', 'k_min', 'def'),
                 unit: DE('consts', 'k_min', 'unit'),
                 src: DE('consts', 'k_min', 'src') },
        k_hour: { type: 'const', title: 'Hour (h)', sym: 'h',
                  value: () => Eng.constantText('t_hour'),
                  def: DE('consts', 'k_hour', 'def'),
                  unit: DE('consts', 'k_hour', 'unit'),
                  src: DE('consts', 'k_hour', 'src') },
        k_day: { type: 'const', title: 'Day (d)', sym: 'd',
                 value: () => Eng.constantText('t_day'),
                 def: DE('consts', 'k_day', 'def'),
                 unit: DE('consts', 'k_day', 'unit'),
                 src: DE('consts', 'k_day', 'src') },
        k_week: { type: 'const', title: 'Week (wk)', sym: 'wk',
                  value: () => Eng.constantText('t_week'),
                  def: DE('consts', 'k_week', 'def'),
                  unit: DE('consts', 'k_week', 'unit'),
                  src: DE('consts', 'k_week', 'src') },
        k_jyear: { type: 'const', title: 'Julian year (a)', sym: 'a',
                   value: () => Eng.constantText('t_jyear'),
                   def: DE('consts', 'k_jyear', 'def'),
                   unit: DE('consts', 'k_jyear', 'unit'),
                   src: DE('consts', 'k_jyear', 'src') },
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
        // ---- Export / Import ----------------------------------------------
        // Export writes one JSON envelope per kind; the screens are pages, so
        // the JSON itself is on the glass and Copy / Save hand out exactly it.
        // Import is a single door for every kind: it parses the envelope, reads
        // its kind, and the confirm screen names the payload before the armed
        // OK lands (see the backup section above).
        ex_main: { title: 'Export', items: [
            ['All \u2014 the whole machine',           'ex_all'],
            ['State \u2014 stack, registers, history', 'ex_state'],
            ['Settings \u2014 preferences',            'ex_settings'],
            ['User functions',                        'ex_fns'],
        ]},
        ex_all:      { title: 'Export \u2014 All',       page: () => backupPage('all') },
        ex_state:    { title: 'Export \u2014 State',     page: () => backupPage('state') },
        ex_settings: { title: 'Export \u2014 Settings',  page: () => backupPage('settings') },
        ex_fns:      { title: 'Export \u2014 Functions', page: () => backupPage('functions') },
        // Reached only from a User Functions row's export mark; the name rides
        // in backupUfnName, set by ufnExport before the push.
        ex_fn:       { title: 'Export \u2014 Function',
                       page: () => backupPage('function', backupUfnName) },
        im_main: { title: 'Import', page: () => backupImportPage() },
        im_confirm: { type: 'confirm', title: 'Import',
                      arm: 'OK to import', armAgain: 'OK again to import',
                      get text() { return backupConfirmText(); },
                      done: 'Import complete',
                      action: () => backupApplyPending() },
        // The one-function import's collision gate: shown in place of the
        // plain confirm when the file's name is already a user function's.
        im_fnover: { type: 'confirm', title: 'Import',
                     arm: 'OK to overwrite', armAgain: 'OK again to overwrite',
                     get text() { return backupFnOverText(); },
                     done: 'Import complete',
                     action: () => backupApplyPending() },
        im_err: { title: 'Import', page: () => backupErrPage() },
        prefs: { title: 'Preferences', items: [
            ['Display digits',  'p_disp',  () => String(prefs.displayDigits)],
            ['Internal digits', 'p_int',   () => String(prefs.internalDigits)],
            ['Large \u2192 sci at', 'p_scill', () => String(prefs.sciLargeAt)],
            ['Small \u2192 sci at', 'p_scis',  () => String(prefs.sciSmallZeros)],
            ['Edit zeros \u2192 sci', 'p_editz', () => prefs.editSciZeros ? String(prefs.editSciZeros) : 'Off'],
            ['Screen\u2026',      'screen'],
            ['Key feedback',    'p_haptic', () => hapticModeName(prefs.hapticMode)],
            ['Key shortcuts',   'p_kbdhints', () => prefs.kbdHints ? 'On' : 'Off'],
            ['2\u2019s complement', 'p_negform', () => prefs.progNegForm === 'twos' ? 'On' : 'Off'],
            ['Functions menu',  'p_fnmenu',  () => prefs.showAllFns ? 'All functions' : 'Hide reachable'],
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
        // The calculator's own mode, at the top of the menu where a mode switch
        // belongs. A toggle row like every other two-state setting: Scientific is
        // the home bed, Programmer is the integer-word bed. Switching repaints the
        // whole bed from the spec plus the mode's overlay, so nothing is stashed
        // and nothing leaks between the two.
        m_mode: { type: 'toggle', title: 'Calculator mode',
                  hint: DE('prefs', 'm_mode'),
                  labels: ['Scientific', 'Programmer'],
                  get: () => prefs.calcMode === 'prog',
                  set: v => { setCalcMode(v ? 'prog' : 'sci'); } },
        s_zoom: { type: 'toggle', title: 'Remember zoom',
                  hint: DE('prefs', 's_zoom'),
                  labels: ['Session only', 'Remember'],
                  get: () => prefs.rememberZoom, set: v => { prefs.rememberZoom = v; } },
        s_angle: { type: 'toggle', title: 'Remember angle',
                   hint: DE('prefs', 's_angle'),
                   labels: ['Always Deg', 'Remember'],
                   get: () => prefs.rememberAngle, set: v => { prefs.rememberAngle = v; } },
        s_notat: { type: 'toggle', title: 'Remember notation',
                   hint: DE('prefs', 's_notat'),
                   labels: ['Always Scientific', 'Remember'],
                   get: () => prefs.rememberNotation, set: v => { prefs.rememberNotation = v; } },
        // Sits with the other display-mode toggles: the fraction view is a mode
        // reached from the keypad (Fn + a cursor key), not data you typed.
        s_frac: { type: 'toggle', title: 'Remember fraction',
                  hint: DE('prefs', 's_frac'),
                  labels: ['Always Decimal', 'Remember'],
                  get: () => prefs.rememberFrac, set: v => { prefs.rememberFrac = v; } },
        s_entry: { type: 'toggle', title: 'Remember entry mode',
                   hint: DE('prefs', 's_entry'),
                   labels: ['Always RPN', 'Remember'],
                   get: () => prefs.rememberEntryMode, set: v => { prefs.rememberEntryMode = v; } },
        s_regs: { type: 'toggle', title: 'Remember registers',
                  hint: DE('prefs', 's_regs'),
                  labels: ['Empty at launch', 'Remember'],
                  get: () => prefs.rememberRegisters, set: v => { prefs.rememberRegisters = v; } },
        s_stack: { type: 'toggle', title: 'Remember stack',
                   hint: DE('prefs', 's_stack'),
                   labels: ['Empty at launch', 'Remember'],
                   get: () => prefs.rememberStack, set: v => { prefs.rememberStack = v; } },
        s_hist: { type: 'toggle', title: 'Remember history',
                  hint: DE('prefs', 's_hist'),
                  labels: ['Empty at launch', 'Remember'],
                  get: () => prefs.rememberHistory, set: v => { prefs.rememberHistory = v; } },
        s_fns: { type: 'toggle', title: 'Remember functions',
                 hint: DE('prefs', 's_fns'),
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
                  hint: DE('prefs', 'p_disp'),
                  min: 1, max: 30,
                  get: () => prefs.displayDigits,
                  set: v => { prefs.displayDigits = v;
                              if (prefs.internalDigits < v + 2)
                                  prefs.internalDigits = Math.min(64, v + 2); } },
        p_int: { type: 'num', title: 'Internal digits',
                 hint: DE('prefs', 'p_int'),
                 min: () => Math.min(prefs.displayDigits + 2, 64), max: 64,
                 get: () => prefs.internalDigits,
                 set: v => { prefs.internalDigits = v; } },
        // Five-detent choice screens. Same mechanism as a two-label toggle -
        // the scratch buffer is already an index into labels, and `values`
        // (present here, absent on booleans) maps indices back to stored
        // numbers. Level 3 is x1.00 on both axes: no filter at all, exactly
        // the pre-feature rendering, so an upgrade changes nobody's screen.
        p_bright: { type: 'toggle', title: 'LCD brightness',
                    hint: DE('prefs', 'p_bright'),
                    labels: ['1', '2', '3', '4', '5'], values: [1, 2, 3, 4, 5],
                    preview: v => setLcdTone(v, null),
                    get: () => prefs.lcdBright, set: v => { prefs.lcdBright = v; } },
        p_contrast: { type: 'toggle', title: 'LCD contrast',
                      hint: DE('prefs', 'p_contrast'),
                      labels: ['1', '2', '3', '4', '5'], values: [1, 2, 3, 4, 5],
                      preview: v => setLcdTone(null, v),
                      get: () => prefs.lcdContrast, set: v => { prefs.lcdContrast = v; } },
        // Stepped detents, not a numeric field: this calculator takes all input from
        // its own keypad and owns no text-entry dialog for settings, and a stepped
        // list cannot produce a degenerate value. Names are the familiar shape names
        // because 'ratio 1.750' means nothing to read off an LCD line.
        p_ratiop: { type: 'toggle', title: 'Glass shape',
                    hint: DE('prefs', 'p_ratiop'),
                    labels: LCD_RATIO_LABELS, values: LCD_RATIO_VALUES,
                    preview: v => previewLcdRatio(v, false),
                    get: () => prefs.lcdRatioPortrait,
                    set: v => { prefs.lcdRatioPortrait = v; relayoutNow(); ratioCommitted(); } },
        p_ratiol: { type: 'toggle', title: 'Shape (landscape)',
                    hint: DE('prefs', 'p_ratiol'),
                    labels: LCD_RATIO_WIDE_LABELS, values: LCD_RATIO_WIDE_VALUES,
                    preview: v => previewLcdRatio(v, true),
                    get: () => prefs.lcdRatioLandscape,
                    set: v => { prefs.lcdRatioLandscape = v; relayoutNow(); ratioCommitted(); } },
        p_haptic: { type: 'toggle', title: 'Key feedback',
                    hint: DE('prefs', 'p_haptic'),
                    labels: HAPTIC_MODE_LABELS, values: HAPTIC_MODES,
                    get: () => prefs.hapticMode, set: v => { prefs.hapticMode = v; } },
        p_kbdhints: { type: 'toggle', title: 'Key shortcuts',
                    hint: DE('prefs', 'p_kbdhints'),
                    labels: ['Off', 'On'],
                    get: () => prefs.kbdHints, set: v => { prefs.kbdHints = v; } },
        // How a negative word reads in a word base, as the machine's own
        // representation named: Off (the default) spells negatives the readable
        // way - magnitude with a minus; On shows the 2's-complement pattern the
        // word actually holds. The row sits in the bed-independent Preferences
        // tree, so the hint names the bed and the bases it governs. The entry
        // line always uses the magnitude - this row is the STACK's form.
        p_negform: { type: 'toggle', title: '2\u2019s complement',
                    hint: DE('prefs', 'p_negform'),
                    labels: ['Off', 'On'],
                    get: () => prefs.progNegForm === 'twos',
                    set: v => { prefs.progNegForm = v ? 'twos' : 'mag'; } },
        // The Functions menu's own filter. The catalog holds every named
        // function the machine speaks; the factory choice hides the rows the
        // bed you are on already reaches by key, so the menu answers the
        // question the other bed asks. Show all keeps every row, reachable or
        // not - for reading the catalog as a catalog.
        p_fnmenu: { type: 'toggle', title: 'Functions menu',
                    hint: DE('prefs', 'p_fnmenu'),
                    labels: ['Hide reachable', 'Show all'],
                    get: () => prefs.showAllFns,
                    set: v => { prefs.showAllFns = v; } },
        // No Notation or Fraction-view rows here: Sci/Eng (Fn on Deg/Rad)
        // and Fn + a cursor key already control both, with the lamps showing
        // the state. The prefs (engNotation, fracMode) are unchanged.
        p_scill: { type: 'num', title: 'Large \u2192 sci at',
                   hint: DE('prefs', 'p_scill'),
                   min: 1, max: 64,
                   get: () => prefs.sciLargeAt,
                   set: v => { prefs.sciLargeAt = v; } },
        p_scis: { type: 'num', title: 'Small \u2192 sci at',
                  hint: DE('prefs', 'p_scis'),
                  min: 0, max: 30,
                  get: () => prefs.sciSmallZeros,
                  set: v => { prefs.sciSmallZeros = v; } },
        p_editz: { type: 'num', title: 'Edit zeros \u2192 sci',
                   hint: DE('prefs', 'p_editz'),
                   min: 0, max: 60,
                   get: () => prefs.editSciZeros,
                   set: v => { prefs.editSciZeros = v; } },
        about: { title: 'About', doc: 'about',
                 // The install strip rides ABOVE the doc copy (see the About
                 // branch of renderMenu): above the fold on the short LCDs too,
                 // where the first heading would otherwise sit below it.
                 cta: true },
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
            ['The alpha bed (script)', 'h_alpha'],
            ['Keyboard shortcuts', 'h_keyboard'],
            ['Fraction view', 'h_frac'],
            ['Programmer bed', 'h_prog'],
            ['STO / RCL registers', 'h_sto'],
            ['Menu and settings', 'h_menu'],
            ['Backup: export & import', 'h_backup'],
            ['Constants library', 'h_consts'],
            ['Functions library', 'h_funcs'],
            ['Built-in self-test', 'h_selftest'],
        ]},

        // ---- 1. Navigating the display ----------------------------------
        h_navigate: { title: 'Navigating the display', doc: 'h_navigate' },

        // ---- Built-in self-test ------------------------------------------
        h_selftest: { title: 'Built-in self-test', doc: 'h_selftest' },

        // ---- The alpha bed (script keybed) --------------------------------
        h_alpha: { title: 'The alpha bed (script)', doc: 'h_alpha' },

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
        h_prog: { title: 'Programmer bed', doc: 'h_prog' },

        // ---- 6. STO / RCL registers --------------------------------------
        // Covers the Registers browser too: which key writes where, and what
        // each of the four ways to clear actually clears, is one story about
        // the same ten slots - told in two places it always goes stale.
        h_sto: { title: 'STO / RCL registers', doc: 'h_sto' },

        // ---- 7. Menu and settings ----------------------------------------
        h_menu: { title: 'Menu and settings', doc: 'h_menu' },
        h_backup: { title: 'Backup: export & import', doc: 'h_backup' },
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

    // The write-back confirm's action: the flow continues. The confirm is
    // REPLACED by the description field in the path (not stacked behind
    // it), the buffer reseeds for the field (menuTextFor dies), and the
    // description seeds from the stored text (uf_desc's seed reads
    // ufnOverwriteName) - a bare commit preserves it, an edited one
    // replaces it, and a cleared one clears it on purpose.
    function ufnOverCommit() {
        menuPath[menuPath.length - 1] = 'uf_desc';
        menuTextFor = null;
        ufnCase = false; ufnFn = false;
        menuSel = 0;
        renderMenu();
    }

    // ---- The Functions catalog ---------------------------------------------
    // Every named function the machine speaks, in one table: the row text,
    // the route that runs it, and the ? page. The category screens show the
    // base rows that were always the menu's own (no key wears them) plus the
    // generated rows for their category, filtered by what the current bed's
    // keypad already reaches - so Scientific sees the bit operations and
    // Programmer sees the trigonometric family, and the two can never
    // disagree with the faces (see fnReach below).
    //
    // Row shape: [name, kind, group, label, sym, sig]. kind is the
    // route: 'u' runs through calcFunc, 'b' through calcFunc2, 'bit' through
    // handleBitOp (the programmer bed's own runner, which files the token in
    // CMD), 'mode' through runModeVerb (the zero-argument state setters).
    // The ? page's def and src live in docs.js (RPN_DOC_ENTRIES.fns), under
    // the generated id 'f_' + name.
    const FN_MATH_BASE = [
        ['Absolute value (|x|)',  'f_abs',   () => 'abs(x)'],
        ['Sign (sign x)',         'f_sign',  () => 'sign(x)'],
        ['Integer part (int x)',  'f_trunc', () => 'int(x)'],
        ['Fractional part (f/x)', 'f_frac',  () => 'frac(x)'],
        ['Round (round x)',       'f_round', () => 'round(x)'],
        ['Floor',                 'f_floor', () => 'floor(x)'],
        ['Ceiling',               'f_ceil',  () => 'ceil(x)'],
        ['Hypotenuse',            'f_hypot', () => 'hypot(x, y)'],
        ['Random (RAN#)',         'f_ran',   () => 'RAN#'],
    ];
    const FN_TRIG_BASE = [
        // The reciprocal trig functions and the arctangent that knows
        // its quadrant - the trig the s/c/t keys and their faces stop
        // short of.
        ['Secant (sec x)',             'f_sec',   () => 'sec(x)'],
        ['Cosecant (csc x)',           'f_csc',   () => 'csc(x)'],
        ['Cotangent (cot x)',          'f_cot',   () => 'cot(x)'],
        ['Four-quadrant arctan',       'f_atan2', () => 'atan2(y, x)'],
    ];
    const FN_INTS_BASE = [
        // Whole-number territory: modulo, the Euclid pair, and the
        // combinatorics. Every row here refuses a non-whole operand
        // rather than truncating it into an answer.
        ['Modulo',                     'f_mod',  () => 'mod(x, y)'],
        ['Greatest common divisor',    'f_gcd',  () => 'gcd(x, y)'],
        ['Least common multiple',      'f_lcm',  () => 'lcm(x, y)'],
        ['Permutations (nPr)',         'f_npr',  () => 'nPr(n, r)'],
        ['Combinations (nCr)',         'f_ncr',  () => 'nCr(n, r)'],
    ];
    const FN_GROUP_LIST = [
        ['f_math',  'Math'],
        ['f_trig',  'Trigonometry'],
        ['f_ints',  'Integers'],
        ['f_logic', 'Logic & Bits'],
        ['f_modes', 'Modes'],
    ];

    const FN_CATALOG = [
        // ---- Math: the binary faces and the keyed scientific family. On
        // the Scientific bed every one of these wears a key face and hides;
        // on the Programmer bed - where those keys type hex digits and carry
        // the bit operations - they are the menu's.
        ['ln', 'u', 'f_math', 'Natural log (ln x)', 'ln', 'ln(x)'],
        ['log', 'u', 'f_math', 'Log base 10 (log x)', 'log', 'log(x)'],
        ['exp', 'u', 'f_math', 'e to the x (e\u02E3)', 'e\u02E3', 'exp(x)'],
        ['pow10', 'u', 'f_math', '10 to the x (10\u02E3)', '10\u02E3', 'pow10(x)'],
        ['log2', 'u', 'f_math', 'Log base 2 (log\u2082)', 'log\u2082', 'log2(x)'],
        ['pow2_base', 'u', 'f_math', '2 to the x (2\u02E3)', '2\u02E3', 'pow2_base(x)'],
        ['sqrt', 'u', 'f_math', 'Square root (\u221Ax)', '\u221Ax', 'sqrt(x)'],
        ['cbrt', 'u', 'f_math', 'Cube root (\u00B3\u221Ax)', '\u00B3\u221Ax', 'cbrt(x)'],
        ['pow2', 'u', 'f_math', 'Square (x\u00B2)', 'x\u00B2', 'pow2(x)'],
        ['pow3', 'u', 'f_math', 'Cube (x\u00B3)', 'x\u00B3', 'pow3(x)'],
        ['inv', 'u', 'f_math', 'Reciprocal (1/x)', '1/x', 'inv(x)'],
        ['fact', 'u', 'f_math', 'Factorial (x!)', 'x!', 'fact(x)'],
        ['ifact', 'u', 'f_math', 'Inverse factorial (!x)', '!x', 'ifact(x)'],
        ['gamma', 'u', 'f_math', 'Gamma (\u0393(x))', '\u0393(x)', 'gamma(x)'],
        ['invGamma', 'u', 'f_math', 'Inverse gamma (inv\u0393)', 'inv\u0393', 'invGamma(x)'],
        ['root', 'b', 'f_math', 'x-th root', '\u02E3\u221Ay', 'root(n, x)'],
        ['logBase', 'b', 'f_math', 'Log base y (x)', 'log_y(x)', 'logBase(y, x)'],
        ['pctChg', 'b', 'f_math', 'Percent change', '%\u0394', 'pctChg(base, new)'],
        // ---- Trigonometry: the keyed family. Hidden on the Scientific bed
        // (the keys wear them); shown on the Programmer bed, where those keys
        // are the hex digits.
        ['sin', 'u', 'f_trig', 'Sine (sin x)', 'sin', 'sin(x)'],
        ['cos', 'u', 'f_trig', 'Cosine (cos x)', 'cos', 'cos(x)'],
        ['tan', 'u', 'f_trig', 'Tangent (tan x)', 'tan', 'tan(x)'],
        ['asin', 'u', 'f_trig', 'Arcsine (asin x)', 'asin', 'asin(x)'],
        ['acos', 'u', 'f_trig', 'Arccosine (acos x)', 'acos', 'acos(x)'],
        ['atan', 'u', 'f_trig', 'Arctangent (atan x)', 'atan', 'atan(x)'],
        ['sinh', 'u', 'f_trig', 'Hyperbolic sine (sinh x)', 'sinh', 'sinh(x)'],
        ['cosh', 'u', 'f_trig', 'Hyperbolic cosine (cosh x)', 'cosh', 'cosh(x)'],
        ['tanh', 'u', 'f_trig', 'Hyperbolic tangent (tanh x)', 'tanh', 'tanh(x)'],
        ['asinh', 'u', 'f_trig', 'Inverse hyperbolic sine', 'asinh', 'asinh(x)'],
        ['acosh', 'u', 'f_trig', 'Inverse hyperbolic cosine', 'acosh', 'acosh(x)'],
        ['atanh', 'u', 'f_trig', 'Inverse hyperbolic tangent', 'atanh', 'atanh(x)'],
        // ---- Logic & Bits: the programmer bed\u2019s keys, shown on the
        // Scientific bed (where those keys are trig and logs) and hidden on
        // the bed that wears them. They run through the engine\u2019s own word
        // routines: eligible only at the live width, refusing under w0.
        ['and', 'bit', 'f_logic', 'Bitwise AND', 'AND', 'and(x, y)'],
        ['or', 'bit', 'f_logic', 'Bitwise OR', 'OR', 'or(x, y)'],
        ['xor', 'bit', 'f_logic', 'Bitwise XOR', 'XOR', 'xor(x, y)'],
        ['not', 'bit', 'f_logic', 'Bitwise NOT', 'NOT', 'not(x)'],
        ['shl', 'bit', 'f_logic', 'Shift left one bit', '\u226A', 'shl(x)'],
        ['shr', 'bit', 'f_logic', 'Shift right one bit', '\u226B', 'shr(x)'],
        ['nshl', 'bit', 'f_logic', 'Shift left by count', 'n \u226A', 'nshl(x, n)'],
        ['nshr', 'bit', 'f_logic', 'Shift right by count', 'n \u226B', 'nshr(x, n)'],
        // ---- Modes: the state setters and the converters. No key wears any
        // of them, so nothing ever hides; they are the machine\u2019s vocabulary
        // for its own settings, and a macro is where they earn their keep.
        // Isolation is not a token's job: a user-function body runs inside a
        // mode frame, and its settings live and die with the call.
        ['w0', 'mode', 'f_modes', 'Decimal mode (w0)', 'w0', 'w0'],
        ['w8', 'mode', 'f_modes', 'Word arithmetic, 8 bits (w8)', 'w8', 'w8'],
        ['w16', 'mode', 'f_modes', 'Word arithmetic, 16 bits (w16)', 'w16', 'w16'],
        ['w32', 'mode', 'f_modes', 'Word arithmetic, 32 bits (w32)', 'w32', 'w32'],
        ['w64', 'mode', 'f_modes', 'Word arithmetic, 64 bits (w64)', 'w64', 'w64'],
        ['set_signed', 'mode', 'f_modes', 'Signed words (set_signed)', 'set_signed', 'set_signed'],
        ['set_unsigned', 'mode', 'f_modes', 'Unsigned words (set_unsigned)', 'set_unsigned', 'set_unsigned'],
        ['set_deg', 'mode', 'f_modes', 'Degrees (set_deg)', 'set_deg', 'set_deg'],
        ['set_rad', 'mode', 'f_modes', 'Radians (set_rad)', 'set_rad', 'set_rad'],
        ['to_rad', 'u', 'f_modes', 'To radians', 'to_rad', 'to_rad(x)'],
        ['from_rad', 'u', 'f_modes', 'From radians', 'from_rad', 'from_rad(x)'],
        ['to_deg', 'u', 'f_modes', 'To degrees', 'to_deg', 'to_deg(x)'],
        ['from_deg', 'u', 'f_modes', 'From degrees', 'from_deg', 'from_deg(x)'],
    ];

    // The generated rows and their menu screens, one per catalog entry. The
    // id is the function's name under an f_ prefix - no existing id wears
    // one - and `fn` is the reachability key the category filter reads.
    const FN_EXTRA = { f_math: [], f_trig: [], f_ints: [], f_logic: [], f_modes: [] };
    for (const [name, kind, group, label, sym, sig] of FN_CATALOG) {
        const de = DE('fns', 'f_' + name);
        MENU_TREE['f_' + name] = {
            type: 'fn', title: label, sym: sym, sig: sig,
            fn: name, def: de.def, src: de.src,
            apply: kind === 'u' ? (() => calcFunc(name))
                 : kind === 'b' ? (() => calcFunc2(name))
                 : kind === 'bit' ? (() => handleBitOp(name))
                 : (() => runModeVerb(name)),
        };
        // The zero-argument verbs consume nothing, so the info page's shape
        // - picked from the signature - would speak of an operand that is
        // never taken. They say so themselves.
        if (kind === 'mode') {
            MENU_TREE['f_' + name].foot =
                '<br><b>OK</b> closes the menu and sets the machine\u2019s state - nothing comes off the stack.';
        }
        FN_EXTRA[group].push([label, 'f_' + name,
            () => MENU_TREE['f_' + name].sig]);
    }

    // ---- the reachability filter ------------------------------------------
    // Which named functions the current bed's keypad already reaches, derived
    // from the key spec and the mode overlays at first use - the catalog hides
    // what a key face wears, so the two can never disagree. A function the
    // bed you are on reaches by key does not need a menu row; one that lives
    // on the other bed's faces (the bit operations in Scientific, the trig
    // family in Programmer) does.
    let FN_REACH = null;
    function fnReach() {
        if (FN_REACH !== null) return FN_REACH;
        const sci = {}, prog = {};
        const scan = (h, into) => {
            if (typeof h !== 'string') return;
            const m = /calcFunc\('([A-Za-z0-9_]+)'\)/.exec(h);
            if (m) into[m[1]] = true;
            const b = /handleBitOp\("([a-z]+)"\)/.exec(h);
            if (b) into[b[1]] = true;
            if (/handleRoot\(\)/.test(h)) into.root = true;
            if (/handleLogY\(\)/.test(h)) into.logBase = true;
            if (/handlePctChange\(\)/.test(h)) into.pctChg = true;
        };
        for (const g of RPN_KEYPAD.groups)
            for (const k of g.cells)
                for (const c of (k.buttons ? k.buttons : [k]))
                    for (const f of (c.faces || [])) if (f) scan(f[1], sci);
        const pf = MODE_OVERLAYS.prog.faces;
        for (const key of Object.keys(pf)) {
            const f = pf[key];
            if (typeof f.face === 'function') {
                // A live face reads the Fn latch, and the bed's four logic
                // keys change operation under it: scan BOTH faces the cap
                // can wear, unlatched and latched, or the shifts (which live
                // only on the Fn face) would never be seen as reached.
                const r = f.face();
                if (r) scan(r[1], prog);
                const saved = fnMode;
                fnMode = true;
                const rf = f.face();
                fnMode = saved;
                if (rf) scan(rf[1], prog);
            } else scan(f.handler, prog);
        }
        FN_REACH = { sci, prog };
        return FN_REACH;
    }
    function fnVisible(name) {
        if (prefs.showAllFns) return true;
        if (!name) return true;
        const r = fnReach();
        const bed = prefs.calcMode === 'prog' ? r.prog : r.sci;
        return !bed[name];
    }
    // One screen's rows: the reachable ones hide, the rest show. A row whose
    // menu screen carries no `fn` (the base rows, the mode verbs that are
    // never on a key) is always visible.
    function fnRowsVisible(rows) {
        if (prefs.showAllFns) return rows;
        return rows.filter(r => {
            const d = MENU_TREE[r[1]];
            return !d || !d.fn || fnVisible(d.fn);
        });
    }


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
        ufnOverwriteName = null;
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
        // The programmer mode key faces. Each is a fixed markup family with the
        // live state carried in an 'on' class - the word width's four numbers
        // and the signedness pair - and neither is ever built from input.
        /^(<span class="wsgrid">)(<span class="wsq( on)?">(8|16|32|64)<\/span>){4}<\/span>$/,
        // The signedness cap: the two words stacked, the live one lit.
        /^<span class="sgnstack"><span class="sgn( on)?">Sgn<\/span><span class="sgn( on)?">Unsg<\/span><\/span>$/,
        // The CMD signedness cap: 'set' over 'sgn' or 'unsg', the bottom word
        // the latch's choice. Fixed markup, never built from input.
        /^<span class="setstack"><span class="setw">set<\/span><span class="setw">(sgn|unsg)<\/span><\/span>$/,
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
            // state, and the cursor pair walks the caret. The orange operators
            // sleep.
            add('button[data-func="clear"]', null, 'menuTextClear()');
            add('#key-bs',   null, 'menuTextBackspace()');
            // The sign key is the field's escape hatch, and it says so.
            add('button[data-func="neg"]',  'Esc', 'menuBack()');
            add('.btn-inv', 'Inv', 'menuAlphaShift()');
            add('.btn-fn',  'Fn',  'menuAlphaFn()');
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
        // ENTER duplicates OK - except on a text field that takes spaces, where
        // the key takes its alpha role: SPACE for the whole visit (the layout
        // has no space key of its own), and the commit (OK) under the alpha Fn
        // latch. The cap is STATIC per field - it reads the field's own
        // takesSpace declaration, never the buffer or the caret - so no edit
        // can leave it wearing a face the press has stopped answering. (The
        // handler still consults the gate at press time: a space the field
        // refuses at the caret falls through to the commit, the empty-field
        // skip.) The hardware Enter keeps the field's route (menuKeyHandler),
        // so keyboard users never need the Fn.
        const enter = hostEl('.btn-enter');
        if (enter) {
            enter.classList.add('soft-live');
            if (scr.type === 'text') {
                enter.setAttribute('onclick', 'menuTextEnter()');
                // The committing face reads SUBMIT, not ENTER: the FSTO flow
                // shares the glass with the line's U+21B5 key, and ENTER would
                // read as its twin. A space-taking field's un-latched face stays
                // SPACE (the delimiter); the latch always commits.
                setLabel(enter, (!ufnFn && scr.takesSpace) ? 'SPACE' : 'SUBMIT');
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
    let menuTextCaret = 0;       // where the caret sits in menuText
                                 // (the cursor pair and the arrows move it)
    let ufnCase = false, ufnFn = false;
    let ufnPendingBody = null;
    let ufnPendingName = null;
    let ufnEditName = null;
    let ufnPullBody = false;
    // The write-back visit's target: an existing user function's name the
    // name field typed (or reseeded), confirmed at the overwrite screen.
    // Set at the name commit, consumed by the description commit; it dies
    // with the rest of the flow state (Back out of the name field, menu
    // exit, commit), so no stale target survives a walk-away.
    let ufnOverwriteName = null;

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
                menuTextCaret = menuText.length;   // a fresh buffer's caret sits at its end
                menuTextFor = sig;
            }
            const pos = Math.max(0, Math.min(menuTextCaret, menuText.length));
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-edit-val">${menuText === '' ? '&nbsp;' : escHtml(menuText.slice(0, pos))}<span class="menu-caret">|</span>${escHtml(menuText.slice(pos))}</div>` +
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
            // calls menuBack.) A page may carry the install strip (scr.cta),
            // painted ABOVE the copy: above the fold even on the shortest
            // LCDs, and only while the offer is live (syncInstallCta).
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-back" onclick="menuBack()">\u2039 back</div>` +
                           (scr.cta ? '<div class="menu-cta" id="menu-cta" hidden></div>' : '') +
                           `<div class="menu-page">${scr.doc ? docHtml(scr.doc)
                             : (typeof scr.page === 'function' ? scr.page()
                                                                : (scr.page || ''))}</div>`;
            if (scr.cta) syncInstallCta();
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
        // The install strip rides with the card: painted from live state at
        // show time (beforeinstallprompt can land while the card is up).
        syncInstallCta();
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
            // A continuation screen (the overwrite confirm) hands the flow
            // to the next screen instead of closing the menu: its action
            // REPLACES the confirm in the path with the screen that follows
            // and renders it, so Back walks on to the name field, never to
            // a spent confirmation - and there is no done notice, because
            // the act is not finished until the last screen commits.
            if (scr.cont) return;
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
        // The cursor pair joins the layout as the caret's movers: left/right
        // on the base and symbol pages, up/down under Inv (the keypad's own
        // Inv faces). They step the caret through the text and type nothing.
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
                // The cursor pair steps the caret through the text: live,
                // like the typing keys, but never a character to append.
                setLabel(btn, face);
                btn.setAttribute('onclick', `menuTextCursor(${sel.indexOf('curL') >= 0 ? -1 : 1})`);
                btn.classList.add('soft-live');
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

    // A no-op for a key with no face on this page - it stays dim and inert.
    function alphaIdle() {}

    // --- the alpha BED (the script keybed, a CMD-only third bed) -------------
    // Distinct from the naming FIELD's alpha page above: the field edits a menu
    // text buffer, the bed types into the CMD line. The bed's page latches are
    // alphaCase/alphaFn (the machine's Inv/Fn stay untouched), and every key
    // types a character into currentInput at the caret. A character that would
    // end the line's grammar (a double space) refuses like the typed one does.
    function alphaType(chJson) {
        const ch = JSON.parse(chJson);
        alphaInsertChar(ch);
    }
    function alphaInsertChar(ch) {
        // The CMD line is space-delimited; a second space in a row is the same
        // refusal the SPACE key gives. Everything else lands at the caret.
        if (ch === ' ' && (currentInput[cursorPos - 1] === ' ' || currentInput[cursorPos] === ' ')) {
            refuse('Double space');
            return;
        }
        currentInput = currentInput.slice(0, cursorPos) + ch + currentInput.slice(cursorPos);
        cursorPos += ch.length;
        updateDisplay();
    }
    // File a whole WORD at the caret (the alpha keybed's Fn+Inv dictionary and
    // control words). The word lands intact and a trailing space follows, so the
    // next word never fuses into it - the same delimiter the home CMD bed gives
    // a typed word. A leading space is added only when the text before the caret
    // does not already end in one, so words never double-space. The alpha bed
    // has no unit machinery of its own, so this is the plain-text form of the
    // home bed's word insertion.
    function alphaInsertWord(word) {
        const before = currentInput.slice(0, cursorPos);
        const after = currentInput.slice(cursorPos);
        const lead = (before !== '' && !/\s$/.test(before)) ? ' ' : '';
        const ins = lead + word + ' ';
        currentInput = before + ins + after;
        cursorPos += ins.length;
        updateDisplay();
    }
    function alphaClear() {
        currentInput = '';
        cursorPos = 0;
        updateDisplay();
    }
    // The door back out: alpha returns to the bed it was entered from.
    function alphaExit() {
        setCalcMode(alphaHome || 'prog');
    }
    // The bed's run door: commit the line exactly as the home bed's Fn+ENTER
    // does. The line stays on the glass after a refusal (the refusal path keeps
    // it); a run that lands clears it, as any CMD run does.
    function alphaRun() {
        cmdCommitLine();
    }
    // handleEnter under the bed with the Fn page latch armed: the ENTER cap's
    // latched job is to run the line, exactly as the home bed's Fn+ENTER does.
    // (The bare cap is SPACE, which handleEnter files as the delimiter.)
    const alphaHandleEnter = () => { if (alphaOn() && alphaFn) alphaRun(); else handleEnter(); };
    // The bed's own page latches: Inv is the case page, Fn the symbol page.
    // Both repaint the bed from the new page (the overlay rebuilds per page).
    function alphaShift() { alphaCase = !alphaCase; updateButtonStates(); }
    function alphaFnToggle() { alphaFn = !alphaFn; updateButtonStates(); }

    // Inv: the case page. Fn: the digit/symbol page. Both flip a local flag
    // and repaint (the LEDs follow in paintAlphaLayout); the machine's
    // invMode/fnMode stay untouched.
    function menuAlphaShift() { ufnCase = !ufnCase; renderMenu(); }
    function menuAlphaFn()    { ufnFn = !ufnFn; renderMenu(); }

    // --- text-field keys ----------------------------------------------------
    // The screen's own gate (charOk) decides what appends: a name field
    // refuses anything but identifier shape, so the space and dot faces on
    // the alpha bed simply do nothing here (they live for future label
    // fields). A refused key is silent - the caret not moving IS the answer.
    // The character lands at the caret, which the cursor pair (or the
    // hardware arrows) has walked to; the gate reads the text before it.
    function menuTextKey(ch) {
        const scr = menuScreen();
        if (scr.charOk && !scr.charOk(ch, menuText, menuTextCaret)) return;
        menuText = menuText.slice(0, menuTextCaret) + ch + menuText.slice(menuTextCaret);
        menuTextCaret += ch.length;
        renderMenu();
    }
    // The cursor pair and the hardware arrows: step the caret through the
    // text. The ends clamp - like every edge on this machine, the caret
    // simply does not move past them.
    function menuTextCursor(dir) {
        menuTextCaret = Math.max(0, Math.min(menuText.length, menuTextCaret + dir));
        renderMenu();
    }
    function menuTextBackspace() {
        if (menuTextCaret === 0) return;           // nothing before the caret to delete
        menuText = menuText.slice(0, menuTextCaret - 1) + menuText.slice(menuTextCaret);
        menuTextCaret -= 1;
        renderMenu();
    }
    function menuTextClear()     { menuText = ''; menuTextCaret = 0; renderMenu(); }

    // The ENTER key on a text field. Unshifted it is the SPACE key - the
    // alpha bed has no space of its own, and a program line needs one - but
    // only where the field takes a space AT THE CARET: an identifier field
    // never does, and a description refuses a leading space, so there ENTER
    // falls back to its other face and commits. Fn+ENTER commits on every
    // field, and the hardware Enter always commits (menuKeyHandler).
    function menuTextEnter() {
        if (ufnFn) { menuOk(); return; }
        const scr = menuScreen();
        // The same takesSpace declaration the cap reads: a space-taking field
        // presses as SPACE, gated at the caret (a refused space - at position
        // 0 - falls through to the commit, the empty-field skip); any other
        // field presses as the commit.
        if (scr.takesSpace && scr.charOk && scr.charOk(' ', menuText, menuTextCaret)) { menuTextKey(' '); return; }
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
    // The row's export mark: a single-function export screen for this name.
    // The name rides in backupUfnName for the ex_fn page to read.
    function ufnExport(ev, name) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (Eng.ufnGet(name) === null) return;   // already gone: nothing to do
        backupUfnName = name;
        menuPath.push('ex_fn');
        menuSel = 0;
        renderMenu();
    }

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
        // Any Back disarms a live confirmation: the arm survives a step only
        // while its screen is showing, so re-entering one always asks twice.
        menuConfirmArmed = false; menuConfirmFor = null;
        if ((menuPath[menuPath.length - 1] || '') === 'uf_name') {
            ufnPendingBody = null; ufnPendingName = null; ufnEditName = null;
            ufnOverwriteName = null;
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
    // a description. On a text field Left/Right step the caret through the
    // text instead. Everything else is swallowed; nothing reaches the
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
        // Text fields take their keys too: any plain character appends at
        // the caret (the screen's own gate decides what a name may hold),
        // Left/Right step the caret, Backspace deletes before it, C clears.
        // Case follows the hardware - typing 'A' types 'A' - which is the
        // keyboard's answer to the Inv page.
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
            if (k === 'ArrowLeft')  { event.preventDefault(); menuTextCursor(-1); return; }
            if (k === 'ArrowRight') { event.preventDefault(); menuTextCursor(1);  return; }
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

    // The cursor pair's Inv face, shared by both line-mode beds: Inv reroutes
    // the pair to the history walk, and the cap wears the arrow the step takes
    // (up = older, down = newer). Fn keeps precedence - the fraction ring - so
    // the patch fires Inv-without-Fn only; under Fn the pair keeps its FRA/MIX
    // faces. The base spec's Inv slot is empty (the arrows are a line-mode
    // promise), so in RPN the pair falls back to its plain glyphs.
    const CURSOR_INV_FACES = {
        curL: { face: () => invMode && !fnMode ? ['\u2191', 'cursorKey(-1)'] : null },
        curR: { face: () => invMode && !fnMode ? ['\u2193', 'cursorKey(1)'] : null },
    };

    // An overlay names the keys whose face it changes and how. A face override
    // is one of:
    //   { label, handler }    a static face - set both
    //   { label: fn }         a dynamic label; the handler stays the base's
    //   { face: fn }          fn() -> [label, handler]; set both
    //   { blank: true }       blank the key and retire its handler
    // plus add/strip class lists applied to the key.
    const MODE_OVERLAYS = {
        alg: {
            // The expression row's own hardware characters: the CAPS are
            // ( ) , and the hardware answers to the caps (the spec's kbd map
            // is built from the RPN faces and never sees the repaint). The
            // movers' own letters sleep for the duration - a 'd' behind a '('
            // cap would be a lie - which the dispatch enforces by checking
            // the overlay's sleep list before the spec map.
            kbd: {
                '(': 'handleAlgParenOpen()',
                ')': 'handleAlgParenClose()',
                ',': 'handleAlgCommaKey()',
            },
            sleep: /^[dwrop]$/,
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
                ...CURSOR_INV_FACES,
            },
        },
        // ---- Programmer mode -------------------------------------------
        // The scientific block becomes a word bed. The six trig/root/constant
        // keys carry the hex digits, and the four power/log keys carry the bit
        // operations - AND/OR/XOR/NOT on their primary faces, with the shifts on
        // Fn laid out as a 2x2: the row decides the arity (single bit, or the
        // count from the stack) and the column the direction. Inv and Fn+Inv on
        // those keys are deliberately unassigned, so the fallback chain shows
        // the Fn cap under a stray Inv latch.
        prog: {
            faces: {
                // The hex digits. Any case on the hardware types the capital;
                // the key itself only answers in HEX, where it is not dimmed.
                sin: { label: 'A', handler: "handleHexDigit('A')" },
                cos: { label: 'B', handler: "handleHexDigit('B')" },
                tan: { label: 'C', handler: "handleHexDigit('C')" },
                sqrt: { label: 'D', handler: "handleHexDigit('D')" },
                recip: { label: 'E', handler: "handleHexDigit('E')" },
                pi: { label: 'F', handler: "handleHexDigit('F')" },
                // The bit operations. face() because the handler changes with Fn.
                pow: { face: () => fnMode ? ['\u226A', 'handleBitOp("shl")']
                                          : ['AND', 'handleBitOp("and")'] },
                pct: { face: () => fnMode ? ['\u226B', 'handleBitOp("shr")']
                                          : ['OR', 'handleBitOp("or")'] },
                ln: { face: () => fnMode ? ['n \u226A', 'handleBitOp("nshl")']
                                         : ['XOR', 'handleBitOp("xor")'] },
                log: { face: () => fnMode ? ['n \u226B', 'handleBitOp("nshr")']
                                          : ['NOT', 'handleBitOp("not")'] },
                // The word width: four numbers, the live one lit. One tap
                // target cycles the ring, so nobody has to aim at a single
                // number - the same whole-key grammar the Deg/Rad pair uses.
                // CMD is the Scientific bed's own doorway; the bed's mode key
                // never wears the CMD face, so every latch state keeps the
                // width ring's cap and its cycle - under a line live in the
                // bed the key is the line's width-token door instead (see
                // cycleProgBits).
                degRad: { face: () => [wordSizeLabel(), 'cycleProgBits(1)'] },
                // Signedness: the toggle that decides whether the top bit is a
                // sign or a magnitude, and so which values are eligible. Under
                // CMD the key files a mode verb into the line instead of toggling
                // the bed: the plain face files set_signed, Inv files set_unsigned,
                // and the cap names the verb it files ('set' over 'sgn'/'unsg').
                EE: { face: () => cmdOn()
                        ? [setSignedLabel(), invMode ? "cmdInsertToken('set_unsigned')"
                                                      : "cmdInsertToken('set_signed')"]
                        : [signedLabel(), 'toggleProgSignedness()'] },
                // The dot key's bit-grid face: Fn turns it into the BIT GRID's
                // door ('0b' names the view the press opens, in every base), and
                // the tint follows automatically - the cap moves under the latch.
                // CMD stands the door down (the grid is RPN-side; appendNum
                // refuses it there), so the cap stays '.' under CMD+prog: the cap
                // wears the face the press answers to.
                dot: { face: () => (fnMode && !cmdOn()) ? ['0b', "appendNum('.')"] : null },
            },
            // The hardware bed for this mode. The painter checks this map before
            // the spec's own table, so a cap here answers to its own letter and
            // never to the scientific function underneath it.
            //
            // The hex digits take LOWERCASE a-f: capital C belongs to the C key
            // and is not moving for one mode, so the case split carries the
            // difference. The logical operations take their mnemonic capitals,
            // and follow the Fn latch the way their caps do (AND is ' on the Fn
            // page, and so is its key). The word width takes B, signedness takes
            // g - a letter that appears in BOTH words on that cap, so it wears a
            // corner mark rather than underlining either one.
            kbd: {
                a: { f: "handleHexDigit('A')", func: 'sin' },
                b: { f: "handleHexDigit('B')", func: 'cos' },
                c: { f: "handleHexDigit('C')", func: 'tan' },
                d: { f: "handleHexDigit('D')", func: 'sqrt' },
                e: { f: "handleHexDigit('E')", func: 'recip' },
                f: { f: "handleHexDigit('F')", func: 'pi' },
                A: { f: () => handleBitOp(fnMode ? 'shl' : 'and'), func: 'pow' },
                O: { f: () => handleBitOp(fnMode ? 'shr' : 'or'),  func: 'pct' },
                X: { f: () => handleBitOp(fnMode ? 'nshl' : 'xor'), func: 'ln' },
                N: { f: () => handleBitOp(fnMode ? 'nshr' : 'not'), func: 'log' },
                B: { f: 'cycleProgBits(1)', func: 'degRad' },
                g: { f: 'toggleProgSignedness()', func: 'EE', corner: true },
                // The shifts, under Fn only - which is the page they live on. The
                // lowercase pair is the single-bit shift (l left, r right); the
                // capitals are the counted pair, and a capital reading "more bits
                // shifted" is the mnemonic the layout already invites: L is the
                // capital of l, and it shifts MORE.
                //
                // These go through the key's own face, not a bare handler, so the
                // Fn latch stays the gate: with Fn off the cap is AND/OR/XOR/NOT
                // and A/O/X/N answer it instead.
                l: { f: () => { if (fnMode) handleBitOp('shl'); }, func: 'pow',
                     fnOnly: true, corner: true },
                r: { f: () => { if (fnMode) handleBitOp('shr'); }, func: 'pct',
                     fnOnly: true, corner: true },
                L: { f: () => { if (fnMode) handleBitOp('nshl'); }, func: 'ln',
                     fnOnly: true, corner: true },
                R: { f: () => { if (fnMode) handleBitOp('nshr'); }, func: 'log',
                     fnOnly: true, corner: true },
            },
            // The scientific letters this bed retires. Each names a key this mode
            // repurposed, so leaving it bound would put a badge on a cap that no
            // longer does what the letter means, and would double the letter once
            // the map above claimed it. The dispatcher checks kbd first, so the
            // letters the map DOES claim (a-f, A, O, X, N, B, g) still answer;
            // this list retires the rest - the trig, root, log and constant
            // letters, and the shifted variants those keys wore.
            //
            // The letters retired here are the ones this bed's map does NOT claim:
            // the trig, root, log and constant letters, plus the shifted variants
            // those keys wore. 'd' and 'e' are deliberately NOT retired - the map
            // claims them for hex D and E, and the dispatcher checks kbd first, so
            // they still reach the hex digits; the Dup and Edit keys keep their own
            // letters because their caps wear the word form under hints (Dup, Edit)
            // and the base loop underlines them on every bed.
            sleep: /^[sctnqigPxGLk]$/,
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
                // while it delimits the line, SUBMIT under Fn. The word is
                // SUBMIT, not ENTER: the line carries newlines the glass marks
                // U+21B5 (the alpha bed's own key), and ENTER would read as
                // that mark's twin until the pair is learned. The handler never
                // changes (handleEnter reads the live mode and the Fn latch).
                enter: { label: () => fnMode ? 'SUBMIT' : 'SPACE' },
                ...CURSOR_INV_FACES,
            },
        },
    };

    // --- the alpha bed: ONE data-driven object ------------------------------
    // The bed is a single table and every key the bed repaints appears in
    // it: the glyph keys (letters, the digit pad's phone letters, @ and _,
    // the dot, the symbol pages) come from the same four-page alphabet table
    // the naming field uses - UFN_ALPHA, one source of truth for the glyphs -
    // and the control keys (C, backspace, Esc, Inv, Fn, the cursor pair,
    // SPACE) are listed beside them. The painter, the LEDs and the hardware
    // typing all read from this one object, so a key that is in the table is
    // a key that works, and a key missing from the table is visibly missing -
    // no half-wired bed where some keys type and others quietly keep the old
    // handler (the digit keys used to stay digits: they carry data-reg, not
    // data-func, and the old face builder only ever matched data-func).
    // One deliberate exception: the Menu key is NOT in the table. It keeps
    // its spec face and openMenu() under the bed - the run door is the ENTER
    // cap's SUBMIT and the hardware Enter, never a second face on Menu
    // (owner decision).
    //
    // Glyph rows:   [selector, base, inv, fn, fnInv]   ('' face = blank+dim)
    // Control rows: [selector, label, handler]         (null label = keep cap)
    const ALPHA_BED_CONTROLS = [
        ['button[data-func="clear"]', 'C',     'alphaClear()'],
        ['#key-bs',                   null,    'cmdBackspace()'],
        ['button[data-func="neg"]',   '\u21B5',   'alphaInsertNewline()'],
        ['.btn-inv',                  'Inv',   'alphaShift()'],
        ['.btn-fn',                   'Fn',    'alphaFnToggle()'],
        ['.btn-enter',                'SPACE', 'alphaHandleEnter()'],
    ];

    // The CMD alpha keybed's Fn+Inv page carries the dialect's dictionary and
    // control words on the ten keys the shared glyph table leaves blank there
    // (the function block and pi/EE). This is the BED's page alone: the naming
    // field's alpha page keeps those keys blank, because a field names a thing
    // and has no use for a keyword. Tapping one files the whole word at the
    // caret - alphaInsertChar advances by the word's length, so a multi-char
    // face lands intact - and the word is a CMD token like any it types beside.
    // Keyed by the same selector UFN_ALPHA uses, so the bed's painter looks the
    // key up by what it already iterates.
    const ALPHA_BED_FNINV_WORDS = {
        'button[data-func="pct"]':   'store',
        'button[data-func="sin"]':   'fetch',
        'button[data-func="cos"]':   'get',
        'button[data-func="tan"]':   'set',
        'button[data-func="ln"]':    'exec',
        'button[data-func="log"]':   'return',
        'button[data-func="sqrt"]':  'ifelse',
        'button[data-func="recip"]': 'while',
        'button[data-func="pi"]':    'break',
        'button[data-func="EE"]':    'continue',
    };

    // Paint the whole bed from the table: every glyph key wears the current
    // page's face and types it into the line; the cursor pair walks the caret
    // on every page (the bed has no history ring of its own); the controls keep
    // their jobs. A blank face paints blank and inert - no cap, no handler -
    // exactly as in the naming field. The Inv/Fn LEDs follow the bed's OWN
    // page latches, the same signal the field gives.
    function paintAlphaBed() {
        for (const row of UFN_ALPHA) {
            const sel = row[0];
            const btn = hostEl(sel);
            if (!btn) continue;
            if (sel.indexOf('curL') >= 0 || sel.indexOf('curR') >= 0) {
                // The pair walks the line's caret on every page: Inv is the
                // case page here, not a history shift, so the arrows never move.
                setLabel(btn, row[1]);
                btn.setAttribute('onclick',
                    sel.indexOf('curL') >= 0 ? 'cmdMoveCursor(-1)' : 'cmdMoveCursor(1)');
                btn.classList.add('soft-live');
                continue;
            }
            // The bed's Fn+Inv page carries the dialect's words on the keys the
            // shared table leaves blank there; the override is the bed's alone,
            // so the naming field's page (paintAlphaLayout) never sees it.
            let face = alphaFn ? (alphaCase ? row[4] : row[3])
                       : alphaCase ? row[2] : row[1];
            if (alphaFn && alphaCase && ALPHA_BED_FNINV_WORDS[sel] !== undefined)
                face = ALPHA_BED_FNINV_WORDS[sel];
            if (face === '') {
                // No face on this page: blank and inert, the old cap never
                // showing - a key with nothing to type says so.
                setLabel(btn, '');
                btn.removeAttribute('onclick');
                btn.classList.remove('soft-live');
                continue;
            }
            setLabel(btn, face);
            // The handler is the STRING the painter installs as onclick. A glyph
            // types one character through alphaType (JSON-quoted so a quote or
            // backslash on the symbol page survives the trip); a Fn+Inv WORD
            // files the whole word through alphaInsertWord, which lands it intact
            // with its trailing delimiter so the next word never fuses.
            const isWord = (alphaFn && alphaCase && ALPHA_BED_FNINV_WORDS[sel] !== undefined);
            btn.setAttribute('onclick', isWord
                ? 'alphaInsertWord(' + JSON.stringify(face) + ')'
                : 'alphaType(' + JSON.stringify(JSON.stringify(face)) + ')');
            btn.classList.add('soft-live');
        }
        for (const row of ALPHA_BED_CONTROLS) {
            const btn = hostEl(row[0]);
            if (!btn) continue;
            // The ENTER cap follows the bed's Fn page latch: un latched it is
            // SPACE (the delimiter), latched it is ENTER (run the line) - the
            // same contract the home bed's ENTER cap keeps, on the bed's own
            // latch rather than the machine's.
            if (row[0] === '.btn-enter') {
                // SUBMIT under the bed's Fn latch, not ENTER: the bed's own
                // U+21B5 cap files newlines, and ENTER would read as its twin.
                setLabel(btn, alphaFn ? 'SUBMIT' : 'SPACE');
                // The handler is the bed's own: un latched it files SPACE (the
                // delimiter), latched it runs the line - alphaHandleEnter reads
                // the bed's page latch, never the machine's fnMode (which stands
                // down under the bed).
                btn.setAttribute('onclick', 'alphaHandleEnter()');
                continue;
            }
            // The \u00B1 cap wears the bed's newline mark (\u21B5): SUBMIT runs
            // the line, so the newline needs a key of its own, and this cap -
            // inert since the bed's redesign - is the one to give it.
            // It files the line's newline character at the caret; multi-line
            // programs are edited by pasting and quick line edits, larger work
            // happening off-device (owner decision: no full-screen editor).
            if (row[0] === 'button[data-func="neg"]') {
                setLabel(btn, '\u21B5');
                btn.setAttribute('onclick', 'alphaInsertNewline()');
                btn.classList.remove('alpha-dim');
                btn.classList.add('soft-live');
                continue;
            }
            if (row[1] !== null) setLabel(btn, row[1]);
            btn.setAttribute('onclick', row[2]);
        }
        // The LEDs follow the bed's page latches - the field's own signal.
        const ib = hostEl('.btn-inv'), fb = hostEl('.btn-fn');
        if (ib) ib.classList.toggle('mod-armed', alphaCase);
        if (fb) fb.classList.toggle('mod-armed', alphaFn);
    }
    // The classes an overlay may add. Swept off every key at the start of each
    // repaint, so a mode that turned off never leaves one behind.
    const OVERLAY_CLASSES = ['alg-soft', 'alg-blank', 'prog-dim', 'alpha-dim'];

    // The word-width cap: four numbers with the live width lit. Spelled out
    // here (and matched exactly in LABEL_HTML_ALLOWLIST) because it is markup.
    function wordSizeLabel() {
        // The cap lights the LIVE width, the same fact the ann-bits lamp
        // names: on the RPN bed that is the ring's setting (the two agree).
        // Under CMD the key is not the ring at all but the line's width-token
        // door - it files w0/w8/... into the line instead of moving the ring -
        // so the cap lights NO number, live word or not: the machine's width
        // is the line's to set, and a lit number here would name a setting
        // the key no longer controls.
        const on = (cmdOn() || !Eng.getWordOn()) ? '' : String(Eng.progState().bits);
        // A 2x2 grid, not a row: the cell is wider than it is tall, so four
        // numbers across would have to shrink to a smear.
        return '<span class="wsgrid">' + Eng.PROG_WIDTHS.map(w =>
            '<span class="wsq' + (String(w) === on ? ' on' : '') + '">' + w + '</span>'
        ).join('') + '</span>';
    }
    // The signedness cap: two words stacked, the live one lit. Stacked rather
    // than side by side because the cell has the width for one word per line, and
    // two words crowded onto one line collided with the neighbouring cap.
    function signedLabel() {
        const s = prefs.progSigned ? ' on' : '', u = prefs.progSigned ? '' : ' on';
        return '<span class="sgnstack">' +
               '<span class="sgn' + s + '">Sgn</span>' +
               '<span class="sgn' + u + '">Unsg</span></span>';
    }

    // The signedness cap under CMD: the key files a mode verb into the line
    // instead of toggling the bed, so the cap names the verb it files. Two lines
    // for the cell's width - 'set' over the word the latch picks: 'sgn' plain,
    // 'unsg' under Inv. Unlike signedLabel() this is not a lit/unlit pair - the
    // bottom word IS the choice, so both lines read at full strength.
    function setSignedLabel() {
        return '<span class="setstack">' +
               '<span class="setw">set</span>' +
               '<span class="setw">' + (invMode ? 'unsg' : 'sgn') + '</span></span>';
    }

    // --- the one face resolver ---------------------------------------------
    // Every consumer of "what does this key look/do right now" goes through
    // this: the painter, the shortcut maps, the hint badges. One chain, one
    // answer - a cap can never disagree with the press or the badge.
    //
    //   key        a spec cell (keypad.js)
    //   state      1=Normal, 2=Inv, 3=Fn, 4=Both
    //   overlay    the active MODE_OVERLAYS entry, or null
    //
    // Order of precedence: the overlay's face() override wins; otherwise the
    // spec face for the state, falling back (Fn+Inv prefers dropping Fn, then
    // Inv) when the combination has no entry. The overlay's static label /
    // handler / blank entries are the PAINTER's job, not this one - this
    // resolver answers "which spec face is live", and the painter then layers
    // the static overrides on top of it.
    function faceFor(key, state, overlay) {
        if (!key || !key.faces) return null;
        // A missing face falls back to the previous face in the list, in
        // order - Fn+Inv keeps Fn before Inv - walking all the way down to
        // Normal when nothing above it exists. (The old chain stopped one
        // step short for a key with only a Normal face: under Fn it resolved
        // to nothing instead of the Normal face.)
        let idx = state;
        while (idx > 1 && !key.faces[idx - 1]) idx--;
        // The degRad key's Fn+Inv face is CMD's doorway and exists only on
        // the RPN side of the SCIENTIFIC bed: in ALG both modifiers together
        // fall back to the key's Fn face (Sci/Eng), exactly as the cap's own
        // promise reads - and so does the programmer bed, where the key is
        // the width ring and never the doorway.
        if (key.func === 'degRad' && idx === 4 &&
            (prefs.entryMode === 'alg' || prefs.calcMode === 'prog'))
            idx = 3;
        return key.faces[idx - 1] || null;
    }

    // The active mode's overlay, or null. One call, one answer.
    function activeOverlay() {
        if (algOn()) return MODE_OVERLAYS.alg;
        // The alpha bed has NO overlay: paintAlphaBed() owns the whole keybed
        // from its data table at the end of every repaint, so the bed needs no
        // face map of its own - the cmd overlay below paints underneath it and
        // is fully overwritten for every key the bed's table names.
        if (cmdOn()) return progOn() ? cmdProgOverlay() : MODE_OVERLAYS.cmd;
        return progOn() ? MODE_OVERLAYS.prog : null;
    }

    // CMD in the programmer bed: the bed's faces and the line's faces
    // together. The two tables do not overlap - the bed wears the hex digits,
    // the logic keys, the width ring and the signedness cap; the line wears
    // the store's four faces, the SPACE/ENTER cap and the history arrows -
    // so the merge is a spread, and the line's faces win any future
    // collision. The bed's hardware map and retired letters come with it:
    // under the line the bed still answers to its own keys.
    let cmdProgCache = null;
    function cmdProgOverlay() {
        if (!cmdProgCache) {
            cmdProgCache = {
                faces: Object.assign({}, MODE_OVERLAYS.prog.faces,
                                     MODE_OVERLAYS.cmd.faces),
                kbd: Object.assign({}, MODE_OVERLAYS.prog.kbd),
                sleep: MODE_OVERLAYS.prog.sleep,
            };
        }
        return cmdProgCache;
    }

    /**
     * What a key renders under a given latch state, exactly as the painter would
     * draw it: the spec's resolved face, then the active bed's override on top.
     * Both halves go through the same resolvers the painter uses, so the answer
     * is the cap that would actually be on the glass - not a guess about which
     * index it fell back to.
     * @return {string} label + handler, or '' for a dead key
     */
    function renderedFace(key, state, overlay) {
        // The overlay's face builders read the LIVE latch flags, not the state
        // argument - face() closes over fnMode/invMode. So to ask what a key
        // would render under a GIVEN state, the flags must BE that state while
        // the face is built, then be put back. Without this, every state would
        // render the current page and the comparison in keyVariesUnder would see
        // no difference at all (the programmer bed's logic keys read AND on the
        // normal page and << on the Fn page; asked under both states while the
        // latches were off, they would answer AND twice and look static).
        const wasInv = invMode, wasFn = fnMode;
        try {
            invMode = (state % 2) === 0;   // state 2,4 = Inv on; 1,3 = off
            fnMode = state >= 3;           // state 3,4 = Fn on
            const f = faceFor(key, state, overlay);
            let label = f ? f[0] : null;
            let handler = f ? f[1] : null;
            // The bed's override, on top of the spec face - the same order the
            // painter works in, so an override that leaves a face alone still
            // reads the spec cap underneath it.
            if (overlay && overlay.faces && key && overlay.faces[key.func]) {
                const ov = overlay.faces[key.func];
                if (ov.blank) return '';
                if (ov.face) {
                    const of = ov.face();
                    if (of) { label = of[0]; handler = of[1]; }
                } else {
                    if (ov.label !== undefined)
                        label = typeof ov.label === 'function' ? ov.label() : ov.label;
                    if (ov.handler !== undefined) handler = ov.handler;
                }
            }
            if (label === null || label === undefined) return '';
            return String(label) + '\u0000' + String(handler === null ? '' : handler);
        } finally {
            invMode = wasInv; fnMode = wasFn;
        }
    }

    /**
     * Does each latch CHANGE this key? The tint's whole meaning is "this key does
     * something else now", so each latch is asked on its own, by rendering the
     * key under both pages and comparing the cap that would land on the glass:
     *
     *   Inv changes the key when Inv's page renders differently than the page
     *   without it, holding Fn fixed.
     *   Fn changes the key when Fn's page renders differently, holding Inv fixed.
     *
     * Asking it per-latch is what stops a bed that paints the same cap under
     * every latch - the programmer bed's logic keys, whose Inv and Fn+Inv faces
     * are dead - from tinting keys that never moved, while still tinting the one
     * latch that does change them.
     *
     * The latch flags are restored whatever happens, and only the pure face
     * builders are called; no handler runs.
     */
    function keyVariesUnder(key, overlay) {
        const wasInv = invMode, wasFn = fnMode;
        try {
            const R = (i) => renderedFace(key, i, overlay);
            // The tint follows the OPERATION, and the operation is the whole
            // rendered face - label AND handler together. A key that does
            // something different under a latch takes that latch's tint, and a
            // key that does the same thing stays plain.
            //
            // Comparing the full face is what gets this right where comparing the
            // handler string alone would not: the programmer bed's logic keys are
            // handleBitOp on every page, but handleBitOp('and') and
            // handleBitOp('shl') are DIFFERENT operations - a call with a
            // different argument is not the same function, whatever the callee is
            // named. The rendered face carries the argument (AND vs <<, and the
            // handler string carries the operation name), so the comparison sees
            // the difference the user sees. A key whose face is genuinely identical
            // under a latch - the hex digits, the word width - still stays plain,
            // because its signature really does not move.
            //
            // Each latch is judged against the page it ACTUALLY stands on:
            // the other latch is held at its live value. Inv's twin is the
            // same page with Inv off - state 4 vs 3 when Fn is live, else
            // 2 vs 1. Judging Inv against the plain page instead would miss
            // the change that only exists on the Fn page (nip becomes tuck
            // under Fn+Inv, yet Inv-alone changes nothing) and would light a
            // key Inv cannot change there (AC reads AC on both state 3 and
            // 4). Fn is judged the same way, mirrored.
            return {
                inv: R(fnMode ? 4 : 2) !== R(fnMode ? 3 : 1),
                fn:  R(invMode ? 4 : 3) !== R(invMode ? 2 : 1),
            };
        } finally {
            invMode = wasInv; fnMode = wasFn;
        }
    }

    // The state index faceFor() resolved to for a key - the one the tint and
    // the arrow rules read. Same chain, so it can never disagree with faceFor.
    function faceStateFor(key, state) {
        if (!key || !key.faces) return state;
        // The same walk faceFor does - one chain, two callers, so the index
        // and the face can never disagree.
        let idx = state;
        while (idx > 1 && !key.faces[idx - 1]) idx--;
        // faceFor's own rule, stated once more so the index and the face can
        // never disagree: the degRad CMD doorway is the scientific bed's alone.
        if (key.func === 'degRad' && idx === 4 &&
            (prefs.entryMode === 'alg' || prefs.calcMode === 'prog'))
            idx = 3;
        return idx;
    }

    function updateButtonStates() {
        const stateIndex = 1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0);
        // One answer for which overlay is live - the same call the painter's
        // keyboard pass and the badge pass make, so the cap and the press cannot
        // disagree about the mode.
        const overlay = activeOverlay();

        // Sweep the overlay classes off first: the bed is recomputed, not
        // painted on top of, so a stale class cannot survive into this pass.
        hostAll('.keypad button').forEach((b) => {
            for (const c of OVERLAY_CLASSES) b.classList.remove(c);
        });

        // Base pass: every keyed face from the spec, through the one resolver.
        KEYFACE_LIST.forEach((item) => {
            const btnName = item[0];
            const btn = hostEl(`button[data-func="${btnName}"]`);
            if (!btn) return;

            const key = keyById(btnName);
            const face = faceFor(key, stateIndex, overlay);
            if (!face) return;

            // The label needs no special case: the cursor pair's history-step
            // arrows are a line-mode promise, carried by the ALG and CMD
            // overlays' Inv patch - the base spec's Inv slot is empty, so the
            // pair falls back to its plain glyphs in RPN by the same chain
            // every other key uses.
            const label = face[0];
            const idx = faceStateFor(key, stateIndex);

            setLabel(btn, label);
            btn.setAttribute('onclick', face[1]);
            // The tints ask the key, not the index: a latch tints a key only
            // where it actually changes what the key renders. Deriving the tint
            // from the resolved index instead would paint every key the bed
            // leaves identical under the latches - the programmer bed's four
            // logic keys take Inv's tint while their cap never moves.
            const varies = keyVariesUnder(key, overlay);
            updateButtonVisuals(btn, fnMode && varies.fn,
                                invMode && varies.inv);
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
                // The tint is decided once, in the keyed-face pass above, by
                // asking the key whether each latch changes what it renders -
                // and that pass already sees this bed's overlay. Nothing here to
                // undo: an overlay that wants a key's tint stripped says so with
                // ov.strip, and a key whose cap does not move was never tinted.
            }
            // The ENTER cap: it carries no data-func of its own. The overlay
            // changes only the LABEL (CMD's SPACE/ENTER); the handler is the
            // spec base here too, because a key the menu repainted to
            // menuOk()/menuTextEnter() would otherwise keep that handler and
            // the calculator's ENTER would never fire.
            const enter = hostEl('.btn-enter');
            if (enter) {
                // Under the alpha bed the cap's handler is the bed's own: the Fn
                // page latch turns it into Run (the bed has no machine Fn to
                // read). Every other bed keeps the plain handleEnter.
                enter.setAttribute('onclick', alphaOn() ? 'alphaHandleEnter()' : 'handleEnter()');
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

        // The programmer bed's dimming pass. A key that cannot act in the live
        // state is dimmed rather than removed: the hex digits sleep outside HEX,
        // and the number pad's out-of-base digits sleep in OCT and BIN. Dimming
        // (not blanking) keeps the bed's geometry honest - the cap is still there,
        // the machine simply will not answer it.
        if (progOn()) {
            // The bed's dimming pass runs for the programmer bed under any
            // entry mode - including CMD riding in the bed, where the dimmed
            // keys are the line's inert digits.
            // The hex letters sleep outside HEX - and in the bit grid they sleep
            // in EVERY base: the grid's pad is 0/1 and the cursor pair, full
            // stop, whatever the display mode is.
            const hexOnly = ['sin', 'cos', 'tan', 'sqrt', 'recip', 'pi'];
            hexOnly.forEach((f) => {
                const b = hostEl(`button[data-func="${f}"]`);
                if (b && (prefs.progBase !== 'hex' || bitFlipActive()))
                    b.classList.add('prog-dim');
            });
            KEYPAD_CELLS.forEach((k) => {
                if (!k.reg) return;
                const b = hostEl(`button[data-reg="${k.reg}"]`);
                if (b && !digitOkForBase(k.reg)) b.classList.add('prog-dim');
            });
            // ± sleeps in the unsigned bed: an unsigned word has no negative, so
            // the sign flip has nothing to flip to. Dimming it (rather than
            // leaving it live to refuse with ERR) makes the dead end visible
            // before the press - the same 'the machine will not answer this'
            // language the out-of-base digits use. It also sleeps in the IP
            // view: an address is unsigned by the view's own gate, so the key
            // is dimmed there too (the gate's unsigned state already covers it
            // - the same rule, stated once more so the IP case is never read as
            // an oversight). Under CMD it never sleeps: ± flips the sign of the
            // LINE's text (the line-mode idiom), and the machine's live
            // signedness has nothing to do with that.
            const negBtn = hostEl('button[data-func="neg"]');
            if (negBtn && !prefs.progSigned && !cmdOn()) negBtn.classList.add('prog-dim');
            // The signedness key sleeps in the IP view for the same reason: the
            // view gates the word unsigned, so Sgn/Unsg has nothing to toggle.
            const sgnBtn = hostEl('button[data-func="EE"]');
            if (sgnBtn && prefs.progBase === 'ip') sgnBtn.classList.add('prog-dim');
            // The width key sleeps in the IP view for the same rule's other
            // half: the address view is exactly one word wide by definition - a
            // 32-bit IPv4 address - so the ring has no width to offer there.
            // Leaving the view restores the width the word wore before entering.
            const widthBtn = hostEl('button[data-func="degRad"]');
            if (widthBtn && prefs.progBase === 'ip') widthBtn.classList.add('prog-dim');
            // THE DOT KEY. Unlatched it is a character, and only the IP view has
            // one (the octet separator), so it sleeps in every other base. While
            // the bit grid is live it sleeps there too: the grid owns the entry
            // surface, and its door is Fn+'.' (the cap reads '0b' under Fn and
            // never sleeps while the latch is on). Latched (Fn) it is the grid's
            // door in every base and never sleeps - EXCEPT under CMD, where the
            // grid is suppressed altogether (there is no word to lay out): the
            // door never opens, so the cap stays '.' under the latch and the key
            // keeps sleeping.
            const dotBtn = hostEl('#key-dot');
            if (dotBtn && (cmdOn() || !fnMode) &&
                (prefs.progBase !== 'ip' || bitFlipActive()))
                dotBtn.classList.add('prog-dim');
            // ⌫ sleeps in the bit grid: the grid's edit is the cell taps and the
            // 0/1 keys, and backspace has nothing defined to delete there (see
            // handleBackspace). Dimmed like the other keys the grid stands down.
            const bsBtn = hostEl('#key-bs');
            if (bsBtn && bitFlipActive()) bsBtn.classList.add('prog-dim');
        }

        // The Fn/Inv keys themselves: light their corner LED while locked, and
        // reset their handler. They carry no data-func (selected by class), so
        // the keyed-face pass above never touches them - an overlay (the alpha
        // field's alphaShift/alphaFn) that left a handler behind would otherwise
        // stick, and the latches would stop working after the menu closed.
        const fnBtn = hostEl('button.btn-fn');
        const invBtn = hostEl('button.btn-inv');
        // Under the alpha bed the two latches are the BED's own pages, not the
        // machine's: Inv flips the case page, Fn the symbol page, and neither
        // lights the calculator's LED (the bed has its own signal). Every other
        // bed resets them to the machine latches, exactly as before.
        if (fnBtn) {
            // Under the bed the LED follows the BED's page latch, exactly the
            // signal the naming field gives; every other bed shows the machine's.
            fnBtn.classList.toggle('mod-armed', alphaOn() ? alphaFn : fnMode);
            fnBtn.setAttribute('onclick', alphaOn() ? 'alphaFnToggle()' : 'toggleFn()');
        }
        if (invBtn) {
            invBtn.classList.toggle('mod-armed', alphaOn() ? alphaCase : invMode);
            invBtn.setAttribute('onclick', alphaOn() ? 'alphaShift()' : 'toggleInv()');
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

        // The dot key's FACE is data now: the spec carries '.' and the
        // programmer overlay's dot entry carries '0b' under Fn, so the base
        // and overlay passes above already painted it - in the programmer bed
        // only, which is where the bit grid lives. All that is left here is the
        // armed glow, which is the grid's own state, not the latch's: it lights
        // while the grid is live.
        const dotBtn = hostEl('#key-dot');
        if (dotBtn) dotBtn.classList.toggle('bitflip-on', bitFlipActive());

        // The alpha bed owns the last word: its data table paints every key it
        // names - glyphs, digits, dot, controls, LEDs - over whatever the passes
        // above left, so the bed is one coherent paint, never a stack of patches.
        if (alphaOn()) paintAlphaBed();

        // Shortcut badges follow the face that was just painted - same index,
        // same moment, so cap and badge can never be seen disagreeing.
        paintKbdHints(stateIndex);
        // The undo / redo dimming reads the same latch state, so it rides this
        // repaint (see updateUndoDim; runOp and AC also call it directly).
        updateUndoDim();
    }

    // The undo / redo faces of edit sleep while their log is empty: a press that
    // would only refuse is visibly inert before it happens, the same language the
    // out-of-base digits and the empty-register tags use. Only the Fn (undo) and
    // Fn+Inv (redo) faces can be empty - edit and Lst X are always live. This is
    // a pure function of the latch state and the two log depths, so it is cheap
    // enough to call from runOp and AC as well as from the full repaint: the
    // dimming is then always accurate the moment a log fills or empties, not just
    // at the next latch toggle.
    function updateUndoDim() {
        const btn = hostEl('button[data-func="edit"]');
        if (!btn) return;
        const state = 1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0);
        const logEmpty = (state === 3 && Eng.undoDepth() === 0)
                      || (state === 4 && Eng.redoDepth() === 0);
        btn.classList.toggle('log-dim', logEmpty);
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
        // Fn+Inv on the pair is the programmer bed's user-type carousel: it
        // steps U -> T -> O -> U (the right arrow forward, the left arrow
        // backward - the standard carousel direction), and the caps relabel to
        // the next state in that direction on every step. It is judged BEFORE
        // Fn, because Fn alone is the base ring and Fn+Inv must not fall into
        // it. The carousel is the programmer bed's alone: outside it (or under
        // CMD, where the bed's word state does not govern entry) the pair keeps
        // its Fn/base-ring meaning.
        if (fnMode && invMode && progOn() && !cmdOn()) { cycleStampMode(dir); return; }
        // Fn on the pair is the ring for whichever calculator mode is live:
        // the base ring in programmer mode, the fraction view otherwise. The
        // ring keeps precedence over the bit grid's selection walk - the pair
        // is two controls at once (walk / ring), told apart by the latch, the
        // same grammar every other latched pair uses. The ring re-reads the
        // entry in the old base and rewrites it in the new one, so a word set
        // bit by bit survives the base change intact.
        if (fnMode)            { if (progOn()) cycleProgBase(dir); else cycleFracMode(dir); return; }
        // The bit grid owns the bare pair while it is live: the keys walk the
        // cells (the caret's muscle memory carries over to the grid), and the
        // digit keys set the selected cell (see bitSetDigit in appendNum).
        if (bitFlipActive()) { bitSelMove(dir); return; }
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
        // Programmer bed: ± flips the sign of the word in the line, whatever the
        // base - the entry is read in the live base (parseEntryText) and written
        // back as a signed magnitude (progEntryText), so ± works on hex digits
        // exactly as it does on decimal ones. The old path parsed with Decimal,
        // which threw on a hex letter and left ± inert; this is the defined path.
        // An unsigned word has no negative, so ± is refused there with ERR.
        if (progOn()) {
            // An unsigned word has no negative, so ± has nothing to flip to: the
            // key is DIMMED in the unsigned bed (see updateButtonStates) so the
            // refusal is never a surprise, and the ERR below is the belt to that
            // braces. The bit grid is NOT exempt - ± flips the word's sign there
            // exactly as it does in the text line, and the grid then shows the
            // new pattern (the top bit IS the sign, so flipping the value is
            // flipping that bit and the MSB with it).
            if (!prefs.progSigned) { flashErr(); return; }
            if (currentInput === "" || currentInput === "-") {
                const armed = pendingNegative || currentInput === "-";
                currentInput = "";
                cursorPos = 0;
                pendingNegative = !armed;
                updateDisplay();
                return;
            }
            const v = parseEntryText(currentInput);
            if (v === null || !Eng.progFits(v.neg())) { flashErr(); return; }
            currentInput = progEntryText(v.neg());
            cursorPos = currentInput.length;
            pendingNegative = false;
            anchorEntryStart();
            updateDisplay();
            return;
        }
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
        // The bit grid is not a text line: backspace would edit the pending
        // literal underneath while the glass shows bits, and the value would
        // re-render as bits that seem to switch off at random. The grid's edit
        // is the cell taps and the 0/1 keys - there is nothing for backspace to
        // delete, so it stands down (the key is dimmed in the grid too; this is
        // the belt for the hardware Backspace key, which has no dimming of its
        // own). C still clears the whole word.
        if (bitFlipActive()) return;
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
        // The committed value lands on the stack - a stack move, so it is marked.
        // algEvaluate is atomic (a refusal returns above, before this line), so
        // the mark is always a real evaluation.
        markUndo(() => { try { Eng.push(r.value); } finally { lastCalc = false; } });
        algPushHistory(expr);
        algExitSelection();          // a committed formula ends selection
        algHistIdx = 0;               // the ring's head is the newest again
        currentInput = ''; cursorPos = 0;
        syncWordState();             // a macro inside the formula can set modes
        updateDisplay();
        updateAnnunciators();        // the formula can wrap the word: the OVF lamp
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
    // The three movers are repainted as ( ) , ; the other two go BLANK. The
    // hardware characters that answer to those caps live in MODE_OVERLAYS.alg
    // as data (kbd + sleep), so the cap, the badge and the press all read the
    // same entry.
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

    // The mode-switch line clear: the entry line is emptied whatever it holds.
    // A half-typed line belongs to the mode being left - the target mode opens
    // on a clean line, with no evaluation, no commit and no refusal.
    function clearLineForModeSwitch() {
        currentInput = '';
        cursorPos = 0;
        pendingNegative = false;
    }

    // Hand the keyboard to the line. A mode that types (CMD, the alpha bed)
    // needs the document to own the keyboard: a keypad button that still holds
    // focus would swallow Space and Enter as its own activation (letters pass
    // straight through a focused button, which is why only those two keys fail),
    // and a pop-out window that lost OS focus takes nothing at all. Blur any
    // focused control and re-assert focus on the host window - the same window
    // the device lives in now, the tab or the pop-out - so the very next key
    // lands in the line. Safe to call anywhere: blurring the body is a no-op.
    function focusLineKeyboard() {
        try {
            const active = hostDoc() && hostDoc().activeElement;
            if (active && typeof active.blur === 'function' && active !== hostDoc().body)
                active.blur();
            hostWindow().focus();
        } catch (e) { /* a focus quirk must never break the mode switch */ }
    }

    // --- the toggle itself -------------------------------------------------
    // Every direction of the switch clears the entry line whatever it holds:
    // the target mode gets a clean line.
    function toggleEntryMode() {
        cancelStoArm();
        clearLineForModeSwitch();
        if (prefs.entryMode === 'alg') {
            algHistIdx = 0;           // the ring's head is the newest again
            prefs.entryMode = 'rpn';
        } else {
            prefs.entryMode = 'alg';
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
    // The prefix a numeric token carries when the programmer bed's ring spells
    // it in a non-decimal base. Decimal carries none: a bare token in the line
    // is always the number it reads as, whichever base the ring sits on.
    const CMD_BASE_PREFIX = { dec: '', hex: '0x', oct: '0o', bin: '0b', ip: '' };

    // The sentinel that marks a built-in token in the line (the engine's own
    // constant, so the two can never disagree). Declared before the first use
    // (cmdWidthToken) so no call can meet it in its temporal dead zone.
    const CMD_SENT = Eng.CMD_SENTINEL;

    // Is the cursor sitting inside or immediately after a run of digits (or a
    // base prefix the keypad itself just typed)? Then the next digit extends
    // the token; anywhere else a typed digit starts a new one and carries the
    // prefix. ('b' is a digit by the first test - '0b' is caught there; '0x'
    // and '0o' need the second.)
    function cmdInNumToken() {
        const s = currentInput, i = cursorPos;
        if (i === 0) return false;
        if (/[0-9a-fA-F]/.test(s[i - 1])) return true;
        return i >= 2 && s[i - 2] === '0' && (s[i - 1] === 'x' || s[i - 1] === 'o');
    }

    // The width key in the programmer bed under CMD. A standalone value left
    // of the cursor - 0, 8, 16, 32 or 64, spelled in any base the ring can
    // write (16, 0x10, 0b10000 and 0o20 are all w16) - is replaced by the
    // mode token that names it. The w value is ALWAYS decimal: it is a
    // function name, not a number in the live base. The token must be
    // standalone (the line's start or a space before it) and the cursor must
    // sit at its end or at a space after it; with no such value the key does
    // nothing - the same silence as any press the state has no use for.
    function cmdWidthToken() {
        const s = currentInput, i = cursorPos;
        if (i < s.length && s[i] !== ' ') return;
        const m = /(0[xbo])?([0-9a-fA-F]+)$/i.exec(s.slice(0, i));
        if (!m) return;
        const tok = m[0];
        const at = i - tok.length;
        if (at > 0 && s[at - 1] !== ' ') return;
        let val;
        if (m[1]) {
            const p = m[1][1].toLowerCase();
            val = parseInt(tok.slice(2), p === 'x' ? 16 : p === 'o' ? 8 : 2);
        } else {
            val = parseInt(tok, 10);   // bare digits: decimal, ring or no ring
        }
        if ([0, 8, 16, 32, 64].indexOf(val) < 0) return;
        cmdExitSelection();
        // The width token is a built-in mode verb, so it carries the hidden
        // sentinel like any other: atomic to the cursor, italic on the glass.
        const rep = CMD_SENT + 'w' + val;
        currentInput = s.slice(0, at) + rep + s.slice(i);
        cursorPos = at + rep.length;
        updateDisplay();
    }

    // Render [from, to) of the CMD line for the LCD: the hidden sentinel is
    // dropped, and the built-in word that follows it is wrapped in <i> so the
    // machine's own vocabulary reads apart from a user's words. Everything else
    // - user labels, @names, strings, braces, numbers - paints verbatim. The
    // sentinel never reaches the screen: it is editing furniture.
    function cmdEntryHtml(from, to) {
        const s = currentInput;
        let out = '';
        let i = Math.max(0, from);
        // `to` omitted means "to the end of the line" - the caller splits the
        // line at the caret, so the half after it has no upper bound of its own.
        const end = (to === undefined) ? s.length : Math.min(s.length, to);
        while (i < end) {
            if (s[i] === CMD_SENT) {
                // The sentinel opens a built-in. It is editing furniture and
                // NEVER painted: step past it, then italicize the word and its
                // trailing space (clamped to this half's `end`). The caret can
                // never rest inside a unit, so a split here only ever happens
                // at a unit's edge.
                const wordStart = i + 1;
                let j = cmdWordEnd(i);
                if (j < s.length && s[j] === ' ') j++;
                j = Math.min(j, end);
                out += '<i>' + escHtml(s.slice(wordStart, j)) + '</i>';
                i = j;
            } else if (s[i] === '\n') {
                // The line's own newline: the BUFFER holds the character
                // (ASCII 10, what the executors read as whitespace), the glass
                // shows the mark - the single-row line stays one row.
                out += '<span class="cmd-nl">\u21B5</span>';
                i++;
            } else {
                out += escHtml(s[i]);
                i++;
            }
        }
        return out;
    }

    // Does this token carry the built-in sentinel? A leading sentinel marks a
    // built-in; anything else (a user word, an @name, a string, a brace) does
    // not and edits character by character.
    function cmdIsAtomicToken(t) { return !!t && t.pos >= 0 && currentInput[t.pos] === CMD_SENT; }

    function cmdInsertToken(txt) {
        cmdExitSelection();        // a real edit ends the history walk
        // A BUILT-IN word becomes one UNIT: a leading space (only if the line
        // does not already have one - never two), the hidden sentinel, the word,
        // and a trailing space. The unit is what the cursor skips and what
        // backspace deletes whole; the spaces are part of the unit so the caret
        // can never stand between the word and its delimiter. A user word or
        // structural glyph is plain text and keeps the old auto-spacing.
        // The sentinel is stripped before the line is ever executed, copied or
        // stored (see cmdCommitLine / handleFsto / entryCopyText).
        const builtIn = Eng.cmdIsBuiltin(txt);
        const before = currentInput.slice(0, cursorPos);
        const after = currentInput.slice(cursorPos);
        if (builtIn) {
            // Land the caret on a unit boundary first: a unit never has the
            // caret inside or glued to it, so inserting here is always clean.
            const p = cmdUnitBoundary(cursorPos);
            const b = currentInput.slice(0, p);
            const a = currentInput.slice(p);
            // The unit ALWAYS carries its leading and trailing space (the
            // delimiter is part of the word, never a separate character): the
            // leading space is omitted only when the unit opens the line, and
            // the trailing only when it closes the line - everywhere else both
            // are present, so the caret can never stand between the word and
            // its delimiter.
            // The unit ALWAYS carries its leading and trailing space: the
            // delimiter is part of the word, never a separate character the
            // caret can stand beside. The leading space is omitted only when the
            // unit opens the line; the trailing space is ALWAYS present, so the
            // next token never fuses into the word (the old "sin3" trap) and the
            // caret always lands past a delimiter it can walk away from.
            // The leading space is the unit's own delimiter: it is present
            // unless the unit opens the line OR the text before it already ends
            // with a space (the previous unit's trailing space) - never two.
            const lead = (b === '' || b.endsWith(' ')) ? '' : ' ';
            const trail = ' ';
            currentInput = b + lead + CMD_SENT + txt + trail + a;
            cursorPos = p + lead.length + 1 + txt.length + trail.length;
            updateDisplay();
            return;
        }
        let ins = (before !== '' && !/\s$/.test(before) ? ' ' : '') + txt + ' ';
        currentInput = before + ins + after;
        cursorPos += ins.length;
        updateDisplay();
    }

    // --- the built-in unit ---------------------------------------------------
    // A built-in occupies ONE unit: an optional leading space, the sentinel,
    // the word, and an optional trailing space. The caret may sit at a unit's
    // edges but never inside it, and backspace removes the whole unit. These
    // helpers find a position's unit so every editor agrees on what a unit is.

    // The index just past a built-in word opened by the sentinel at i.
    function cmdWordEnd(i) {
        let j = i + 1;
        while (j < currentInput.length && !/\s/.test(currentInput[j])) j++;
        return j;
    }

    // The span of the built-in unit nearest position p, or null when p is not
    // glued to one. A unit is [start, end): an optional leading space, the
    // sentinel, the word, and an optional trailing space. "Glued" means the
    // caret sits on the unit's leading space, on its sentinel, inside its word,
    // or on its trailing space - every position from the unit's first character
    // through its last. Free text (a digit, a user word, a brace) glues to
    // nothing and returns null.
    function cmdUnitAt(p) {
        const s = currentInput;
        p = Math.max(0, Math.min(s.length, p));
        // The unit's own span: an optional leading space, the sentinel, the
        // word, and an optional trailing space. The caret "glues" to the unit
        // when it rests anywhere from the leading space through the trailing
        // space - every position the unit itself occupies. The position just
        // past the trailing space is free ground (the next token's landing
        // spot), not inside.
        for (let k = 0; k < s.length; k++) {
            if (s[k] !== CMD_SENT) continue;
            const start = (k > 0 && s[k - 1] === ' ') ? k - 1 : k;
            let end = cmdWordEnd(k);
            if (end < s.length && s[end] === ' ') end++;
            // The unit occupies [start, end). The caret glues when it rests on
            // the leading space, the sentinel, the word, or the trailing space
            // (position end - 1). The position AT `end` is free ground - the
            // next token's landing spot, just past the unit's last character -
            // so it is NOT inside: a digit typed there lands after the unit,
            // never wedged into its trailing delimiter.
            if (p >= start && p < end) return { start, end };
        }
        return null;
    }

    // Snap a raw cursor position to the nearest unit boundary: on or inside a
    // unit the caret moves to the unit's nearer edge, so it can never rest
    // within a built-in. Free positions are returned unchanged.
    function cmdUnitBoundary(p) {
        const u = cmdUnitAt(p);
        // The unit's edges are FREE ground: the caret at `start` sits before
        // the unit (between it and whatever precedes), and at `end` sits after
        // it. Only positions STRICTLY inside [start, end) snap - to the nearer
        // edge - so an insert or a digit landing on an edge stays outside the
        // unit instead of being pulled into its delimiter.
        if (!u) return p;
        if (p <= u.start || p >= u.end) return p;
        const mid = (u.start + u.end) >> 1;
        return p < mid ? u.start : u.end;
    }

    // ENTER's plain job in CMD: the delimiter itself, at the cursor. The line
    // is space-DELIMITED, so one space is one delimiter: a second space in a
    // row is refused (ERR), never swallowed - deliberate, not collapsed. The
    // tokenizer already ignores runs of spaces; the refusal is about the line
    // reading exactly as typed.
    function cmdInsertSpace() {
        // A built-in's own delimiter is part of its unit, not a free space: the
        // check reads the snapped position so a unit's trailing space is never
        // mistaken for a second delimiter the user typed.
        const p = cmdUnitBoundary(cursorPos);
        if (currentInput[p - 1] === ' ' || currentInput[p] === ' ')
        {
            refuse('Double space');
            return;
        }
        cmdExitSelection();        // a real edit ends the history walk
        currentInput = currentInput.slice(0, cursorPos) + ' ' + currentInput.slice(cursorPos);
        cursorPos++;
        updateDisplay();
    }

    // The alpha bed's \u21B5 key: files the line's own newline at the cursor.
    // ENTER runs the line, so a newline needs a key of its own - the bed's
    // \u00B1/Esc cap wears it in the single-row line view. The buffer holds the
    // character (ASCII 10); the executors read it as whitespace and comments
    // end at it; the glass paints it \u21B5 (see cmdEntryHtml). A newline is
    // structure, not a delimiter with a refusal of its own: blank lines and
    // runs of them are legal whitespace, exactly as the tokenizer reads them.
    function alphaInsertNewline() {
        cmdExitSelection();        // a real edit ends the history walk
        currentInput = currentInput.slice(0, cursorPos) + '\n' + currentInput.slice(cursorPos);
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

        // A space that belongs to a built-in unit is NOT a free character: it
        // is the unit's own delimiter, and deleting it alone would leave the
        // caret glued to the bare word (the next digit then fuses - the "sin3"
        // trap). A press on a unit's trailing space - or anywhere on or beside
        // the unit - removes the WHOLE unit, spaces and marker included.
        {
            const uBefore = cmdUnitAt(cursorPos - 1);
            const uHere = cmdUnitAt(cursorPos);
            const u = uBefore || uHere;
            if (u) {
                currentInput = s.slice(0, u.start) + s.slice(u.end);
                cursorPos = u.start;
                updateDisplay();
                return;
            }
        }

        // A free space - or a newline, the line's other delimiter - is its own
        // character: one press removes one, and only one - never the token it
        // stood beside. But a delimiter between two tokens is the line's
        // grammar, and removing it fuses them: allowed only when the fusion
        // still reads (12 34 fuses to 1234, a number), refused when it does not
        // (0x1C 0xA3 would read 0x1C0xA3, no token at all). A line the
        // tokenizer cannot read yet (half-typed) edits character-wise, space
        // and all.
        if (s[cursorPos - 1] === ' ' || s[cursorPos - 1] === '\n') {
            if (toks) {
                const fused = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
                if (!Eng.cmdTokenize(fused).ok) {
                    refuse('That space separates tokens');
                    return;
                }
            }
            currentInput = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
            cursorPos--;
            updateDisplay();
            return;
        }

        // The token the cursor sits in or just past, if the line reads.
        let tok = null;
        if (toks) {
            for (const t of toks) {
                if (cursorPos > t.pos && cursorPos <= t.pos + t.len) { tok = t; break; }
            }
        }

        // A NUMBER is text you edit, not a unit you erase: one press steps one
        // character through it - decimal digits, hex letters, the dot and the
        // exponent of a decimal literal alike - so a digit can be corrected
        // in the middle of the token. The base prefix belongs to its digit
        // run and rides out with the last digit ('0x' never stands alone,
        // alone it is not a number); a press beside the prefix takes the pair
        // as the pair.
        if (tok && tok.kind === 'num') {
            const c = s[cursorPos - 1];
            const run = /(0[xbo])[0-9a-fA-F]*$/i.exec(s.slice(tok.pos, cursorPos));
            if (cursorPos === tok.pos + tok.len && run && run[0].length === 3 &&
                /[0-9a-fA-F]/.test(c)) {
                // The last digit of a prefixed token: the prefix leaves with it.
                currentInput = s.slice(0, cursorPos - 3) + s.slice(cursorPos);
                cursorPos -= 3;
            } else if (run && run[0].length === 2 && /[xXoObB]/.test(c)) {
                // The cursor stands beside the prefix: the pair leaves as the pair.
                currentInput = s.slice(0, cursorPos - 2) + s.slice(cursorPos);
                cursorPos -= 2;
            } else {
                currentInput = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
                cursorPos--;
            }
            updateDisplay();
            return;
        }

        // A built-in is ONE unit - leading space, sentinel, word, trailing
        // space - and a press anywhere on or beside it removes the WHOLE unit:
        // the caret can never sit between the word and its delimiter, so there
        // is no half-deleted built-in to clean up. Everything else - a user
        // word, an @name, a string, a brace, a comment - is text you edit: one
        // press steps one character, so a user-defined label can be corrected
        // letter by letter. An unreadable stretch (half-typed, or a probe the
        // tokenizer refuses) edits character-wise.
        const u = cmdUnitAt(cursorPos);
        if (u) {
            currentInput = s.slice(0, u.start) + s.slice(u.end);
            cursorPos = u.start;
        } else {
            currentInput = s.slice(0, cursorPos - 1) + s.slice(cursorPos);
            cursorPos--;
        }
        updateDisplay();
    }

    function cmdMoveCursor(dir) {
        const s = currentInput;
        const toks = cmdTokens();
        // The caret's world is binary: it rests at a UNIT boundary or on free
        // text, and never inside a built-in. A step either clears a whole unit
        // (when the caret is glued to one) or moves one character through free
        // text - a number, a user word, a brace - so a user label can still be
        // walked into and corrected. A line the tokenizer cannot read yet steps
        // character-wise.
        let pos = cursorPos;
        // The unit the caret is ON or INSIDE, if any. The unit's edges are free
        // ground, so a step from an edge does NOT clear the unit - it moves one
        // character; a step from inside clears the whole thing.
        const u = cmdUnitAt(cursorPos);
        if (u && cursorPos > u.start && cursorPos < u.end) {
            // Strictly inside: clear the whole unit. Left lands before the
            // unit's leading space; right lands past its trailing space.
            pos = (dir < 0) ? u.start : u.end;
        } else {
            // On free ground (including a unit's edges): one character.
            pos = cursorPos + dir;
        }
        pos = Math.max(0, Math.min(currentInput.length, pos));
        // The caret never rests strictly inside a built-in. A step that landed
        // there - off a unit's far edge into the NEXT unit's body - clears that
        // unit too, so one press never leaves the caret lodged within a word.
        const u2 = cmdUnitAt(pos);
        if (u2 && pos > u2.start && pos < u2.end) pos = (dir < 0) ? u2.start : u2.end;
        cursorPos = pos;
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
        // The line handed to the executor and to history is plain text: cmdRun
        // strips the sentinel defensively, but history and the empty-check must
        // see the same stripped form the user sees on the glass.
        const line = Eng.cmdStripSentinel(currentInput).trim();
        if (line === '') { currentInput = ''; cursorPos = 0; updateDisplay(); return true; }
        cmdExitSelection();          // a run ends selection either way
        lastCalc = true;
        // The run is atomic either way - a refusal rolls the stack back to where
        // it was - so marking around the whole run files exactly one step when
        // the line moved the stack, and nothing when it refused. Phase 5a: with
        // scriptEngine on the line goes through the Palice kernel's executor
        // (scriptRun -> executeTokens), which speaks the whole CMD vocabulary
        // plus the structural glyphs; off falls back to the engine's cmdRun.
        const useKernel = prefs.scriptEngine && window.PalHost &&
                          typeof PalHost.scriptRun === 'function';
        const before = Eng.snapshotNow();
        let r = markUndo(() => {
            try { return useKernel ? PalHost.scriptRun(line) : Eng.cmdRun(line); }
            finally { lastCalc = false; }
        });
        if (!r.ok) {
            refuse(r.error);
            cursorPos = Math.max(0, Math.min(currentInput.length, r.pos || 0));
            updateDisplay();
            return false;
        }
        // A run can leave the stack in a shape the glass cannot render (a
        // kernel marker - an unclosed '[' leaves its -2 on the stack - whose
        // heap lookup comes back empty). The refusal discipline owns it: roll
        // the stack back to where the line found it, light ERR, and keep the
        // line for editing - the same contract as any other refusal, never a
        // repaint that throws mid-frame and freezes the machine.
        try {
            updateDisplay();
            updateAnnunciators();        // the line can wrap the word: the OVF lamp
        } catch (e) {
            Eng.restoreSnapshot(before);
            refuse('Display error - line rolled back');
            updateDisplay();
            return false;
        }
        cmdPushHistory(line);
        cmdHistIdx = 0;              // the ring's head is the newest again
        currentInput = ''; cursorPos = 0;
        syncWordState();             // a line can set the word state (w8, ...)
        // The glass shows the CLEARED line: the repaint above ran before the
        // clear (it validates the stack while the line is still intact for the
        // rollback above), so the success path repaints again here - without
        // it the entry window keeps the run's text on screen until the next
        // key. The stack was just validated renderable and clearing the line
        // cannot unrender it, so this one needs no guard of its own.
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
    // Fn+Inv on the Deg/Rad key, painted ONLY on the RPN side of the
    // SCIENTIFIC bed. Both directions clear the entry line whatever it holds -
    // no line rides through the door. In ALG the key keeps its Sci/Eng Fn
    // face, and in the programmer bed its width ring, so the same press in
    // either stays that face's own action - the hardware shortcut 'X' under
    // both modifiers lands here and is routed the same way.
    function toggleCmdMode() {
        if (prefs.entryMode === 'alg') { toggleEng(); return; }
        if (prefs.calcMode === 'prog') { cycleProgBits(1); return; }
        cancelStoArm();
        clearLineForModeSwitch();
        if (prefs.entryMode !== 'cmd') {
            prefs.entryMode = 'cmd';
            // CMD entering the programmer bed: the line takes the semantics
            // with it - the machine starts at w0, and a bit operation refuses
            // until a width token runs in the line (setCalcMode does the same
            // on the way in; this is the door from the bed's own RPN side).
            if (progOn()) Eng.modeVerb('w0');
            // The line now types: hand the keyboard to the document so a
            // focused key can't swallow Space/Enter, and a pop-out that lost
            // OS focus takes the next key at all.
            focusLineKeyboard();
        } else {
            if (currentInput.trim() !== '' && !cmdCommitLine()) return;
            prefs.entryMode = 'rpn';
            // Leaving CMD on the programmer bed hands the width back to the
            // bed: the machine is in a word at the bed's width again, the
            // state the RPN bed's keys and lamps have always described.
            if (progOn()) Eng.modeVerb('w' + prefs.progBits);
        }
        // The display base follows the line in or out: decimal while CMD types,
        // the bed's own base again once it lifts.
        syncLineDisplayBase();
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
    // Anything that is NOT the calculator - the landing page, the
    // Fullscreen-API target, service-worker registration - stays on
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
    // (landing-copy, install-cta) keep calling `document`.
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
        // The welcome card travels with the device; its install strip does
        // not (it belongs to the tab, which holds the deferred prompt). Coming
        // home the strip returns if the offer is still live.
        syncInstallCta();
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
        let rowH = Math.max(LCD_MIN_ROW,
            Math.floor(avail / (shown + LCD_INPUT_HMULT)));
        let entryH = Math.max(14, Math.floor(rowH * LCD_INPUT_HMULT));
        // THE BIT-FLIP BED'S ENTRY BOX. In flip mode the entry window is a grid
        // of bit cells sized to FILL the window's width, so its type is a width
        // decision and the box must answer to it: the stacked 64-bit pair pins
        // the entry height at EVERY detent, and the stack rows give up the
        // difference (a detent too deep for the floor shows fewer lines, the
        // same rule the short-glass clamp above already uses).
        let bit = null;
        if (bitFlipActive()) {
            bit = bitFit(entryH);
            if (bit.stacked) {
                const need = Math.ceil(bit.fs * bit.rows * BIT_LINE_FACTOR)
                             + BIT_PAD_Y * 2;
                if (need > entryH) {
                    entryH = need;
                    while (shown > 1 &&
                           Math.floor((avail - entryH) / shown) < LCD_MIN_ROW) shown--;
                    rowH = Math.max(LCD_MIN_ROW,
                        Math.floor((avail - entryH) / shown));
                }
            }
        }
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
            font: font, entryFont: entryFont,
            bit: bit          // the grid's type metrics, flip mode only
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

    // A label's real rendered width: the union of every TEXT node's rects,
    // so the measurement is the ink the key actually draws. A Range over the
    // whole button would also catch element boxes - a full-width block child
    // (the word-width grid) reports the whole cell and would shrink the key
    // for space its text never uses. The probe is the fallback.
    function labelWidth(btn, label) {
        try {
            const r = document.createRange();
            const tw = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
            let left = Infinity, right = -Infinity;
            while (tw.nextNode()) {
                const n = tw.currentNode;
                if (!n.data.trim()) continue;
                r.selectNodeContents(n);
                for (const rc of r.getClientRects()) {
                    if (!rc.width) continue;
                    if (rc.left < left) left = rc.left;
                    if (rc.right > right) right = rc.right;
                }
            }
            if (right > left) return right - left;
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

        // The furniture above the card (the pop-out CTA row) is part of the
        // layout identity too: a browser that gains or loses the PiP API
        // changes the card's zoom budget, and the key must notice.
        const furn = hostRoot().classList.contains('can-pip') ? 'p' : '-';
        const key = (immersive ? 'F' : 'W') + (phone ? 'P' : 'D') + (wide ? '2' : '1')
                    + furn + ':' + vw + ':' + visible
                    + ':' + floors.top + '/' + floors.bottom + '/' + floors.side;
        if (key === lastLayoutKey) return;           // nothing moved -> no restyle
        lastLayoutKey = key;

        const rootEl = hostRoot();
        rootEl.classList.toggle('immersive', immersive);
        // Layout mode: exactly one of .phone / .desktop is on.
        const wasDesktop = rootEl.classList.contains('desktop');
        rootEl.classList.toggle('phone', phone);
        rootEl.classList.toggle('desktop', !phone);
        // The verdict moved: the install strips are phone-surface things.
        // Repaint only on an actual flip (a strip's paint is idempotent).
        if (wasDesktop !== !phone) syncInstallCta();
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
    // The font's advance width in EM, published for stackLine's gap conversion:
    // a 0.22em group gap is worth 0.22/advEm character advances. The 0.6 default
    // is Courier's nominal advance and errs on the side of counting gaps wider.
    let lcdAdvEm = 0.6;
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
        lcdAdvEm = adv / fontPx;
        return Math.max(1, Math.floor(box / adv));
    }

    // ------------------------------------------------------------------
    // THE BIT GRID'S TYPE (the entry line's bit-flip bed).
    //
    // In flip mode the entry window is a grid of tappable bit cells, and the
    // cells FILL the window's width: the widest row - 32 digit cells plus
    // their group gaps plus the 0b annotation - divided into the box is the
    // largest type the glass can hold. A single row (8/16/32 bits) also
    // answers to the box's height, so its type is the smaller of the two. The
    // STACKED pair (64 bits) is the width figure alone: its box is pinned to
    // whatever the width-fit type needs, at every detent (see lcdLayout),
    // because a pair that shrank to the detent's height would stop filling
    // the glass - the one thing this grid is for.
    //
    // Each cell's width is a FIXED em (BIT_CELL_EM), not the font's own
    // advance: the browser hints small-size advances to whole pixels, so the
    // glyph advance jumps a pixel at a time and no font size lands the pair on
    // the glass edge exactly (measured: 11px cells at 19px type, 12px at 20px -
    // a 34px stride on the total). Fixed em cells make the row's width a linear
    // function of the type size, so the fit is exact arithmetic and the grid
    // reaches the edge of the glass on every device.
    const BIT_LINE_FACTOR = 1.32;   // leading one pair of rows needs
    const BIT_PAD_Y = 3;            // breathing room above and below the grid
    const BIT_CELL_EM = 0.6;        // one bit cell's fixed width (em)
    // The grid's drawing width: the live entry window when it is laid out,
    // derived from the glass when it is not (the menu open hides it, and the
    // first layout pass runs before the window exists in flow).
    function bitBoxWidth() {
        const ev = hostId('entry-view');
        if (ev && ev.clientWidth > 0) return ev.clientWidth;
        const W = glassW(hostEl('.calculator'));
        const padX = Math.max(4, Math.round(W * LCD_PAD_X_FRAC));
        const chromeW = Math.max(14, W * LCD_ROW_CHROME_FRAC);
        return Math.max(40, W - 2 * padX - 8 - chromeW);
    }
    // The type size for the current word width and entry box height: the
    // width-fit figure, capped by the box's height for a single row. The
    // stacked pair takes the width figure untouched - lcdLayout pins the box
    // to it.
    function bitFit(boxH) {
        const w = prefs.progBits;
        const rows = w > 32 ? 2 : 1;
        const per = w / rows;                        // digits in the widest row
        const groups = Math.max(1, Math.ceil(per / 8));
        // The row's width in em: the digit cells and the group gaps. Linear in
        // the type size by construction.
        const eff = per * BIT_CELL_EM + 0.22 * (groups - 1);
        const fsW = bitBoxWidth() / eff;
        const fsH = (boxH - BIT_PAD_Y * 2) / (rows * BIT_LINE_FACTOR);
        return {
            fs: rows > 1 ? fsW : Math.max(LCD_MIN_FONT, Math.min(fsW, fsH)),
            rows: rows,
            stacked: rows > 1
        };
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
        // The bit grid's own type and leading (flip mode only; outside it the
        // grid is gone and the variables are inert).
        if (g.bit) {
            rs.setProperty('--bit-fs', g.bit.fs.toFixed(2) + 'px');
            rs.setProperty('--bit-line-h',
                           (g.bit.fs * BIT_LINE_FACTOR).toFixed(2) + 'px');
        } else {
            rs.removeProperty('--bit-fs');
            rs.removeProperty('--bit-line-h');
        }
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
        // The swipe strip is gesture furniture, not a key: no press shade,
        // no tick, no synthesised click - attachBedSwipe owns its touch.
        if (btn.classList.contains('btn-spacer')) return;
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
        // The IP view's invariant, enforced wherever prefs lands: if the base
        // is IP, the gate is armed over the loaded word and prefs carries the
        // gated 32/unsigned state. Boot, session restore and the backup and
        // settings imports all flow through here, so a restart into the view
        // behaves exactly like cycling into it. Idempotent while the view is
        // live - the gate stays armed, the word stays gated.
        if (prefs.progBase === 'ip' && !ipGate) {
            ipGate = { bits: prefs.progBits, signed: prefs.progSigned };
            prefs.progBits = 32;
            prefs.progSigned = false;
        }
        applyEnginePrefs();
        // The engine's formatter and eligibility gate read their own copy of the
        // word state, so it is handed over before anything paints.
        applyProgState();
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
        // One bed's lamps at a time: each bed's group is the only one on the
        // strip, so neither pays for the other's dark slots.
        const prog = prefs.calcMode === 'prog';
        const sciG = hostId('ann-sci-group');
        const progG = hostId('ann-prog-group');
        if (sciG) sciG.hidden = prog;
        if (progG) progG.hidden = !prog;
        // Every mode shows BOTH of its states: exactly one lamp of each pair
        // is always lit. Angle and notation are the scientific bed's business:
        // a word has no angle and no exponent.
        set('ann-deg', !prog && Eng.getAngleMode() === 'deg');
        set('ann-rad', !prog && Eng.getAngleMode() === 'rad');
        set('ann-eng', !prog && prefs.engNotation);
        set('ann-sci', !prog && !prefs.engNotation);
        // One lamp, two rings. It names the live display mode and is never dark:
        // the fraction view in the scientific bed, the number base in the
        // programmer bed. Same slot, same "always lit" rule.
        const av = hostId('ann-view');
        if (av) av.textContent = prog
            ? (PROG_BASE_LABEL[prefs.progBase] || 'DEC')
            : (FRAC_LABEL[prefs.fracMode] || 'DEC');
        // The word state and the wrap flag. The OVF lamp is lit only after an
        // operation actually wrapped, and the next key that changes the word
        // clears it.
        set('ann-bits', prog);
        const ab = hostId('ann-bits');
        // The lamp names the LIVE word - the width arithmetic is actually at -
        // not the ring's setting. On the RPN bed the two agree (the ring IS
        // the width). Under CMD the line owns the width and the machine
        // starts at w0: the lamp says 0 until a width token runs, so it never
        // promises a width a bit operation would refuse.
        if (ab) ab.textContent = prog
            ? (Eng.getWordOn() ? String(Eng.progState().bits) : '0')
            : '';
        set('ann-ovf', prog && Eng.getProgOvf());
        // The entry-mode lamp: ONE shared slot whose TEXT names the mode,
        // lit only while that mode is live (RPN is the home mode and needs no
        // lamp). Scientific only: the lamp rides the scientific annunciator
        // group, and the programmer bed signals a live line with the entry
        // window's wash instead - the CMD door on its mode key reaches the
        // line from either bed (see the prog overlay's degRad face).
        const ae = hostId('ann-entry');
        if (ae) {
            ae.textContent = prefs.entryMode === 'cmd' ? 'CMD' : 'ALG';
            ae.classList.toggle('on', !prog &&
                (prefs.entryMode === 'alg' || prefs.entryMode === 'cmd'));
        }
        // The entry-mode wash: while a line mode is live the entry window
        // wears that mode's tint - CMD cobalt blue, ALG pine green - the
        // composing surface's own color. The orange on level 0 says 'just
        // computed'; the wash says 'you are composing on this', and the hue
        // says which paradigm is listening. Same wash idiom as .stack-0-val,
        // the other side of the wheel from every other signal on the glass.
        // The CMD wash stays lit in the programmer bed: there it is also the
        // standing signal that the bed is serving the line - the keybed says
        // WHICH bed, the wash says the line is live. RPN is home and wears no
        // wash.
        const ev = hostId('entry-view');
        if (ev) {
            ev.classList.toggle('cmd-wash', prefs.entryMode === 'cmd');
            ev.classList.toggle('alg-wash', prefs.entryMode === 'alg');
        }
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

    // ==================================================================
    // PROGRAMMER MODE - integer words, the bit operations, and a base ring
    // that shares the fraction ring's controls. The fraction view is a render
    // lens: cycling DEC/MIX/FRA never changes a stored value. The BASE ring is
    // different - it decides how a value is WRITTEN, so cycling it re-renders
    // the entry line and every stack level. Neither ring ever destroys a value.
    //
    // The mode is a profile like ALG and CMD: one predicate, one overlay, and
    // the declarative painter does the rest.
    // ==================================================================
    function progOn() {
        return prefs.calcMode === 'prog' && !menuOpen;
    }
    // The alpha bed is live on its own mode flag, and it is a CMD-only bed:
    // the script glyphs it types have no meaning on the RPN/ALG lines.
    function alphaOn() {
        return prefs.calcMode === 'alpha' && !menuOpen;
    }
    // The base ring, in the order the right key walks it (left steps back).
    const PROG_BASE_LABEL = { dec: 'DEC', hex: 'HEX', oct: 'OCT', bin: 'BIN', ip: 'IP' };
    // The word widths the Mode key cycles, matching Eng.PROG_WIDTHS.
    const PROG_BITS_LABEL = { 8: '8', 16: '16', 32: '32', 64: '64' };

    // Push the live programmer state into the engine before any repaint: the
    // engine's formatter and its eligibility gate both read their own copy.
    function applyProgState() {
        Eng.setProg(prefs.calcMode === 'prog');
        Eng.setProgBits(prefs.progBits);
        Eng.setProgSigned(prefs.progSigned);
        Eng.setProgBase(prefs.progBase);
        Eng.setProgNegForm(prefs.progNegForm);
        syncLineDisplayBase();
    }

    // The stack display's base follows the LINE, not the bed, whenever a line
    // mode is live: CMD and the alpha bed both read the stack as plain decimals
    // whatever base the programmer bed happens to be showing - a script line is
    // not a word view. A value the program stamped with settype still reads at
    // its own base (that is the value's tag, which the override never touches).
    // Outside a line mode the override lifts and the bed's own base governs.
    // This only moves the DISPLAY base; it never touches the bed's remembered
    // setting or the word arithmetic, so leaving and re-entering a bed is exact.
    function syncLineDisplayBase() {
        Eng.setDisplayBase(cmdOn() ? 'dec' : null);
    }

    // The label a cursor key's Fn face wears in programmer mode: the base that
    // press moves TO, not the current one - the same promise the fraction ring
    // makes, and it must stay in step with cycleProgBase()'s ring.
    function progTargetLabel(dir) {
        const ring = progBaseRing();
        const i = Math.max(0, ring.indexOf(prefs.progBase));
        const next = ring[(i + dir + ring.length) % ring.length];
        return PROG_BASE_LABEL[next];
    }
    // Write the base ring's targets into the cursor pair's Fn faces. The pair
    // has one set of faces and two rings read them, so this is called by
    // whichever ring is live - see syncCursorLabels().
    function syncCursorProgLabels() {
        keyById('curL').faces[2][0] = progTargetLabel(-1);
        keyById('curR').faces[2][0] = progTargetLabel(1);
    }

    // --- the user-type carousel (Fn+Inv on the arrow pair, programmer bed) ----
    // A third control on the same pair, distinct from the base ring (Fn) and the
    // bit-grid walk (bare): Fn+Inv steps the user-type carousel U -> T -> O -> U.
    // The cap names the NEXT state in the press's direction, the same promise the
    // base and fraction rings make, and it relabels on every step. The carousel
    // lives in the pair's Fn+Inv face slot (faces[3]); the base ring lives in the
    // Fn slot (faces[2]) - separate slots, so the two rings never overwrite each
    // other's caps.
    //
    // The label a cursor key's Fn+Inv face wears: the state that press moves TO.
    function stampTargetLabel(dir) {
        return STAMP_MODES[(stampMode + dir + STAMP_MODES.length) % STAMP_MODES.length];
    }
    // Write the carousel's targets into the cursor pair's Fn+Inv faces. The pair
    // has one set of faces and the carousel reads them, so this is called by
    // cycleStampMode() and by the bed's face sync.
    function syncCursorStampLabels() {
        const L = keyById('curL'), R = keyById('curR');
        if (L && L.faces) L.faces[3] = [stampTargetLabel(-1), 'cursorKey(-1)'];
        if (R && R.faces) R.faces[3] = [stampTargetLabel(1),  'cursorKey(1)'];
    }
    // Step the carousel one state in `dir` (+1 forward U->T->O->U, -1 backward),
    // re-point the engine's display override (the "O" state), relabel the caps,
    // and repaint. The override is the engine's DISPLAY_TYPE_OVERRIDE flag; the
    // stamp itself is applied at entry time (handleEnter), not here.
    function cycleStampMode(dir) {
        stampMode = (stampMode + dir + STAMP_MODES.length) % STAMP_MODES.length;
        // The Override state is the only one the display reacts to: it suppresses
        // every tag. Untyped and Typed both leave the display reading each value's
        // own tag (Typed values carry one; Untyped ones carry none).
        Eng.setDisplayTypeOverride(STAMP_MODES[stampMode] === 'O');
        syncCursorStampLabels();
        updateButtonStates();
        updateDisplay();
    }
    // The pair has ONE set of Fn faces and two rings read them, so a single
    // dispatcher writes whichever ring is live. Calling the wrong one directly
    // is how a base ring would leave MIX painted on a key that cycles bases.
    //
    // This reads prefs.calcMode, NOT progOn(): the mode switch happens from a
    // MENU row, and the menu is still open at that instant, so progOn() would
    // answer false and paint the FRACTION ring onto a bed that had already
    // changed - leaving FRA/MIX on keys that cycle bases until something
    // happened to repaint them. The faces name the ring for the live mode, and
    // whether the menu happens to be covering the glass is not part of that.
    function syncCursorLabels() {
        if (prefs.calcMode === 'prog') {
            syncCursorProgLabels();
            syncCursorStampLabels();   // the carousel's Fn+Inv caps (prog bed only)
        } else {
            syncCursorFracLabels();
            // Outside the programmer bed the carousel does not exist: clear the
            // Fn+Inv face so the pair falls back to its Fn face (the fraction
            // ring), the way it always has.
            const L = keyById('curL'), R = keyById('curR');
            if (L && L.faces) L.faces[3] = null;
            if (R && R.faces) R.faces[3] = null;
        }
    }

    // The entry line's text as a number in the base named by prefs.progBase, or
    // null when it will not parse. Programmer entry is a plain integer literal in
    // that base - no point, no exponent; ± carries the sign. The caller is
    // responsible for calling this BEFORE it changes the base, so the text is
    // read in the base it was actually typed in.
    function parseEntryText(text) {
        const s = String(text).trim();
        if (s === '') return null;
        if (!progOn()) return null;
        // THE IP VIEW'S GRAMMAR: dotted octets, most significant first -
        // '192.168.1.1', and the shorter forms the word's width allows
        // ('192.168' at 16 bits, '192' at 8). An octet is 0-255 with no leading
        // zero beyond a lone '0'; the whole line is one unsigned 32-bit word.
        // The view is always unsigned, so there is no sign to carry.
        if (prefs.progBase === 'ip') {
            const oct = s.split('.');
            if (oct.length < 1 || oct.length > 4) return null;
            let bv = 0n;
            for (const o of oct) {
                if (!/^(0|[1-9][0-9]{0,2})$/.test(o)) return null;
                const n = Number(o);
                if (n > 255) return null;
                bv = (bv << 8n) | BigInt(n);
            }
            // The line names a word of its own octet count; the live width must
            // be able to hold it (the gate is 32, so 1-4 octets always fit).
            return new Decimal(bv.toString());
        }
        const radix = { dec: 10, hex: 16, oct: 8, bin: 2 }[prefs.progBase];
        if (radix === undefined) return null;
        // The digits this base can show: a letter in a base that has none, or an
        // 8 in binary, simply will not parse.
        const ok = prefs.progBase === 'hex' ? /^[+-]?[0-9A-Fa-f]+$/
                 : prefs.progBase === 'oct' ? /^[+-]?[0-7]+$/
                 : prefs.progBase === 'bin' ? /^[+-]?[01]+$/
                 : /^[+-]?[0-9]+$/;
        if (!ok.test(s)) return null;
        // Signedness-aware: an unsigned word has no negative, so a leading '-' is
        // not a literal this bed can read (± is refused there too, so the line
        // never carries one - but a pasted or hand-written one must not parse).
        if (s.charAt(0) === '-' && !prefs.progSigned) return null;
        const body = s.replace(/^[+-]/, '');
        const sign = s.charAt(0) === '-' ? -1 : 1;
        // Parsed as a BigInt, never through a JS number: parseInt hands back
        // a double, and any word wider than 2^53 loses its low bits on the
        // way (a 64-bit literal read this way came back wrong in the last
        // few digits - and the bit-flip grid reads the entry line on every
        // repaint). BigInt('0x'/'0o'/'0b'/dec) is exact at every width.
        try {
            let bv;
            if (radix === 10) bv = BigInt(body);
            else if (radix === 16) bv = BigInt('0x' + body);
            else if (radix === 8) bv = BigInt('0o' + body);
            else bv = BigInt('0b' + body);
            if (sign < 0) bv = -bv;
            return new Decimal(bv.toString());
        } catch (e) { return null; }
    }
    // A value as entry-line text in the live base: no prefix (the rail names the
    // base), no grouping, uppercase hex. A negative writes its two's complement
    // PATTERN, because a base literal has no sign - -1 in 8-bit hex is FF, and
    // reading it back gives the same value.
    // A value as entry-line text: the signed MAGNITUDE, never the 2's-complement
    // pattern. A negative word reads as '-' + its magnitude ('-7' in hex), which
    // is what makes Edit -> ENTER round-trip and what a human can read at a
    // glance; the pattern (0xF9 for -7) made the round-trip lossy and unreadable.
    // Unsigned words have no negative - the value IS the pattern - so they read as
    // the bare pattern. No prefix and no grouping: the line is an editable
    // literal, and the base is named by the annunciator and the gutter rail.
    function progEntryText(v) {
        if (!progOn() || prefs.progBase === 'dec') return storedText(v);
        // Magnitude guard: values too large for any word width fall back to
        // storedText rather than calling toFixed(0) on an absurd exponent.
        if (!(v instanceof Decimal)) v = new Decimal(v);
        if (v.e > 19) return storedText(v);
        // The IP view writes dotted octets - the same spelling the stack shows,
        // so a recalled value and a typed one read alike in the line.
        if (prefs.progBase === 'ip') return Eng.ipText(BigInt.asUintN(prefs.progBits, BigInt(v.toFixed(0))));
        const radix = { dec: 10, hex: 16, oct: 8, bin: 2 }[prefs.progBase];
        let bv;
        try { bv = BigInt(v.toFixed(0)); } catch (e) { return storedText(v); }
        const neg = prefs.progSigned && bv < 0n;
        const mag = neg ? -bv : bv;
        return (neg ? '-' : '') + mag.toString(radix).toUpperCase();
    }

    // ------------------------------------------------------------------
    // THE BIT-FLIP BED. The '.' key toggles it in every base of the programmer
    // bed: the entry window stops being a text line and becomes a grid of the
    // word's bits - grouped eight to a byte like the stack's binary rows, one
    // row up to 32 bits, two stacked rows at 64 - where every cell is a tap
    // target that flips that one bit. The grid is a VIEW of the entry line:
    // it renders the pending text's bit pattern, and a flip writes the new
    // pattern back into currentInput as a literal of the live base, so ENTER,
    // backspace, recall and the copy rail all keep working unchanged.
    function bitFlipActive() { return progOn() && bitFlipOn; }

    function toggleBitFlip() {
        bitFlipOn = !bitFlipOn;
        // Leaving the grid drops the selection with it: the ring belongs to the
        // grid, and a selection outliving it would light a cell that is gone.
        if (!bitFlipOn) bitSel = null;
        // The entry box's height is a layout decision in this mode (the
        // stacked pair pins it), so the glass re-resolves before the grid
        // repaints - and the dot key wears the mode's face with it.
        relayoutNow();
        updateButtonStates();
        updateDisplay();
    }

    // The pattern back as entry-line text in the live base. Decimal reads it
    // through the live signedness (a signed word's pattern -1 stays -1, the
    // grammar the decimal line uses); every word base writes the bare pattern,
    // exactly like the literals typed there.
    // The pattern back as entry-line text: read it as a VALUE under the live
    // signedness, then hand it to progEntryText so the grid, the entry line and
    // the stack all speak the one signed-magnitude grammar. (The grid edits bits;
    // this is the bit-pattern-to-text bridge.)
    function progPatternText(pat) {
        let v;
        if (!prefs.progSigned) {
            v = new Decimal(pat.toString());
        } else {
            const half = 1n << BigInt(prefs.progBits - 1);
            v = new Decimal((pat >= half ? pat - (half << 1n) : pat).toString());
        }
        return progEntryText(v);
    }

    // The pending entry line's bit pattern: the text parsed in the live base
    // and masked to the word, or zero when the line holds nothing parseable
    // (a half-typed sign, a cleared line) - the grid always shows a word.
    function entryPattern() {
        const v = parseEntryText(currentInput);
        if (v === null) return 0n;
        if (v.e > 19) return 0n;
        try { return BigInt.asUintN(prefs.progBits, BigInt(v.toFixed(0))); }
        catch (e) { return 0n; }
    }

    // The IP view's dot: the octet separator. It types between octets and
    // nowhere else - not at the head, not after a dot, not at the tail - and
    // the word the line names must still fit the live width (the gate is 32,
    // so four octets are the most the line can carry; a fifth dot is refused).
    function appendIpDot() {
        const snapIn = currentInput, snapCur = cursorPos;
        // The separator closes an octet, so it types only AFTER a digit and
        // never against another dot: '192.' is a legal half-typed address (the
        // next digit opens the next octet), but '..' or a leading '.' is not.
        // At the head of an empty line there is nothing to close, so it is
        // refused there too.
        const prev = currentInput.charAt(cursorPos - 1);
        const next = currentInput.charAt(cursorPos);
        if (!/[0-9]/.test(prev) || next === '.') { flashErr(); return; }
        currentInput = currentInput.substring(0, cursorPos) + '.' +
                       currentInput.substring(cursorPos);
        cursorPos += 1;
        // The word the line names must fit the live width. '192.' is not yet
        // a parseable word (it ends in a dot), so the gate only bites once
        // the next digit lands - but a line that IS a word and no longer fits
        // (a paste, a recall) is refused here too.
        const candidate = parseEntryText(currentInput);
        if (candidate !== null && !Eng.progFits(candidate)) {
            currentInput = snapIn; cursorPos = snapCur;
            flashErr();
            return;
        }
        updateDisplay();
    }

    function flipBit(index) {
        if (!bitFlipActive()) return;
        const w = prefs.progBits;
        if (!(index >= 0 && index < w)) return;
        const pat = entryPattern() ^ (1n << BigInt(index));
        currentInput = progPatternText(pat);
        cursorPos = currentInput.length;
        pendingNegative = false;
        // A tapped cell is the selected cell: the ring follows the finger, so
        // the digit keys and the pair carry on from wherever the tap landed.
        bitSel = index;
        bitSelRepaint();
    }

    // The grid's HTML: the 0b annotation beside the pair (the stack's own
    // grammar - the annotation is ink, not value), then one or two rows of
    // bit cells, each cell carrying its absolute bit index so the tap
    // listener never has to count. Digits run most-significant first; a
    // 64-bit word splits at half, the same byte boundary the stack's pair
    // uses.
    // No '0b' annotation here: the annunciator lamp already names the live
    // base (BIN), and the grid is unambiguous on its own - dropping it buys
    // the digits their width back. The base name rides in the gutter instead
    // (see the entry rail's paintEntryRail).
    function bitGridHtml() {
        const w = prefs.progBits;
        const pat = entryPattern();
        const per = w > 32 ? w / 2 : w;
        const row = (hi) => {
            let out = '', seen = 0;
            for (let i = hi; i >= hi - per + 1; i--) {
                if (seen > 0 && seen % 8 === 0) out += '<span class="grp"></span>';
                out += '<span class="bit-cell' + (i === bitSel ? ' sel' : '') +
                       '" data-bit="' + i + '">' +
                       (((pat >> BigInt(i)) & 1n) ? '1' : '0') + '</span>';
                seen++;
            }
            return '<span class="bit-row">' + out + '</span>';
        };
        const rows = w > 32 ? row(w - 1) + row(per - 1) : row(w - 1);
        return '<span class="bit-grid"><span class="bit-rows">' + rows + '</span></span>';
    }

    // The annunciator's cursor readout: while the grid is live AND a cell is
    // selected, the lamp names it (B0-B63, B0 = the LSB) so the walk can be
    // followed without watching an 11px cell. Dark whenever the grid is parked
    // or not live - the lamp and the ring rise and fall together, one source.
    function paintBitLamp() {
        const el = hostId('ann-bit');
        if (!el) return;
        const on = bitFlipActive() && bitSel !== null;
        el.classList.toggle('on', on);
        el.textContent = on ? 'B' + bitSel : '';
    }

    // --- the grid's cursor: select a cell, then SET it -----------------------
    // Touch taps are fine for a coarse edit, but a 64-bit word on a phone glass
    // is an 11px target per bit. The cursor pair therefore walks the GRID while
    // it is live (the same keys that move a text caret - the muscle memory
    // carries over), and the digit keys SET the selected cell's value instead
    // of typing a literal: '1' sets the bit on, '0' sets it off. Selection is
    // an absolute bit index, so the walk never has to know which row a cell
    // sits in. The grid draws most-significant first (MSB left, LSB right), so
    // the INDEX runs opposite to the arrow: the right key DECREASES it (toward
    // the LSB, the grid's right edge) and the left key INCREASES it (toward the
    // MSB, the left edge).
    //
    // The cursor PARKS. With no cell selected the grid is in its initial state
    // and the pair does nothing visible; the first press wakes it at the edge
    // OPPOSITE its direction of travel - the left arrow enters at the LSB (the
    // grid's right end) and walks leftward, the right arrow enters at the MSB
    // (the top row's left end) and walks rightward - so a press never lands on
    // a cell the next press would immediately leave. Walking off either end
    // PARKS the cursor again: one press past the far edge returns the grid to
    // its initial, selection-free state, which is how the walk is turned off.
    // Walking across a row boundary is the linear crossing a text caret makes
    // at a line wrap (LSB row's left end up to the MSB row's right end).
    function bitSelMove(dir) {
        const w = prefs.progBits;
        if (bitSel === null) {
            // Wake: each arrow meets the word at its own entry edge.
            bitSel = dir > 0 ? w - 1 : 0;
        } else {
            bitSel -= dir;
            // Past either edge: park (back to the initial state).
            if (bitSel < 0 || bitSel > w - 1) bitSel = null;
        }
        bitSelRepaint();
    }

    // The selection moved (or a tap landed on a cell): repaint the grid AND the
    // keypad. The 0/1 keys are dimmed exactly while the cursor is parked with no
    // cell selected (digitOkForBase reads bitSel), so the keys must follow the
    // selection - updateDisplay alone would leave the pad showing the old state.
    function bitSelRepaint() {
        updateDisplay();
        updateButtonStates();
    }

    // '0'/'1' while the grid is live: the value goes to the SELECTED cell (the
    // grid's whole promise - the digit is the bit's value, not a character),
    // and the selection stays put so a run of digits keeps setting the same
    // cell. With nothing selected yet the digit falls through to the ordinary
    // literal path, so typing a word by hand still works. Any other digit is
    // dimmed and inert in the grid (digitOkForBase) and never arrives here.
    function bitSetDigit(d) {
        if (bitSel === null) return false;
        const w = prefs.progBits;
        if (!(bitSel >= 0 && bitSel < w)) return false;
        const pat = entryPattern();
        const bit = 1n << BigInt(bitSel);
        const next = d === '1' ? (pat | bit) : (pat & ~bit);
        currentInput = progPatternText(next);
        cursorPos = currentInput.length;
        pendingNegative = false;
        updateDisplay();
        return true;
    }

    // The base ring as the live mode reads it: the four spelling bases under
    // CMD - the address view has no place in a line - and the full five
    // elsewhere. cycleProgBase and progTargetLabel read the same ring, so a
    // cap never promises a view the keys will not reach.
    function progBaseRing() {
        return cmdOn() ? Eng.PROG_BASES.filter((b) => b !== 'ip') : Eng.PROG_BASES;
    }

    function cycleProgBase(dir) {
        const ring = progBaseRing();
        const i = Math.max(0, ring.indexOf(prefs.progBase));
        const next = ring[(i + dir + ring.length) % ring.length];
        // Read the pending entry in the OLD base FIRST, while prefs still names
        // it: the line holds text, and "10" means ten in DEC but sixteen in HEX.
        // Re-reading it after the switch would parse it in the new base and hand
        // back the wrong number. An entry that will not parse is left alone - a
        // base change must never eat somebody's typing. Under CMD there is no
        // pending word to re-spell: the line is a program, and its tokens keep
        // the prefixes they were typed with whichever base the ring sits on.
        const pending = (cmdOn() || currentInput === '') ? null : parseEntryText(currentInput);
        // THE IP VIEW'S WORD STATE. Dotted decimal is the spelling of the SAME
        // 32-bit word, so entering the view GATES the word to 32 bits unsigned
        // (an address has no sign and no half-octet - the width and signedness
        // keys sleep in the view: cycleProgBits and toggleProgSignedness refuse
        // there, with the dimming the belt for the hardware shortcuts). The
        // pre-gate state is parked in ipGate and restored on the way OUT, so
        // cycling the ring
        // past IP - which is what a user sweeping the views does - never leaves
        // the machine wearing IP's word state. The gate is a ring artefact, not
        // a setting: it is never written to prefs, and leaving the bed drops it
        // with the grid. Under CMD the view is not on the ring at all, so the
        // gate never arms.
        if (!cmdOn()) {
            if (next === 'ip' && prefs.progBase !== 'ip') {
                ipGate = { bits: prefs.progBits, signed: prefs.progSigned };
                prefs.progBits = 32;
                prefs.progSigned = false;
            } else if (prefs.progBase === 'ip' && next !== 'ip' && ipGate) {
                prefs.progBits = ipGate.bits;
                prefs.progSigned = ipGate.signed;
                ipGate = null;
            }
        }
        const wasIp = prefs.progBase === 'ip';
        prefs.progBase = next;
        // The grid survives the ring in every base, IP included: it is a view
        // of the entry line, and the line's word is re-read and re-written in
        // the new base exactly as any base change does. The gate's width change
        // (64 -> 32 on the way in, back on the way out) is a layout decision
        // while the grid is live - the pair's row count and the entry box's
        // pin follow the word - so the glass re-resolves before the repaint.
        if (bitFlipOn && ipGate) relayoutNow();
        applyProgState();
        // The width cap and the signedness cap ARE the word state, and the IP
        // gate just moved both, so the caps repaint with the lamp - the same
        // rule every other word state keeps: a cap showing the old choice is a
        // lie the next press corrects. (The end-of-function updateButtonStates
        // covers it too; this keeps the cap honest even if that pass is ever
        // skipped on a partial repaint.)
        if (wasIp !== (next === 'ip')) updateButtonStates();
        if (pending !== null) {
            currentInput = progEntryText(pending);
            cursorPos = currentInput.length;
            pendingNegative = false;
        }
        savePrefs(); updateAnnunciators(); updateDisplay();
        syncCursorLabels(); updateButtonStates();
    }

    // The word width ring: 8, 16, 32, 64. Changing it changes what is ELIGIBLE,
    // never what is stored - a value that falls out of the new width reads as
    // decimal and the bit operations refuse it.
    function cycleProgBits(dir) {
        // Under CMD the key is the line's width-token door, not the ring: a
        // standalone width value left of the cursor becomes the w word that
        // names it, and with no such value the key is inert (cmdWidthToken).
        if (cmdOn() && progOn()) { cmdWidthToken(); return; }
        // The IP view is exactly one word wide by definition - a 32-bit IPv4
        // address - so the ring has no width to offer there (the key is dimmed
        // in the IP view too - this is the belt for the hardware 'B' shortcut,
        // which has no dimming of its own).
        if (prefs.progBase === 'ip') return;
        const i = Eng.PROG_WIDTHS.indexOf(prefs.progBits);
        prefs.progBits = Eng.PROG_WIDTHS[(i + dir + Eng.PROG_WIDTHS.length) % Eng.PROG_WIDTHS.length];
        // A grid selection is a bit index into the live word: narrowing the
        // word out from under it parks the cursor - the cell it named no longer
        // exists - the same 'off the edge, back to parked' rule the walk uses.
        if (bitSel !== null && bitSel >= prefs.progBits) bitSel = null;
        applyProgState();
        savePrefs();
        // The width cap IS the width state (four numbers, one lit), so it
        // repaints with the annunciator - the same rule the signedness toggle
        // keeps: a cap showing the old choice is a lie the next press corrects.
        updateButtonStates();
        updateAnnunciators();
        // The grid's shape follows the word: 64 bits stacks the pair and pins
        // the entry box, narrower words are a single row - a layout decision,
        // so the glass re-resolves before the grid repaints.
        if (bitFlipOn) relayoutNow();
        updateDisplay();
    }
    function toggleProgSignedness() {
        // Under CMD the key files the token that flips the live setting: a
        // press always names a change, and the line carries the word to the
        // machine like every other mode verb.
        if (cmdOn() && progOn()) {
            cmdInsertToken(prefs.progSigned ? 'set_unsigned' : 'set_signed');
            return;
        }
        // The IP view is an address: it has no sign, so the toggle has nothing
        // to flip there (the key is dimmed in the IP view too - this is the
        // belt for the hardware 'g' shortcut, which has no dimming of its own).
        if (prefs.progBase === 'ip') return;
        prefs.progSigned = !prefs.progSigned;
        applyProgState();
        savePrefs();
        // The EE cap IS the signedness state (Sgn/Unsg, one lit), so it repaints
        // with the lamp - a toggle that leaves its own cap showing the old choice
        // is a lie the next press has to correct.
        updateButtonStates();
        updateAnnunciators(); updateDisplay();
    }

    // Switch the bed. A profile swap and nothing more: the painter recomputes
    // every cap from the spec plus the new mode's overlay, the cursor pair's Fn
    // faces change ring, and the engine's formatter changes what it writes. The
    // stack is never touched - the same integers, read by a different bed.
    function setCalcMode(mode) {
        // The alpha bed is the script keybed: it exists only under CMD, the
        // dialect's home, where the structural glyphs ({ } [ ] @ # ") have
        // somewhere to live. From the programmer bed a slide into alpha is the
        // natural next stop; from Scientific it is refused rather than silently
        // switching modes - a bed you cannot reach by accident is a bed you can
        // trust. alphaHome remembers the bed alpha was entered FROM, so leaving
        // it lands back where it came from.
        if (mode === 'alpha') {
            if (prefs.entryMode !== 'cmd') { refuse('Alpha bed is CMD-only'); return; }
            if (prefs.calcMode === 'alpha') return;
            alphaHome = (prefs.calcMode === 'alpha') ? alphaHome : prefs.calcMode;
            prefs.calcMode = 'alpha';
            // The bed has its own pages and its own latches: the machine's
            // modifiers stand down on the way in (the menu does the same), and
            // the pages start fresh - a bed entered twice shows the same page.
            fnMode = false; invMode = false;
            alphaCase = false; alphaFn = false;
            savePrefs();
            // The bed types: hand the keyboard to the document (a focused key
            // would swallow Space/Enter; a pop-out that lost OS focus would
            // take nothing). Same door CMD's own entry uses.
            focusLineKeyboard();
            // The stack reads decimal here whatever base the bed it came from
            // was showing - a script line is not a word view.
            syncLineDisplayBase();
            syncCursorLabels();
            updateButtonStates();
            updateAnnunciators();
            updateDisplay();
            return;
        }
        if (['sci', 'prog'].indexOf(mode) < 0 || prefs.calcMode === mode) return;
        // Leaving alpha: the bed it returns to is the one it was entered from
        // (alphaHome), unless a caller named a concrete bed.
        if (prefs.calcMode === 'alpha' && alphaHome && mode !== 'alpha') {
            // fall through to the named mode
        }
        prefs.calcMode = mode;
        // The bit-flip bed lives in the programmer bed only: the scientific
        // line's '.' is a decimal point, so the grid leaves with the mode -
        // selection and all. The IP gate goes with it: leaving the bed drops
        // the ring's parked word state (the prefs keep whatever the bed last
        // stored, and the gate was never one of them).
        bitFlipOn = false; bitSel = null;
        ipGate = null;
        // The user-type carousel is the programmer bed's alone: it leaves with
        // the bed, back to Untyped, and the display's Override lens comes off
        // with it - the stack must not stay in override view in the new bed.
        stampMode = 0;
        Eng.setDisplayTypeOverride(false);
        // The bed switch under ALG or RPN is a mode switch: the entry line is
        // cleared whatever it holds. CMD is the exception - a bed switch under
        // CMD is only a keybed switch, and the line rides into the new bed.
        if (prefs.entryMode !== 'cmd') clearLineForModeSwitch();
        // The programmer bed is the RPN side's own: ALG would leave the hex
        // keys and the bit operations with nothing to type into. CMD RIDES
        // into the bed: the line keeps composing, and the bed becomes its
        // token source - the bed's keys file their words into the line (see
        // the CMD branches of handleBitOp, cycleProgBits and
        // toggleProgSignedness). The address view has no place in a line, so
        // a line-mode entry drops IP with the grid.
        if (mode === 'prog') {
            if (prefs.entryMode === 'alg') prefs.entryMode = 'rpn';
            else if (prefs.entryMode === 'cmd' && prefs.progBase === 'ip')
                prefs.progBase = 'dec';
        }
        // The bed owns the DISPLAY; the entry mode owns the semantics. On the
        // RPN/ALG bed the machine starts in a word at the bed's width (the
        // setProg above turned word arithmetic on). Under CMD the LINE owns
        // the width: the machine starts at w0, so a bit operation refuses
        // until a width token runs in the line - exactly the discipline the
        // scientific bed keeps, and the one the bed's keys were verified
        // against. w0 leaves the width setting itself alone (the ring stays
        // honest about where it points); it only drops the live word.
        Eng.clearProgOvf();
        applyProgState();
        if (mode === 'prog' && prefs.entryMode === 'cmd') Eng.modeVerb('w0');
        savePrefs();
        // The pair's Fn faces name whichever ring is now live, and the bed
        // repaints from the new overlay.
        syncCursorLabels();
        updateButtonStates();
        updateAnnunciators();
        updateDisplay();
    }

    // The bit-operation faces. Every one runs through countedOp/runRefused so a
    // refusal lights ERR with a reason in Last error and hands the operands back.
    function handleBitOp(op) {
        if (cmdOn()) { cmdInsertToken(op); return; }
        commitForOp();
        const table = { and: Eng.bitAnd, or: Eng.bitOr, xor: Eng.bitXor,
                        not: Eng.bitNot, shl: Eng.bitShl, shr: Eng.bitShr,
                        nshl: Eng.bitNshl, nshr: Eng.bitNshr };
        // The same route every other operation key takes: runOp reports the
        // refusal (ERR plus the reason in Last error) and repaints, and the
        // lastCalc guard keeps the push from being read as a fresh entry.
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => table[op]()); } finally { lastCalc = false; }
        });
        // The overflow lamp follows the operation that set it.
        updateAnnunciators();
    }

    // A hex digit key. It answers only while HEX is the live base - the same
    // gate the scientific bed's dot and exponent keys read - and it types the
    // CAPITAL, whatever case the hardware delivered.
    function handleHexDigit(d) {
        if (!progOn()) return;
        // The bit grid dims the hex keys with the rest of the unused pad: a bit
        // has two values and 0/1 name them, so the letters are inert there -
        // whatever the live base is. The dimming is the report, nothing more.
        if (bitFlipActive()) return;
        if (prefs.progBase !== 'hex') { flashErr(); return; }
        appendNum(d);
    }

    // Digit gating for the number pad: a key that cannot appear in the live base
    // is inert. The 16C's rule, and the reason the pad dims rather than refusing
    // with a beep - the cap tells you before your finger does.
    function digitOkForBase(d) {
        if (!progOn()) return true;
        // The bit grid types no literal: a bit has two values and 0/1 name
        // them, so in the grid those two are the ONLY live digit keys - 2-9
        // sleep exactly as out-of-base digits do in a text line, and so do the
        // hex letters (see the overlay's hexOnly rule). Whatever the live base
        // is, the grid's pad is the same: the dimming does not depend on the
        // display mode.
        if (bitFlipActive()) {
            // ...and even 0/1 only answer while the cursor is PARKED OVER A
            // DIGIT (a cell selected). Parked with nothing selected, the grid
            // has no cell to set and no literal to type into - the digits are
            // dimmed and inert, exactly as backspace is (see handleBackspace).
            if (d === '0' || d === '1') return bitSel !== null;
            return false;
        }
        if (prefs.progBase === 'bin') return d === '0' || d === '1';
        if (prefs.progBase === 'oct') return d <= '7';
        return true;
    }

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

    // Palice kernel I/O (merge plan section 5): the kernel's stderr rides the
    // ERR lamp like any refusal, reason in the tooltip. stdout stays captured
    // in Pal.io.output until script output gets an LCD home of its own.
    if (window.Pal && window.Pal.io) {
        window.Pal.io.sink = (text, isErr) => {
            if (!isErr) return;
            const t = String(text).trim();
            if (t) refuse(t);
        };
    }

    // Decimal math bridge (merge plan section 4.1): install the Palice
    // dispatch rules that route arithmetic over TYPE_DECIMAL slots to the
    // engine's ops. Idempotent by construction (first-match-wins shadowing);
    // a missing engine or Decimal simply leaves the kernel's native typing.
    if (window.PalBridge && typeof PalBridge.installBridge === 'function') {
        try { PalBridge.installBridge(); } catch (e) { /* bridge absent: native typing */ }
    }

    // Set up the three-owner dictionary layout (merge plan 6.2), AFTER the
    // bridge has installed its calculator built-ins into the root (pos0):
    // push the calculator's mutable dict (pos1 - constants and FSTO functions),
    // raise the floor above it, and bind the constant library into pos1. The
    // bridge ran with the root current, so its ops landed in pos0 (stable).
    if (window.PalHost && typeof PalHost.setupScriptDicts === 'function') {
        try { PalHost.setupScriptDicts(); } catch (e) { /* kernel absent: no script dicts */ }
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
            // The HOST document, not the page this script loaded in: when the
            // device lives in a pop-out, the main document is empty and hidden,
            // and execCommand('copy') on a textarea parked there silently fails.
            // The host document is the focused, visible one - the pop-out when
            // popped, the page otherwise - so the selection lands where it counts.
            const doc = hostDoc();
            const ta = doc.createElement('textarea');
            ta.value = text;
            // Park it on-screen but invisible: off-screen coords and
            // display:none both void execCommand('copy') in some engines.
            ta.style.position = 'fixed';
            ta.style.top = '0'; ta.style.left = '-2em'; ta.style.opacity = '0';
            doc.body.appendChild(ta);
            ta.select();
            const ok = doc.execCommand('copy');
            doc.body.removeChild(ta);
            return ok;
        } catch (e) { return false; }
    }

    // Resolves true/false. The async clipboard API needs a secure context;
    // the textarea path covers anything else.
    function copyToClipboard(text) {
        // The HOST window's clipboard, not the page's: writeText needs the
        // document focused and the gesture's activation to belong to it. In a
        // pop-out the focused, activated document is the pop-out's, so writing
        // through the main window's navigator.clipboard is rejected (NotAllowedError,
        // document not focused) and the copy silently fails. The host window is
        // the pop-out when popped, the page otherwise - the one that owns focus.
        const clip = hostWindow().navigator && hostWindow().navigator.clipboard;
        if (clip && clip.writeText) {
            return clip.writeText(text).then(() => true,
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

    // Furniture ABOVE the card on the desktop tab: the pop-out CTA row
    // (when it is showing) plus the body's top padding. The card's zoom
    // budget is the window minus this - otherwise the buttons' height is
    // invisible to desktopFit() and the ENTER row lands below the fold
    // while the zoom floor still has room to spare.
    function deviceTopFurniture() {
        let above = 0;
        const cta = hostEl('#popout-cta');
        if (cta && getComputedStyle(cta).display !== 'none')
            above += cta.getBoundingClientRect().height + 12;  // + its margin
        const cs = getComputedStyle(hostEl('body') || document.body);
        above += parseFloat(cs.paddingTop) || 0;
        return above;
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
        //
        // The budget is the window minus the furniture above the card (the
        // pop-out CTA row on the landing tab): the card shrinks against the
        // space it actually has, so the whole unit - buttons and all - fits
        // or the zoom floor hands over to the page scroll, as before.
        let z = 1;
        const natH = calc.getBoundingClientRect().height;
        const budget = visible - FRAME_MARGIN
                       - deviceTopFurniture();
        if (natH > 0) z = Math.min(1, Math.max(0, budget) / natH);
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

    // The bed-switch swipe: the two blank cells beside ENTER are a gesture
    // strip as well as layout furniture. A touch that STARTS on one cell and
    // ends on the other switches the bed - right-to-left advances, left-to-
    // right retreats - walking the SAME linear road the Ctrl+arrows chord
    // walks: scientific, programmer, and (under CMD only) the alpha keybed,
    // the ends walls with no wraparound. The swipe is position-aware: the
    // direction names the travel, and the bed you are ON names the target -
    // so from programmer a left swipe reaches the alpha keybed under CMD,
    // exactly as Ctrl+Left does. The landing point is one confirmation, not
    // the only one: the finger may overshoot the far cell onto ENTER, the
    // mode key, or the glass beyond them, and the slide still reads whenever
    // its travel names a direction - at least half the strip's width, more
    // horizontal than vertical. The bed changes on the lift, never under the
    // finger, and a touch that lifts on the cell it started on cancels
    // however far it travelled: an accidental fidget on the strip changes
    // nothing. No wraparound: at either end of the road the swipe does
    // nothing rather than dead-ending on a refused bed.
    function attachBedSwipe() {
        const left = hostEl('#swipe-left');    // the cell beside the mode key
        const right = hostEl('#swipe-right');  // the cell beside ENTER
        if (!left || !right) return;
        let live = null;                   // { id, from, x, y } of one touch
        const onDown = (e) => {
            // The first touch on the strip owns the gesture; a second finger
            // cannot start a competing one.
            if (live) return;
            const t = e.changedTouches[0];
            live = { id: t.identifier, from: e.currentTarget,
                     x: t.clientX, y: t.clientY };
        };
        const cancel = () => { live = null; };
        // Step the bed road one place in `dir` (+1 advances left-to-right's
        // twin, the Ctrl+Left direction; -1 retreats). The road is the same
        // one the Ctrl+arrows chord walks: scientific, programmer, and under
        // CMD only the alpha keybed. At either end the step is a wall - no
        // action, never a dead-end refusal - so a swipe off the line just
        // shuttles the two calculator beds, and the keybed is never stranded.
        const stepBed = (dir) => {
            const road = prefs.entryMode === 'cmd'
                ? ['sci', 'prog', 'alpha'] : ['sci', 'prog'];
            let i = road.indexOf(prefs.calcMode);
            if (i < 0) i = 0;
            i += dir;
            if (i < 0 || i >= road.length) return;   // the wall: no action
            setCalcMode(road[i]);
        };
        const onUp = (e) => {
            if (!live) return;
            const t = Array.from(e.changedTouches)
                .find((c) => c.identifier === live.id);
            const g = live;
            live = null;
            if (!t || welcomeShowing) return;
            // A touch's events all target the element it STARTED on, so the
            // lift point is read from the coordinates, not the target.
            const under = hostDoc().elementFromPoint(t.clientX, t.clientY);
            const to = under && under.closest ? under.closest('button') : null;
            if (to === left || to === right) {
                // The lift landed on the strip: the far cell confirms. The
                // travel was cell-to-cell, so its direction is the far cell's
                // side: lifting on the left cell travelled leftward (advance),
                // on the right cell rightward (retreat).
                if (to !== g.from) stepBed(to === left ? 1 : -1);
                return;                             // same cell: a cancel
            }
            // The lift ran PAST the strip (onto ENTER, the mode key, or the
            // glass): the travel confirms instead. Half the strip's width is
            // the commitment - any slide that reaches a key beyond the far
            // cell has covered it; a fidget inside one cell has not. This is
            // the OVERSHOOT tolerance: a finger that sails past the far cell
            // still reads as the cell-to-cell swipe it began as.
            const dx = t.clientX - g.x;
            const dy = t.clientY - g.y;
            const reach = (right.getBoundingClientRect().right
                - left.getBoundingClientRect().left) / 2;
            if (Math.abs(dx) < reach) return;          // travel too short
            if (Math.abs(dx) <= Math.abs(dy)) return;  // not a sideways slide
            stepBed(dx < 0 ? 1 : -1);
        };
        for (const cell of [left, right]) {
            cell.addEventListener('touchstart', onDown, { passive: true });
            cell.addEventListener('touchend', onUp);
            cell.addEventListener('touchcancel', cancel);
        }
    }
    attachBedSwipe();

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
            // The stored-word rule again: an export taken inside the IP view
            // carries the user's own word, not the view's gate.
            prefs: Object.assign({}, prefs,
                (prefs.progBase === 'ip' && ipGate)
                    ? { progBits: ipGate.bits, progSigned: ipGate.signed } : {}),
            stack: stack.map(v => stackEntryText(v)),
            lastX: Eng.getLastX() === null ? null : storedText(Eng.getLastX()),
            regs: Array.from({ length: Eng.KEYED_REGISTERS },
                (_, i) => { const v = Eng.regGet(i); return v === null ? null : regEntryText(v); }),
            xregs: Eng.extRegEntries().map(kv => [kv[0], regEntryText(kv[1])]),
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
                    restoreRegEntry(i, s.regs[i]);
                }
            if (Array.isArray(s.xregs))
                for (const kv of s.xregs) {
                    if (!Array.isArray(kv) || kv.length < 2) continue;
                    const k = Number(kv[0]);
                    if (!Number.isSafeInteger(k)) continue;
                    restoreRegEntry(k, kv[1]);
                }
            // Stack and lastX, item by item.
            Eng.clearStack();
            Eng.setLastX(null);
            if (Array.isArray(s.stack))
                for (const v of s.stack) {
                    if (!pushStackEntry(v)) break;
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
            syncCursorLabels();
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
            bitFlipOn = false; bitSel = null;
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
            // The bed: 'alpha' walks the real door (setCalcMode's own gate), so
            // a case exercises the genuine CMD-only refusal and overlay rather
            // than a shortcut. Any other bed resets to the plain scientific bed
            // (the alpha bed is a working state, never an inherited one).
            if (c.bed === 'alpha') {
                if (prefs.entryMode !== 'cmd') prefs.entryMode = 'cmd';
                setCalcMode('alpha');
            } else if (prefs.calcMode === 'alpha') {
                setCalcMode('sci');
            }
            // The alpha bed's page latches are working state like the bed
            // itself: a case never inherits a half-flipped page. Reset them so
            // every alpha case starts on the base page, whatever the last one
            // left behind.
            alphaCase = false; alphaFn = false;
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
            // The bit-flip bed's state: the suite reads it to tell a grid row
            // from a text row without parsing the LCD.
            bitFlip: bitFlipOn,
            // The grid's selected cell (absolute bit index) or null: the suite
            // reads it to tell 'nothing selected' from 'cell 0 selected'.
            bitSel: bitSel,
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
                entry: (() => { const a = hostId('ann-entry');
                    return a && a.classList.contains('on') ? a.textContent : ''; })(),
                err: lampOn('ann-err'),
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
        // session; the runner clears it after restore(). The same gate suspends
        // undo recording - the suite drives the real key bed, so without it every
        // test press would file a snapshot into the user's undo log. The engine's
        // counter keeps this balanced against a user-function frame suspending
        // inside the run (resume never drops below zero).
        holdSession: (on) => {
            selfTestRunning = !!on;
            if (on) Eng.suspendSnapshots();
            else Eng.resumeSnapshots();
        },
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

    // Installation (PWA) - offered from inside the machine, never as browser
    // chrome floating over it. Two on-device surfaces, both painted by
    // syncInstallCta() below: the welcome card's install strip (first-run
    // glass, under "Press Menu for help.") and Menu > About's install strip
    // (above the fold, for after the card is gone). The landing page beside a
    // desktop tab keeps its own full CTA. Two routes: the
    // 'beforeinstallprompt' event (Chrome/Edge/Samsung/Firefox Android) stashed
    // for our own button, and iOS/iPadOS Safari's "Share > Add to Home Screen"
    // how-to. Already-installed runs never see a strip; a desktop tab doesn't
    // either (the landing CTA is its surface).
    let deferredInstallPrompt = null;
    // 'offer'    installable and not installed: paint the strips.
    // 'dismissed' offered, then refused this session.
    // 'hidden'    not installable (already installed, unsupported platform,
    //             or a desktop tab - the landing CTA's home).
    // `var`, not `let`: fitToViewport() runs while this file is still being
    // parsed (the early fit near loadPrefs) and its verdict-flip check reads
    // this; a hoisted var keeps that first read from hitting a TDZ error.
    var installOffer = 'hidden';

    function runningInstalled() {
        return !!navigator.standalone ||
               mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') ||
               mm('(display-mode: minimal-ui)') ||
               mm('(display-mode: window-controls-overlay)');
    }

    function installDismissed() {
        try { return sessionStorage.getItem('rpn-install-dismissed') === '1'; } catch (e) { return false; }
    }

    // The refusal is a refusal of the OFFER, not of the prompt that just
    // ran: the flag goes down and the strips go with it, for this session.
    function dismissInstallOffer() {
        try { sessionStorage.setItem('rpn-install-dismissed', '1'); } catch (e) {}
        installOffer = 'dismissed';
        syncInstallCta();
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

    // True only when a strip should be on screen right now: the offer is
    // live, and this is a phone/tablet surface. html.desktop is the framed
    // desktop tab (landing page beside it - the CTA's home there), and a
    // pop-out is no surface for a strip anyway: the deferred prompt lives in
    // the tab that holds it. The pop-out's own root never carries html.desktop
    // (the verdict is the TAB's), so pipOpen() is the gate that matters there.
    function installOfferLive() {
        return installOffer === 'offer' && !pipOpen() &&
               !document.documentElement.classList.contains('desktop');
    }

    // Paints both strips from installOfferLive(): empty innerHTML hides a
    // strip (the .wc-cta / .menu-cta rules give an empty box zero footprint),
    // each node is its own, so one surface being open does not blind the other.
    function syncInstallCta() {
        const live = installOfferLive();
        const wc = hostId('welcome-cta');
        if (wc) {
            wc.hidden = !live;
            wc.innerHTML = live
                ? '<span class="cta-text">Install this calculator?</span>' +
                  '<button type="button" class="cta-btn" onclick="installApp()">Install</button>' +
                  '<span class="cta-x" role="button" aria-label="Dismiss install offer" ' +
                  'onclick="dismissInstallOffer()">&times;</span>'
                : '';
        }
        const mc = hostId('menu-cta');
        if (mc) {
            mc.hidden = !live;
            mc.innerHTML = live
                ? '<span class="cta-text">Install PocketRPN</span>' +
                  '<button type="button" class="cta-btn" onclick="installApp()">Install</button>'
                : '';
        }
    }

    function installApp() {
        if (deferredInstallPrompt) {
            deferredInstallPrompt.prompt();
            deferredInstallPrompt.userChoice.then((choice) => {
                showToast(choice.outcome === 'accepted'
                            ? 'Installing - look for the app icon.'
                            : 'Maybe next time.');
                deferredInstallPrompt = null;
                dismissInstallOffer();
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

    syncPopoutUI();          // hides the pop-out CTA where the API is absent

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();                       // we show our own CTA
        deferredInstallPrompt = e;
        if (runningInstalled()) { installOffer = 'hidden'; syncInstallCta(); return; }
        installOffer = installDismissed() ? 'dismissed' : 'offer';
        syncInstallCta();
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
        installOffer = 'hidden';
        syncInstallCta();
        showToast('Installed. Launch it from your home screen / app list.');
    });

    // No event but an installable-looking browser (iOS Safari): offer the
    // strip anyway, since Add to Home Screen is manual there - the toast
    // answers the tap with the how-to.
    if (!runningInstalled() && typeof InstallPromptEvent === 'undefined' &&
        /iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.maxTouchPoints > 0) {
        if (!installDismissed()) {
            installOffer = 'offer';
            syncInstallCta();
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

    // Ctrl/Cmd + Left/Right: the keyboard twin of the bed-switch swipe.
    // The arrow names the direction the bed travels - Ctrl+Left slides the
    // programmer bed in from the right, Ctrl+Right sends the machine back to
    // Scientific, the same naming the touch strip's swipe carries. This is
    // the same door Menu -> Mode opens: setCalcMode's own gate absorbs a
    // chord whose target is the live bed. Registered before the main
    // keydown handler, whose Ctrl/Cmd early-return would otherwise swallow
    // the chord before it could be claimed.
    onHostDoc('keydown', (event) => {
        if (!fromHost(event)) return;
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        // Ctrl+Up / Ctrl+Down are the alpha bed's chord: Down enters it (the
        // script keybed slides in from below), Up leaves it for the bed it was
        // entered from. Left/Right keep their bed-switch jobs.
        if (event.key === 'ArrowDown') {
            if (menuOpen || welcomeShowing) return;
            event.preventDefault();
            setCalcMode('alpha');
            return;
        }
        if (event.key === 'ArrowUp') {
            if (menuOpen || welcomeShowing) return;
            event.preventDefault();
            if (prefs.calcMode === 'alpha') setCalcMode(alphaHome || 'prog');
            return;
        }
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        // The menu owns the keyboard while it is open, and the welcome card
        // stands the gesture down exactly as the touch strip does.
        if (menuOpen || welcomeShowing) return;
        event.preventDefault();
        // Ctrl+Left / Ctrl+Right walk the bed road - scientific, programmer,
        // and (under CMD only) the alpha keybed - LINEARLY: the ends are walls
        // and there is no wraparound. Left advances, Right retreats; at either
        // end the chord does nothing. Alpha is the script keybed and exists
        // only under CMD, so off the line it is not on the road at all: from
        // the programmer bed in RPN, Left stays put rather than dead-ending on
        // a refused bed.
        const road = prefs.entryMode === 'cmd' ? ['sci', 'prog', 'alpha']
                                               : ['sci', 'prog'];
        let i = road.indexOf(prefs.calcMode);
        if (i < 0) i = 0;
        i += (event.key === 'ArrowLeft') ? 1 : -1;
        if (i < 0 || i >= road.length) return;   // the wall: no action
        setCalcMode(road[i]);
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
    function kbdSelectorFor(k) {
        if (k.kbdSel) return 'button' + k.kbdSel;   // '.btn-inv' -> 'button.btn-inv'
        return k.func ? 'button[data-func="' + k.func + '"]' : null;
    }
    // --- the shortcut maps ---------------------------------------------------
    // Built per state from the SAME resolver the painter uses, so the map a
    // key answers to is the face that key is showing. Cached per state; the
    // overlay contributes its own characters on top at lookup time.
    const kbdMaps = (function () {
        const maps = {};
        return {
            get(state) {
                // Keyed by state AND entry mode: faceFor's degRad rule reads
                // prefs.entryMode, so the same state index resolves differently
                // in ALG (the Fn+Inv doorway falls back to Sci/Eng) than in RPN.
                // Without the mode in the key the cache would be order-dependent.
                const key = state + ':' + prefs.entryMode;
                if (maps[key]) return maps[key];
                const map = {};
                for (const k of KEYPAD_CELLS) {
                    if (!k.kbd) continue;
                    const ch = k.kbd[state];
                    if (!ch) continue;
                    // faceFor answers the spec's faces; a key with no faces
                    // array (the latches, Menu, the four operators) has one
                    // handler for every state - its onclick. Without this
                    // fallback those bindings would be dropped entirely.
                    const face = faceFor(k, state, null);
                    const handler = face ? face[1] : k.onclick;
                    if (!handler) continue;
                    map[ch] = { f: new Function(handler), b: k.noHint ? null : kbdSelectorFor(k) };
                }
                maps[key] = map;
                return map;
            },
        };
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
        // The alpha bed types ANY plain character from the hardware, so the
        // per-key shortcut badges would be lies: the last pass's marks are
        // cleaned above and none are drawn.
        if (alphaOn()) return;
        // A key whose spec names a hintLabel wears its WORD form while hints are
        // on: an isolated mark cannot show case, but 'Dup' with the D underlined
        // can - and it answers "what does this symbol even read as?" for free.
        // Only the NORMAL face wears it: a shifted or doorway cap must survive
        // this pass untouched, so the rename fires only between the spec's plain
        // face and the word, never over anything else.
        KEYPAD_CELLS.forEach((k) => {
            if (!k.hintLabel) return;
            const b = hostEl(`button[data-func="${k.func}"]`);
            if (!b) return;
            const plain = k.faces && k.faces[0] ? k.faces[0][0] : null;
            if (plain === null || b.innerHTML.indexOf('<') >= 0) return;
            if (prefs.kbdHints && b.textContent === plain) setLabel(b, k.hintLabel);
            else if (!prefs.kbdHints && b.textContent === k.hintLabel) setLabel(b, plain);
        });
        if (!prefs.kbdHints) return;
        const ov = activeOverlay();
        const face = kbdMaps.get(stateIndex) || kbdMaps.get(1);
        // The active overlay's own characters wear their marks too: in ALG the
        // expression row's caps are ( ) , and the hardware answers to them, so
        // those caps carry the badge and the movers' letters stay unmarked.
        // The mark lands on the key whose painted cap IS the character.
        const markChar = (ch, funcHint, corner) => {
            let target = null;
            // A map entry that NAMES its key wins outright: the programmer bed's
            // letters are mostly not in their cap's text ('a' types 'A', 'g' sits
            // on a cap reading Sgn/Unsg), so matching by label alone would mark
            // nothing - or worse, mark the wrong key.
            if (funcHint) target = hostEl(`button[data-func="${funcHint}"]`);
            if (!target && ov && ov.faces) {
                for (const func of Object.keys(ov.faces)) {
                    const b = hostEl(`button[data-func="${func}"]`);
                    if (b && b.textContent.trim() === ch) { target = b; break; }
                }
            }
            if (!target) {
                hostAll('.keypad button').forEach((btn) => {
                    if (!target && btn.textContent.trim() === ch) target = btn;
                });
            }
            if (!target) return;
            const label = target.textContent;
            const i = corner ? -1 : label.indexOf(ch);
            // No same-case letter to mark (or the entry asked for the corner):
            // the badge rides in the key's corner instead of underlining.
            if (i < 0 || target.innerHTML.indexOf('<') >= 0) {
                target.setAttribute('data-kbd', ch);
                return;
            }
            target.innerHTML = escHtml(label.slice(0, i)) +
                '<span class="kbd-ul">' + escHtml(ch) + '</span>' +
                escHtml(label.slice(i + 1));
        };
        if (ov && ov.kbd) {
            for (const ch of Object.keys(ov.kbd)) {
                const e = ov.kbd[ch];
                // An entry that belongs to ONE latch page wears its mark only on
                // that page: the shifts live on Fn's page, so their l and r have
                // no business marking AND and OR on the normal one. The cap and
                // the badge move together, which is the whole point.
                if (e && typeof e === 'object' && e.fnOnly && !fnMode) continue;
                markChar(ch,
                         typeof e === 'object' ? e.func : null,
                         typeof e === 'object' && !!e.corner);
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
                // ALG's expression row and CMD's token row both repaint the
                // top-row keys, so a badge from the scientific face would name a
                // key that is not there any more. Any key this bed's overlay
                // NAMES is judged by its own map above (or left bare); anything
                // else keeps its spec badge.
                const repainted = (ov && ov.faces && ov.faces[b.dataset.func]) ||
                                  (algOn() && (b.dataset.func === 'roll' || b.dataset.func === 'drop'));
                if (repainted) continue;
                // A letter the active bed has retired never wears a badge: the
                // key it names has been repurposed, and the map above already
                // claimed the letter for its own cap.
                if (ov && ov.sleep && ov.sleep.test(ch)) continue;
                const label = b.textContent;
                // The shortcut letter, in the case the cap actually shows it. The
                // map stores the hardware character (lowercase 'd'), but a key
                // whose cap wears its word form under hints shows 'Dup' - the
                // underline has to land on the capital D that is really there.
                let i = label.indexOf(ch);
                let shown = ch;
                if (i < 0) {
                    i = label.toUpperCase().indexOf(ch.toUpperCase());
                    if (i >= 0) shown = label.charAt(i);
                }
                if (i < 0 || b.innerHTML.indexOf('<') >= 0) {
                    b.setAttribute('data-kbd', ch);   // no letter to mark: corner
                    continue;
                }
                // Built here, not through setLabel(): the segments are escaped
                // and the only tag is ours. Same glyphs either way, so
                // fitLabels() measures an unchanged width. The UNDERLINED glyph is
                // the one the cap shows (shown), not the hardware character.
                b.innerHTML = escHtml(label.slice(0, i)) +
                    '<span class="kbd-ul">' + escHtml(shown) + '</span>' +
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

        // The alpha bed owns the keyboard the way the menu's text fields do:
        // ANY plain character types into the line at the caret - case follows
        // the hardware, which is the keyboard's answer to the case page (the
        // FSTO field's own rule) - Backspace deletes, Enter is the SPACE
        // delimiter, Escape leaves the bed. The branch sits ahead of the
        // character shortcuts so a letter types the letter, never the shortcut
        // hiding behind the cap; the arrows fall through to cursorKey, which
        // routes them to the line's caret (the machine's latches stand down
        // under the bed, so no ring or history branch can claim them).
        if (alphaOn()) {
            if (key.length === 1) {
                event.preventDefault();
                alphaInsertChar(key);
                return;
            }
            if (key === 'Backspace') { event.preventDefault(); cmdBackspace(); return; }
            // The physical Enter runs the line - the bed's Run door - it does
            // NOT file a space: a space is a character the alphabet types, and
            // the hardware's Enter key has never meant 'space' on this machine.
            if (key === 'Enter')     { event.preventDefault(); alphaRun(); return; }
            if (key === 'Escape')    { event.preventDefault(); alphaExit(); return; }
        }

        // Character shortcuts: one lookup against the face that is currently
        // showing, mode-specific map first, then the keys that mean the same
        // thing everywhere. Anything unmatched falls through to the
        // structural keys below; an unbound letter can never reach appendNum
        // (isNaN('a') is true), so the entry buffer stays safe.
        if (key.length === 1) {
            // The active overlay's characters first (ALG's ( ) , caps), then
            // the spec map for the live face, then the mode-independent keys.
            // A cap that reads '(' types '(' whatever the mover underneath is
            // called; the overlay's sleep list retires the movers' own letters
            // for the duration - a 'd' behind a '(' cap would be a lie.
            const ov = activeOverlay();
            const hit = ov && ov.kbd ? ov.kbd[key] : null;
            if (hit) {
                event.preventDefault();
                // The entry is either a handler string (the line modes' caps) or
                // { f, func, corner } (the programmer bed), where f may itself be
                // a closure - the bit operations follow the Fn latch, so their
                // key has to read it at press time rather than at map-build time.
                const src = typeof hit === 'string' ? hit : hit.f;
                if (typeof src === 'function') src();
                else new Function(src)();
                return;
            }
            if (ov && ov.sleep && ov.sleep.test(key)) {
                event.preventDefault();
                return;
            }
            const state = 1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0);
            const act = kbdMaps.get(state)[key] || kbdCommon[key];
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
    syncCursorLabels();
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
