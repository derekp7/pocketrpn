/* PocketRPN keypad specification - the bed as DATA.
   Loaded by a classic <script src> ahead of app.js, so the same file also
   runs under Node (RPN_KEYPAD is published for spec tests the way engine.js
   publishes RPN.Engine):

     const K = require('./keypad.js');

   Every key lives here once: its classes, data attributes, inline handler,
   the four modifier faces (Normal / Inv / Fn / Fn+Inv), and the
   keyboard shortcut character it answers to on each face. app.js
   instantiates the spec into the page at boot and derives the painter, the
   menu softkeys, the shortcut maps and the hint marks from it, so nothing
   downstream can disagree with the cap.

   Shape of a key entry:
     cls      button class list (CSS hooks; also the styling contract)
     id       element id, when one is load-bearing (key-dot, key-bs)
     func     the data-func attribute - the painter's and the menu's handle
     reg      the data-reg attribute (digit keys only)
     onclick  the inline handler STRING, exactly as the markup carried it.
              Strings, not function references, because the pop-out window
              moves the live nodes into another document and re-publishes the
              globals there; an inline attribute travels with the node, a
              listener reference would not survive the trip unchanged.
     label    initial face text, for keys with no modifier faces. Keys WITH
              faces start on faces[0].
     faces    [normal, inv, fn, fnInv], each [label, handler] or null for
              "no face in that mode". A null falls back through the chain in
              updateButtonStates(): Fn+Inv prefers Fn, then Inv, then Normal.
     kbd      hardware shortcut character per face index (1=Normal, 2=Inv,
              3=Fn, 4=Fn+Inv). Absent = the key is never shortcut-hinted
              (digits) or not shortcut-bound at all. A face with no entry
              falls back the same way faces do, so the character keeps firing
              whatever plainer face the cap is showing.
     kbdSel   override for the hint/shortcut button selector, when the key
              has no data-func of its own to select by ('.btn-inv', '.btn-fn')
     noHint   true = the key fires its shortcut but never wears a hint mark;
              for keys whose symbol speaks for itself (the four arithmetic
              keys), where a badge for / * - + would only add clutter

   Markup in labels is allowed only for the three faces that need real
   typography (the log base-y subscript and the two mode-key pairs); app.js
   writes a label as HTML only against its exact allowlist, the same rule the
   runtime painter uses. No label is ever built from user input.

   Layout: two groups mirror the two halves of the bed. .keys-fn holds the
   scientific/stack block (rows 1-4); .keys-num the number pad (rows 5-9).
   In every layout but the wide one they are display:contents, so the whole
   bed flows into the single 5-column grid in DOM order; only the wide
   (landscape) rules give each group a box of its own. Within a group, keys
   are listed in DOM order and CSS auto-places them - the exceptions that
   need explicit structure are the cursor pair (a subgrid wrapper, so the two
   halves share one cell's worth of width) and ENTER (spans the last two
   columns; it only lands in the bottom-right corner when exactly three cells
   precede it in its row, which the two .btn-spacer cells provide). */

'use strict';

var RPN_KEYPAD = {
    groups: [
        // ---- Row 1: stack-move family. The five movers sit in display order
        // (push up / pull down): dup/over pick items UP onto the stack,
        // drop/nip push them DOWN off it. Inv/Fn extend each key: dup<->drop,
        // nip/tuck, and the n-variants consume their operand from the stack
        // first, then act on what remains.
        // ---- Row 2: the clear key, STO, edit, then x^y and %.
        // C and AC are ONE key (C the face, AC what Fn turns it into), the
        // same inverse-pair arrangement Edit/Lst X and STO/RCL use. The word
        // is linen (.btn-clear); under Fn the tint machinery repaints it
        // purple like every other alternate face. STO/RCL share one key:
        // Inv turns a store into a recall, and arming either makes the digit
        // keys the register pick (see armSto in app.js).
        {
            id: 'keys-fn',
            cells: [
                // The top row doubles as the ALG expression row (( ) ,), and
                // hardware shortcuts follow the FACE that is showing: the kbd
                // map is per-face-index, so face 1 carries '(' for the ALG
                // repaint and 'd' for the RPN cap.
                // dup and edit wear their word form while hint mode is on, so the
                // shortcut letter has one of its own to underline: 'd' on Dup and
                // 'e' on Edit. The other stack words keep their lowercase caps -
                // two capitals in a row of five read as a rule, and these two are
                // the only keys whose letters the bed needs.
                { cls: 'btn-func', func: 'dup', onclick: 'handleDup()',
                  faces: [['dup', 'handleDup()'], null,
                          ['nip', 'handleNip()'], ['tuck', 'handleTuck()']],
                  kbd: { 1: 'd', 2: 'd', 3: 'n', 4: 'k' },
                  hintLabel: 'Dup' },
                { cls: 'btn-func', func: 'over', onclick: 'handleOver()',
                  faces: [['over', 'handleOver()'], null,
                          ['n pick', 'handleNPick()'], null],
                  kbd: { 1: 'o', 2: 'o', 3: 'o', 4: 'o' } },
                { cls: 'btn-func', func: 'swap', onclick: 'handleSwap()',
                  faces: [['swap', 'handleSwap()'], null,
                          ['rot\u2193', 'handleRotDown()'],
                          ['rot\u2191', 'handleRotUp()']],
                  kbd: { 1: 'w', 2: 'w', 3: 'w', 4: 'w' } },
                { cls: 'btn-func', func: 'roll', onclick: 'handleRollDown()',
                  faces: [['roll\u2193', 'handleRollDown()'],
                          ['roll\u2191', 'handleRollUp()'],
                          ['n roll\u2193', 'handleNRollDown()'],
                          ['n roll\u2191', 'handleNRollUp()']],
                  kbd: { 1: 'r', 2: 'r', 3: 'r', 4: 'r' } },
                { cls: 'btn-func', func: 'drop', onclick: 'handleDrop()',
                  faces: [['drop', 'handleDrop()'], null,
                          ['n drop', 'handleNDrop()'],
                          ['depth', 'handleDepth()']],
                  kbd: { 1: 'p', 2: 'p', 3: 'p', 4: 'p' } },

                { cls: 'btn-func btn-clear', func: 'clear', onclick: 'handleClear()',
                  faces: [['C', 'handleClear()'], ['SCLR', 'handleSclr()'],
                          ['AC', 'handleAllClear()'], null],
                  kbd: { 1: 'C', 2: 'C', 3: 'C', 4: 'C' } },
                { cls: 'btn-func', func: 'sto', onclick: 'handleSto()',
                  faces: [['STO', 'handleSto()'], ['RCL', 'handleRcl()'],
                          ['SSTO', 'handleSsto()'], ['SRCL', 'handleSrcl()']],
                  kbd: { 1: 'S', 2: 'S', 3: 'S', 4: 'S' } },
                // Edit carries four faces, one per latch state: edit (the
                // stack-to-line pull), Lst X on Inv (the last calculation's X),
                // and the undo / redo pair on Fn and Fn+Inv - the rolling
                // stack-snapshot history (see handleUndo in app.js). The undo
                // and redo faces dim while their log is empty (updateUndoDim),
                // the same 'the machine will not answer this' language the
                // out-of-base digits use. Lst X moved from Fn to Inv to free the
                // Fn faces for undo; the keyboard letters follow the faces (e / L
                // / u / y), each firing whatever cap is showing.
                { cls: 'btn-func', func: 'edit', onclick: 'handleEdit()',
                  faces: [['edit', 'handleEdit()'],
                          ['Lst\u2009X', 'handleLastX()'],
                          ['undo', 'handleUndo()'],
                          ['redo', 'handleRedo()']],
                  kbd: { 1: 'e', 2: 'L', 3: 'u', 4: 'y' },
                  hintLabel: 'Edit' },
                // x^y is power (x to the y); Inv makes it the x'th root of y,
                // Fn makes it log of x to the base y. The three faces solve the
                // three unknowns of b^e = r; operands are entered in spoken
                // order, and Lst X + Swap + the next key in the pow->root->log
                // cycle reverses any of them. The Fn face is the one label in
                // the whole bed that carries markup (a true subscript), which
                // is why it goes through the allowlisted HTML path.
                // % divides by 100; its Inv is a real multiplication sign, not
                // the letter x; Fn-% is the HP percent-change between values.
                { cls: 'btn-func', func: 'pow', onclick: "handleOp('^')",
                  faces: [['x\u02B8', "handleOp('^')"],
                          ['\u02E3\u221Ay', 'handleRoot()'],
                          ['log<sub>y</sub>(x)', 'handleLogY()'], null],
                  kbd: { 1: '^', 2: '^', 3: '^', 4: '^' } },
                { cls: 'btn-func', func: 'pct', onclick: 'handlePercent()',
                  faces: [['%', 'handlePercent()'],
                          ['\u00D7100', 'handlePercentInv()'],
                          ['%\u0394', 'handlePctChange()'], null],
                  kbd: { 1: '%', 2: '%', 3: '%', 4: '%' } },

                // ---- Row 3: trigonometry and logs. The math letters keep
                // their keys and take the inverse/hyperbolic faces: s c t
                // become asin/acos/atan then asinh/acosh/atanh; n is ln then
                // e^x then Gamma(x) then invGamma; g is log then 10^x then
                // log2 then 2^x.
                { cls: 'btn-func', func: 'sin', onclick: "calcFunc('sin')",
                  faces: [['sin', "calcFunc('sin')"], ['asin', "calcFunc('asin')"],
                          ['sinh', "calcFunc('sinh')"], ['asinh', "calcFunc('asinh')"]],
                  kbd: { 1: 's', 2: 's', 3: 's', 4: 's' } },
                { cls: 'btn-func', func: 'cos', onclick: "calcFunc('cos')",
                  faces: [['cos', "calcFunc('cos')"], ['acos', "calcFunc('acos')"],
                          ['cosh', "calcFunc('cosh')"], ['acosh', "calcFunc('acosh')"]],
                  kbd: { 1: 'c', 2: 'c', 3: 'c', 4: 'c' } },
                { cls: 'btn-func', func: 'tan', onclick: "calcFunc('tan')",
                  faces: [['tan', "calcFunc('tan')"], ['atan', "calcFunc('atan')"],
                          ['tanh', "calcFunc('tanh')"], ['atanh', "calcFunc('atanh')"]],
                  kbd: { 1: 't', 2: 't', 3: 't', 4: 't' } },
                { cls: 'btn-func', func: 'ln', onclick: "calcFunc('ln')",
                  faces: [['ln', "calcFunc('ln')"], ['e\u02E3', "calcFunc('exp')"],
                          ['\u0393(x)', "calcFunc('gamma')"],
                          ['inv\u0393', "calcFunc('invGamma')"]],
                  kbd: { 1: 'n', 2: 'n', 3: 'G', 4: 'G' } },
                { cls: 'btn-func', func: 'log', onclick: "calcFunc('log')",
                  faces: [['log', "calcFunc('log')"], ['10\u02E3', "calcFunc('pow10')"],
                          ['log\u2082', "calcFunc('log2')"],
                          ['2\u02E3', "calcFunc('pow2_base')"]],
                  kbd: { 1: 'g', 2: 'g', 3: 'g', 4: 'g' } },

                // ---- Row 4: roots, the constant key, the exponent key and
                // Menu. There is no 'e' key: Euler's number is a constant like
                // every other one - all of them, e included at full working
                // precision, live in Menu > Constants - so it does not warrant
                // a cell of its own. x! (Fn) is the factorial; its inverse pair
                // on Fn+Inv is !x, reached through the inverse gamma.
                // EE becomes EE- under Inv: the exponent is negative. Under Fn
                // EE is a doorway to the Functions library, and π under Fn is
                // the doorway to Constants (see their entries below); Inv alone
                // still reaches EE-, and Fn+Inv shows the doorway the Fn face
                // names, exactly as the painter's fallback chain promises.
                { cls: 'btn-func', func: 'sqrt', onclick: "calcFunc('sqrt')",
                  faces: [['\u221Ax', "calcFunc('sqrt')"], ['x\u00B2', "calcFunc('pow2')"],
                          ['\u221Bx', "calcFunc('cbrt')"], ['x\u00B3', "calcFunc('pow3')"]],
                  kbd: { 1: 'q', 2: 'q', 3: 'q', 4: 'q' } },
                { cls: 'btn-func', func: 'recip', onclick: "calcFunc('inv')",
                  faces: [['1/x', "calcFunc('inv')"], null,
                          ['x!', "calcFunc('fact')"], ['!x', "calcFunc('ifact')"]],
                  kbd: { 1: 'i', 2: 'i', 3: 'f', 4: 'f' } },
                // The two library doorways. Fn on π opens the Constants
                // library and Fn on EE opens the Functions library \u2014 the
                // fast path into Menu > Constants / Menu > Functions, for the
                // two libraries that exist precisely because the bed has no
                // more key slots to give them. The plain faces stay the fast
                // path for the keys themselves (pi inserts, EE starts an
                // exponent); openMenuTo drops the modifier on the way in, so
                // the menu is waiting on the named screen with Back one press
                // from the main menu. data-func on π also keeps the
                // keyboard-hint painter's selector grammar whole.
                { cls: 'btn-num', func: 'pi', onclick: 'insertConst(piText())',
                  faces: [['\u03C0', 'insertConst(piText())'], null,
                          ['Const', "openMenuTo('constants')"], null],
                  kbd: { 1: 'P', 2: 'P', 3: 'P', 4: 'P' } },
                // EE keeps its Inv face (EE\u2212); the Fn column was empty
                // once the Functions library existed, and a doorway beat a
                // blank. Fn+Inv has no face of its own either, so the
                // fallback chain shows the Fn face and the keyboard map
                // follows it - 'x' under either modifier pair opens the
                // library the cap names.
                { cls: 'btn-num', func: 'EE', onclick: 'handleExponent(false)',
                  faces: [['EE', 'handleExponent(false)'],
                          ['EE\u2212', 'handleExponent(true)'],
                          ['Func', "openMenuTo('functions')"], null],
                  kbd: { 1: 'x', 2: 'x', 3: 'x', 4: 'x' } },
                // Menu: the top-level entrance, at the end of the scientific
                // block. A plain key with no Inv/Fn faces; while the menu is
                // open the html.menu-open rule dims it inert with every other
                // non-soft key. The brackets (.btn-pill) are its only emphasis:
                // C carries colour instead - two emphases on one key read as
                // shouting - and open hoops separate Menu from the gray keys
                // without competing with ENTER.
                { cls: 'btn-func btn-pill', func: 'menu', onclick: 'openMenu()',
                  label: 'Menu', kbd: { 1: 'M', 2: 'M', 3: 'M', 4: 'M' } },
            ],
        },
        // ---- Rows 5-9: the number pad. The orange operator keys are
        // self-explanatory and wear no data-func and no hint mark (the
        // shortcut maps dispatch them, the hint painter skips them); the
        // minus is a real minus sign (U+2212), not the ASCII hyphen: it
        // matches the divide and times keys next to it and sits on the maths
        // axis instead of down at the hyphen line. Only the LABEL changes -
        // the handler still receives the plain '-' operator.
        {
            id: 'keys-num',
            cells: [
                { cls: 'btn-num', reg: '7', onclick: "appendNum('7')", label: '7' },
                { cls: 'btn-num', reg: '8', onclick: "appendNum('8')", label: '8' },
                { cls: 'btn-num', reg: '9', onclick: "appendNum('9')", label: '9' },
                // The orange operators answer to their own characters on the
                // hardware keyboard too (the docs' "+ - * / are arithmetic"
                // promise): the numpad's / * - + are the exact keys, and the
                // handler is handleOp, which reads the live mode - infix token
                // in ALG, stack op in RPN. One binding per face index because
                // the operators never change face.
                { cls: 'btn-op', func: 'div', noHint: true, onclick: "handleOp('/')", label: '\u00F7',
                  kbd: { 1: '/', 2: '/', 3: '/', 4: '/' } },
                // The cursor pair shares one cell's worth of width through a
                // two-column subgrid. They gain a second identity under Fn:
                // the fraction-view selector. The two Fn faces name the mode
                // the press LANDS on - DEC, MIX or FRA in the same words the
                // LCD lamp uses - so the cap states the offer instead of
                // making the user remember which way round the ring runs.
                // Those faces are therefore live text: syncCursorFracLabels()
                // in app.js rewrites them from prefs.fracMode at startup and
                // after every change to it, through this same spec.
                { subgrid: true,
                  style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 6px;',
                  buttons: [
                    // The Inv face is the LINE-MODE history step, in the
                    // line-editing modes only: cursorKey() reroutes it (see
                    // cmdHistStep / algHistStep in app.js), and the Inv
                    // repaint in applyCmdKeypad()/applyAlgKeypad() turns the
                    // cap into the arrow it steps with - the hardware keys
                    // ArrowUp/ArrowDown step the same ring without Inv. Fn
                    // keeps precedence (FRA/MIX), so Inv+Fn on the pair is
                    // still the fraction ring.
                    // The Inv slot is EMPTY in the base bed: the history-step
                    // arrows (up/down) are a line-mode promise only - ALG and
                    // CMD patch this slot in their overlays - so in RPN the
                    // face falls back to the plain glyph and the cap never
                    // promises a step that cannot happen.
                    { cls: 'btn-func btn-half', func: 'curL', onclick: 'cursorKey(-1)',
                      faces: [['\u2190', 'cursorKey(-1)'], null,
                              ['FRA', 'cursorKey(-1)'], null] },
                    { cls: 'btn-func btn-half', func: 'curR', onclick: 'cursorKey(1)',
                      faces: [['\u2192', 'cursorKey(1)'], null,
                              ['MIX', 'cursorKey(1)'], null] },
                  ] },

                { cls: 'btn-num', reg: '4', onclick: "appendNum('4')", label: '4' },
                { cls: 'btn-num', reg: '5', onclick: "appendNum('5')", label: '5' },
                { cls: 'btn-num', reg: '6', onclick: "appendNum('6')", label: '6' },
                { cls: 'btn-op', func: 'mul', noHint: true, onclick: "handleOp('*')", label: '\u00D7',
                  kbd: { 1: '*', 2: '*', 3: '*', 4: '*' } },
                // The two latch keys themselves. No data-func: updateButtonStates
                // lights their corner LEDs by class (CSS .mod-armed::after), and
                // the shortcut maps select them through kbdSel.
                { cls: 'btn-inv', onclick: 'toggleInv()', label: 'Inv',
                  kbd: { 1: 'I', 2: 'I', 3: 'I', 4: 'I' }, kbdSel: '.btn-inv' },

                { cls: 'btn-num', reg: '1', onclick: "appendNum('1')", label: '1' },
                { cls: 'btn-num', reg: '2', onclick: "appendNum('2')", label: '2' },
                { cls: 'btn-num', reg: '3', onclick: "appendNum('3')", label: '3' },
                { cls: 'btn-op', func: 'sub', noHint: true, onclick: "handleOp('-')", label: '\u2212',
                  kbd: { 1: '-', 2: '-', 3: '-', 4: '-' } },
                { cls: 'btn-fn', onclick: 'toggleFn()', label: 'Fn',
                  kbd: { 1: 'F', 2: 'F', 3: 'F', 4: 'F' }, kbdSel: '.btn-fn' },

                { cls: 'btn-num', reg: '0', onclick: "appendNum('0')", label: '0' },
                // The dot key is the CHARACTER '.' in the base bed (the IP
                // view's octet separator; inert elsewhere, where the key
                // sleeps). The '0b' bit-grid face belongs to the PROGRAMMER
                // bed and lives in MODE_OVERLAYS.prog there - the spec is the
                // base bed, and a bed's promise must not leak into the others.
                // func gives the key an identity the painter and the overlays
                // can address (it had none, so its faces were dead data).
                { cls: 'btn-num', func: 'dot', id: 'key-dot', onclick: "appendNum('.')", label: '.',
                  faces: [['.', "appendNum('.')"], null, null, null] },
                { cls: 'btn-func', id: 'key-bs', onclick: 'handleBackspace()', label: '\u232B' },
                { cls: 'btn-op', func: 'add', noHint: true, onclick: "handleOp('+')", label: '+',
                  kbd: { 1: '+', 2: '+', 3: '+', 4: '+' } },
                // The sign key. ± changes the sign of what is being typed;
                // its Fn face negates position 0 of the stack instead.
                { cls: 'btn-func', func: 'neg', onclick: 'toggleSign()',
                  faces: [['\u00B1', 'toggleSign()'], null,
                          ['neg', 'handleNegateStack()'], null],
                  kbd: { 1: 'v', 2: 'v', 3: 'v', 4: 'v' } },

                // ---- Row 9: the Deg/Rad mode key, two spare cells, then
                // ENTER spanning the last two columns - see the spares for why
                // that geometry is load-bearing and must not be half-filled.
                // Deg/Rad: the mode key at the bottom-left corner. Its two
                // words are spans so CSS can light the live one, and under Fn
                // the whole face becomes the Sci/Eng pair - both faces live in
                // this spec, so there is no second copy in the markup to keep
                // in step (that duplication is exactly what this file removed).
                // updateDegRadBtnState() in app.js toggles the deg-active /
                // rad-active / sci-active / eng-active classes from live state.
                // The Fn+Inv face is CMD mode's doorway - ONE word, not a
                // pair, and it reads CMD, the same word the annunciator lamp
                // uses: it is only ever painted on the RPN side of the
                // SCIENTIFIC bed (in ALG the key keeps its Sci/Eng Fn face,
                // and on the programmer bed its width ring, as if Fn+Inv
                // never happened - see the guard in faceFor), and while CMD
                // is live the word wears the cmd-active light alongside the
                // annunciator's CMD lamp.
                { cls: 'btn-deg-rad', func: 'degRad', onclick: 'toggleAngleMode()',
                  faces: [['<span class="mode-text deg">Deg</span>/<span class="mode-text rad">Rad</span>',
                           'toggleAngleMode()'],
                          ['<span class="mode-text rpn">RPN</span>/<span class="mode-text alg">ALG</span>',
                           'toggleEntryMode()'],
                          ['<span class="mode-text sci">Sci</span>/<span class="mode-text eng">Eng</span>',
                           'toggleEng()'],
                          ['<span class="mode-text cmd">CMD</span>',
                           'toggleCmdMode()']],
                  kbd: { 1: 'A', 2: 'A', 3: 'X', 4: 'X' } },
                // Spare cells. A full-screen toggle could live in one
                // (machinery is intact: toggleFullscreen(), fullscreenchange
                // listeners, html.api-fs safe-area rules, .btn-fs styles); swap
                // a spacer for
                //   { cls: 'btn-fs', id: 'fsBtn', onclick: 'toggleFullscreen()',
                //     label: 'Full', title: 'Toggle full screen', aria: 'Toggle full screen' }
                // and syncFsButton() picks it up by id. Keep the other one, or
                // anything else that fills a cell: with auto-placement ENTER
                // spans two columns and only lands in the bottom-right corner
                // when exactly three cells precede it in this row - an unfilled
                // gap drags it out of the corner.
                //
                // The two cells are also the bed-switch swipe strip (see
                // attachBedSwipe in app.js): the ids are how the recognizer
                // finds them, and the keypad's press machinery skips
                // .btn-spacer so the strip stays gesture furniture - blank,
                // inert to taps, alive to the swipe.
                { cls: 'btn-spacer', id: 'swipe-left' },
                { cls: 'btn-spacer', id: 'swipe-right' },
                { cls: 'btn-enter', onclick: 'handleEnter()', label: 'ENTER' },
            ],
        },
    ],
};

if (typeof module !== 'undefined' && module.exports) module.exports = RPN_KEYPAD;
if (typeof window !== 'undefined') window.RPN_KEYPAD = RPN_KEYPAD;
