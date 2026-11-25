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

   Two structures live in this file. RPN_DOCS below is the chapter stream -
   the Help pages and the About copy, parsed by parseDocs() in md.js. After
   it, RPN_DOC_ENTRIES is the in-menu entry registry: the settings hints and
   the ? pages of the constants and functions libraries, keyed by their
   MENU_TREE ids. app.js reads the entries through DE() and the chapter test
   (tools/docs-test.js) checks both files against each other, so an entry and
   the screen that shows it cannot drift apart. The entries are JSON strings,
   not String.raw copy: the writer escaped them, so edit their wording freely
   but keep quotes and backslashes to whatever the JSON allows.
*/
var RPN_DOCS = String.raw`
@about
## PocketRPN

PocketRPN is a precision scientific calculator designed for phones, desktops, and tablets, drawing inspiration from the legendary RPN machines of the late 20th century. [@web: The fully functional calculator is embedded to the side, all operations run local in your browser.] Operating entirely offline, the engine maintains an internal precision of 40 digits (expandable to 64) and presents 15 on the display.

The keypad interface consists of a set of base functions, with inverse functions exposed via **Inv**, and related functions in that family exposed by **Fn** with their inverse functions accessed by **Fn** + **Inv** as a general layout rule. This makes it easy to find the function you are looking for. The stack manipulation suite includes the classic RPN standards alongside advanced tools like n pick, rot&darr;, n roll&darr;, nip, and depth, bridging the gap between traditional calculators and the logic of Forth and PostScript.

## The RPN Paradigm

Reverse Polish Notation (RPN) allows you to enter values in the order they are read, followed by the operation to be performed. Because each operator consumes its required values and immediately pushes the result back onto the stack, complex calculations flow naturally without the need for parentheses or an equals key.

While the values follow their reading order, the operators are applied based on the logic of the calculation. For example, in the expression **2 + 3 / 8**, the division must occur before the addition. Consequently, the input sequence is **2 ENTER 3 ENTER 8 / +**, resulting in **2.375**. In cases where the reading order and the order of application align, such as **1 / 2 + 8**, the sequence simply follows the line: **1 ENTER 2 / 8 +**, yielding **8.5**.

For those who prefer traditional input, the instrument also supports an **Algebraic entry mode**. In this mode, the entry line accepts standard mathematical expressions, handling operator precedence automatically. [@web: For a detailed exploration of the stack, Algebraic mode, and the built-in libraries, navigate to **Menu** &rarr; **Help**.]
@h_navigate
All operational feedback and results are centralized in the LCD at the top of the instrument. This display consists of three primary regions: the status annunciator, a scrollable stack with position 0 situated nearest the entry line, and the entry/edit line at the bottom. To ensure an uninterrupted workflow, the interface is designed without pop-ups or modal windows; should a key be pressed that cannot be executed in the current state, the machine refuses the input and the **ERR** annunciator flashes.

## The Status Annunciator

The top line of the display provides critical state information via a series of indicators. Each bed carries its own set of lamps: the scientific strip holds the angular unit (**DEG** or **RAD**) used by trigonometric functions, the notation style (**SCI** or **ENG**), the numeric format (**DEC**, **FRA**, or **MIX** for the [fraction view](#h_frac)) and the entry-mode lamp, while the programmer strip holds the word width, the bit-cursor readout and the overflow lamp. In each pair exactly one indicator remains lit to signal the active setting; the paired words run together on the strip, because only one of each pair can ever light. The entry-mode lamp is ONE shared slot whose word names the mode &mdash; **ALG** ([algebraic](#h_alg)) or **CMD** ([command line](#h_cmd)) &mdash; lit only while that mode is live and dark during standard RPN operation. The overflow lamp is **OVF** in the glass's accent orange: a wrap is a status, not a refusal, and red belongs to **ERR** alone.

## Mode Selection

The **Fn** and **Inv** keys act as shift-locks to expand the keypad's capabilities. Activating **Fn** selects a related function and tints the corresponding key purple; **Inv** selects an inverse or reciprocal and activates a red backlit glow at the key's edge. Both modes are indicated by a small green LED dot when armed. These keys can be used in combination to access a fourth layer of operations.

## Numeric Entry and Editing

Inputs appear in the entry line as they are keyed. The cursor may be navigated using the **&larr;** and **&rarr;** keys, which support key repeat when held, while **⌫** deletes to the left and **&plusmn;** toggles the sign of the value. Tapping the entry line allows you to position the cursor directly; dragging the cursor or using a mouse wheel enables side-scrolling for long numbers. While the cursor may move off-screen during a scroll, any subsequent cursor movement will automatically scroll the number to ensure the cursor is visible.

The **C** key clears the entry line. When modified by **Fn**, this becomes the **AC** (All Clear) command, which flushes the stack as well. Neither operation affects stored registers or system preferences.

## External Data Interface

The instrument provides several methods for extracting and importing data. Tapping a number in the stack copies its displayed value, including the exponent, which is then confirmed via **CPY**. Tapping the level number to the left of a row copies the full internal precision of the value; this is confirmed via **FULL** and **CPY**. To copy the current entry line—or the top of the stack if the line is empty—use the small box beneath the level numbers or the **Ctrl-C** peripheral command.

To import data, tap and hold in the entry line to paste a value, or use **Ctrl-V**. The engine filters the input to accept only digits, signs, and decimal points, ensuring that values like **-1.5e-3** are imported cleanly. Copying and pasting are read-only operations and do not alter the existing stack or entry line.

## Display Scaling and Navigation

The LCD supports dynamic scaling via pinch-to-zoom gestures, allowing you to cycle between 3 and 9 visible stack rows. As the row count increases or decreases, the font size scales down or up to fit. On desktop systems, **Ctrl + wheel** performs the same scaling, while the plain wheel scrolls through the stack history. The same two gestures work while the Menu is open, where they zoom the menu's own text (seventeen down to six body lines); the menu's text size is remembered across launches and never changes the stack behind it. A window offers only the sizes it can render distinctly - on a glass too small for the smallest size (or too large for the largest), that size is simply not offered, so every notch either changes the text or does nothing, with no invisible steps to scroll back through.

## Precision and Notation

By default, the engine computes with 40 digits of internal precision and displays 15, though both are adjustable under **Preferences** (display: 1–30; internal: 8–64). Adjustments to precision affect new calculations; values already residing on the stack retain the precision they possessed at the time of their computation.

Numeric display remains in plain format until it reaches the thresholds defined in **Preferences**: the *Large &rarr; sci at* limit (default 15 integer digits) or the *Small &rarr; sci at* limit (default 5 leading zeros). For instance, 0.00052 remains plain, whereas 0.0000001 is rendered as **1e-7**. **Engineering** notation follows these same thresholds but restricts exponents to multiples of three.

To avoid stack overflow in the display, numbers that exceed the row width are rendered with fewer significant digits. These digits become visible again when zooming out to a larger font size (lower row count). On desktop, resizing the application window will also increase the LCD width, allowing more digits to be displayed.

## Error Handling

When an invalid operation is attempted—such as calculating the square root of a negative number or calling an operator with an insufficient stack—the **ERR** indicator flashes briefly. To preserve the integrity of your work, the machine makes no changes to the stack, and any partially typed number is returned to the entry line.
@h_stack
At the heart of the instrument is the stack: a memory structure that stores working numbers in a Last-In, First-Out (LIFO) sequence. Values are pushed onto the active end—known as the **top**—and popped off from that same end. Because the operators always target the top of the stack, there is no need for parentheses or an equals key; the sequence of entry defines the calculation.

## Reading the Stack

To align the logic of the stack with the flow of input, the **top** (position 0) is situated directly above the entry line. As new values are added, they occupy position 0, and existing values are shifted upward to positions 1, 2, and so on. 

When a value is popped from the top, the remaining numbers "drop" one slot closer to the entry line: what was position 1 becomes the new position 0. The stack is dynamic and has no fixed depth, expanding to hold as many values as your calculation requires. This allows intermediate results to remain visible and accessible for subsequent operations or stack manipulation keys like **dup** and **over**.

## Entering Numbers and Auto-Push

To manually place a number on the stack, enter the value and press **ENTER**. However, the instrument is designed for efficiency: if you press an operator or function key while a number is still in the entry line, that value is automatically pushed onto the stack before the calculation executes. For example, if the stack contains **5** and you type **3** followed by **&times;**, the machine automatically pushes the **3** and multiplies it by the **5**, resulting in **15**.

Pressing **ENTER** with an empty entry line has no effect. To duplicate the current top value, use the **dup** key.

## Binary Operations

Operators that require two values (binary operators) pop the top two numbers from the stack and push a single result back in their place. The order of operations follows a simple rule: the value entered first is the first operand, and the value entered second is the second operand. 

For example, **7 ENTER 2 &minus;** results in 5, while **2 ENTER 7 &minus;** results in &minus;5. This same logic applies to all two-number keys, including those labelled _x_ and _y_: enter _x_, then _y_, then the operator.

It is important to distinguish between the order of **entry** and the order of **application**. In a written expression like **2 + 3 / 8**, the division must be applied before the addition. In RPN, this is reflected in the input sequence: **2 ENTER 3 ENTER 8 / +**, yielding **2.375**. Where the reading order and application order align, such as **1 / 2 + 8**, the sequence follows the line: **1 ENTER 2 / 8 +**, yielding **8.5**.

If two numbers are pushed in the wrong order, the **swap** key exchanges positions 0 and 1. If the stack contains fewer than two numbers when a binary operator is pressed, the machine refuses the input and the **ERR** annunciator flashes.

## Result Visualization

When a calculation is completed, position 0 is highlighted in orange to signal that it contains the result. Values pushed via **ENTER**, recalled from a register, or moved by stack keys remain unhighlighted. 

If a result—such as **&pi;** or a high-precision register recall—is too long to fit the entry line, the instrument displays the leading digits with the cursor at the far left. This ensures you see the most significant part of the number immediately, rather than the trailing digits.
@h_stackkeys
The top row of buttons provides a suite of tools for rearranging the stack without performing calculations. To visualize these operations, the stack is represented in the examples below as a sequence where the rightmost number is the top (position 0).

## Primary Manipulation Keys

**dup** duplicates position 0.
Example: 5 &rarr; 5&nbsp;&nbsp;5. This is essential when a value is required for multiple operations; for instance, **9 dup &times;** yields 81.

**over** copies position 1 and pushes it onto the top.
Example: 3&nbsp;&nbsp;7 &rarr; 3&nbsp;&nbsp;7&nbsp;&nbsp;3. This allows you to keep a deeper value accessible while you process the current top.

**swap** exchanges the positions of 0 and 1.
Example: 3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3. Use this to correct the order of two numbers entered in reverse.

**roll&darr;** shifts every number in the stack down one slot, wrapping the old position 0 to the deepest end of the stack. **Inv** activates **roll&uarr;**, which shifts the stack in the opposite direction.
Example: 1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr; 3&nbsp;&nbsp;1&nbsp;&nbsp;2. This brings a deep value to the top without disturbing the relative order of the remaining elements.

**drop** removes position 0 from the stack.
Example: 4&nbsp;&nbsp;9 &rarr; 4.

## Advanced Stack Operations

By activating the **Fn** and **Inv** modes, the top row provides more granular control over the stack's depth and composition.

**nip** (**Fn** on **dup**) removes position 1 instead of position 0.
Example: 4&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 4&nbsp;&nbsp;2.

**tuck** (**Fn** + **Inv** on **dup**) duplicates position 0 and inserts the copy between positions 1 and 2.
Example: 3&nbsp;&nbsp;7 &rarr; 7&nbsp;&nbsp;3&nbsp;&nbsp;7.

**n pick** (**Fn** on **over**) copies a value from a specific depth and pushes it to the top. Enter the desired position number first; the engine consumes the count and pushes the value from that slot.
Example: 8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;2 &rarr; 8&nbsp;&nbsp;3&nbsp;&nbsp;5&nbsp;&nbsp;8 (where position 3 held 8).

**rot&darr;** and **rot&uarr;** (**Fn**, and **Fn** + **Inv**, on **swap**) perform a rotation of only the top three numbers, leaving any deeper values untouched.
Example (rot&darr;): 9&nbsp;&nbsp;1&nbsp;&nbsp;2&nbsp;&nbsp;3 &rarr; 9&nbsp;&nbsp;3&nbsp;&nbsp;1&nbsp;&nbsp;2.

**n roll&darr;** and **n roll&uarr;** (**Fn**, and **Fn** + **Inv**, on **roll&darr;**) rotate a specified number of elements. The count is consumed first, and then the top _n_ numbers are rotated.
Example: 1&nbsp;&nbsp;2&nbsp;&nbsp;3&nbsp;&nbsp;4&nbsp;&nbsp;3 &rarr; 1&nbsp;&nbsp;4&nbsp;&nbsp;2&nbsp;&nbsp;3 (rolling the top three).

**n drop** (**Fn** on **drop**) removes multiple values at once. The count is consumed first, followed by the deletion of _n_ numbers.
Example: 7&nbsp;&nbsp;8&nbsp;&nbsp;9&nbsp;&nbsp;2 &rarr; 7.

**depth** (**Fn** + **Inv** on **drop**) calculates the current number of levels in the stack and pushes that total onto position 0.
Example: 4&nbsp;&nbsp;9 &rarr; 4&nbsp;&nbsp;9&nbsp;&nbsp;2.

## Editing and History

**edit** pulls position 0 from the stack and places it into the entry line for modification. If a value is already present in the entry line when **edit** is pressed, the instrument follows its standard protocol: it pushes the current entry onto the stack before executing the edit command. Consequently, the value in the entry line is effectively preserved, and the stack's new top value is returned to the entry line. To edit a value from the stack while the entry line is occupied, simply clear the entry line first using **C**.

Because **edit** retrieves the value at full internal precision, no rounding is lost during the process. Pressing **ENTER** pushes the corrected value back onto the stack.

**Lst X** (**Inv** on **edit**) is a convenience feature that recalls the value that occupied position 0 immediately before the last calculation. For example, if **3 ENTER 8 &times;** yields 24, pressing **Lst X** brings the **8** back into the entry line for adjustment. Only arithmetic operations update **Lst X**; stack manipulation (rolling, dropping, etc.) does not. The line modes follow the same rule: in [ALG](#h_alg) Lst X is the operand of the expression's last operation in evaluation order (see its [Evaluation Rules](#h_alg)), and in [CMD](#h_cmd) every token runs against the stack, so Lst X follows exactly as it does here.

**undo** and **redo** (**Fn** on **edit**, and **Fn** + **Inv** on **edit**) roll the machine back through the stack's own history. Every operation that moves the stack &mdash; arithmetic, a stack key, a user function &mdash; files a snapshot of the stack and Lst X just before it runs, ten levels deep at most. **undo** steps back one level and **redo** steps forward again; the two faces dim while their log is empty, so an inert key is visible before you press it. The history is one timeline: anything you do after an undo &mdash; a new calculation, a stack key &mdash; starts writing at that level and dumps the redo entries above it. The log is runtime memory, never stored: **AC** empties it, and every launch begins with a clean one. Undo reaches the stack and Lst X only &mdash; stored registers are durable and are never rolled back, and the entry line is left exactly as you typed it. A user function is a single step: its whole body rolls back at once, never instruction by instruction.
@h_trigpow
The functional keys utilize a layered interface to maximize the efficiency of the keypad. Most operations target position 0 and push a single result; however, keys that explicitly name _x_ and _y_ target positions 1 and 0, respectively. By leveraging the **Fn** and **Inv** shift-locks, the instrument provides four distinct "faces" for each functional key.

## Trigonometric Functions

The engine supports standard, inverse, and hyperbolic trigonometric operations. The angular unit&mdash;Degrees or Radians&mdash;is indicated in the status annunciator and can be toggled via the **Deg/Rad** key.

**Normal Mode:** Access standard sine, cosine, and tangent via **sin**, **cos**, and **tan**.
**Inv Mode:** Access the inverse functions&mdash;**asin**, **acos**, and **atan**.
**Fn Mode:** Access hyperbolic functions&mdash;**sinh**, **cosh**, and **tanh**.
**Fn + Inv Mode:** Access inverse hyperbolic functions&mdash;**asinh**, **acosh**, and **atanh**.

## Powers and Logarithms

The instrument provides a comprehensive suite of exponential and logarithmic tools, grouped by mathematical family.

**Normal Mode:** Provides the natural logarithm (**ln**), common logarithm (**log** base 10), and square root (**&radic;x**).
**Inv Mode:** Provides exponential growth functions **e<sup>x</sup>** and **10<sup>x</sup>**, as well as the square (**x&sup2;**).
**Fn Mode:** Provides the binary logarithm (**log<sub>2</sub>**), cube root (**&sup3;&radic;x**), and the Gamma function (**&Gamma;(x)**).
**Fn + Inv Mode:** Provides the power of two (**2<sup>x</sup>**) and the inverse Gamma function (**inv&Gamma;**).

## The Gamma Function

The **&Gamma;(x)** function extends the concept of the factorial to real and complex numbers. For any positive integer _n_, **&Gamma;(n)** is equivalent to **(n-1)!**. The **inv&Gamma;** function provides the inverse of the Gamma function for positive values, allowing for the determination of the argument that produces a specific Gamma result.
@h_other
## Utility Operations

The instrument includes a variety of utility operations designed for common percentage and exponential tasks.

**Percentage Calculations:** The **%** key divides the current value by 100 (e.g., **50 %** yields 0.5). Activating **Inv** transforms this into the **&times;100** operator, which multiplies the value by 100. To calculate a percentage of a number, convert the percentage first and then multiply; for example, 18% of 240 is entered as **240 ENTER 18 % &times;**.

**Percentage Change:** Under the **Fn** mode, the **%&Delta;** key calculates the percentage change between two values. Enter the original value first, followed by the new value. For example, **30 ENTER 45 %&Delta;** yields 50, while a decrease is represented as a negative value: **45 ENTER 30 %&Delta;** yields &minus;33.33.

## Constants and Exponents

**The Pi Constant:** The **&pi;** key inserts the value of pi into the entry line at full internal precision. This value may be used immediately or edited as needed. Access to the broader constants library is available via **Fn** on the **&pi;** key (**Const**), which opens the [constants library](#h_consts).

**Scientific Exponents (EE):** The **EE** key facilitates the entry of very large or small numbers by inserting a scientific exponent marker (**e+**). For example, **2 EE 3** results in 2000, and **6 EE&minus; 5** results in 0.00006. Using **Inv** on this key (**EE&minus;**) initiates a negative exponent or toggles the sign of an existing one. Under **Fn**, this key provides direct access to the [functions library](#h_funcs).

## System Configuration

Operational modes are managed via the **Deg/Rad** and **Sci/Eng** keys. The **Deg/Rad** key sets the angular unit for trigonometry, while **Fn** on the same key toggles the notation style between Scientific and Engineering. The active mode is signaled by the corresponding lamp in the status annunciator.

Scientific notation presents a single digit before the decimal point. Engineering notation restricts the exponent to multiples of three (e.g., 12.3E&minus;9), aligning the output with standard SI prefixes such as kilo, milli, and micro.

Finally, **Inv** on this key (**RPN/ALG**) switches the entire entry paradigm between Reverse Polish Notation and [Algebraic mode](#h_alg), while **Fn+Inv** on it (**CMD**) opens [command-line mode](#h_cmd) from the RPN side. Every switch clears the entry line whatever it holds - a half-typed line belongs to the mode being left, and the target mode opens on a clean line: no evaluation, no commit, no refusal. The same rule governs the bed switch under **Menu** &rarr; **Mode**: only [CMD](#h_cmd) rides, with its line intact (see [the programmer bed](#h_prog)).
@h_alg
## Algebraic (ALG) Entry Mode

The instrument supports two distinct input paradigms. While RPN is the native logic of the machine, **Algebraic (ALG) mode** allows expressions to be entered in standard mathematical notation. This mode is toggled via **Inv** on the **Deg/Rad** key (which labels as **RPN/ALG** when the shift-lock is active); the active mode is signaled by the lit label on the key and the **ALG** lamp in the status annunciator, and the entry window itself wears a **pine-green wash** &mdash; the same composing-surface idiom as [CMD](#h_cmd)'s cobalt wash, in ALG's own hue: the tint says &ldquo;you are composing on this&rdquo;, and the color says which paradigm is listening. The wash leaves with the mode. This setting is persistent and can be managed under **Menu** &rarr; **Stored settings**.

In ALG mode, the entry line functions as a mathematical expression incorporating digits, operators (**+ &minus; &times; &divide; ^**), parentheses, commas, the **&pi;** constant, and function calls. To accommodate this, three of the top row's five keys are repurposed as the expression row, providing access to **(**, **)** and a comma; the remaining two (roll and drop) go blank and inert - ALG never pulls from or pushes to the stack, so a live stack verb there would break the rule, and the blank cells stay for whatever ALG might want someday. Because algebraic entry does not manipulate the stack in real-time, the expression row remains static; its keys maintain their plain color regardless of **Fn** or **Inv** states. **ENTER** evaluates the entire expression based on standard operator precedence (**^** first, followed by **&times; &divide;**, and finally **+ &minus;**), pushes the resulting value onto the stack, and archives the formula.

**Formula History:** The **edit** key jumps to the newest formula. **Inv** on the cursor pair then turns the **&larr;** and **&rarr;** keys into **&uarr;** and **&darr;**, walking the ring the way a terminal does: **&uarr;** steps into the older formulas - from a fresh line it enters at the newest, stashing whatever was in the line - and **&darr;** steps back toward the newer. Past the newest formula, **&darr;** returns to the fresh slot: a half-typed expression comes back verbatim, or the line goes blank. The ends clamp. On a physical keyboard the **ArrowUp** and **ArrowDown** keys step the same ring with no **Inv** needed - the shell's arrow history. Typing into the recalled formula, a committed **ENTER**, **C** (which also clears the line) or a mode switch ends the walk. The instrument maintains a history of the last 50 formulas; this memory is separate from the stack, survives across launches under **Menu** &rarr; **Stored settings** &rarr; **Remember history**, and is not cleared by **AC** - only that setting, and a **Reset all storage** command, empty it.

**Evaluation Rules:** The engine follows standard mathematical conventions with one specific hardware exception: negation binds more loosely than exponentiation. Consequently, **&minus;2^2** is evaluated as &minus;(2^2), resulting in &minus;4. To force the sign into the exponent, use parentheses: **(&minus;2)^2** yields 4. The **&plusmn;** key manages the leading sign of the number currently under the cursor.

**Lst X** follows the RPN rule exactly: when the expression commits, Lst X holds the operand of the LAST operation in evaluation order &mdash; for a binary operator, its right operand (**2+3*7** leaves 21, the right operand of the **&times;** that ran last, not the 3). A unary function takes its argument (**sin(30)** leaves 30), and a two-operand function takes the operand RPN would have had on top when the operation ran &mdash; the second field, except **logBase**, whose infix order flips, so its BASE is the one Lst X keeps (**logBase(2,8)** leaves 2). An expression that ran no operation &mdash; a lone number, a bare register recall or store, or a user-function call whose body ran none &mdash; leaves Lst X untouched, exactly like a plain push. A refused expression never moves it.

**Implicit Multiplication:** Multiplication is implied whenever a number is adjacent to a parenthesis, a constant, or a function (e.g., **2(3+5)** is treated as **2 &times; (3+5)**, and **2sin(30)** as **2 &times; sin(30)**). Function keys enter their name and an open parenthesis as a single atomic unit (e.g., **sin(**); the closing parenthesis must be entered manually. The cursor and the backspace key (**⌫**) treat the function call as a single unit.

**Prefix and Infix Operators:** The square root (**&radic;x**) and cube root (**Fn** on **&radic;x**) keys act as prefix operators, inserting a root glyph that binds tighter than addition (e.g., **&radic;4+3** is 5). **Inv** and **Fn+Inv** on the same key insert the explicit powers **^2** and **^3**. To accommodate the single-line display, these are written as plain text rather than superscripts. For nested powers, such as **5^2^2^2**, the engine uses right-associative evaluation (5^(2^(2^2))). 

Two-argument keys insert functional calls: **Inv** on **x<sup>y</sup>** inserts **root(** (index first, then a comma, then the radicand), and **Fn** on **x<sup>y</sup>** inserts **logBase(** (base first). The **x<sup>y</sup>** key itself remains a standard infix **^** operator.

**Percentages and Change:** The **%** key acts as a postfix operator, binding to the immediate preceding atom (e.g., **200%** is 2). **Inv** on **%** inserts an explicit **&times;100** operation, and **Fn** on **%** inserts the **pctChg(** call, following the two-argument definition (original value, then new value).

**Register Functions:** In ALG mode, registers are treated as functions rather than stack operations, and the functions are the NON-interactive verbs: **SSTO** and **SRCL**, on the main and Inv faces of the **STO** key (the interactive **STO**/**RCL** pair - the digit keys' register pick - is the RPN side's alone). **SSTO** inserts **SSTO(reg, value)**, which evaluates the expression, stores the result into the register, and allows that value to flow into the rest of the expression. **Inv** on **SSTO** inserts **SRCL(reg)** to recall a value at full precision. 

Registers are "live" within a single line: **SSTO(3,5)+SRCL(3)** evaluates to 10. However, nothing is permanently written to the register until the entire expression is successfully evaluated. If an expression fails to evaluate, no registers are modified.

**Error Handling:** An expression that cannot be evaluated is **refused**. The **ERR** annunciator flashes, the expression remains in the entry line, and the cursor is placed on the token at fault to facilitate correction.

**External Data:** Pasting accepts the standard algebraic alphabet&mdash;including operators, parentheses, commas, and register call tokens&mdash;and inserts them at the cursor. Switching between RPN and ALG clears the entry line and does not alter the stack or registers - a pending expression is never evaluated by the switch; commit it with **ENTER** first if you want its value; for stack-specific work such as **dup** or **swap**, the instrument must be returned to RPN mode.
@h_cmd
## Command Line (CMD) Mode

The third entry paradigm, and the machine's first step toward programmable work: **CMD mode** turns the entry line into a space-delimited command line that runs against the stack exactly the way RPN does. It is reached with **Fn+Inv** on the **Deg/Rad** key, whose face then reads **CMD**&mdash;a single word, not a pair, because it is a doorway rather than a choice between two states, and it wears the same word the annunciator lamp uses. The [programmer bed](#h_prog) can be borrowed as the line's token source while CMD is live - the hex digits, the logic words and the base ring, all filing into the line: see [CMD in the programmer bed](#h_prog). The face is painted only on the RPN side of the SCIENTIFIC bed: in ALG the same key keeps its **Sci/Eng** face under both modifiers, and on the programmer bed the key stays the width ring - CMD has no door there (see [CMD in the programmer bed](#h_prog)). While CMD is live, the **CMD** word on the key and the **CMD** lamp in the annunciator light together, and the entry window itself wears a **cobalt-blue wash** &mdash; the composing surface's own tint, the level-0 answer highlight's counterpart: orange says &ldquo;just computed&rdquo;, the blue says &ldquo;you are composing on this&rdquo;. The wash leaves with the mode. **Inv** on the key still switches to [ALG](#h_alg), and the entry-mode setting is remembered like any other.

**The Grammar:** The line is a postfix sequence of tokens read top to bottom&mdash;numbers push, operators consume their operands in the stack's own order, and function names act on whatever the line has already placed. **3 4 +** is 7; **5 sin** is the sine of 5; **8 2 logBase** is 3 (argument first, base last&mdash;the stack's own spoken order, exactly as the **Fn** on **x<sup>y</sup>** key asks for them). There are no parentheses, no commas and no implicit multiplication: the line is the program. Function keys insert their plain names (**sqrt**, **log**, **pow2**&hellip;) and the arithmetic keys their glyphs; the **x<sup>y</sup>** and **%** family keys file their words too&mdash;**root** (Inv on x<sup>y</sup>), **logBase** (Fn on x<sup>y</sup>), **pctChg** (Fn on %) and the pair **100 \*** (Inv on %). The top row files the stack verbs themselves: **dup**, **drop**, **swap**, **roll&darr;** and their Inv/Fn faces, each under the word its cap wears. Registers follow the same rule: **SSTO** files Y into the register X names (**42 3 SSTO** files 42 into register 3, consuming both), **SRCL** swaps X for the value the register number names, and **SCLR** clears the register X names and drops it. The interactive prefix **STO**/**RCL** verbs are NOT available in this mode - a bare **STO** or **RCL** in the line is a refused token - though the **SRCL** key face arms the register recall pick as a gesture rather than filing its token (see the Bed below). Constants insert their symbols, which the line resolves to library values at full precision.

**Typing:** The **ENTER** key wears the **SPACE** label in this mode: it types the delimiter between tokens, and **Fn** on it runs the whole line&mdash;the cap then reads **ENTER**, wearing the face the press answers to, as every Fn face on the bed does. On a physical keyboard the **Space** key types the space and the **Enter** key runs the line, whatever the caps read. A second space in a row is refused (ERR): the line is space-DELIMITED, so one space is one delimiter, and the line reads exactly as typed. Pressing an operator or function key flows without spacing work: a space is inserted before the token when the line needs one, and one follows it, so **1** then **+** then **3** builds **1 + 3** without a single deliberate SPACE. Digits and the decimal point land exactly as typed; the space between values is yours.

**Editing:** The backspace and cursor keys treat the line's tokens by kind. A **name** is a unit: a press inside or just past one deletes the whole of it, and the cursor pair steps over it whole - a function name is one word of the program, not a string of letters to pick through. A **number** is text: the pair steps through it one character at a time - decimal digits, hex letters, the dot and the exponent of a decimal literal - so a digit can be corrected in the middle of the token, and backspace deletes one character. A base-prefixed token keeps its prefix glued to its digits: backspace steps the digits, the last digit out carries the prefix with it ('0x' never stands alone), and a press beside the prefix takes the pair as the pair. A **space** is one character - one press removes one, and never the token it stood beside - but a space between two tokens is the line's grammar, and a press that would fuse them is allowed only when the fusion still reads: **12 34** fuses to **1234**, a number; **0x1C 0xA3** would read **0x1C0xA3**, no token at all, and the refusal says so with the reason in **Last error**. A half-typed line the tokenizer cannot read yet edits character-wise, space and all, as ALG does. **Inv** on the cursor pair walks the history ring the terminal way (see [Formula History](#h_alg)): **&uarr;** steps into older lines, **&darr;** back toward the newer - past the newest, **&darr;** returns to the line you were working on, stashed on the way in - and the hardware's **ArrowUp**/**ArrowDown** keys do the same with no **Inv** needed. **C** aborts the browse and empties the line.

The line carries the machine's whole vocabulary: the function names the keys wear, the stack verbs, the register words, the constant symbols - and the [Modes](#h_funcs) tokens (**w0**&hellip;**w64**, **set_signed**, **set_unsigned**, **set_deg**, **set_rad**, the **to_**/**from_** converters), which set the machine's state where they sit in the line, and the bit operations (**and**, **or**, **xor**, **not**, **shl**, **shr**, **nshl**, **nshr**), which run at the live width and refuse under **w0**. A line that sets a mode keeps it after the line runs - a mode change is a setting, not a scope - and a named function called from the line keeps none of them: a user function's settings live and die with its call, the boundary the [Modes chapter](#h_funcs) describes.

**Running:** A committed line executes atomically&mdash;every token runs, or the stack is left exactly as it was. A refusal flashes **ERR**, keeps the text for editing and parks the cursor on the token at fault. Successful lines join a history ring of their own (the last 50, stored like the ALG formulas under **Remember history**): **edit** jumps to the newest one in the line, ready to repeat or re-edit, and **Inv** on the cursor pair (or the hardware's **ArrowUp**/**ArrowDown**) walks the ring&mdash;the repeat-a-complex-sequence door, and the seed of macro recording. Running a line ends the walk, and the ring's head is the newest again.

**The Bed:** The top row files stack verbs into the line&mdash;**dup**, **over**, **swap**, **roll** and **drop** under their plain faces, and their Inv/Fn faces (**nip**, **tuck**, **rot&darr;**&hellip;) under the modifiers, because a macro is a stack sequence and the row is where the stack's verbs live; the stack itself is untouched until the line runs. The line carries the token the engine reads, not the glyph on the cap: the **rot&darr;** key files **rotDown**, **n pick** files **nPick**, **n drop** files **nDrop** - the cap shows the symbol, the line spells the word. The n-variants (**n pick**, **n drop**, **n roll&darr;**, **n roll&uarr;**) file their verbs the same way as every other stack key, so a count typed earlier in the line is what they consume when it runs. The **STO** key's four faces carry the store pair twice over: **FSTO** and **FRCL** on the main and Inv faces - the [User Functions](#h_funcs) store's two doors - and **SSTO**/**SRCL** on the Fn pair, their RPN non-CMD location; **SCLR** is the **C** key's Inv face, filed the same way. The function doors are interactive here: **FSTO** captures the current line as a function body and opens the naming field - the alpha keypad files the line under a name you type (a blank line is a refusal: ERR, and no field) - and **FRCL** opens the User Functions list, where selecting a row splices the function's body into the entry line. **SRCL** arms the REGISTER recall pick - a digit recalls that register's value into the line, to edit and re-save (**SSTO** still files its token; the register RECALL is the interactive one); an empty register's tag stays dim, so an invalid pick is visibly why nothing happened - the same silent no-op as always. Neither function door commits or clears the line, and the function store is its own space, never the registers (the full picture - naming, running, deleting - is under [User Functions](#h_funcs)). Switching back to RPN clears the pending line whatever it holds - the switch never runs it; commit the line with **Fn** + **ENTER** first if you want it to execute.
@h_keyboard
The instrument is designed for seamless use with a physical keyboard, providing a set of single-character shortcuts for every key on the pad. These shortcuts are mode-sensitive; a character triggers the operation currently displayed on the key's label. To manage the shift-locks, press **F** to latch the **Fn** state and **I** to latch the **Inv** state, mirroring the on-screen controls. 

Because the computer's Shift key is external to the calculator's logic, uppercase and lowercase characters are treated as distinct shortcuts. Consequently, the primary system keys (**C S P M X A I F**) are mapped to uppercase, while the mathematical operators are generally lowercase.

## Permanent Mappings

Certain keys maintain their function regardless of the active mode:<br>
**Digits** and **.** : Numeric entry.<br>
**ENTER** : Pushes the current value to the stack.<br>
**⌫** : Deletes a single character from the entry line.<br>
**Arrows** : Navigate the cursor; under **Fn**, they map to **FRA** and **MIX**; **ArrowUp**/**ArrowDown** step the history ring in the line modes (ALG and CMD).<br>
**+** , **&minus;** , **&times;** and **/** : Basic arithmetic operators.<br>
**P** : Enters the pi constant.<br>
**M** : Opens the system menu.<br>
**Ctrl-C / Ctrl-V** : Standard copy and paste operations.<br>
**Ctrl-&larr; / Ctrl-&rarr;** : Switch beds &mdash; &larr; brings the [Programmer Bed](#h_prog) into view, &rarr; returns to **Scientific**. The keyboard twin of the bed-switch swipe strip.

## Mode-Sensitive Mappings

The shortcuts for the mathematics and stack rows update dynamically based on the active shift-lock.

**Normal Mode:** **d** : dup &nbsp; **o** : over &nbsp; **w** : swap &nbsp; **r** : roll&darr; &nbsp; **p** : drop<br>**e** : edit &nbsp; **^** : x<sup>y</sup> &nbsp; **%** : percent &nbsp; **v** : &plusmn; &nbsp; **A** : Deg/Rad<br>**s** : sin &nbsp; **c** : cos &nbsp; **t** : tan &nbsp; **n** : ln &nbsp; **g** : log &nbsp; **q** : &radic;x &nbsp; **i** : 1/x &nbsp; **x** : EE

**Inv Mode:** **s c t** : asin, acos, atan<br>**n** : e<sup>x</sup> &nbsp; **g** : 10<sup>x</sup> &nbsp; **q** : x&sup2;<br>**^** : xth root &nbsp; **%** : &times;100 &nbsp; **x** : negative exponent (**EE&minus;**)<br>**r** : roll&uarr; &nbsp; **S** : RCL &nbsp; **C** : SCLR &nbsp; **L** : Lst X<br>**A** : Switches entry mode (**RPN/ALG**)

**Fn Mode:** **n** : nip &nbsp; **o** : n pick &nbsp; **w** : rot&darr; &nbsp; **r** : n roll&darr; &nbsp; **p** : n drop<br>**u** : undo &nbsp; **C** : All Clear &nbsp; **S** : SSTO<br>**s c t** : sinh, cosh, tanh<br>**G** : &Gamma;(x) &nbsp; **g** : log<sub>2</sub> &nbsp; **q** : cube root &nbsp; **f** : x!<br>**^** : log<sub>y</sub>(x) &nbsp; **%** : %&Delta; &nbsp; **v** : negate position 0 &nbsp; **X** : Sci/Eng<br>**P** : Constants library &nbsp; **x** : Functions library

**Fn + Inv Mode:** **k** : tuck &nbsp; **w** : rot&uarr; &nbsp; **r** : n roll&uarr; &nbsp; **d** : depth &nbsp; **y** : redo<br>**S** : SRCL<br>**s c t** : asinh, acosh, atanh<br>**G** : inv&Gamma;(x) &nbsp; **g** : 2<sup>x</sup> &nbsp; **q** : x&sup3; &nbsp; **f** : !x

## Menu and Interface Navigation

When a menu is active, standard keyboard mappings are overridden by menu-specific controls:<br>
**Arrows / PgUp / PgDn** : Navigate rows or scroll through help pages.<br>
**ENTER** : Commit an edit or open a submenu.<br>
**&larr; / ⌫ / Escape** : Navigate backward one level.<br>
**X** : Exit the menu system entirely.<br>
**Digits** : Select a register during a **STO** or **RCL** sequence.

## Shortcut Hints

To assist with these mappings, the instrument provides a visual guide. Under **Menu** &rarr; **Preferences** &rarr; **Key shortcuts**, every key is marked with its current shortcut character. An underlined letter indicates a shortcut requiring no Shift key, while a capital underlined letter requires Shift. Where a label does not contain the shortcut letter, the character appears in the upper-right corner of the key.

Latching **Fn** or **Inv** updates these markers dynamically. The **?** key toggles the visibility of these hints from anywhere outside the menu.
@h_frac
Fraction view allows the user to modify the visual representation of a value on the stack without altering its internal decimal precision. The active view is indicated by the lit lamp in the status annunciator (**DEC**, **MIX**, or **FRA**), and one of these three is always active.

The view can be cycled using **Fn** on the cursor keys. In this mode, the keys are recaptioned to name the view each press will select, allowing the user to step forward (**DEC** &rarr; **MIX** &rarr; **FRA**) or backward through the options. This direct-access control replaces the need for a preference menu.

A value is rendered as a fraction only when its stored digits exactly match a rational number p/q within the internal guard digits, where both p and q fit within six digits. Division is the most common source of these values; for example, **3 ENTER 5 &divide;** displays as **3/5**, and complex chains may recover fractions like **10/21** from forty digits of internal precision. Computed irrationals, such as **&radic;2** or **&pi;**, have no such representation and always remain in decimal format. Furthermore, a typed decimal is taken literally: **0.142857** is stored as 142857/1000000, not as 1/7.

Fraction view is strictly a presentation layer. The entry line and the **edit** function always display the decimal value. Tapping a stack row copies the visible fraction text, while tapping the level number copies the full-precision decimal. Registers and saved sessions always store values as decimals; switching the view simply changes how they are rendered upon recall. The choice of the default view upon launch is managed under **Menu** &rarr; **Preferences** &rarr; **Stored settings** &rarr; **Remember fraction**.
@h_prog
## The Programmer Bed

**Menu** &rarr; **Mode** switches the instrument between its two beds. The blank strip beside **ENTER** is the same switch as a gesture: a touch that starts on one blank cell and lifts on the other swipes the bed &mdash; right to left into **Programmer**, left to right back to **Scientific**. The bed changes on the lift, never under the finger. A swipe that overshoots the far cell &mdash; landing on **ENTER**, the mode key, or the glass beyond &mdash; still counts whenever the slide has committed: at least half the strip's width and more horizontal than vertical. A touch that lifts on the cell it started on cancels however far it travelled; an accidental fidget on the strip changes nothing. On a computer keyboard the same switch is a chord: **Ctrl+&larr;** slides the bed in from the right into **Programmer**, and **Ctrl+&rarr;** sends the machine back to **Scientific** &mdash; the arrow names the direction the bed travels, the same naming the swipe carries. There is no wraparound past either bed. **Scientific** is the home bed described throughout this manual. **Programmer** turns the same machine into an integer-word calculator: the stack still holds exact numbers, but the bed now speaks in bit patterns, number bases and bitwise operations. Switching beds repaints the keys and changes how every value is written; it never alters a stored number. Under **ALG** or **RPN** the bed switch is a mode switch, and the entry line is cleared whatever it holds; [CMD](#h_cmd) alone rides the bed, its line untouched in both directions.

### The key faces

The scientific block's function keys are repurposed, and the number pad keeps its digits:

* The six keys where **sin**, **cos**, **tan**, **&radic;x**, **1/x** and **&pi;** sit carry the hexadecimal digits **A**, **B**, **C**, **D**, **E** and **F**. They answer only while **HEX** is the live base; in any other base they are dimmed and inert, exactly as the number pad dims a digit the base cannot show.
* **x&#738;**, **%**, **ln** and **log** carry the logical operations **AND**, **OR**, **XOR** and **NOT**. Under **Fn** the same four keys carry the shifts, laid out as a grid: the top row shifts one bit (**&laquo;** left, **&raquo;** right), the bottom row takes the count from the stack (**n &laquo;**, **n &raquo;**). A count is unsigned &mdash; the direction lives in the key, never in the sign of a number &mdash; and a count of the word width or more shifts everything out.
* The **Mode** key (where **Deg/Rad** sat) shows the word width as four numbers &mdash; **8**, **16**, **32** and **64** &mdash; with the live one lit. One tap cycles the ring; the numbers are indicators, not targets.
* The **EE** key toggles signedness, **Sgn** for two's complement and **Unsg** for unsigned, the live one lit.
* **Fn** on the cursor keys cycles the number base &mdash; **DEC**, **HEX**, **OCT**, **BIN**, **IP** &mdash; in place of the fraction view, which the programmer bed does not use.
* The **dot** key is the bed's bit-grid door under **Fn**: **Fn** + **dot** opens and closes the **bit grid** (below) in every base, and while **Fn** is latched the cap reads **0b** so the promise is on the key before the press. Unlatched, the dot is a character and only the **IP** view has one (the octet separator); in every other base an unlatched dot is **dimmed and inert**, and while the grid is live it is dimmed too (the grid owns the entry surface, and its door is **Fn** + **dot**). Under [CMD](#h_cmd) the grid is suppressed entirely, so the dot sleeps under every latch state - **Fn** included - and its cap never changes (see [CMD in the programmer bed](#h_prog)).

The keys' **Inv** and **Fn+Inv** faces are unassigned in this bed - CMD is the Scientific bed's doorway alone, and the **Mode** key keeps its width ring under every latch state. A stray latch on any key simply shows the **Fn** cap again. The Inv and Fn tints follow the operation a key performs: a key that does something different under a latch takes that latch's tint, and a key that does the same thing stays plain. The four logic keys change operation under **Fn** (AND becomes a left shift, and so on), so they take the Fn tint; the hexadecimal digits, the word width and the signedness toggle do the same thing under every latch, so they carry no tint at all.

### Hardware keys

With **Menu** &rarr; **Preferences** &rarr; **Key shortcuts** on, the bed marks its own letters. The hexadecimal digits answer to lowercase **a** through **f**; capital **C** stays with the C key, so the case split carries the difference. The logical operations answer to their mnemonic capitals &mdash; **A** for AND, **O** for OR, **X** for XOR, **N** for NOT. The word width answers to **B** and signedness to **g**; because **g** appears in both words on that cap, it rides in the key's corner rather than underlining either one.

Under **Fn**, the four shift keys take letters of their own: **l** and **r** for the single-bit shifts (left, right), and **L** and **R** for the counted pair &mdash; the capitals reading "more bits shifted", the way **L** is the capital of **l** and shifts more. These marks appear only on the Fn page, where the caps do; on the normal page **A**, **O**, **X** and **N** still answer AND, OR, XOR and NOT.

The scientific letters that named a repurposed key are retired in this bed, so no badge is left naming a function the key no longer performs. The stack, register, cursor, operator and machine letters (C, S, M, I, F and the rest) are unaffected. The **Dup** and **Edit** keys wear their word form while hints are on, in every bed, so their letters **D** and **E** have a capital of their own to underline.

While the **bit grid** is live the hardware answers to it the same way the pad does: **0** and **1** set the selected cell, the **arrow keys** walk the selection, and the digits and letters the grid dims (2&ndash;9, A&ndash;F) answer nothing.

### Bases, prefixes and grouping

The live base is shown by the annunciator lamp and, on the entry line, by the tag at the left of the edit window. Values on the stack carry a prefix in the C convention &mdash; **0x** for hexadecimal, **0o** for octal, **0b** for binary &mdash; drawn in a muted bronze so the annotation reads as annotation and not as part of the number. Decimal values carry no prefix. Hexadecimal and binary group their digits (four hex digits, eight bits) with a narrow gap; octal and decimal are left plain.

### The IP view (dotted decimal)

The fifth base on the ring is **IP**: the word read and typed as **dotted decimal**, the way an IPv4 address is written. It is not a general byte-pair numeral system &mdash; it is a spelling of the same **32-bit word**, the one width an address has, and nothing else: **0xC0A80101** is **192.168.1.1**, so the stack, the arithmetic and the bit operations all behave exactly as they do in any other base. An octet is a **byte**: eight bits, written 0&ndash;255, most significant octet first. The word reads four octets (**192.168.1.1**).

The view **owns the word while it is live**: the word is **32 bits, unsigned** &mdash; an address has no sign and no other width &mdash; so both the **width** and the **signedness** keys are dimmed there (they have nothing to toggle). The gate is a property of the view, not a stored setting: cycling the ring **out** of IP restores the width and signedness the word wore before you entered, so sweeping past IP on the way to another base never leaves the machine wearing IP's word state. A negative value already on the stack cannot be typed or produced in the view, but if one is there when you enter, it reads as its 2's-complement pattern (**255.255.255.255** for &minus;1) &mdash; the machine's own reading of the word's bits.

Entry is dotted decimal: the **dot** key (live and unlatched only in this view) types the octet separator between digits, and **ENTER** pushes the word. The bit grid works here too &mdash; **Fn** + **dot** &mdash; so an address can be set one bit at a time and watched resolve into its octets.

A non-decimal base writes the word in that base. How a **negative** word reads is a choice: by default it is written as its **magnitude with a minus in front** &mdash; at 8 bits, &minus;4 reads as **-0x4** &mdash; because a 2's-complement pattern (0xFC) that has to be converted in your head to be read is not a display. The **2's complement** setting (**Menu &rarr; Preferences**, off by default) switches the stack to the machine's pattern for reading the bits directly. The entry line and the bit grid always use the magnitude; an unsigned word has no negative (the value IS the pattern), so the choice only bites in signed mode. Signedness still decides how a value reads in decimal and which values the logical operations will accept.

A 64-bit binary word is too wide for one line at any readable size, so it is set on **two lines inside one row** &mdash; the row height never changes, and the type inside it shrinks to fit. Narrower words, and every other base, stay on one line; a line that would overflow simply reduces its type, because in a word base the digits **are** the value and dropping any of them would change the number.

The two rules are both width rules and the stricter one wins. Pinch-to-zoom down to a few stack rows makes the row type big, and a stacked word that fit the glass at the default depth can be wider than the row at that depth, so the pair is measured against the row's width as well as its height and shrinks further until every bit is on the glass &mdash; the digits are never truncated, however few rows the zoom leaves.

### The bit grid (tap, select, set)

**Fn** + **dot** turns the entry line into a **grid of the word's bits**: grouped eight to a byte exactly like the binary rows on the stack, one row for an 8-, 16- or 32-bit word and two stacked rows for a 64-bit word. The grid carries no **0b** of its own &mdash; the annunciator lamp already names the base &mdash; and the gutter rail wears the **0b** instead of the copy chevrons while it is live (the rail still copies the whole word). Every digit is a tap target &mdash; press it and that one bit flips, on and off, as often as you like &mdash; and a tapped cell becomes the **selected** cell.

The grid is a **view of the entry line**, not a different mode: it shows the pending line's bit pattern, and every edit writes the new pattern back into the line as a literal of the live base, so **ENTER** pushes it, a recall still lands in it and **C** still clears it. Leaving the grid (**Fn** + **dot** again, or leaving the programmer bed) returns the line to text exactly as it was. The grid survives the base ring in every base &mdash; including the **IP** view, where it is the machine's own trick for setting an address one bit at a time &mdash; and the word is re-read and re-written in the new base exactly as any base change does.

A 64-bit word on a phone glass is an 11px target per bit, so the grid is also driven from the keys. The cursor **parks**: with no cell selected the grid is in its initial state and the pair does nothing visible. The first press wakes it at the edge opposite its direction of travel &mdash; the **left arrow enters at the LSB** (the grid's right end) and walks leftward, the **right arrow enters at the MSB** (the top row's left end) and walks rightward &mdash; so a press never lands on a cell the next press would immediately leave. Walking off either end **parks the cursor again**: one press past the far edge returns the grid to its initial, selection-free state, which is how the walk is turned off. Narrowing the word width out from under a selection parks it the same way &mdash; the cell it named no longer exists.

While a cell is selected the **annunciator names it** &mdash; **B0** through **B63**, B0 being the least-significant bit &mdash; so the walk can be followed by eye and ear together without watching an 11px cell. The lamp darkens the moment the cursor parks. The selected cell itself wears a soft shade with a high-contrast underline in the glass's accent orange (the shade pulses once as the cursor moves, so the eye catches it; under reduced motion the shade and underline simply appear). **Fn** on the pair still cycles the base ring while the grid is live &mdash; the word set bit by bit survives the base change intact.

With a cell selected, **0** and **1** **set** that cell's value rather than typing a digit: **1** puts the bit on, **0** takes it off, and the selection stays put so a run of digits keeps working the same cell. A tapped cell flips **and** becomes the selected cell, so the ring follows the finger.

With the cursor **parked** &mdash; no cell selected &mdash; the grid has nothing to set and no literal to type into, so **0** and **1** are dimmed and inert there too, exactly like **⌫** and the rest of the unused pad. The grid's digits answer only while the cursor is over a digit; wake it with a cursor key (or a tap) and they light up again.

In the grid the number pad narrows to the two values a bit has: **2**&ndash;**9** and the hex letters **A**&ndash;**F** are dimmed and inert, in every base &mdash; whatever the display mode, the grid's pad is 0, 1 and the cursor pair. **⌫** is dimmed there too: the grid is not a text line, so there is nothing for backspace to delete &mdash; its edit is the cell taps and the 0/1 keys, and **C** still clears the whole word. The dimming is the report; the keys answer nothing.

The grid is sized to **fill the entry line's width**: the widest row &mdash; 32 bits plus their group gaps &mdash; divided into the window is the largest type the glass can hold, at every stack-lines detent. For the stacked 64-bit pair that means the entry line's own height is pinned to the pair's: the stack rows give up the difference, and a detent too deep for the row floor simply shows fewer lines. A single row also answers to the line's height, so an 8-, 16- or 32-bit grid never grows taller than the room it has.

The grid answers in every base. In **DEC** it is the machine's own trick for entering a word one bit at a time &mdash; set the bits, press **ENTER**, and the word lands in decimal, read through the live signedness. In **HEX**, **OCT** and **BIN** it is the same pattern written in that base's grammar. The word width and the signedness keep their usual rules: changing either re-renders the grid, and the value the grid shows is always the pattern the live word holds.

### Word width, signedness and eligibility

The word width and the signedness together decide which values are **eligible**. A value is eligible when it is a whole number the live word can hold: at 8 bits signed, that is &minus;128 to 127; unsigned, 0 to 255. An eligible value is written in the live base and the logical operations accept it. An ineligible value &mdash; a fraction, or a whole number too large for the word &mdash; is written in decimal and the logical operations refuse it with an error, rather than quietly masking it, because a mask would silently rewrite an operand.

That gate governs **entry** too, in every base. A digit that would carry the entry line past the live word flashes **ERR** and is refused: at 8 bits signed you may type up to 127 (and down to &minus;128), and any digit beyond that &mdash; typed at the end or inserted against an existing digit &mdash; flashes **ERR** and leaves the line exactly as it was. **ENTER** carries the same gate: a line the word cannot hold (only reachable by toggling signedness under it, or by a paste) is refused with **ERR** and left on the line for you to fix, rather than silently pushed or silently dropped.

**&plusmn;** flips the sign of the entry line in every base &mdash; it reads the line in the live base and writes the signed magnitude back, so it works on the hex letters exactly as it does on decimal digits. It works in the **bit grid** too: flipping the sign flips the word's value, and the grid shows the new 2's-complement pattern (the most-significant bit is the sign, so it flips with it). An unsigned word has no negative, so **&plusmn;** is **dimmed** in the unsigned bed &mdash; the key is visibly inert before you press it, in the same language the out-of-base digits use.

Changing the base, the width or the signedness re-renders the stack and destroys nothing. Only the logical operations and the shifts produce a new number, and they wrap at the word width: the **OVF** lamp (in the glass's accent orange) lights whenever a result did not fit, and stays lit until the next operation that does.

Arithmetic assumes two's complement, which needs no special case for a negative number, and division truncates toward zero. There is no one's-complement mode: **NOT** forms the one's complement of a word's pattern, and the signed toggle forms the two's complement of a value, so both are one key away.

### CMD in the programmer bed

The programmer bed works on the RPN side of the machine; ALG returns to the scientific bed when you switch back under **Menu** &rarr; **Mode**, and either way the bed switch clears the entry line whatever it holds - the switch is a mode switch, not a commit. CMD is the exception, and it **rides**: switching to the bed while the command line is live keeps CMD live, the line is never cleared, and the bed becomes the line's token source. The entry window's cobalt wash stays lit - the bed says *which* calculator you are on, the wash says the line is composing - and the line is never interrupted: every key on the bed files its word into the line the way the scientific bed's keys do. CMD has no door of its own on this bed: the **Mode** key keeps its width ring's cap and cycle under every latch state, because CMD is the Scientific bed's doorway. To leave CMD, switch back to the Scientific bed (the bed switch is a keybed switch under CMD - the line rides, untouched); RPN-side, the usual **Fn+Inv** on **Deg/Rad** is the way out, and the machine returns to a word at the bed's width.

**The vocabulary.** The logic keys file **and**, **or**, **xor**, **not** and their **Fn** faces' shifts (**shl**, **shr**, **nshl**, **nshr**); the hex digits type into the line; the **EE** key files the token that flips the live setting - **set_unsigned** while signed is live, **set_signed** while unsigned - so a press always names a change; the store key wears the line's four faces (**FSTO**/**FRCL** under Inv, **SSTO**/**SRCL** under **Fn**), and **ENTER** wears **SPACE**/**ENTER** like any CMD visit. The stack verbs, the cursor pair and the history walk are the line's own, untouched.

**The base ring stays, and it spells.** **Fn** on the cursor keys still cycles the base - but under CMD the ring is the four spelling bases, **DEC &rarr; HEX &rarr; OCT &rarr; BIN**: the IP view is not on it (an address has no place in a line, and a line-mode entry into the bed drops a parked IP with the grid). The ring is an INPUT mode only: it prefixes the FIRST digit of a new numeric token with the base's prefix - **0x**, **0o** or **0b** - and never re-spells what is already in the line, so a macro can mix bases the way any language's source does (**w16 0xFF00 10 0b1010** is three bases deep). Bare digits are always decimal, ring or no ring. The prefix belongs to the token: it is inserted with the digit and removed with it - backspace steps the digits, and the last digit out carries the prefix, so a stray **0x** never stands in the line. Out-of-base digits are dimmed and inert exactly as in the bed (**BIN**: 0 and 1; **OCT**: 0&ndash;7; the hex letters only in **HEX**).

**The width key is a token door.** Tapping the width key with a standalone value left of the cursor - **0**, **8**, **16**, **32** or **64**, spelled in any base the ring can write (**16**, **0x10**, **0b10000** and **0o20** are all sixteen) - replaces the value with the mode token that names it: **w16**. The **w** value is always DECIMAL, because it is a function name, not a number in the live base (**0x16** is twenty-two, and the key stays inert). The value must be standalone - the line's start or a space before it, the cursor at its end or at a space after - and with no such value the key does nothing. The key is not the ring under the line: it files tokens into the line instead of moving the ring, so its cap lights **no number** while CMD is live in the bed - the same promise the width lamp makes - on every launch, remembered session or fresh.

**What is suppressed.** The bed's interactive features stand down while the line owns the glass: the **bit grid** (**Fn** + **dot**) is the pending WORD's bit view, and under CMD there is no word to lay out - the **dot** key stays dimmed and inert under every latch state, **Fn** included, because its door never opens. The entry gate is the one that governs a word, not a line: digits type freely, and the machine's eligibility (width, signedness) judges the line at **ENTER** - a bit operation with no width token in front of it refuses there, with **ERR** and the reason in **Last error**, exactly as the Functions menu's route has always behaved. The line is the program, and the line is never parsed for intent ahead of the run.

**The line owns the width.** On the RPN bed the bed itself is the width: the machine is in a word at the ring's setting, and the width lamp and the ring cap both read it. Under CMD the machine starts at **w0** - no word - and the line is what brings one: the width lamp reads **0**, and the width cap lights **no number** while the line is live, because the key is the line's token door now, not the ring (see above) - the lamp is the bed's live-width readout, and the cap stays quiet. A line that runs **w8** moves the machine to a word at 8, and the lamp follows it there; a bare **w0** drops it back. The ring setting underneath is untouched either way (it is where the bed returns to when CMD ends), but the lamp always names the width the machine is ACTUALLY at, never a width a bit operation would refuse.

The width ring, the signedness toggle and the bit operations are not the bed's property alone. The [Functions menu](#h_funcs) carries the bit operations under **Logic & Bits** on the scientific bed - where those keys are trigonometry - and the **Modes** category carries **w0**&hellip;**w64**, **set_signed** and **set_unsigned** as CMD tokens, sharing this bed's one word state: **w16** lights the 16 on this bed's width cap, and the two signedness words are the **EE** key's. **w0** sets the machine to plain decimal arithmetic and makes every bit operation refuse - the bed still writes its base, but the word semantics are off until a width token or the bed turns them back on.
@h_sto
The instrument provides ten primary registers (**0**&ndash;**9**) which serve as named memory slots for storing constants or intermediate results. These registers exist independently of the stack and remain unaffected by push or pop operations.

## Storing and Recalling

To store a value, press **STO** followed by a digit key. The instrument copies the current top of the stack (position 0) into the selected register; any value currently in the entry line is pushed onto the stack before the store operation occurs. Because this is a copy operation, the value remains on the stack after being stored. A successful store is confirmed by a brief Sto n notice appearing directly beneath the status annunciator; this notification is cleared by the next key press or by a short internal timer.

To recall a value, press **RCL** (**Inv** on **STO**) followed by a digit key. This loads the register's content into the entry line, where it may be edited, pushed with **ENTER**, or used immediately as an operand for a subsequent operator.

While the instrument awaits a register selection, the digit keys display status markers (**Sto** or **Rcl**). An orange marker indicates the register contains a value, while a grey marker indicates it is empty. A **RCL** operation targeting an empty register will result in no change to the entry line.

## Numerically Indexed Registers

Beyond the ten keyed slots, the instrument supports an expansive range of registers identified by any whole number (including negative integers). These are accessed via **SSTO** (**Fn** on **STO**) and **SRCL** (**Fn** + **Inv**).

**SSTO** consumes two values from the stack: the value to be stored and the register index. For example, the sequence **777 ENTER 42 ENTER SSTO** stores the value 777 into register 42 and removes both numbers from the stack. 

**SRCL** consumes the register index from the top of the stack and replaces it with the stored value. Unlike **RCL**, which writes to the entry line, **SRCL** writes directly to the stack, meaning the recalled value cannot be edited before use.

Registers accessed this way are identical to the keyed registers; for instance, **3 SSTO** and **STO 3** both target register 3. Registers outside the 0&ndash;9 range are visible only via **SRCL** or the Registers browser.

If a register operation fails&mdash;due to insufficient stack depth, a non-integer index, or an empty register&mdash;the **ERR** annunciator flashes and the stack remains unchanged. In the case of a failed **SRCL**, the register index is left on the stack to facilitate correction.

**Note:** In **Algebraic mode**, **SSTO** and **SRCL** become the functions **SSTO(reg, value)** and **SRCL(reg)** on the **STO** key's main and Inv faces. In **command-line mode**, **SSTO** joins the line as a token on the **STO** key's Fn face, while the Fn+Inv face **SRCL** instead arms the register recall pick - a digit recalls that register's value into the line, to edit and re-save - and the main and Inv faces carry **FSTO**/**FRCL**, the [User Functions](#h_funcs) store's two doors - FSTO names the current line, FRCL pulls a stored body into it. The interactive prefix **STO**/**RCL** pair belongs to RPN alone.

## Clearing Memory

When the **STO** command is active, the decimal key (**.**) serves as a clear trigger. Pressing **.** followed by a digit empties that specific register. Alternatively, pressing **⌫** (labeled **Clear 0-9**) empties all ten keyed registers simultaneously. These operations affect only registers 0&ndash;9.

The **SCLR** (**Inv** on **C**) command clears the register currently identified by the number at the top of the stack. Clearing an empty register is considered a successful operation; the register index is consumed, and no error is reported. An **ERR** is only triggered if the value on top of the stack cannot name a register (e.g., a fraction or NaN).

**AC** (**Fn** on **C**) clears the working stack but does not affect the registers. Stored values are persistent across sessions; management of this behavior is found under **Menu** &rarr; **Preferences** &rarr; **Stored settings**.

## The Registers Browser

The **Menu** &rarr; **Registers&hellip;** interface provides a complete list of every register currently holding a value, including those indexed numerically. The list is sorted by register number, with negative indices appearing first.

Tapping a row in the browser recalls the value by pushing it directly onto the stack. This ensures that any value currently being typed in the entry line is preserved; the current entry is committed to the stack first, and the recalled value is placed on top.

Each entry in the browser includes a clear (**&times;**) button for individual register deletion. The **Clear all registers** command empties both the keyed slots and all numerically indexed registers. To prevent accidental erasure, this command requires two consecutive **OK** confirmations; upon completion, the erasure is acknowledged by an orange **Clear** notice appearing beneath the status annunciator.
@h_menu
The **Menu** key, located at the right end of the scientific block, opens the system management interface. This overlay takes precedence over the display, while the stack remains preserved in the background. In addition to **Preferences** and this help system, the menu provides access to the [constants library](#h_consts), the [functions library](#h_funcs), the **Registers** browser, and the [backup items](#h_backup) - **Export** and **Import**.

The top row of the keypad is repurposed as a set of five softkeys: **Exit**, **Back**, **&uarr;**, **OK**, and **&darr;**. Navigation is handled by tapping a menu item directly or by using the arrow keys to highlight a row and pressing **OK**. For extended lists, the display supports vertical dragging; subpages are indicated by a **&lsaquo; back** heading. When adjusting a setting&mdash;whether entering a numeric value or cycling through options&mdash;changes are not committed until **OK** is pressed. Pressing **Back** (which assumes the label **Cancel** during edits) discards any pending changes.

## Preferences

**Display digits** (1 to 30) determines the number of digits rendered on the LCD. **Internal digits** (8 to 64) defines the precision the engine maintains for all internal calculations; these "guard digits" ensure that long computational chains remain accurate and resist drift. Adjusting either setting affects new calculations; existing values on the stack retain the precision they possessed at the time of their computation.

The thresholds for scientific notation are managed via **Large &rarr; sci at** and **Small &rarr; sci at**. The former defines the maximum number of integer digits a plain number may occupy, while the latter sets the number of leading zeros tolerated before the engine switches to exponent form. Both scientific and engineering notations honor these cutoffs. The **Edit zeros &rarr; sci** option allows the instrument to automatically apply scientific notation to a recall in the edit window once these thresholds are passed, preventing the display of excessive placeholder zeros.

Notation styles are set via the **Sci/Eng** key (**Fn** on **Deg/Rad**), and [fraction view](#h_frac) is toggled via **Fn** on the cursor keys.

## Display Configuration

The **Screen** submenu manages the visual characteristics of the LCD. **LCD brightness** and **LCD contrast** are five-step controls, with level 3 representing the factory default. These settings affect only the display panel; the keypad remains unaffected.

The visible stack depth (3 to 9 rows) has no settings row of its own: **pinch** on the glass (or **Ctrl + wheel** on desktop) is the control, and the choice is remembered. A glass too short for the chosen count shows fewer lines rather than cutting one in half. The Menu's text size works the same way - pinch or Ctrl+wheel while the Menu is open - and is likewise remembered without a row. **Glass shape** defines the aspect ratio of the display panel (default 7:4). A flatter ratio provides more room for the keypad, while a taller ratio increases the vertical space for the stack. Changing the shape moves the line-count detents automatically to hold the type size steady: a taller glass shows **more stack lines and more menu lines at the same type size**, never stretched type - the extra height is spent on lines, not on enlarging digits. When in landscape orientation, the layout shifts to two columns, supporting a limited set of flatter shapes (**2:1**, **12:5**, **14:5**).

The contents of the display scale proportionally with the window width. At any given stack-line setting, the number of lines and digits per line remains constant regardless of window size; resizing the window effectively scales the "picture" of the calculator rather than changing its internal layout.

## Key Feedback

The **Key feedback** setting determines the haptic or auditory confirmation of a key press. **Auto** (the factory default) delivers the best available feedback for the platform: vibration on mobile devices and a synthesized click on desktop browsers. **Vibrate** forces the use of the vibration motor, while **Click** exclusively uses the synthesized audio. **Off** disables all feedback. 

The instrument registers a press upon release; sliding a press off a key before releasing it will cancel the input and its associated feedback.

## Stored Settings

Individual toggles control which parameters are persisted across sessions: display size, angular unit, notation, fraction view, entry mode, registers, the stack, the ALG and CMD history rings, and the named user functions. Disabling an item ensures the instrument starts with factory defaults upon the next launch.

**Reset all storage** erases all saved settings, registers, stack values, history rings, and user functions. This destructive operation requires two consecutive **OK** confirmations to execute.

## Export and Import

The menu's **Export** and **Import** items move the machine's data off and back on - see [Backup: export & import](#h_backup) for the full story.

## Install

While the browser offers the app as installable and it is not installed yet, an **Install** strip rides along on the glass: one line under the first-run welcome card, and one at the top of this About page. Tapping it starts the browser's install flow (on iOS the toast answers with the Share &rarr; Add to Home Screen steps, since there is no prompt there). The strip hides itself once the app is installed, and a &times; beside the welcome-card strip dismisses the offer for the session.
@h_backup
The **Export** and **Import** items (**Menu** &rarr; **Export** / **Import**) move the machine's data off and back on. Every export is a single JSON document carrying a small header - the app name, a format version, and the **kind** of payload - so one **Import** item serves every kind: the instrument reads the header to say what it is importing before anything changes.

**Export** offers four kinds:

* **All** - the whole machine: every preference, the stack, last X, the registers, both history rings, the user functions, and the entry line as it stands.
* **State** - the machine as it stands: the stack, last X, the registers, both history rings, the angle mode and the entry line. Settings and user functions are not included.
* **Settings** - every preference: display digits, notation thresholds, the screen, key feedback, and the stored-settings flags.
* **User functions** - the named functions, each with its name, body and description, as stored.

Each export screen shows the exact JSON it will hand over. **Copy** puts that text on the clipboard - the **CPY** lamp confirms - and **Save file** writes it to a file named pocketrpn-&lt;kind&gt;-&lt;timestamp&gt;.json. Either route carries the same envelope, and both are single taps: producing a copy destroys nothing.

**Import** is one item for all kinds. **Choose file&hellip;** picks a saved export; **Paste clipboard** reads the export text off the clipboard. The instrument checks the header - app, format version, kind - and then names the payload on a summary screen: how many stack values, registers, history entries and functions it carries, and when it was exported. Nothing is written until **OK** is confirmed twice, the armed-OK idiom every destructive operation on this instrument uses; the machine then answers with an **Import complete** notice.

Import replaces the named data on the device and cannot be undone, so it is worth an **Export** of the current machine first. The payload is validated field by field on the way in - a corrupt value is refused while the rest are kept, exactly as at boot - and what lands is stored according to the **Remember** settings under Preferences. A file that is not a PocketRPN export, carries an unknown kind, or fails the version check is refused with a reason on the glass, and the machine is untouched.
@h_selftest
The built-in **Self-test** (**Menu** &rarr; **Self-test**) is a comprehensive validation suite that verifies the instrument's accuracy against a series of known test vectors. Each case consists of a sequence of key presses and a pre-calculated expected result.

To ensure a clean test, **Run self-test** captures a snapshot of the current state&mdash;including the stack, registers, history rings, user functions, and all settings&mdash;and puts the machine into a known initial state. After executing the test cases at full speed, the instrument restores the user's original state.

A one-line summary of pass and fail counts is provided upon completion, rendered as a machine notice beneath the status annunciator. The **Report** provides the full results, including success counts and detailed failure logs (expected vs. actual results). The **Failures** view isolates only the errors, while **Copy report** and **Save to file** allow for external analysis. **Clear results** erases the stored report and requires a second **OK** to confirm.

The self-test operates silently to avoid noise, though keys still visibly depress. Because the engine captures a snapshot before starting, a crash or restart mid-run will not affect the user's stored data; the report will simply be marked as "interrupted."

The test suite provides extensive coverage of individual functions, complex computational chains, all four shift-lock combinations, stack manipulation, and error-refusal cases. To ensure total accuracy, results are compared against what the LCD actually renders. If a value is correct but the display is width-limited, the runner performs a "deep copy" check of the internal value to verify the result. If the internal value is also incorrect, the case is marked as a failure.
@h_consts
The **Constants** library (**Menu** &rarr; **Constants**) provides a curated repository of fundamental values, organized by discipline: **Math**, **Physics & Mechanics**, **Electromagnetism**, **Chemistry**, **Engineering**, **Conversions**, and **Time**. Each entry includes a live preview of the value and a dedicated description page containing the symbol, the full-precision value, a definition, units, and the source of the data (defined, derived, or measured).

The library can be accessed directly via **Fn** on the **&pi;** key (**Const**), bypassing the main menu.

Selecting a constant loads its full-precision value into the entry line. If a value is already being typed, it is pushed to the stack first to prevent the constant from splicing into a partial number. In **Algebraic mode**, constants are inserted as symbols (e.g., **&pi;**, **e**, **c**) wherever possible. These symbols are treated as single editable tokens and are resolved to their full precision upon **ENTER**. Constants without unambiguous symbols are inserted as decimal text.

Conversion factors are provided as target per source (e.g., **Inch (cm/in)** inserts 2.54). Multiplying a value by this factor converts the unit from the source to the target.
@h_funcs
The **Functions** library (**Menu** &rarr; **Functions**) is the machine's whole vocabulary of named operations, organized into **Math**, **Trigonometry**, **Integers**, **Logic & Bits**, **Modes** and **User Functions** submenus. Each library function displays its signature (e.g., **gcd(x, y)**) and includes a description page detailing its definition and computational method.

**The catalog and the filter.** The library holds every function the machine speaks - including the ones the keypad wears - and hides, by default, the ones the bed you are on can already reach. In **Scientific** the trigonometric, logarithm and root families are on keys and stay out of the way, while the programmer bed's **logic and bit-shift operations** appear under **Logic & Bits**, reachable without switching beds; in **Programmer** the reverse holds - the bit operations wear keys and hide, and the trigonometric family the hex digits displaced appears under **Trigonometry** and **Math**. The filter is derived from the key faces themselves, so the menu can never disagree with the bed. **Menu** &rarr; **Preferences** &rarr; **Functions menu** switches between **Hide reachable** (the factory choice) and **Show all**, which lists every catalog row on both beds. The **Modes** category and **User Functions** are never filtered: no key wears them, and the second is your own shelf.

The library is accessible via **Fn** on the **EE** key (**Func**), bypassing the main menu.

Selecting a function executes it immediately. Functions with a single operand target the top of the stack; functions with two operands target positions 1 and 0. For example, to use **nCr**, enter the first value, press **ENTER**, enter the second value, and then select the function. Any value currently in the entry line is committed to the stack before the function runs. If a function is called with invalid arguments (e.g., a non-integer where one is required), the **ERR** annunciator flashes and the stack remains unchanged.

The **RAN#** function is a special case that pushes a pseudo-random value in the range [0, 1) onto the stack without consuming any existing values.

## The Modes category

The **Modes** rows are the machine's vocabulary for its own settings, and the tokens they spell are part of the [CMD grammar](#h_cmd) - a macro is where they earn their keep. None of them wears a key, so none of them ever hides.

**The width ring: w0, w8, w16, w32, w64.** Zero-argument words that set the machine's arithmetic state. **w8** (and its siblings) turn word arithmetic on: **+ &minus; &times; &divide;** become integer arithmetic in an N-bit word - whole-number operands, truncating division, results wrapped into the word with the **OVF** lamp set when they did not fit - and the [bit operations](#h_prog) become eligible at the width. **w0** turns the word off: arithmetic acts on exact decimals and the bit operations **refuse** - they have no width to work in, and a complement or mask invented for a 40-digit decimal value would be a lie. The width tokens are functions, not an argument: there is no **7 set_bits** to type, only the five widths the machine holds.

The width token moves the **semantics**, not the glass: on the scientific bed the stack still reads decimal under **w8**, and on the programmer bed **w0** drops the arithmetic to decimal while the bed keeps writing its base. The tokens and the bed share one setting - **w16** lights the 16 in the bed's width ring, and **set_unsigned** is the **EE** key's **Unsg** - because there is one word state in the machine, however many faces it has.

**Signedness: set_signed, set_unsigned.** The word's signedness - the top bit a sign or all magnitude - the same setting the programmer bed's **EE** key toggles.

**Angle: set_deg, set_rad.** The angle mode for every trig function and every inverse-trig result - the same setting the **Deg/Rad** key toggles. A macro that opens with **set_rad** computes its sines in radians for as long as the line runs; the setting persists afterwards like any mode setting - interactively, and within a user function until its call ends, when the boundary below puts the machine back as it found it.

**The converters: to_rad, from_rad, to_deg, from_deg.** Unary words that answer to the mode the **user** is in - the angle the machine was in when the current user-function call began, or the live mode on a bare line or an interactive key - rather than to whatever the body last set. Each consumes one value: **to_rad** reads X as an angle in the user's unit and answers in radians; **from_rad** takes X in radians and answers in the user's unit; **to_deg** and **from_deg** are the mirrors. When the two units are the same the conversion is the identity, so a macro can name both directions without knowing which mode the machine was left in. The round-trip idiom: a macro that opens **set_rad** and ends **from_rad** hands its angle answer back in the unit the user reads, whatever the machine's own setting was.

**The boundary: a function's settings live and die with its call.** Isolation is not a token's job, so there is no save/restore word to write and nothing to remember: **entering a user function snapshots the machine's width, signedness and angle, and leaving it - successfully, or refused - puts all three back.** The snapshot is taken at the OUTERMOST call only: a function that calls another does not re-save, so a nested chain cannot clobber the frame above it, and the machine comes back exactly as the first call found it. The boundary is the same wherever the call comes from - the menu, a name in a line, a call inside an expression - because it is a property of the call, not of the door. Inside the body the mode words work as they always do: they move the live state, visible to the body and to everything it calls; the frame only guarantees the machine is untouched afterwards. This is the stack's own contract, extended: a function gets the operands you placed and returns one value - and now it also returns the machine in the state it found.

**A worked macro, in.** The input is an angle in the user's unit and the body wants radians: in degrees mode, the line **90 set_rad to_rad sin** runs **set_rad** (the machine in radians for the body), **to_rad** reads 90 as degrees - the boundary's snapshot still says degrees, so the conversion happens - and places &pi;/2; **sin** runs in the live radian mode and answers 1. The converters consult the boundary's angle, so **to_rad** converts exactly when the user's mode and the body's differ, and passes through when they agree.

**A worked macro, out.** The body computes an angle and the user reads their own unit: **set_rad 0.5 atan from_rad** - with **0.5** on the stack. **set_rad** puts **atan** in radians (0.4636&hellip;), **from_rad** hands the angle back in the user's unit - 26.57&deg; in degrees mode, untouched in radians mode - and when the body ends the boundary puts the machine back in whatever mode the user was in. An angle in, an angle out, in the reader's unit, whatever the machine was left in.

## User Functions

**User Functions** are command lines you save and run later - the machine's first step toward user programs. Each is a NAMED function: a C-identifier name - a letter or an underscore first, then letters, digits and underscores - over a body that is a CMD line verbatim, plus an optional DESCRIPTION - the prose label the row's **?** page shows, the twin of a built-in function's description. The name IS the call: it has to tokenize, in CMD and in ALG alike. Functions live in their OWN space, separate from the registers: a user function is never a register value and vice versa.

**Saving** happens in [CMD mode](#h_cmd) with **FSTO** (the **STO** key's main face): the current line is captured as the body and the naming field opens - the alpha keypad over the LCD (the full layout, below). Typing a name and pressing **OK** steps to the description field; **OK** there files the function under the name. The description is optional - **OK** on an empty description files the function with none. The line itself is never committed or cleared by a store, and storing over an existing name silently replaces its body, like every store on this machine. A blank line is a refusal - **ERR** flashes and no field opens: there is no body to name.

**Recalling** works two ways. **FRCL** (Inv on **STO**) opens the User Functions list, and selecting a row splices the function's **body** into the entry line at the cursor, auto-spaced like any token - a shortcut to the function's text. Or **Menu &rarr; Functions &rarr; User Functions** lists every function (name on the left, body preview on the right); selecting a row puts the function to work, in the shape the live mode gives it (below). A row's **?** (or the **&rarr;** key) opens its description page - the name, the body and the description, the way a built-in function's page shows its own - and its **e** mark edits it (Editing, below).

**Running** a named function takes three shapes.<br>**RPN:** selecting the row from the menu runs the body against the stack immediately - the operands are already placed; a pending entry commits first, and a refusal hands it back, exactly like any other function key.<br>**CMD:** selecting the row files the bare name into the line - **3 7 8 to_frac** - and running the line executes it; a named function may appear anywhere in a line, and a function's body may itself call named functions (to a bounded depth; a self-referential chain is refused rather than run away).<br>**ALG:** selecting the row files the name and its open paren - **to_frac(** - and the arguments are typed inside: **to_frac(3, 7, 8)** evaluates as the call, and the result is a value the expression can use - **2&times;to_frac(3, 7, 8)** is a legal subexpression.

A function's body consumes whatever operands the call places and returns one value. In RPN and CMD the operands come off the stack you placed them on; in ALG they are the call's arguments. The body's machine settings follow the same contract: a **w**, **set_signed**/**set_unsigned** or **set_deg**/**set_rad** word inside the body moves the mode for the body's duration, and the call boundary puts the machine back exactly as it found it when the body ends - refused or not. A function cannot leak its mode settings, and cannot be undone by one nested inside it; see the [Modes chapter](#h_funcs) for the boundary's full rule.

**The naming field** is an alpha keypad - the bed becomes the keyboard while the field owns the LCD, laid out for program entry as much as for names. The base page carries a-z in order (the top row joins the letters), with the three symbol keys holding **@** (the **3** key), **_** (the **0** key) and the dot key kept as a dot; **Inv** shifts to A-Z and puts **#**, **"** and **,** on those three keys; **Fn** turns the number pad back into digits and fills the letter slots with the program symbols - braces, brackets, pipe, backslash, angle brackets, backtick, quote, slash, bang, dollar, percent, ampersand, asterisk; **Fn+Inv** carries the operator symbols (**~ ^ - + = ; : ?**) from the top left, and a key with no face on a page paints blank and dim rather than wearing its old cap. The number keys and the dot stay live on every page. **C** clears the field, **⌫** deletes, the sign key (relabeled **Esc**) backs out a level writing nothing, and **ENTER** is the space key where the field takes one - which an identifier never does, so there it commits instead; **Fn+ENTER** commits on any field, and the hardware Enter always commits. The cursor pair walks the caret through the text - and so do the hardware's **ArrowLeft**/**ArrowRight** keys - with typing and **⌫** following the caret and the ends clamping; the pair itself shows its arrows (up and down under **Inv**) but types nothing. The gate is the identifier rule itself: a key that cannot appear in a name does nothing, and OK refuses an empty name or one the machine already speaks - a built-in word such as **sin**, **e** or **min**, or another user function's - with an ERR whose reason waits in **Menu** &rarr; **Last error**, the edit surviving. After the commit the field lands on the User Functions list, where the new function's row (name on the left, body preview on the right, the registers' browser grammar) IS the confirmation.

**The description field** is the same alpha keypad with the identifier gate lifted: any printable character, up to 80, typed at the caret the cursor pair (or the hardware arrows) walks. **ENTER** wears the **SPACE** cap for the whole visit - the field takes spaces - so it adds a space to a started description, and on an empty field it is the skip: the function files with no description. The cap is static per field and never flips with the buffer or the caret. **Fn+ENTER** completes a started description, and so does the hardware Enter. After the description commits, the field lands on the User Functions list, where the function's row (name on the left, body preview on the right, the registers' browser grammar) IS the confirmation.

**Editing** is the row's **e** mark: the naming field opens seeded with the stored name, **OK** steps to the description field seeded with the stored description, and the commits re-file under whatever the fields now hold. A rename re-keys the store - the body and description ride the new name - and lines that called the old name refuse from then on, the name being the call. An edit may keep its own name; a collision with another function or a built-in word is refused at the name field, as at creation.

**Deleting** a named function is the registers browser's idiom: the row's **&times;** removes it, no confirm - one visible value, named on the row you are aiming at, and recoverable by naming the line again. **Storage** follows the session: named functions return at launch under **Menu** &rarr; **Stored settings** &rarr; **Remember functions** (on by default), and **Reset all storage** empties them in memory and on disk alike.

`;

/* In-menu documentation entries - the copy behind the Menu's own
   screens: the settings hints, and the ? pages of the constants and
   functions libraries. Keys are exactly the MENU_TREE ids in app.js,
   which reads them through DE(); tools/docs-test.js checks both
   directions, so an entry and its screen cannot drift apart. Values
   are JSON strings - escapes are handled by the writer, so nothing
   here needs the String.raw care the chapters above do. */
var RPN_DOC_ENTRIES = {
    prefs: {
        "m_mode": "Scientific is the home bed: the trigonometric, root and logarithm keys, and the DEC/MIX/FRA fraction view. Programmer turns the bed into integer words: the six keys where sin, cos, tan, √x, 1/x and π sit carry the hex digits A–F, and xʸ, %, ln and log carry AND, OR, XOR and NOT with the shifts under Fn. Fn on a cursor key then cycles the number base (DEC, HEX, OCT, BIN) instead of the fraction view, the word width sits on the mode key, and signedness on the EE key. The word’s values are never rewritten by any of it — only how they are written, and which ones the bit operations will accept. The bed works on the RPN side; ALG falls back when you switch, and the switch clears the entry line whatever it holds — only CMD rides along, its line intact — Fn+Inv on the mode key is the door on either bed.",
        "s_zoom": "On: the stack pinch detent is saved and returns on the next launch. Off: every launch starts at the factory line count. The MENU’s own copy zoom always persists, whatever this is set to.",
        "s_angle": "On: Deg/Rad returns to wherever you left it. Off: every launch starts in Degrees.",
        "s_notat": "On: Scientific/Engineering returns as left. Off: every launch starts Scientific.",
        "s_frac": "On: the fraction view returns as left - whichever of DEC, MIX or FRA the LCD lamp read when you closed the app. Off: every launch starts Decimal. The mode itself is set with Fn + a cursor key; there is no row for it under Preferences.",
        "s_entry": "On: RPN/ALG returns to wherever you left it. Off: every launch starts in RPN. The mode itself is set with Inv on the Deg/Rad key; CMD mode joins with Fn+Inv on it (RPN side only).",
        "s_regs": "On: the ten STO registers return with their values. Off: they hold nothing at launch.",
        "s_stack": "On: the stack itself returns at launch, exactly as left. Off: the LCD starts empty.",
        "s_hist": "On: the ALG formula and CMD line history rings (the last 50 of each) return at launch. Off: both rings start empty at every launch. The rings are separate from the stack and the registers, and AC never clears them - only this setting, and Reset all storage, empty them.",
        "s_fns": "On: the named user functions return at launch, bodies exactly as stored. Off: every function starts empty. The function store is separate from the registers and the history rings; Reset all storage empties it.",
        "p_disp": "Significant digits the LCD shows (1-30). Stored values keep every internal digit; only the display rounds.",
        "p_int": "Guard digits kept for every value (8-64, at least display + 2). Existing results keep their old precision.",
        "p_bright": "Backlight level (1 dim - 5 bright); 3 is the factory look. The change previews as you move - OK keeps it, Cancel puts it back.",
        "p_contrast": "Digit legibility (1 faded - 5 hard); 3 is the factory look. The field shifts a little as you turn it, like real LCD hardware. Previews as you move - OK keeps it, Cancel puts it back.",
        "p_ratiop": "Portrait panel shape, width to height. Every proportion follows it: a flatter glass leaves more room for keys, a taller one gives the stack more room. Changing the shape moves the line-count detent to hold the type size steady, so digits per row stay put - a taller glass shows MORE lines at the same digit size, never bigger digits. Previews as you step; every portrait shape is offered - all of them fit.",
        "p_ratiol": "Panel shape when the phone is on its side. The glass is only half the screen width there and shares a short screen with the function keys, so landscape offers only the flat shapes: 2:1 (the tallest it can host), 12:5 and 14:5. Previews as you step.",
        "p_haptic": "What confirms a key press. Auto (the factory choice) gives each press the tick the platform can actually deliver: a vibration on phones and tablets, a quiet synthesised click on iPhone and desktop browsers, which have no motor to drive. Vibrate insists on the motor and stays silent where there is none; Click always plays the synthesised click, even on a phone. Off is silent. On a phone, sliding a press off the key cancels the tick.",
        "p_kbdhints": "Shows each key’s computer-keyboard shortcut - the letter underlined in the label where one exists, a corner mark where it does not - always for the face the key is showing right now, so latching Fn moves the ln key’s mark from n to G with its label. The “?” key toggles this setting from anywhere outside the Menu. A desktop learning aid; off by default. A phone with a Bluetooth keyboard can switch it on too. Hides while the Menu owns the screen.",
        "p_negform": "How negative numbers read on the stack in the Programmer bed’s word bases (hex, octal, binary). Off (the default) writes the magnitude with a minus in front - -4 shows as -0x4, readable at a glance, and Edit recalls it as -4. On writes the bit pattern the machine actually holds - -4 at 8 bits shows as 0xFC - the form for reading bits directly. Unsigned words have no negative, so the setting is inert there. The entry line and the bit grid always use the magnitude; this row changes only the stack.",
        "p_fnmenu": "Hide reachable: the Functions menu lists every named function, minus the ones the current bed’s keypad already wears - Scientific sees the bit operations, Programmer sees the trigonometric and logarithm family, and the modes never hide. Show all: every catalog row appears on both beds, reachable or not.",
        "p_scill": "Integer digits a plain number may occupy before the stack switches to scientific notation. At 15: 123456789012345 is plain, 1234567890123456 reads 1.23456789012346e+15. Raise it to see longer integers written out; nothing is ever shown with placeholder zeros - values rounded off past the display digits go scientific regardless. The edit window always shows every stored digit.",
        "p_scis": "Zeros tolerated after the decimal point before small numbers switch to scientific notation. At 5: 0.000001 stays plain, 0.0000001 reads 1e-7. Lower it to send smaller magnitudes scientific; at 0 anything with a leading zero goes (0.5 stays plain).",
        "p_editz": "Recall into the edit window writes a number in exponent form once its PLACEHOLDER zeros exceed this. 20000000000000000000 (nineteen trailing zeros) reads 2e+19, while 12345678901234567891 keeps all twenty digits - interior zeros count as digits, not padding. Leading zeros count the same way: 0.0000000000000052 reads 5.2e-15. Every significant digit is still written out, and the exponent edits like any other value. Off (0): recall always shows every digit in full - nothing is ever abbreviated.",
    },
    consts: {
        "k_pi": { "def": "The ratio of any circle’s circumference to its diameter. Half the period of sine, and the area of the unit circle.", "unit": "Dimensionless", "src": "Computed by the engine as acos(-1) at the current internal-digit precision - the same text the π key inserts." },
        "k_e": { "def": "The base of the natural logarithm: exp(1), and the limit of (1 + 1/n)^n as n grows. The value a quantity at 100% continuous growth reaches in one period.", "unit": "Dimensionless", "src": "Computed by the engine as exp(1) at the current internal-digit precision - the same text the e key inserts." },
        "k_tau": { "def": "The radian measure of one full turn: twice π. Sine and cosine complete a cycle every τ radians, so formulas built around whole turns read more naturally with it - a quarter turn is τ/4, not π/2.", "unit": "Dimensionless", "src": "Computed by the engine as 2 × acos(-1) at the current internal-digit precision." },
        "k_phi": { "def": "Two quantities are in golden ratio when the whole is to the larger as the larger is to the smaller. That single property makes φ² = φ + 1, and makes ratios of consecutive Fibonacci numbers converge to it; seed heads and spiral shells follow the same rule.", "unit": "Dimensionless", "src": "Computed by the engine as (1 + √5) / 2 at the current internal-digit precision." },
        "k_gamma": { "def": "What is left of the harmonic series 1 + ½ + ⅓ + … once ln n is subtracted, as n grows without bound. It recurs in logarithmic integrals and in expansions of the gamma function - but it is not Γ(x) itself (that lives on the ln key), and nobody has yet proved whether it is rational.", "unit": "Dimensionless", "src": "Stored to 75 digits and rounded down to the current precision - no closed form exists, and no key on the pad computes it." },
        "k_sqrt2": { "def": "The diagonal of a unit square - historically the first number proved irrational. Two everyday faces: A-series paper keeps its proportions when halved because the sides stand 1 : √2, and an AC waveform’s RMS value is its peak divided by √2.", "unit": "Dimensionless", "src": "Computed with the engine’s square root - identical to typing 2 then pressing √, and kept only for the name." },
        "k_sqrt3": { "def": "The diagonal through the interior of a unit cube. The factor three-phase power runs on: line-to-line voltage is √3 times phase-to-neutral, which is why the same grid is 400 V between lines and 230 V to neutral.", "unit": "Dimensionless", "src": "Computed with the engine’s square root - identical to typing 3 then pressing √, and kept only for the name." },
        "k_c": { "def": "The invariant speed of special relativity, not merely how fast light happens to travel: it is the speed limit on causality, and the conversion between mass and energy in E = mc². Exact by definition since 2019 - the metre is now defined as the distance light travels in 1/299 792 458 of a second.", "unit": "m/s", "src": "Exact by SI definition, so every digit shown is certain. One light-second is therefore exactly 299 792 458 m." },
        "k_g": { "def": "The conventional free-fall acceleration adopted for weighing things on Earth’s surface. It is an agreed reference, not a measurement: true gravity runs from about 9.78 m/s² at the equator to 9.83 at the poles, and falls with altitude. Use it for textbook problems and unit definitions (the “g-force”, specific weight), not for surveying.", "unit": "m/s²", "src": "Adopted by the CGPM in 1901; exact as a convention. For a real location use a local model such as WGS 84 instead." },
        "k_h": { "def": "Energy per cycle of frequency: E = hf. Since 2019 it defines the kilogram, which makes it the most precisely known quantity in this menu - a mass is now whatever corresponds to exactly this many hertz of energy.", "unit": "J·s", "src": "Exact by SI definition. Multiply by a frequency in hertz for photon energy in joules." },
        "k_hbar": { "def": "h divided by 2π - the quantum of action per radian instead of per cycle, so it appears wherever angles are used: E = ħω, p = ħk, and the uncertainty principle ΔxΔp ≥ ħ/2. Choosing h versus ħ is choosing cycles versus radians; mixing the two is a 2π error waiting to happen.", "unit": "J·s", "src": "Derived as h / 2π from exact constants, so it is exact too and prints to every digit of the internal-digit setting - NIST marks its uncertainty as (exact)." },
        "k_sigma": { "def": "Total power radiated per unit area by a black body is σT⁴ - radiated heat grows with the fourth power of absolute temperature, which is why cooling accelerates so sharply and why a surface near room temperature sheds roughly 460 W/m². Multiply by T⁴ (in kelvin) for W/m²; real surfaces emit a fraction ε of that.", "unit": "W·m⁻²·K⁻⁴", "src": "Derived as 2π⁵k⁴ / (15h³c²) from exact constants, so it is exact and prints to every digit of the internal-digit setting." },
        "k_G": { "def": "The proportionality in F = Gm₁m₂/r². The least precisely known constant anyone has measured: its relative uncertainty is about 2 × 10⁻⁵, some 70 000 times worse than the electron mass beside it, because the pull between laboratory-scale masses is so feeble. Do not confuse it with g, which is Earth’s local field strength.", "unit": "m³·kg⁻¹·s⁻²", "src": "CODATA 2022: 6.674 30(15) × 10⁻¹¹. The figure in parentheses is the one-standard-deviation uncertainty in the last two digits, so only six significant figures mean anything here." },
        "k_me": { "def": "The lightest charged particle, and the mass that sets the scale of atoms - about 1/1836 of a proton’s, which is why atomic masses ignore electrons and chemistry runs on this one’s smallness.", "unit": "kg", "src": "CODATA 2022: 9.109 383 7139(28) × 10⁻³¹ kg; uncertain in the 11th significant figure." },
        "k_mp": { "def": "The mass of the hydrogen nucleus, and within 0.1% the mass of any nucleon - so it is the divisor that turns a molar mass into a per-particle one. Roughly 1836 electron masses, which is why ordinary matter’s mass is almost entirely proton and neutron.", "unit": "kg", "src": "CODATA 2022: 1.672 621 925 95(52) × 10⁻²⁷ kg; uncertain in the 12th significant figure." },
        "k_qe": { "def": "The charge of one proton, and the magnitude an electron carries with the sign reversed. Free charges come in whole multiples of it - nothing with a fraction of this charge has ever been isolated - which is what “quantised” means in practice. Not Euler’s number: this calculator holds both, and writes this one qₑ so the two never look alike.", "unit": "C", "src": "Exact by SI definition since 2019 - the coulomb is now built on it, not the other way round. One mole of elementary charges is the Faraday constant, exact at 96 485.332 12… C/mol." },
        "k_eps0": { "def": "How readily vacuum permits an electric field - the constant that sets how hard two charges pull on each other, sitting in Coulomb’s law as F = q₁q₂ / (4πε₀r²). A material with a higher permittivity weakens that force, which is exactly what the dielectric between capacitor plates is doing to raise capacitance.", "unit": "F·m⁻¹", "src": "CODATA 2022: 8.854 187 8188(14) × 10⁻¹² F/m; uncertain in the 11th digit. No longer exact since 2019 - it follows from α, e, h and c, so it inherits α’s uncertainty rather than being defined." },
        "k_mu0": { "def": "How much magnetic field a current produces in vacuum - the constant behind the force between parallel wires and behind inductance. The textbook case of a constant that stopped being exact: until May 2019 μ₀ was exactly 4π × 10⁻⁷, because the ampere was defined in terms of it. Redefining the ampere around the elementary charge turned that definition into a measurement.", "unit": "N·A⁻²", "src": "CODATA 2022: 1.256 637 061 27(20) × 10⁻⁶ N/A². The old exact 4π × 10⁻⁷ = 1.256 637 061 44… × 10⁻⁶ still appears in pre-2019 references and differs from this in the 11th digit." },
        "k_z0": { "def": "The ratio of electric to magnetic field in a travelling radio wave: every plane wave in vacuum carries them in this proportion. Familiar as “about 377 ohms” in antenna and transmission-line work, though it is not a resistance - no current flows through empty space and nothing is dissipated.", "unit": "Ω", "src": "CODATA 2022: 376.730 313 412(59) Ω; uncertain in the 12th digit. It is μ₀c, so it lost its exactness in 2019 along with μ₀. The common “120π Ω” is a mnemonic from rounding c to 3 × 10⁸ - the true value sits about 0.26 Ω away from 120π." },
        "k_alpha": { "def": "The strength of the electromagnetic interaction, expressed as a pure number - about 1/137. Being dimensionless it can be measured extraordinarily well, and it is why atoms are the size they are and why spectral lines split. Since 2019 it also carries the uncertainty that used to live in μ₀, ε₀ and Z₀: e, h and c became definitions, leaving α as the measured link between them.", "unit": "Dimensionless", "src": "CODATA 2022: 7.297 352 5643(11) × 10⁻³, relative uncertainty 1.6 × 10⁻¹⁰ - the source of the last-digit fuzz in the three vacuum constants above." },
        "k_na": { "def": "Exactly this many entities per mole - atoms, molecules, electrons, whatever the substance of the count is. Since 2019 it is a definition rather than a measurement: a mole is now “the amount containing 6.022 140 76 × 10²³ things”, no longer tied to the mass of carbon. It is the bridge between counting particles and weighing grams.", "unit": "mol⁻¹", "src": "Exact by SI definition. Multiplying it by another exact constant gives the two composites below, so those are exact too." },
        "k_kb": { "def": "Energy per particle per kelvin - the per-particle face of the gas constant, and the reason temperature is an energy: kT is about 4.1 × 10⁻²¹ J at room temperature, and each quadratic term in a system’s energy carries ½kT. You will often see it typeset with a subscript B - Unicode has no subscript capital letters at all, which is why this row and its symbol keep the plain spelling.", "unit": "J·K⁻¹", "src": "Exact by SI definition since 2019 - the kelvin is now defined through it." },
        "k_rgas": { "def": "Boltzmann’s k scaled up to a mole instead of a particle - the constant in the ideal gas law PV = nRT. The same physics at laboratory scale: where kT costs 4.1 × 10⁻²¹ J per molecule, RT costs about 2.5 kJ per mole at room temperature.", "unit": "J·mol⁻¹·K⁻¹", "src": "Derived as Nₐ × k, both exact by definition, so R is exact and prints every digit of the internal-digit setting - NIST marks it (exact). Its full exact value has fifteen digits: 8.314 462 618 153 24." },
        "k_fara": { "def": "The charge carried by one mole of electrons - the conversion between electricity and chemistry. Electroplating or coulometry in practice: depositing a mole of a monovalent element takes one faraday, roughly 96 485 coulombs; a two-valent element takes two.", "unit": "C·mol⁻¹", "src": "Derived as Nₐ × qₑ, both exact by definition, so F is exact too - its full value is 96 485.332 123 310 018 4 C/mol." },
        "k_vmolar": { "def": "The volume one mole of an ideal gas occupies at the freezing point of water and standard sea-level pressure - the “22.4 litres” of stoichiometry, close enough to what real gases do at those conditions to be worth remembering. It is R×T/P with two conventions already chosen for you, which is why it changes with them: at IUPAC’s standard pressure of 1 bar the same calculation gives 22.711 litres.", "unit": "L·mol⁻¹", "src": "Derived as R × 273.15 K / 101 325 Pa, converted to litres per mole - exact inputs throughout, so it prints to every digit of the internal-digit setting. Insert in litres; at 1 bar (IUPAC since 1982) it is 22.710 95…" },
        "k_uatm": { "def": "One twelfth of the mass of a carbon-12 atom - the yardstick atomic and molecular masses are quoted against (the dalton, Da, is the same quantity). It used to follow that Nₐ × u was exactly one gram; since 2019 the kilogram is defined independently of carbon, so that identity is only approximately true any more - it misses by about one part in a billion.", "unit": "kg", "src": "CODATA 2022: 1.660 539 068 92(52) × 10⁻²⁷ kg; measured, uncertain in the 12th significant figure." },
        "k_atm": { "def": "A reference pressure of exactly 101 325 pascals - mean sea-level pressure on Earth, rounded to a defined number so “standard conditions” means the same thing in every table. Insert it as a multiplier to convert pressures given in atm to pascals. The bar (exactly 10⁵ Pa) is the rounder alternative, and IUPAC’s chosen standard state.", "unit": "Pa", "src": "Exact by definition (10th CGPM, 1954) - a convention, not a measurement of the weather." },
        "k_hp": { "def": "Watt’s sales figure for steam engines: the work of lifting 550 pounds one foot in one second. Because the foot, the pound and standard gravity are each defined numbers, this horsepower is exact to its seventeenth digit - no measurement enters the chain, only conventions. Boiler-era marketing that outlived the boilers.", "unit": "W", "src": "Exact by convention, derived as 550 × ft × lb × standard gravity: international foot (exactly 0.3048 m) and pound (exactly 0.45359237 kg) from the 1959 agreement, g = 9.80665 m/s² (CGPM 1901). Full exact value: 745.69987158227022 W." },
        "k_ps": { "def": "The metric horsepower - Pferdestärke in German, still used for cars across Europe - defined as exactly 75 kilogram-force metres per second. About 1.4% smaller than the mechanical horsepower above; when a table says just “hp” it is worth checking which one it means, which is why both have rows here.", "unit": "W", "src": "Exact by convention: 75 × 9.80665 (a kilogram-force is standard gravity acting on one kilogram). Full exact value: 735.49875 W." },
        "k_btu": { "def": "The heat to raise one pound of water by one degree Fahrenheit - the currency of furnaces, boilers and air conditioners, on the International Table convention (“IT”) since 1956. A thermochemical Btu, built on a different exact calorie, differs in the fourth significant figure; appliance ratings use this one.", "unit": "J", "src": "Exact by convention, derived as cal_IT × 453.59237 g/lb × 5/9 (Fahrenheit intervals to Celsius): 1055.05585262 J. NIST SP 811 lists the same factor rounded to 1.055056 × 10³ J." },
        "k_cal": { "def": "Once “the heat to raise one gram of water by 1 °C” - fixed at exactly 4.1868 joules since 1956, because that much heat turned out to depend on the water’s temperature. The food Calorie, capital C, is a thousand of these; the thermochemical calorie is a rival exact convention at 4.184 J.", "unit": "J", "src": "Exact by definition (First International Steam Table Conference, 1956); NIST SP 811 prints the factor bold as an exact one." },
        "k_cpwater": { "def": "How much energy warms one kilogram of liquid water by one kelvin - about 4187 joules, the same IT convention as the calorie above carried up to the kilogram. Exact as a definition; measured heat capacity drifts slightly with temperature, which is precisely why fixed conventions replaced the water experiment.", "unit": "J·kg⁻¹·K⁻¹", "src": "Exact by convention: the IT calorie per gram-degree Celsius is 4186.8 J/(kg·K) (NIST SP 811, bold/exact); derived here as cal_IT × 1000." },
        "k_inch": { "def": "Exactly 2.54 cm - fixed by the 1959 agreement that also fixed the foot, ending decades in which Britain and the US used slightly different inches. Multiply a length in inches by this number to get centimetres.", "unit": "cm", "src": "Exact by definition (1959 International Yard and Pound Agreement); derived here as one twelfth of the international foot, in centimetres." },
        "k_foot": { "def": "The international foot: exactly 0.3048 m, agreed in 1959 by the US, UK and partners so the yard no longer meant two things at once. Multiply feet by this number to get metres.", "unit": "m", "src": "Exact by definition (1959 agreement); NIST SP 811 prints the factor bold as exact. The separate US survey foot - a hair longer, used in American land records - was retired by NIST at the end of 2022 and is not offered here." },
        "k_yard": { "def": "Three feet exactly, hence exactly 0.9144 m - just shy of a metre, which is why yard-to-metre conversions land so close to one. Multiply yards by this number to get metres.", "unit": "m", "src": "Exact by definition (1959 agreement): derived as 3 × the international foot." },
        "k_mile": { "def": "The statute mile: 5280 feet, hence exactly 1.609344 km. Multiply a distance in miles by this number to get kilometres.", "unit": "km", "src": "Exact by convention: derived as 5280 × the international foot (exactly 0.3048 m, 1959), in kilometres." },
        "k_nmi": { "def": "One minute of latitude, rounded to exactly 1852 m - 1.852 km - by international agreement in 1929 so that charts, radar and flight plans all mean the same step. Multiply distances in nautical miles by this number to get kilometres.", "unit": "km", "src": "Exact by definition (international agreement, 1929): 1852 m, expressed in km." },
        "k_au": { "def": "The yardstick of the solar system, fixed by the IAU in 2012 at exactly this many kilometres - close to the mean Earth-Sun distance. It became a defined number so planetary ephemerides stopped depending on an ever-refining measurement.", "unit": "km", "src": "Exact by definition (IAU 2012, Resolution B2): 149 597 870 700 m, expressed in km." },
        "k_ly": { "def": "How far light goes in one Julian year: c × 365.25 days, exactly 9.46 trillion km - exact because both inputs are defined numbers, no measurement of starlight required. Multiply distances in light-years by this number to get kilometres.", "unit": "km", "src": "Derived as 299 792 458 × 31 557 600 (the Julian year in seconds), both exact, divided by 1000 for km: 9 460 730 472 580.8 km exactly." },
        "k_oz": { "def": "The avoirdupois ounce: one sixteenth of a pound, hence exactly 28.349523125 g - the kitchen-scale number behind \"an ounce\". Multiply ounces by this number to get grams. Precious metals weigh by a different ounce (troy, about 31.1 g), which has its own history.", "unit": "g", "src": "Exact by convention: derived as one sixteenth of the international pound (exactly 0.45359237 kg), in grams." },
        "k_lb": { "def": "The avoirdupois pound: exactly 0.45359237 kg since the same 1959 agreement that fixed the foot - which is why the digits look arbitrary; they were chosen to end a two-sided argument, not to be round. Multiply a mass in pounds by this number to get kilograms.", "unit": "kg", "src": "Exact by definition (1959 International Yard and Pound Agreement); NIST SP 811 prints it bold as exact." },
        "k_tonus": { "def": "The US short ton: exactly 2000 pounds - just under a metric tonne, at 0.90718474 t. Multiply short tons by this number to get tonnes. The British long ton (2240 lb) was exactly 1.0160469088 t; three \"tons\" within 12 percent of each other, so tables should always say which.", "unit": "t", "src": "Exact by convention: derived as 2000 × the international pound (exactly 0.45359237 kg), expressed in tonnes." },
        "k_tonne": { "def": "Exactly 1000 kilograms - the metric ton, spelled with an e and written t precisely to keep it out of the short-ton/long-ton argument. Multiply tonnes by this number to get kilograms.", "unit": "kg", "src": "Exact by definition (SI accepts the tonne as a special name for 1000 kg)." },
        "k_galus": { "def": "The US liquid gallon: exactly 231 cubic inches - a Tudor-era wine measure frozen in place - hence exactly 3.785 411 784 litres. Multiply US gallons by this number to get litres.", "unit": "L", "src": "Exact by convention, derived as 231 × (foot/12)³ with the 1959 foot; NIST SP 811 lists 3.785 412 L to seven figures." },
        "k_galimp": { "def": "The imperial gallon of Britain and Commonwealth usage: exactly 4.54609 litres, about a fifth larger than the US gallon above - the reason \"miles per gallon\" needs an accent. Multiply imperial gallons by this number to get litres.", "unit": "L", "src": "Exact by definition in UK law (Weights and Measures Act 1963): 4.54609 L." },
        "k_acre": { "def": "The international acre: 43 560 square feet exactly - a hundred chains by a chain of medieval ploughing, rounded into exact metric terms at 0.40468564224 hectares. Multiply acres by this number to get hectares.", "unit": "ha", "src": "Exact by convention: derived as 43 560 × (international foot)² / 10 000, the hectare." },
        "k_bar": { "def": "Exactly 100 kilopascals - the pressure unit meteorologists meet as the millibar. Sea-level standard atmosphere is exactly 1.01325 bar, so weather maps and this row are a rounding apart by design. Multiply bars by this number to get kilopascals.", "unit": "kPa", "src": "Exact by definition; NIST SP 811 prints 1.0 E+05 Pa bold as exact." },
        "k_psi": { "def": "Pound-force per square inch - the tyre and compressed-air unit, about 6.9 kilopascals. Every input is a defined number, so this ratio is exact; but it does not terminate (an inch-squared goes into a pound-force an infinite number of times as a decimal), so the row fills however many internal digits you have set rather than ending.", "unit": "kPa", "src": "Derived as lb × gₙ / in² from defined inputs (0.45359237 kg, 9.80665 m/s², 0.0254 m), in kPa: exact value 4.4482216152605 N / 6.4516 cm²." },
        "k_kwh": { "def": "One kilowatt flowing for one hour: exactly 3.6 megajoules - the unit of electricity bills, and a reminder that a watt-hour is energy, not power. Multiply kWh by this number to get megajoules.", "unit": "MJ", "src": "Exact by definition: 1000 W × 3600 s = 3.6 MJ, both defined numbers." },
        "k_mph": { "def": "Exactly 1.609344 km/h per mile per hour - the same number as miles to kilometres, because both time units are already hours. Multiply a speed in mph by this number to get km/h.", "unit": "km/h", "src": "Exact by convention: derived as 5280 × 0.3048 / 1000 - the mile-to-km factor, unchanged because hours cancel." },
        "k_knot": { "def": "One nautical mile per hour: exactly 1.852 km/h - a knot is already \"per hour\", so the hours cancel and the answer is just the nautical mile in km. About 1.15 mph.", "unit": "km/h", "src": "Exact by definition: 1852 m/h expressed in km/h. (In m/s the same ratio recurs forever; choosing km/h as the target makes it terminate.)" },
        "k_min": { "def": "Sixty seconds - a Babylonian inheritance, like the hour’s 60 and the circle’s 360. Since 1967 the second is defined by cesium rather than by the sky, which makes the minute exactly this many SI seconds: no measurement of Earth’s wobble enters the number.", "unit": "s", "src": "Exact by definition: 60 s. The second is the SI base unit - it has no row here because there is nothing to convert it with." },
        "k_hour": { "def": "Sixty minutes, 3600 seconds - one twenty-fourth of a day exactly as the day is defined today. The symbol is h in SI usage; hr survives only in tables that never read the brochure.", "unit": "s", "src": "Exact by definition: 60 × 60 s, derived from the minute above." },
        "k_day": { "def": "Exactly 86 400 SI seconds - a day defined by the clock, not the sky. Earth’s actual rotation wanders around that figure by milliseconds (and is slowly lengthening), which is why civil time occasionally takes whole-second corrections; for arithmetic, though, the day is this integer and nothing else.", "unit": "s", "src": "Exact by convention (the day is defined as 86 400 SI seconds; SI accepts d as a unit of time). Derived here as 24 × 3600." },
        "k_week": { "def": "Seven days - the one row whose length is a social fact rather than nature, but exact as a count regardless: whatever the calendar is doing, a week is 604 800 seconds. Multiply weeks by this number to get seconds.", "unit": "s", "src": "Exact by definition: 7 × 86 400 s, derived from the day above." },
        "k_jyear": { "def": "The astronomer’s year: exactly 365.25 days, a convention chosen so a “year” in a formula is a fixed number of seconds instead of the calendar’s 365/366 shuffle - and the yardstick the parsec and light-year are measured against. Not a tropical year (which drifts through the seasons) or a calendar year; when a paper says “yr” this is usually what it means.", "unit": "s", "src": "Exact by convention (IAU): 365.25 × 86 400 = 31 557 600 s. The Conversions light-year is this number times c." },
    },
    fns: {
        "f_abs": { "def": "The distance of x from zero with the sign stripped: |−3| = 3, |3| = 3, |0| = 0. The HP 41C called it ABS.", "src": "The magnitude of the register value - exact at every digit it holds." },
        "f_sign": { "def": "Which side of zero x sits on: −1 below it, 0 at it, +1 above. The HP 41C called it SIGN.", "src": "A three-valued comparison - exact, with nothing to round." },
        "f_trunc": { "def": "The integer part of x, TOWARD zero: int(2.7) = 2 and int(−2.7) = −2. The HP 41C called it INT; floor and ceil below are the pair that goes by size instead.", "src": "Truncation of the register value - exact." },
        "f_frac": { "def": "x minus its integer part, the sign following x: f/x(2.25) = 0.25 and f/x(−2.25) = −0.25. The HP 41C called it f/x.", "src": "Computed as x − int(x) - exact." },
        "f_round": { "def": "The nearest whole number, halves away from zero: round(2.5) = 3 and round(−2.5) = −3.", "src": "Rounding of the register value - exact." },
        "f_floor": { "def": "The largest integer not greater than x: floor(2.7) = 2 and floor(−2.7) = −3. The one that rounds DOWN by size, negatives and all.", "src": "Rounding of the register value - exact." },
        "f_ceil": { "def": "The smallest integer not less than x: ceil(2.1) = 3 and ceil(−2.1) = −2. The one that rounds UP by size.", "src": "Rounding of the register value - exact." },
        "f_hypot": { "def": "The length of the vector (x, y): √(x² + y²) - the hypotenuse of a right triangle with legs x and y. Enter x first, y last; the order does not matter, hypot is symmetric.", "src": "Computed as √(x² + y²) at working precision." },
        "f_ran": { "def": "Pushes one uniform pseudo-random value in [0,1), a digit per place at the current internal precision. The stack keeps every level it had - RAN# pushes, it does not consume X. The HP 41C and 48 called it RAN#. Pseudo-random, not random: it drives off Math.random, so it is no good for anything that needs real randomness.", "src": "Math.random, one digit per register place - independent calls, no seed to set." },
        "f_sec": { "def": "1/cos(x), in the live angle mode. Refuses at the poles - every odd multiple of 90° (or π/2) - where cos is zero; exact ±1 at the even ones.", "src": "Computed as 1/cos at working precision, angle mode applied; the quarter turns snap exactly, as tan’s do." },
        "f_csc": { "def": "1/sin(x), in the live angle mode. Refuses at every multiple of 180° (or π), where sin is zero; exact ±1 at the odd quarter turns.", "src": "Computed as 1/sin at working precision, angle mode applied; the quarter turns snap exactly." },
        "f_cot": { "def": "cos(x)/sin(x), in the live angle mode. Refuses where sin is zero - every multiple of 180° (or π); exact zero at every odd multiple of 90°.", "src": "Computed as 1/tan at working precision, angle mode applied; the quarter turns snap exactly." },
        "f_atan2": { "def": "The angle of the point (x, y) - the arctangent that knows which quadrant it is in, spanning the whole circle instead of (−90°, 90°). Enter y first, x last: 1 ENTER 1 gives 45°, and 1 ENTER −1 gives 135°. atan2(0, 0) answers 0.", "src": "Built from atan at working precision with full quadrant logic - no double-precision shortcut anywhere in it." },
        "f_mod": { "def": "The remainder of x ÷ y taking the sign of the DIVISOR: mod(−7, 3) = 2 and mod(7, −3) = −2, the convention a calculator’s MOD key uses. Enter x first, y last. Refuses y = 0.", "src": "Floored modulo at working precision - whole numbers or fractions alike." },
        "f_gcd": { "def": "The largest whole number that divides both x and y, by Euclid’s algorithm. Whole numbers only - a fraction refuses rather than being truncated into an answer. gcd(0, 0) = 0.", "src": "Euclid’s algorithm on the register values - exact for every whole number they hold." },
        "f_lcm": { "def": "The smallest whole number that both x and y divide into. lcm(0, y) = 0, as zero is the multiple of everything.", "src": "Euclid’s algorithm for the gcd, then |x| ÷ gcd × |y| - exact." },
        "f_npr": { "def": "The number of ways to order r items out of n: x! / (n−r)!. Enter n first, r last - 5 ENTER 2 gives 20. Refuses non-whole counts, negative counts, and r > n.", "src": "An exact integer product - the falling n × (n−1) × … - never a rounded float." },
        "f_ncr": { "def": "The number of ways to choose r items out of n, order ignored: x! / (r!(n−r))!. Enter n first, r last - 52 ENTER 5 gives exactly 2598960, the number of poker hands.", "src": "The same exact integer walk as nPr, divided by r! stepwise so every intermediate stays whole." },
        "f_ln": { "def": "The natural logarithm of x - the ln key’s own function, listed so the bed whose keypad does not wear it can still reach it.", "src": "decimal.js’s ln at working precision; a non-positive x refuses." },
        "f_log": { "def": "The base-10 logarithm - the log key’s face.", "src": "log10 at working precision; a non-positive x refuses." },
        "f_exp": { "def": "e raised to the power x - the Inv face of the ln key.", "src": "decimal.js’s exp; overflow reads as Infinity." },
        "f_pow10": { "def": "10 raised to the power x - the Inv face of the log key.", "src": "Exact at whole exponents; a fractional result rounds to the register width." },
        "f_log2": { "def": "The base-2 logarithm - the Fn face of the log key.", "src": "ln(x)/ln(2) at working precision; a non-positive x refuses." },
        "f_pow2_base": { "def": "2 raised to the power x - the Fn+Inv face of the log key.", "src": "Exact at whole exponents." },
        "f_sqrt": { "def": "The square root of x - the √x key.", "src": "decimal.js’s sqrt; a negative radicand refuses as complex." },
        "f_cbrt": { "def": "The cube root of x - the Fn face of the √x key.", "src": "Keeps the sign of a negative radicand." },
        "f_pow2": { "def": "x squared - the Inv face of the √x key.", "src": "Exact integer squaring." },
        "f_pow3": { "def": "x cubed - the Fn+Inv face of the √x key.", "src": "Exact integer cubing." },
        "f_inv": { "def": "One divided by x - the 1/x key.", "src": "A zero divisor refuses: division by zero." },
        "f_fact": { "def": "x factorial - the Fn face of the 1/x key.", "src": "The falling product for whole x; a negative or fractional x refuses." },
        "f_ifact": { "def": "The value whose factorial is x - the Fn+Inv face of the 1/x key, where one exists.", "src": "Refuses below the minimum of Γ, where no real inverse factorial exists." },
        "f_gamma": { "def": "The gamma function - the Fn face of the ln key, the factorial’s continuous extension.", "src": "Built from the Spouge coefficients at working precision; the poles at zero and the negative integers refuse." },
        "f_invGamma": { "def": "The inverse of Γ on its rising side - the Fn+Inv face of the ln key.", "src": "Defined for x ≥ 1.4616…, where Γ turns around; below it, nothing answers." },
        "f_root": { "def": "The n-th root of x, spoken in RPN order (n first, then x) - the ˣ√y face of the xʸ key.", "src": "x^(1/n); a zero index divides by zero and refuses." },
        "f_logBase": { "def": "The logarithm of x to the base y - the Fn face of the xʸ key.", "src": "ln(x)/ln(y) at working precision." },
        "f_pctChg": { "def": "The percent change from a base value to a new one - the %Δ face.", "src": "(new − base) / base × 100; a zero base is a percent OF zero and refuses." },
        "f_sin": { "def": "The sine of x, in the live angle mode - the sin key.", "src": "decimal.js’s sine, with the quarter-turn snap: exact values at the multiples of π/2." },
        "f_cos": { "def": "The cosine of x, in the live angle mode - the cos key.", "src": "decimal.js’s cosine, with the quarter-turn snap." },
        "f_tan": { "def": "The tangent of x, in the live angle mode - the tan key.", "src": "With the quarter-turn snap: an exact pole refuses as undefined." },
        "f_asin": { "def": "The angle whose sine is x, returned in the live angle mode - the Inv face of the sin key.", "src": "Defined for −1 ≤ x ≤ 1." },
        "f_acos": { "def": "The angle whose cosine is x, in the live angle mode - the Inv face of the cos key.", "src": "Defined for −1 ≤ x ≤ 1." },
        "f_atan": { "def": "The angle whose tangent is x, in the live angle mode - the Inv face of the tan key.", "src": "Defined for every x." },
        "f_sinh": { "def": "The hyperbolic sine of x - the Fn face of the sin key.", "src": "Built from exp above |x| = 30, decimal.js’s series below it." },
        "f_cosh": { "def": "The hyperbolic cosine of x - the Fn face of the cos key.", "src": "Built from exp above |x| = 30, decimal.js’s series below it." },
        "f_tanh": { "def": "The hyperbolic tangent of x - the Fn face of the tan key.", "src": "Saturates to ±1 past the working precision’s saturation point." },
        "f_asinh": { "def": "The inverse hyperbolic sine - the Fn+Inv face of the sin key.", "src": "Defined for every x." },
        "f_acosh": { "def": "The inverse hyperbolic cosine - the Fn+Inv face of the cos key.", "src": "Defined for x ≥ 1." },
        "f_atanh": { "def": "The inverse hyperbolic tangent - the Fn+Inv face of the tan key.", "src": "Defined for −1 < x < 1." },
        "f_and": { "def": "Each bit of the result is set when both operands carry it - the programmer bed’s AND key, listed here so the Scientific bed can reach it.", "src": "Both operands must be whole numbers in the live word; the result is the pattern, wrapped at the width. Refuses under w0: no width, no word." },
        "f_or": { "def": "Each bit of the result is set when either operand carries it - the bed’s OR key.", "src": "Both operands must be whole numbers in the live word. Refuses under w0." },
        "f_xor": { "def": "Each bit of the result is set when exactly one operand carries it - the bed’s XOR key.", "src": "Both operands must be whole numbers in the live word. Refuses under w0." },
        "f_not": { "def": "The 1’s complement of x within the live word - the bed’s NOT key.", "src": "x must be a whole number in the word. Refuses under w0: a decimal value has no width to complement within." },
        "f_shl": { "def": "x shifted left by one bit, the vacated bits zeros - the ≪ key.", "src": "Bits shifted past the width set the overflow flag; the result wraps." },
        "f_shr": { "def": "x shifted right by one bit, logically - the ≫ key.", "src": "The vacated high bits are zeros; there is no arithmetic (sign-preserving) shift on this face." },
        "f_nshl": { "def": "x shifted left by the count taken off the stack, spoken value-then-count - the n ≪ key.", "src": "The count is unsigned: a negative or fractional count refuses; a count of the width or more shifts everything out." },
        "f_nshr": { "def": "x shifted right by the count taken off the stack - the n ≫ key.", "src": "Logical: the vacated high bits are zeros." },
        "f_w0": { "def": "The word off: + − × ÷ act on exact decimals and the bit operations refuse - they have no width to work in. The scientific bed’s home state.", "src": "A mode setting: it persists until another width token or the bed changes it — or until a user-function call ends, whose boundary frame puts the machine back as it found it." },
        "f_w8": { "def": "Arithmetic becomes integer arithmetic in an 8-bit word: whole-number operands, truncating division, results wrapped into the word with the overflow flag set - and the bit operations become eligible at the width.", "src": "The display stays where the bed puts it: on the scientific bed the stack still reads decimal. A macro names the width it needs at its head; the call boundary puts the machine back when the body ends." },
        "f_w16": { "def": "Arithmetic becomes integer arithmetic in a 16-bit word: whole-number operands, truncating division, results wrapped into the word - and the bit operations become eligible at the width.", "src": "The display stays where the bed puts it." },
        "f_w32": { "def": "Arithmetic becomes integer arithmetic in a 32-bit word: whole-number operands, truncating division, results wrapped into the word - and the bit operations become eligible at the width.", "src": "The display stays where the bed puts it." },
        "f_w64": { "def": "Arithmetic becomes integer arithmetic in a 64-bit word: whole-number operands, truncating division, results wrapped into the word - and the bit operations become eligible at the width.", "src": "The display stays where the bed puts it. The programmer bed’s own width starts here." },
        "f_set_signed": { "def": "The top bit is a sign: values run from −2^(N−1) to 2^(N−1)−1 and the bit operations read two’s-complement patterns - the same setting the EE key toggles on the programmer bed.", "src": "A mode setting; it persists like the width does." },
        "f_set_unsigned": { "def": "Every bit is magnitude: values run from 0 to 2^N−1, and a negative is not a whole number in the word - the same setting the EE key toggles.", "src": "A mode setting; it persists like the width does." },
        "f_set_deg": { "def": "The angle mode: trig arguments are degrees and every inverse-trig result comes back in degrees - the same setting the Deg/Rad key toggles.", "src": "A mode setting; it persists — interactively, and within a user-function body until its call ends, when the boundary frame puts the machine back as it found it." },
        "f_set_rad": { "def": "The angle mode: trig arguments are radians and every inverse-trig result comes back in radians - the same setting the Deg/Rad key toggles.", "src": "A mode setting; it persists — interactively, and within a user-function body until its call ends, when the boundary frame puts the machine back as it found it." },
        "f_to_rad": { "def": "Consumes X and answers in radians: when the mode the user is in — the mode at the function boundary when a body is running, the live mode otherwise — is degrees, X is read as degrees and converted; in radians it passes through untouched.", "src": "The front door of a macro that wants its angles in radians whatever the machine was left in." },
        "f_from_rad": { "def": "Consumes X, which is an angle in radians, and answers in the user’s mode: degrees converts, radians passes through.", "src": "The exit door of the same macro: a value the body computed in radians, handed back in the unit the user reads." },
        "f_to_deg": { "def": "Consumes X and answers in degrees: the user in radians has X read as radians and converted; the user in degrees passes through.", "src": "The mirror of to_rad." },
        "f_from_deg": { "def": "Consumes X, which is an angle in degrees, and answers in the user’s mode: radians converts, degrees passes through.", "src": "The mirror of from_rad." },
    },
};
