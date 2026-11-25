# PocketRPN — RPN Scientific Calculator

A stack-based (RPN) scientific calculator — a markup file, its stylesheet, its
logic, its plain-text help file, and one vendored math library — that installs as
an offline-capable app on Android, iOS, and desktop browsers.

The keypad is laid out like a classic RPN machine: numbers go on the stack,
operators act on it, and two modifier keys — **Inv** (the inverse of a function)
and **Fn** (a related function) — quadruple what every key can do. The stack has
no fixed depth, every level is numbered (position `0` is the top item), and the
full set of stack moves is on the face of the keypad. Behavior itself —
precision, notation, what the calculator remembers between launches — is set
from a **Menu** that lives on the display, opened with its own key.

## Try it

Open `index.html` in a browser — no build step, no install, no network required,
and no web-server needed to try it: opening the file directly (`file://`) works,
which is why every file is attached with a plain `<link>` or `<script src>` tag
rather than an ES module or `fetch()`ed data — a page loaded from disk cannot read a
second file either of those ways (see *Where the help text lives*, which the same
constraint shapes). Copy the whole directory, though: an `index.html` on its own is
an empty window.

For install and offline mode the files must be served over
`https://` or `http://localhost` (any static server will do, e.g.
`python3 -m http.server`).

## The stack

The display shows the numbered levels, newest at the bottom:

```
2:  3        <- deepest shown
1:  2
0:  1        <- position 0 = top of stack (X)
|            <- entry line (where you type)
```

`ENTER` pushes what is in the entry line; functions operate on level 0 and put
the result back. To compute `12 ÷ 5`: press `1 2 ENTER 5 ÷`.

**Lst X** recalls the value that was on top before the last calculation — HP's
LASTX: for a two-number operation that is the *second* operand, so after
`10 3 −` it gives back `3`, ready to re-edit and retry the step.

The rule, in full:

> Any operator that consumes one or more values from the stack stores the
> value in position `0` into **Lst X** (a pending entry is pushed first, as if
> `ENTER`). No other operation that changes position `0` — pushing a number,
> or any pure stack move (`Dup`, `swap`, `roll`, `Edit`, …) — sets Lst X.

Lst X serves the calculation flow, not undo: it is there so a recalled
operand survives everything you do *around* a computation — including an
`Edit` to fix an entry — until the next operator replaces it. (Edit followed
by `C` can lose a value; so can `Drop`, and neither saves one.)

### A refusal gives your typing back

Most keys push what is in the entry line first, as if you had pressed `ENTER`,
and then work on the stack. When such a key **refuses** — a binary operator with
only one value, division by zero, `√(−2)`, a register number that cannot name a
register — ERR flashes and the stack is left exactly as it was. It used to cost
you the number in the entry line anyway: `5 +` on an empty stack lit ERR and ate
the `5`.

Now it does not. A refused press hands the value back to the entry line, by the
same route `Edit` uses, so ERR means what it means on hardware — *nothing
happened*, including to your typing. Two cases are deliberately left alone:

- **The entry line was empty** when the key was pressed: there is nothing to
  recall, and ERR behaves exactly as before.
- **A lone `−` is in progress.** That is not a number — `ENTER` cannot push it —
  so it is never committed in the first place, and a refusal leaves the minus
  sitting in the window waiting for its digits.

### No dialogs, and why ERR happened

Nothing in the calculator opens a window. A refusal used to explain itself with
an OS alert over the top of the display — which hardware never does, blocks the
whole app while it sits there, and meant the ERR blink could not even start until
you dismissed it. Every one of those is now just ERR, in-app.

The reason is kept rather than thrown away: hover **ERR** while it is lit to read
it, or open **Menu → Last error** for the dozen most recent, newest first. Touch
carries no tooltips, so the menu is there for it.

## Keys

### Stack moves (row 1) and housekeeping (row 2)

Directions follow the display: **down** means values flow toward position 0,
**up** means they climb away from it. The *n*-variants take their operand from
the stack first, then act on what remains.

| key | Inv | Fn | Fn+Inv |
|---|---|---|---|
| `dup` — copy level 0 | | `nip` — delete level 1 | `tuck` — copy level 0 below level 1 |
| `over` — copy level 1 | | `n pick` — copy stack position *n* | |
| `swap` — exchange levels 0 and 1 | | `rot↓` — rotate top three down | `rot↑` |
| `roll↓` — roll the whole stack down | `roll↑` | `n roll↓` — roll top *n* levels | `n roll↑` |
| `drop` — delete level 0 | | `n drop` — delete *n* items | `depth` — push the number of levels |

Row 2 holds the housekeeping keys. **`C`** clears the entry line; **Fn** turns the
same key into **`AC`**, which clears the stack too — one idea at two strengths, on
one key, exactly like `Edit`/`Lst X` beside it and `STO`/`RCL` further down. It is
the only blue key on the bed (the mode-chip blue), so the escape hatch is findable
without hunting. Under **Fn** it takes the usual purple tint — except that the two
letters **AC** are drawn in gold (`--warn-gold`, `#ffd700`), the one exception to the
rule that a shifted face is white on purple. Purple says *this key has shifted*; gold
says *this one deletes your work*, and that second message is worth an exception. Gold
rather than the operator orange, deliberately: over the Fn purple orange measures only
2.46:1 — under the legibility floor, since orange was tuned as a background colour and
never as ink — and orange already means compute/commit on this bed. Gold reads 4.79:1,
clears AA, and stays out of orange's lane.
Then come **`Menu`**, **`Edit`** (pop level 0 into the entry line,
with `Lst X` on Fn) and the two operator keys `xʸ` and `%`.

### Scientific (rows 3–4), plus the Deg/Rad mode key

| key | Inv | Fn | Fn+Inv |
|---|---|---|---|
| `sin` | `asin` | `sinh` | `asinh` |
| `cos` | `acos` | `cosh` | `acosh` |
| `tan` | `atan` | `tanh` | `atanh` |
| `ln` | `eˣ` | `Γ(x)` — gamma (*x!* = Γ(*x*+1)) | `invΓ` — inverse gamma |
| `log` | `10ˣ` | `log₂` | `2ˣ` |
| `√x` | `x²` | `∛x` | `x³` |
| `1/x` | | `n!` | `!x` — inverse factorial |
| `±` — negate the entry line | | `neg` — negate level 0 | |
| `EE` — exponent entry (`2 EE 3` = 2×10³) | `EE−` | `Func` — opens Menu → Functions | `Func` |
| `Deg`/`Rad` — angle unit; the live word is lit | | `Sci`/`Eng` — notation toggle, same lit-word treatment | |

`π` inserts pi at working precision, and under **Fn** reads `Const` — the doorway to
the Constants library, the twin of `Func` on `EE` opening the Functions library. The
two doorways exist because the libraries exist precisely for the functions and values
that never earned a key slot of their own. Row 4 ends `π` `EE` `Menu`: the former `e`
key is retired — Euler's number is a constant like the rest of them and arrives from
**Menu → Constants → Math** — and the cell it freed is the menu's own.

The Deg/Rad key carries both lamped display modes: normally `Deg/Rad`, under **Fn**
`Sci/Eng`. Whichever face is showing, **the lit word is the current mode** (left
green, right blue on both pairs), so an alternate function never hides a mode again —
it reports its own. The label is two spans rather than one word for that reason, and
both faces are declared in `modeButtons` and allowlisted in `LABEL_HTML_ALLOWLIST`.

Two operator keys carry modifiers of their own:

| key | Inv | Fn |
|---|---|---|
| `xʸ` — power: *x* to the *y* | `ˣ√y` — the *x*'th root of *y* | `log_y(x)` — log of *x* to the base *y* (`8 ENTER 2 log_y(x)` → 3) |
| `%` — divide by 100 | `×100` — multiply by 100, the exact inverse | `%Δ` — HP percent-change between two values (`3 5 %Δ` → +66.67) |

Operands are entered **in the order they are spoken** — say it, type it.
That single rule covers every binary key on this calculator, and every face
labels its variables to match: **enter x first, then y, then the key**.

| face | spoken as | pos 1 (typed first) | pos 0 (top) | solves for |
|---|---|---|---|---|
| `xʸ` | "x to the y" | *x* — base | *y* — exponent | result |
| `ˣ√y` | "x-th root of y" | *x* — index | *y* — radicand | base |
| `log_y(x)` | "log of x to the base y" | *x* — argument | *y* — base | exponent |

`log_y(x)` is rendered with a real subscript: `log<sub>y</sub>(x)` on the key
cap, which is why labels in the modifier tables go through `setLabel()` rather
than a bare `textContent` (see *Key label markup* below).

It replaced an older `logₓy` label that put *x* before *y* on the face while the
stack took the argument first — cap and entry order disagreed. **This was a label
change only**: stack order, arithmetic and Lst X are untouched, so the reversal
cycle below is unaffected. Older HP machines took the same position in the same
direction — with x/y/z/t registers they labelled keys by the *stack* letter rather
than by convention (`2ˣ` became `2^y`), so a key always named the register it
actually consumed.

The three faces chain into a **closed reversal cycle**: after any one of
them, `Lst X` + `Swap` + the *next* key in the cycle pow → root → log → pow
recovers the third value — and keeps cycling forever:

```
2 ENTER 3 xʸ       ->  8    (Lst X remembers 3)
Lst X  Swap ˣ√y    ->  2    cube root of 8 — the original base (Lst X = 8)
Lst X  Swap log_y(x) ->  3    log of 8 to the base 2          (Lst X = 2)
Lst X  Swap xʸ     ->  8    ...and around again, indefinitely
```

Exactly one swap per reversal is the arithmetic floor — an operator eats two
values, leaves one, and Lst X saves only its top operand — and this scheme
spreads it evenly: every key has exactly one reversal partner.

Every key does one thing per mode: nothing here changes behavior depending on
how many values happen to be on the stack.

### Registers (STO / RCL)

`STO` sits alone in the bottom-left corner, away from the keys you hammer; it files a
value into one of ten registers, and **Inv** turns it into `RCL`. Pressing either one
*arms* a pick: every digit button
grows a corner tag — the keypad telling you what digits mean right now — and
the next digit completes the operation. The tags vanishing is the confirmation.

| key | Inv | Fn | Fn+Inv |
|---|---|---|---|
| `STO` — arm a store | `RCL` — arm a recall | `SSTO` — store to a register named on the stack | `SRCL` — recall by stack-named register |

**The tag colour shows occupancy**: orange means the register holds a value,
dim grey means it is empty. That is also why no dialog ever interrupts this
flow — an invalid pick simply does nothing and stays armed, and the visible
tags explain why:

- `STO` with nothing on the stack still arms (digits do nothing until there is
  a value to store; any other key disarms).
- `RCL` of an empty register changes nothing — pick a different one.

**Store** copies level 0 into register *n*, leaving the stack exactly as it was
(a pending entry is committed first, like every other mover, so typing a
number and pressing `STO 2` works without ENTER). **Recall writes into the
entry line**, replacing whatever was being typed — recalled values land there
to be edited before use, which pushing to the stack could not offer. Recall
hands over the value's **full stored digits**, not just the 15 shown on the
stack: an unedited recall (or `Edit`, or `Lst X`) pushed back with ENTER
round-trips every guard digit.

**Two clears, deliberately different.** Registers can be emptied from two places, and
they do not do the same thing:

| | scope | confirmation | why |
|---|---|---|---|
| `⌫` in the store flow | **0–9 only** | one press | every register it can touch is visible as an orange/grey tag at the moment you press, and the tags stay to show they dimmed |
| Menu › Registers… › Clear all registers | **every register**, SSTO numbers included | two presses (arming red) | it can remove values no key ever showed you |

Confirm cost tracks **how much you can see as you commit**, not how many registers are
involved. `⌫` is tagged *Clear 0-9* rather than *Clear All* for exactly this reason: the
name carries the scope, so the gesture can stay one press. An earlier build had `⌫` wipe
everything to match its label — which silently made an unconfirmed key more destructive
than it had ever been. The label was the bug; widening a destructive action is not how a
naming problem gets fixed.

**`SSTO` / `SRCL` — registers beyond the ten keys.** `Fn` on `STO` gives `SSTO`, and
`Fn`+`Inv` gives `SRCL`. These skip arming entirely and take the register *number from
the stack* instead of from a digit key, so any integer names a register: 42, 100, even
−1.

| | stack before | after |
|---|---|---|
| `SSTO` | `… value, number` | `…` — stored, **both levels consumed** |
| `SRCL` | `… number` | `… value` — depth unchanged |

Two divergences from their namesakes are deliberate. `SSTO` **consumes** the value:
plain `STO` leaves level 0 alone because you are mid-flow arming a pick, whereas `SSTO`
is a complete statement — "file this copy under 42" — and stranding a duplicate on top
afterwards would be worse. `SRCL` pushes onto the **stack** rather than the entry line,
because its register number came off the stack, so its result goes back there; unlike
`RCL` it cannot land in the entry line for editing.

Both are all-or-nothing: any failure flashes `ERR` and leaves the stack exactly as it
was, with nothing consumed and no register written. That is why they validate by *peeking*
rather than popping — a pop-validate-restore path has to remember to put the value back on
every reject branch, and peeking has no such branch to forget. Failure cases: fewer levels
than the operation needs, a register number that is not an integer, `SRCL` aimed at an
empty register (the index survives so it can be corrected in place), and — measured rather
than guessed — numbers past `Number.MAX_SAFE_INTEGER`, where decimal.js still reports
`isInteger()` true but `toNumber()` collapses `9007199254740993` onto `…992`, so two
different values would silently share one register.

Extended registers share storage with the keyed ten, so `3 SSTO` and `STO 3` address the
same register either way. They are covered by *Stored settings → Remember registers*, and
by **Menu › Registers… › Clear all registers** — which matters because no digit key can
show them. Note that `⌫` in the store flow does *not* reach them — it is scoped to
`0-9`, and the two clears are compared under *Two clears* below.

**Clearing lives in the store flow.** While `STO` is armed the `.` key grows a
*Clear* tag; pressing it enters clear mode, where the word lights up, digit
keys clear single registers, and `⌫` — tagged *Clear 0-9* — empties those ten.
**Menu › Registers…** is the other way in: a live list of every register that holds a
value — including the ones named by `SSTO`, which have no key and are otherwise
invisible. Tap a row to **recall** it (pushed onto the stack, so it can never overwrite a
half-typed entry line); tap the small `×` on a row to **clear** that one register; the row
at the bottom is **Clear all registers**, which asks twice before emptying everything. The
list reads the live registers each time it paints, so storing with `SSTO` and reopening
shows the new value — there is nothing to refresh.

**Inv-**`C` is `SCLR`, completing the stack-addressed family: it consumes the number on
top of the stack as a register name and clears that register, pushing nothing back. An
empty register clears successfully — clearing what is already empty leaves exactly what
you wanted, so there is nothing to report; only an unusable *name* (a fraction, `NaN`)
flashes `ERR`, and then nothing at all is consumed.

Clear mode stays armed until you leave it, so a cleared register's tag is seen
dimming from orange to grey: the keypad shows the wipe happening. Wiping
everything takes two deliberate presses (`.` then `⌫`).

Registers deliberately **survive AC**: All Clear wipes the working stack, not
the values you filed away on purpose — and with *Remember registers* on (the
default; see Stored settings) they survive **launches** too.

In **Deg** mode the trig functions snap exact multiples of 90° to their true
values (`sin 180` is `0`, not `1.2e-16`) and `tan 90` reports *Undefined*
rather than a huge number. Domain errors (`√−4`, `1÷0`, `atanh 2`) alert and
leave the stack as it was. (`∛x` is the exception that became a feature:
negative radicands compute — `∛−8` is `-2`.)

### Math engine

Arithmetic runs on [decimal.js](https://mikemcl.github.io/decimal.js/) (MIT),
vendored as one file, not on IEEE 754 doubles: `0.1 + 0.2` is exactly `0.3`,
cancelling chains do not drift, and `(10¹² + 1) − 10¹²` is `1`, not `0`.

* **40 digits internally, 15 on the LCD** (both are Preferences; these are
  the defaults). Results are stored unrounded; one display formatter rounds to
  the display width at the last moment, HP-style guard digits. The gap is what
  lets a long run of 9s *carry* on its way to the screen, and it is why
  `1 ÷ 3 × 3` shows exactly `1`.
* **Scientific notation at explicit cutoffs** (both Preferences). A value goes
  to exponent form when its plain form would occupy more than *Large → sci at*
  integer positions (default 15) or carry more than *Small → sci at* leading
  zeros after the decimal point (default 5 — reproducing the classic boundary
  where `0.000001` stays plain and `0.0000001` reads `1e-7`). A 20-digit integer prints
  `1.23456789012346e+19`, never `12345678901234600000`: the five trailing zeros
  were never in the value, and a **never-lie floor** keeps it that way whatever
  the cutoffs say — if display rounding ate real digits into integer places,
  exponent form is forced. Inside both cutoffs everything stays plain: `1200`,
  `0.00052`, a rounded fraction like `1.23456789012346`.
* **Engineering = scientific, different exponent base.** One decision
  (`wantsExponent`) picks the form for both notations; engineering only rewrites
  an already-scientific value onto a multiple-of-three exponent (`1.23e+25 →
  10E+24`). Plain numbers stay plain in ENG — no per-notation thresholds to drift.
* Storage keeps its own, wider rule: exponential text only past the register
  width, so Edit / RCL / Lst X always hand back every digit in plain form (see
  Entry editing). The cutoffs govern *display*, never what is kept. Both storage
  bounds are register-derived and symmetric — an inherited `e < -6` once sent
  small numbers to exponent form while large ones stayed plain out to twice the
  register width, quietly breaking that promise for one direction.
* **Fraction view (`DEC`|`MIX`|`FRA`) is display, not data.** The stack can
  write values as decimals, mixed numbers (`1¾`), or improper fractions
  (`7/4`) — cycled live with Fn + cursor keys (three modes on a ring, so any
  one is a single press away, and each key's cap names the mode it switches
  to) — and that is the only control, there being no Preferences row for it. A
  value shows as a fraction only when its *stored digits* are
  exactly p/q within the guard-digit noise and both parts fit six digits:
  `3 ENTER 5 DIV` reads `3/5`, and even `1÷3 + 1÷7` recovers `10/21` from 40
  stored digits, while √2, π and e have no fraction inside the noise and stay
  decimal — the display can never invent one. A typed decimal is taken at its
  word (`0.142857` *is* 142857/1000000, not 1/7) and stays decimal past the
  cap. Everything downstream is untouched by design: the edit window always
  holds the decimal value (the same full-digits recall contract as π), a row
  tap copies the fraction text you see, a level-label tap copies the full-
  precision decimal, and sessions/registers store decimals — flipping views
  re-renders, it never rewrites. This replaced the "tagged union stack" plan:
  at 40 guard digits decimal arithmetic already *is* exact rational
  arithmetic for any chain a pocket session produces, so per-function type
  plumbing would have bought display fidelity the recovery pass gets for free.
* **Edit-window compaction (off by default).** `Edit zeros → sci` is a *padding*
  rule, not a size rule: recall writes exponent form only once a value's
  placeholder zeros — trailing after the last significant digit, leading after
  the decimal point — exceed the cutoff. So `20000000000000000000` (19 padding)
  recalls as `2e+19` while `12345678901234567891` (zero padding) keeps all
  twenty digits, and interior zeros never count: `10000000000000000001` stays
  plain. One threshold covers both directions because leading and trailing zeros
  are the same kind of noise. The mantissa prints at register precision (never
  display width), applies on recall only — typed text and `±` are never
  reformatted — and is lossless: the entry parser takes `2e+19` straight back.
  **0 = Off**, the default, so nothing abbreviates until asked.
* **Cascade-snap.** A computed result ending in a ≥20-digit run of 9s carries at
  the start of the run (`0.999…9 → 1`, `2.499…9 → 2.5`); its mirror,
  `d.000…001`, collapses to `d` (`√2 x²` is exactly `2`). These are the two
  shapes cancelling round-trips leave behind, so `1÷3×3−1`, `2÷3×3−2`,
  `ln(eˣ)−x` and `√x²−x` all land on exact zero. Values *typed* reach the stack
  untouched — only computed results snap — and genuine tiny numbers survive:
  `(1 + 1e−35) − 1` still shows `1e−35`, `1e−20 × 1e−20` still shows `1e−40`.
* **What did not change:** the domain guards (the engine answers `√−4` with a
  silent NaN, so they matter more than ever), the Deg quarter-turn snap (π is
  transcendental; no finite precision makes `sin 180°` exact on its own), and
  gamma/inverse-gamma, which keep the domain guards and branch conventions of
  the double-precision Lanczos they replaced.
* Factorials are exact big products now — `20!` keeps every digit and 50!
  exists (doubles turned Infinity at 171!). A non-whole argument goes through
  Γ(*x*+1) instead, so `0.5!` is √π/2 and only a negative whole number is
  refused; `!x` inverts it (`24 !x` → `4`, `!100` → 4.8925…).
* **Gamma runs at working precision.** Γ, invΓ, *x*! for non-whole *x*, and
  `!x` all compute through Spouge's series on a high-precision clone of the
  engine (67 digits for the default 40), so they are accurate to every digit
  the register stores. The double Lanczos before them carried ~1e−10, which
  broke round trips no snap can repair: `2.3 n! !x` came back
  `2.2999999999999234`, with its wrong digits four places inside the display
  rather than in a trailing run. It returns `2.3` exactly now.

### Entry editing

The entry line has a real cursor — a thin gray line that blinks slowly (1.2 s
period; steady under `prefers-reduced-motion`, and steady while you type, since
every keystroke re-renders the span and restarts its animation). It is drawn by
CSS on an empty `<span id="caret">`, never a `|` character: on these digits a bar
glyph read as a `1`, and being a character it also pushed everything after it
sideways. `←` / `→` move it (hold either and it
auto-repeats — 420 ms before the first repeat, then every 75 ms), digits insert
at it, and an exponent marker (`e+`, `e−`) counts as one token — the cursor
steps over both characters and backspace deletes both, so you can never end up with a broken
number like `2+3` from a half-deleted `2e+3`. `EE` flips the sign of an existing
exponent instead of adding a second one.

**A leading minus is `±` territory.** The sign of a number is not one more
teditable character: it is what `±` puts there and what `±` takes away. So it is a
wall — the cursor's leftmost stop is *after* it, `←` will not cross it (nor will a
tap in the blank space before it), and backspace cannot delete it. Without that,
`←` from `-5` parked the caret in front of the sign and the next digit spliced in
as `7-5`, which parses as `7` — an entry no key could have typed. When backspace
takes the last digit of a negative number, the sign stays on the line: it reverts
to the pending-negative state that draws exactly the same `-`, so `⌫` can strip a
number to nothing but cannot orphan or destroy a sign, and `±` can always clear one
(that is why no other key may).

Under **Fn** the two cursor keys take on a second identity — their caps stop
being arrows and read `DEC`, `MIX` or `FRA`, each naming the mode that press
lands on, so the pair always offers the two modes you are not in and recaptions
itself with every cycle. They cycle the [fraction view](#math-engine)
(DEC → MIX → FRA forward, back). They deliberately do *not*
auto-repeat in that face: a held key walking a three-mode ring at 75 ms is a
strobe light, so one press is one cycle. The retarget lives in one dispatcher
(`cursorKey`) that every path — touch (via the repeat closure), keyboard
arrows, and the rewritten `onclick` — runs through, because these are the
only keys with `attachAutoRepeat` bound at load: rewriting their `onclick`
alone would leave the pointer path calling the stale handler.

**Tap in the entry line to position the cursor.** The tap is decided inside the
pan handler rather than as a separate click listener — that one state machine
already knows whether the gesture moved, and two listeners each guessing "was it
a tap?" eventually disagree. A press longer than 450 ms is left alone, which is
what keeps the native hold-to-select-the-number working; a drag pans and never
touches the cursor. Positioning is computed geometrically (character boundary
rects across the two text nodes) rather than with `caretRangeFromPoint`, because
the rendered line is `[before][caret][after]` and a DOM offset carries an
off-by-one that depends on which side of the caret you landed on. A tap can never
rest between `e` and its sign.

A number wider than the display **scrolls** instead of being cut off: the
cursor is always kept on screen, so typing a long number naturally pushes its
start off to the left, and stepping the cursor with `←` / `→` scrolls it back
when the cursor reaches an edge. A `…` chip appears over either edge while text
continues that way. Touch or mouse-drag directly on the entry line pans it
freely.

A value placed **programmatically** — `π`, `e`, or any recall into the edit
window — anchors the other way: the cursor parks in front of the most-
significant digit, so you always see the *head* of the number (`3.14159…`)
with the `…` chip marking where it runs out of room, and the remaining digits
come into view by scrolling or arrowing right. Recalled values carry their
full internal precision (the Internal-digits setting, default 40), not just
the displayed 15 — the entry line is an editing surface, not a display.

**Copying out of the stack.** Tapping a stack number copies *exactly what is
displayed* — notation, rounding and all (`2e+19`, `10E+24`) — and lights the
**CPY** lamp. Tapping the row's **level label** (the small shaded box at the
left, padded into a real touch target without moving the digits) performs a
*deep copy*: every stored digit in canonical text, which is often more than the
display shows; that answers with **FULL** and **CPY**. A clipboard failure answers with
**ERR**, never a confirmation lamp for a copy that did not happen. Copying is
strictly read-only — no pending-entry commit, no `lastX`, no stack motion. The
stack's native text selection is disabled in favor of these actions: touch-hold
anchored wherever the engine felt like, and it could never promise "copies what
you see".

### The copy rail

The level labels are not a one-off control: they are the top of a **column** that
runs down the left edge of both display windows, and the entry line has its half
of it — the same shaded box, directly under `0:`, labelled `e:` (entry line's row
label; copying in full is its extra, unlabeled duty, exactly like the levels).
One gesture
in either place means the same thing: **copy this number in full**. The width is
one variable (`--copy-rail-w`) so the two halves cannot drift out of alignment,
and both windows declare the same 8px inset, so they land on the same x.

The box sits at the left *border*, outside anything that scrolls: panning a long
number sideways never slides it away, and it stays under a finger for a whole
hold. That is what makes it safe to reserve — a target drawn over the digits
would move under the thumb.

**Pasting.** Three routes in, all landing the same way:

* **Hold inside the edit line** (mobile) — 450 ms without moving. A drag still
  pans and never pastes; the hold is cancelled by the first move past the pan
  threshold.
* **Ctrl-V / Cmd-V** (desktop).
* The browser's own `paste` event, if it offers one — it carries the clipboard
  with no permission prompt, so it wins whenever it arrives.

Clipboard text is reduced to one legal number before anything else happens:
spaces, commas and letters are dropped, a second decimal point goes, an exponent
keeps its sign (`-1.5e-3` survives whole rather than being repaired into a
different value), and anything with no digits in it is refused with **ERR** —
and that check runs *first*, so a refused paste has not moved your typing.

**A paste lands as the entry; it does not splice.** A pasted number is a whole
value arriving from outside the keypad, which is exactly what `π` and `e` are, so
it takes their rule: if the line already holds something, that value is committed
to the stack and the paste becomes the new entry. `12` with a paste of `34` means
*12, then 34* — two stack entries, the first one back under Edit — never `1342`.
Splicing could not be made safe: pasted text and entry line are each legal while
their interleave need not be (`2.5` with `1e5` pasted at the caret reads
`21e5.5`, which ENTER cannot parse and therefore **clears** — an edit gesture that
ate the number). Nor is splicing a calculator convention: Windows, macOS and iOS
calculators all take a pasted value *as* the entry, because none of them has a
caret in its display to splice at. Digits still insert at the cursor when they are
**typed**, which is what `←` / `→` and tap-to-position are for, and a long paste
anchors at its head exactly as a constant does.

**Ctrl-C / Cmd-C** copies the edit line — same value as pressing the rail. A real
text selection is left to the browser: over help or menu text a selection is
exactly what the user meant, and our copy stands down for it.

Native selection is now off over **both** display windows. Over the entry line a
drag is a pan, but when the pan ran out of travel — or the finger simply moved
faster than the scroll — the same gesture fell through into a selection
rectangle, drawing blue boxes over an LCD that has no use for them. Copying here
is an explicit action (the rail, a hold, or Ctrl-C/V), so nothing is lost; the
caret never moves as a side effect.

## The menu, settings, and memory

Press **Menu** — second from the left on row 2, beside `C`. (It was once STO's Fn
face, which cost a modifier press and stayed invisible until you knew to look.) It
wears a pill — a rounded ring drawn inside the key, marking the one key you press to
get into the machine rather than to compute. A shape rather than a fourth colour,
because every hue on the bed already means something (orange computes, purple is Fn,
red is Inv), and it is drawn as a `::after` pseudo-element so no relabelling can strip
it — labels are rewritten by the welcome screen and by the modifier tables, and a
`<span>` wrapper would have gone with them. The ring's height follows the type
(`1em + 8px`) rather than the key, so it cannot close over the label when `fitKeys()`
flattens the keys on a short screen.

`C` deliberately does **not** wear one. It briefly did, alongside Menu, and that was
too much: a blue face, a ring and — under Fn — orange letters on a single key is three
emphases arguing. Colour alone already sets it apart from the gray keys, which is why
the ring came off and the pill is now Menu's alone.

The menu takes over
the LCD (stack and entry line hide; the stack itself waits underneath) and is
built from numbered rows you tap, or walk with the softkey strip the top row
becomes: `Exit` `Back` `▲` `OK` `▼`. Every other key dims inert — present,
legible, dead — while the menu owns the display. On a hardware keyboard the
arrows navigate, Enter selects, Escape exits; long lists scroll with a finger.
Nothing is ever dimmed as a promise of future features: if a row is in the
menu, it works.

* **About** — what this is.
* **Preferences** — Display digits (1–30, default 15) and Internal digits
  (8–64, default 40, always at least display + 2): the display width and the
  register width. Internal precision governs arithmetic, typed entries (a
  longer entry rounds to it on ENTER, like typing past a hardware register's
  width), and the π / e constants — they insert exactly the digits that will
  actually be stored. **Stack lines** (3–6) sets how many levels are visible — the
  pinch detent and that setting are the same number. Two things are deliberately *not*
  here: **notation**, which has a key (`Sci/Eng`, Fn on Deg/Rad), and **fraction view**,
  which Fn + a cursor key cycles while the LCD lamp names whichever mode is live. Both
  were menu rows for a choice the keypad already shows and sets, i.e. one door twice —
  and a row you can only reach by stopping the calculation you are in the middle of.
  The underlying prefs (`engNotation`, `fracMode`) are unchanged: still saved,
  restored, clamped and read by the formatter. A **Screen** submenu groups the
  look of the glass: **LCD brightness** and **LCD contrast**, five detents each
  with **3 = the factory look** (both filters exactly ×1, today's rendering).
  Tone changes preview live as you move — OK keeps them, Cancel puts them back
  — and dim only the LCD, never the keypad. The same submenu holds **Glass shape**
  (portrait) and **Shape (landscape)**: the display panel's width-to-height ratio,
  six detents from 13:10 to 14:5, defaulting to **7:4** portrait and **3:2** landscape
  (half a wide screen is narrow, so a flat shape there would make the glass short too).
  They preview as you step, and a shape this device cannot serve — no usable history
  rows, or keys pushed off screen — is refused with ERR rather than applied.

  **The interior of the glass is computed from its width, not styled.** `lcdLayout()`
  takes one number — the measured glass width — and writes every dimension inside it as
  a fraction of that: panel padding, lamp strip, stack window, divider, entry-line box,
  row pitch, both font sizes and the label column. Nothing inside subtracts a fixed
  pixel figure from a quantity that scales, which is what previously made type drift
  with window size while the panel itself looked correctly shaped (measured before:
  17→24 digits per row across phone widths). Two consequences are user-visible and
  deliberate. Rows tile *exactly*: `--stack-h` is composed from `lines × rowH` rather
  than divided into it, so there is no remainder to clip and a partial line at the top
  of the history cannot occur — with deeper history the box snaps to whole rows. And
  digits-per-row is constant across devices at a given detent (±1 from pixel rounding),
  because row pitch is `width × availFrac / N` and type is a pure fraction of the row.
  Installed/standalone always fills the viewport at any CSS width (this is what
  survives Android's Display-size slider); a desktop browser window scales the whole
  device down as it is dragged shorter, so keys are never cut off. **Key vibration** (on by default;
  Android only — iOS has no vibration API) ticks once as a key registers.
  The keypad owns its touches (`preventDefault` at `touchstart` — suppressing
  `contextmenu` alone does *not* stop Chrome's long-press haptic, which fires
  at gesture recognition before JS sees anything): Chrome's buzz, menu and
  press-eating cancel all go with it, a hold is just a slow key that
  registers on release, and slide-off cancels silently like any app button.
  The cost — no browser click synthesis or `:active` for touches — is paid
  back from pointer events: a `.pressed` class for the look, a synthesised
  `.click()` on release-inside for the action, coordinate-tracked so sliding
  off lifts the key and sliding back re-arms it.
  Contrast is a true pivot-about-mid-grey (like a hardware wheel), so raising it brightens the field while
  darkening the digits — brightness drifting a little with contrast is the
  real coupling, not a bug to smooth over.
* **Stored settings** — what comes back on the next launch: zoom, angle mode,
  notation, fraction view, registers, and the stack itself, each with its own
  remember/on-off (all on by default — an app you live in starts where you left it).
  Every remembered thing is one row here, including the two modes that lost their
  Preferences rows when the keypad took them over: notation and fraction view. Losing
  a *control* was never meant to lose the *memory* of it, or the switch to decline
  that memory. The
  Welcome screen can be re-armed here, and **Reset all storage** erases every
  stored value *and* clears the calculator to match. Destructive actions use
  the register-Clear idiom, not dialogs: the first `OK` re-arms as a red
  *"OK again to ERASE"*, the second executes.
* **Help** — an in-app guide written for someone who has never used an RPN
  calculator: *Navigating the display*, *How the stack works*, *Stack
  manipulation keys*, *Trig, power and log keys*, *Other keys*, *Keyboard
  shortcuts*, *Fraction view*, *STO / RCL registers*, *Menu and settings*, and
  *Constants library*, and *Functions library*. It is end-user documentation and stays that way: the
  register browser is a section of *STO / RCL registers* rather than a chapter of
  its own, and the first-run slip on the glass has no chapter at all — it is two
  lines, and *About* says what the calculator is.

### Where the help text lives — `docs.js`

The Help chapters and the About copy are plain text in **`docs.js`**,
beside `index.html`; a menu screen names its share of it (`doc: 'h_stack'`).
Editing documentation never touches application code again.

It is loaded by a classic `<script src>` rather than `fetch()`, and that is a
constraint, not a preference: **a page opened straight from disk cannot read a
second file any other way.** Chrome refuses `fetch`/XHR to `file:` URLs, Firefox
gives every local file its own opaque origin (so there is no "same origin" for an
`index.html` and its `docs.md` to share), and Safari differs again — while a
classic script loads from disk in all of them. Two consequences follow, both
documented at the top of `docs.js`:

* the text has to live inside a JavaScript string, so it is wrapped in
  `String.raw\`…\``. Backslashes stay literal (prose can mention a key like `\`);
  **a backtick and `${` must never appear in the copy**, because either one would
  end the string or start a substitution — a parse error whose symptom is every
  help page blank. `docs-test.js` checks for exactly those two, by name.
* the tag must stay a *classic* script: `type="module"` (or `crossorigin`) puts it
  under CORS rules and silently breaks `file://`, invisibly in an `http://`
  preview. The test asserts the tag's shape and that it precedes the app script.

If `docs.js` is missing — not copied, 404s, or absent from a stale service-worker
cache — the calculator still runs and Help says *"Documentation unavailable"*
rather than opening a blank screen; a chapter that exists but was renamed names
its id instead. The two messages differ because the fixes differ.

The markup is a deliberately tiny subset of markdown, because this text gets
edited by hand and every feature a formatter supports is one more thing an
ordinary sentence can trigger by accident:

| in the docs | on the LCD |
|---|---|
| blank line | starts a new paragraph |
| `## Heading` | the underlined section heading |
| `**text**` | **bold** — key names and literals |
| `_x_` | *italic* — variables; needs whitespace or punctuation on the near side, so `x_y` cannot italicise itself |
| `[Help](#h_sto)` | a jump to another chapter (an unknown id renders as plain text rather than a dead link) |
| `[text](https://…)` | an external link, opened in a new tab with `rel="noopener noreferrer"`; any other scheme is refused outright |
| `<br>` | a line break inside a paragraph (the worked examples) |

There are **no lists**. A markdown `*` or `-` bullet prints as the character it
is, and because blocks split on blank lines a whole list collapses into one
paragraph of asterisks. The house style for a run of short items is
`**Label:** prose<br>` lines — which is what the stack-key examples use.

Raw `<b> <i> <em> <strong> <sup> <sub> <br>` pass through for what the subset
cannot say (`x<sup>y</sup>`, `log<sub>y</sub>(x)`), and HTML entities keep
working — including the `&nbsp;` runs that align the worked examples. Any other
tag, and any tag with an attribute, is escaped and reads as the text typed: the
same rule as the keypad labels' `LABEL_HTML_ALLOWLIST`, guarding against a
future edit going wrong by accident rather than against hostile input.

Because the copy is edited on its own schedule, `sw.js` reached for
network-first when it served `docs.js` alone — and now serves *every*
same-origin request that way, with the cache as offline fallback. A mixed
policy skews: the page is shell-and-spec since the keypad refactor, so fresh
HTML over stale cached scripts renders a blank bed, which is exactly what a
cache-first subresource path did on that deploy (the old worker answered its
cache while the network-first navigation fetched the new page; one refresh —
which activated the new worker — fixed it). Network-first cannot produce that
skew: online, HTML and scripts always come from the same deploy; offline,
both fall back to the one cache the `SHELL` primes. A docs-only edit still
reaches readers without a `CACHE` bump; a release that changes code bumps it
as usual.

Under the hood: two validated JSON blobs in `localStorage` (preferences and
remembered session, kept separate so reset is complete and prefs can't smuggle
state). A corrupt or foreign file silently yields defaults — storage is a
convenience, never a startup failure.

### Annunciators and the welcome page

A small lamp row along the top of the LCD shows the current modes,
hardware-style: `DEG`|`RAD` and `SCI`|`ENG` — exactly one of each pair always
lit, because "nothing" should never be a mode's display state — plus the
fraction-view lamp, which names its own mode as text (`DEC`, `MIX` or `FRA`;
a single lamp rather than a trio, because ten slots would push the strip past
a narrow phone), and `ERR`, which blinks whenever an operation refuses. The
lamps are indicators only: an ENG-lamp tap-to-toggle existed once and was
removed (half of every pair is invisible when unlit, so half the target area
hit nothing, and 16px of lamp is no thumb target). **Fn** on Deg/Rad flips notation;
Fn + the cursor keys cycle the fraction view (see below). Neither has a Preferences row
any more — these lamps show the state and these keys change it, which is one control
rather than two that can disagree.

The first launch shows a two-line **Welcome**: what the app is, and where the
Help section lives. Deliberately nothing else — a first-run wall of text gets
dismissed unread, and the worked RPN examples belong in Help where they can be
re-read. Dismissing it is remembered; *Stored settings → Welcome screen*
brings it back.

## Keyboard shortcuts

| keys | action |
|---|---|
| `0-9`, `.` | enter digits |
| `Enter` | push to stack |
| `+ - * / ^` | arithmetic |
| `Backspace` | delete left of cursor (whole exponent marker at once; never the leading sign) |
| `← →` | move the entry cursor (with screen-Fn armed: cycle fraction view) |
| `Delete` / `Shift+Delete` | drop / *n* drop |
| `\` | nip |
| `d` `o` `p` `k` `s` | dup, over, n pick, tac**k**, swap |
| `r` / `Shift+R` | roll down / up |
| `f` / `Shift+F` | rot down / up (flip) |
| `l` | Lst X |
| `w` | depth |
| `%` / `Shift+%` | divide by 100 / multiply by 100 |
| `m` | percent-change (%Δ) |
| `Shift+^` | the degree'th root (`ˣ√y`, the Inv face) |
| `[` / `]` | arm store / recall |
| `0-9` while armed | pick register 0–9 (completes the store/recall) |
| `.` while store-armed | enter / leave clear mode |
| `Backspace` in clear mode | clear all registers |
| `Escape` | cancel an armed store/recall |
| *while the menu is open:* | |
| `↑ ↓ ← →` | move the highlight (both axes drive it) |
| `Enter` | select / commit · `Escape` exits the menu |

(`log_y(x)` and `Sci/Eng` are Fn faces — screen only; Shift means Inv on this
keyboard, and the menu has a key of its own rather than a shortcut.)

## Layout and display modes

One column normally; **two columns when the viewport is much wider than tall**
(a phone on its side, a short wide window) — stack history and the scientific
keys on the left, the number pad filling the right. The switch is measured,
not guessed: aspect ratio ≥ 1.3, at least 560 px wide, no taller than 620 px.
Rotating back re-detects automatically; nothing scrolls.

The app measures its own viewport rather than assuming one — safe-area insets
are read live from the browser (camera cutout, status bar, gesture area) and
remembered per orientation, and key height shrinks before anything clips.
Key heights are locked to padding + one line of type: relabelling a key (Fn,
Inv, the store flow) changes what a cap SAYS, never how big it is — only the
viewport and its fit pass can resize the bed.
Installed (`standalone`) it launches with no browser UI and runs offline; in a
browser tab it behaves as a normal page. Long-press (or right-click) the
display for a readout of the detected mode, the insets reported by the browser,
and whether one or two columns were chosen — useful on a device that pads
something it shouldn't.

## Installing

* **Android** (Chrome / Edge / Samsung Internet) — open the URL and use the
  in-app *Install* chip, the address-bar install icon, or menu → **Install app**.
* **iOS / iPadOS Safari** — Share → **Add to Home Screen**.
* **Desktop** (Chrome / Edge) — address-bar install icon, or menu → *Install*.

Once installed it launches full screen with no browser chrome and works with no
network connection.

### Renaming an already-installed app

The label under the home-screen icon comes from the manifest's `short_name`
(`name` is the fallback when `short_name` is absent). Changing it does **not**
rename an existing install immediately:

* **Chrome / Edge on Android** — the label is baked into a *WebAPK* that Chrome
  builds on its own servers. It re-fetches the manifest at most once a day, and
  only requests a new WebAPK after all app windows are closed, the device is
  charging, and it is on Wi-Fi. Expect up to ~24-48h; force it from Chrome at
  `about://webapks` → **Update**. Installing while the old copy is still present
  therefore shows the *old* name.
* **iOS Safari** — the label is read from `<title>` (or
  `<meta name="apple-mobile-web-app-title">`, not set here) and snapshotted at
  Add-to-Home-Screen time. It never updates on its own; delete and re-add.
* **Desktop Chrome / Edge** — updates in place after a manifest re-check plus a
  full app quit, but `icons` are not refreshed.

The service worker serves the manifest network-first like everything else, so
an install cannot keep reading an *old* one from cache; `sw.js` still bumps
`CACHE` and prunes the legacy `rpn-calc-*` caches to refresh the offline copy.
For an immediate name change regardless of any of it, uninstall the old app
(or clear its site data) before re-installing.

## Files

| file | purpose |
|---|---|
| `index.html` | the app's markup only — `<head>`, the LCD (annunciators, stack, entry line, menu surface) and the two empty keypad containers (`#keys-fn`, `#keys-num`); the keys themselves are built at runtime from `keypad.js`. Loads `styles.css`, then `docs.js`, `decimal.min.js`, `engine.js`, `keypad.js` and `app.js` |
| `styles.css` | every rule, attached with `<link rel=stylesheet>` from the `<head>` — a classic stylesheet so it also applies from `file://` |
| `keypad.js` | the keypad as data — one `RPN_KEYPAD` spec describing every key once (classes, `data-func`/`data-reg`, inline handler, the four modifier faces, the per-face hardware shortcut). `app.js` instantiates it into the containers at boot and derives the modifier painter, menu softkeys, shortcut maps and hint marks from the same spec, so none of them can drift from the caps. Pure data, also runnable under Node |
| `app.js` | all application logic — stack maths, layout, menus, persistence; a classic script (not a module) so the keypad's inline `onclick=` handlers reach its functions and so `file://` keeps working |
| `docs.js` | the Help / About / Welcome copy as plain text in one string — edit this to change the documentation; loaded by a classic script tag so it also works from `file://` (see *Where the help text lives*) |
| `decimal.min.js` | vendored decimal.js v10.4.3 (MIT) — the arbitrary-precision math engine; plain script tag, works from `file://`, cached with the shell so offline installs are unaffected |
| `manifest.webmanifest` | PWA manifest — name, icons, `standalone` display mode; relative paths so it works at a domain root or under a subdirectory |
| `sw.js` | service worker — serves every same-origin request network-first with the cache as the offline fallback (so fresh HTML can never meet stale scripts), and primes the shell from `SHELL` for offline launches |
| `icons/` | 192/512 px (`any`), 512 px `maskable`, `apple-touch-icon`, favicon |
| `tools/docs-test.js` | the documentation test — `gjs tools/docs-test.js`; wording-independent by default, with an opt-in `--golden` audit of the formatter. Not part of the app shell, so it is never fetched or cached |
| `tools/docs-golden.json` | frozen html from the commit that moved the copy out of JS string literals; consulted only by `--golden`, and expected to go stale as the prose improves |
| `.nojekyll` | skips Jekyll processing on GitHub Pages |
