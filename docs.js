/* PocketRPN documentation - the Help chapters and the About / Welcome copy.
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

   Markup the app understands (rules and rationale at md() in index.html):

     blank line          new paragraph
     ## Heading          section heading
     **text**            bold - key names and literals
     _x_                 italic - variables (needs whitespace/punctuation before)
     [Help](#h_sto)      jump to another chapter; ids are the @names below
     [text](https://..)  external link, opened in a new tab
     <br>                line break inside a paragraph
     <sup> <sub> <b> <i> raw, for what the above cannot say (x<sup>y</sup>)

   HTML entities work as-is (&rarr; &times; &nbsp;). Any other tag is escaped and
   reads as the text typed. '@name' alone on a line opens a document; the name is
   the MENU_TREE key and what links point at, so renaming one moves a chapter.

   Rewriting this copy needs nothing else of you: run gjs tools/docs-test.js after
   editing and it checks structure, links and rendering against whatever the text
   now says. It deliberately does not compare the wording to a stored snapshot -
   see the --golden option in that file for what that comparison is for.
*/
var RPN_DOCS = String.raw`
@welcome
## Welcome card

A fresh or freshly reset calculator prints a short slip on the stack
display: the **PocketRPN** name and **Press Menu for help.** It is a
notice, not a mode &mdash; every key works normally while it shows, and
any press clears it *and* does its usual job (the digit 7 still lands
in the entry line). With no pressing it fades away after about ten
seconds; fading costs nothing, and the message returns at the next
start until the machine is actually used.

The card only ever appears over an empty calculator &mdash; your numbers
always win &mdash; and **Reset all storage** re-arms it, so a cleared
calculator introduces itself again. New to RPN? Numbers first, then the
operation; [Help](#h_navigate) (via the **Menu** key) starts from the
beginning.

@about
## PocketRPN

A stack-based scientific calculator for touchscreens. It installs to your
home screen and works offline.

It keeps far more digits internally than an ordinary calculator, so long
chains of calculations stay accurate instead of drifting. By default it
computes with 40 significant digits internally and displays 15.

Enter numbers first in natural order, then press the operator key.
**Fn** switches keys to related functions, and **Inv** selects
inverse or reciprocal functions.

@h_navigate
All results and feedback appear in the LCD display at the top. It has three
parts: a row of status indicators along the top, a scrollable stack display
(with position 0 at the bottom), and an entry / edit line below it.

## The status line

The status line includes indicators for **DEG** or **RAD** (the units
for trig functions), **SCI** or **ENG** for scientific vs engineering
notation, **DEC**, **FRA** or **MIX** for the [fraction view](#h_frac),
and **ERR**, which flashes briefly when a key is refused. One indicator
from each group is always lit.

## The two mode keys

**Fn** and **Inv** change the function of various keypad keys.
**Fn** activates a related function, relabelling the key and turning it
purple, whereas **Inv** selects an inverse or reciprocal function,
highlighting the key edge with a red glow. Both are lock-style keys that
light a small green dot while active and can be used together.

## How many digits you see

The calculator keeps far more digits than it shows &mdash; 40 internally,
15 on the display by default, both set under **Preferences**. A number
switches to scientific notation at two cutoffs, also in
**Preferences**: past _Large &rarr; sci at_ integer digits
(default 15, so a 20-digit integer reads
**1.23456789012346e+19** rather than filling five places with zeros
that were never in the number), or past _Small &rarr; sci at_ leading
zeros (default 5, so 0.00052 stays plain while 0.0000001 reads
**1e-7**). Values inside both cutoffs stay plain, including a decimal
rounded to the display width.

**Engineering** notation (**Sci/Eng**, reached with **Fn** on **Deg/Rad**)
keeps exactly these same cutoffs &mdash; it only rewrites the exponent of
anything already scientific to a multiple of three, and leaves plain numbers
plain.

None of this loses anything: recall (**Edit**, **RCL**, **Lst X**)
hands back every stored digit in full, so a value can be examined and put
back unchanged.

The edit window keeps that promise by default &mdash; it shows the whole
number, never an abbreviation. If long runs of zeros are harder to read
than an exponent, **Edit zeros &rarr; sci** changes that: once a
number's placeholder zeros pass the cutoff, recall writes it in exponent
form (**2e+19**) while numbers made of real digits stay written out
(**12345678901234567891**). Every significant digit is still there and
the value goes straight back unchanged; **Off**, the default, never
abbreviates.

## Copying a number out

**Tap a number in the stack** to copy it &mdash; what it displays,
exponent and all &mdash; and the **CPY** lamp confirms. (If the row is
narrow and the number was shortened to fit, the copy is still what the
number would show at full display precision; zoom out or pick a flatter
glass shape to see those digits on screen too.)
**Tap the level number** at the left of the row instead for a deep
copy: every stored digit in full, even the ones past what the display
shows; the **FULL** and **CPY** lamps confirm that one.
Copying never changes the stack or the entry line.

The little box at the left of the **edit line**, under the level
numbers, does the same deep copy for what you are typing &mdash; press it,
or **Ctrl-C**. With nothing typed it copies the top of the stack, so it
is never a dead key. It sits on the edge, outside the scrolling digits, so
it stays put while a long number slides underneath.

## Pasting a number in

**Hold your finger in the edit line** to paste at the cursor, or press
**Ctrl-V**. Only the digits are taken &mdash; spaces, commas and any
other text are dropped, and an exponent keeps its sign, so
**-1.5e-3** arrives whole. It lands wherever the cursor is, not at the
end, and the next digit you type carries straight on from it.

## Pinch to resize the display

The stack display supports finger scrolling, and the entry window scrolls
side to side when it holds more digits than fit. Pinch to zoom cycles the
stack from 3 to 6 rows, with the font size adjusting to match. The LCD panel
itself never changes size, only the type inside it.

On a desktop, **Ctrl + mouse wheel** over the display does the same job:
scroll **up** to zoom in (fewer, bigger lines) and **down** to zoom out
(more, smaller ones) &mdash; the direction a pinch-out takes. A trackpad
pinch inside the browser window arrives as this very gesture, so laptop and
mouse share one control. Without Ctrl the wheel keeps doing what it always
did over the stack: scrolling back through history.

Zoom belongs to the stack alone: while a menu or the welcome slip covers the
display, pinch and Ctrl + wheel deliberately do nothing &mdash; the page never
zooms under your fingers. Menu text sizes itself to fit.

## Entering and editing numbers

Numbers you enter appear in the edit line of the display. Editing is done
with **&larr;** and **&rarr;** to move the cursor and **⌫**
to delete to the left; the sign is toggled with **&plusmn;**.

**Tap anywhere in the edit line** to put the cursor under your
finger &mdash; no need to walk it over a digit at a time. Hold either
cursor key and it repeats, so crossing a long number takes one press.
Holding in the edit line still selects the whole number as before.

Long numbers scroll the line left and right, marked with an ellipsis
**&hellip;** at the edge. Moving the cursor auto-scrolls to keep it in
view, and you can also drag the line with a finger.

**C** clears the entry line. **Fn** on the same key turns it into **AC**, which
clears the stack as well &mdash; shown in gold letters rather than the usual white,
because it is the one key here that throws work away. Neither clears the storage
registers or any saved settings.

## Three kinds of keys

**Arithmetic keys** (**&divide;** **&times;** **&minus;**
**+** and **xʸ**) take two numbers off the stack and return the
result to position 0.

**Function keys** (**sin**, **log**, **&radic;x**, **1/x** and
their relatives) take one number off the stack and push the answer back,
though a few take two; those are labelled with _x_ and _y_.

**Stack keys** rearrange, copy, or delete the numbers in the stack window
without calculating anything. They sit on the top row of the keypad, and
are covered in the next two sections.

@h_stack
An RPN calculator uses a stack as its working memory. A stack is a list of
numbers where new values are added to one end (**pushed**) and taken off
from that same end (**popped**) in last-in, first-out order. That active
end is called the **top** of the stack.

You never have to say which two numbers to combine: they are simply the top
one and the one below it, so a key only ever has to name the operation.

## Reading the stack display

The stack is displayed bottom-up, like a terminal window. Position **0**,
the logical top of the stack, sits directly above the entry line, with
positions **1**, **2**, and so on stacked upward and labelled along the
left edge. Positions count from the top, so 0 is always the newest number.
When a value is popped, everything above it drops down a slot: what was
position 1 becomes position 0. The stack has no fixed size &mdash; it holds
as many numbers as you need.

## Why use a stack?

On a standard calculator, chaining multi-step calculations means writing
intermediate answers down or juggling memory keys. With a stack, your
intermediate results stay right on screen in the order you created them,
ready for the next operation—or ready to be copied with keys like
**dup** and **over**. There are no brackets to plan out either: the
order you enter the numbers is what fixes the calculation.

## Entering numbers and auto-push

To place a number onto the stack, key it in and press **ENTER**. However,
if you are about to press an operator or function key (like **&times;**
or **&radic;x**), you do not need to press **ENTER** first—any number
in the entry line is pushed onto the stack automatically before the
calculation runs.

For example, instead of entering **2 &times; 3 =**, you press
**2** **ENTER** **3** **&times;**. Pressing **&times;**
pushes **3** for you and immediately multiplies the two numbers.

**ENTER** with an empty entry line does nothing. To copy the number that
is already on top, use **dup**.

## Keys that need two numbers

A key that takes two numbers removes the top two and puts one answer back in
their place, so there is no equals key to press &mdash; the answer appears as
soon as you press the operation. Order matters, and there is only one rule:
the number you entered first is the number used first, exactly as you would
read it out loud. **7 ENTER 2 &minus;** gives 5, while **2 ENTER 7 &minus;** gives
&minus;5, and **60 ENTER 4 &divide;** gives 15. Every two-number key works
that way, including the ones labelled with _x_ and _y_: enter
_x_, then _y_, then the key.

If they go up in the wrong order, **swap** exchanges them before you press
the key. If the stack holds only one number to begin with, the key is refused
and **ERR** flashes.

## Orange highlight &amp; cursor placement

When position 0 holds the result of a calculation, its row highlights in
orange; values pushed with **ENTER**, recalled from a register, or moved
by stack keys stay unhighlighted.

A value placed in the entry line that is too long to fit &mdash; **&pi;**,
**e**, or a recall &mdash; shows its leading digits with the cursor at the
far left, so you see the start of the number rather than its tail.

@h_stackkeys
The top row of buttons moves numbers around the stack without doing any arithmetic with them.
Each key below is shown as "before &rarr; after", reading from deeper in
the stack to the top, so the rightmost number in each group sits at
position 0.

## The plain keys

**dup** copies position 0.<br>
5 &rarr; 5&nbsp;&nbsp;5. Useful when a number is needed twice:
**9 dup &times;** gives 81.

**over** copies from position 1 and inserts it into position 0.<br>
3&nbsp;&nbsp;7 &rarr; 3&nbsp;&nbsp;7&nbsp;&nbsp;3. Keeps a deeper number in
reach while you work with the top one.

**swap** exchanges position 0 and position 1.<br>
3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3. Fixes two numbers entered in the
wrong order.

**roll&darr;** moves every number down one slot, wrapping the old
position 0 around to the deepest end of the stack (**Inv** gives
**roll&uarr;**, moving in the opposite direction).<br>
1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr; 3&nbsp;&nbsp;1&nbsp;&nbsp;2. Brings a
deeper number to the top without disturbing the order of the rest.

**drop** deletes position 0.<br>
4&nbsp;&nbsp;9 &rarr; 4.

## Under Fn and Inv

**nip** (**Fn** on **dup**) deletes position 1 instead of position 0.<br>
4&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 4&nbsp;&nbsp;2.

**tuck** (**Fn** + **Inv** on **dup**) copies position 0 and
inserts the copy between positions 1 and 2.<br>
3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3&nbsp;&nbsp;7.

**n pick** (**Fn** on **over**) copies the number at a given
position up to position 0. Enter the position number first: it is consumed,
and a copy of that slot is placed on top.<br>
8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;2 &rarr;
8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;8 (position 3 held 8, and the 2 was
consumed by **n pick**).

**rot&darr;** and **rot&uarr;** (**Fn**, and **Fn** + **Inv**,
on **swap**) roll only the top three numbers, leaving anything deeper
untouched &mdash; a short **roll&darr;**.<br>
rot&darr;: 9&nbsp;&nbsp;1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr;
9&nbsp;&nbsp;3&nbsp;&nbsp;1&nbsp;&nbsp;2. rot&uarr; puts it back.

**n roll&darr;** and **n roll&uarr;** (**Fn**, and **Fn** +
**Inv**, on **roll&darr;**) roll only the top _n_ numbers; the
count is consumed first.<br>
1&nbsp;&nbsp;2&nbsp;&nbsp;3&nbsp;&nbsp;4&nbsp;&nbsp;3 &rarr;
1&nbsp;&nbsp;4&nbsp;&nbsp;2&nbsp;&nbsp;3 (rolls the top three and leaves 1
in place).

**n drop** (**Fn** on **drop**) deletes _n_ numbers at once;
the count is consumed first.<br>
7&nbsp;&nbsp;8&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 7.

**depth** (**Fn** + **Inv** on **drop**) pushes the current
number of stack levels onto position 0.<br>
4&nbsp;&nbsp;9 &rarr; 4&nbsp;&nbsp;9&nbsp;&nbsp;2.

## Edit

**Edit** pulls position 0 down into the entry line, off the stack, where
you can move the cursor and correct digits; **ENTER** puts it back. It
comes across at full internal precision rather than the rounded digits on
screen, so nothing is lost while you work on it.

Edit always takes the newest number, so a number still in the entry line goes
up onto the stack first and comes straight back down again: nothing you have
typed is ever discarded, and **Edit** makes no visible change until the
entry line is empty.

## Lst X

**Lst X** (**Fn** on **Edit**) recalls the value that sat at
position 0 before the last calculation.  It loads into the entry line
so you can adjust it as needed and recalculate:

**3 ENTER 8 &times;** gives 24. Pressing **Lst X** brings back 8,
which you can reverse with **&divide;** giving 3, then **Lst X** brings
back 8.
Now you can repeat the calculation with **+** instead.

Only calculations update **Lst X**; copying, rolling, and dropping leave
it unchanged.

@h_trigpow
Each of these keys has up to four labels: the one printed on it, one under
**Fn**, one under **Inv**, and one with both. Most work on stack position 0
and put one answer back; keys labelled with both _x_ and _y_ use
position 1 and position 0.

## Trigonometry

**sin**, **cos**, and **tan**, with inverse functions **asin**,
**acos**, and **atan** under **Inv**; hyperbolic functions
**sinh**, **cosh**, and **tanh** under **Fn**; and inverse
hyperbolic functions **asinh**, **acosh**, and **atanh** with
both.

The angle unit is set by **Deg / Rad**: degrees (360 in a full turn) or
radians (2&pi; in a full turn). The active unit shows at the top of the
display as **DEG** or **RAD**.

Quarter turns give exact answers in either unit: **90 sin** is 1,
**180 sin** is 0, and in radians **&pi; sin** is 0 and **&pi;/2 sin**
is 1 when &pi; comes from the **&pi;** key. A quarter turn is recognized
as such only up to the register's own digits, so a typed approximation
keeps its honest value: **3.14 sin** is about 0.00159, not 0.

## Powers and roots

**&radic;x** square root, **x&sup2;** squared (**Inv**),
**&#8731;x** cube root (**Fn**), **x&sup3;** cubed (**Fn** +
**Inv**).

**1/x** reciprocal: 1 divided by the number. Under **Fn** it is
**n!**, the factorial &mdash; **5 n!** is
5 &times; 4 &times; 3 &times; 2 &times; 1 = 120. A whole number uses the
exact product, so every digit of **20 n!** is right; a fraction or a
negative number goes through the gamma function instead, so
**0.5 n!** is 0.886226925452758 (= &radic;&pi; / 2). Only a _negative_
_whole_ number is refused, because the function has no value there.

Under **Fn** + **Inv**, the same key is **!x**, the inverse factorial:
it answers &ldquo;which number&rsquo;s factorial is this?&rdquo;
**24 !x** gives 4, and **120 !x** gives 5. A value that is not a
factorial keeps its decimal, which _is_ the answer: **!100** is
4.89251869634377, because 4.8925… factorial is 100. When the answer
comes back a whole number it is because putting that number back
through **n!** reproduces what you started with &mdash; the calculator
checks its own round trip before rounding away a decimal. Both
directions compute at the full internal precision, so a round trip of
**n!** then **!x** returns a non-whole number unchanged: **2.3 n! !x**
is 2.3.

## The x<sup>y</sup> key and its two partners

Each of these three faces solves for one of the unknowns in
_x_<sup>_y_</sup> = _result_. Enter _x_ first, then
_y_, then the key.

**x<sup>y</sup>** &ldquo;x to the y&rdquo;: **2 ENTER 3 x<sup>y</sup>**
gives 8.<br>
**<sup>x</sup>&radic;y** (**Inv**) &ldquo;the xth root of y&rdquo;:
**3 ENTER 8 <sup>x</sup>&radic;y** gives 2, because 2 &times; 2 &times; 2
is 8.<br>
**log<sub>y</sub>(x)** (**Fn**) &ldquo;log of x to the base y&rdquo;:
**8 ENTER 2 log<sub>y</sub>(x)** gives 3, because 2 to the power 3 is
8.

## Logarithms and exponentials

**ln** natural logarithm, **e<sup>x</sup>** (**Inv**) _e_
raised to the power of the number, **&Gamma;(x)** (**Fn**) the gamma
function, and **inv&Gamma;** (**Fn** + **Inv**) its inverse.

**&Gamma;(x)** is one _less_ than the factorial on whole numbers:
**5 &Gamma;(x)** gives 24 (= 4!), because &Gamma;(_x_) = (_x_ &minus; 1)!.
It fills in the gaps between the factorials for any other number
(&Gamma;(1.5) is 0.886226925452758), and it is undefined at zero and the
negative whole numbers, where it asks for a division by zero.

**inv&Gamma;** runs that back the other way: it answers &ldquo;what number
has this gamma?&rdquo;. **24 inv&Gamma;** gives 5. Gamma turns around on its
way down and comes back up, so an inverse has to pick one side, and this
picks the rising one: **1 inv&Gamma;** is 2 rather than 1, and nothing
below 0.8856031944108887 &mdash; the bottom of the turn &mdash; has an
answer at all.

**log** logarithm base 10, **10<sup>x</sup>** (**Inv**) 10 raised
to the power of the number, **log<sub>2</sub>** (**Fn**) logarithm
base 2, and **2<sup>x</sup>** (**Fn** + **Inv**) 2 raised to the
power of the number.

The **Inv** labels undo their partners: **ln** followed by
**e<sup>x</sup>** returns the original number.

@h_other
## Percent

**%** divides by 100: **50 %** gives 0.5. **&times;100** (**Inv**
on **%**) multiplies by 100, undoing it exactly.

To take a percentage of a number, convert the percent and multiply. For 18%
of 240, type **240 ENTER 18 % &times;**.

## Percent change

**%&Delta;** (**Fn** on **%**) gives the percentage change between
two values, with the old value entered first and the new value entered second. Some
calculators label this key % CHG.

**30 ENTER 45 %&Delta;** gives 50. A decrease comes out negative:
**45 ENTER 30 %&Delta;** gives &minus;33.33.

## Pi

**&pi;** enters pi. It acts like a typed number, so the value placed in the
entry line can be edited further.

It loads with full internal precision &mdash; more digits than the display
can show at once. The **&hellip;** marker and sideways scrolling reveal
the rest, and every digit is kept.

Euler's number has no key of its own: it lives in the
[constants library](#h_consts) under **Menu** &rarr; **Constants** &rarr;
**Math**, where it arrives with the same full precision and the same editable
entry line.

## EE &ndash; Enter Exponent

**EE** stands for &ldquo;times ten to the power of&rdquo; and lets you
enter very large or very small numbers without typing strings of zeros. It
inserts a small **e+** into the entry line, and the digits typed after it
become the exponent.

**2 EE 3** is 2000. For 0.00006, type **6 EE&minus; 5**.
**EE&minus;** (**Inv** on **EE**) starts a negative exponent, and
also flips the sign of an exponent already entered.

## Angle unit and notation

This one key carries both display modes, because both keep a lamp in the status
line. Normally it reads **Deg/Rad** and sets the angle unit for the trigonometric
functions; under **Fn** it reads **Sci/Eng** and toggles between
scientific and engineering notation.

Either way **the word that is lit is the mode you are in** &mdash; left word
green, right word blue, on both pairs &mdash; so the key tells you what pressing
it will change _and_ what it will change from. The same two modes light in the
status line above the stack (**DEG**|**RAD**, **SCI**|**ENG**), and the key and
the lamps are repainted together, so they cannot drift apart.

Scientific notation puts one digit before the decimal point; engineering
notation forces the exponent to a multiple of three (such as 10E+24 or
12.3E&minus;9), matching unit prefixes like kilo-, milli-, and micro-.

@h_frac
**Fraction view** changes how the stack *writes* a value &mdash; decimal,
mixed number (**1&frac34;**), or improper fraction (**7/4**) &mdash; without
ever changing what the value *is*. A single lamp names the live choice:
**DEC**, **MIX** or **FRA**; it never goes dark. Cycle it with **Fn** on the
cursor keys. Under **Fn** their caps stop being arrows and name the mode the
press **lands on**: whichever of **DEC**, **MIX** or **FRA** a cap reads is
what the view becomes, so the two keys always offer the other two modes, and
they recaption themselves with every cycle. The right-hand key steps forward
around the ring DEC&rarr;MIX&rarr;FRA and the left steps back (three modes, so
any one is a single press away). That is the only control for it: there is
no row under **Preferences**, because the lamp already names the live mode and these
keys change it in one press &mdash; a menu entry would be a second door on one choice,
reachable only by stopping the calculation you are in the middle of.

A value shows as a fraction only when it *is* one: the stored digits must
be exactly p/q within the internal guard digits, with both p and q fitting
six digits. Division is the natural source &mdash; **3 ENTER 5 DIV** shows
**3/5**, and even a chain like **1 ENTER 3 DIV 1 ENTER 7 DIV +** recovers
**10/21** from forty stored digits. Computed irrationals (**&radic;2**,
**pi**, **e**) have no fraction inside the guard digits and always stay
decimal &mdash; the display never invents one. And a typed decimal is taken
at its word: **0.142857** *is* 142857/1000000, not 1/7, so it stays decimal
rather than showing a lie or a monster.

Fraction view is presentation only, everywhere it touches. The entry line
and **Edit** always show the decimal value (as they do for every recall);
tapping a stack level's number copies what you see &mdash; the fraction text
&mdash; while tapping its position label copies the full-precision decimal.
Sessions and registers store decimals, so switching views never changes
anything saved. The *choice of view* is remembered too, under
**Menu &rarr; Preferences &rarr; Stored settings &rarr; Remember fraction**;
turn it off and every launch starts back at Decimal.

@h_sto
The ten registers (**0**&ndash;**9**) are named slots for keeping a
number &mdash; a constant in a long calculation, or an answer not yet ready
to use. They are separate from the stack and unaffected by values being
pushed and dropped.

## Storing

**STO** followed by a digit key copies stack position 0 into that register
(pushing any number in the entry line first). The value stays on the stack;
storing copies rather than moves.

## Recalling

**RCL** (**Inv** on **STO**) followed by a digit key loads that
register into the entry line, where it can be checked, edited, pushed with
**ENTER**, or used immediately by pressing an operator key.

## Which registers hold a value

While **STO** or **RCL** is waiting for a digit, each digit key shows a
corner marker reading _Sto_ or _Rcl_. Orange means the register
holds a value, and grey means it is empty &mdash; so a **RCL** that
appears to do nothing was aimed at a grey register.

## Stack-named registers: SSTO and SRCL

The digit keys reach only registers **0**&ndash;**9**. **Fn** on **STO** gives
**SSTO**, and **Fn**+**Inv** gives **SRCL**: both take the register _number from the
stack_ instead of from a key, so any whole number names a register &mdash; 42, 100, or a
negative one. Neither arms anything and neither shows tags; press once and it happens.

**SSTO** wants two levels: the value below, the register number on top. It stores and
consumes **both**, so **777 ENTER 42 ENTER SSTO** leaves the stack as it was before those
two numbers and holds 777 in register 42. **SRCL** consumes the number on top and puts
the stored value back in its place, leaving the stack depth unchanged.

Unlike their namesakes: SSTO does _not_ leave the value behind (it is a complete
instruction, not an arming step), and SRCL pushes to the stack rather than writing the
entry line, so it cannot be edited before use &mdash; use **RCL** when you want that.

A register named this way is the same register the digit key would name: **3 SSTO** and
**STO 3** both fill register 3. Registers outside 0&ndash;9 have no key and no tag, so
they are visible only through SRCL.

Every failure &mdash; too few levels, a register number that is not a whole number, an
empty register &mdash; flashes **ERR** and changes _nothing_: the stack keeps every level
it had. In particular a failed SRCL leaves its own register number sitting there ready to
be corrected, rather than consuming it along with the mistake.

## Clearing

While **STO** is waiting, **.** shows a _Clear_ marker: press
**.** then a digit to empty that single register, or press **⌫**
(marked _Clear 0-9_) to empty the ten keyed registers at once.

That key covers **registers 0&ndash;9 only**. Registers named by **SSTO** beyond
those ten are not touched &mdash; nothing is emptied that you cannot see, because in
clear mode every digit key already shows whether its register holds a value (orange) or
is empty (grey), and the tags stay put so you watch them dim. The name says exactly what
it does: _0-9_, the ten digits on the keys in front of you.

To empty **every** register, including any SSTO number, use **Menu** &rarr;
**Registers&hellip;** &rarr; **Clear all registers**. That one asks twice, precisely
because it can remove values no key and no earlier screen ever showed you.

**AC** (**Fn** on **C**) does not clear registers &mdash; it clears the stack, while
stored values remain. These settings persist between app restarts, which
can be controlled under
**Menu** &rarr; **Preferences** &rarr; **Stored settings**.

@h_regs
The **Registers** screen (**Menu** &rarr; **Registers&hellip;**) lists every register that
holds a value, so you can see what is filed away without recalling one at a time. It
includes the registers named by **SSTO**, which have no key of their own and would
otherwise be invisible.

The list is read fresh every time it is drawn, so a value stored with **SSTO** appears as
soon as you reopen the screen. Rows are ordered by register number, negatives first. A
register holding nothing is simply not listed &mdash; there would be nothing to recall and
nothing to clear &mdash; and when no register holds anything at all, the screen says so.

## Recalling

Tap a row (or move to it and press **OK**) to recall that register. The value is **pushed
onto the stack**, which differs from **RCL**'s habit of writing the entry line: a browser
is where you go looking while something else is half-typed, and overwriting an entry line
you were still editing would destroy it. A push cannot clobber anything, and a number
already being typed is committed first, so it lands below the recalled value.

## Clearing one register

Each row carries a small **&times;** at its right edge. That clears just that register and
leaves you in the list, so several can go in a row. The **&times;** is a separate target
from the row itself: tapping the row recalls, tapping the **&times;** clears, and neither
can happen by accident on the way to the other.

**Inv** on **C** does the same job without leaving the calculation: **SCLR** consumes the
number on top of the stack as a register name and clears that register, pushing nothing
back. Clearing an empty register **succeeds** &mdash; the register is empty afterwards,
which is what was asked for &mdash; so no error is reported and the number is still
consumed. Only something that cannot name a register (a fraction, or **NaN**) flashes
**ERR**, and then nothing at all is consumed, leaving the number there to be corrected.

## Clearing everything

The last row is **Clear all registers**. It empties the ten keyed slots and every wider
number **SSTO** ever named. Because it takes everything, it asks twice: the first **OK**
becomes a red **OK again to ERASE**, and only the second press executes. Back, Exit, or
walking away before that second press leaves every register untouched.

Neither kind of clearing touches the stack, the entry line, or any setting.

@h_menu
The **Menu** key, second from the left on the second row beside **C**, opens the
**Menu**. It takes over the display while the stack
waits underneath until you leave. Besides **Preferences** and this help,
it holds the [constants library](#h_consts), the **Registers** browser, and

**Menu** is drawn with a rounded ring inside the key &mdash; marked by shape rather
than by another colour, since every hue on the keypad already means something.

The top row of the keypad becomes five softkeys: **Exit**, **Back**,
**▲**, **OK**, and **▼**. Tap a line directly to open it, or move
with **▲** and **▼** and press **OK**. Screens longer than the
display scroll by dragging; subpages also carry a **&lsaquo; back**
heading. When editing a setting &mdash; typing a number, or moving a
choice with **▲** and **▼** &mdash; nothing is stored until you press
**OK**, and **Back** reads **Cancel** there because leaving
discards the change.

## Preferences

**Display digits** (1 to 30) sets how many digits are shown.
**Internal digits** (8 to 64, never fewer than display digits plus two)
sets how many digits every number keeps internally; those extra guard digits
keep long chains of calculations accurate instead of drifting. Changing
either setting affects new calculations &mdash; existing stack values keep
the precision they were computed at.

Notation has no row here: it is set with **Sci/Eng** (**Fn** on **Deg/Rad**), which
also shows which of the two is live. See [Angle unit and
notation](#h_other).

[Fraction view](#h_frac) has no row here either, for the same reason: **Fn** on a
cursor key cycles it, and the status lamp reads **DEC**, **MIX** or **FRA**.

**Large &rarr; sci at** and **Small &rarr; sci at** set when a number
switches to exponent form: the first is the most integer digits a plain
number may occupy, the second the zeros tolerated after the decimal point
before a small number goes scientific. Both notations honour the same
cutoffs &mdash; engineering only rewrites the exponent of anything already
scientific. **Edit zeros &rarr; sci** is separate: it lets a recall into
the edit window write an exponent once placeholder zeros pass the cutoff
(turning 20000000000000000000 into **2e+19**), and defaults to
**Off**, where recall always spells every digit out.

## Screen

The **Screen** submenu holds how the glass looks. **LCD brightness**
and **LCD contrast** are five-step controls, and **3** on each is the
factory look: level 1 dims or fades, level 5 brightens or sharpens. Move
with **&#9650;** and **&#9660;** to preview the change right away,
**OK** keeps it, **Cancel** puts it back. Only the display dims &mdash;
the keypad stays as it is.

**Stack lines** (3 to 6) lives here too; it mirrors zooming the display
&mdash; pinch on mobile, Ctrl + wheel on desktop &mdash; so the two always
stay in sync. Zooming is the intended way to change text size: fewer lines
means a taller row and bigger digits, more lines means smaller digits and
more history.

Everything inside the glass scales with its width, so at a given stack-line
setting the display shows the same number of lines and the same number of
digits per line whatever the window size &mdash; a larger screen is a larger
picture of the same calculator, not a different one. The edit window's digits
stay a little bigger than the stack's at every size. Only zooming changes how
many digits fit, never resizing the window.

A number too long for its row is never cut off or dotted out: it is written
with fewer significant digits until it fits, and regains them when you zoom
to fewer lines or choose a flatter shape. The full value is always stored,
untouched &mdash; shortening is display only. In fraction views the same rule
applies one level up: a mixed or improper fraction that would not fit falls
back to decimal.

**Glass shape** sets the proportions of the display panel itself, as a
width-to-height ratio &mdash; **7:4** is the default and what the layout was
designed around. Everything else follows from it: a flatter glass leaves
more room for the keys, a taller one prints BIGGER digits &mdash; the panel
divides its height among the history lines plus the entry line, so shape and
line count are two dials on the same size, and pinch brings digits back down
after choosing a taller glass. Move with
**&#9650;** and **&#9660;** to preview each shape immediately, **OK** keeps it,
**Cancel** puts it back. Every portrait shape is offered: all six fit the
single-column layout, so no choice here can strand the keypad off the bottom
of the screen.

**Shape (landscape)** is the same control for when the phone is turned on
its side, where the glass is only half the screen width &mdash; and shares a
much shorter screen with the function keys. Landscape therefore offers a
fixed set of the three **flattest** shapes: **2:1**, **12:5** and **14:5**.
**12:5** is the default; **2:1** is the tallest shape landscape can host,
and prints the biggest digits there. Taller shapes (7:4 and up) are simply
not on the menu in landscape &mdash; a fixed list, not a measurement, so what
you see offered is always what fits.

On a desktop browser the whole calculator scales down as you make the
window shorter, so keys stay reachable at any window size.

## Key vibration

When **On**, each key gives a short tick the moment it is
pressed. A press that lands in the gaps between keys presses
nothing and stays silent. Sliding off a key cancels it &mdash;
silently, like any app button &mdash; and holding one down is
just a slow press: it registers when you let go. Phones without vibration support
(including iPhone) have no way to feel this and stay quiet.

## Stored settings

Individual switches control what the calculator remembers across sessions:
display size, degrees or radians, notation, registers, and the stack.
Turning an item off starts it fresh on next launch.

**Reset all storage** erases every saved setting, register, and stack
value on this device and resets the calculator; it requires **OK**
twice. A cleared calculator re-arms its [welcome card](#welcome), so
the first-run slip returns until a key is pressed.

## Status indicators and ERR

**DEG** or **RAD** shows the active angle unit, set with
**Deg / Rad**. **SCI** or **ENG** shows the active notation (see
**Angle unit and notation** under **Other keys**), toggled directly without
opening the menu by **Sci/Eng** (**Fn** on **Deg/Rad**). **DEC**, **FRA** or **MIX**
shows the [fraction view](#h_frac) (**Fn** on a cursor key cycles it).
One indicator from each group is always lit.

**ERR** flashes briefly when a key is refused &mdash; such as taking the
square root of a negative number or dividing by zero &mdash; leaving nothing
changed at all: the stack keeps every level, and a number you had been typing
is handed back to the entry line rather than swallowed.

Nothing interrupts you with a window when that happens. The reason the key
refused is kept instead, and **Menu** &rarr **Last error** lists the most recent
ones newest-first; hovering **ERR** while it is lit shows the same text without
leaving the calculation.

@h_consts
The **Constants** library (**Menu** &rarr **Constants**) keeps numbers
worth having on tap, in submenus by discipline: **Math**, **Physics &
Mechanics**, **Electromagnetism**, **Chemistry**, **Engineering**,
**Conversions** and **Time**. Each row shows a live preview of its
value, and every value carries its own description page &mdash; so the
library documents itself, and this chapter deliberately does not list
it.

## Inserting

Tap a row (or move to it and press **OK**) and the full-precision value
lands in the entry line &mdash; more digits than the preview shows,
as many as **Internal digits** keeps &mdash; and the menu closes. The
number then behaves like any other: push it with **ENTER**, or press an
operator to use it at once. If the entry line already holds a number
being typed, that number is pushed first &mdash; like any function key,
a constant never splices itself into a value in progress (a lone minus
counts as the start of the constant, not as a value). The **π** and **e**
keys remain the fast path for those two; the library is where everything
else lives.

## Asking what a value is

Every row carries a **?** at its right end. Tap it &mdash; or reach it
with the right cursor key, hardware **&rarr;** included &mdash; to open
that value's description page: symbol, every digit held at the current
precision, a plain-language definition, its units, and where the digits
come from (defined, derived, or measured, with the published
uncertainty where it applies). **Back** or the left cursor key closes
the page without leaving the list.

## Labels and units

Conversion rows state their pair in the label, target per source:
**Inch (cm/in)** inserts 2.54, because multiplying inches by it lands in
centimetres. To go the other way, divide &mdash; or **1/x** the factor
and multiply. What gets inserted is always a plain number: the label's
units say what the number means, but nothing in the calculator tracks
units between keys.
`;
