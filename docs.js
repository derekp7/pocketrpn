/* PocketRPN documentation - the Help chapters and the About copy.
   Plain text; the app renders it. Edit this file, not index.html.

   Loaded by a plain <script src> tag rather than fetched, because that is the
   only way a page opened straight from disk (file://) can read a second file:
   fetch() and XHR are blocked there by every engine's own-origin policy, while
   a classic script loads exactly as decimal.min.js does. That single reason is
   what decides this file's shape - the text has to sit inside a JavaScript
   string - and it is why the extension is .js and not .md.

   The wrapper is String.raw`...`, which leaves backslashes alone, so prose can
   mention keys like \ or n\drop without escaping them. Two sequences are still
   JavaScript syntax and must never appear in the copy: a backtick, which would
   end the string, and dollar-brace, which would start a substitution. Either one
   is a parse error that empties every help page, so gjs tools/docs-test.js checks
   for both by name and stops there with the hint if the file will not parse.

   Markup the app understands (rules and rationale at md() in app.js):

     blank line          new paragraph
     ## Heading          section heading
     (there are no lists - a markdown '*' or '-' bullet prints as that character,
      and since blocks split on blank lines a whole list collapses into one
      paragraph of asterisks; use '**Label:** prose<br>' lines instead)
     **text**            bold - key names and literals
     _x_                 italic - variables (needs whitespace/punctuation before)
     [Help](#h_sto)      jump to another chapter; ids are the @names below
     [text](https://..)  external link, opened in a new tab
     <br>                line break inside a paragraph
     <sup> <sub> <b> <i> raw, for what the above cannot say (x<sup>y</sup>)
     [@web:text]         read only on the desktop landing page; dropped from the LCD Menu
     [@app:text]         read only in the LCD Menu; dropped from the landing page

   The two channel tags exist because one file now feeds two readers - the
   calculator's own screen, and the web page built around it (buildLanding()
   in app.js). Their rules are deliberately minimal (see docChannel() in
   app.js): only 'web' and 'app' are tags, so every other '[' - a markdown
   link above all - passes through exactly as typed; a body ends at the
   first unescaped ']', where backslash quotes a bracket (\] and \[) and is
   consumed; there is no nesting; an unclosed marker stays as typed rather
   than swallowing the rest of the chapter. Keep a marker inside one
   paragraph - dropping a body that spans a blank line would merge the
   paragraphs around it. A surviving body still gets full markup, so
   [@web:**Install** it](https://..) works as expected.

   HTML entities work as-is (&rarr; &times; &nbsp;). Any other tag is escaped and
   reads as the text typed. '@name' alone on a line opens a document; the name is
   the MENU_TREE key and what links point at, so renaming one moves a chapter.

   Rewriting this copy needs nothing else of you: run gjs tools/docs-test.js after
   editing and it checks structure, links and markup against whatever the text now
   says - the two parse killers above by name, every chapter MENU_TREE asks for,
   every (#id) link, bullets and tables, stray tags, and unclosed or multi-paragraph
   channel markers. It deliberately does not compare the wording to a stored
   snapshot: copy is meant to be reworded, and a test that fails on prose teaches
   people to delete the test. tools/docs-entities.py covers what gjs cannot (the
   HTML5 entity table), and tools/validate_docs.py renders every chapter in
   headless Firefox if you want to see the pages rather than trust the rules.
*/
var RPN_DOCS = String.raw`
@about
## PocketRPN

A portable RPN calculator for phones, desktops and tablets, inspired by the legendary RPN scientific calculators of the 1970s through the 1990s.[@web: What you are looking at is the calculator itself &mdash; every key works, and nothing you type ever leaves this machine.] It works offline, keeping 40 digits of precision internally (up to 64) and showing 15.

The **Inv** and **Fn** keys reach the algebra and trigonometry functions &mdash; logs and powers, sine and its relatives &mdash; from one face each, so functions of the same family stay under the same button. Stack manipulation covers the classic RPN machines plus the n pick, rot&darr;, n roll&darr;, nip and depth that Forth and PostScript brought along.

## How RPN works

Type the values in the order you read them, then the operations. Each operation consumes its values and pushes the answer back, so a long calculation carries straight on with no brackets and no equals key.

The values keep their reading order. The operators do not: you press each one when it applies, not when it reads. In **2 + 3 / 8** the &divide; applies first even though the + reads first, so the keys go in as **2 ENTER 3 ENTER 8 / +** and give **2.375**. Where writing and applying already agree, the keys follow the line: **2 / 3 + 8** is **2 ENTER 3 / 8 +**, which gives **8.66666666666667**.

Nothing is rearranged for precedence, and there is no equals key to confirm. [@web: **Menu** &rarr; **Help** covers the stack, every key, and the constants and functions libraries.]

@h_navigate
All results and feedback appear in the LCD at the top: a status line, a scrollable stack with position 0 nearest the entry line, and an entry / edit line below it. Nothing interrupts you with a window, and a key that cannot run is simply refused.

## The status line

Indicators for **DEG** or **RAD** (the angle unit used by trigonometry), **SCI** or **ENG** for notation, **DEC**, **FRA** or **MIX** for the [fraction view](#h_frac), and **ERR**. One indicator in each group is always lit.

## The two mode keys

**Fn** selects a related function and turns the key purple; **Inv** selects an inverse or reciprocal and lights its edge red. Both are lock-style, marked by a small green dot while armed, and can be used together for a fourth set of faces.

## Entering and editing numbers

What you type appears in the entry line. **&larr;** and **&rarr;** move the cursor (hold either to repeat), **⌫** deletes to the left, and **&plusmn;** changes the sign. Tap the entry line to put the cursor under your finger instead of walking over a digit at a time; drag it to scroll a long number sideways.

**C** clears the entry line. **Fn** on the same key turns it into **AC**, which clears the stack as well. Neither touches the registers or your settings.

## Copying out and pasting in

Tap a number in the stack to copy what it displays, exponent included; **CPY** confirms. Tap the level number at the left of the row instead for an exact copy of every stored digit, including those beyond the display width; **FULL** and **CPY** confirm that one. The small box under the level numbers copies what you are typing in the entry line, or the top of the stack if nothing is typed yet, and **Ctrl-C** does the same from the keyboard.

Hold your finger in the entry line to paste at the cursor, or press **Ctrl-V**. Only digits, sign and decimal point are taken &mdash; spaces, commas and any other text are dropped &mdash; so **-1.5e-3** arrives whole. Paste lands wherever the cursor is, not at the end.

Copying is read-only: it never changes the stack or the entry line.

## Zoom and scrolling

Pinch on the display to cycle between 3 and 6 stack rows, the type resizing to fit them; the LCD itself never changes size. On a desktop **Ctrl + wheel** does the same job, up for fewer and larger rows, while the plain wheel scrolls back through history. While a menu covers the display, zooming is off and the menu sizes its own text.

## How many digits you see

40 internally and 15 on the display by default, both set under **Preferences** (display 1 to 30, internal 8 to 64). Changing either affects new calculations; values already on the stack keep the precision they were computed at.

A number stays plain until it passes one of two cutoffs, also in **Preferences**: more than _Large &rarr; sci at_ integer digits (default 15), or more than _Small &rarr; sci at_ leading zeros (default 5). So 0.00052 stays plain while 0.0000001 reads **1e-7**. **Engineering** notation keeps the same cutoffs and only rewrites an exponent already scientific as a multiple of three.

A number too long for its row is never cut off or dotted out: it is written with fewer significant digits, and regains them when you zoom to fewer rows or choose a flatter glass shape. The stored value is untouched; shortening is display only.

## When a key is refused

**ERR** flashes briefly &mdash; taking the square root of a negative number, an operator with nothing under it &mdash; and nothing at all changes: the stack keeps every level, and a number you had been typing is handed back to the entry line rather than swallowed. Hovering **ERR** while it is lit shows why the key refused.

@h_stack
An RPN calculator keeps its working numbers on a stack: values are pushed onto one end and popped from the same end, in last-in, first-out order. That active end is the **top**, position 0. An operation never has to say which two numbers it means &mdash; they are simply position 0 and position 1 &mdash; and there are no brackets to plan out. The order you enter numbers is what fixes the calculation.

## Reading the stack

The display is bottom-up, like a terminal window. Position **0**, the newest number, sits directly above the entry line with positions **1**, **2** and so on stacked upward, labelled along the left edge. When a value is popped everything above it drops a slot: what was position 1 becomes position 0. The stack has no fixed size &mdash; it holds as many numbers as you need.

Intermediate results stay on screen in the order you made them, ready for the next operation or for a key like **dup** or **over**, instead of being written down.

## Entering numbers and auto-push

To place a number on the stack, key it in and press **ENTER**. Ahead of an operator or function key you do not need **ENTER** at all: anything in the entry line is pushed automatically before the calculation runs, so pressing **&times;** after typing **3** multiplies 3 by the number already on top.

**ENTER** with an empty entry line does nothing. To copy the number already on top, use **dup**.

## Keys that take two numbers

They remove the top two numbers and put one answer back in their place, so there is no equals key to press. Order matters, and there is only one rule: the number you entered first is the number used first, exactly as you would read it out loud. **7 ENTER 2 &minus;** gives 5, **2 ENTER 7 &minus;** gives &minus;5, and **60 ENTER 4 &divide;** gives 15. Every two-number key works that way, including those labelled _x_ and _y_: enter _x_, then _y_, then the key.

The same order applies to the operators, with one difference: the *values* always keep the order you read them, but the operators are pressed in the order they **apply**, which is not always the order they read. **2 + 3 / 8** becomes **2 ENTER 3 ENTER 8 &divide; +**, because the &divide; applies first; **2 / 3 + 8** becomes **2 ENTER 3 &divide; 8 +**, where the two orders happen to agree. A bracket in a written expression is really a note about this, and here it never has to be written.

If two numbers go up the wrong way round, **swap** exchanges them before you press the operator. If the stack holds only one number, the key is refused and **ERR** flashes.

## Results

When position 0 holds the result of a calculation its row highlights in orange; values pushed with **ENTER**, recalled from a register, or moved by a stack key stay unhighlighted. A value placed in the entry line that is too long to fit &mdash; **&pi;**, a recall &mdash; shows its leading digits with the cursor at the far left, so you see the start of the number rather than its tail.

@h_stackkeys
The top row of buttons moves numbers around the stack without calculating anything. Each line below reads "before &rarr; after", from deeper in the stack to the top, so the rightmost number in each group sits at position 0.

## The plain keys

**dup** copies position 0.<br>5 &rarr; 5&nbsp;&nbsp;5. Useful when a number is needed twice: **9 dup &times;** gives 81.

**over** copies position 1 into position 0.<br>3&nbsp;&nbsp;7 &rarr; 3&nbsp;&nbsp;7&nbsp;&nbsp;3. Keeps a deeper number in reach while you work with the top one.

**swap** exchanges positions 0 and 1.<br>3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3. Fixes two numbers entered in the wrong order.

**roll&darr;** moves every number down one slot, wrapping the old position 0 around to the deepest end of the stack; **Inv** gives **roll&uarr;**, moving the other way.<br>1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr; 3&nbsp;&nbsp;1&nbsp;&nbsp;2. Brings a deeper number to the top without disturbing the order of the rest.

**drop** deletes position 0.<br>4&nbsp;&nbsp;9 &rarr; 4.

## Under Fn and Inv

**nip** (**Fn** on **dup**) deletes position 1 instead of position 0.<br>4&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 4&nbsp;&nbsp;2.

**tuck** (**Fn** + **Inv** on **dup**) copies position 0 and inserts the copy between positions 1 and 2.<br>3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3&nbsp;&nbsp;7.

**n pick** (**Fn** on **over**) copies the number at a given position up to position 0. Enter the position number first: it is consumed, and a copy of that slot lands on top.<br>8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;2 &rarr; 8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;8, because position 3 held 8.

**rot&darr;** and **rot&uarr;** (**Fn**, and **Fn** + **Inv**, on **swap**) roll only the top three numbers, leaving anything deeper untouched &mdash; a short **roll&darr;**.<br>rot&darr;: 9&nbsp;&nbsp;1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr; 9&nbsp;&nbsp;3&nbsp;&nbsp;1&nbsp;&nbsp;2. rot&uarr; puts it back.

**n roll&darr;** and **n roll&uarr;** (**Fn**, and **Fn** + **Inv**, on **roll&darr;**) roll only the top _n_ numbers; the count is consumed first.<br>1&nbsp;&nbsp;2&nbsp;&nbsp;3&nbsp;&nbsp;4&nbsp;&nbsp;3 &rarr; 1&nbsp;&nbsp;4&nbsp;&nbsp;2&nbsp;&nbsp;3 rolls the top three and leaves 1 in place.

**n drop** (**Fn** on **drop**) deletes _n_ numbers at once; the count is consumed first.<br>7&nbsp;&nbsp;8&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 7.

**depth** (**Fn** + **Inv** on **drop**) pushes the current number of stack levels onto position 0.<br>4&nbsp;&nbsp;9 &rarr; 4&nbsp;&nbsp;9&nbsp;&nbsp;2.

## edit

**edit** pulls position 0 down into the entry line, off the stack, where you can move the cursor and correct digits; **ENTER** puts it back. It comes across at full internal precision rather than the rounded digits on screen, so nothing is lost while you work on it. Edit always takes the newest number: anything still being typed goes up onto the stack first and comes straight back down again, so nothing you have typed is discarded.

## Lst X

**Lst X** (**Fn** on **edit**) loads the value that was in position 0 before the last calculation into the entry line, where you can adjust it and recalculate: **3 ENTER 8 &times;** gives 24, and pressing **Lst X** brings back 8. Only calculations update **Lst X**; copying, rolling and dropping leave it unchanged.

@h_trigpow
Each of these keys has up to four faces: the one printed on it, one under **Fn**, one under **Inv**, and one with both. Most work on stack position 0 and put one answer back; keys naming _x_ and _y_ use positions 1 and 0.

## Trigonometry

**sin**, **cos** and **tan**; inverse functions **asin**, **acos** and **atan** under **Inv**; hyperbolic functions **sinh**, **cosh** and **tanh** under **Fn**; inverse hyperbolics **asinh**, **acosh** and **atanh** with both.

The angle unit is set by **Deg/Rad**: degrees (360 in a full turn) or radians (2&pi; in a full turn), shown at the top of the display as **DEG** or **RAD**.

Quarter turns give exact answers in either unit: **90 sin** is 1 and **180 sin** is 0, and in radians **&pi; sin** is 0 when &pi; comes from the **&pi;** key. A quarter turn is recognised only up to the digits the number actually holds, so a typed approximation keeps its own value: in radians **3.14 sin** is about 0.00159, not 0.

**tanh** saturates. Its curve flattens against 1 long before the numbers run out: at the default width the answer reads 1 from about &plusmn;18 upward, and becomes exactly 1 internally from about &plusmn;46, so a very large input returns &plusmn;1 rather than an error. **sinh** and **cosh** keep growing, so they overflow to Infinity like any other function.

## Powers and roots

**&radic;x** square root, **x&sup2;** squared (**Inv**), **&#8731;x** cube root (**Fn**), **x&sup3;** cubed (**Fn** + **Inv**).

**1/x** is the reciprocal: 1 divided by the number. Under **Fn** the same key is **n!**, the factorial &mdash; **5 n!** is 5 &times; 4 &times; 3 &times; 2 &times; 1 = 120. A whole number uses the exact product, so every digit of **20 n!** is right; a fraction or a negative number goes through the gamma function instead, so **0.5 n!** is 0.886226925452758 (= &radic;&pi; / 2). Only a _negative whole_ number is refused, because the function has no value there.

**!x** (**Fn** + **Inv**) is the inverse factorial: it answers "which number's factorial is this?" **120 !x** gives 5. A value that is not a factorial keeps its decimal, which _is_ the answer: **!100** is 4.89251869634377, because 4.8925... factorial is 100. Both directions compute at full internal precision, so a round trip of **n!** then **!x** returns a non-whole number unchanged: **2.3 n! !x** is 2.3.

## The x<sup>y</sup> key and its two partners

Each of these three faces solves for one of the unknowns in _x_<sup>_y_</sup> = _result_. Enter _x_ first, then _y_, then the key.

**x<sup>y</sup>** "x to the y": **2 ENTER 3 x<sup>y</sup>** gives 8.<br>
**<sup>x</sup>&radic;y** (**Inv**) "the xth root of y": **3 ENTER 8 <sup>x</sup>&radic;y** gives 2, because 2 &times; 2 &times; 2 is 8.<br>
**log<sub>y</sub>(x)** (**Fn**) "log of x to the base y": **8 ENTER 2 log<sub>y</sub>(x)** gives 3, because 2 to the power 3 is 8.

## Logarithms and exponentials

**ln** natural logarithm with **e<sup>x</sup>** under **Inv**; **log** base 10 with **10<sup>x</sup>** under **Inv**; **log<sub>2</sub>** under **Fn** with **2<sup>x</sup>** under **Fn** + **Inv**. Each **Inv** face undoes its partner: **ln** followed by **e<sup>x</sup>** returns the original number.

**&Gamma;(x)** (**Fn** on **ln**) is the gamma function, one _less_ than the factorial on whole numbers: **5 &Gamma;(x)** gives 24 (= 4!), because &Gamma;(_x_) = (_x_ &minus; 1)!. It fills in the gaps between the factorials for any other number (&Gamma;(1.5) is 0.886226925452758), and it is undefined at zero and the negative whole numbers, where it asks for a division by zero.

**inv&Gamma;** (**Fn** + **Inv**) runs that back: it answers "what number has this gamma?" **24 inv&Gamma;** gives 5. Gamma turns around on its way down and comes back up, so an inverse has to pick one side, and this picks the rising one: **1 inv&Gamma;** is 2 rather than 1, and nothing below 0.8856031944108887 &mdash; the bottom of the turn &mdash; has an answer at all.

@h_other
## Percent

**%** divides by 100: **50 %** gives 0.5. **&times;100** (**Inv** on **%**) multiplies by 100, undoing it exactly. To take a percentage of a number, convert the percent and then multiply: 18% of 240 is **240 ENTER 18 % &times;**.

**%&Delta;** (**Fn** on **%**) gives the percentage change between two values, with the old value entered first and the new value second. Some calculators label this key % CHG.<br>**30 ENTER 45 %&Delta;** gives 50. A decrease comes out negative: **45 ENTER 30 %&Delta;** gives &minus;33.33.

## Pi

**&pi;** enters pi into the entry line at full internal precision, where it behaves like any typed number and can be edited further. The **&hellip;** marker and sideways scrolling reveal the rest, and every digit is kept. Other constants come from the [constants library](#h_consts) &mdash; and under **Fn** the key reads **Const** and opens that library directly.

## EE &ndash; enter exponent

**EE** stands for "times ten to the power of" and lets you enter very large or very small numbers without typing strings of zeros. It inserts a small **e+** into the entry line, and the digits typed after it become the exponent: **2 EE 3** is 2000, and **6 EE&minus; 5** is 0.00006. **EE&minus;** (**Inv** on **EE**) starts a negative exponent and also flips the sign of an exponent already entered. Under **Fn** the key reads **Func** and opens the [functions library](#h_funcs) directly.

## Angle unit and notation

One key carries both display modes, because both keep a lamp in the status line. Normally it reads **Deg/Rad** and sets the angle unit for the trigonometric functions; under **Fn** it reads **Sci/Eng** and toggles between scientific and engineering notation. Either way **the word that is lit is the mode you are in**, on the key and above the stack alike, so the key tells you what pressing it will change _and_ what it will change from.

Scientific notation puts one digit before the decimal point; engineering notation forces the exponent to a multiple of three (such as 12.3E&minus;9), matching unit prefixes like kilo-, milli- and micro-.

@h_keyboard
Every key on the pad has a single-character shortcut, and the shortcuts are mode-sensitive: a character runs whatever its key is **showing** right now. Press **F** to latch **Fn**, then **g**, and you get log<sub>2</sub>, because that is what the cap says. The Shift key belongs to the computer rather than the calculator, so uppercase and lowercase are simply two different shortcuts &mdash; which is why the machine keys (**C S P M X A I F**) are capitals and the math keys are lowercase. **I** and **F** latch **Inv** and **Fn** exactly like tapping them on screen, LEDs and all.

## Keys that never change

Digits and **.** type numbers; **ENTER** pushes; **⌫** deletes one character of the entry; the left and right arrows move the cursor (under **Fn** they are **FRA** and **MIX**, as printed); **+ - * /** are arithmetic; **P** enters pi; **M** opens the menu. **Ctrl-C** and **Ctrl-V** copy and paste; any other Ctrl/Cmd combination belongs to the browser.

## Normal

**d** dup &nbsp; **o** over &nbsp; **w** swap &nbsp; **r** roll&darr; &nbsp; **p** drop<br>
**e** edit &nbsp; **^** x<sup>y</sup> &nbsp; **%** percent &nbsp; **v** &plusmn; &nbsp; **A** Deg/Rad<br>
**s** sin &nbsp; **c** cos &nbsp; **t** tan &nbsp; **n** ln &nbsp; **g** log &nbsp; **q** &radic;x &nbsp; **i** 1/x &nbsp; **x** EE

## Inv

The math letters keep their keys and take the inverse faces: **s c t** become asin, acos and atan; **n** is e<sup>x</sup>, **g** is 10<sup>x</sup>, **q** is x&sup2;. **^** takes the _x_th root, **%** multiplies by 100, and **x** starts a negative exponent (**EE&minus;**). Of the stack row only **r** moves (roll&uarr;); **S** recalls (**RCL**) and **C** clears one register (**SCLR**).

## Fn

The whole stack row shifts meaning: **n** nip, **o** n pick, **w** rot&darr;, **r** n roll&darr;, **p** n drop, **L** Lst X, **C** all clear, **S** SSTO. The math keys go hyperbolic (**s c t**), add **G** &Gamma;(x) beside **g** log<sub>2</sub>, take **q** to the cube root, and gain **f** n!. **^** is log<sub>y</sub>(x) and **%** is %&Delta;; **v** negates position 0 rather than the entry line, **X** toggles Sci/Eng, and the two library doorways join in: **P** opens the constants library and **x** opens the functions library.

## Fn + Inv

Same letters, far faces: **k** tuck, **w** rot&uarr;, **r** n roll&uarr;, **d** depth, **S** SRCL; **s c t** become asinh, acosh and atanh; **G** is inv&Gamma;(x), **g** 2<sup>x</sup>, **q** x&sup3;, **f** !x. Where a key has no fourth face (**C**, **e**, **^** and **%**) the shortcut does what it did under **Fn** alone &mdash; exactly as printed on the cap.

## Inside the menu

While a menu is open its own keys take over completely. **&uarr;** and **&darr;** move rows, or scroll a help page one line at a time (**PgUp** and **PgDn** hop a screenful). **ENTER** chooses: open a row, or commit an edit, where **Cancel** discards it. **&larr;**, **⌫** or **Escape** walk back one step &mdash; which is precisely *Cancel* where a Cancel key is painted, throwing away a pending edit and leaving the stored value untouched. **X** exits the menu from any depth. While **STO** or **RCL** is armed for a register pick, digits choose the register and **Escape** cancels.

## Shortcut hints

**Menu** &rarr; **Preferences** &rarr; **Key shortcuts** marks every key with the keyboard key that fires it right now, drawn in the key's own ink. Where the shortcut letter stands in the label at the same case it is underlined: the d of dup, the n of sin, the S of SCLR (a capital underline needs Shift). Where no such letter exists &mdash; **q** on **&radic;x**, **^** on x<sup>y</sup>, **G** on &Gamma;(x), the mode keys &mdash; the character rides the key's upper-right corner. The **&pi;** key wears its word form, **Pi**, so that one mark shows both what the symbol reads and that its shortcut is capital **P**. Latching **Fn** moves the marks along with the labels: the ln key's underline becomes a corner **G** when the cap reads &Gamma;(x). Digits and the orange operator keys are never marked. Hints are off by default and hidden while a menu owns the screen; the **?** key toggles them from anywhere outside the menu.

@h_frac
Fraction view changes how the stack *writes* a value &mdash; decimal, mixed number (**1&frac34;**) or improper fraction (**7/4**) &mdash; without ever changing what the value *is*. One lamp names the live choice: **DEC**, **MIX** or **FRA**; it never goes dark.

Cycle it with **Fn** on the cursor keys. Under **Fn** their caps stop being arrows and name the mode each press lands on, so the two keys always offer the other two views, and they recaption themselves with every cycle: the right key steps forward around DEC&rarr;MIX&rarr;FRA and the left steps back. That is the only control for it &mdash; there is no row under **Preferences**, because the lamp already names the live mode and these keys change it in one press.

A value shows as a fraction only when it *is* one: the stored digits must be exactly p/q within the internal guard digits, with both p and q fitting six digits. Division is the natural source &mdash; **3 ENTER 5 &divide;** shows **3/5**, and even a chain like **1 ENTER 3 &divide; 1 ENTER 7 &divide; +** recovers **10/21** from forty stored digits. Computed irrationals (**&radic;2**, **pi**) have no fraction inside the guard digits and always stay decimal. And a typed decimal is taken at its word: **0.142857** *is* 142857/1000000, not 1/7.

The view is presentation only, everywhere it touches. The entry line and **edit** always show the decimal value; tapping a stack row copies what you see &mdash; the fraction text &mdash; while tapping its level number copies the full-precision decimal; registers and saved sessions store decimals, so switching views changes nothing saved. Whether the *choice* of view is remembered across launches is under **Menu** &rarr; **Preferences** &rarr; **Stored settings** &rarr; **Remember fraction**; turn it off and every launch starts back at Decimal.

@h_sto
The ten registers (**0**&ndash;**9**) are named slots for keeping a number &mdash; a constant in a long calculation, or an answer not yet ready to use. They are separate from the stack and unaffected by values being pushed and dropped.

## Storing and recalling

**STO** followed by a digit key copies stack position 0 into that register (pushing any number in the entry line first). The value stays on the stack: storing copies rather than moves.

**RCL** (**Inv** on **STO**) followed by a digit key loads that register into the entry line, where it can be checked, edited, pushed with **ENTER**, or used immediately by pressing an operator key.

While either key waits for a digit, each digit key shows a corner marker reading _Sto_ or _Rcl_. Orange means the register holds a value and grey means it is empty &mdash; so a **RCL** that appears to do nothing was aimed at a grey register.

## Registers named from the stack

The digit keys reach only registers **0**&ndash;**9**. **SSTO** (**Fn** on **STO**) and **SRCL** (**Fn** + **Inv**) take the register _number from the stack_ instead of from a key, so any whole number names a register &mdash; 42, 100, or a negative one. Neither arms anything and neither shows tags: press once and it happens.

**SSTO** wants two levels, the value below and the register number on top, and consumes **both**, so **777 ENTER 42 ENTER SSTO** leaves the stack as it was before those two numbers and holds 777 in register 42. **SRCL** consumes the number on top and puts the stored value in its place, leaving the stack depth unchanged. Unlike **RCL**, SRCL writes to the stack rather than the entry line, so its result cannot be edited before use &mdash; use **RCL** when you want that.

A register named this way is the same register the digit key would name: **3 SSTO** and **STO 3** both fill register 3. Registers outside 0&ndash;9 have no key and no tag, so they are visible only through **SRCL** or the browser below.

Every failure &mdash; too few levels, a register number that is not a whole number, an empty register &mdash; flashes **ERR** and changes nothing: the stack keeps every level it had. A failed **SRCL** in particular leaves its own register number sitting there ready to be corrected, rather than consuming it along with the mistake.

## Clearing

While **STO** is waiting, **.** shows a _Clear_ marker: press **.** then a digit to empty that single register, or press **⌫** (marked _Clear 0-9_) to empty the ten keyed registers at once. That covers **registers 0&ndash;9 only**; registers named by **SSTO** beyond those ten are not touched, because in clear mode every digit key already shows whether its register holds a value and the tags stay put so you watch them dim.

**SCLR** (**Inv** on **C**) clears the register named by the number on top of the stack, pushing nothing back. Clearing an empty register **succeeds** &mdash; an empty register is what was asked for &mdash; so no error is reported and the number is still consumed. Only something that cannot name a register (a fraction, or **NaN**) flashes **ERR**, and then nothing at all is consumed, leaving the number there to be corrected.

**AC** (**Fn** on **C**) clears the stack, not the registers. Stored values survive restarts; see **Menu** &rarr; **Preferences** &rarr; **Stored settings**.

## The registers browser

**Menu** &rarr; **Registers&hellip;** lists every register that holds a value, including those named by **SSTO**, which have no key of their own and would otherwise be invisible. Rows run in order of register number, negatives first, and the list is read fresh each time it opens. A register holding nothing is simply not listed.

Tapping a row recalls that register by **pushing** it onto the stack, which differs from **RCL**'s habit of writing the entry line: browsing is where you go looking while something else is half-typed, and overwriting an entry line you were still editing would destroy it. A number already being typed is committed first, so it lands below the recalled value.

Each row carries a small **&times;** at its right edge that clears just that register and leaves you in the list, so several can go in a row. The last row is **Clear all registers**: it empties the ten keyed slots and every wider number **SSTO** ever named, and because it takes everything it asks twice &mdash; the first **OK** becomes a red **OK again to ERASE**, and only the second press executes. Neither kind of clearing touches the stack, the entry line, or any setting.

@h_menu
The **Menu** key, at the right end of the scientific block, opens the menu. It takes over the display while the stack waits underneath until you leave. Besides **Preferences** and this help, it holds the [constants library](#h_consts), the [functions library](#h_funcs) and the **Registers** browser.

The top row of the keypad becomes five softkeys: **Exit**, **Back**, **&#9650;**, **OK** and **&#9660;**. Tap a line directly to open it, or move with **&#9650;** and **&#9660;** and press **OK**. Screens longer than the display scroll by dragging, and subpages carry a **&lsaquo; back** heading. When editing a setting &mdash; typing a number, or moving a choice with **&#9650;** and **&#9660;** &mdash; nothing is stored until you press **OK**, and **Back** reads **Cancel** there because leaving discards the change.

## Preferences

**Display digits** (1 to 30) sets how many digits are shown. **Internal digits** (8 to 64, never fewer than display digits plus two) sets how many digits every number keeps internally; those extra guard digits keep long chains of calculations accurate instead of drifting. Changing either affects new calculations &mdash; existing stack values keep the precision they were computed at.

**Large &rarr; sci at** and **Small &rarr; sci at** set when a number switches to exponent form: the first is the most integer digits a plain number may occupy, the second the zeros tolerated after the decimal point before a small number goes scientific. Both notations honour the same cutoffs &mdash; engineering only rewrites the exponent of anything already scientific. **Edit zeros &rarr; sci** is separate: it lets a recall into the edit window write an exponent once placeholder zeros pass the cutoff (turning 20000000000000000000 into **2e+19**), and defaults to **Off**, where recall always spells every digit out.

Notation has no row here: it is set with **Sci/Eng** (**Fn** on **Deg/Rad**), which also shows which of the two is live, and [fraction view](#h_frac) has no row either for the same reason &mdash; **Fn** on a cursor key cycles it and the lamp reads **DEC**, **MIX** or **FRA**.

## Screen

The **Screen** submenu holds how the glass looks. **LCD brightness** and **LCD contrast** are five-step controls, and **3** on each is the factory look: level 1 dims or fades, level 5 brightens or sharpens. Only the display dims; the keypad stays as it is.

**Stack lines** (3 to 6) lives here too; it mirrors zooming the display &mdash; pinch on mobile, **Ctrl + wheel** on desktop &mdash; so the two always stay in sync. **Glass shape** sets the proportions of the display panel itself, as a width-to-height ratio; **7:4** is the default. A flatter glass leaves more room for the keys, a taller one prints bigger digits, because the panel divides its height among the history lines plus the entry line. **Shape (landscape)** is the same control for when the screen lies on its side, where the layout splits into two columns and only the three flattest shapes (**2:1**, **12:5**, **14:5**) fit.

Everything inside the glass scales with its width, so at a given stack-line setting the display shows the same number of lines and the same number of digits per line whatever the window size &mdash; a larger screen is a larger picture of the same calculator, not a different one. Only zooming changes how many digits fit, never resizing the window.

## Key vibration

When **On**, each key gives a short tick the moment it is pressed. A press that lands in the gaps between keys presses nothing and stays silent, sliding off a key cancels it, and holding one down is just a slow press: it registers when you let go. Phones without vibration support (including iPhone) stay quiet.

## Stored settings

Individual switches control what the calculator remembers across sessions: display size, degrees or radians, notation, fraction view, registers, and the stack. Turning an item off starts it fresh on next launch.

**Reset all storage** erases every saved setting, register and stack value on this device and resets the calculator; it requires **OK** twice. A cleared calculator prints its short welcome line again until a key is pressed.

@h_consts
The **Constants** library (**Menu** &rarr; **Constants**) keeps numbers worth having on tap, in submenus by discipline: **Math**, **Physics & Mechanics**, **Electromagnetism**, **Chemistry**, **Engineering**, **Conversions** and **Time**. Each row shows a live preview of its value, and every value carries its own description page &mdash; so the library documents itself, and this chapter deliberately does not list it.

**Fn** on the **&pi;** key (or hardware **F** then **P**) opens this library directly, skipping the main menu.

Tap a row (or move to it and press **OK**) and the full-precision value lands in the entry line &mdash; more digits than the preview shows, as many as **Internal digits** keeps &mdash; and the menu closes. The number then behaves like any other: push it with **ENTER**, or press an operator to use it at once. If the entry line already holds a number being typed, that number is pushed first, so a constant never splices itself into a value in progress (a lone minus counts as the start of the constant, not as a value). The **&pi;** key remains the fast path for pi; the library is where everything else lives.

Every row carries a **?** at its right end. Tap it &mdash; or reach it with the right cursor key, hardware **&rarr;** included &mdash; to open that value's description page: symbol, every digit held at the current precision, a plain-language definition, its units, and where the digits come from (defined, derived, or measured, with the published uncertainty where it applies). **Back** or the left cursor key closes the page without leaving the list.

Conversion rows state their pair in the label, target per source: **Inch (cm/in)** inserts 2.54, because multiplying inches by it lands in centimetres. To go the other way, divide &mdash; or take **1/x** of the factor and multiply. What gets inserted is always a plain number: the label's units say what the number means, but nothing in the calculator tracks units between keys.

@h_funcs
The **Functions** library (**Menu** &rarr; **Functions**) is where the operations of classic HP and scientific calculators live when they never earned a key of their own, in submenus by family: **Math**, **Trigonometry** and **Integers**. Each row shows the function's signature right-aligned &mdash; the functions twin of a constant's live preview &mdash; and every function carries its own description page, so the library documents itself, and this chapter deliberately does not list it.

**Fn** on the **EE** key (or hardware **F** then **x**) opens this library directly, skipping the main menu.

Tap a row (or move to it and press **OK**) and the menu closes and the function runs &mdash; exactly like a key press. The signature says what it takes: a one-operand function like **abs(x)** works on the top of the stack (X) and returns the result on X; a two-operand function like **gcd(x, y)** takes both values in the order the signature names them, so you type the first, press **ENTER**, type the second, and only then pick the function &mdash; **5 ENTER 2** then **nCr** is 2598960. A number already being typed in the entry line is committed first, so a function never splices itself into a value in progress. Anything the function cannot do &mdash; a fraction where whole numbers are required, r greater than n, a zero divisor &mdash; flashes **ERR** and leaves the stack untouched, the rule every key follows.

Every row carries a **?** at its right end. Tap it &mdash; or reach it with the right cursor key, hardware **&rarr;** included &mdash; to open that function's description page: the signature, a plain-language definition, and how the engine computes it. **Back** or the left cursor key closes the page without leaving the list.

**RAN#** is the row that pushes instead of consuming: the stack keeps every level it had and one uniform random value in [0,1) lands on top, at the full internal precision. It is pseudo-random &mdash; fine for sampling and playful mischief, no good for anything that needs real randomness.

`;
