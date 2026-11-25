/* PocketRPN documentation renderer - the markdown subset the Help chapters and
   the About copy use, plus the docs.js text parser.

   Loaded by a classic <script src> after docs.js (which installs the RPN_DOCS
   string) and before app.js, so the same file also runs under Node:

     const MD = require('./md.js');
     MD.md('**bold** and _italic_');   // '<p><b>bold</b> and <i>italic</i></p>'

   Everything here is pure: text in, html out. It touches no DOM and reads no
   storage. The one piece of app-awareness is the internal-doc-link branch in
   mdInline, which turns a [label](#chapter) into a tap target: it emits the
   same onclick="docLink(...)" string app.js has always emitted and resolves
   "is this chapter known?" against the parsed DOCS map it owns. docLink itself
   stays a global function in app.js (an inline-handler target that must travel
   into the pop-out), so this file never calls it - it only writes the string.

   escHtml lives here and is exported, because app.js escapes stack rows,
   register names, and user-function rows with the same helper; app.js aliases
   it so there is exactly one definition. */

'use strict';

(function () {
    // HTML-escape the three characters that cannot appear raw in text.
    function escHtml(s) {
        return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    }

    // Tags that survive mdInline un-escaped: the inline markup the docs prose is
    // allowed to carry. Anything else - or any tag with attributes - is escaped.
    const DOC_TAGS = /^<\/?(b|i|em|strong|sup|sub|br)\/?>$/;

    // One block's text -> inline html. Escape non-allowlisted tags first (so a
    // rejected tag's '&' is escaped exactly once), then bare ampersands. The
    // entity test allows a digit after the first letter (&sup2;, &sup3;).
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
    // heading) each. No lists, tables or nesting.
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
    // up to the next one is its body. Ids are explicit MENU_TREE keys, not derived
    // from heading text.
    function parseDocs(source) {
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
    }

    // CONDITIONAL PROSE: [@web:...] and [@app:...].
    //
    // docs.js feeds two readers - the LCD Menu and the desktop landing page - and
    // chapters can mark prose for one of them inline:
    //
    //     general prose [@web:landing-page only][@app:on-device only] more
    //
    // Rules (hand-scanned, no regex, no nesting): only these two tags exist; any
    // other '[' passes through verbatim; the body ends at the first unescaped ']';
    // \] and \[ are literal; an unclosed marker is left as typed. Filtering happens
    // on the RAW chapter text, before md() sees it, so a surviving body still gets
    // full markdown.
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

    // The parsed docs and whether docs.js loaded at all. Computed at load from the
    // RPN_DOCS string docs.js installs; a missing file degrades to an empty map and
    // DOCS_LOADED false, which docHtml reports as "Documentation unavailable".
    const DOCS_LOADED = typeof RPN_DOCS === 'string';
    const DOCS = parseDocs(typeof RPN_DOCS === 'string' ? RPN_DOCS : null);

    // Page html for a doc id. Failure is never a blank screen: a missing section
    // names the id, and a docs.js that did not load at all says so. The Menu reader
    // renders with [@web:...] stripped, [@app:...] kept.
    function docHtml(id) {
        if (DOCS[id] !== undefined) return md(docChannel(DOCS[id], 'app'));
        return DOCS_LOADED
            ? `<p class="menu-h">Missing documentation</p><p>${escHtml(id)}</p>`
            : '<p class="menu-h">Documentation unavailable</p>' +
              '<p>The docs.js file did not load, so no help text is available. ' +
              'It must sit beside this file; if it was recently added, reload ' +
              'with the browser cache cleared.</p>';
    }

    const MD = { escHtml, DOC_TAGS, mdInline, md, parseDocs, docChannel,
                 DOCS, DOCS_LOADED, docHtml };

    if (typeof module !== 'undefined' && module.exports) module.exports = MD;
    if (typeof window !== 'undefined') {
        window.RPN = (typeof window.RPN === 'object' && window.RPN) ? window.RPN : {};
        window.RPN.MD = MD;
    }

})();
