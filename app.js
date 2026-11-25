/* PocketRPN user interface: the LCD, the keypad, the menu, and the numbers between
   them and the engine.

   A classic script, not a module - globals are deliberate so the keypad's inline
   onclick= handlers reach these functions, and so file://, offline launches and the
   service-worker shell keep working. Load order is fixed: decimal.min.js, then
   engine.js (the numeric core, published as RPN.Engine), then this file.

   Nothing here decides what a number IS or what an operation MEANS. Arithmetic, the
   constant library, result snapping and display formatting all live in engine.js. */
    /** The numeric core; see engine.js for what each member does. */
    const Eng = RPN.Engine;

    // The register stack lives in the engine. `stack` is a live view of it, not a copy:
    // operations mutate that one array in place, so the renderer, the session save and
    // the movers' depth guards read it directly. It may not be REASSIGNED from here -
    // `stack = []` would detach this view; use Eng.clearStack().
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

    // Character budget of one LCD row; measured by fitToViewport and pushed
    // into the engine with Eng.setFitChars. The formatter's only input here.
    let LCD_FIT_CHARS = Infinity;


    // Armed modifier: null | 'sto' | 'rcl'. While set, digit keys select a
    // register instead of typing, and every digit key shows a corner tag.
    let stoMode = null;

    // --- decimal engine ----------------------------------------------------
    // The calculator computes with decimal.js (arbitrary-precision decimal,
    // vendored beside this file) instead of IEEE 754 doubles. What that buys:
    //   * 0.1 + 0.2 is exactly 0.3 - representation error cannot happen
    //   * operations do NOT re-round to display precision, so chains keep
    //     guard digits and (1e12+1)-1e12 no longer vanishes
    //   * no fixed exponent range: exp(1000) computes instead of returning
    //     Infinity, tanh saturates exactly

    // ------------------------------------------------------------------




    // --- Preferences store ---------------------------------------------------
    // One JSON blob in localStorage, validated and clamped on every load: a
    // corrupt or future-version file silently yields defaults, never a broken
    // startup (the STO silent no-op philosophy applied to storage). Every
    // setter path goes through savePrefs(); failures (private mode, quota)
    // are swallowed - prefs are a convenience, not state the app needs.
    const PREFS_KEY = 'rpn-prefs-v1';

    // Pref fields whose PERSISTENCE belongs to the session blob rather than the
    // prefs blob. They are modes you are IN - reached from the keypad mid-
    // calculation - so they obey a 'Remember ...' flag the way the stack does;
    // but the live value has to stay on `prefs`, because that is what the
    // formatter and the lamps read, and duplicating it would only create two
    // truths to keep in step. So: live on prefs, stored in session.
    //
    // Without this list savePrefs() writes them wholesale into rpn-prefs-v1 and
    // the flag can never win. That was not hypothetical: turning 'Remember
    // notation' off correctly deleted s.eng from the session blob, and the very
    // next launch read engNotation back out of the prefs blob anyway - so ENG
    // came back with the switch set to Off. The session-store comment below
    // claims 'prefs can never smuggle remembered values'; these two fields were
    // smuggling them.
    //
    // A map of pref -> the flag that owns it, because loadPrefs has to consult the
    // flag (below) and a bare list could not express which switch governs which field.
    const SESSION_OWNED = { engNotation: 'rememberNotation', fracMode: 'rememberFrac' };
    // ---------------------------------------------------------------------
    // THE SHAPE OF THE GLASS - constants, and the detents the menu offers.
    //
    // Declared here rather than down with the layout code because MENU_TREE reads
    // LCD_RATIO_LABELS while it is being built: a const further down the script is
    // still in its temporal dead zone at that point, and the whole page would die
    // on load with a ReferenceError.
    // ---------------------------------------------------------------------
    const LCD_RATIO_DEFAULT = 1.75;      // 7:4, w:h
    const LCD_RATIO_MIN = 1.30;
    const LCD_RATIO_MAX = 3.20;
    // Stepped detents rather than a numeric field: every input on this calculator is
    // a key press and there is no text-entry dialog to type '1.83' into, and a list
    // of shapes cannot produce a degenerate value. The band spans 'nearly square'
    // through the shipped 7:4 to a letterbox that leaves almost the whole screen to
    // the keys; LCD_RATIO_MIN/MAX still clamp anything that arrives from elsewhere.
    const LCD_RATIO_VALUES = [1.30, 1.50, 1.75, 2.00, 2.40, 2.80];
    const LCD_RATIO_LABELS = ['13:10', '3:2', '7:4', '2:1', '12:5', '14:5'];
    // LANDSCAPE hosts only the flat end of the family. The two-column layout
    // gives the glass half a wide screen's width but very little of its height,
    // and a tall shape there eats the function block (ratio = w:h, so SMALLER
    // ratio = TALLER panel). Measured against real landscape phones, 2:1 is the
    // tallest that still leaves every key a comfortable target - barely - so it
    // heads this list. This is a fixed, hand-approved list on purpose: measured
    // per-orientation verdicts disagree with themselves between window sizes,
    // and their refresh can fire before loadPrefs and wipe stored prefs.
    // See SHAPE IS A FIXED LIST
    // below clearLcdRatioPreview(). To admit or drop a shape, edit this array -
    // nothing else needs to know.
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

    const PREFS_DEFAULTS = {
        displayDigits: 15,     // significant digits the LCD shows (1..30)
        internalDigits: 40,    // guard digits kept internally (8..64)
        sciLargeAt: 15,        // integer positions before scientific (1..64)
        sciSmallZeros: 5,      // leading zeros tolerated before scientific (0..30)
        editSciZeros: 0,       // edit-window padding zeros before exponent form (0 = never)
        engNotation: false,    // engineering exponents (multiples of 3)
        // Stack display form: 'dec' plain decimal (always honest), 'mix'
        // mixed number when the value is exactly a small fraction (1 3/4),
        // 'impr' improper fraction (7/4). DISPLAY ONLY - see the fraction
        // view block by fmtDisplay; nothing stored ever changes shape.
        fracMode: 'dec',
        lcdBright: 3,          // LCD backlight detent 1-5 (3 = x1.00, the factory look)
        lcdContrast: 3,        // LCD contrast detent 1-5 (3 = x1.00, the factory look)
        haptics: true,         // key-press vibration (Android; silent no-op elsewhere)
        kbdHints: false,       // corner badges naming each key's computer-key shortcut
        stackLines: 5,         // requested LCD stack levels (3..6)
        // The SHAPE of the glass, width:height, one value per orientation.
        // 1.75 (7:4) is what the panel measured on the device this was designed
        // against: the shipped fixed-height layout gave a 449px-wide phone 441x254
        // = 1.74, and that is the shape the base font sizing at the 5-line detent
        // assumes. Locking it means every proportion has one source (panel height ->
        // stack window -> row pitch -> font) instead of drifting with page height -
        // unlocked, it measured 1.52 at 393px wide, 1.59 at 412 and 1.74 at 449:
        // three shapes on three devices. Retunable per orientation under
        // Menu > Preferences > Screen for hardware we cannot test on; landscape
        // defaults flatter because a phone on its side is height-starved and shares
        // its row with the function block (see lcdRatioLandscape for why that one is
        // NOT flatter - half a wide screen is narrow, and flat + narrow = unreadable).
        lcdRatioPortrait: 1.75,
        // Landscape hosts only the flat shapes (see LCD_RATIO_WIDE_VALUES); the
        // old default of 3:2 is taller than a phone on its side can host and is
        // snapped up to the list on load. 12:5 sits mid-list: 2:1 prints bigger
        // but only just fits, 14:5 gives the most room to the keys.
        lcdRatioLandscape: 2.40,
        // 'Stored settings' family - what the app is allowed to remember
        // across launches. All default on: an app you live in should start
        // where you left it unless you say otherwise.
        rememberZoom: true,    // pinch writes through to stackLines
        rememberAngle: true,   // Deg/Rad returns; off = always start Deg
        rememberNotation: true,// Sci/Eng returns; off = always start Scientific
        rememberFrac: true,    // DEC/MIX/FRA returns; off = always start Decimal
        rememberRegisters: true, // STO registers return; off = ten empty slots
        rememberStack: true,   // the stack itself returns; off = empty LCD
        welcomeArmed: true,    // fresh machine: the card shows until a key is used
    };
    let prefs = Object.assign({}, PREFS_DEFAULTS);
    // THE WRITE-BEFORE-LOAD GATE. savePrefs() serializes whatever `prefs` holds,
    // so a call that happens BEFORE loadPrefs() has run writes FACTORY STATE over
    // the user's stored blob - silently wiping every setting. This is not
    // Any layout-time write can arm it - one rotation is enough - and the damage
    // is silent: factory settings simply replace the user's, and symptoms like a
    // first-run card that returns on every reload surface far from the cause.
    // loadPrefs() stays above every early
    // caller and this gate stays too: it makes any future repeat of the mistake
    // a no-op instead of a wipe.
    let prefsLoaded = false;

    function clampPrefs(p) {
        const n = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
        const b = (v, d) => (typeof v === 'boolean') ? v : d;
        p.displayDigits = Math.max(1, Math.min(30, Math.round(n(p.displayDigits, PREFS_DEFAULTS.displayDigits))));
        p.internalDigits = Math.max(8, Math.min(64, Math.round(n(p.internalDigits, PREFS_DEFAULTS.internalDigits))));
        p.sciLargeAt = Math.max(1, Math.min(64, Math.round(n(p.sciLargeAt, PREFS_DEFAULTS.sciLargeAt))));
        p.sciSmallZeros = Math.max(0, Math.min(30, Math.round(n(p.sciSmallZeros, PREFS_DEFAULTS.sciSmallZeros))));
        p.editSciZeros = Math.max(0, Math.min(60, Math.round(n(p.editSciZeros, PREFS_DEFAULTS.editSciZeros))));
        // The invariant: internal must outgun display by a real margin.
        if (p.internalDigits < p.displayDigits + 2)
            p.internalDigits = Math.min(64, p.displayDigits + 2);
        p.engNotation = b(p.engNotation, PREFS_DEFAULTS.engNotation);
        if (['dec', 'mix', 'impr'].indexOf(p.fracMode) < 0)
            p.fracMode = PREFS_DEFAULTS.fracMode;
        p.lcdBright = Math.max(1, Math.min(5, Math.round(n(p.lcdBright, PREFS_DEFAULTS.lcdBright))));
        p.lcdContrast = Math.max(1, Math.min(5, Math.round(n(p.lcdContrast, PREFS_DEFAULTS.lcdContrast))));
        p.haptics = b(p.haptics, PREFS_DEFAULTS.haptics);
        p.kbdHints = b(p.kbdHints, PREFS_DEFAULTS.kbdHints);
        p.stackLines = Math.max(3, Math.min(6, Math.round(n(p.stackLines, PREFS_DEFAULTS.stackLines))));
        // A stored shape is clamped into the legal band rather than trusted: a prefs
        // blob edited by hand (or written by an older build) must not be able to make
        // the glass so tall that no keys fit, or so flat it stops being a display.
        p.lcdRatioPortrait = Math.max(LCD_RATIO_MIN, Math.min(LCD_RATIO_MAX,
            n(p.lcdRatioPortrait, PREFS_DEFAULTS.lcdRatioPortrait)));
        // Landscape values are validated against the FIXED list, not against
        // measured geometry: anything off-list - a blob from the old default of
        // 3:2, or hand-edited - snaps to the nearest shape landscape hosts.
        // Log-space distance (shapes multiply, they do not add). Pure data
        // arithmetic at load time: this can never strand a keypad, and unlike
        // the removed clamp it runs exactly once per load, before any drawing.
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
        p.rememberRegisters = b(p.rememberRegisters, PREFS_DEFAULTS.rememberRegisters);
        p.rememberStack = b(p.rememberStack, PREFS_DEFAULTS.rememberStack);
        // Migration for the retired flag. showWelcome was a launch setting
        // ("show it every launch"); welcomeArmed is machine state ("unused
        // since reset"), restored only by Reset all storage. A user who had
        // switched it Off stays off; everyone else keeps the factory armed
        // default. The old key leaves the blob for good - savePrefs writes
        // from PREFS_DEFAULTS' shape, and this ran on the way in.
        if ('showWelcome' in p) {
            if (p.showWelcome === false) p.welcomeArmed = false;
            delete p.showWelcome;
        }
        p.welcomeArmed = b(p.welcomeArmed, PREFS_DEFAULTS.welcomeArmed);
        return p;
    }

    function loadPrefs() {
        // Retired storage, deleted once per boot: rpn-orient-shapes-v1 held the
        // per-orientation shape-usability cache of the removed auto-detect (see
        // SHAPE IS A FIXED LIST). Shapes are fixed lists now - nothing reads or
        // writes that key, and it should not haunt people's localstorage.
        try { localStorage.removeItem('rpn-orient-shapes-v1'); } catch (e) { }
        try {
            const raw = localStorage.getItem(PREFS_KEY);
            if (raw) {
                const o = Object.assign({}, PREFS_DEFAULTS, JSON.parse(raw));
                // Drop them on the way IN too - but only when their flag says the
                // value should not survive, which is what makes this a rule rather
                // than a data-erasure program. A blob written by an older build
                // holds these fields here (notation always did; the fraction view
                // did until it got its flag), and:
                //   flag OFF -> delete, so the launch honours Off instead of
                //               leaking the old value back through the side door;
                //   flag ON  -> keep it for this one launch. The remembered mode is
                //               wanted, and throwing it away would reset somebody's
                //               display on upgrade for no reason - notation escapes
                //               this because its session field already existed, but
                //               the fraction view never had one, so this is the only
                //               copy of it that build ever left. savePrefs strips it
                //               from here on, and the next saveSession re-homes the
                //               value in the session blob, where it belongs.
                // restoreSession still runs afterwards and wins when its field is
                // present, so a value can never arrive twice.
                for (const k in SESSION_OWNED) {
                    if (!o[SESSION_OWNED[k]]) delete o[k];
                }
                prefs = clampPrefs(o);
            }
        } catch (e) { /* absent, blocked, or corrupt: defaults stand */ }
        // The ATTEMPT opens the gate: if storage was unreadable, defaults ARE the
        // live truth and later writes are honest rather than a clobber.
        prefsLoaded = true;
    }

    function savePrefs() {
        // Session-owned fields are stripped, never written here - see SESSION_OWNED.
        // Note the `for in`: this file's catch blocks swallow everything, so when
        // SESSION_OWNED changed from an array to a map, the leftover .forEach() threw
        // on a key-less object and took the whole write with it - silently, prefs
        // simply stopped persisting, with nothing printed. Two assertions in the
        // storage test caught it (they read the blob rather than trusting the
        // round-trip). Anything touching this list must iterate keys, not values.
        if (!prefsLoaded) return;   // before loadPrefs() every write is a clobber
        try {
            const o = Object.assign({}, prefs);
            for (const k in SESSION_OWNED) delete o[k];
            localStorage.setItem(PREFS_KEY, JSON.stringify(o));
        } catch (e) { }
    }

    // --- Session store -------------------------------------------------------
    // What the 'Stored settings' toggles govern lives in its OWN blob, so
    // 'Reset all storage' has exactly two keys to erase and prefs can never
    // smuggle remembered values - and that last clause is now enforced rather than
    // merely hoped for: SESSION_OWNED (above) names the pref fields that are really
    // remembered state, and savePrefs refuses to write them. Until that existed,
    // engNotation sat in BOTH blobs and 'Remember notation = Off' lost every argument
    // with it. Any new mode-style pref must join SESSION_OWNED and grow a flag row.
    // Each remembered thing is one field, written
    // only while its flag is on - turning a flag off deletes its field on
    // the very next save (and restoreSession skips fields whose flag is off,
    // so a field that predates the flag dying still never comes back).
    const SESSION_KEY = 'rpn-session-v1';
    // Boot guard: applyPrefs() at startup calls updateDisplay(), and an
    // unguarded save there would stamp an EMPTY stack over the stored one
    // before it was ever restored. Saves are dead until boot completes.
    let sessionBooting = true;

    function loadSessionRaw() {
        try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || {}; }
        catch (e) { return {}; }
    }

    // Cheap and idempotent: called after every state change that could be
    // worth keeping. Reads the existing blob, overwrites only the fields the
    // flags currently allow, writes back - so a stack save never clobbers
    // registers saved under a different flag combination.
    function saveSession() {
        if (sessionBooting) return;
        try {
            const s = loadSessionRaw();
            if (prefs.rememberAngle) s.angle = Eng.getAngleMode();
            else delete s.angle;
            if (prefs.rememberNotation) s.eng = prefs.engNotation;
            else delete s.eng;
            if (prefs.rememberFrac) s.frac = prefs.fracMode;
            else delete s.frac;
            // The ten keyed slots and the extended ones are one remembered thing:
            // both fields are written or both deleted together, under the flag.
            // (Braces required: two statements after a bare if would let
            // 'Remember registers' off still keep xregs.)
            if (prefs.rememberRegisters) {
                s.regs = Array.from({ length: Eng.KEYED_REGISTERS },
                    (_, i) => { const v = Eng.regGet(i); return v === null ? null : storedText(v); });
                // Extended registers, as pairs: a Map survives neither JSON nor the
                // array-shaped s.regs, and growing that array to cover sparse keys
                // would allocate up to the highest register number. Pairs stay
                // proportional to how many are actually filled.
                s.xregs = Eng.extRegEntries()
                    .map(function (kv) { return [kv[0], storedText(kv[1])]; });
            } else {
                delete s.regs;
                delete s.xregs;      // an old field must not outlive the flag that killed it
            }
            if (prefs.rememberStack)
                s.stack = stack.map(v => storedText(v));
            else delete s.stack;
            localStorage.setItem(SESSION_KEY, JSON.stringify(s));
        } catch (e) { }
    }

    // Runs once at startup, after loadPrefs/applyPrefs and BEFORE the first
    // paint. Every field validated independently: one corrupt value must not
    // sink the others (and none of it may throw - startup is sacred).
    function restoreSession() {
        const s = loadSessionRaw();
        if (prefs.rememberAngle && (s.angle === 'deg' || s.angle === 'rad'))
            Eng.setAngleMode(s.angle);
        if (prefs.rememberNotation && typeof s.eng === 'boolean')
            prefs.engNotation = s.eng;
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
    }

    // ------------------------------------------------------------------
    // THE KEYPAD - data, not markup.
    //
    // Every key on the bed is described once, in the RPN_KEYPAD spec in
    // keypad.js (loaded ahead of this file): its classes, data attributes,
    // inline handler string, the four modifier faces (Normal / Inv / Fn /
    // Fn+Inv), and the computer-keyboard shortcut character it answers to on
    // each face. buildKeypad() instantiates the spec into the two group
    // containers (#keys-fn / #keys-num) before anything reads a button; the
    // modifier painter (updateButtonStates), the menu softkeys (paintKey),
    // the hardware-shortcut maps (kbdMaps) and the hint marks (paintKbdHints)
    // all derive from that same spec, so none of them can disagree with the
    // cap. The old arrangement kept the bed in three places - static markup
    // in the page, five face tables whose Normal column re-stated the
    // markup, and hand-written shortcut maps that copied every face's
    // handler - and the copies could drift. They no longer exist.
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

    // The initial face of a key IS its Normal face - the spec no longer
    // repeats it in a separate label field (that duplication is exactly what
    // this refactor removed). Markup labels (the log base-y subscript, the
    // two mode-key pairs) go through the same exact allowlist the runtime
    // painter uses; a stray '<' then reads as a '<' rather than opening a
    // tag. This build-time copy exists because LABEL_HTML_ALLOWLIST below is
    // a const declared later in the file; the two lists are the same three
    // faces and must stay equal.
    const BUILD_LABEL_HTML = [
        /^log<sub>y<\/sub>\(x\)$/,
        /^<span class="mode-text deg">Deg<\/span>\/<span class="mode-text rad">Rad<\/span>$/,
        /^<span class="mode-text sci">Sci<\/span>\/<span class="mode-text eng">Eng<\/span>$/,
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

    // The repaint list, in the shape updateButtonStates() consumes:
    // [dataFunc, normal, inv, fn, fnInv] with each face a [label, handler]
    // pair or null. DOM order; the order the painter walks them in is not
    // observable (one setLabel per key per repaint).
    const KEYFACE_LIST = KEYPAD_CELLS
        .filter(k => k.faces)
        .map(k => [k.func,
                   k.faces[0] || null, k.faces[1] || null,
                   k.faces[2] || null, k.faces[3] || null]);

    updateDegRadBtnState();


    const stackDisplay = hostId('stack');
    // Entry line parts: the scroll window, its single text child, and the two
    // overflow chips (see .entry-view in CSS).
    const entryView = hostId('entry-view');
    const entryText = hostId('entry-text');
    const ovfLeft = hostId('ovf-left');
    const ovfRight = hostId('ovf-right');

    // The '…' chips are tiny; reserve their width when keeping the cursor in
    // view so a chip can never sit on top of it.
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

        // The cursor is an EMPTY span, drawn by CSS (see #caret): no character
        // of its own to be mistaken for a 1. It still has to be an element with
        // a box, because keepCursorInView() measures where it is on screen.
        // innerHTML needs escaping even though currentInput only ever holds
        // [0-9.e+-] - cheap insurance.
        const minus = (pendingNegative && currentInput === "") ? '-' : '';
        entryText.innerHTML = escHtml(minus + beforeCursor) +
                              '<span id="caret"></span>' + escHtml(afterCursor);
        keepCursorInView();
        // Every state change repaints, so this one call keeps the session
        // blob current without any mutation site having to remember it.
        // Guarded (boot) and flag-filtered (Stored settings) inside.
        saveSession();
    }

    function escHtml(s) {
        return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    }

    // Scroll the entry window just enough that the cursor is visible, leaving
    // room for the overflow chips. This is what makes typing a long number
    // scroll naturally off to the left (the caret rides the right edge), and
    // stepping the cursor with ← walks it back into view from the left.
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

    // Anchor the entry view at the FRONT of a value placed there
    // programmatically (pi, e, recalled numbers). If the text overflows the
    // window, park the cursor in front of the most-significant digit: the
    // user sees the head of the number - "3.14159..." - with the real '…'
    // chip lit at the right edge, and reaches the hidden digits by finger
    // scroll or the arrow keys. The alternative (caret after the value)
    // scrolls to the tail and clips the head off-screen left. Typed
    // keystrokes keep riding the right edge; only programmatic inserts anchor here.
    function anchorEntryStart() {
        updateDisplay();          // must render first: overflow measures in DOM
        if (entryView &&
            entryView.scrollWidth > entryView.clientWidth && cursorPos > 0) {
            // 'In front of the most-significant digit' - and for a negative value
            // that is AFTER its sign, never before it: parking at 0 would put the
            // caret left of '-', where the next keystroke splices in as "7-3.14".
            cursorPos = signLen();
            updateDisplay();      // re-render with the caret at the MSB
        }
    }

    // Canonical TEXT form of a value: what the session blob stores, and the base
    // recall writes into the entry line (see recallText for the one thing recall
    // may add). Deliberately not fmtDisplay - this is the value itself, and it has
    // to survive an unedited round trip digit for digit, so its threshold is the
    // register width (WORK_PRECISION), never the display width.
    //
    // Rule: plain digits whenever every significant digit fits the register - a
    // typed 22-digit integer comes back as those 22 digits, not as '1.23e+21' with
    // the tail hidden behind an exponent. Exponent form is reserved for what
    // genuinely cannot be written out: more significant digits than the register
    // holds (reachable by lowering the internal-digits pref under an existing
    // value), or a magnitude whose plain text would run past twice the register
    // width. Both magnitude bounds are register-derived and SYMMETRIC, so the
    // edit window keeps its promise: every digit the register holds is visible.
    function storedText(v) {
        if (!(v instanceof Decimal)) v = new Decimal(v);
        if (v.isNaN() || !v.isFinite() || v.isZero()) return v.toString();
        if (v.sd() > Eng.getPrecision()) return v.toString();
        const limit = 2 * Eng.getPrecision();
        if (v.e > limit || (-v.e - 1) > limit) return v.toString();
        // Enough decimal places for any register-sized value; the trim puts
        // back what toFixed pads on (toFixed cannot lose anything here).
        let s = v.toFixed(Eng.getPrecision());
        if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
        return s;
    }

    // Placeholder zeros in a value's plain text: the zeros that carry no
    // information - those after the last significant digit, and those between
    // the decimal point and the first one. Zeros BETWEEN significant digits are
    // not padding (10000000000000000001 has twenty real digits and zero
    // padding), which is what lets one threshold serve both directions.
    function padZeros(v) {
        const trailing = Math.max(0, v.e + 1 - v.sd());
        const leading = v.e < 0 ? (-v.e - 1) : 0;
        return trailing + leading;
    }

    // Exponent form at FULL register precision - every significant digit the
    // value holds. Deliberately not sciText(), which rounds to the DISPLAY
    // width: routing an edit-window value through it would silently truncate 40
    // digits to 15, the exact bug this formatter exists to prevent.
    function sciFullText(v) {
        const dp = Math.max(0, v.sd() - 1);       // sd-1 places == all sig digits
        let s = v.toExponential(dp);
        const at = s.indexOf('e');
        let m = s.slice(0, at);
        if (m.indexOf('.') >= 0) m = m.replace(/0+$/, '').replace(/\.$/, '');
        return m + s.slice(at);
    }

    // Text for a value recalled INTO THE EDIT WINDOW. storedText() plus one
    // rule of its own: when the plain form is mostly placeholder zeros, write it
    // in exponent form instead - 20000000000000000000 reads '2e+19' while
    // 12345678901234567891 keeps all twenty digits, because only the first is
    // padded. Nothing is hidden: sciFullText prints every stored digit, and the
    // entry parser takes '2e+19' straight back (the exponent token is already
    // cursor-atomic and EE-editable), so an unedited round trip stays exact.
    //
    // Applied on RECALL only. Typed text is never reformatted and ± keeps the
    // shape it was given - collapsing digits the user just typed, mid-edit, would
    // destroy the one thing the edit window is for.
    //
    // EDIT_SCI_ZEROS = 0 (the default) disables compaction entirely: every
    // recall shows every digit. Note the
    // inversion - 0 means OFF here, not 'tolerate no zeros'; a tolerance of zero
    // would compact 1200 to 1.2e+3, which nobody wants.
    function recallText(v) {
        if (!(v instanceof Decimal)) v = new Decimal(v);
        if (EDIT_SCI_ZEROS > 0 && !v.isNaN() && v.isFinite() && !v.isZero()
            && padZeros(v) > EDIT_SCI_ZEROS) {
            return sciFullText(v);
        }
        return storedText(v);
    }

    // Put a stored value into the entry line at its FULL internal precision - not
    // the 15 digits the stack display shows. Edit -> ENTER, RCL -> ENTER and
    // Lst X -> ENTER must round-trip all WORK_PRECISION guard digits; handing over
    // only the displayed digits silently truncated every recalled value to 15
    // significant digits on its way back onto the stack. The '…' chip plus scroll
    // cover what does not fit the window.
    function recallToEntry(v) {
        currentInput = recallText(v);
        cursorPos = currentInput.length;   // fits-case: caret after the value
        pendingNegative = false;           // a '-' in the text is the value's own
        anchorEntryStart();
    }

    // The entry line's three finger gestures, all decided by ONE state machine:
    //   tap        -> put the cursor under the finger
    //   drag       -> pan the window sideways
    //   hold (no move) -> PASTE the clipboard: commit the line, land the value
    // touch-action:none up at .screen-container hands us the whole gesture, and
    // user-select:none on .input-line stops the browser selecting underneath it:
    // a drag that runs out of scroll travel, or moves faster than the pan, would
    // otherwise fall through into a native selection rectangle. There is nothing
    // here for a partial selection to mean (a calculator entry line takes one
    // number), so it is suppressed outright and copying is an explicit action:
    // the rail at the left, Ctrl-C / Ctrl-V, or this hold.
    //
    // Hold length is the discriminator between tap and paste. A check for 'is
    // there an open selection?' looks like the natural second guard and does not
    // work: the browser collapses any existing selection at POINTERDOWN, so by
    // the time a pointerup listener runs it always reads collapsed (verified -
    // open at pointerdown, gone at pointerup). Testing it here would be dead
    // code that reads like protection.
    const LONG_PRESS_MS = 450;
    (function attachEntryPan() {
        if (!entryView) return;
        let startX = 0, startScroll = 0, pid = null, panning = false, downAt = 0;
        let holdTimer = null, pasted = false;

        // The hold is armed at press and cancelled by the first move over the
        // drag threshold: a pan must never paste just because it took its time.
        // Firing on the timer (not at release) is what lets the box darken under
        // the finger at the moment the action happens, which is how every other
        // long-press in this app behaves - and it means a hold that ends off the
        // window still pastes, because the decision was already made honestly.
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
        // A release that never crossed the drag threshold AND never reached the
        // hold time was a TAP: put the cursor where it landed. Deliberately in
        // this same listener rather than a separate click handler - the pan state
        // machine already knows whether this gesture moved, and two listeners
        // deciding 'was it a tap?' would eventually disagree (a drag that ends
        // under the threshold, a click arriving after pointercancel, and so on).
        entryView.addEventListener('pointerup', (e) => {
            if (e.pointerId === pid) {
                // Read the timer BEFORE clearing it: holdTimer is what says 'the
                // 450ms never arrived, so this gesture was a tap'. Sampling that
                // after disarmHold() would read the null disarmHold just wrote -
                // a guard that is false on every single tap, silently turning
                // tap-to-position off while everything else still looked right.
                const held = holdTimer !== null;
                disarmHold();
                // !pasted: a gesture whose timer already fired was a PASTE, and a
                // paste is positioned by the cursor, not by the finger. Jumping
                // the caret to the press point afterwards would undo where the
                // user had deliberately put it (the tap that came before the
                // hold), which is the whole point of the pair.
                if (!panning && !pasted && held) placeCursorAt(e.clientX);
            }
            if (e.pointerId === pid) pid = null;
        });
        entryView.addEventListener('pointercancel', (e) => {
            if (e.pointerId === pid) { disarmHold(); pid = null; }
        });
    })();

    // --- the copy rail: one column, two windows, one gesture ----------------
    // The faint box at the left of the stack rows and the one under them in the
    // entry line are the same control: tap it to put a value on the clipboard at
    // FULL stored precision (not the 15 digits the display shows). On the stack
    // that is the level's value; here it is whatever the edit line holds, which
    // for a recalled or computed value is every guard digit.
    //
    // Deliberately NOT tap-on-the-number: a tap in the entry line already means
    // "cursor here", and re-using the same gesture for two actions in one widget
    // is how you get a calculator that copies when you meant to edit. Reserving
    // its own column keeps both meanings intact, and puts the entry copy exactly
    // under the stack control that already does this job.
    const entryCopyBtn = hostId('entry-copy');

    function entryCopyText() {
        if (currentInput !== '') return currentInput;
        // Nothing typed: hand back the top of the stack in full, so the rail is
        // never a dead key - "copy this number" is what it means on the stack.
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
        // Bound to the HOST: while popped out the gesture happens in the
        // pop-out window, and a lift listener left on the tab would never
        // fire - a held key would repeat forever with nothing to stop it.
        hostWindow().addEventListener('pointerup', lift);
        hostWindow().addEventListener('pointercancel', lift);
        // The copy rides the CLICK, not pointerdown: a button is exactly the
        // element whose activation is cancelled by dragging off it or by a
        // pointercancel, and 'I meant to leave' must not be answered with a
        // clipboard write. Click is also the event a keyboard-activated press
        // (Enter/Space on the focused button) produces, so this one line covers
        // finger, mouse and keyboard with no double-fire anywhere.
        entryCopyBtn.addEventListener('click', (e) => {
            e.preventDefault();
            copyEntryValue();
            // A cursor left parked on this button means every later Enter/Space
            // fires it again - invisible on an LCD that draws no focus ring.
            entryCopyBtn.blur();
        });
    }

    // --- clipboard in and out of the edit line ------------------------------
    // A pasted number is a WHOLE value arriving from outside the keypad, so it
    // lands as the entry instead of being spliced into it - see pasteIntoEntry.
    // That is also why hold-to-paste does not fight tap-to-position: positioning
    // decides where the NEXT TYPED DIGIT goes, and a paste never competes with it
    // because it commits the line first, exactly as π and e do.
    function sanitizeClipboardText(raw) {
        // Split the clipboard text into [optional sign][mantissa][exponent] and
        // rebuild only the parts that are legal here. Two traps decided the shape
        // of this: a paste must never be turned into a DIFFERENT number, and it
        // must never leave the entry line in a state no key could have typed.
        let s = String(raw).replace(/[^0-9.eE+-]/g, '');   // digits, dot, exponent, sign
        if (!/[0-9]/.test(s)) return '';
        const neg = s.startsWith('-');
        const eAt = s.toLowerCase().indexOf('e');
        let mant = eAt < 0 ? s : s.slice(0, eAt);
        let expo = eAt < 0 ? '' : s.slice(eAt + 1);
        // Mantissa: at most one '.', and no signs inside it - '3-4' is not a
        // number anyone can enter, so the stray sign goes rather than the digits.
        mant = mant.replace(/[-+]/g, '');
        const dAt = mant.indexOf('.');
        if (dAt >= 0) mant = mant.slice(0, dAt + 1) + mant.slice(dAt + 1).replace(/\./g, '');
        // Exponent: an optional sign and digits, nothing else. Dropping the sign
        // here would multiply the number by 1e2n - so a malformed exponent is
        // discarded whole rather than repaired into a different value.
        const em = /^(e|E)?([+-]?)(\d+)/.exec(expo);
        expo = (em && em[3]) ? (em[2] || '') + em[3] : '';
        if (!/[0-9]/.test(mant)) {
            // '.5' is a legal entry, but a bare sign or dot in front of nothing
            // is not - and 'e19' with no mantissa means the exponent came from
            // something that was never a number.
            if (!expo || !/\d/.test(expo)) return '';
            mant = '1';
        }
        s = mant + (expo ? 'e' + expo : '');
        return (neg && /[0-9]/.test(s) ? '-' : '') + s;
    }

    // `raw` is the text when the caller already has it (a paste event, or
    // Ctrl-V's keydown carrying clipboardData); with nothing handed in, read the
    // clipboard ourselves. A rejected read says 'use Ctrl-V' rather than failing
    // silently - the gesture was right, the permission was not.
    function pasteIntoEntry(raw) {
        const finish = (v) => {
            // Sanitize FIRST and refuse before anything is committed: a clipboard
            // that turns out to hold nothing usable must not have pushed the user's
            // entry onto the stack on its way to ERR.
            const text = sanitizeClipboardText(v == null ? '' : v);
            if (text === '') { flashErr(); return; }   // nothing usable to paste
            // Commit, then land. A paste is a whole number arriving from outside
            // the keypad - exactly what a constant insert is - so it takes
            // insertConst's rule: "12" with a paste of "34" means 12 THEN 34, two
            // stack entries, never "1342" spliced into a number nobody finished.
            // Splicing could not be made safe: pasted text and line are each legal
            // while their interleave need not be - paste "1e5" at index 1 of "2.5"
            // and ENTER reads "21e5.5", cannot parse it, and CLEARS the entry: an
            // edit gesture that eats the number. (The same trap as a leading '-',
            // except there ± owns the sign; here nothing owned the splice.) Nor is
            // splicing a calculator convention - Windows, macOS and iOS calculators
            // all take a pasted value AS the entry; none has a caret in its display
            // to splice at. Digits still insert at the cursor when TYPED, which is
            // what ← / → and tap-to-position exist for.
            // handleEnter() and not commitForOp(): nothing can refuse after this
            // point, and a pendingCommit left standing outside a runRefused() body
            // gets handed back by the NEXT refusal: this push resurrected into the
            // entry line at an unrelated moment. insertConst takes the same line,
            // and section H of recall_test.js shows what the alternative costs.
            if (currentInput !== "" && currentInput !== "-") handleEnter();
            appendNum(text);
            // No lamp: unlike a copy, a paste lands where you are looking - the
            // number appearing on the line is its own confirmation.
        };
        if (raw !== undefined) { finish(raw); return; }
        const byHand = () =>
            // Permission refused, not a secure context, or no readText at all.
            // ERR because the gesture asked for something that did not happen -
            // and the toast says which door is still open (Ctrl-V needs no
            // permission from us, the browser feeds it the clipboard itself).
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

    // Map a horizontal screen position in the entry line to a cursor index in
    // currentInput. Geometric, not caretRangeFromPoint: the rendered line is
    // [before][caret span][after], so the DOM offset of a hit carries an
    // off-by-one that depends on which side of the caret it landed on and
    // whether the pending-minus prefix is present. Walking character boundaries
    // with Range rects against the two real text nodes sidesteps all of it -
    // the caret is never in the walk (it is an element, not a text node, and
    // since becoming a drawn box it carries no character at all).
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
        // Never come to rest between 'e' and its sign: an exponent marker is one
        // token, exactly as moveCursor treats it. Land after the pair instead.
        if (markerAt(currentInput, best - 1)) best++;
        // ...and never left of a leading sign, which is the same wall ← stops at:
        // a tap in the blank space before '-' means 'in front of the number', not
        // 'in front of its sign' (the clamp below would otherwise be reachable at 0).
        cursorPos = Math.max(signLen(), Math.min(currentInput.length, best));
        updateDisplay();                           // keepCursorInView scrolls to it
    }

    /**
     * Append one key or whole value to the entry line at the cursor.
     * One parameter: every multi-character insert is an arriving VALUE (a
     * constant, a paste) and takes the anchor treatment below.
     */
    function appendNum(num) {
        // A number has exactly one decimal point, and only in its mantissa. Without
        // this a second '.' is accepted and parseFloat() silently truncates
        // ("1.2.3" -> 1.2); a '.' inside an exponent does the same ("1e+2.5" -> 100).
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
        // += length, not ++: multi-char inserts (pi, e) must leave the cursor after
        // the whole value instead of inside it.
        cursorPos += char.length;

        // Apply a pending minus the moment real digits arrive - any insertion
        // beginning with a digit or dot IS "the first digits", including whole
        // 40-character inserts like pi or e.
        if (pendingNegative && /^[0-9.]/.test(char)) {
            if (!currentInput.startsWith('-')) {
                currentInput = "-" + currentInput;
                cursorPos++;
            }
            pendingNegative = false;
        }

        // A 40-digit constant never fits the window: anchor the view at its
        // front instead of letting the end-of-value caret drag the MSB digits
        // off-screen left (see anchorEntryStart). Single keystrokes keep the
        // natural right-edge scroll.
        //
        // The anchor is a property of an INSERT - a whole value arriving at once -
        // not of the string being long: it parks the cursor after any sign so
        // '3.14159...' reads from its head. Constants and pastes both qualify.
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
    //
    // The undo reports through flashErr(): every error path already reaches ERR,
    // so none has to name commitUndo() itself. State is module-level because
    // refusing code runs in callees of handleOp()/calcFunc(); a local cannot
    // cross that seam.
    let pendingCommit = null;      // { value, refused } while an op is in flight
    let commitUndoArmed = false;   // true only inside a runRefused() body

    // Drop-in replacement for `if (currentInput !== "") handleEnter();`.
    //
    // A lone "-" counts as EMPTY, not as an entry: handleEnter() cannot push it,
    // and its bail-out clears the window - committing would destroy a sign in
    // progress, which this whole mechanism exists to prevent. insertConst carves
    // out the same case for the same reason.
    function commitForOp() {
        if (currentInput === "" || currentInput === "-") return false;
        handleEnter();
        // Only if it really landed: ENTER drops a malformed line (the orphaned
        // marker left by backspacing "5e+3"), and that should stay dropped.
        if (stack.length > 0) pendingCommit = { value: stack[stack.length - 1] };
        return true;
    }

    // Mark the in-flight commit as refused. flashErr() calls this, so error paths
    // need no changes; with nothing armed it does nothing at all, which is what
    // keeps refusals that never commit an entry (clipboard, the menu's numeric
    // editor) from recalling anything.
    function commitUndo() {
        if (commitUndoArmed && pendingCommit !== null) pendingCommit.refused = true;
    }

    // Run an operation body with the undo armed. Does NOT clear pendingCommit on
    // entry: commitForOp() has to run first (the op works on what it pushes), so
    // that would erase the push this is here to undo. Handlers are synchronous and
    // cannot nest, and the finally clears unconditionally - no early return, and no
    // engine that threw, can leave the flag set for whoever presses a key next.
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

    // Edit's move: pop, then recall at full precision with the caret after it.
    // The pop is identity-guarded - an error path that consumed something and
    // forgot to restore it would leave a different value on top, and eating THAT
    // would be worse than the bug being fixed. Either way the number reaches the
    // entry line; the stack keeps whatever that path left on it.
    function recallFromStack(v) {
        if (stack.length > 0 && stack[stack.length - 1] === v) stack.pop();
        recallToEntry(v);
        updateDisplay();
    }

    // Insert a library constant - the π and e keys and every Constants-menu
    // row. A constant is a VALUE, not text to splice into a number in
    // progress, so a pending entry line is committed first exactly as DUP,
    // EDIT and every operator commit it ("2 pi" means 2 then pi - two stack
    // entries - never "2pi3.14..." spliced mid-number). The one exception is
    // a lone '-': not a number (pushing it would fail and clear the sign),
    // it is the head of the negative constant being entered, so appendNum
    // inserts into it - landing "-3.14..." as typed. A bare pending minus
    // with an empty line needs no special case: appendNum already folds that
    // flag in, giving -pi untouched.
    function insertConst(num) {
        if (currentInput !== "" && currentInput !== "-") handleEnter();
        appendNum(num);
    }

    // Clear Current Entry (C)
    function handleClear() {
        cancelStoArm();   // 'stop what you're doing' also covers an armed pick
        currentInput = "";
        cursorPos = 0;
        pendingNegative = false;
        updateDisplay();
    }

    // All Clear - clears stack and input. pendingNegative must be dropped too:
    // it is a half-typed minus sign, not a mode, and if it survives AC the next
    // digit typed comes out negated with nothing on screen to explain why.
    function handleAllClear() {
        cancelStoArm();   // an armed pick pointing at a stack that no longer
        Eng.clearStack();   // exists must not survive it; registers do
        Eng.setLastX(null);
        currentInput = "";
        cursorPos = 0;
        pendingNegative = false;
        updateDisplay();
    }

    // Edit - Pop from stack into edit window. A mover, so it does NOT touch
    // lastX: Lst X exists to serve the calculation flow (recall an operand of
    // the last computation), not as an undo buffer. Pressing Edit mid-flow to
    // fix an entry must never destroy the value being worked with - and while
    // Edit followed by C can lose a value, so can Drop, and Drop has never
    // saved one either. The HP rule this calculator follows, exactly:
    //
    //   Any operator that consumes one or more values from the stack stores
    //   the value in position 0 into Lst X (a pending entry is pushed first,
    //   as if ENTER). No other operation that changes position 0 - pushing a
    //   number, any stack move including this one - sets Lst X.
    function handleEdit() {
        if (currentInput !== "") {
            handleEnter();
        }
        
        if (stack.length > 0) recallToEntry(stack.pop());
    }

    /* --- keypad operations -------------------------------------------------
       Every key that changes the stack is three steps: commit whatever is in the entry
       line so its value reaches the stack first, hand the operation to the engine, then
       repaint (updateDisplay also saves the session). A refusal leaves the stack exactly
       as it was and ERR says why. */

    /** Run one engine operation and repaint; a refusal reports itself first. */
    function runOp(op) {
        const r = op();
        // Engine operations report refusal as a returned value rather than an
        // exception, so ERR and the error log are lit from this one place for
        // every guarded key. refuse() also arms the entry-line undo through
        // flashErr(); movers never refuse, so their ERR stays dark.
        if (!r.ok) refuse(r.error);
        updateDisplay();
        return r;
    }

    function handleEnter() {
        // ENTER commits the entry line. Half-typed exponent forms are trimmed first
        // ("2e+", "-e-15"); a line that still will not parse is DROPPED rather than
        // pushed, taking its pending sign with it. Either way the window clears -
        // what it held has been dealt with - so the next digit starts a new number.
        if (currentInput === '') { updateDisplay(); return; }
        const entry = currentInput.replace(/^(-?)e[+-]/, '$1').replace(/e[+-]?$/i, '');
        if (!Eng.enter(entry).ok) pendingNegative = false;
        currentInput = ''; cursorPos = 0;
        updateDisplay();
    }

    function handleOp(operator) {
        commitForOp();
        // The finally-guard matters: an early refusal must not leave lastCalc
        // stuck on. It sits inside runRefused so a refusal clears the flag and
        // hands back the entry line before anything else looks at it.
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.binaryOp(operator)); } finally { lastCalc = false; }
        });
    }

    function calcFunc(name) {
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
        commitForOp();
        runRefused(() => {
            lastCalc = true;
            try { runOp(() => Eng.func2(name)); } finally { lastCalc = false; }
        });
    }

    /* Movers: given too few levels an HP machine does nothing at all, so these cannot be
       refused and ERR stays dark - a refusal would report a failure that did not happen. */
    function mover(op) {
        if (currentInput !== '') handleEnter();
        runOp(op);
    }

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
    function handlePercent() { mover(Eng.percent); }
    function handlePercentInv() { mover(Eng.percentInv); }

    /* Operations that take their count or second operand off the stack first. They can
       refuse (a bad index, a zero base), so they arm the entry-line undo like arithmetic. */
    function countedOp(op) {
        commitForOp();
        runRefused(() => { runOp(op); });
    }

    function handleNPick() { countedOp(Eng.nPick); }
    function handleNDrop() { countedOp(Eng.nDrop); }
    function handleNRollDown() { countedOp(Eng.nRollDown); }
    function handleNRollUp() { countedOp(Eng.nRollUp); }
    function handlePctChange() { countedOp(Eng.percentChange); }
    function handleRoot() { countedOp(Eng.root); }
    function handleLogY() { countedOp(Eng.logBase); }

    // Recall Last X
    function handleLastX() {
        if (Eng.getLastX() !== null) recallToEntry(Eng.getLastX());
    }

    // --- STO / RCL ---------------------------------------------------------
    // One key, two operations: STO arms a store, Inv-STO (RCL) arms a recall.
    // Arming puts the keypad into register-pick mode: every digit button grows
    // a corner tag whose COLOUR shows occupancy (orange = holds a value, dim =
    // empty). NO dialog box ever appears in this flow - it would shatter the
    // hardware-calculator metaphor. Instead every invalid pick is a silent
    // no-op that KEEPS the arm: store-with-nothing-on-the-stack and
    // recall-of-an-empty-register change nothing at all, and the visible tags
    // explain why. Clearing lives only in the store flow: while STO is armed
    // '.' grows a 'Clear' tag (press it to enter clear mode), digits then
    // clear single registers, and ⌫ - tagged 'Clear 0-9' - wipes all ten.
    // Store leaves the value on the stack (level 0 untouched) and never
    // touches lastX; recall writes into the ENTRY LINE, replacing whatever was
    // being typed, so the recalled value can be edited before it is used.
    function armSto(mode) {
        stoMode = mode;
        const rootEl = hostRoot();
        rootEl.classList.toggle('sto-armed', mode === 'sto');
        rootEl.classList.toggle('rcl-armed', mode === 'rcl');
        rootEl.classList.toggle('clr-armed', mode === 'clr');
        paintRegTags();
    }

    // Occupancy colouring: registers[] is JS-only knowledge, so mirror it onto
    // the digit buttons as .reg-filled every time a pick is armed (and after
    // any clear while in clear mode, where the arm - and the tags - persist).
    //
    // Reading `registers` directly rather than through regGet is correct here, not
    // an oversight of the accessor rule: this loop walks digit buttons, and a digit
    // button can only ever name 0-9. The SSTO/SRCL registers outside that range have
    // no button to tag, which is exactly why clearEveryRegister() - not this painter -
    // is what guarantees they can be emptied.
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

    // STO: commit a pending entry first (like every mover), so typing a number
    // then STO stores what you can see. Arming is UNCONDITIONAL - even with an
    // empty stack - because the armed state is also how you reach clearing
    // registers ('.' -> Clear); digits simply do nothing until there is a
    // value to store, and the dim tags say so.
    function handleSto() {
        if (stoMode === 'sto') { cancelStoArm(); return; }   // pressing it again disarms
        if (currentInput !== "") {
            handleEnter();
        }
        armSto('sto');
    }

    function handleRcl() {
        if (stoMode === 'rcl') { cancelStoArm(); return; }
        if (currentInput !== "") {
            handleEnter();
        }
        armSto('rcl');
    }

    // --- SSTO / SRCL: register number from the stack ------------------------
    // STO and RCL take their register from a digit key, which caps them at 0-9.
    // These two take it from X instead, so any integer names a register - useful
    // in a loop, or for filing more values than there are keys. Both are direct
    // actions with no arming step and no tags: press once, it happens.
    //
    // SSTO  Y value, X number -> registers[X] = Y, BOTH consumed   (stack -2)
    // SRCL  X number          -> X replaced by registers[X]        (depth same)
    //
    // Note the two deliberate divergences from their namesakes, both following
    // what the operation needs rather than what STO/RCL do:
    //   * SSTO CONSUMES the value. Plain STO leaves level 0 alone because you are
    //     arming a pick and losing your working number mid-calculation would be
    //     hostile; SSTO is a complete statement - "file this copy under 42" - and
    //     leaving a stray duplicate on top of the stack after it would be worse.
    //   * SRCL pushes onto the STACK. Plain RCL writes the ENTRY LINE so the
    //     recalled value can be edited before use; SRCL is arithmetic-shaped, its
    //     register number came off the stack so its result goes back on.
    // Neither touches lastX: that belongs to calculations, per handleDrop.
    //
    // ERRORS: every failure is flashErr() with the stack EXACTLY as it was -
    // nothing consumed, no register written. That is why these two PEEK at the
    // stack and validate before removing anything. The pop-validate-push-back
    // pattern used by the n-operations works too, but it has to remember to put
    // the value back on each of its reject paths; peeking has no such path to
    // forget, so a future edit cannot leak a half-executed operation.
    function regNumberFromStack(v) {
        // Validate a candidate register number. Returns the integer, or null if
        // this value cannot name a register.
        //
        // isInteger() first - and it must be the Decimal method, not
        // Number.isInteger(), which is ALWAYS false for a Decimal (see
        // handleNPick: that exact mistake silently rejected every count after the
        // engine port). isInteger() also covers NaN and Infinity, both false.
        if (!v.isInteger()) return null;
        // Then the safe-integer bound, which is not caution about big numbers but
        // about identity. Measured on this build's decimal.js: 9007199254740993
        // reports isInteger() === true, yet toNumber() returns 9007199254740992 -
        // two distinct values that would silently share one register. Past
        // MAX_SAFE_INTEGER the Map key stops being the number you typed, so a
        // "store" could overwrite a different register than its "recall" reads.
        // Refusing is the only honest answer; ERR is correct, not conservative.
        const n = v.toNumber();
        return Number.isSafeInteger(n) ? n : null;
    }

    function handleSsto() {
        cancelStoArm();                 // a direct action cannot leave a pick armed
        commitForOp();
        runRefused(() => {
            if (stack.length < 2) { flashErr(); return; }     // need value AND number
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }           // not an integer: nothing moved
            Eng.regSet(n, stack[stack.length - 2]);              // Y is the value
            stack.length -= 2;                               // consume both
            updateDisplay();
        });
    }

    // SCLR - Inv on C. Consumes X as a register number and empties that register,
    // returning nothing: the stack loses exactly one level.
    //
    // The name follows SSTO/SRCL, where S marks "the register comes off the stack"
    // - which is the whole point of this op and the thing worth naming. SRCL and
    // SCLR differ by one letter (R recall / C clear) and sit on different keys;
    // systematic beats pretty when the pattern teaches itself.
    //
    // AN EMPTY REGISTER IS NOT AN ERROR - deliberate, and the opposite of SRCL.
    // SRCL must refuse an empty register because it has no value to hand back: it
    // cannot do what was asked. SCLR CAN do what was asked - the register is empty
    // afterwards either way - so refusing would be reporting a failure that did not
    // happen, and would leave a loop that clears registers unable to tell "was
    // filled" from "did not work" without a second pass. Clearing what is already
    // clear succeeds, quietly.
    //
    // What DOES error: nothing on the stack, and a number that cannot name a
    // register (non-integer, or past MAX_SAFE_INTEGER - see regNumberFromStack for
    // why that bound is about identity rather than size). Both leave the stack
    // byte-identical.
    function handleSclr() {
        cancelStoArm();                          // a direct action leaves no pick armed
        commitForOp();
        runRefused(() => {
            if (stack.length < 1) { flashErr(); return; }
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }   // cannot name a register: X survives
            stack.pop();                         // the number is consumed either way
            Eng.regSet(n, null);                     // clearing an empty one is fine
            updateDisplay();
        });
    }

    function handleSrcl() {
        cancelStoArm();
        commitForOp();
        runRefused(() => {
            if (stack.length < 1) { flashErr(); return; }
            const n = regNumberFromStack(stack[stack.length - 1]);
            if (n === null) { flashErr(); return; }
            // Checked BEFORE the number is consumed: an empty register means no
            // operation at all, so X must survive to be corrected into a register
            // that exists. Popping first would turn "wrong register" into "and now
            // you have lost your index too".
            const v = Eng.regGet(n);
            if (v === null) { flashErr(); return; }
            stack[stack.length - 1] = v;    // consume the number, push the value
            updateDisplay();
        });
    }

    // The digit that finishes an armed pick. Shared by the keypad listener
    // below and the keyboard handler. Failure paths are silent no-ops that
    // stay armed - pick a different register, or another key to disarm.
    function completeStoArm(n) {
        if (stoMode === 'sto') {
            if (stack.length < 1) return;               // nothing to store: stay armed
            Eng.regSet(n, stack[stack.length - 1]);         // value stays on the stack
            cancelStoArm();                             // tags vanishing = confirmation
        } else if (stoMode === 'rcl') {
            const v = Eng.regGet(n);
            if (v === null) return;                     // empty register: stay armed
            recallToEntry(v);                           // full digits into the entry line
            cancelStoArm();
        } else if (stoMode === 'clr') {
            // Stay in clear mode on purpose: the tag visibly dimming IS the
            // proof the wipe worked, which vanishing tags could never give.
            Eng.regSet(n, null);
            paintRegTags();
            return;
        }
        updateDisplay();
    }

    // ⌫ while in clear mode: empty the TEN KEYED registers (0-9) and nothing else.
    // Stays armed, so all ten tags dim at once - the bank visibly emptying is the
    // proof, which is why no confirmation is needed here.
    //
    // THE SCOPE IS 0-9 ON PURPOSE. Widening it to every register would make an
    // UNCONFIRMED key silently more destructive than any screen can show: one
    // press erasing registers nothing has ever displayed. The tag is the promise,
    // and the key does exactly what it says; Menu > Registers > Clear all owns
    // the wider wipe, twice-confirmed.
    //
    // The two clears differ in blast radius, and their confirmation cost follows it:
    //   ⌫  here  - ten registers, every one VISIBLE at the moment of pressing (clear
    //              mode paints each digit key orange if filled, grey if empty), and
    //              the arm persists so you watch them dim. One press.
    //   Menu     - EVERY register, including SSTO numbers nothing showed before that
    //              screen existed. Asks twice, arming red.
    // Confirm cost tracks how much you can see as you commit, which is the property
    // that actually matters - not how many registers are involved.
    function clearKeyedRegisters() {
        Eng.clearKeyedRegisters();
        paintRegTags();
    }

    // One capture-phase listener decides what a keypad tap means while armed:
    //   digit button  -> complete/clear the pick (stopPropagation keeps the
    //                    inline appendNum() handler from ever running)
    //   '.'           -> store flow only: enter clear mode / leave it again
    //   ⌫             -> clear mode only: clear the ten keyed registers (0-9)
    //   STO key       -> its own handler toggles/switches; hands off here
    //   anything else -> disarm first, then behave completely normally
    // Doing it in capture on .keypad covers all 46 buttons without touching a
    // single inline onclick.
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
    // Toggle Fn mode - lightweight state change + update buttons
    // --- Menu mode ---------------------------------------------------------
    // A modal that takes over the LCD (see .menu-display CSS) reached via the
    // Menu key on row 2, beside C - a key of its own since the 'e' constant came off
    // the bed, where earlier it was STO's Fn face. The stack
    // keeps its state underneath; leaving the menu restores it untouched.
    // While open: the top row is a softkey strip ([Exit][Back][up][OK][down]),
    // every other key dims inert, and the hardware keyboard routes here first.
    let menuOpen = false;
    let menuPath = [];        // stack of screen ids; empty = main menu
    let menuSel = 0;          // highlighted row (keyboard/softkey selection)
    // A description page open over the highlighted constant row. NOT a menuPath
    // level: it is a view of the row you are already on, so Back and Exit keep
    // their usual meaning, Up/Down keep moving rows (the text follows), and no
    // breadcrumb has to explain it.
    let menuInspect = false;

    // ------------------------------------------------------------------
    // Documentation: plain text in, LCD pages out.
    //
    // The Help chapters and the About / Welcome copy are prose held as plain
    // text in docs.js next to this file; a screen points at its share of it by
    // name: { doc: 'h_stack' }.
    //
    // docs.js arrives through a classic script tag, not fetch(), and that choice
    // is not stylistic: a page opened straight from disk (file://) cannot read a
    // second file any other way. Chrome refuses fetch/XHR to file: URLs outright,
    // Firefox gives every local file its own opaque origin so there is no "same
    // origin" to be a member of, and Safari differs again - while a classic script
    // loads from disk in all of them, which is the same reason decimal.min.js is a
    // plain tag. The cost of that one mechanism is that the text must live inside a
    // JavaScript string (see the wrapper documented at the top of docs.js), and
    // that a module script would NOT work: modules are fetched under CORS rules,
    // so a type="module" attribute on that tag silently breaks file://.
    // tools/docs-test.js asserts the tag stays a classic one, because the failure
    // is invisible from an http:// preview and only shows up when someone opens
    // the file directly.
    //
    // The markup is a deliberately tiny subset of markdown, because this text is
    // edited by hand - often on a phone - and every feature a formatter supports
    // is one more thing an ordinary sentence can trigger by accident:
    //
    //   blank line        separates paragraphs
    //   ## Word           section heading (the LCD's underlined .menu-h line)
    //   **word**          bold - key names and literals, which is what the copy
    //                     already used <b> for
    //   _word_            italic - variables (x, y, n). Needs whitespace or
    //                     punctuation on the near side, so text like x_y cannot
    //                     italicise itself into a different meaning
    //   [text](#h_sto)    jump to another Help chapter; validated against DOCS,
    //                     because an id that does not exist must not offer a tap
    //                     that goes nowhere
    //   [text](https://…) external link, opened in a new tab
    //   <br>              break inside a paragraph (the worked examples)
    //
    // Raw <b> <i> <em> <strong> <sup> <sub> <br> also pass through for what the
    // subset cannot say: x<sup>y</sup>, log<sub>y</sub>(x). Any OTHER tag - and any
    // tag carrying an attribute - is escaped and reads as the text typed, on the
    // same rule and for the same reason as LABEL_HTML_ALLOWLIST by the keypad
    // labels: this copy is written by us, so the guard is against a future edit
    // going wrong by accident, not against hostile input. HTML entities keep
    // working (&times;, &rarr;, and the &nbsp; runs that align the worked
    // examples); a bare & is escaped to match.
    // ------------------------------------------------------------------
    const DOC_TAGS = /^<\/?(b|i|em|strong|sup|sub|br)\/?>$/;

    // One block's text -> inline html. Escaping comes before any markup is
    // honoured, and in this order on purpose: tags first (so a rejected tag gets
    // its own & escaped exactly once), then the bare ampersands left outside.
    // The entity test allows a DIGIT after the first letter: &sup2; and &sup3;
    // appear in the copy, and an [a-zA-Z]+ lookahead escaped them into visible
    // '&sup2;' text - caught by the round-trip test, which is what it is for.
    function mdInline(t) {
        return t
            .replace(/<[^>]*>/g, (all) => DOC_TAGS.test(all) ? all : escHtml(all))
            .replace(/&(?![a-zA-Z][a-zA-Z0-9]*;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;')
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
                if (href.charAt(0) === '#') {
                    const id = href.slice(1);
                    return DOCS[id] === undefined ? label
                        : `<span class="menu-link" onclick="docLink('${id}')">${label}</span>`;
                }
                return /^https?:/i.test(href)
                    ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`
                    : `[${label}](${href})`;      // not a link we know how to make
            })
            .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
            .replace(/(^|[\s(>])_([^_\n]+)_(?=[\s).,;:!?)\]<]|$)/g, '$1<i>$2</i>');
    }

    // Doc text -> page html: blocks split on blank lines, one paragraph (or
    // heading) each. No lists, tables or nesting - this copy is headings and
    // paragraphs, and supporting what nothing uses is how a small formatter
    // turns into something nobody dares edit.
    function md(text) {
        const out = [];
        for (const block of String(text).replace(/\r/g, '').split(/\n{2,}/)) {
            const b = block.replace(/^\s+/, '').replace(/\s+$/, '');
            if (!b) continue;
            const h = /^## +([\s\S]+)$/.exec(b);
            out.push(h ? `<p class="menu-h">${mdInline(h[1])}</p>`
                       : `<p>${mdInline(b)}</p>`);
        }
        return out.join('\n');
    }

    // The docs text, parsed: '@id' alone on a line opens a document and everything
    // up to the next one is its body. Ids are named explicitly rather than
    // derived from the heading text (markdown's own split) because they are also
    // MENU_TREE keys - rewording a title must not silently move a chapter.
    const DOCS_LOADED = typeof RPN_DOCS === 'string';
    const DOCS = (function parseDocs(source) {
        const map = {};
        if (typeof source !== 'string') return map;   // docs.js absent: see docHtml
        let id = null, buf = [];
        for (const line of source.split('\n')) {
            const m = /^@([\w-]+)$/.exec(line.trim());
            if (m) { if (id) map[id] = buf.join('\n'); id = m[1]; buf = []; }
            else if (id !== null) buf.push(line);
        }
        if (id) map[id] = buf.join('\n');
        return map;
    })(typeof RPN_DOCS === 'string' ? RPN_DOCS : null);   // typeof: the file may be missing

    // Page html for a doc id. Failure is never a blank screen: a missing section
    // says which id, and a docs.js that did not load at all (deleted, or left out
    // of the service worker's shell) says that instead - the two need different
    // fixes, and whoever just broke it should not have to read source to find out
    // which one happened.
    // ------------------------------------------------------------------
    // CONDITIONAL PROSE: [@web:...] and [@app:...].
    //
    // One docs.js feeds two readers now - the LCD Menu (everywhere) and the
    // desktop landing page beside the card - and some sentences belong to
    // only one of them. A chapter can mark them inline:
    //
    //     general prose [@web:landing-page only][@app:on-device only] more
    //
    // The rule is deliberately tiny, because a markup language that grows
    // conditions and nesting is a template engine nobody wants to maintain:
    //
    //   * Only the two tags exist. A '[' followed by anything else - a
    //     markdown link like [Help](#h_sto), stray brackets, even [@foo: -
    //     passes through EXACTLY as typed, so nothing written before this
    //     feature changes meaning.
    //   * The body ends at the first UNESCAPED ']'. Inside a body, \] and
    //     \[ are literal ] and [ (the backslash is consumed), so brackets
    //     can be quoted when they have to be.
    //   * No nesting, no nesting attempts: [@web:a [@app:b] c] ends at the
    //     first ']' and the rest reads as prose. Markers should also stay
    //     inside one paragraph - dropping a body that spans a blank line
    //     would merge the paragraphs around it.
    //   * An UNCLOSED marker is left as typed rather than swallowing the
    //     remainder of the chapter: a typo costs an odd-looking sentence,
    //     not a page of vanished help. That is also why the scanner walks
    //     the text by hand instead of with a greedy regex.
    //
    // Filtering happens on the RAW chapter text, before md() sees it, so a
    // surviving body still gets full markdown (**bold**, links, entities).
    // ------------------------------------------------------------------
    function docChannel(text, channel) {
        if (typeof text !== 'string' || text.indexOf('[@') < 0) return text;
        let out = '', i = 0;
        while (i < text.length) {
            if (text[i] === '[') {
                const m = /^\[@(web|app):/.exec(text.slice(i));
                if (m) {
                    let j = i + m[0].length, body = '', closed = false;
                    for (;;) {
                        if (j >= text.length) break;             // unclosed: literal
                        const c = text[j];
                        if (c === '\\' && (text[j + 1] === ']' || text[j + 1] === '[')) {
                            body += text[j + 1]; j += 2; continue;   // quoted bracket
                        }
                        if (c === ']') { closed = true; break; }
                        body += c; j++;
                    }
                    if (closed) {
                        if (m[1] === channel) out += body;
                        i = j + 1;
                        continue;
                    }
                }
            }
            out += text[i]; i++;                       // everything else: verbatim
        }
        return out;
    }

    function docHtml(id) {
        // The Menu reader is the app surface: chapters render with [@web:...]
        // stripped and [@app:...] kept.
        if (DOCS[id] !== undefined) return md(docChannel(DOCS[id], 'app'));
        return DOCS_LOADED
            ? `<p class="menu-h">Missing documentation</p><p>${escHtml(id)}</p>`
            : '<p class="menu-h">Documentation unavailable</p>' +
              '<p>The docs.js file did not load, so no help text is available. ' +
              'It must sit beside this file; if it was recently added, reload ' +
              'with the browser cache cleared.</p>';
    }

    // Menu tree. Screens are either a list (items -> id) or a page whose copy is
    // named by doc: (see docs.js); nesting is arbitrary and Help is what
    // proves it out - a
    // chapter LIST whose rows open chapter PAGES, one level below the main
    // menu. Nothing here is a placeholder: every row leads somewhere real.
    // Help copy is terse and task-oriented (a screen, not the README's thick
    // book); the README keeps the full tables and rationale.
    // Value-bearing list rows ([label, id, valueFn]) render the live value
    // right-aligned - Preferences shows current settings without a second
    // screen per lookup. Editor screens carry type/get/set/min/max/hint; the
    // setters own their cross-field invariants (display digits raise internal
    // rather than being capped by it).
    const MENU_TREE = {
        main: { title: 'Menu', items: [
            ['About', 'about'],
            ['Preferences', 'prefs'],
            ['Constants\u2026', 'constants'],
            ['Functions\u2026', 'functions'],
            ['Registers\u2026', 'registers'],
//            ['Last error', 'last_err'],
            ['Help', 'help'],
        ]},
        // ---- Constants library -------------------------------------------
        // Domain submenus over a flat registry of named values. A row whose
        // screen is type 'const' inserts its value into the entry line and
        // leaves the menu - exactly what the π and e keys on the number pad
        // do (the keys stay the fast path; the menu is where the library is
        // browsed, and where constants without a key will live). Domains
        // with no entries yet are real pages that say so, never dead rows.
        constants: { title: 'Constants', items: [
            // Math leads on purpose: pure numbers, no units, the shortest trip
            // from the menu. Finance is deliberately absent - a calculator's
            // "constants" there (days-per-year conventions, tax rates) are
            // contextual assumptions dressed as constants, and belong in the
            // sum that uses them, not in a library.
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
            // The two-horsepower question is answered with rows, not a coin
            // flip: mechanical hp (exact via ft/lb/gn) sits next to metric PS
            // (exact via kgf), each labelled - the ambiguity is real in the
            // wild, so the library carries both and says which is which.
            // Labels carry the conversion pair like Conversions does (W/hp,
            // J/Btu): these four ARE unit conversions - one named unit in,
            // SI out. c_p water is not: it is a property of a substance, so
            // its parenthesis holds its units rather than a pair, written
            // J/(kg·K) with the denominator grouped exactly as the SI
            // brochure prescribes (one solidus per expression; parentheses
            // where division nests).
            ['Horsepower, mechanical (W/hp)', 'k_hp',  () => Eng.preview('hp_mech')],
            ['Horsepower, metric (W/PS)',     'k_ps',  () => Eng.preview('ps_metric')],
            ['British thermal unit (J/Btu)',  'k_btu', () => Eng.preview('btu_it')],
            ['Calorie (J/cal)',               'k_cal', () => Eng.preview('cal_it')],
            // c_p water is the IT-convention value - exact as a definition,
            // with its page saying plainly that measured heat capacity
            // drifts with temperature. Air entries wait for their convention
            // decision (ISA/CIPM molar masses disagree at the 4th
            // digit, and an unverifiable figure does not ship).
            ['Specific heat of water (J/(kg\u00B7K))', 'k_cpwater', () => Eng.preview('cp_water')],
        ]},
        c_conv: { title: 'Conversions', items: [
            // Labels carry the conversion pair (target per source): "Inch
            // (cm/in)" inserts 2.54, and multiplying inches by it lands in
            // centimetres. Targets follow a magnitude rule - convert into
            // units people actually want at that scale (inch->cm, mile->km,
            // mph->km/h) - with common usage as the override (kWh->MJ).
            // Reciprocals are deliberately absent: 1/x turns any factor into
            // its inverse. All factors exact definitions; ambiguous names get
            // both readings as rows (gallons, like the two horsepowers) or
            // the rival named on the page (long ton).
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
            // Ascending order - the one group where size order is name order.
            // No row for the second itself: it is the SI base unit every row
            // here is built from, and inserting "1" would be a constant of no
            // use. Calendar months and years (other than Julian) are absent
            // by design - their lengths are bookkeeping that changes.
            ['Minute (min)',      'k_min',   () => Eng.preview('t_minute')],
            ['Hour (h)',          'k_hour',  () => Eng.preview('t_hour')],
            ['Day (d)',           'k_day',   () => Eng.preview('t_day')],
            ['Week (wk)',         'k_week',  () => Eng.preview('t_week')],
            ['Julian year (a)',   'k_jyear', () => Eng.preview('t_jyear')],
        ]},
        // ---- Functions library ------------------------------------------
        // The functions counterpart of the constants library above: named
        // operations from classic HP and scientific calculators that never
        // earned a key of their own. Same grammar, swapped verb - a 'const'
        // row INSERTS a value and leaves; an 'fn' row RUNS: it closes the
        // menu and executes exactly like a key press (menuOk intercepts the
        // type), operands coming off the stack top in spoken order - Y said
        // first, X last - with Lst X following X as it does for every binary
        // op. A refusal lands on the LCD like any key refusal. The row's
        // right-aligned value is the signature, the functions twin of a
        // constant's live preview: it says what the function takes. Adding a
        // function is one engine case, one row here, one entry below.
        functions: { title: 'Functions', items: [
            // Ordered by how often they get looked up: the everyday rounding
            // family under Math, the trig the s/c/t keys stop short of, then
            // the whole-number group.
            ['Math',          'f_math'],
            ['Trigonometry',  'f_trig'],
            ['Integers',      'f_ints'],
        ]},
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
                 def: 'The number of ways to order r items out of n: n! / (n\u2212r)!. Enter n first, r last - 5 ENTER 2 gives 20. Refuses non-whole counts, negative counts, and r > n.',
                 src: 'An exact integer product - the falling n \u00d7 (n\u22121) \u00d7 \u2026 - never a rounded float.' },
        f_ncr: { type: 'fn', title: 'Combinations (nCr)', sym: 'nCr', sig: 'nCr(n, r)',
                 apply: () => calcFunc2('ncr'),
                 def: 'The number of ways to choose r items out of n, order ignored: n! / (r!(n\u2212r))!. Enter n first, r last - 52 ENTER 5 gives exactly 2598960, the number of poker hands.',
                 src: 'The same exact integer walk as nPr, divided by r! stepwise so every intermediate stays whole.' },
        // Type 'const' rows never render a screen of their own: menuOk
        // intercepts them, inserts value() into the entry line (the same
        // full-working-precision text the π and e keys insert), and closes
        // the menu. Adding a constant is one row here plus one line below.
        //
        // A const screen that also carries 'def' gets a '?' at the right end of
        // its row, opening a description page (see menuRowInfo): symbol, every
        // digit held at the current precision, what it is, its units, and where
        // the digits come from. 'def' is therefore also the switch that says
        // "this row is explainable" - a constant with no def simply has no '?'.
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
        // Every register that holds a value, in one list, whatever named it:
        // the ten keyed slots and any number an SSTO put on the stack - 42, -1,
        // 9007199254740991. No digit key shows those wider registers - without
        // this screen the only way to know what you filed away would be to guess
        // a number and SRCL it.
        //
        // `items` is a GETTER, which is what makes the list live without any new
        // machinery. Every reader in the menu (renderMenu, menuMove, menuOk,
        // applyKeypadForScreen) touches scr.items as a plain property, and a
        // getter answers each of those reads afresh - so the list always matches
        // the registers, including immediately after a delete from this very
        // screen. A static array here would have shown a register you had just
        // cleared until something else repainted.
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
                // Numeric order across both kinds: the keyed loop emitted 0-9 in
                // order and the extended keys came sorted, but a negative or
                // ten-plus key belongs between them, not after.
                rows.sort((a, b) => Number(a[1].slice(4)) - Number(b[1].slice(4)));
                // The placeholder is a reg: row like every other row here, so a
                // tap reaches act() instead of dying on a lookup for a screen that
                // does not exist. One shape for synthetic rows, one dispatch rule.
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
                showToast('Rcl ' + n, 1200);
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
            ['Key vibration',   'p_haptic', () => prefs.haptics ? 'On' : 'Off'],
            ['Key shortcuts',   'p_kbdhints', () => prefs.kbdHints ? 'On' : 'Off'],
            ['Stored settings', 'stored'],
        ]},
        // How the glass looks, one drawer: two tone detents and the line-count
        // zoom. The tone screens preview as you move (see the live-preview
        // note at menuChoiceStep); Stack lines cannot - its pending value
        // would resize the stack hiding under the fixed-height menu.
        screen: { title: 'Screen', items: [
            ['LCD brightness', 'p_bright', () => String(prefs.lcdBright)],
            ['LCD contrast',   'p_contrast', () => String(prefs.lcdContrast)],
            ['Stack lines',    'p_lines',  () => String(prefs.stackLines)],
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
            ['Remember registers', 's_regs',   () => prefs.rememberRegisters ? 'On' : 'Off'],
            ['Remember stack',     's_stack',  () => prefs.rememberStack ? 'On' : 'Off'],
            ['Reset all storage',  's_reset'],
        ]},
        s_zoom: { type: 'toggle', title: 'Remember zoom',
                  hint: 'On: the pinch detent is saved and returns on the next launch. Off: every launch starts at Stack lines.',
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
        // Sits with notation rather than with the stack values it sits beside, because
        // that is what it is like: a display mode reached from the keypad (Fn + a cursor
        // key), not data you typed. It is also the row this family was missing - the
        // fraction view had been memorised unconditionally ever since it shipped, with no
        // way to decline it, while its two siblings angle and notation both asked.
        s_frac: { type: 'toggle', title: 'Remember fraction',
                  hint: 'On: the fraction view returns as left - whichever of DEC, MIX or FRA the LCD lamp read when you closed the app. Off: every launch starts Decimal. The mode itself is set with Fn + a cursor key; there is no row for it under Preferences.',
                  labels: ['Always Decimal', 'Remember'],
                  get: () => prefs.rememberFrac, set: v => { prefs.rememberFrac = v; } },
        s_regs: { type: 'toggle', title: 'Remember registers',
                  hint: 'On: the ten STO registers return with their values. Off: they hold nothing at launch.',
                  labels: ['Empty at launch', 'Remember'],
                  get: () => prefs.rememberRegisters, set: v => { prefs.rememberRegisters = v; } },
        s_stack: { type: 'toggle', title: 'Remember stack',
                   hint: 'On: the stack itself returns at launch, exactly as left. Off: the LCD starts empty.',
                   labels: ['Empty at launch', 'Remember'],
                   get: () => prefs.rememberStack, set: v => { prefs.rememberStack = v; } },
        s_reset: { type: 'confirm', title: 'Reset all storage',
                   text: 'Erase every stored preference and remembered value on this device, and clear the calculator to match. This cannot be undone.',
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
                    hint: 'Portrait panel shape, width to height. Every proportion follows it: a flatter glass leaves more room for keys, a taller one prints bigger digits (pinch to bring them down). Previews as you step; every portrait shape is offered - all of them fit.',
                    labels: LCD_RATIO_LABELS, values: LCD_RATIO_VALUES,
                    preview: v => previewLcdRatio(v, false),
                    get: () => prefs.lcdRatioPortrait,
                    set: v => { prefs.lcdRatioPortrait = v; relayoutNow(); } },
        p_ratiol: { type: 'toggle', title: 'Shape (landscape)',
                    hint: 'Panel shape when the phone is on its side. The glass is only half the screen width there and shares a short screen with the function keys, so landscape offers only the flat shapes: 2:1 (the tallest it can host), 12:5 and 14:5. Previews as you step.',
                    labels: LCD_RATIO_WIDE_LABELS, values: LCD_RATIO_WIDE_VALUES,
                    preview: v => previewLcdRatio(v, true),
                    get: () => prefs.lcdRatioLandscape,
                    set: v => { prefs.lcdRatioLandscape = v; relayoutNow(); } },
        p_haptic: { type: 'toggle', title: 'Key vibration',
                    hint: 'A short tick as each key registers. Sliding a press off the key cancels it, silently. Phones without vibration support - including iPhone - stay quiet.',
                    labels: ['Off', 'On'],
                    get: () => prefs.haptics, set: v => { prefs.haptics = v; } },
        p_kbdhints: { type: 'toggle', title: 'Key shortcuts',
                    hint: 'Shows each key\u2019s computer-keyboard shortcut - the letter underlined in the label where one exists, a corner mark where it does not - always for the face the key is showing right now, so latching Fn moves the ln key\u2019s mark from n to G with its label. The \u201c?\u201d key toggles this setting from anywhere outside the Menu. A desktop learning aid; off by default. A phone with a Bluetooth keyboard can switch it on too. Hides while the Menu owns the screen.',
                    labels: ['Off', 'On'],
                    get: () => prefs.kbdHints, set: v => { prefs.kbdHints = v; } },
        // No Notation screen here any more. It predated the key: while nothing on the
        // bed reached eng notation, the menu had to. Now Sci/Eng (Fn on Deg/Rad) IS the
        // control - it shows which way round you are and flips it in one press - so a
        // second entry for the same choice was two places to look and two ways to
        // disagree. The pref itself stays exactly as it was: prefs.engNotation is still
        // saved, restored, clamped, and read by the formatter. Only the duplicate door
        // is gone.
        // No Fraction-view row here either, for the same reason as Notation just above.
        // Fn + a cursor key walks DEC -> MIX -> FRA live, the cap on each key naming
        // the mode its press switches to, and the LCD lamp spells out whichever one
        // is on - so the keypad both shows the state and changes it in a single
        // press - which beats a menu row that can only
        // be consulted when you have stopped calculating. The pref itself stays exactly
        // as it was: prefs.fracMode is still saved, restored, clamped to dec/mix/impr,
        // and read by the formatter. Only the duplicate door is gone; Help > Fraction
        // view still documents the feature.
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
        p_lines: { type: 'toggle', title: 'Stack lines',
                   hint: 'Stack levels the LCD shows (3-6); the type sizes itself to fill them. With Remember zoom on, pinch writes here too.',
                   labels: ['3', '4', '5', '6'], values: [3, 4, 5, 6],
                   get: () => prefs.stackLines,
                   set: v => { prefs.stackLines = v; } },

        // The first-run slip (index.html #welcome-card) has no chapter of its
        // own: it is two lines on the glass - a name and "Press Menu for help."
        // - and Menu > About covers what the calculator is.
        about: { title: 'About', doc: 'about' },
        // The reason behind the last ERR. `page` is a FUNCTION here, not a string,
        // so the screen is rebuilt each time it opens: the log changes between
        // visits and "3min ago" would otherwise freeze at whenever the tree loaded.
        last_err: { title: 'Last error', page: () => errLogPage() },
        // List labels are PLAIN TEXT (rendered through escHtml); page bodies
        // are HTML. Keep the two straight or entities show up literally.
        help: { title: 'Help', items: [
            ['Navigating the display', 'h_navigate'],
            ['How the stack works', 'h_stack'],
            ['Stack manipulation keys', 'h_stackkeys'],
            ['Trig, power and log keys', 'h_trigpow'],
            ['Other keys', 'h_other'],
            ['Keyboard shortcuts', 'h_keyboard'],
            ['Fraction view', 'h_frac'],
            ['STO / RCL registers', 'h_sto'],
            ['Menu and settings', 'h_menu'],
            ['Constants library', 'h_consts'],
            ['Functions library', 'h_funcs'],
        ]},

        // ---- 1. Navigating the display ----------------------------------
        h_navigate: { title: 'Navigating the display', doc: 'h_navigate' },

        // ---- 2. How the stack works ----------------------------------------
        h_stack: { title: 'How the stack works', doc: 'h_stack' },

        // ---- 3. Stack manipulation keys ----------------------------------
        h_stackkeys: { title: 'Stack manipulation keys', doc: 'h_stackkeys' },

        // ---- 4. Trig, power and log keys ---------------------------------
        h_trigpow: { title: 'Trig, power and log keys', doc: 'h_trigpow' },

        // ---- 5. Other keys -----------------------------------------------
        h_other: { title: 'Other keys', doc: 'h_other' },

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
        // A measurement of zero is NOT a measurement. The first launch of an
        // INSTALLED app hit exactly this: a screen asked for its height before
        // the boot sequence had laid out the LCD, so both offsetHeights read 0.
        // Storing 0 was worse than storing nothing at all - a stored --menu-h
        // beats the CSS fallback for every screen, and every menu opened after
        // it inherited the short number. Leaving the property unset hands the
        // job to the calc() fallback, which needs no live layout.
        //
        // The guard is safe rather than specific (do not trust anything under a
        // third of the resting panel): fitKeys() may legitimately have shrunk the
        // glass on a short viewport, and below that a reading is meaningless anyway -
        // the CSS fallback is the better answer.
        if (!(isFinite(h) && h > LCD_WINDOW_H / 3)) return;
        hostRoot().style.setProperty('--menu-h', h + 'px');
    }

    // Re-measure while the menu already owns the LCD. Needed because --menu-h
    // is a snapshot taken at open time: an installed app's window is still
    // being sized on first launch, so that first snapshot can be short even
    // though it clears the zero guard above (fitKeys() may have shrunk
    // --stack-h hard against a transient viewport). When the real geometry
    // arrives later on a resize event, fitToViewport() restores the stack -
    // and this brings the panel that replaced it along, instead of leaving
    // it frozen at the stale height until dismissed.
    //
    // The stack and entry line are display:none under .menu-open, so they
    // have to come back for the measurement. The class toggle happens
    // inside a single JS task: offsetHeight forces layout while visible,
    // the class goes straight back on, and no intermediate frame is ever
    // painted - nothing flickers on screen. Scroll position of the open
    // panel is saved and restored across the same hide/show.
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
        // menuInspect is reset here as well as on the ways out: every route into
        // openMenu() today passes through closeMenu, but a description left open
        // behind a re-entry would greet the next menu with someone else's page.
        menuOpen = true; menuPath = []; menuSel = 0; menuInspect = false;
        hostRoot().classList.add('menu-open');
        // Re-render BEFORE the softkey swap: the mode flags just changed, and
        // without this every key keeps its Inv/Fn label and tint classes from
        // before the menu opened (state and DOM disagreeing - visible as red/
        // purple outlines stranded on the softkeys, and dimmed caps still
        // reading 'asinh'). updateButtonStates() restores all normal faces +
        // tints and clears the Fn/Inv armed LEDs; renderMenu() then paints
        // the softkey profile for the opening screen.
        updateButtonStates();
        renderMenu();      // paints the keypad profile for the opening screen too
    }

    // The library doorways' route in (Fn on π -> Constants, Fn on EE ->
    // Functions): open the menu already standing at one of its top-level
    // screens, instead of the main menu. openMenu() has just reset the path
    // to the main menu; the push below steps straight into the named screen,
    // and Back walks out the way it always does. An unknown id is ignored
    // rather than stranding the user on a broken screen - the main menu is
    // the safe landing either way.
    function openMenuTo(id) {
        openMenu();
        if (!MENU_TREE[id]) return;
        menuPath.push(id);
        menuSel = 0;
        renderMenu();
    }

    function closeMenu() {
        menuEditFor = null; menuChoiceFor = null;
        menuConfirmArmed = false; menuConfirmFor = null;
        menuInspect = false;
        setLcdTone(prefs.lcdBright, prefs.lcdContrast); // Exit discards any tone preview
        // ...and likewise any glass-shape preview: OK wrote the value through set(),
        // so whatever is left uncommitted here is a Cancel and simply reverts.
        clearLcdRatioPreview();
        // Drop the measured height: the next open re-measures (zoom, fit,
        // or orientation may have moved since), and the CSS fallback stands
        // for anything that flips .menu-open without measuring.
        hostRoot().style.removeProperty('--menu-h');
        menuOpen = false;
        hostRoot().classList.remove('menu-open');
        clearKeypad();
        updateButtonStates();   // restores every relabelled key's face + tint
        // The stack box just became measurable again after possibly having
        // prefs changed under the menu - re-run the LCD geometry against the
        // real visible box so rows tile exactly (self-heals any fallback
        // estimate used while hidden).
        lastLayoutKey = '';
        fitToViewport();
        updateDisplay();
        // A card waiting out a menu (Reset all storage arms one while the
        // confirm screens still own the LCD) paints now - if nothing used a
        // key meanwhile; showWelcomeCard re-checks armed and emptiness.
        if (welcomePending) { welcomePending = false; showWelcomeCard(); }
    }

    // Keypad profiles. Which keys are live while the menu owns the LCD depends
    // on the screen type, so painting is per-screen: buttons get their label
    // and onclick swapped in place (the original inline onclick is stashed on
    // first paint) and gain .soft-live; everything else stays dim and inert.
    // clearKeypad() restores exactly what was painted - no selector sweeps,
    // so a button can never be restored that was not hijacked.
    // ------------------------------------------------------------------
    // Key labels. Most faces are plain text; a few need real typography that
    // textContent cannot express - log<sub>y</sub>(x) wants a true subscript.
    //
    // So labels go through here: a label is written to the DOM as HTML only if
    // it matches the allowlist exactly, otherwise it is set as text (a stray
    // '<' then reads as a '<' rather than opening a tag). Every label in the
    // keypad spec (keypad.js) is plain text except the three faces listed below.
    // The exceptions are those three and no more: the log face, and both faces of
    // the mode key (Deg/Rad and Sci/Eng), each of which is a pair of spans so CSS
    // can light one. None of them is ever built from user input: this is defence against a future
    // edit introducing markup by accident, not against hostile data.
    const LABEL_HTML_ALLOWLIST = [
        /^log<sub>y<\/sub>\(x\)$/,      // Fn on xʸ: log base y of x
        // The mode key's two faces. Each word is a span so CSS can light it (see
        // .mode-text), and each face is spelled out exactly - not pattern-matched -
        // because "which markup may reach the DOM" is the whole point of this list.
        /^<span class="mode-text deg">Deg<\/span>\/<span class="mode-text rad">Rad<\/span>$/,
        /^<span class="mode-text sci">Sci<\/span>\/<span class="mode-text eng">Eng<\/span>$/,
    ];
    function setLabel(btn, label) {
        const text = String(label);
        if (LABEL_HTML_ALLOWLIST.some(re => re.test(text))) btn.innerHTML = text;
        else btn.textContent = text;
        scheduleFitLabels();   // a new face may need a new fit factor
    }

    const paintedKeys = [];
    function paintKey(sel, label, handler) {
        const btn = hostEl(sel);
        if (!btn) return;
        if (btn._origOnclick === undefined)
            btn._origOnclick = btn.getAttribute('onclick') || '';
        if (label !== null) {
            // Stash the face the key wore before the menu took it over, so
            // clearKeypad() can put it back. Handlers were restored but labels
            // never were: a key relabelled for one screen (the right cursor key
            // becoming '?') went on reading '?' - dimmed and inert, but still
            // lying - on the next screen that did not repaint it. The stash is
            // taken from the DOM itself, so a face carrying real markup (the
            // log base-y subscript) comes back as markup.
            if (btn._origLabel === undefined) btn._origLabel = btn.innerHTML;
            setLabel(btn, label);
        }
        if (handler !== null) btn.setAttribute('onclick', handler);
        btn.classList.add('soft-live');
        paintedKeys.push(btn);
    }
    function clearKeypad() {
        while (paintedKeys.length) {
            const btn = paintedKeys.pop();
            if (btn._origOnclick !== undefined) {
                btn.setAttribute('onclick', btn._origOnclick);
                delete btn._origOnclick;
            }
            if (btn._origLabel !== undefined) {
                btn.innerHTML = btn._origLabel;      // the face it arrived with
                delete btn._origLabel;
            }
            btn.classList.remove('soft-live');
        }
    }

    // Screen-type -> keypad. The five top-row movers are always Exit/Back (no
    // stack to move); the middle three slots and the number pad follow the
    // screen:
    //   list   [Exit][Back][ up ][ OK ][down]      + ENTER = OK
    //   page   [Exit][Back][ -  ][ -  ][ - ]       (back is a header too)
    //   toggle [Exit][Cancel][up][ OK ][down]      arrows step the choice,
    //                                              OK commits, Cancel walks off
    //   num    [Exit][Cancel][ - ][ OK ][ - ]      + digits . BS C live, ENTER commits
    function applyKeypadForScreen() {
        clearKeypad();
        const scr = menuScreen();
        paintKey('button[data-func="dup"]',  'Exit', 'closeMenu()');
        // Cancel, not Back, wherever leaving the screen throws away an edit:
        // a typed number, or a choice moved off the stored value.
        paintKey('button[data-func="over"]',
                 (scr.type === 'num' || scr.type === 'toggle') ? 'Cancel' : 'Back',
                 'menuBack()');
        if (scr.items) {
            paintKey('button[data-func="swap"]', '\u25B2', 'menuMove(-1)');
            // A describable row puts its second action on the side keys, which
            // are otherwise inert here: '?' opens the description, and while it
            // is open the left key closes it. Same grammar as the hardware
            // arrow keys - right in for the story, left out of it.
            if (menuInspect) paintKey('button[data-func="curL"]', '\u2190', 'menuBack()');
            else if (menuRowInfo(scr, menuSel))
                paintKey('button[data-func="curR"]', '?', 'menuRowOpen(null, null)');
            // Over a description, OK means what the same tap does there: put
            // the value in the entry line - or run the function, where the
            // row being described is a function rather than a constant.
            if (menuInspect) {
                const info = menuRowInfo(menuScreen(), menuSel);
                paintKey('button[data-func="roll"]',
                         info && info.type === 'fn' ? 'Run' : 'Insert', 'menuOk()');
            } else {
                paintKey('button[data-func="roll"]', 'OK', 'menuOk()');
            }
            paintKey('button[data-func="drop"]', '\u25BC', 'menuMove(1)');
        } else if (scr.type === 'toggle') {
            // The same three softkeys a list offers, aimed at the value rather
            // than at rows: arrows step through the choices, OK writes one.
            // With two labels both arrows flip it - which is the point, every
            // press does something and neither can overshoot.
            paintKey('button[data-func="swap"]', '\u25B2', 'menuMove(-1)');
            paintKey('button[data-func="roll"]', 'OK',    'menuOk()');
            paintKey('button[data-func="drop"]', '\u25BC', 'menuMove(1)');
        } else if (scr.type === 'confirm') {
            paintKey('button[data-func="roll"]', 'OK', 'menuOk()');
        } else if (scr.type === 'num') {
            paintKey('button[data-func="roll"]', 'OK', 'menuOk()');
            // The number pad joins: digits append, BS deletes, C clears the
            // field. Labels never change here - a 7 is still a 7 - so only
            // handlers swap. No cursor keys: these are <=3-digit integers,
            // appended at the end; editing mistakes take one BS or C.
            for (let d = 0; d <= 9; d++)
                paintKey(`.btn-num[data-reg="${d}"]`, null, `menuEditKey('${d}')`);
            paintKey('#key-bs',   null, 'menuEditBackspace()');
            paintKey('button[data-func="clear"]', null, 'menuEditClear()');
        } else {
            // Doc page: the movers scroll the text one line at a time (their
            // keyboard twins are Up/Down; PageUp/PageDown hop a screenful and
            // the mouse wheel pans natively). No OK - a page has nothing to
            // choose, and ENTER already backs out through menuOk.
            paintKey('button[data-func="swap"]', '\u25B2', 'menuScrollStep(-1)');
            paintKey('button[data-func="drop"]', '\u25BC', 'menuScrollStep(1)');
        }
        // ENTER duplicates OK on purpose: it sits right under the thumb when
        // the hand is on the number pad, the softkey sits right under the menu.
        const enter = hostEl('.btn-enter');
        if (enter) {
            if (enter._origOnclick === undefined)
                enter._origOnclick = enter.getAttribute('onclick') || '';
            enter.classList.add('soft-live');
            enter.setAttribute('onclick', 'menuOk()');
            paintedKeys.push(enter);
        }
    }

    function menuScreen() { return MENU_TREE[menuPath[menuPath.length - 1] || 'main']; }

    // Numeric-editor scratch buffer: what is typed but not yet committed.
    // Initialised from the pref when an editor opens (tracked via menuPath),
    // so Back/Cancel mid-type simply never writes it anywhere.
    let menuEdit = '';
    let menuEditFor = null;      // menuPath signature that owns menuEdit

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

    // Step the pending choice. Two grammars share this one function:
    //   value lists (`values`) are a rotary dial - ▲ increases, and the ends
    //     HARD STOP: there is nothing above level 5, and wrapping past it to
    //     jump the whole screen's value is never what a nudge meant.
    //   boolean toggles keep the list carousel - they have no direction to
    //     read, and wrapping is what makes both arrows flip them.
    // (List SELECTION elsewhere keeps its own wrap untouched: cycling rows is
    // exactly what a carousel of rows is for.)
    function menuChoiceStep(d) {
        const scr = menuScreen();
        const n = Math.max(2, (scr.labels || []).length);
        menuChoiceVal(scr);
        if (scr.values) {
            // Value lists do not wrap: ends just stop. Screens offer exactly
            // the values that are legal for them (landscape shapes come from
            // LCD_RATIO_WIDE_VALUES), so there is nothing to skip.
            const j = menuChoice - d;
            if (j >= 0 && j < n) menuChoice = j;
        } else menuChoice = (menuChoice + d + n) % n;
        // Live preview: a look-setting must be seen to be judged, so screens
        // that draw on the glass apply the PENDING value immediately (the
        // menu itself sits on that glass - you watch what you choose). OK
        // still commits and Cancel/Back still discards: prefs are untouched
        // until OK, and closeMenu re-applies them over any preview.
        if (scr.preview) scr.preview(scr.values ? scr.values[menuChoice] : menuChoice !== 0);
        renderMenu();
    }

    function renderMenu() {
        const scr = menuScreen();
        const el = hostId('menu');
        // Breadcrumb: Menu › Help - context survives going deep, so a page
        // never leaves you wondering where you are.
        const trail = ['main', ...menuPath]
            .map(id => MENU_TREE[id].title).join(' \u203A ');
        // A description replaces the list it was opened from, rather than
        // stacking under it - one screen of digits at a time is all the LCD has.
        if (menuInspect && menuRowInfo(menuScreen(), menuSel)) {
            renderConstInfo(el, trail, MENU_TREE[scr.items[menuSel][1]]);
            applyKeypadForScreen();
            el.scrollTop = 0;
            return;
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
            const sig = menuPath.join('/');
            if (menuConfirmFor !== sig) { menuConfirmFor = sig; menuConfirmArmed = false; }
            el.innerHTML = `<div class="menu-title">${trail}</div>` +
                           `<div class="menu-page"><p>${mdInline(scr.text)}</p></div>` +
                           `<div class="menu-toggle-val${menuConfirmArmed ? ' armed' : ''}" onclick="menuOk()">${
                            menuConfirmArmed ? 'OK again to ERASE' : 'OK to confirm'}</div>`;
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
    // Welcome card: a status slip engraved on the glass, not a takeover.
    // It paints over the stack window (a fixed-font sibling of #stack - see
    // #welcome-card in the stylesheet) while the machine stays fully live:
    // every key registers normally AND clears the card in the same press.
    // Two bits keep it honest:
    //   prefs.welcomeArmed  persisted; "this machine is unused since reset".
    //                       Only real usage disarms it; Reset all storage
    //                       re-arms it by wiping prefs wholesale.
    //   welcomeShowing      runtime; the card is on screen right now. Gates
    //                       LCD zoom (pinch/wheel treat it like Menu: the
    //                       event is not claimed and nothing happens) - and
    //                       the timeout fade clears ONLY this bit, so a slow
    //                       reader never loses their one message to a clock.
    const WELCOME_MS = 10000;   // ~3s to read + ~4s to look up and press Menu,
                                // plus margin. A constant by design: the copy is
                                // fixed two-liners, so a length-derived formula
                                // would be a knob with nothing to turn.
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
        // this): stand in the wings and paint when the menu closes. Any key
        // used meanwhile disarms, and the pending show simply evaporates.
        if (menuOpen) { welcomePending = true; return; }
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
        hideWelcomeCard();
        if (prefs.welcomeArmed) { prefs.welcomeArmed = false; savePrefs(); }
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
        if (scr.type === 'num')    return menuEditCommit();
        if (scr.type === 'confirm') {
            if (!menuConfirmArmed) { menuConfirmArmed = true; renderMenu(); return; }
            scr.action();
            menuConfirmArmed = false; menuConfirmFor = null;
            // The message belongs to the screen: each confirm carries its own
            // done text, and the default wording covers the storage-reset case
            // it was written for.
            showToast(scr.done || 'Storage erased - defaults restored', 1800);
            menuBack();
            return;
        }
        // Leaving this screen for another: invalidate any editor scratch so
        // RE-entering an editor reseeds from the stored pref - validity cannot
        // be keyed on the path string alone, because leave-and-return gives the
        // SAME string and a stale typed buffer would greet the user.
        menuEditFor = null;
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
        const dest = MENU_TREE[target];
        if (dest && dest.type === 'const') {
            // A constant row is an action, not a screen: hand the value to
            // the entry line exactly as the π / e keys do, then leave the
            // menu so the user sees what landed. Anchor semantics (head of
            // the 40-digit string in view) come free with appendNum.
            const text = dest.value();
            closeMenu();
            insertConst(text);
            showToast(dest.title + ' inserted', 1200);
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
        const dest = MENU_TREE[scr.items[i][1]];
        return (dest && (dest.type === 'const' || dest.type === 'fn') && dest.def) ? dest : null;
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
        const footer = !isFn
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
        menuConfirmArmed = false;                      // exit, so a re-entry
                                                       // reseeds from storage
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
        // Left is Back - the same step as the second softkey. It no longer
        // moves rows: horizontal arrows mean sideways journeys now (Right in
        // for the story, Left out of it), vertical ones move through the list.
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
    function updateButtonStates() {

        KEYFACE_LIST.forEach(item => {
            const btnName = item[0];
            const btn = hostEl(`button[data-func="${btnName}"]`);
	    let uInvMode = invMode;
	    let uFnMode = fnMode;
            
            if (!btn) return;

            // Calculate state index based on fnMode and invMode combination
            // 1=Normal, 2=Inv, 3=Fn, 4=Both
            let stateIndex = 1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0);
	    // Fallback when this button has no entry for the current combination.
	    // Prefer dropping Fn before Inv: a button like EE defines only Normal/Inv,
	    // so with both modifiers on it must still show its Inv form ('EE−'),
	    // which an Inv-first decrement would have skipped past.
	    if (! item[stateIndex]) {
		if (stateIndex == 4) {
		    if (item[3]) {
			stateIndex = 3;
		    }
		    else if (item[2]) {
			stateIndex = 2;
		    }
		} else if (stateIndex == 3) {
		    if (item[1]) {
			stateIndex = 1;
		    }
		} else if (stateIndex == 2) {
		    stateIndex = 1;
		}
	    }

            const stateData = item[stateIndex];

            if (stateData) {
                // Update button text. setLabel() rather than a bare textContent:
                // a few faces need real markup (a subscript, the mode key's two
                // lit words), and every label in these tables is plain text apart
                // from those, so the helper allowlists exactly what may reach the
                // DOM as HTML.
                setLabel(btn, stateData[0]);

                // Update onclick parameter
                btn.setAttribute('onclick', `${stateData[1]}`);

		// Highlight only the buttons that actually changed for this modifier:
		// Fn tint from state 3+, Inv tint from the odd states (2 = Inv only,
		// 4 = both). A button that fell back to its normal form stays plain.
		updateButtonVisuals(btn, stateIndex > 2 ? uFnMode : null,
				    (stateIndex - 1) % 2 == 1 ? uInvMode : false);
            }

        });

        // The Fn/Inv keys themselves: light their corner LED while locked
        // (CSS .mod-armed::after). Toggled here rather than
        // in toggleFn/toggleInv because every path that can change the modes -
        // click, hardware key, cancelStoArm's callers - ends in this function,
        // so the LED can never disagree with fnMode/invMode.
        const fnBtn = hostEl('button.btn-fn');
        const invBtn = hostEl('button.btn-inv');
        if (fnBtn) fnBtn.classList.toggle('mod-armed', fnMode);
        if (invBtn) invBtn.classList.toggle('mod-armed', invMode);

        // Shortcut badges follow the face that was just painted - same index,
        // same moment, so cap and badge can never be seen disagreeing.
        paintKbdHints(1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0));
    }

    // Visual indicator for individual function buttons (based on global modes)
    function updateButtonVisuals(btn, fnActive, invActive) {
        // Remove all mode classes first
        btn.classList.remove('btn-fn-a', 'btn-inv-a');

	if (fnActive) btn.classList.add('btn-fn-a');
	if (invActive) btn.classList.add('btn-inv-a');
    }





    // The exponent marker ('e+' / 'e-') is ONE editing token. The cursor steps
    // over both characters at once and backspace removes both, so an edit can
    // never leave something the EE key itself could not produce - "5+3" (sign
    // deleted) or "53" ('e' deleted). Markers are always two characters: they are
    // only inserted as a pair, and Number.prototype.toString() always writes the
    // exponent with a sign (1e+21, 5e-7), so values recalled by Edit qualify too.
    function markerAt(s, i) {
        return s[i] === 'e' && (s[i + 1] === '+' || s[i + 1] === '-');
    }

    // A leading '-' is the value's SIGN, not one more character of its text: it
    // belongs to ± alone. So it is a WALL at index 0 - the cursor's leftmost stop
    // is index 1 whenever an entry carries one, and backspace cannot reach past it
    // either. Without the wall, ← from "-5" walks in front of the sign and the
    // next digit lands there: "7-5", which parseFloat reads as 7 and Decimal()
    // reads as NaN - an illegal entry that shows a number nobody typed.
    // Same reasoning as markerAt: no cursor position may exist between two
    // characters that form one token, and a sign with its digits is one.
    //
    // Only a '-' actually written into currentInput counts. The PENDING minus (±
    // pressed on an empty line) is not in the text at all - updateDisplay() draws
    // it from the flag - so there is nothing to be left of: index 0 is already
    // immediately right of it, and appendNum folds the flag in when digits come.
    function signLen() {
        return currentInput.startsWith('-') ? 1 : 0;
    }

    // Press-and-hold auto-repeat for a key. The action fires on the press (not
    // on release, so a hold feels immediate), then after an initial pause keeps
    // firing on an interval until the finger/mouse leaves - the same two-stage
    // timing every platform uses for its own cursor keys, and the reason the
    // pause is generous: it must stay comfortably longer than a deliberate tap.
    //
    // The synthesized click is swallowed once the press has acted, otherwise
    // every gesture would move one extra step at release. stopPropagation in
    // CAPTURE beats the inline onclick because capture runs before the target's
    // own handler; without it the two paths double-step.
    const REPEAT_DELAY_MS = 420, REPEAT_EVERY_MS = 75;
    // canRepeat (optional): asked again when the repeat is about to start AND
    // on every tick. The cursor keys pass !fnMode through it - their Fn face
    // cycles a three-mode ring, and an unattended 75 ms walk of that ring is a
    // strobe light, not a feature; one cycle per deliberate press is the rule.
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
        // A MOUSE released outside the button never fires pointerup on it (touch
        // pointers are captured implicitly, mouse pointers are not), so without a
        // window-level stop a drag-off would leave the interval running forever.
        // Bound to the HOST: while popped out the gesture happens in the
        // pop-out window, and a lift listener left on the tab would never
        // fire - a held key would repeat forever with nothing to stop it.
        hostWindow().addEventListener('pointerup', halt);
        hostWindow().addEventListener('pointercancel', halt);
        // Swallow the synthesized click of a press THIS handler already acted on.
        // Keyed on press time rather than a flag cleared here: a flag left set by
        // an abandoned gesture (press, drag off, release elsewhere - no click ever
        // arrives to clear it) would silently eat the next click, and that next
        // click might be a keyboard-activated one (Enter/Space on a focused key,
        // which produces no pointerdown at all). An expiring window cannot strand
        // anything: stale means 'let it through'.
        btn.addEventListener('click', (e) => {
            if (!downAt || Date.now() - downAt > 2000) return;
            downAt = 0;
            e.stopPropagation(); e.preventDefault();
        }, true);
    }

    // Single dispatcher behind the two cursor keys, every path. WHY a
    // dispatcher and not just the table's onclick rewrite: these are the only
    // keys with auto-repeat attached, and attachAutoRepeat acts on POINTERDOWN
    // through a closure bound at load, then swallows the click - so a touch
    // press would run whatever that closure says no matter what the modifier
    // tables later wrote into onclick. The closure therefore calls HERE, and
    // here reads fnMode/invMode live. Keyboard Enter/Space (no pointerdown)
    // falls through to the rewritten onclick - which names this same function,
    // so both paths can never disagree.
    function cursorKey(dir) {
        // While the menu owns the LCD these two keys belong to the menu, and
        // they must be answered HERE rather than by the onclick swap that works
        // for every other key: this closure is what a touch press actually runs.
        // Returning early also keeps a menu-mode press from moving the edit
        // cursor on an entry line the user cannot see.
        if (menuOpen) { menuCursorKey(dir); return; }
        if (fnMode)            { cycleFracMode(dir); return; }
        moveCursor(dir);
    }

    // Move cursor left or right in edit window (a marker counts as one step; a
    // leading sign is the wall it cannot pass - see signLen).
    function moveCursor(direction) {
        const lo = signLen();
        if (direction > 0) {
            cursorPos += markerAt(currentInput, cursorPos) ? 2 : 1;
        } else {
            // AT THE WALL: no step, and no repaint either. A held key auto-repeats
            // at 75 ms, and churning a full re-render + scroll measure on every
            // tick to move nowhere is the one thing a cursor at rest must not do.
            if (cursorPos <= lo) return;
            cursorPos -= markerAt(currentInput, cursorPos - 2) ? 2 : 1;
            // defensive: never come to rest between 'e' and its sign
            if (markerAt(currentInput, cursorPos - 1)) cursorPos--;
        }
        if (cursorPos < lo) cursorPos = lo;
        if (cursorPos > currentInput.length) cursorPos = currentInput.length;
        updateDisplay();
    }
    // Toggle sign of current input value or set pending negative flag. ± is the
    // ONLY key that may put a leading '-' on the line or take one off it - see
    // signLen for what that costs the cursor and backspace.
    function toggleSign() {
        // A sign with no digits under it yet. It has two shapes - held as the
        // pending flag, or (after a backspace stripped the last digit) written out
        // as a lone '-' - and they are the SAME state, so normalise to the flag and
        // toggle it. This is why ± must stay able to clear every minus: backspace
        // deliberately cannot, so nothing may leave a sign on the line that no key
        // can remove. Falling through to the parse branch here would throw on
        // Decimal('-'), stranding a lone '-' against nothing but C or AC.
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

    // Update button states (including angle mode indicator)

    // Paint the mode key's lit word - for BOTH pairs it can be showing: Deg/Rad
    // normally, Sci/Eng while Fn holds the key swapped (see keypad.js).
    //
    // Both states are painted here although they live in different places (angleMode
    // is a live variable, notation is a pref) because this key is a lamp, and a lamp
    // must agree with the annunciator row. That is why updateAnnunciators() calls it:
    // every change to either mode already runs through that function - the Deg/Rad
    // press, the Fn-notation press, a session restore,
    // and the factory reset - so the chip cannot be left showing a mode somebody has
    // just changed.
    //
    // Exactly one class of each pair is always on, mirroring the lamps' own rule that
    // a mode's display state is never 'nothing'. The classes live on the BUTTON and
    // outlive a label swap - only the spans change - so whichever pair is on screen
    // finds its lit word without anything having to repaint it.
    function updateDegRadBtnState() {
        const degRadBtn = hostEl('button[data-func="degRad"]');
        if (!degRadBtn) return;
        degRadBtn.classList.toggle('deg-active', Eng.getAngleMode() === 'deg');
        degRadBtn.classList.toggle('rad-active', Eng.getAngleMode() === 'rad');
        degRadBtn.classList.toggle('sci-active', !prefs.engNotation);
        degRadBtn.classList.toggle('eng-active', !!prefs.engNotation);
    }


    // ------------------------------------------------------------------
    // Viewport + edge auto-detection - measured, never guessed
    //
    // Two measurements feed the CSS custom properties:
    //   1. how much of the screen is actually visible -> --app-height
    //      (Chrome moves window.innerHeight with its toolbar; Firefox keeps it
    //      fixed and only moves the visual viewport, so take the smaller of the
    //      two readings - that is always the truth on both.)
    //   2. how much of it is covered by hardware or browser UI (camera cutout,
    //      status bar, curved corners, gesture bar) -> --top-floor etc.
    //      Read back out of env(safe-area-inset-*) with a probe element, because
    //      those values are not exposed to JS any other way. Once viewport-fit=
    //      cover lets Chrome draw under the cutout in full screen, this is the
    //      number Chrome itself hands us for it - no device-specific constants.
    // ==================================================================
    // THE HOST - which window/document the calculator currently lives in.
    //
    // The desktop pop-out (Document Picture-in-Picture) MOVES the live
    // calculator node into a second browsing context, so that state is kept
    // in one place and the page keeps working when it comes back. A second
    // document changes three things that the rest of this file used to assume
    // were singletons, and each gets exactly one accessor:
    //
    //   hostWindow()  whose innerHeight / visualViewport / resize events are
    //                 the ones being measured (the pop-out has its own);
    //   hostRoot()    which <html> carries the layout classes (.phone, .wide,
    //                 .immersive, ...) and the CSS custom properties that every
    //                 geometry decision publishes. Custom properties do NOT
    //                 cross document boundaries - writing them to the wrong
    //                 root silently produces default-sized furniture;
    //   onHostDoc()/onHostWin() which window/document keyboard, paste, wheel
    //                 and touch input must be listened for. Bound to the main
    //                 page at start-up and mirrored onto the pop-out when it
    //                 opens, so an app-style window really behaves app-style
    //                 (a calculator that stops typing when you move it would be
    //                 a worse answer to 'no install needed' than no feature at
    //                 all).
    //
    // Anything that is NOT the calculator - the install chip, the landing page,
    // the Fullscreen-API target, service-worker registration - stays on
    // `document` deliberately: those belong to the tab, not to the device.
    // ==================================================================
    // `var`, not `let`, and it matters: updateDisplay() runs while this file is
    // still being parsed (see the boot guard near the top), reaches isImmersive(),
    // and would hit a let-binding that has not initialised yet - a TDZ error on
    // the very first frame. A hoisted `var` reads undefined until assigned here,
    // so pipOpen() is safely false from the first statement of the file onward.
    var pipWin = null;                     // the pop-out window, or null
    function pipOpen() { return !!(pipWin && !pipWin.closed); }
    function hostWindow() { return pipOpen() ? pipWin : window; }
    function hostDoc() { return hostWindow().document; }
    function hostRoot() { return hostDoc().documentElement; }
    // Element lookups follow the calculator too. This matters more than it
    // looks: after a move, `hostId('stack')` returns null in
    // the tab, so without this every display update would silently no-op -
    // correct state, dead screen. The three things that belong to the TAB and
    // not to the device (installChip, landing-copy, install-cta) keep calling
    // `document` directly, and are the only places in the file allowed to.
    function hostId(name) { return hostDoc().getElementById(name); }

    // Input guard: every calculator listener is mirrored onto BOTH documents (see
    // bindHost), so while a pop-out is open the tab still receives keydown and
    // paste. Without this check, clicking the page and typing would drive the
    // calculator you cannot see - state changing with nothing on screen to show
    // it, which reads as the app misbehaving rather than as an empty page. An
    // event from a document that is not the current host is simply not for us.
    // Works for both listener kinds: document listeners see currentTarget of
    // the host DOCUMENT, window listeners (onHostWin - tap completion) see the
    // host WINDOW. Comparing only against hostDoc() silently rejects every
    // window event, which is how mirrored pointerup handlers came in dead in
    // the pop-out: guard true, handler skipped, key stuck pressed.
    function fromHost(event) {
        const t = event.currentTarget;
        return t === hostDoc() || t === hostWindow();
    }
    function hostEl(sel) { return hostDoc().querySelector(sel); }
    function hostAll(sel) { return hostDoc().querySelectorAll(sel); }

    // Listeners the calculator needs wherever it lives. Remembered rather than
    // re-derived, so opening a pop-out binds precisely the set the main page got
    // and closing it takes exactly that set away again - no hand-maintained list
    // to fall out of step with the code (the failure mode being a pop-out that
    // quietly loses keyboard input).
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

    // Classes on <html> that describe THE MACHINE, not the window: the Menu
    // owning the LCD, and an armed STO/RCL/CLR register pick. They are written
    // to whichever root hostRoot() pointed at when the state changed, so when
    // the device moves between documents they must be re-asserted on arrival -
    // the layout classes (.phone/.wide/.immersive) already are, by
    // fitToViewport(); these were not. That was the reported bug: pop out with
    // the Menu open and the panel travelled inside .calculator but stayed
    // display:none (no .menu-open on the new root), while the tab kept a class
    // pointing at nothing - pixels driven by two documents' histories instead
    // of the one flag (menuOpen) that actually knows. An armed register pick
    // had the same split, unreported. --menu-h is deliberately NOT copied: it
    // is this window's LCD geometry, and fitToViewport()'s remeasure pass
    // recomputes it once .menu-open is in place - hence sync BEFORE the fit.
    // Call with the root being left behind so no document lies about state.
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

    // (Moved below the host-listener machinery it calls - onHostDoc touches
    // const hostListeners, and registration runs at script evaluation time:
    // here it sat above that const and killed every statement after it with
    // a TDZ ReferenceError that node --check cannot see. Keypad taps: capture
    // phase on the HOST document so native clicks AND the synthesised ones
    // mark usage before the button's own handler; fromHost keeps tab-side
    // clicks out (clicking the landing page is not using the machine). The
    // card itself is pointer-events:none - all input arrives through keys.
    onHostDoc('click', (e) => {
        if (!fromHost(e)) return;
        if (e.target && e.target.closest && e.target.closest('.keypad')) markUsage();
    }, true);

    // Focus never parks on a key. The reported bug: click Menu with the mouse,
    // back out with Escape, and Chrome paints its default focus ring around
    // the Menu key - the click left it as activeElement, and Chrome's
    // :focus-visible heuristic flips an already-focused element into keyboard
    // mode the moment the next keystroke lands (Firefox never lights it
    // retroactively, hence "Chrome only"; clicking another key moved focus by
    // pointer and cleared it, which is why only keyboard exits showed it).
    //
    // This machine's input is its keys - every job runs through the keydown
    // listeners, and no button has ever needed DOM focus - so a pointer press
    // must never leave focus on a key. Capture-phase, on both host documents:
    // this is the catch-all for every way in (live keys, dimmed non-soft keys
    // - their pointer-events:none hides the keypad listener - and the pop-out).
    // It BLURS on release rather than preventing focus at press: the keypad's
    // whole touch pipeline (press tracking, synthesised click) depends on
    // pointerdown defaults staying intact, and blurring after the fact keeps
    // that promise while still leaving the key unfocused by click-time -
    // which is the moment that matters, since the ring only ever appears on
    // the NEXT keystroke, long after this handler has run.
    //
    // Keyboard activation is untouched: no pointerdown runs for Enter/Space,
    // so a Tab-focused key keeps its ring and the accessibility contract
    // holds. Landing-page chrome outside the device is not ours.
    onHostDoc('pointerup', (e) => {
        if (!fromHost(e)) return;
        const btn = e.target && e.target.closest && e.target.closest('button');
        if (!btn) return;
        if (!hostRoot().contains(btn)) return;
        // Blur whatever the press parked: usually the pressed button itself,
        // but the guard is deliberately unconditional so a drag-in press that
        // ends on a key still cannot leave a stale focus target behind.
        const active = hostDoc() && hostDoc().activeElement;
        if (active && typeof active.blur === 'function'
            && hostRoot().contains(active) && active.tagName === 'BUTTON')
            active.blur();
    }, { capture: true });

    const visualVP = window.visualViewport;   // Visual Viewport API

    function measureVisibleHeight() {
        // The HOST's numbers: while popped out, 'how tall is my screen' means
        // the pop-out window, not the tab. (visualVP stays the main page's -
        // a PiP window has no browser UI to shrink it, so its innerHeight IS
        // the visible height; taking the min of a foreign viewport would be.)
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

    // Largest inset ever reported per orientation. Two reasons to remember it:
    //   * Chromium resets safe-area values when the "active frame" changes (which
    //     entering full screen does), and its dynamic insets shrink/grow with the
    //     browser controls, so a 0 reading is not proof that nothing overlaps.
    //   * The bottom inset seen while windowed (Android's gesture-navigation area,
    //     which spans the curved bottom corners) is exactly what we want to keep
    //     clear once full screen hides that bar and reports 0 instead.
    // Floors are always learned, but CSS only applies them under html.immersive,
    // so a value learned in one mode never pads the other.
    let floorTop = 0, floorBottom = 0, floorSide = 0, floorOrientation = '';

    function updateInsetFloors() {
        const t = readInset('Top'), b = readInset('Bottom');
        const side = Math.max(readInset('Left'), readInset('Right'));
        // Key on orientation only - the width/height numbers also change when a
        // toolbar tucks away, which must not discard what we have learned.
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
    // A phone lying on its side is over twice as wide as it is tall, and nine
    // rows of keys cannot fit in ~360px without being flattened. Past this
    // aspect ratio the keypad splits into the two-column landscape layout (see
    // html.wide in CSS); below it we stay with the single tall column.
    // The minimum width matters: splitting a narrow window would give two stacks
    // of ~30px-wide keys, which is worse than scrolling. (These bound the PHONE's
    // landscape bed only - the desktop web view never rotates its card, and no
    // media query has gated .wide since the bed rules moved onto the class.)
    const WIDE_RATIO = 1.3;      // width / height at or above which we split
    const WIDE_MIN_W = 560;      // below this the two halves are too narrow

    /* ==================================================================
       THE SHAPE OF THE GLASS - the invariant every proportion hangs from.

       The LCD panel is a fixed ASPECT RATIO, not a fixed height. That one
       change makes the layout device-independent, because it gives every
       measurement one source:

         width -> panel height (CSS aspect-ratio)
               -> stack window (measured here)
               -> row pitch -> font size

       The arrow only points one way, which is the whole reason this works.
       Read off the WIDTH alone, so two phones of the same width render
       identically and a bigger phone gets bigger type - "smaller phone,
       smaller text" for free, with pinch (line count) left as the user's own
       control over it. What this replaces is drift: with a constant 185px
       window on a flexible-height page the LCD was 29.8% of app height at
       393x852, 26.5% at 432x960 and 33.9% in the desktop card - three devices,
       three proportions, and a font size that depended on all of them.

       7:4 (1.75) is the measured shape of the panel this app was designed
       against (254x145 CSS px on a Pixel 9 XL), i.e. the ratio the base font
       sizing at the 5-line detent already assumes. Tunable per orientation
       under Menu > Preferences > Screen, for hardware we cannot test on.

       Declaration order matters in this script: fitToViewport() runs from the
       bottom of <body>, and everything it reaches must be declared above that
       line or a const is read in its temporal dead zone. That is a silent
       failure - the first layout throws, later resize events work, and the bug
       only appears on load.
       ================================================================== */
    // (The ratio constants and detents live up with PREFS_DEFAULTS - MENU_TREE
    // reads the label table when it is built, so they have to be declared before it.)
    // ---------------------------------------------------------------------
    // ONE PROPORTIONAL MODEL FOR THE GLASS.
    //
    // Every vertical dimension inside the panel is a fraction of its height, and
    // its height is width/ratio - so ALL of them are proportional to width, which is
    // what makes line pitch (and therefore digits-per-row) come out the same on
    // every device at a given detent. Mixing fixed pixels (the lamp strip, the
    // padding, above all the entry-line box) into that scaled quantity makes
    // 'available for history' effectively (W/ratio - 81px): row pitch inherits
    // the error, font follows it, and digits-per-row drift ~17 to ~24 across
    // phone widths while the glass itself looks perfectly square.
    //
    // Fractions of PANEL HEIGHT, tuned so the shipped look on the reference device
    // (a 393px-wide phone, panel 220px) reproduces the pixel values it had:
    // THE GLASS DIVIDES AS ROWS, NOTHING ELSE.
    // The panel (W / ratio) gives its height to chrome and rows; the rows are
    // then the stack lines PLUS one entry line, and the entry line is
    // LCD_INPUT_HMULT of a stack row - 'the sixth line'. So at N lines the
    // glass splits into exactly N + MULT equal units:
    //
    //     rowH = (panelH - chrome) / (N + MULT)
    //
    // Everything visible follows from that one division: type fills its own
    // row at LCD_FONT_OF_ROW, so a taller glass (smaller ratio) prints BIGGER
    // digits and pinch buys them back down - the user's zoom is the detent,
    // not a compensation for where surplus height happened to land. Earlier
    // models spent the panel on fixed fractions first (entry box, lamp strip)
    // or hoarded it in leading around unchanged glyphs; both made shape choice
    // invisible at exactly the moment it should be the clearest.
    // Chrome fractions are of panel height - the whole glass scales together,
    // which is what 'the user picked a different device shape' means.
    const LCD_PAD_FRAC   = 0.037;   // glass padding, per side    (~8px at 220)
    const LCD_LAMP_FRAC  = 0.082;   // annunciator strip          (~18px)
    const LCD_GAP_FRAC   = 0.036;   // rule + gap under the stack (~8px)
    // The entry line's height, in stack rows. One number sets both the box AND
    // the type relationship: digits fill their own row at one factor, so entry
    // type lands at exactly MULT x stack type (1.27 reproduced the old phone
    // look, where entry measured ~33 against a ~26 pitch).
    const LCD_INPUT_HMULT = 1.27;
    // Stack/entry type as a fraction of its row's height, leading included.
    // Calibrated on the reference glass (a 26px row showed ~20px digits).
    const LCD_FONT_OF_ROW = 0.847;

    // Live preview for Menu > Preferences > Screen. Held OUTSIDE prefs on purpose:
    // the menu's Cancel must be able to put the glass back, and a preview that wrote
    // straight into prefs would need the menu to know how to undo it. Clearing the
    // override on exit reverts automatically, whichever way the menu was left.
    let ratioPreview = null;
    function previewLcdRatio(v, landscape) {
        ratioPreview = { v: v, landscape: landscape };
        relayoutNow();
    }
    function clearLcdRatioPreview() {
        // Only worth a relayout when something was actually being previewed; the
        // caller (menu teardown) fits right after anyway, and doing nothing when
        // there is no preview keeps that path free of a second reflow.
        if (ratioPreview === null) return;
        ratioPreview = null;
        relayoutNow();
    }

    // SHAPE IS A FIXED LIST, NOT A MEASUREMENT. What each orientation offers is
    // decided by the two detent lists near the top of this file - LCD_RATIO_VALUES
    // for portrait (all six shapes) and LCD_RATIO_WIDE_VALUES for landscape (the
    // flat end only, 2:1 being the tallest shape a phone on its side can host).
    // Measuring which shapes a live viewport can host looks tempting and breaks
    // twice over: the verdict disagrees with itself between desktop/phone modes
    // and window sizes, and a refresh driven from fitToViewport() can fire before
    // loadPrefs() has run - writing factory defaults over the user's whole prefs
    // blob (the silent-persistence failure mode this file documents above). A
    // fixed, hand-approved list buys the same thing with neither hazard. If a
    // shape ever proves unhostable it comes OFF the list, not off the user's
    // settings.
    // Re-run the whole viewport arbitration from scratch. fitToViewport() memoises on
    // a layout key so a resize storm costs nothing, which also means it will happily
    // skip a relayout that a settings change REQUIRES - clearing the key is how a
    // caller says "something other than the window moved".
    function relayoutNow() {
        lastLayoutKey = '';
        fitToViewport();
    }

    function lcdRatio() {
        if (ratioPreview && (ratioPreview.landscape ===
                hostRoot().classList.contains('wide')))
            return ratioPreview.v;
        // One value per orientation: landscape is height-starved and wants a
        // flatter panel than portrait.
        const v = hostRoot().classList.contains('wide')
            ? prefs.lcdRatioLandscape : prefs.lcdRatioPortrait;
        return (typeof v === 'number' && isFinite(v) && v > 0)
            ? v : LCD_RATIO_DEFAULT;
    }

    // Panel height for a box of width w at the current ratio - for PLANNING only
    // (the desktop frame solve, the settings guard). Live layout measures the
    // real box instead, so it can never disagree with what CSS resolved.
    function lcdPanelH(w) { return w / lcdRatio(); }

    // Width of the LCD panel as laid out right now. In the two-column landscape
    // layout the glass takes half the frame, so asking the element is the only
    // honest answer; before first layout, fall back to the calculator's content
    // width so the very first paint is still in the right ballpark.
    function glassW(calc) {
        const sc = hostEl('.screen-container');
        // offsetWidth, NOT getBoundingClientRect(): this feeds arithmetic that must
        // be zoom-INVARIANT. A zoomed desktop device should look smaller, not change
        // its proportions - rect shrinks with --dev-zoom and would shrink the type,
        // the digits-per-row and the ratio's own input with it.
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
    // One function, no measurement. Every number below is a fraction of the panel
    // height, and the panel height is width/ratio, so the entire interior scales with
    // width - which is the precondition for 'the same digits-per-row at a given detent
    // on every device'. It replaces three helpers that MEASURED the panel and subtracted
    // what they found (lcdChrome / lcdChromeDerived / lcdWindowFor): with fixed chrome
    // those had to disagree-by-mode and carry fallbacks for when the menu hides the
    // children, and the disagreement was itself a font-size difference between modes.
    // Nothing here can be stale, because nothing here observes the page.
    //
    // Vertical budget, top to bottom:
    //   padTop | lamp strip | STACK WINDOW (shown x rowH) | gap+rule | entry line | padBot
    // and it sums to panelH EXACTLY: rounding remainder pixels cannot be left over,
    // because the rows are what the box is composed FROM (stackH = shown * rowH) and
    // the sub-pixel slack of flooring goes into the two paddings, never into a row.
    const GLASS_REF_W = 377;        // glass width on the reference phone
    // Horizontal chrome of a stack row: the '99:' label column plus row padding.
    // Proportional for the same reason - at a fixed 36px it was the other half of why
    // digits-per-row drifted even when the vertical maths held.
    // The '99:' column plus the row's own horizontal insets. Measured against the
    // REFERENCE glass this is about 48px - which is what .stack-pos already reserves
    // as its touch target, and it has to be that number rather than the 36 the old
    // constant used: wFit was subtracting a chrome narrower than the row really has,
    // so digits-per-row was computed against a box that did not exist.
    const LCD_ROW_CHROME_FRAC = 0.1273;   // ~48px at GLASS_REF_W
    // Glass padding on the left/right, as a fraction of glass WIDTH (the vertical
    // fractions are of panel height; both come to the same pixels at the reference).
    const LCD_PAD_X_FRAC = 0.0212;        // ~8px at GLASS_REF_W
    const LCD_LABEL_FONT_FRAC = 0.0371;   // ~14px at GLASS_REF_W

    // THE DESKTOP CAP - WIDER, NOT TALLER.
    //
    // On a phone the glass width and the window height are two views of one
    // device: 393px wide arrives with ~850px to spend, and width/ratio is exactly
    // the right height. On an installed DESKTOP window that bond is broken - the
    // user drags a 700px-wide window taller and taller, and pure width/ratio keeps
    // the glass growing in lockstep with the width while the window grows only
    // upward, so at some size the LCD owns the screen and the keypad hangs below
    // the fold. (The two-column landscape bed takes over past WIDE_RATIO and fixes
    // itself; this is about the portrait bed below that trigger.)
    //
    // The fix keeps the user's model: the height is computed as if the window had
    // the IDEAL portrait shape (1 wide : 2 tall), i.e. from a reference width of
    // visibleHeight x 0.5, and the real glass width only caps that number:
    //
    //     panelH = min(W, visibleH / CARD_ASPECT_HW) / ratio
    //
    // 700x1400 -> ref 700 -> a 7:4 glass is 400 tall. Widen the window to 900:
    // the glass DRAWS 900 wide but stays 400 tall - stretched sideways, exactly
    // as if the ratio had been computed on the ideal device.
    //
    // Who this applies to: an immersive window on a NON-phone screen (the app's
    // own desktop test, phoneScreenCss) that is NOT in the two-column bed. Phones
    // are excluded twice over - by the device check, and by the arithmetic: every
    // phone is taller than twice its width, so min() would never bite one anyway.
    // A tablet installed with the app shares the desktop treatment; at those
    // sizes it has the same runaway (a 768px-wide portrait glass 439px tall), and
    // capping it grows the keys into room the glass was only hoarding.
    // (The 1:2 lives on CARD_ASPECT_HW with the fixed card - one constant for
    // the idealized device shape, doing double duty as this cap and as the
    // framed desktop card's proportions.)
    function glassRefW(W) {
        const root = hostRoot().classList;
        if (!root.contains('immersive') || root.contains('wide')) return W;
        if (isPhoneScreen()) return W;
        return Math.min(W, measureVisibleHeight() / CARD_ASPECT_HW);
    }

    function lcdLayout() {
        const W = glassW(hostEl('.calculator'));
        const ratio = lcdRatio();
        // The panel's height is DERIVED, never measured: reference width / ratio,
        // one number, in every layout including the two-column landscape one (where
        // the grid gives the leftover height to the function keys instead of to the
        // glass). Nothing downstream can disagree with a measurement it did not
        // take. The reference width equals W everywhere except a single-column
        // desktop window - see THE DESKTOP CAP above.
        const panelH = Math.max(60, Math.round(glassRefW(W) / ratio));
        // Chrome: every part of the glass that is not a row. Fractions of PANEL
        // height, so the whole instrument scales together when the user picks a
        // different shape - type included (rows come from what chrome leaves).
        const padY   = Math.max(2, Math.floor(panelH * LCD_PAD_FRAC));
        const lampH  = Math.max(10, Math.floor(panelH * LCD_LAMP_FRAC));
        const gapH   = Math.max(2, Math.floor(panelH * LCD_GAP_FRAC));
        // What the rows get. The stack lines and the entry line divide THIS between
        // them - see the rule at LCD_INPUT_HMULT.
        const avail = Math.max(LCD_MIN_ROW,
            panelH - 2 * padY - lampH - gapH);

        // THE DIVISION: N stack rows + MULT entry rows of equal unit. FLOOR keeps
        // rowH*(shown+MULT) inside avail, and entryH floors too, so padTop/padBot
        // below are pure rounding surplus (a few px, centred) and nothing
        // downstream can overflow by a pixel.
        const want = LCD_STEPS[lcdStep].lines;
        let shown = want;
        // Show fewer lines rather than a row too short to read - and note which way
        // that goes: dropping a line gives the survivors MORE height, never less.
        while (shown > 1 && avail / (shown + LCD_INPUT_HMULT) < LCD_MIN_ROW) shown--;
        const rowH = Math.max(LCD_MIN_ROW,
            Math.floor(avail / (shown + LCD_INPUT_HMULT)));
        const entryH = Math.max(14, Math.floor(rowH * LCD_INPUT_HMULT));
        const stackH = rowH * shown;            // exact tiling: no remainder to clip
        const slack = Math.max(0, avail - stackH - entryH);
        const padTop = padY + Math.ceil(slack / 2);
        const padBot = padY + (slack - Math.ceil(slack / 2));

        // Type comes from the row it sits in and nothing else. No width clamp:
        // a number too wide for its row is an OVERFLOW to be scrolled, chipped,
        // or (next turn) written shorter by the formatter - never a reason to
        // shrink digits, because shrinking them moves the one thing the user aims
        // at with shape and pinch. Type stays unrounded: rows tile in whole
        // pixels, but a fractional font keeps size exactly proportional to the
        // row, so digits-per-row does not wobble a character between widths.
        const hFit = (rowH * LCD_FONT_OF_ROW) / LCD_LINE_FACTOR;
        const chromeW = Math.max(14, W * LCD_ROW_CHROME_FRAC);
        // The per-detent ceilings are poster-size guards for a huge desktop glass,
        // scaled with width like everything else; they do not bind on a phone.
        const ceiling = Math.max(LCD_MIN_FONT,
                                 LCD_STEPS[lcdStep].font * (W / GLASS_REF_W));
        const font = Math.max(LCD_MIN_FONT, Math.min(ceiling, hFit));
        // Entry digits fill THEIR OWN row at the same factor stack digits fill
        // theirs - no padding subtraction, no separate leading constant: the entry
        // line is just row number N+1, MULT units tall. So this lands at exactly
        // MULT x stack type whenever stack type was not pinned by the ceiling,
        // and never overflows its row for the same reason stack rows do not.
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
    // fullscreen means: this is a device
    // you hold, the app owns the whole viewport, and there is no browser frame to
    // compare it against. Fill it, always, at any CSS width. That single rule is
    // what survives the Android 'Display size' slider - at maximum the slider
    // raises devicePixelRatio so the CSS viewport SHRINKS (a 412px phone reports
    // ~240px), and pushing it the other way grows the number past anything we
    // could name as 'phone'. Measured: an installed phone at max display size was
    // dropping into the desktop card because 450px was doing a job it cannot do.
    //
    // A browser tab is the only case where shape is the whole story, and there
    // the CSS media query (max-width 450 / max-height 620) fills the screen
    // below those thresholds.

    // WEB-BROWSER MODE DECISION - viewport geometry only.
    //
    // One rule, per the responsive guidance this app now follows: a browser
    // tab is PHONE (full-bleed, edge-to-edge) unless its viewport is at least
    // DESKTOP_MIN_VIEWPORT_W wide AND DESKTOP_MIN_VIEWPORT_H tall. Everything
    // else - framed card, landing page, the two desktop tiers - is the
    // desktop web view. Deliberately NOT used here, and the reason each older
    // test was retired:
    //
    //   * screen.* dimensions: a phone's reported screen size moves with
    //     Settings > Display size (measured 527x1570 at one setting), so any
    //     fixed ceiling there eventually misclassifies a real phone. The
    //     VIEWPORT has the same problem in the other direction and it is the
    //     useful one: Accessibility 'Small' widens a phone's logical viewport
    //     to only ~480-540px, which stays under 640 on its own - no extra
    //     band needed. (screen.* still decides one thing: whether an INSTALLED
    //     window is phone-shaped; see isPhoneScreen.)
    //   * pointer:coarse / maxTouchPoints: never a layout input. It cannot
    //     tell 'Request Desktop Site' from a real desktop, it mislabels
    //     touch-screen laptops the other way, and geometry already separates
    //     the cases - so a device that asks for a desktop-sized viewport gets
    //     the desktop view it asked for.
    //   * UA sniffing (Mobi|Android): same objection in reverse - Chrome's
    //     desktop-mode toggle rewrites the UA but a phone asking for the
    //     desktop site should GET the desktop card, which is what viewport
    //     geometry reports once the browser switches.
    //
    // Height carries the landscape phone: rotated (844x340) it is wider than
    // 640 and would otherwise be handed a desktop card plus marketing copy, so
    // any viewport under 500 tall stays full-bleed. A 'Desktop site' request
    // spoofs proportional desktop metrics (~980x550+), which clears both
    // thresholds in either orientation - the toggle then does what it says.
    // (No `orientation:` qualifier: under these two tests a landscape viewport
    // is by construction wider than it is tall, so it would never fire alone.)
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
    // A phone reports its whole screen here even inside a browser tab, and that
    // number does not swap when the phone rotates: Pixel 9 XL gives min(412, 892)
    // = 412 either way, a 13" laptop min(1512, 982) = 982, an iPad min = 768.
    // So one threshold separates phones from tablets and monitors cleanly and
    // orientation-independently - which no viewport-derived number can do, since
    // a landscape phone (932x412) and a short maximised desktop window (1280x600)
    // have near-identical aspect ratios and overlapping heights.
    // Ceiling for that one question, and it is a different number from the
    // viewport rule above because it is asked of the DEVICE, not the tab:
    // Accessibility 'Small' has been measured at 527 CSS px here, Google's
    // own guidance puts the range at ~480-540, and the smallest tablet short
    // edge in wide use is the iPad's 768. 560 sits between with room at both
    // ends. No pointer query: an installed window is a phone if its screen is
    // shaped like one, whatever input it happens to have attached.
    const PHONE_SCREEN_MAX_CSS = 560;

    // THE phone-screen verdict. Only the installed/fullscreen glass cap asks it
    // now that the LAYOUT decision reads the viewport (phoneViewport) - which is
    // the right division of labour: 'is the window shaped like a phone' belongs
    // to the device, 'does this tab want the desktop page' belongs to the tab.
    // Routed through functions so the check is testable: function declarations
    // land on window (page-scope lets do not), and screen itself is read-only.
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
    // A desktop browser tab is not a viewport to fill; it is a desk the
    // calculator sits on. The card is a fixed physical size at the app's
    // idealized 1:2 shape - CARD_IDEAL_W wide, height derived from that one
    // constant (the same 1:2 that caps glass height in an installed window;
    // see glassRefW). Nothing reshapes with the window: a smaller window
    // scales the whole device uniformly (--dev-zoom), so every proportion -
    // glass, keys, type - stays exactly as designed. This returns the framed
    // desktop to the fixed-device behavior of the 32020f7 era, upgraded: that
    // card was a width cap whose height drifted with content; this one is a
    // declared size.
    //
    // 350 CSS px matches a GNOME calculator on a scaled desktop. CSS pixels
    // already carry the user's OS/browser scale factor, so matching "what
    // anything else on their desktop looks like" needs no DPI detective work.
    const CARD_IDEAL_W = 350;      // framed card width - THE one tunable
    const CARD_ASPECT_HW = 2;      // height / width: the idealized 1:2 device
    const FRAME_MARGIN = 24;       // breathing room around the device on the desk
    // Floor for the device zoom. Below this the labels stop being readable rather
    // than merely small, so a window shorter than this still scrolls (see the
    // needs-scroll rule in html.desktop) instead of shrinking into illegibility.
    // Floor for the desktop card's uniform scale: 320/700, the smallest card
    // height worth drawing (below it the page scrolls instead). Rounded up so
    // the floor is never smaller than the stated minimum.
    const DEVICE_ZOOM_MIN = 0.46;
    const KEY_ROWS_N = 9;      // nine rows of keys: the shape of the bed

    function isWideLayout(w, h) {
        if (h <= 0) return false;
        return w >= WIDE_MIN_W && (w / h) >= WIDE_RATIO;
    }

    // Should THIS window be laid out in two columns at all? Only a phone asks that
    // question - installed/fullscreen counts as one, a desktop browser tab does not
    // (phoneMode is false there, and the framed card sizes itself by height).
    function wantWideLayout(phoneMode, w, h) {
        if (!phoneMode) return false;
        return isWideLayout(w, h);
    }

    // --- one proportional scale for the whole bed ---------------------------
    // Everything about key size - gutter, type, corner radius, the LCD's
    // separation from the bed - derives from ONE measured number: the width of
    // an actual KEY CELL. Ratios are what the eye reads, and until now the bed
    // mixed a fluid layout (keys are 1fr tracks, so they shrink on a narrower
    // surface) with fixed px gaps and a fixed 16px face.
    //
    // THE CELL, NOT THE DEVICE. The first version of this divided the device's
    // width, which silently assumed five columns - and landscape has TEN: the
    // two-column bed sets the function block and the number pad side by side,
    // each its own 5-column grid in half the device. Measured on a 700px-wide
    // landscape, type came out at 36% of key width against portrait's 17% -
    // double the size, exactly as reported - and the gutters were oversized the
    // same way. Deriving from the cell makes the column count a measured input
    // rather than an assumption: one grid of five or two grids of five, every
    // layout gets the ratio it was tuned for.
    //
    // Why measuring a rendered key cannot feed back on itself: tracks are
    // minmax(0, 1fr) with a zero floor (see .keypad), so a track's width never
    // depends on what is drawn in it - shrinking type cannot widen the cell. The
    // one real dependency (gutter -> narrower tracks) is strongly contractive:
    // dg'/dg is about -0.05, so repeated passes settle on one fixed point rather
    // than oscillating, and a re-measure at rest writes the same numbers.
    //
    // WHY NOT devicePixelRatio (this supersedes an earlier DPR curve):
    // proportionality is exactly what makes a phone's 350px window and a
    // monitor's 350px window look alike - identical ratios, both correct for
    // their physical size because the monitor's are simply bigger on the desk.
    // A DPR multiplier double-counts that, and pinned near its default it also
    // breaks 'scale up for a big display' - which this does not: a 900px-wide
    // portrait bed draws 29px faces, because a 170px cell simply IS bigger.
    const KEY_W_DEFAULT = 94;        // tuned reference: today's phone cell (5 cols)
    function syncDeviceScale() {
        // A digit key: present in every layout, always one plain track of a
        // five-column grid (a direct .keypad item in portrait, a .keys-num cell
        // in the two-column bed), and padding-free horizontally - so its box IS
        // the track. The wide bed's halves are equal 1fr columns, so either
        // group yields the same number.
        const key = hostEl('.keypad .btn-num');
        const w = key ? key.getBoundingClientRect().width : 0;
        // Hidden (the menu owns the LCD) or not laid out yet: keep whatever
        // scale is already written rather than collapsing to the clamp floors.
        if (!(w > KEY_W_DEFAULT / 8)) return;
        const rs = hostRoot().style;
        // Ratios anchored so the tuned phone cell (94px) reproduces today's
        // numbers: 6px gutter and 5px radius still land exactly; the face
        // ratio below was retuned upward afterwards (see its note).
        rs.setProperty('--key-gutter', 'clamp(2px, ' + (w * 0.0638) + 'px, 10px)');
        // Face type: cell width x ratio. Retuned UP from the original 0.17021
        // (16px at the 94px reference cell) to 0.29 (~27px): held against a
        // hardware calculator's silkscreen - and Gnome Calculator's own keys -
        // 17% of cell read thin; the label should fill its key the way an
        // engraved legend does. Then eased back exactly 10% by request
        // (0.29 -> 0.261, ceiling 44 -> 39.6 so the cap scales with the
        // curve): ~24.5px at the reference cell. Every face still fits
        // outright except the two-word ones (Deg/Rad, log-base-y, n roll-down,
        // Sci/Eng), which fitLabels() trims as ever - less now, since the base
        // is smaller. The op keys ride --key-font (x1.625), so they scale
        // with it.
        rs.setProperty('--key-font', 'clamp(9px, ' + (w * 0.261) + 'px, 39.6px)');
        rs.setProperty('--op-font', 'calc(var(--key-font) * 1.625)');
        rs.setProperty('--key-radius', 'clamp(3px, ' + (w * 0.05319) + 'px, 9px)');
    }

    // ------------------------------------------------------------------
    // Label fit: nothing may draw outside its own key.
    //
    // With uniform tracks (minmax(0,1fr)) a label too wide for its cell no
    // longer widens the column - it overflows visibly instead. This is the
    // second half of that promise: measure each face against its own cell and
    // shrink just that key's type until it fits, down to a floor below which
    // overflow is the lesser evil than an unreadable glyph.
    //
    // Why font-size and not the transform:scale() of the earlier attempt
    // (reverted): scaling a button makes it the containing block for its
    // absolutely positioned descendants - which is how that patch disturbed the
    // register tags on #key-bs - and it blurs glyphs at fractional factors.
    // font-size is safe here by construction: the desktop key height formula
    // ignores font-size entirely, and on the stretched phone bed rows are
    // minmax(floor, 1fr), so a smaller face cannot move a row either.
    //
    // Measured with an off-flow probe rather than scrollWidth: the keys hold
    // markup (log_y(x)'s subscript) and out-of-flow tags (the STO/RCL/Clear
    // chips, ::before/::after brackets) that pollute an element-width reading
    // in engine-dependent ways. The probe is styled from each button's own
    // computed font, so it measures exactly what that key would draw - at the
    // unshrunk size, since every factor is cleared before the pass.
    const LBL_FIT_MIN = 0.6;         // below this, overflow beats unreadable
    const LBL_FIT_PAD = 3;           // px of breathing room on each side
    let fitProbe = null;

    // A label's real rendered width. A Range over the button's contents reports
    // what is actually laid out - plain text, and markup too: child spans WITH
    // their padding, the '/' between Deg and Rad, log_y(x)'s subscript. Two
    // alternatives were tried and rejected: a text clone cannot see that markup
    // (measured 49px where the key really draws 58px, so Deg/Rad overflowed past
    // it), and scrollWidth is useless here because it never reports less than
    // clientWidth - it is max(box, content), which made an early version of the
    // test claim every key on the bed was overflowing. Range also ignores the
    // out-of-flow register chips that inflate element width readings.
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
            // textContent reads through .kbd-ul underline spans as the label
            // they are: same glyphs, same width, unchanged measurement. (Corner
            // marks are pseudo-elements and never reach here at all.)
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
    // modifier switch that repaints 45 faces measures once, not 45 times. The
    // earlier patch ran only at the end of fitKeys() - and returned early on
    // the phone bed before reaching it - which left freshly painted faces
    // unmeasured until the next resize; scheduling from setLabel() covers every
    // repaint path, menu softkeys and modifier tints included.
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
        // The HOST's width. Reading the tab here is a real bug, not a tidy-up:
        // with the calculator in a 350px pop-out, window.innerWidth still says
        // ~1280, and wantWideLayout() then lays the device out in its landscape
        // bed inside a portrait window - half-width glass, cramped keys. Verified
        // by test (the pop-out used to arrive with .wide set).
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

        // Phone or desktop - decided FIRST, because which CSS block applies,
        // whether the frame scales, and how the glass is sized all follow from it.
        // See isPhoneMode(): display mode leads, viewport size only breaks ties
        // inside a browser tab.
        const phone = isPhoneMode(immersive, vw, Math.round(hostWindow().innerHeight));
        // Two columns is a PHONE question again (see wantWideLayout): the
        // desktop web view never rotates its card - its narrow tier is a
        // side-by-side landing page, not a landscape calculator.
        const wide = wantWideLayout(phone, vw, Math.round(hostWindow().innerHeight));

        const key = (immersive ? 'F' : 'W') + (phone ? 'P' : 'D') + (wide ? '2' : '1')
                    + ':' + vw + ':' + visible
                    + ':' + floors.top + '/' + floors.bottom + '/' + floors.side;
        if (key === lastLayoutKey) return;           // nothing moved -> no restyle
        lastLayoutKey = key;

        const rootEl = hostRoot();
        // Gates the edge guards above: they only apply when we can be drawn under
        // hardware UI. Also handy for styling from CSS.
        rootEl.classList.toggle('immersive', immersive);
        // THE layout mode, and exactly one of the two is ever on. .phone is a
        // third gate on the mobile block in CSS, so an installed app fills its
        // viewport whatever the CSS width reports; .desktop gets the fixed card
        // (declared after the mobile rules, where it wins by order) and the
        // landing page around it.
        rootEl.classList.toggle('phone', phone);
        rootEl.classList.toggle('desktop', !phone);
        // One column (portrait / narrow) or two (landscape / wide). Set before
        // fitKeys() so it measures the layout this decision produces.
        rootEl.classList.toggle('wide', wide);
        // The desktop landing page's two tiers (880px apart) are pure CSS -
        // see THE LANDING PAGE in styles.css. Nothing here decides them, so
        // the old reflow class is gone and cannot drift from the stylesheet.

        const rootStyle = rootEl.style;
        rootStyle.setProperty('--app-height', visible + 'px');
        rootStyle.setProperty('--chrome-height', chromeHeight + 'px');
        // App mode never pads the top with this (viewport already starts below
        // the status bar there); the Fullscreen-API state does, as a fallback for
        // env() - see --safe-top in the @media block. Also shown by diagnostics.
        rootStyle.setProperty('--top-floor', floors.top + 'px');
        rootStyle.setProperty('--bottom-floor', floors.bottom + 'px');
        rootStyle.setProperty('--side-floor', floors.side + 'px');

        // The framed card's fixed box (--frame-w / --frame-h) is written by
        // desktopFit() inside fitKeys(), which runs next and owns the whole
        // desktop sizing pass. On a phone the viewport IS the device: there
        // is no desk to scale it against, and stale frame/zoom vars left over
        // from a desktop-sized window would shrink the app for no reason.
        if (phone) {
            rootStyle.removeProperty('--frame-w');
            rootStyle.removeProperty('--frame-h');
            rootStyle.removeProperty('--dev-zoom');
        }

        syncDeviceScale();          // key-relative scale, read from a live
        fitKeys();                  // track, so it must run before the fit
        // The viewport just moved under us. If the menu panel is
        // open, its height was measured against the OLD geometry - follow
        // along, or it stays short (or overshoots) for as long as it is up.
        if (menuOpen) remeasureMenuHeight();
        scheduleFitLabels();   // cells just changed width; faces may need refit
        syncLandingScroll();   // prose re-wraps at the new column width
    }

    // The page does not scroll, so nothing may stick out past the bottom safe
    // area: on a short viewport (landscape phones, a big cutout guard) give space
    // back in a fixed order - first the stack history window, then the key height
    // - instead of letting the ENTER row be clipped by the curved corners.
    const KEY_BASE_PAD = 14;   // matches the CSS default
    // Resting pad for the function block in the two-column layout. It is smaller
    // on purpose: there the number pad is sized by its grid cells (five tall
    // rows), while this block's height is exactly what is left over for the
    // history window - flatter function keys buy those keys back as more lines
    // of stack.
    const KEY_BASE_PAD_WIDE = 11;
    const KEY_MIN_PAD = 5;
    const KEY_MAX_PAD = 20;   // spacing ceiling: past this keys look silly
    // The stack window's resting height comes from the glass's SHAPE (see THE
    // SHAPE OF THE GLASS above), so this is a `let` that fitKeys() recomputes
    // for every viewport - the LCD's share of the screen must not depend on how
    // tall the page happens to be.
    // The absolute floor is LCD_MIN_ROW per line: on a viewport too short for both
    // the ratio and nine rows of keys, the glass yields ROWS (fewer lines at a
    // legible pitch) before the keys yield height. Never the other way round - an
    // unreadable LCD is a worse failure than a slightly flat key.
    // Kept only as the sanity bound in remeasureMenuHeight() (a reading under a
    // third of the panel is not a real measurement). Every actual geometry number
    // now lives on lcdActual - this mirrors its panelH so that guard has something
    // to compare against without reaching into the layout object.
    let LCD_WINDOW_H = 185;

    // ------------------------------------------------------------------
    // LCD font / line-count zoom (pinch on the display).
    //
    // A physical calculator has one LCD cell size, so the entry line and the
    // stack scale together - one setting, not two. A detent says "show N stack
    // levels"; the window's measured height decides the row pitch, and the type
    // is then sized to FILL that row (bounded by leading and by the row's width,
    // in that order of preference). The window itself never changes size, so a
    // pinch is a pure zoom.
    //
    // 3..6 levels: 3 stays usable on a short landscape phone, 6 rewards a large
    // portrait screen. Default is 5 (four history rows plus the highlighted
    // level 0), with the entry line beneath.
    //
    // font here is a CEILING, not the size actually used: the type is sized to
    // fill whatever the row and the row's WIDTH allow (see lcdGeometry), and this
    // number only stops it growing further on a tall/wide window. It also keeps
    // every detent clean at any height, and why a highlighted level 0 can never
    // push a row out of the box: CSS gives EVERY row the same --lcd-row-pad.
    const LCD_STEPS = [
        { lines: 3, font: 48 },   // biggest type, fewest lines
        { lines: 4, font: 36 },
        { lines: 5, font: 28 },   // default
        { lines: 6, font: 24 }    // smallest type, most lines
    ];
    const LCD_ROW_PAD = 2;        // must match --lcd-row-pad / .stack-0-val
    const LCD_MIN_FONT = 11;

    // How tightly the type fills its row: (row height - padding) / font size.
    // 1.2 leaves the rows looking sparse at 3 lines; 1.0 lets ascenders touch.
    // Since --lcd-line-h is set to exactly the row's
    // content box, this factor is the ONLY thing deciding how full a line looks -
    // one knob for "fill more of the line", and it scales every detent at once.
    const LCD_LINE_FACTOR = 1.1;

    // The part of a row a number cannot use: label column ('99:' at its fixed
    // 14px, ~26px) + .stack-item padding-right + the highlight's left inset.
    // Font-independent now that the label does not scale with --lcd-font.
    const LCD_ROW_CHROME_W = 36;

    // Smallest row that is still readable, and so the most lines a window of a
    // given height can hold. A detent asking for more lines than fit (6 on a
    // viewport where fitKeys() had to shrink the display) shows fewer rather
    // than a partially cut line - tiling always satisfies N * rowH <= height.
    const LCD_MIN_ROW = 16;
    const LCD_DEFAULT_STEP = 2;   // -> 5 lines
    let lcdStep = LCD_DEFAULT_STEP;
    let lcdActual = { lines: 5, rowH: 33, font: 23 };   // last applied geometry

    // Publish the glass. Everything comes from lcdLayout() - width in, pixels out -
    // and CSS only ever consumes results, never derives any of them itself. Order
    // matters only in that all of these describe one consistent snapshot: writing a
    // subset would let a row height and its window disagree mid-frame.
    // Characters a stack row holds right now: the value box's width divided by
    // one glyph's advance. Both halves are measured rather than assumed - the box
    // because label column, paddings and rail all move with the glass, the advance
    // because a fallback font would not be 0.6em. Monospace was verified: every
    // glyph we print ('0'-'9', '.', 'e', 'E', '+', '-', '/') shares one advance in
    // regular AND bold, so dividing once is exact and needs no per-glyph table.
    // The canvas measure is cached per font (pinch/resize re-run it constantly).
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

        // THE ANSWER HIGHLIGHT COSTS CHARACTERS, ALWAYS.
        // .stack-0-val (level 0 when it is a calculation result) insets its text
        // by --lcd-hi-inset-x to make room for the rounded tint, so that line can
        // hold less than a plain one. Reserve it UNCONDITIONALLY rather than
        // measuring whichever rows happen to be on screen: the budget is computed
        // before updateDisplay() paints, so 'is anything highlighted right now' is
        // the wrong question - 'can level 0 ever be highlighted' is always yes.
        // Measuring only the rendered rows made the count flip with highlight
        // state, and a result ellipsized ('3.14159265...') on the line where an
        // earlier, unhighlighted render had promised room for the full value.
        // Reserving it always means one uniform precision for every row in every
        // state - which is also how a single physical LCD cell behaves.
        const hiInset = parseFloat(getComputedStyle(hostRoot())
            .getPropertyValue('--lcd-hi-inset-x')) || 6;   // CSS default
        box -= hiInset;

        // Then trust the render for anything this arithmetic did not predict: take
        // the narrowest real content box on screen too (idempotent when level 0 is
        // highlighted, since that box already equals the reserved width).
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
                // Fall back to Courier New's exact 0.6em if the measure is unusable
                // (headless without a canvas backend), never to a division by zero.
                if (isFinite(w) && w > 0) advCache = w;
            }
        }
        const adv = advCache || (fontPx * 0.6);
        return Math.max(1, Math.floor(box / adv));
    }

    // Re-print every stack line under the current budget. applyLcdStep calls it
    // when pinch/shape/resize moves that budget; the flag stops a re-entrant loop
    // (updateDisplay -> layout reads -> applyLcdStep -> updateDisplay).
    let inRefit = false;
    function refitStackText() {
        if (inRefit) return;
        inRefit = true;
        try { updateDisplay(); } finally { inRefit = false; }
    }

    function applyLcdStep() {
        const g = lcdActual = lcdLayout();
        const rs = hostRoot().style;
        // The panel's own box. CSS still declares aspect-ratio for the pre-JS paint,
        // but JS writes the height so the interior fractions and the panel cannot
        // resolve to different numbers (a fractional aspect-ratio height would leave
        // the children summing 0.x px over, which shows as a clipped top row).
        rs.setProperty('--lcd-panel-h', g.panelH + 'px');
        rs.setProperty('--lcd-pad-t', g.padTop + 'px');
        rs.setProperty('--lcd-pad-b', g.padBot + 'px');
        rs.setProperty('--lcd-lamp-h', g.lampH + 'px');
        rs.setProperty('--lcd-gap-h', g.gapH + 'px');
        rs.setProperty('--lcd-entry-h', g.entryH + 'px');
        rs.setProperty('--lcd-entry-font', g.entryFont.toFixed(2) + 'px');
        rs.setProperty('--lcd-label-w', g.chromeW + 'px');
        // The copy-rail column IS the row chrome, so both places must agree: it sets
        // the label's min-width (a touch target) and it is what the width bound
        // subtracts before choosing a font - one measured number, not two fixed ones.
        rs.setProperty('--copy-rail-w', g.chromeW + 'px');
        // Horizontal glass padding scales with the glass too, and 1% of the glass
        // width is exposed as --lcd-u for CSS that wants proportionality without a
        // bespoke variable per property.
        rs.setProperty('--lcd-pad-x',
                       Math.max(4, Math.round(g.W * LCD_PAD_X_FRAC)) + 'px');
        rs.setProperty('--lcd-u', (g.W / 100).toFixed(3) + 'px');
        rs.setProperty('--lcd-label-font',
                       Math.max(7, g.W * LCD_LABEL_FONT_FRAC).toFixed(2) + 'px');
        rs.setProperty('--lcd-font', g.font.toFixed(2) + 'px');
        // Leading fills the row's content box exactly, which centres each line in its
        // row and keeps rows tiling with no drift.
        // The row BOX (leading may exceed the pitch that drove the type), not the
        // pitch: this is what tiles the window and centres each line in its row.
        rs.setProperty('--lcd-line-h', (g.rowH - LCD_ROW_PAD * 2) + 'px');
        rs.setProperty('--lcd-row-h', g.rowH + 'px');
        rs.setProperty('--lcd-lines', String(g.lines));
        // --stack-h is now the STACK WINDOW ITSELF (shown * rowH), not a figure that
        // each consumer subtracts the lamp strip from. That old convention - CSS doing
        // 'calc(--stack-h - 18px)' in two places while JS meant something else by it -
        // was a standing invitation to off-by-one-row bugs.
        rs.setProperty('--stack-h', g.stackH + 'px');
        LCD_WINDOW_H = g.panelH;
        // The row just changed width or type size, so its character budget did.
        // Recompute it and, if it moved, re-print the stack: a pinch that makes
        // rows narrower must shorten the numbers on them, not ellipsize them.
        const fit = lcdFitChars();
        if (fit !== LCD_FIT_CHARS) {
            LCD_FIT_CHARS = fit;
            Eng.setFitChars(fit);
            if (!inRefit && typeof stack !== 'undefined' && stack.length)
                refitStackText();
        }
        // A font change reflows the entry text: a number that fitted before may
        // overflow now (or vice versa), so re-check the cursor window and chips.
        keepCursorInView();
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
    // navigator.vibrate is Android/Chromium only; iOS Safari has no such API
    // at all, so everything there degrades to a silent no-op (the preference
    // still tells the truth: it gates the one path that exists). One short
    // tick as a key registers - nothing else buzzes. An abandoned press (slide
    // off) is SILENT: un-highlighting is its whole message, standard app
    // behaviour, and a reject buzz for what is really just 'not that key'
    // punishes a normal correction.
    // Length: raw vibrate pulses get spin-up/spin-down tails on real motors,
    // so the request stays well under the 10-40ms band the usual guides quote
    // for a 'crisp click' - this reads as a tick, not a buzz. One constant.
    const HAPTIC_TICK_MS = 6;
    function buzz(ms) {
        if (!prefs.haptics || !navigator.vibrate) return;
        // Pre-activation: queue this tick for the press's release instead of
        // firing a call Chrome would silently drop. (userActivation is
        // Chromium-only; where it is absent there is nothing to check, and on
        // engines without vibrate at all we already returned.)
        if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
            pendingTickMs = ms;
            return;
        }
        navigator.vibrate(ms);
    }
    // Chrome grants the frame 'sticky user activation' only AFTER the first
    // real tap has completed - a vibrate call made inside that very first
    // handler is still pre-activation and gets dropped outright (the classic
    // 'first click never vibrates' report). Handled two ways, belt and
    // guarantee: buzzWarm() asks the gate to open inside the press itself (a
    // 0-duration call - no vibration, but the request may count), and if
    // navigator.userActivation says we are still pre-activation, that press's
    // tick is DEFERRED to its pointerup, when activation has certainly landed.
    // One deferred tick can ever exist - after the first gesture completes,
    // activation sticks and nothing queues again.
    let pendingTickMs = null;
    function buzzWarm() {
        if (navigator.vibrate) navigator.vibrate(0);
    }

    // Touch on the keypad is app-owned, like every other gesture here. The
    // preventDefault below (touchstart, buttons only) retires Chrome's
    // long-press takeover WHOLE: its haptic buzz, the context menu, and the
    // pointercancel that eats a held key. Suppressing 'contextmenu' alone does
    // NOT work - Chrome fires the long-press haptic at gesture recognition,
    // before any JS sees the menu event, and cancels the pointer regardless.
    // With the takeover gone, a hold is just a slow key: it registers when
    // released, like a physical one.
    const keypadEl = hostEl('.keypad');
    keypadEl.addEventListener('contextmenu', (e) => e.preventDefault());
    keypadEl.addEventListener('touchstart', (e) => {
        if (e.target.closest && e.target.closest('button')) e.preventDefault();
    }, { passive: false });

    // The cost of that preventDefault is real and paid in full here: the
    // browser no longer synthesises click for a touch tap, so press state and
    // activation are driven from pointer events instead - TOUCH POINTERS ONLY;
    // mouse keeps every native behaviour (:active, its own release/click
    // semantics), leaving desktop exactly as it was.
    const keyPresses = new Map();      // pointerId -> { btn, rect }
    function releaseAllPresses() {
        // Host change (pop-out opening or closing): a touch press begun in one
        // window will never see its pointerup/pointercancel there again - the
        // listener that completes it is now bound to the other. End every live
        // press honestly: lift the highlight, forget the tracking entry.
        for (const p of keyPresses.values()) p.btn.classList.remove('pressed');
        keyPresses.clear();
    }
    const overPress = (p, e) => {
        const r = p.rect;
        return e.clientX >= r.left && e.clientX <= r.right &&
               e.clientY >= r.top  && e.clientY <= r.bottom;
    };
    keypadEl.addEventListener('pointerdown', (e) => {
        // Warm the vibration gate BEFORE any early return: this is a pointer
        // handler (no native click follows for touches), so without it the
        // page's first-ever tap - fresh load, PWA cold start - dies at the
        // mouse/chord guards or at buzz() itself with no activation ever
        // having been granted. Unconditional: prefs.haptics gates real ticks,
        // not this zero-length formality.
        buzzWarm();
        // The whole pipeline below (press tracking, synthesised click,
        // swallowed-compat guard) depends on this event's default actions
        // staying intact, so the anti-focus ring guard does NOT live here -
        // it is the catch-all pointerdown listener at markUsage() instead
        // (capture phase, runs before this one and only ever blurs).
        // A new gesture starts here: whatever compatibility click the PREVIOUS tap
        // was going to produce is now moot, and disarming keeps the one-shot guard
        // from eating a deliberate second press of the same key.
        swallowedClick = null;
        if (e.pointerType === 'mouse') return;
        const btn = e.target.closest ? e.target.closest('button') : null;
        if (!btn) return;
        // The target is only a CANDIDATE. Mobile hit-testing (Chrome's touch
        // adjustment) snaps taps near controls onto them, so a press in the
        // grid gap can arrive with a button as its target - and buzzing there
        // would feel like a key that never fires, because activation judges
        // the same press by geometry (overPress against this rect). One rule
        // for both: the point must lie inside the key's own box, or nothing
        // was pressed.
        const rect = btn.getBoundingClientRect();
        if (!overPress({ rect }, e)) return;
        // A second finger landing on a key that is already down is a chord,
        // not a second tap: the live press owns that key.
        for (const p of keyPresses.values())
            if (p.btn === btn) return;
        keyPresses.set(e.pointerId, { btn, rect });
        btn.classList.add('pressed');
        buzz(HAPTIC_TICK_MS);          // the tick fires at the press itself
    });
    // Touch pointers are implicitly captured to their target: pointermove and
    // pointerup report the pressed button wherever the finger actually is.
    // The live position therefore comes from coordinates against the press
    // rect - the same inside/outside rule a native highlight follows, so
    // sliding off visibly lifts the key (silently) and sliding back re-arms it.
    keypadEl.addEventListener('pointermove', (e) => {
        const p = keyPresses.get(e.pointerId);
        if (p) p.btn.classList.toggle('pressed', overPress(p, e));
    });
    // onHostWin: pointerup must arrive with the device. The touchstart
    // preventDefault above travels WITH the keypad node (suppressing native
    // clicks wherever it lives), so if this completion handler stayed on the
    // tab window, a touch tap in the pop-out would synthesise nothing at all
    // - dead key, plus a keyPresses entry that never lifts and then blocks
    // every later press of that button through the chord check.
    onHostWin('pointerup', (e) => {
        if (!fromHost(e)) return;      // the other window's gesture is not ours
        const p = keyPresses.get(e.pointerId);
        if (!p) return;                // mouse, or a press that started off-keys
        keyPresses.delete(e.pointerId);
        // The first tap's deferred tick: activation has landed with the
        // gesture completing, so this one cannot be dropped. Fires wherever
        // the release lands - the press happened, and it was promised a tick.
        if (pendingTickMs !== null) {
            const ms = pendingTickMs;
            pendingTickMs = null;
            if (navigator.vibrate) navigator.vibrate(ms);
        }
        const inside = overPress(p, e);
        p.btn.classList.remove('pressed');
        // Release inside = the tap. Synthesise the click the prevented
        // touchstart took away: .click() runs the inline handlers exactly as
        // a native one would - attachAutoRepeat's swallow still gets its
        // click, and every key keeps its single activation path.
        if (inside) {
            p.btn.click();
            // ...and expect to be lied to. Whether the engine ALSO delivers a
            // compatibility click for this gesture is not uniform: Chrome skips it
            // when touch-action says the app owns the surface, and in the two-column
            // landscape layout .keypad's display:contents meant that declaration
            // covered nothing (see the CSS note there) - so one tap arrived as two
            // activations. Rather than depend on any engine's choice, arm a one-shot
            // swallow for the trusted click this gesture might still produce.
            // Only e.isTrusted clicks are eaten (ours is already dispatched and was
            // untrusted), and any new press disarms it immediately, so a deliberate
            // fast second tap on the same key always registers.
            swallowedClick = { btn: p.btn, at: Date.now() };
        }
    });
    // One-shot guard for the compatibility click described above. Capture phase so
    // it runs before the button's own handler; armed only in the gap between our
    // synthesised click and the next gesture.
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

    /**
     * Push every numeric preference into the engine. Precision goes first: it re-derives
     * pi, e and the constant library, and the display width clamps against it.
     */
    function applyEnginePrefs() {
        Eng.setPrecision(prefs.internalDigits);
        Eng.setDisplayDigits(prefs.displayDigits);
        Eng.setSciCutoffs(prefs.sciLargeAt, prefs.sciSmallZeros);
        Eng.setNotation(prefs.engNotation ? 'eng' : 'dec');
        Eng.setFractionView(prefs.fracMode);
        // Edit-window compaction is about how TEXT is handed to the entry line, which is
        // this file's business; the engine never sees it.
        EDIT_SCI_ZEROS = prefs.editSciZeros;
    }

    /** Applying preferences: numeric settings, then LCD geometry, then lamps. */
    function applyPrefs() {
        applyEnginePrefs();
        // Lines pref <-> pinch detent. LCD_STEPS lines are unique and dense
        // (3..6), so the mapping is exact; clampPrefs already bounded it.
        const si = LCD_STEPS.findIndex(s => s.lines === prefs.stackLines);
        if (si >= 0) lcdStep = si;
        applyLcdStep();
        setLcdTone(prefs.lcdBright, prefs.lcdContrast);
        updateAnnunciators();
        // Keyboard shortcut badges (Menu > Preferences > Key shortcuts). The
        // data-kbd attributes ARE the switch - paintKbdHints() clears them when
        // off - so one call lands a pref change and a startup restore alike.
        paintKbdHints(1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0));
        // The line-count change reflows everything the viewport arbitration
        // cached; force a full re-measure (same trick pinch uses).
        lastLayoutKey = '';
        fitToViewport();
        updateDisplay();      // re-render stack lines under new digits/notation
    }

    // ------------------------------------------------------------------
    // Annunciator strip: the small-lamp row along the top of the LCD, the
    // way hardware calcs print DEG / ENG in the bezel. One lamp per mode that
    // has no key of its own to light; ERR flashes whenever something refuses
    // (every alert() routes through flashErr, plus the silent underflow
    // returns). The lamps are facts about current state - they stay lit over
    // the menu too, which is exactly what a real annunciator does.
    function updateAnnunciators() {
        const set = (id, on) => {
            const el = hostId(id);
            if (el) el.classList.toggle('on', !!on);
        };
        // Every mode shows BOTH of its states, hardware-style: exactly one
        // lamp of each pair is always lit. A lone ENG lamp left SCI dark was
        // the old bug - 'nothing' should never be a mode's display state.
        set('ann-deg', Eng.getAngleMode() === 'deg');
        set('ann-rad', Eng.getAngleMode() === 'rad');
        set('ann-eng', prefs.engNotation);
        set('ann-sci', !prefs.engNotation);
        // The fraction-view lamp names its own mode (see the markup comment);
        // it can never be dark, so it needs no on/off toggle - just the word.
        const av = hostId('ann-view');
        if (av) av.textContent = FRAC_LABEL[prefs.fracMode] || 'DEC';
        // The Deg/Rad key belongs to this strip's story even though it lives on the
        // bed: it lights one word of the pair it is showing, and must never disagree
        // with the DEG|RAD and SCI|ENG lamps above it. Every mode change arrives here,
        // so painting the key from here is what keeps them in step.
        updateDegRadBtnState();
    }

    // The fraction-view ring, in the order the → key walks it (← steps back).
    // Three states is the one ring size where every mode sits exactly one
    // press away in either direction - a fourth mode would put two presses
    // behind the far side and break that promise.
    const FRAC_MODES = ['dec', 'mix', 'impr'];
    // The word each mode wears on screen: the LCD lamp and the two Fn cursor
    // faces must spell it identically, so both read this one map.
    const FRAC_LABEL = { dec: 'DEC', mix: 'MIX', impr: 'FRA' };

    // The label a cursor key's Fn face wears: NOT the mode it is standing on,
    // but the one that press moves TO. A cap that names the mode you are
    // already in would be the worst possible label - it looks like a no-op.
    // Same ring arithmetic cycleFracMode() applies, read one step ahead; the
    // two must stay in step or the key lies about what it does.
    function fracTargetLabel(dir) {
        const i = Math.max(0, FRAC_MODES.indexOf(prefs.fracMode));
        return FRAC_LABEL[FRAC_MODES[(i + dir + FRAC_MODES.length) % FRAC_MODES.length]];
    }

    // Write those two answers into the cursor keys' Fn faces in the keypad
    // spec (keypad.js), which is what updateButtonStates() paints from - so
    // the caps keep working through the normal modifier machinery (Fn+Inv
    // included: that face is null, and the fallback rule lands the
    // combination on this same face) instead of being poked into the DOM
    // behind the spec's back.
    // Writes the spec only; a caller that needs the screen repainted right
    // now calls updateButtonStates() itself, because at startup there is
    // nothing yet to repaint and during a cycle there plainly is.
    function syncCursorFracLabels() {
        keyById('curL').faces[2][0] = fracTargetLabel(-1);   // ← steps back round the ring
        keyById('curR').faces[2][0] = fracTargetLabel(1);    // → steps forward
    }

    function cycleFracMode(dir) {
        const i = Math.max(0, FRAC_MODES.indexOf(prefs.fracMode));
        prefs.fracMode = FRAC_MODES[(i + dir + FRAC_MODES.length) % FRAC_MODES.length];
        // The engine's formatter carries its own copy of the view (FRAC_VIEW);
        // prefs alone don't reach it. Hand the new mode over BEFORE repainting,
        // or the stack only restyles on the next reload's applyPrefs().
        Eng.setFractionView(prefs.fracMode);
        savePrefs(); updateAnnunciators(); updateDisplay();
        // The offer has moved with the mode: the caps name their own new
        // targets. Only reachable with Fn armed, so the faces are on screen and
        // must be repainted, not just corrected in the table.
        syncCursorFracLabels(); updateButtonStates();
    }
    // There is deliberately no 'set fraction view to decimal' entry point here:
    // the ring already does everything an absolute jump would. With MIX live the
    // ← cap reads DEC and with FRA live the → cap does, so a jump-to-decimal key
    // duplicates a press always available beside it - and with DEC live it would
    // do nothing while both caps still said DEC. Three functions on two caps is
    // also one function too many to label. The ring is the whole control.

    // Notation toggle - the Fn face of the Deg/Rad key, which carries both lamped
    // display modes. The face reads Sci/Eng with the live half lit, and that chip is
    // painted by updateAnnunciators() just below, so pressing this key visibly moves
    // the indicator it is reporting (see updateDegRadBtnState).
    function toggleEng() {
        prefs.engNotation = !prefs.engNotation;
        // Same handoff as cycleFracMode: the engine formats from its own NOTATION
        // copy, so flip it here or SCI/ENG only lands on the next reload.
        Eng.setNotation(prefs.engNotation ? 'eng' : 'dec');
        savePrefs();
        updateAnnunciators();
        updateDisplay();
    }

        let errTimer = null;
    function flashErr() {
        // ERR IS the signal that a press refused, so it reports to the entry-line
        // undo from here rather than from twenty-odd error paths. Outside a wrapped
        // operation (commitUndoArmed false) this changes nothing at all.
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
    // No dialogs over the calculator: hardware never pops one, and a dialog
    // blocks the thread long enough that the ERR blink could not even start
    // until dismissed. refuse() records the reason and lights the lamp - read
    // the text back from the lamp's tooltip or from Menu > Last error.
    //
    // A ring rather than one slot: ERR is gone in 1.4s, and by the time it is worth
    // asking what happened a second refusal has usually overwritten the answer.
    const ERR_LOG_MAX = 12;
    let errLog = [];             // { msg, at } newest first; empty until something refuses
    let lastErr = null;          // the newest entry - what the annunciator was about
    let errTimerHint = null;     // clears the lamp's tooltip with its blink

    function refuse(msg) {
        lastErr = { msg: String(msg), at: Date.now() };
        errLog.unshift(lastErr);
        if (errLog.length > ERR_LOG_MAX) errLog.length = ERR_LOG_MAX;
        // Hover ERR while it is lit and the reason is there - cheaper than making
        // everyone open the menu. Cleared with the blink (a stale reason on an unlit
        // lamp is worse than none), timer disarmed first so two refusals inside 1.4s
        // cannot have the first one's timeout wipe the second one's text.
        const el = hostId('ann-err');
        if (el) {
            clearTimeout(errTimerHint);
            el.title = lastErr.msg;
            errTimerHint = setTimeout(() => { el.title = ''; }, 1400);
        }
        flashErr();
    }

    // How long ago a refusal was, worded for a menu line rather than precisely:
    // the point is to place it against what you were doing, not to tell the time.
    function errAge(at) {
        const s = Math.max(0, Math.round((Date.now() - at) / 1000));
        if (s < 60) return s + 's ago';
        if (s < 3600) return Math.round(s / 60) + 'min ago';
        return Math.round(s / 3600) + 'h ago';
    }

    // Menu > Last error. ERR is gone in 1.4 seconds and there is no dialog left to
    // re-read, so this is where "why did that press refuse?" gets answered - on
    // touch above all, where the lamp's tooltip cannot reach. Newest first with the
    // rest dimmed below as context; ERR_LOG_MAX rows is sized to fit the screen, so
    // there is nothing to scroll and no paging machinery to add.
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
    // Tap a stack number -> clipboard gets EXACTLY what is displayed (the row's
    // own text: whatever notation, rounding and ENG form the LCD is showing).
    // Tap the level label at the left -> deep copy: every stored digit in the
    // canonical text recall uses, which can differ from the display (15 shown
    // vs 40 kept). A failed write answers with ERR - a confirmation lamp for a
    // copy that did not happen would be worse than none. Copy is READ-ONLY:
    // unlike every mover and operator it never commits a pending entry, because
    // nothing here consumes stack state.
    const lampTimers = {};
    function flashLamp(ids, ms) {
        // Accepts one id or an array of them: a full copy lights FULL and CPY
        // together, so every lamp goes on first, then every timer is armed.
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

    // Resolves true/false - callers light the confirmation lamp or ERR off the
    // result. The async clipboard API needs a secure context (the installed PWA
    // is https, fine); the textarea path covers anything else that still lets
    // execCommand run inside this click's user gesture.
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
        // 'Copy what is displayed' means what the value DISPLAYS, not the pixels
        // left after a narrow row shortened it: at the tallest shape and fewest
        // lines a row may read '1.23e+17' where the same number prints 15 digits
        // on a wide one. Copying textContent would quietly make zoom a precision
        // loss. The level label beside it stays the full-internal-precision copy.
        if (v === undefined) return;
        copyToClipboard(Eng.fmtDisplay(v, true)).then(ok =>
            ok ? flashLamp('ann-cpy', 1200) : flashErr());
    });
    // No dialog is shown anywhere any more: refuse() flashes ERR and records the
    // reason for Menu > Last error. This alias is the safety net, not the route -
    // it catches an alert() that outlives the rename, or one from code we do not
    // own, and turns it into the same in-app feedback instead of a window over the
    // calculator. rawAlert is deliberately never called.
    window.alert = refuse;


    // Natural height of the whole layout minus what is actually on screen.
    // The calculator clips its own overflow, so scrollHeight of the box as sized
    // cannot show the shortfall - measuring it with height:auto can, and it all
    // happens inside one script turn so nothing flashes.
    //
    // ONLY valid where key height still comes from content (the wide/landscape
    // bed's auto-height keys). The phone's full-bleed bed is 1fr tracks with a
    // fixed floor: lifting the calculator's height for the measurement removes
    // the flex-grow's definite container, the grid then sizes from CONTENT
    // (the old disease) and reports a deficit that does not exist - or hides
    // one that does. There the honest question is whether the keypad's own
    // contents overflow its bed, which scrollHeight-vs-clientHeight answers
    // with the bed exactly as laid out. See bedDeficit().
    function layoutDeficit(calc) {
        calc.style.height = 'auto';
        const natural = calc.scrollHeight;
        calc.style.height = '';                        // back to var(--app-height)
        return Math.round(natural - calc.clientHeight);
    }

    // The phone bed's shortfall: does the keypad's grid (nine rows at the
    // 26px floor, gaps included) exceed the box the flex column gave it?
    // Measured in situ - no height lifting, no content-sized measurement,
    // no way for a label to answer for the bed.
    function bedDeficit() {
        const kp = hostEl('.keypad');
        if (!kp) return 0;
        return Math.max(0, kp.scrollHeight - kp.clientHeight);
    }

    // Natural (content) height of the card with its fixed height lifted -
    // the same trick layoutDeficit() uses on phones: ask scrollHeight while
    // height:auto is forced inline, then hand the box back to CSS.
    function measureNaturalH(calc) {
        calc.style.height = 'auto';
        const h = calc.scrollHeight;
        calc.style.height = '';
        return h;
    }

    // SIZE THE FIXED CARD, FLOW THE SPACING, ZOOM - never reshape.
    //
    // MODEL B: the chosen LCD shape stays exactly right (the glass draws at
    // its own ratio on every device), and whatever height that leaves over
    // inside the fixed 1:2 card flows into KEY SPACING (--btn-pad): a flat
    // 14:5 glass buys roomier keys for the mouse; a tall 13:10 takes spacing
    // back down toward KEY_MIN_PAD at worst. Measured across every detent at
    // 350 wide the pad lands between ~9.5 and ~17.5 - inside the clamps, so
    // all three of {card size, glass shape, key comfort} hold at once and
    // the shape preference stays meaningful on desktop too.
    function desktopFit(calc, visible) {
        const rootStyle = hostRoot().style;
        const cardW = CARD_IDEAL_W, cardH = CARD_IDEAL_W * CARD_ASPECT_HW;
        // Zoom must be at rest while measuring, or the rect describes a
        // scaled device (same rule the retired solve obeyed).
        rootStyle.setProperty('--dev-zoom', '1');
        rootStyle.setProperty('--frame-w', cardW + 'px');
        rootStyle.setProperty('--frame-h', cardH + 'px');
        applyLcdStep();

        // MODEL B: resting spacing first, then flow whatever height the chosen
        // glass shape leaves over inside the fixed 1:2 card into key spacing.
        // Nine rows absorb it; each row's height moves 2x the pad change (top +
        // bottom), hence /(2 * KEY_ROWS_N).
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
    // The prose scrolls the PAGE - it no longer has a scroll container of its
    // own (that gave the tab two bars and a scrollbar in the middle of the page;
    // see THE LANDING PAGE in styles.css). One thing still needs to be measured:
    // CSS cannot tell whether there is anything to scroll, because that depends
    // on how long the copy is rather than on the viewport, and no media query
    // reads content. So this class does exactly one job - stop centring the row
    // when it would centre a box taller than the window, which pushes its TOP
    // out of reach where scrolling cannot fetch it back.
    //
    // The TAB owns #landing (it is one of the three things that never travel into
    // a pop-out), so this reads `document` deliberately, like buildLanding does.
    // offsetHeight is content-driven and unaffected by the centring this very
    // class switches, which is what keeps the test from oscillating.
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

        // Which layout are we actually in? Ask the computed style instead of
        // trusting the class: the two-column rules need html.wide AND the media
        // query, and .calculator only computes to grid when both hold. That makes
        // this function correct whatever the two decisions do on their own.
        const wide = window.getComputedStyle &&
                     getComputedStyle(calc).display === 'grid';
        // Padding edges a --btn-pad change moves: one column = 9 rows x 2 sides;
        // two columns = the number pad's 5 rows x 2, since the blocks sit side by
        // side and overlap vertically.
        const units = wide ? 10 : 18;
        const basePad = wide ? KEY_BASE_PAD_WIDE : KEY_BASE_PAD;
        // Publish the ratio, then let ONE call derive everything from it. lcdLayout()
        // takes width and returns the whole interior - panel, paddings, lamp strip,
        // entry box, row pitch, both fonts - so there is nothing left for this function
        // to measure, and no way for a window height and a row height to disagree.
        rootStyle.setProperty('--lcd-ratio', lcdRatio().toFixed(3));
        applyLcdStep();
        rootStyle.setProperty('--btn-pad', basePad + 'px');
        // Which deficit? The wide bed's keys are still content-sized, so the
        // height-lift measurement is the honest one there. The phone's bed is
        // fr tracks over a fixed floor - measured in place instead (see
        // layoutDeficit/bedDeficit above), because a phone's row height is the
        // bed's, never a label's.
        let deficit = wide ? layoutDeficit(calc) : bedDeficit();

        if (rootEl.classList.contains('desktop')) {
            // THE FIXED CARD. Size, flow the key spacing into it (Model B),
            // zoom to fit - all of it in one derived pass. The generic
            // pad-flattening loop below is the phone's answer to a viewport
            // that constrains height; the framed desktop has neither, so it
            // returns here and --btn-pad stays owned by desktopFit alone.
            desktopFit(calc,
                parseFloat(rootStyle.getPropertyValue('--app-height'))
                || hostWindow().innerHeight);
            return;
        }

        if (deficit <= 0) return;                     // everything already fits

        if (!wide) {
            // The phone bed: row height is the bed's business (1fr over the
            // 26px floor), so flattening --btn-pad cannot buy anything back -
            // the loop would just reflow four times to the same numbers. A bed
            // too short for nine readable rows scrolls; nothing else can help.
            rootEl.classList.add('needs-scroll');
            return;
        }

        // 1. THE GLASS NEVER GIVES ANYTHING BACK. Yielding pixels to the keys
        //    pins row pitch at one value on every device: the window shrinks by
        //    exactly whatever the keys lack, so width stops being the only input
        //    and pinch loses its effect. With the panel locked to width/ratio
        //    there is nothing to trade - a short
        //    viewport flattens keys (step 2) and, only if that is not enough, scrolls
        //    (step 3). The ratio and the line count stay true at every window size.

        // 3. then flatten the keys, re-measuring after each pass. The first pass
        //    uses the row-count estimate; a couple of confirming passes mean the
        //    two-column layout converges however its slack is distributed (which
        //    column binds, how much the display gave back) without hard-coding
        //    any of that.
        let pad = basePad;
        for (let i = 0; i < 4 && deficit > 1; i++) {
            const room = pad - KEY_MIN_PAD;
            if (room <= 0.05) break;                  // keys already as flat as allowed
            const step = Math.min(room, Math.max(0.25, deficit / units));
            pad = Math.round((pad - step) * 100) / 100;
            rootStyle.setProperty('--btn-pad', pad + 'px');
            deficit = layoutDeficit(calc);
        }

        // 4. still not enough? Then let the page scroll rather than bury the
        //    bottom rows behind the curved corners.
        if (deficit > 1) rootEl.classList.add('needs-scroll');

    }

    // PREFS BEFORE THE FIRST PAINT. This early fit reads the glass shapes, so
    // loading prefs up here means the first layout arrives at the user's real
    // shapes instead of defaults plus a reflow. It also keeps the ordering rule
    // that loadPrefs() precedes anything that could savePrefs() - see the
    // prefsLoaded gate. (Landscape shape validation is pure data now, done in
    // clampPrefs at load: nothing about layout writes prefs anymore.)
    loadPrefs();

    // Fit immediately (script is at the end of <body>) and then follow the viewport.
    fitToViewport();

    // resize covers Chrome; visualViewport events cover Firefox/Safari. Both are
    // cheap because fitToViewport() returns early when nothing has changed, so no
    // debouncing is needed and the reflow tracks the toolbar animation itself.
    // Which window's size just changed? Both are bound (the pop-out gets the
    // same listener when it opens), so a resize of the tab while the calculator
    // lives in the pop-out must be ignored - and vice versa - because
    // fitToViewport() measures, and lays out for, whichever host is active.
    // `this` is the window that fired: no event plumbing needed.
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
    // Pinch-to-zoom on the LCD: changes font size / line count (see LCD_STEPS).
    // The browser's own pinch is disabled via the viewport meta and touch-action,
    // so a two-finger gesture over the display reaches us whole. Spread = more
    // lines (smaller type); pinch in = fewer, larger lines. Snaps to detents.
    function attachLcdPinch() {
        const el = hostEl('.screen-container');
        if (!el) return;
        let startDist = 0, startStep = lcdStep, active = false;

        const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX,
                                       t[0].clientY - t[1].clientY);

        el.addEventListener('touchstart', (e) => {
            // Menu and the welcome card both own the glass: no zoom there.
            if (menuOpen || welcomeShowing) return;
            if (e.touches.length === 2) {
                active = true;
                startDist = dist(e.touches);
                startStep = lcdStep;
                e.preventDefault();
            }
        }, { passive: false });

        el.addEventListener('touchmove', (e) => {
            if (!active || menuOpen || welcomeShowing || e.touches.length < 2) return;
            e.preventDefault();
            const ratio = dist(e.touches) / (startDist || 1);
            // Spread fingers = zoom IN = bigger type = LOWER step index, so the
            // accumulated scale is SUBTRACTED. Detents are ~1.18x apart; the
            // clamp to the ends of the table lives in setLcdStep().
            setLcdStep(Math.round(startStep - Math.log(ratio) / Math.log(1.18)));
        }, { passive: false });

        const end = () => { active = false; };
        el.addEventListener('touchend', end);
        el.addEventListener('touchcancel', end);
    }
    attachLcdPinch();

    // Committing a zoom step: THE one path every zoom gesture takes, pinch or
    // wheel. It owns the clamp, the write-through to prefs, the re-arbitration
    // of the layout, and the notice - so two entry points can never drift into
    // two behaviors (the DEC/MIX/FRA handoff bug is exactly what drift looks
    // like). Returns true when the detent actually moved.
    function setLcdStep(target) {
        target = Math.max(0, Math.min(LCD_STEPS.length - 1, target));
        if (target === lcdStep) return false;
        lcdStep = target;
        // Write-through: with 'remember zoom' on, the detent IS the
        // stackLines pref - one stored number, one truth. The editor, the
        // finger, and now the wheel always agree.
        if (prefs.rememberZoom) {
            prefs.stackLines = LCD_STEPS[target].lines;
            savePrefs();
        }
        // The window height is fixed, so a zoom cannot change it - but the
        // type size does change how tall the entry line wants to be, so
        // re-run the whole arbitration. fitToViewport() short-circuits when
        // its viewport key is unchanged (it is: only the type moved), so drop
        // the cached key first or nothing re-measures.
        lastLayoutKey = '';
        fitToViewport();
        showToast('LCD: ' + lcdActual.lines + ' lines' +
                  (lcdActual.lines === lcdActual.wantLines ? ''
                                                           : ' (max that fits)'), 1200);
        return true;
    }

    // ------------------------------------------------------------------
    // Ctrl+wheel over the glass: the desktop twin of pinch. A plain wheel is
    // left entirely alone - .stack-display's own overflow-y:auto + scroll-snap
    // IS the history scroller, and it keeps every event it never had to share.
    // Only ctrl-modified events are claimed here, and those are precisely the
    // ones the browser would otherwise spend on PAGE zoom: preventDefault
    // repoints that gesture at the machine instead of the tab. Keyboard zoom
    // (Ctrl+= / Ctrl+-) is deliberately untouched - browser chrome territory -
    // and if any engine ever refused this interception, Menu > Preferences >
    // Stack lines remains the door.
    //
    // Why ctrl+wheel specifically: every desktop engine already delivers a
    // precision-touchpad pinch as ctrl+wheel with fine continuous deltas, so
    // one listener covers mouse-wheel-plus-ctrl AND trackpad pinch - the same
    // gesture mobile makes, arriving through desktop plumbing.
    function attachLcdWheel() {
        const el = hostEl('.screen-container');
        if (!el) return;

        // Deltas accumulate in normalized pixels and one NOTCH buys one
        // detent: a mouse click is ~100-120px (Chrome reports 100 device px,
        // Firefox 3 lines x ~40), while trackpad pinches arrive as many small
        // events that add up between themselves. The idle timer is the gesture
        // boundary - a carry from a pinch stopped two minutes ago must never
        // fire a step nobody made.
        let acc = 0, idle = null;
        const NOTCH = 120, IDLE_MS = 250;

        el.addEventListener('wheel', (e) => {
            // Plain wheel scrolls history; the menu pans; the welcome card
            // does neither - it is a notice, and notices are not zoomed.
            // (Declining here is safe from page zoom: attachGestureRejection()
            // has already swallowed every ctrl+wheel at document level.)
            if (!e.ctrlKey || menuOpen || welcomeShowing) return;
            e.preventDefault();                   // browser: this glass is ours, not the tab's
            const px = e.deltaY * (e.deltaMode === 1 ? 40
                                 : e.deltaMode === 2 ? (el.clientHeight || 300)
                                                     : 1);
            if (px === 0) return;
            // A reversal starts a fresh count rather than arguing with the carry.
            if (Math.sign(px) !== Math.sign(acc)) acc = 0;
            acc += px;
            clearTimeout(idle);
            idle = setTimeout(() => { acc = 0; }, IDLE_MS);
            while (Math.abs(acc) >= NOTCH) {
                // Scroll UP = zoom IN = bigger type = FEWER lines: the same
                // direction pinch-out takes, and the map-viewer idiom users
                // already own. A refused step means the clamp; drain the carry
                // so a burst at the end of the table cannot bank up and fire
                // late when the user reverses.
                const dir = Math.sign(acc);
                acc -= dir * NOTCH;
                if (!setLcdStep(lcdStep + dir)) { acc = 0; break; }
            }
        }, { passive: false });
    }
    attachLcdWheel();

    // ------------------------------------------------------------------
    // Gesture rejection: this machine is a fixed-size device, so the
    // BROWSER zooming its own page is always wrong - it breaks the fit
    // solve, gutters the panel in white, and mid-number looks like a bug
    // in the calculator. Where our own zoom doesn't spend a gesture, the
    // gesture dies instead. Two leak paths, both closed at document level:
    //
    //   1. Ctrl+wheel / trackpad pinch (desktop). The viewport meta binds
    //      mobile browsers only - desktop ignores it entirely - so any
    //      ctrl-modified wheel our glass handler declines (menu open, the
    //      welcome card up, or landing on the keypad/margins where no
    //      listener sits at all) would otherwise zoom the tab. Claim them
    //      ALL here and swallow. preventDefault() cancels only the browser
    //      default, never propagation: attachLcdWheel()'s own listener
    //      still receives the event and spends it on stack lines whenever
    //      the stack is actually visible, so zoom-in-the-stack and
    //      rejection-elsewhere can never disagree. Keyboard zoom
    //      (Ctrl+= / Ctrl+-) stays browser chrome territory, as before.
    //   2. Two-finger touch while Menu or the welcome card owns the glass.
    //      The menu relaxes touch-action to pan-y for its own scrolling,
    //      and engines treat that opening differently enough that a pinch
    //      can leak; swallow multi-touch gestures outright in those two
    //      states. One-finger menu pan is untouched, and normal-mode LCD
    //      pinch is untouched too - attachLcdPinch claims and prevents it
    //      itself before this guard would ever matter.
    //
    // Both guards are capture-phase with passive:false: a passive listener
    // cannot preventDefault at all, and capture puts the veto ahead of any
    // scroll container that might otherwise consume (or be confused by)
    // the event.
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
        linesShown: hostAll('#stack .stack-item').length
    });

    // ------------------------------------------------------------------
    // Full screen: the standard, documented way in.
    //
    // STATUS: dormant by design - no #fsBtn exists in the keypad any more (row 9
    // uses a spacer), so nothing calls this interactively. Kept complete and
    // wired: re-adding the button markup restores the feature exactly, including
    // the html.api-fs safe-area handling for the under-cutout fullscreen case.
    //
    // Scrolling hard enough to make Chrome tuck its toolbar away was never a
    // spec'd behaviour (it is a browser UX heuristic, and it keeps changing).
    // The supported equivalents are:
    //   1. Fullscreen API - documentElement.requestFullscreen({navigationUI:
    //      'hide'}) from a user gesture; exits via Esc / system back.
    //      Not available on iOS (WebKit has no element fullscreen for pages),
    //      so that case is reported instead of silently doing nothing.
    //   2. Manifest display mode - install the page (Add to Home Screen /
    //      Install app) with "display": "standalone" or "fullscreen"; then the
    //      browser chrome is gone from launch, permanently. iOS does this via
    //      apple-mobile-web-app-capable, already set in <head>.
    //   3. Window Controls Overlay - the manifest's display_override leads with
    //      "window-controls-overlay" (desktop). Collapsed, the window has no
    //      frame at all: the page owns every pixel and only the native caption
    //      buttons float over the top-right; our own #wco-titlebar fills the
    //      band beside them. Expanded, Chrome draws its header again and the
    //      overlay goes dormant. The mode reports itself as 'window-
    //      controls-overlay' - NOT standalone - so every check below lists it
    //      alongside the others; miss it and a WCO install reads as a plain
    //      browser tab (desktop card, chrome guards, install chip).
    //      BUT the media query only answers at window creation: toggling the
    //      chevron while running may not re-fire it (Chrome/Linux, measured),
    //      so runtime truth is wcoActive() below - the query OR the WICG API's
    //      visible flag - and geometrychange drives the relayout.
    // All are detected by (display-mode: ...) media queries / the Fullscreen
    // API state, and all funnel into fitToViewport() so layout follows.
    const fsBtn = hostId('fsBtn');

    function mm(q) { return window.matchMedia ? window.matchMedia(q).matches : false; }

    // Is the Window Controls Overlay ACTIVE right now? Two authorities, and on
    // at least one shipping platform only the second one answers promptly:
    //   * the display-mode media query - authoritative when the window is
    //     CREATED collapsed (a WCO launch matches it from frame zero), but
    //     measured on Chrome/Linux: toggling the header chevron while running
    //     leaves it stuck reporting 'standalone', which is how a6af168 ended up
    //     with no strip under the floating buttons, and its revert lost a
    //     working feature over it;
    //   * navigator.windowControlsOverlay.visible - the WICG API built for
    //     exactly this question, whose geometrychange event fires when the user
    //     works the chevron. Read live here; the listener below re-runs the
    //     layout pass every time it moves.
    // Either true means: caption buttons float over our content, so our own
    // title bar is shown and reserves its band. Both false - expanded header,
    // browser tab, phone - means Chrome draws its own title bar and ours
    // stands down. One title bar at all times, never two.
    function wcoActive() {
        if (mm('(display-mode: window-controls-overlay)')) return true;
        const api = navigator.windowControlsOverlay;
        return !!(api && api.visible);
    }

    // True when the browser has already handed us its whole window.
    // 'window-controls-overlay' must be listed here: it is a display mode of
    // its own, and a desktop WCO install matches NOTHING else (the manifest's
    // fallbacks only apply on engines that refuse WCO).
    function isImmersive() {
        // pipOpen() first: the pop-out is an app-style window with no browser
        // chrome to answer for, so it takes the installed app's layout rules -
        // full-bleed, no landing page, landscape bed by aspect ratio. That is
        // the whole point of the feature ('an app window without installing'),
        // and it means the pop-out needs no layout rules of its own: 350x700
        // arrives as the portrait column, 700x350 as the landscape bed, and a
        // user-resized or browser-clamped window is just another size to fill.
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
        // Installed app mode: the browser already owns full screen, so the toggle
        // has nothing useful to do -> hidden via html.app-mode (cell kept, so the
        // keypad grid does not shift). In a browser tab it stays as Full / Exit.
        hostRoot().classList.toggle('app-mode', runningInstalled() && !apiFS);
        // The Fullscreen-API state draws under the cutout (unlike installed
        // standalone) and gets its own safe-area rules via .api-fs.
        hostRoot().classList.toggle('api-fs', apiFS);
        // Window Controls Overlay: reveal #wco-titlebar (drag strip + wordmark,
        // see the WCO block in styles.css) and let --titlebar-h cost the device
        // its top band - but only while the overlay is ACTIVE (wcoActive():
        // media query OR the API's visible flag, since the chevron may not
        // re-fire display-mode). Expanded header / no overlay -> Chrome owns
        // the title bar and ours hides; that pairing is what keeps this from
        // being either a double title bar or buttons painted over the glass.
        // Runs here because every display-mode change funnels through this
        // function (onDm below, and the geometrychange listener after it).
        hostRoot().classList.toggle('wco', wcoActive());
        if (!fsBtn) return;
        fsBtn.setAttribute('aria-pressed', apiFS ? 'true' : 'false');
        fsBtn.textContent = apiFS ? 'Exit' : 'Full';
    }

    // Diagnostics: long-press (or right-click) the *display window* to see what
    // the app detected about safe areas and layout. Gated behind DEBUG because it
    // is a development aid, not a user feature - and, importantly, when off we do
    // NOT attach any pointer/contextmenu handler here at all, so long-press falls
    // through to Android's native text-selection (copying a result) untouched.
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
        // Only swallow the context menu in debug mode, so a right-click gives the
        // readout; with DEBUG off this line never runs and selection is unaffected.
        diagTarget.addEventListener('contextmenu', (e) => { e.preventDefault(); reportMode(); });
    }

    function toggleFullscreen() {
        // The spec forbids entering fullscreen from a document-PiP window, so
        // the request would reject with an error the user cannot interpret.
        // Say what is true instead: it is already the app window.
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
            // iOS / WebKit: no element fullscreen for documents. Point at the
            // supported route instead of failing quietly (this page already sets
            // apple-mobile-web-app-capable, so Add to Home Screen = real
            // full-screen launch).
            showToast(isImmersive()
                        ? 'Already full screen (installed app).'
                        : 'No full-screen API here - use "Add to Home Screen" to launch it full screen.');
            return;
        }
        if (document.fullscreenEnabled === false) {
            showToast('Full screen is blocked for this page (permissions policy).');
            return;
        }

        // navigationUI:'hide' asks the UA to drop its own bars; engines that do
        // not know the option still accept the plain call.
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
        // One query covering every mode, so a single listener catches entering
        // *and* leaving installed-app display modes.
        const onDm = () => { syncFsButton(); fitToViewport(); };
        dmQuery.addEventListener ? dmQuery.addEventListener('change', onDm)
                                 : dmQuery.addListener(onDm);   // older Safari
    }
    // The chevron's other half: Chrome/Linux was measured to toggle the
    // overlay WITHOUT re-firing display-mode, so the media query alone leaves
    // .wco latched from launch (double title bar on expand, no reserve on
    // collapse). geometrychange is the event that DOES fire for that toggle -
    // it also covers restore/maximise moving the caption buttons. Fires often
    // during resizes; both handlers are memoised cheap ones (fitToViewport
    // keys on the viewport box and bails when nothing moved).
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
    // content is this page's own DOM. For a calculator that is close to ideal:
    // it is the installed-app experience (no address bar, no tab to lose it in,
    // keyboard works, stays on top) reached from a link, with no install step,
    // no disk footprint and nothing to update. Which is the goal this feature
    // is judged against - so the requirement it has to meet is that moving the
    // calculator out feels like *nothing happened except that it moved*:
    //
    //   * the live node moves, it is not copied - one stack, one mode set, no
    //     synchronisation and therefore no way for two windows to disagree;
    //   * the page's calculator disappears while it is out and returns intact
    //     when the pop-out closes, including whatever was on the display;
    //   * the pop-out behaves like the installed app: full-bleed, no landing
    //     page, landscape bed by aspect ratio (isImmersive() covers it), so it
    //     needs no layout rules of its own and a user-resized window is simply
    //     another size to fill.
    //
    // Sizing: per spec the requested width/height are the pop-out's VIEWPORT,
    // so the browser's title bar sits outside them and 350x700 means 700px of
    // calculator (the chrome is extra, not carved out). The number is a request
    // the browser may clamp, and the user may resize it afterwards, so nothing
    // here trusts it - the layout measures the window it actually got.
    //
    // Support: Chromium desktops (Chrome/Edge 116+) AND Firefox desktop - an
    // earlier note here claimed Firefox lacked the API, which was wrong: the
    // probe ran over plain http on a non-localhost host, and Document PiP is
    // secure-context-only. Firefox 160 on localhost has it, and the whole
    // pop-out suite runs against that real implementation. Safari does not
    // have it. Hence feature detection plus a hidden affordance: unsupported
    // browsers see the Install CTA instead, their route to the same outcome.
    // Only one pop-out may exist at a time, and fullscreen is blocked inside
    // it (see toggleFullscreen's guard).
    // ==================================================================

    // Two shapes, both the app's own proportions: the portrait device and the
    // landscape bed, at the same area so neither is a shrunken version of the
    // other. Title bar excluded by design - see the sizing note above.
    const PIP_SHAPES = { portrait: [350, 700], landscape: [700, 350] };

    // Inline `onclick="..."` attributes compile against the GLOBAL SCOPE OF THE
    // WINDOW THAT OWNS THE ELEMENT, so every function an attribute can name must
    // exist in the pop-out too. A hand-maintained list is exactly the wrong tool
    // here and shipped that bug once: index.html's static handlers are only the
    // start - paintKey()/updateButtonStates() REWRITE attributes at runtime with
    // another ~50 names (menuOk, closeMenu, handleSsto, handleAllClear,
    // menuMove(-1)...), so a list keyed on the markup silently broke every
    // repainted key in the pop-out while every keypad test still passed.
    //
    // So: publish by construction. This is a classic script, so every top-level
    // `function` declaration IS an own property of window; the pop-out's natives
    // live on its Window PROTOTYPE, so `name in win` cheaply separates 'browser'
    // from 'ours' - no iframe reference realm, works offline and on file://.
    // Anything written function-declaration style reaches the pop-out the moment
    // it is written, with no list to update. (A handler declared `const NAME =
    // =>` would NOT be an own property and would silently miss; tools/
    // popup_globals_test.mjs enforces the convention for every name any handler
    // string can reach.)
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
        // Reuse is not merely a focus: per spec the browser REMEMBERS the
        // window's geometry across close/reopen, so a pop-out the user dragged
        // to landscape would answer tomorrow's 'Pop out portrait' click with a
        // landscape window - the button label becoming a lie. Resize it back to
        // what this button names, then focus.
        if (pipOpen()) {
            sizePopoutWindow(pipWin, size[0], size[1]);
            pipWin.focus();
            // Chrome honours that resize; Firefox throws NotAllowedError for
            // ANY scripted resize of a PiP window (measured: self and opener
            // side alike), where the remembered geometry simply wins. Do not
            // let the click pass for a success it was not: if the viewport is
            // still wrong a beat later, say so - in the pop-out itself, since
            // that is where the toast lives while the device travels.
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
            // The default adds a "back to tab" button that closes the pop-out
            // and focuses the tab. There is nothing to go back TO - the tab is
            // just a page with this calculator on it - so the control would be
            // an unexplained way to lose the window. Close lives on the window.
            disallowReturnToOpener: true,
            // Opt OUT of remembered geometry (the default remembers the last
            // user-set size/position across close and reopen). Geometry memory
            // is keyed browser-internally - nothing in requestWindow identifies
            // a window to us - so this flag, not any identifier we could vary,
            // is the lever that keeps 'Pop out portrait' meaning 350x700 after
            // the user dragged yesterday's window somewhere else. Per MDN the
            // window then opens at the geometry THIS call asked for. The
            // reuse-while-open path cannot use this flag (no new window is
            // created) and relies on resizeTo instead, with the toast below
            // where that is refused.
            preferInitialWindowPlacement: true,
        }).then((win) => openPopoutWindow(win, size)).catch((err) => {
            showToast('Could not open the pop-out window: ' + err.name);
        });
    }

    // Chrome thickness (outer minus inner), measured ONCE at the first open of
    // the session: that is the moment requestWindow's width/height were honoured
    // exactly, so outer-minus-inner is title bar + borders. resizeTo() sizes the
    // OUTER window, so hitting a requested VIEWPORT needs that delta added -
    // and unlike the original request, it overrides remembered geometry. If the
    // first open was clamped by the browser the estimate inherits the clamp;
    // worst case the window is slightly off rather than wrong-shaped.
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

        // 1. Styles first, and by reference rather than by duplication: the
        // same stylesheet links, so there is one source of truth for how a key
        // looks. (Custom properties and .phone/.immersive classes are written
        // to this document's root from here on - see hostRoot().)
        document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
            doc.head.appendChild(node.cloneNode(true));
        });
        doc.title = 'PocketRPN';

        // 2. The globals inline handlers need, re-published in this scope.
        publishAppGlobals(win);

        // 3. Move the device. appendChild detaches from the tab automatically;
        // remembering parent + nextSibling is what makes the trip reversible.
        popupRestore = [];
        for (const sel of POPUP_NODES) {
            const node = document.querySelector(sel);
            if (!node) continue;
            popupRestore.push({ node, parent: node.parentNode, next: node.nextSibling });
            doc.body.appendChild(node);
        }
        doc.body.classList.add('pip-body');

        // 3b. Shape the window to what the button promised, while its inner
        // sizes still equal the request and nothing has resized it yet.
        sizePopoutWindow(win, size[0], size[1]);

        // 4. Input and measurement follow the node, then the tab is told (and
        // re-laid out) so the page it left behind reads correctly.
        releaseAllPresses();           // any press still down belongs to a
        bindHost(doc, win, true);      // window about to stop being the host
        win.addEventListener('pagehide', closePopout, { once: true });
        document.documentElement.classList.add('popped-out');
        syncPopoutUI();
        // The machine's own root state (Menu open / armed register pick)
        // follows it across, and the tab is left honest; then re-derive the
        // window-shaped classes against THIS window before any measuring.
        syncHostRootState(document.documentElement);
        syncFsButton();
        syncDeviceScale();
        fitToViewport();
        // A cloned <link> loads ASYNCHRONOUSLY, so the two fits above may have
        // measured an unstyled document: .calculator as a plain block with its
        // grid rules not applied yet, and every measurement taken from it wrong.
        // Reported as a landscape pop-out whose LCD ran tall and squeezed the
        // keys out of frame, while closing and reopening was fine - because by
        // then the CSS is cached and applied before the first measurement. And
        // nothing else ever re-fits: a stylesheet finishing is not a resize.
        // So wait for the links and measure again; fitToViewport() is pure
        // re-derivation, so running it twice costs nothing when styles were
        // already ready (the common case once the sheet is in cache).
        whenStyled(doc, () => {
            if (!pipOpen() || hostDoc() !== doc) return;   // closed, or moved on
            // Invalidate before re-fitting. fitToViewport() early-returns when
            // its layout key is unchanged, and the key is built from window size
            // alone - which did NOT change while the sheet loaded, only the
            // STYLES did. Without this the unstyled measurement stays published:
            // glassW() reads .screen-container's offsetWidth, which before CSS
            // applies is the whole window (700), so panelH came out 700/2.41 =
            // 285 instead of 344/2.41 = 143 - a glass filling 81% of a landscape
            // pop-out and pushing five keys below the fold. Reported as 'the LCD
            // gets very tall, closing and reopening fixes it': reopen worked only
            // because something cleared the key in between. Measured both ways;
            // a bare fitToViewport() here changed nothing at all.
            lastLayoutKey = '';
            syncDeviceScale();
            fitToViewport();
        });
        win.focus();
    }

    // Run cb once the document's stylesheets are all applied. A link whose
    // .sheet is non-null has loaded (its rules are in the CSSOM); an error
    // counts as settled too, because 'styled or not' must never leave layout
    // unmeasured while waiting on a sheet that is never coming. With nothing
    // pending this still defers one frame, so the node move and class writes
    // have landed before anything gets measured.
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
        // The X button tears down bottom-up: the window dies, pagehide runs
        // this with an event. The tab's Close button is the opener acting on
        // its own initiative: no event, and the WINDOW must go too - the
        // opener cannot rely on anything else closing it, and leaving it up
        // strands an empty shell the user has to clean up by hand (reported).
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
        // The cached layout key belongs to the window we just left: it records
        // that window's size, and if the tab happens to arbitrate to the same
        // numbers the fit below would short-circuit and keep glass/row figures
        // derived from the pop-out. The host changed, so the key is meaningless.
        lastLayoutKey = '';
        fitToViewport();                     // the tab has its calculator back
        if (!selfClosing) {
            // Safe against the very teardown we just ran through: the
            // pagehide listener was removed above, so win.close()'s own
            // pagehide finds no one left to run.
            try { win.close(); } catch (e) { /* already gone */ }
        }
    }

    // The CTA row reflects whether a pop-out is out: shape buttons in, close
    // button when it is. Class-driven so the swap is one CSS rule, and a
    // browser without the API never sees any of it (html.can-pip).
    function syncPopoutUI() {
        const root = document.documentElement;
        if (pipSupported()) root.classList.add('can-pip');
        root.classList.toggle('pip-open', pipOpen());
    }

    // Installation (PWA). Three surfaces cooperate, and each shows at most:
    //   * the landing CTA - framed desktop tab only (CSS hides the chip there);
    //   * the floating chip - phone/tablet browser tabs, where nothing else
    //     advertises install;
    //   * a guidance toast - when a CTA is clicked but this platform/browser
    //     cannot prompt (installHowTo names the way around for THIS platform).
    // Two supported routes, both handled:
    //   * Chrome / Edge / Samsung Internet / Firefox Android: the browser fires
    //     'beforeinstallprompt' once the manifest + service worker check out; we
    //     stash the event and offer our own chip, then call prompt(). (If you
    //     prefer the browser's built-in address-bar button, that still appears on
    //     its own - this chip is additive.)
    //   * iOS / iPadOS Safari: no install event exists. "Share > Add to Home
    //     Screen" works off apple-touch-icon + apple-mobile-web-app-capable; we
    //     detect the browser and show those words instead of a dead button.
    // Already-installed runs (display-mode: standalone/fullscreen/
    // window-controls-overlay or navigator.standalone) never get the chip, and
    // isImmersive() already covers their layout.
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

    // Character shortcuts, one map per modifier face. The index is computed
    // exactly as updateButtonStates() computes it (1 = Normal, 2 = Inv,
    // 3 = Fn, 4 = Fn+Inv), because a shortcut means "press the key whose cap
    // shows this character RIGHT NOW": every entry fires the same handler the
    // painted face carries, and where a face falls back to a plainer one (the
    // null chain in the spec) the map follows it - 'd' with Inv latched runs
    // dup, because dup is still what that key says.
    //
    // The maps are DERIVED from the keypad spec (keypad.js), not hand-written
    // against it: each key's kbd table names the character it answers to per
    // face, and the handler is read from that face's own entry - through the
    // same fallback chain the painter uses - so a shortcut and the cap can
    // never disagree. (The hand-written maps this replaced had one such
    // disagreement: 'x' under Fn+Inv fired handleExponent(false) while the
    // EE- key it stands in for fires handleExponent(true).)
    //
    // Matching is an exact hit on event.key, so 's' and 'S' are simply two
    // different shortcuts. Shift itself belongs to the OS and the browser:
    // the app never inspects it (the old "Shift = Inv" convention is gone -
    // latching is done by I and F, on screen or in hardware). The layout
    // follows from that: lowercase for the math keys, capitals for the
    // machine keys (C S P M X A I F), one character per key across all four
    // faces where the family runs that way (s = sin/asin/sinh/asinh,
    // q = sqrt/x-squared/cbrt/x-cubed), and capitals for the rarely-tapped
    // twin of a shared idea (x types EE, X toggles Sci/Eng).
    //
    // Each entry is { f: handler, b: selector }: the handler dispatch fires,
    // the selector tells paintKbdHints() which key wears this character. The
    // orange operator keys carry no selector - they dispatch, and stay clean
    // while everything else earns its mark; the digits were never bound at
    // all (structural keys, handled outside the table below).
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
                maps[s][ch] = { f: new Function(src), b: kbdSelectorFor(k) };
            }
        }
        return maps;
    })();
    // The keys that mean the same thing everywhere but wear no cap of their
    // own: '?' toggles the hint display itself. Bound in every face and in
    // no map of its own, because it wears no cap - the mark it controls is
    // every OTHER mark. Shift+/ on the US layout, so it arrives as the exact
    // single character '?' and the ordinary exact-match lookup claims it; no
    // modifier logic anywhere. Everything else - digits, the orange
    // operators, P M I F - is derived from the spec above.
    const kbdCommon = {
        '?': { f: toggleKbdHints, b: null },
    };

    // The '?' shortcut: the on/off twin of Menu > Preferences > Key shortcuts.
    // Commits exactly like that toggle does - same setter, same paint path,
    // same persistence - so the pref, the menu row, and the keys on screen can
    // never disagree about what is showing.
    function toggleKbdHints() {
        prefs.kbdHints = !prefs.kbdHints;
        applyPrefs();      // repaints the marks under the new setting
        savePrefs();
    }

    // Paint this face's shortcut characters onto the keys that carry them -
    // Menu > Preferences > Key shortcuts. Two marks, one message:
    //
    //   UNDERLINE - when the shortcut letter is IN the label with the same
    //   case (the d of dup, the n of sin, the S of SCLR), the mark sits on its
    //   own letter at full label size and in the label's own ink. A capital
    //   underline on SCLR teaches what a corner chip never could - that this
    //   one needs Shift.
    //
    //   CORNER MARK - where no same-case letter exists (q on sqrt, ^ on xʸ,
    //   G on Γ(x), markup faces like Deg/Rad), the character rides the upper-
    //   right corner instead. Also full-ink: a hint is never allowed to be
    //   harder to read than the thing it annotates.
    //
    // Strict case, always: 'A' does not underline the 'a' of "Rad" - promising
    // a lowercase key for a capital shortcut would be a lie about the hardware.
    //
    // The marks come from kbdMaps itself (the button each entry names), so a
    // hint can never claim a character its key does not answer to, and they
    // follow the painted face: with Fn latched, the ln cap reads Γ(x) and
    // takes the corner G. Underlines are rewritten from scratch on every pass
    // (unwrap first), because faces repaint through setLabel() at any moment
    // and a stale span must never outlive its label.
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
        for (const src of [face, kbdCommon]) {
            for (const ch of Object.keys(src)) {
                const sel = src[ch].b;
                if (!sel) continue;               // dispatches, stays unhinted
                const b = hostEl(sel);
                if (!b) continue;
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
            if (key === '.' && stoMode !== 'rcl') {
                event.preventDefault();
                armSto(stoMode === 'sto' ? 'clr' : 'sto');
                return;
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
            const face = kbdMaps[1 + (invMode ? 1 : 0) + (fnMode ? 2 : 0)];
            const act = face[key] || kbdCommon[key];
            if (act) { event.preventDefault(); act.f(); return; }
        }
        // Structural keys - mode-independent, deliberately outside the table.
        if (key !== ' ' && !isNaN(key)) appendNum(key);
        if (key === '.') appendNum('.');

        if (key === 'Enter') {
	    event.preventDefault();
	    handleEnter();
	}
        // Use the button's handler: it honours the cursor position (the old inline
        // slice(0,-1) always deleted the last character and could drive the cursor
        // negative), and it keeps 'e+' / 'e-' atomic.
        if (key === 'Backspace') handleBackspace();
        // Through cursorKey, not moveCursor: an Fn armed on screen retargets
        // these keys too, and the two paths must never disagree. Under Fn the
        // arrows ARE FRA/MIX exactly as printed, because cursorKey() reads the
        // live modifier state.
        if (key === 'ArrowLeft') cursorKey(-1);
        if (key === 'ArrowRight') cursorKey(1);
    });

    // Cursor keys repeat while held. Selected by handler rather than by id or
    // position so relabelling or moving the caps cannot silently unhook repeat
    // while the keys still look like they work.
    hostAll('.keypad [data-func="curL"], .keypad [data-func="curR"]').forEach((btn) => {
        const dir = btn.dataset.func === 'curR' ? 1 : -1;
        // Cursor motion repeats while held (the classic); the Fn face does
        // not - see the canRepeat gate and the mode-ring strobe it prevents.
        // Repeat is off while the menu is open for the same reason it is off on
        // the Fn face: holding the key would flick a description open and shut
        // many times a second. One press, one deliberate action.
        attachAutoRepeat(btn, () => cursorKey(dir), () => !fnMode && !menuOpen);
    });

    // Initialize: prefs were loaded above the first fitToViewport() - they gate
    // the layout AND every write the layout can trigger, so they cannot wait for
    // here (see loadPrefs / prefsLoaded). What remains is the remembered session,
    // THEN the first paint - precision, notation, line count, restored stack all
    // land before the user sees a number. The welcome card paints only after
    // that, so what it describes is always a fully restored machine.
    restoreSession();
    applyPrefs();
    // The Fn cursor faces name the mode each one cycles to, and which mode that
    // is comes from the restored pref - so this cannot run before prefs/session.
    syncCursorFracLabels();
    Eng.warmGamma();            // warm the Spouge coefficients at the live precision
    updateDegRadBtnState();     // restored angle must beat the markup default
    updateDisplay();
    syncDeviceScale();          // gutters before the first fit: they are a size
    fitToViewport();
    showWelcomeCard();
    sessionBooting = false;
    // One more fit once the browser has settled. On the FIRST launch of an
    // installed app the viewport is not final while this script runs - the
    // window is still being sized for standalone display - so measurements
    // taken above can come out short, and fitToViewport() caches its layout key
    // and will not redo work it believes it already did. Forcing that single
    // re-fit covers this and any other late viewport change no event reported.
    requestAnimationFrame(() => { lastLayoutKey = ''; fitToViewport(); });
    // Belt for mobile: tab-discards can skip normal hooks; pagehide is the
    // reliable one there, beforeunload the classic desktop one.
    window.addEventListener('pagehide', saveSession);
    window.addEventListener('beforeunload', saveSession);
