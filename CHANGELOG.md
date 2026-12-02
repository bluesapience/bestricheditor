# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.6.2] - 2026-12-02

### Fixed
- **The editor no longer hangs on Markdown lines that start with `|` but aren't a table**, such as `| total | count`. This hit every mode through `setJSON` with a markdown block, typing in BREW's Markdown source, and pasting Markdown-looking text into BRE. The bug dates back to the first Markdown parser.
- **BREW code blocks keep their line breaks.** Chrome stores a newline typed in a `<pre>` as `<br>`, which BREW's model dropped, so Enter in a code block lost the line break. Tab or Shift+Tab over several lines also merged them. `<br>` now reads as a newline, except Chrome's trailing placeholder `<br>`, so one Enter at the end is one newline. Tab maps positions through the `<br>`s without rewriting them, so the browser's undo history stays intact and Tab on an empty last line keeps the blank line above it. Indenting never inserts newlines. In BRE, indenting the last lines no longer adds a trailing newline in Chrome.
- **Indenting many code lines no longer freezes the page.** Chrome takes about 1.3–1.6 s for 1,000 lines with one editing command per line, and about 15 s for 3,000. BRE now indents any multi-line selection in one step, which is still a single undo step. BREW uses one native step per line only while lines × block length stays at or under 200,000 characters (20 lines in a 5,000-line block: about 13 ms, against about 130 ms before). Above that it indents in one fast step that the browser's undo does not record.
- **BREW Markdown shortcuts use the browser's editing commands**, so Undo and Redo revert them cleanly: first the block change, then the typed text. Before, Undo could delete text in the previous paragraph. Where Chrome can't convert cleanly, the shortcut doesn't fire and the typed text stays as written: a list or divider directly next to a list (Chrome merges the paragraph into the list and its text is lost), a paragraph containing an inline formula (Chrome nests the heading in the paragraph and strips the formula), and the line after a list when it has several soft line breaks (Chrome nests the block). A trigger typed after a soft line break stays text; at the start, a paragraph with soft line breaks converts whole. Converting those cases by direct DOM edits broke the browser's undo history, and a later Cmd+Z could delete text. Headings, quotes and code blocks next to lists still convert. The block below the paragraph is left untouched. Shortcuts also work on the line Chrome creates after leaving a list. A check after every conversion moves any block a browser left nested back to the top level. A shortcut typed into an empty document no longer loses its paragraph.
- **An emptied BREW document keeps its last paragraph** and shows the placeholder on it (`data-bre-empty`, on the reading-start side in right-to-left text). Removing the paragraph stranded the browser's undo history, so Undo after clearing the document did nothing. `getHTML()` still returns `''` and `getJSON()` no blocks for a document the user emptied; a document loaded as one empty paragraph keeps that block and its id until it is edited. The placeholder also shows after clicking into an empty editor, and isn't copied onto the next line by Enter.
- **BREW:** focusing an empty editor from code or with Tab gives the caret a paragraph, as a click does, and Backspace no longer removes the last empty block (an empty heading or quote becomes a paragraph; an empty code block stays), so typing, Undo and Redo don't leave a stray `<p></p>`.
- **BREW Code button** on an empty paragraph puts the caret in the code block, and block buttons work in an empty editor.
- **Markdown with long runs of unclosed `[`, `![`, `[a](`, `_` or `<u>`**, or a link target with thousands of spaces, parses in linear time; such lines took seconds. Emphasis nested more than 100 levels deep stays text instead of overflowing the stack.
- **HTML import** reads formula attributes written in upper case.
- **Shortcut labels** show `⌘` in Chrome on macOS, which reports its platform in lower case.
- **BREW:** a failed image upload in an empty editor puts the paragraph back.
- **BREW Markdown shortcuts follow the same rules as BRE:**
  - They no longer fire during IME composition or on pasted text.
  - Numbered lists start only from `1. ` or `1) `, so `12. ` stays text.
- **BRE link dialog accepts `localhost:3000`, `example.com:8080` and similar.** The field was validated before the scheme was added.
- **Escape, then Shift+Tab, leaves a code block.** Pressing Shift cleared the Escape release, so the line was outdented instead.
- **Undo:**
  - Typing straight after a paste, after Enter in a code block, or after a drag reorder is now its own undo step.
- **Formula source:**
  - LaTeX that contains `<` or `>` is now stored in `data-bre-latex-enc` (URI-encoded). All other LaTeX stays in plain `data-bre-latex`, exactly as earlier versions wrote it, so no stored value is reinterpreted.
  - HTML saved by 0.6.1 or earlier whose `data-bre-latex` contains `<` or `>` (for example `a[i]>b`) is upgraded when loaded, so the formula survives. The upgrade runs inside the sanitizer on the parsed attribute, so every entity and quoting form is handled and other attributes are never touched.
  - A formula element with an empty or missing source keeps its text. A malformed `data-bre-latex-enc` falls back to `data-bre-latex`.
- **HTML import:**
  - A paragraph that holds only an inline formula stays a paragraph.
  - BREM's Markdown preview exports a line that is only `$x$` as a formula block, which is what that line means in Markdown.
- **BREM `getHTML()`:**
  - It no longer emits empty `<p></p>` pairs when an image or video shares its line with text, including when the image is inside bold or italic text.
  - Repeat calls return the cached string; before, the whole document was serialised again each time (about 0.9 s at 5,000 blocks in jsdom).
- **Markdown tables:** a row such as `| a-b | 3 |` is no longer taken for the separator row. Only rows made of dashes, colons and pipes count (`| --- | :--: |`, `|---+---|`, empty cells allowed), and the check is linear even on crafted near-miss lines.
- **Markdown:** a line that is only a formula with leading spaces (`  $x^2$`) exports as a formula block.
- **BREW** keeps a display-off formula block and a paragraph holding only an inline formula apart, so neither changes type on a round-trip.
- **Formula HTML with an unpaired surrogate character** no longer makes `getHTML()`, paste or `setHTML()` throw.
- **Link guessing:**
  - Domains such as `docs.rs`, `obsidian.md` and `bun.sh` get `https://`, including with a capitalised first letter (`Docs.rs`).
  - Names that end in a real TLD (`.md`, `.sh`, `.rs`, `.py`, `.zip`, `.mov`) count as files only when they have capitals past the first letter (`README.md`). So a lowercase `readme.md` or `setup.py` becomes `https://…`.
  - A `mailto:` query may contain spaces (`a@b.com?subject=Hello world`).
  - `name@example.com?subject=…` becomes `mailto:`.
  - Out-of-range IPv4 addresses such as `999.1.1.1` are left as typed.
  - A URL containing a line separator no longer throws.
- **Formulas whose LaTeX contains `]>`, `-->` or `</style`** (for example `a[i]>b`) keep their source. DOMPurify dropped the `data-bre-latex` attribute for such values, so HTML round-trips turned them into paragraphs and BREW loaded them with empty LaTeX.
- **Undo after Enter, paste, Tab or a block command** now undoes only what you typed afterwards. In 0.6.1, typing straight after Enter undid together with the split.
- **A formatting key that changes nothing** (for example Ctrl+B with no selection, or Shift+Tab on an unindented line) no longer adds an empty undo step or clears redo.
- **Link scheme guessing:**
  - `localhost`, `localhost:3000` and IPv4 addresses get `http://`.
  - Hosts with non-ASCII letters, such as `münchen.de`, get `https://`.
  - Bare filenames (`file.txt`, `README.md`) and other schemes (`tel:`, `sms:`) are left as typed, so `tel:` is rejected as before instead of becoming `https://tel:…`.
- **HTML import:**
  - List items, table cells or paragraphs that carry formula attributes keep their content.
  - Text or blocks inside `.bre-columns` but outside a column are no longer dropped.
  - `data-bre-video-src` must be `http(s)`.
- **Tab in code blocks:**
  - Tab is no longer swallowed when the selection extends outside the block.
  - After pressing Escape in one code block, Tab indents again once you move to another code block.
- **BRE Markdown shortcuts:**
  - They only fire on real typing: not during IME composition, not on synthetic input events, and not on the editor's own plain-text paste.
  - Numbered lists start only from `1. ` or `1) `, because the model has no start number.
- **BREW** keeps its larger bottom padding (the click target below the last line); 0.6.1's new surface padding had overridden it.
- **Code indent** leaves blank lines blank when indenting several lines.

### Added
- `markdownShortcuts` option (BRE and BREW, default `true`). Set it to `false` to turn the typing shortcuts off.
- Code fields have an `aria-description` (`messages.codeTabHint`) explaining that Tab indents and that Escape, then Tab, moves on. The README now lists the Markdown shortcuts and Tab / Escape behaviour.

### Changed (since 0.6.0, for hosts upgrading)
- **Size limits** (`npm run size`): ESM 50 kB, UMD core 60.5 kB.
- **`getJSON()` returns a shared object in every mode.** BRE already did; BREW and BREM now do too. Repeat calls return the same object until the document changes. Treat it as read-only, and copy it (`structuredClone`) before modifying.
- **Exported HTML:**
  - Formula blocks are wrapped in `<div data-bre-type="formula" …>`, including inline ones (`displayMode: false`).
  - BREM's inline math is wrapped in a `<span data-bre-type="formula" …>`.
  - Video figures carry `data-bre-video-src`.
- **The BREW writing surface has padding** (`--bre-pad`, default `10px`), so hosts that already padded it get extra space.
- **Shortcut labels show `Ctrl+` off Apple platforms and `⌘` on them.** `messages.link` is now `Link (Ctrl+K)` or `Link (⌘K)`, and the BREW bold, italic and underline labels follow the same rule.
- **New BRE tables start with empty cells** that show placeholders, instead of "Header 1 / Header 2". A table whose header row is left blank exports to Markdown as headerless.

### Performance
- The BRE Markdown-shortcut check exits before any DOM work unless the key and the paragraph's first character could complete a trigger.
- HTML import skips the formula pass when the input has no `data-bre-` attributes.
- The virtualized editor measures all blocks leaving the window before removing any, so a large jump forces one layout instead of one per block.
- An undo snapshot keeps the previous redo stack alive only when it may be taken back: formatting, Tab and link checkpoints.
- `setJSON()` in BREW and BREM releases the previous document straight away: BREW's model and `getJSON()` cache, BREM's render, HTML string and `getJSON()` cache. In BREW that's about 4 MB at 5,000 blocks that used to stay alive until the next `getJSON()`.
- After a large scroll jump, the virtualized editor measures the blocks it rendered and re-picks the window if the height estimates moved, so the viewport is never left partly blank until the next scroll. It keeps the current window while it still covers the viewport with a few blocks to spare. This stops a loop, present since the virtualized renderer was added, in which the window flipped by one block every frame after scrolling stopped: a jittering scrollbar at 12–15% CPU. It happened in about 4% of scroll stops. Column sub-blocks leaving the window are released.
- BREW multi-line Tab uses one native step per line only for up to 64 lines (Chrome costs about 0.3–0.5 ms per line even for short lines), so a few hundred short lines indent in about 3 ms instead of about 100 ms. Locating the caret in large code blocks no longer copies the DOM.
- Dead write-only bookkeeping removed from BRE; one extra minifier pass.

### Tests
- The test environment now emulates the browser's `execCommand` for `insertText`, `delete`, `insertHTML` and `formatBlock`, and refuses nested calls as Chrome does, instead of always reporting it unsupported, so tests cover the path browsers take.

## [0.6.1] - 2026-12-01

### Added
- **Markdown typing shortcuts in BRE and BREW.** At the start of a paragraph, `# ` … `###### `, `- ` / `* ` / `+ `, `1. `, `> `, ` ``` ` and `---` turn it into a heading, list, quote, code block or divider. Pasted text is not converted, and in BRE one Undo restores the literal text.
- **Tab indents code** in BRE and BREW code blocks; Shift+Tab outdents, and also works on several selected lines. Press Escape first to Tab out of the block.

### Fixed
- **Virtualized BRE no longer goes blank on a backward jump.** Jumping up by more than the render window (scrollbar drag, Home, `scrollTo`, anchor links) threw `NotFoundError` from `insertBefore` and left no blocks rendered until the next scroll.
- **`setHTML(getHTML())` keeps formulas, YouTube/Vimeo videos and columns.** Exported formulas carry `data-bre-type="formula"`, `data-bre-latex` and `data-bre-display`, and embedded videos carry `data-bre-video-src` on their `<figure>`. The importer reads these attributes and `.bre-columns`. BREW and BREM still flatten columns, by design.
- **Inserting a table from the slash menu focuses the first cell.** BRE tables also start with empty cells that show placeholders, as in BREW, instead of literal "Header 1 / Header 2" text.
- **Undo is finer-grained in BRE.** Bold, italic, underline, inline code and links are each their own undo step. Typing pauses longer than a second start a new step, and continuous typing gets a checkpoint every 5 seconds.
- **Links without a scheme**, such as `example.com/path`, become `https://example.com/path` instead of a relative link, and `name@example.com` becomes `mailto:`.
- **Shortcut labels** show `Ctrl+` on Windows and Linux, and `⌘` only on Apple platforms.
- **BREW** has padding around its writing surface in the default theme.
- **Duplicate block ids** passed to BRE `setJSON()` get fresh ids; the first occurrence keeps its id.
- **BREM `getHTML()`** no longer wraps each image or video figure in empty `<p></p>` pairs.
- **`getJSON()` returns the same object** on repeat calls in BREW and BREM, as it already did in BRE, until something changes.

### Docs
- CSP: documents that contain formulas need `style-src-attr 'unsafe-inline'` in every build, because KaTeX uses inline styles.

## [0.6.0] - 2026-11-24

### Added
- **Image upload in all three modes.** `uploadImage(file) => Promise<string>` now also works in BREW (toolbar picker, drop and paste at the caret) and BREM (drop/paste at the cursor with a `![Uploading …]()` placeholder that becomes the real image). BRE drops now land above or below the block under the pointer, including inside a columns block. One image per drop, paste or pick; extra files are ignored with a single `error` event. New `uploadMaxSize` option, `data-bre-dragover` marker while files are dragged over the editor, and README recipes for Firebase Storage, S3 and a generic endpoint. BREW and BREM now accept `onError`. In BREW, Undo / Redo (Cmd/Ctrl+Z, Shift+Z) now removes and restores an uploaded image (and the paragraph split) as long as it was the last change; after you type, the browser's own undo takes over.

### Fixed
- **BRE lists** now look like BREW and BREM lists: the same `--bre-list-indent` (default `2em`), markers hanging to the left of the text, and the same gap after the bullet or number. Numbered items also no longer show a stray bullet next to the number.
- **BREW and BREM lists** no longer hang outside the editor's left edge when the host page resets list padding (`* { padding: 0 }`): lists get a `--bre-list-indent` (default `2em`) in `bre.css`.

### Changed
- **BREW link dialog** (insert and edit) now opens just below its line and spans the block's width, like the formula dialog.
- Dropping or pasting an image file with no `uploadImage` is ignored and reported through `error` (`type: 'upload'`) instead of being swallowed silently.
- **Headerless tables** (`hasHeader: false`) are preserved by the HTML importer and in BRE, BREW and BREM.
- BREM computes the sanitized preview once per Markdown revision and shares it with `getHTML()`; `blocksToMarkdown` handles plain links without a DOM parse.

## [0.5.0] - 2026-11-18

### Upgrading from 0.4.x — read this first

0.5.0 changes defaults and a few public surfaces. Check these:

- **Styling (CSS).**
  - The old theme variables are gone: `--bre-color-*`, `--bre-font-*`, `--bre-editor-max-width`, `--bre-editor-padding`. Your **content** (fonts, colors, headings, lists, quotes, code) now simply inherits from your page — nothing to configure.
  - The editor's own UI (menus, popups, dialogs, buttons) has a neutral default look driven by a new, smaller variable set: `--bre-accent`, `--bre-accent-text`, `--bre-surface`, `--bre-border`, `--bre-radius` (now defaults to `0`, was `6px`), `--bre-shadow`, `--bre-pad`, `--bre-focus`, `--bre-gutter`, `--bre-tail`, `--bre-min-height`. Rough mapping: `--bre-color-accent` → `--bre-accent`, `--bre-color-bg` → `--bre-surface`, `--bre-color-border` → `--bre-border`.
  - Want no default look? Import `bestricheditor/base.css` instead of `bestricheditor/dist/bre.css`.
  - The BRE editor now reserves a small left gutter for the drag handle (`--bre-gutter`, default `1.75em`) and some space below the last block (`--bre-tail`). If you added your own left padding for the handle, remove it.
- **KaTeX CSS is no longer injected from a CDN.** Add `import 'bestricheditor/katex.css'` (or pass `katexCssUrl`). KaTeX itself loads lazily, only when a formula is rendered.
- **Bundlers:** the ESM build keeps `dompurify` and `katex` as external dependencies (your bundler dedupes them). No change for normal bundler use; a plain `<script type="module">` page needs an import map (see `demo/index.html`). The UMD/CDN build is unchanged for script-tag users but now lazy-loads `bre.katex.umd.js` from the same folder.
- **`require()`:** CommonJS now loads `dist/bre.umd.cjs` (the package is `"type": "module"`); types for CJS are in `types/index.d.cts`.
- **`virtualize` now defaults to `'auto'`** (on above 300 blocks). Find-in-page and printing only see rendered blocks while virtualized; pass `virtualize: false` to keep the old behaviour.
- **`getJSON()` returns sanitized, read-only data:** treat the returned object as immutable (it is shared with undo history; repeat calls return the same object until something changes). `html` fields are sanitized, `data:` URIs are never allowed, media `src` must be `http(s)`, `mailto` or a relative URL, and block ids are limited to `[\w.:-]{1,128}`.
- **Interaction changes:** a single click on a loaded image/audio/video now **selects** it (Delete removes it; double-click or the block menu replaces its source) instead of opening the URL prompt. URL, link and formula entry use an inline dialog instead of `window.prompt` (pass `prompt` to supply your own). Table controls appear only while editing a table.
- **BRE DOM:** blocks are two elements (wrapper + content) with one shared drag handle; code relying on per-block `.bre-drag-handle` elements or the old `bre-block` structure needs updating. Custom block plugins now receive `render(block, ctx)`.


### Added
- **Notion-style block selection and menu**: click image/audio/video/divider to select, `Backspace`/`Delete` removes; click the drag handle (or `Alt+Shift+M`) for a Replace / Duplicate / Delete menu; double-click media to replace. A single click on loaded media no longer opens the URL prompt (empty placeholders still do).
- **BREW block deletion**: clicking an image/audio/video/divider selects it (`Backspace`/`Delete` removes it via the browser's undo-able delete, `Esc` deselects, `Enter` or double-click edits media); media and formula dialogs have a **Remove** button; tables have a **Delete table** button; formulas edit in a dialog instead of `window.prompt`.
- **Delete a block**: "Delete table" button, `Ctrl/Cmd+Shift+Backspace` on any block, and Backspace at the start of the block after a divider.
- **Read-only mode** (`readOnly` option, `setReadOnly()` / `isReadOnly()`) in all three modes.
- **Placeholder** option for all modes (shown in an empty editor).
- **Image upload hook** `uploadImage(file) => Promise<string>` for paste, drop and the slash menu / click picker (BRE); URLs are sanitized, failures emit `error`.
- **Events**: `on()` / `off()` plus `onReady`, `onFocus`, `onBlur`, `onSelectionChange`, `onError` in all modes; `focus()`, `blur()`, `isEmpty()`.
- **Custom blocks**: `registerBlock(def)` (also `editor.registerBlock`) with `render`, `serialize`, `toHTML`, `fromHTML`, slash-menu entry.
- **Versioned schema**: `migrateDocument()` and `CURRENT_VERSION`; older/missing versions are migrated on `setJSON`, newer ones load best-effort with a warning.
- **i18n**: `messages` option (all UI strings), `dir` option (`ltr` | `rtl` | `auto`).
- **Accessibility**: ARIA roles/labels, listbox slash menu with `aria-activedescendant`, live-region announcements, keyboard block move (Alt+Shift+Arrow).
- **Paste pipeline**: Word / Google Docs cleanup, nested-list flattening, Markdown-text paste, multi-line plain-text paste; hostile HTML dropped on drop events too.
- `virtualize: 'auto'` (new default) with `virtualizeThreshold` (default 300).
- Block ↔ Markdown conversion (`blocksToMarkdown`, `markdownToBlocks`); BREM `getJSON({ as: 'blocks' })`.
- Tests (`npm test`, 49 tests: core, BRE, cross-mode round-trips, XSS fixtures).
- Hand-written TypeScript definitions (`types/index.d.ts`, exposed via `exports` / `types`).
- Sourcemaps for all production JS outputs, published in the package.
- `bestricheditor/katex.css` export: KaTeX stylesheet plus woff2 fonts (`dist/katex.css`, `dist/fonts/`).
- `dist/bre.katex.umd.js`: separate, lazily loaded KaTeX bundle for the UMD/CDN build (override with `window.BRE_KATEX_URL`, opt out with `false`).
- `setKaTeXCssUrl()` / `options.katexCssUrl` opt-in for injecting a KaTeX stylesheet.
- `size-limit` budgets (`npm run size`), `npm run bench` (jsdom benchmark with `--write` / `--check` baselines), `npm test` runner.
- CI workflow, CONTRIBUTING, CODE_OF_CONDUCT, issue and PR templates.

### Fixed
- **`data:` URIs are never allowed in editor HTML** — stripped from `src`, `href`, `poster`, `srcset` and SVG `href` (images, video, links), in every mode and in pasted HTML. Previously DOMPurify let them through on media tags.
- **`getJSON()` and `change` payloads are sanitized.** Block `html` was returned exactly as loaded or typed, so a host that rendered it (or stored it for others to render) could be exposed. Output is now cleaned once per block object (cached; plain text and attribute-less `<b>/<i>/<u>/<em>/<strong>/<code>/…` skip DOMPurify), including blocks nested in columns and text restored by undo. `setJSON()` stays fast: cleaning happens when you read, not when you load. Repeat `getJSON()` calls return the same object until something changes.
- **Security**: content `id`/`name` attributes are dropped (or prefixed in the KaTeX/media path) so a document can no longer DOM-clobber `window.BRE_KATEX_URL` and inject a script in the UMD build; the UMD loader also only accepts a string URL / a real KaTeX object. BREW no longer lets an unclosed `<a>`/`<b>` in one block leak into the next. Loaded documents have media `src` checked against the URL policy and block ids restricted to a safe charset. The DOMPurify hook is always removed (`try/finally`).
- **Dialogs / focus**: Cmd/Ctrl+Z inside the input dialog no longer undoes the document; dialogs always get a position and account for a scrolled editor; they close on `pointerdown` outside; undo after deleting a block keeps focus in the editor; table/media buttons keep focus on mousedown so the focus-only controls don't hide in Safari/Firefox.
- **Drag handle**: right/middle press ignored; stale press dropped; handle stays visible in the gutter beside tall blocks; the click that follows a handle press no longer adds a line at the end. Table arrows leave a table only from the cell's edge.
- **Accessibility**: `Alt+Shift+M` works on macOS (physical key) and is advertised via `aria-keyshortcuts`; the block menu exposes the active item (`aria-activedescendant`); BREW announces selection/deletion (live region), names the selected block, labels media buttons ("Edit image"), and `↓`/`↑` at a paragraph's edge selects an adjacent image/divider so keyboard users can reach Edit/Remove.
- **Packaging**: a `LICENSE` file ships; UMD builds no longer reference unpublished sourcemaps; `require()` consumers get `types/index.d.cts`.
- **Adding a line at the end of the document**: in BRE, clicking the empty space below the last block puts the caret there, or adds a new paragraph when the last block can't take text (image, audio, video, table, divider, code, formula); `↓` on a selected last block and `↓` from a table's last row do the same (`↑` from the first row moves up). BREW gets the table arrows too, and its end-of-document paragraph no longer depends on `execCommand('insertHTML')`. The theme reserves a clickable tail below the content (`--bre-tail`, default 3em; the editor also has a `--bre-min-height`), so there is always somewhere to click even in a long document.
- Table controls (add/remove row/column, delete table) are shown only while the caret is inside the table, in BRE and BREW. In BRE, focus is restored to a cell after each action so the controls stay up.
- BREW: the media and formula edit dialogs now span the width of the block they edit (min 280 px, never wider than the editor).
- BREW: you can add a line at the end of the document when the last block is an image, audio, video, table, divider or code block — click the empty space below it, or press `↓` on the selected block (also selects/moves between neighbouring blocks).
- BREW: media **Edit / Remove** buttons now float over the block's top-left corner when it is selected or hovered (instead of sitting permanently underneath).
- BREW: media dialog opens with its top-left corner on the block's top-left corner. YouTube/Vimeo embeds (iframes) and native `<video>` (double-click = fullscreen) couldn't be selected or edited by click, so every image/audio/video block now has **Edit** and **Remove** buttons under it (hidden in read-only; never part of `getJSON`/`getHTML`).
- BREW: link, media and formula dialogs opened at the editor's top-left corner; they now appear just below the element or selection they edit, clamped inside the editor.
- BREW: captions under image/audio/video are editable inline again (click and type; Enter commits), with a placeholder when empty; they lock in read-only mode.
- BREW: table control buttons and KaTeX markup were stripped from editor-generated snippets (toolbar-inserted tables/formulas); they are now sanitized with the right allowances.
- Columns content was silently dropped when a BRE document was loaded into BREW or BREM (data shape `columns` vs `children`); both shapes are now read.
- `<style>`, `<form>`, `<input>`, `<button>` and friends are stripped from all sanitized content.
- `getHTML()` no longer caches the plain-text formula fallback while KaTeX is still loading (BRE and BREW).
- BREW formulas keep their KaTeX markup (SVG, layout styles) on `setJSON`.
- A user-registered `paste` transform no longer disables the built-in HTML paste.
- Malformed nested data no longer crashes the load: unknown types inside columns, non-array table rows, missing ids/data are normalized recursively.
- Drag reorder in virtualized mode dropped blocks at the wrong index and blanked the viewport; moves, undo and keyboard moves now keep the scroll window.
- Undo/redo: focus stays in the editor after structural undo; no-op key presses no longer push empty undo entries or wipe the redo stack; restored raw HTML is re-sanitized lazily.
- Inline code mark (`Cmd+/`, `<>` button) now updates the model, fires `change` and is undoable.
- Cmd+B/I/U no longer apply native formatting in blocks that don't support the mark (and table cells).
- Slash menu: Enter/Tab with no results closes the menu instead of getting stuck.
- Enter replaces a selection instead of moving it to the next block; Enter in a list continues the list and an empty item exits it.
- Custom blocks inside columns persist their data; dropping a non-image file no longer navigates away.
- `embedAllowlist` is honored by BREM and BREW (preview and `getHTML`); YouTube `/embed/`, `/shorts/`, `/live/`, `m.youtube.com` URLs embed correctly.
- BREW: typing on an empty first line is wrapped in a paragraph so block-type controls work.
- `require('bestricheditor')` works: the CommonJS/UMD build is emitted as `dist/bre.umd.cjs` (the package is `"type":"module"`).
- KaTeX output is passed through the sanitizer before insertion.
- RTL: drag handle sits on the correct side.
- The production bundle no longer drops block registration (`sideEffects` flag).
- **BRE → BREM `setJSON` silently produced an empty document** (data loss). Block documents are now converted to Markdown; BREM/BREW/BRE all accept each other's documents.
- Multiple editors on a page no longer share one video-embed allowlist (it now flows per instance).
- Default `getHTML()` no longer strips video embeds and formula markup.
- `style` attributes are stripped from sanitized content; for KaTeX output only an allowlist of layout properties with numeric values is kept (no `url()` / `expression()` / escape smuggling).
- Heading `level` from document data is clamped to 1–6 (a crafted level could previously inject markup into `getHTML()`).
- Numbered lists restart correctly after non-list blocks.

### Changed
- **Styling**: `bre.css` now includes a default look for the editor's OWN UI (menus, popups, dialogs, buttons, selection outline, table/media controls, drag-handle gutter), driven by `--bre-accent`, `--bre-accent-text`, `--bre-surface`, `--bre-border`, `--bre-radius`, `--bre-shadow`, `--bre-pad`, `--bre-focus`, `--bre-gutter`, `--bre-min-height`. Defaults use system colors (black buttons/white text on light pages, inverted on dark). Rules are plain single-class selectors so CSS resets (`* { padding: 0 }`, Tailwind preflight) cannot wipe the menu/button spacing, while a host rule for the same class still overrides them; only the variable defaults are zero-specificity. Content (text, headings, lists, quotes, code) is still never styled. For structure only, import `bestricheditor/base.css` (`dist/bre-base.css`, 1.5 kB gz). This replaces the earlier "no visual styling at all" policy.
- **BRE input dialogs**: URL, link and formula entry use the same inline dialog as BREW (shared `src/ui/dialog.js`) instead of the browser's `window.prompt` — positioned at the block, validated inline (`aria-invalid`), keyboard friendly (Enter/Esc), and styleable. `options.prompt` still overrides it.
- **Performance (BRE)**: structural-sharing state (O(1) undo snapshots, O(1) block lookup), no sanitizing on the keystroke path (lazy, per touched block), per-block HTML cache for `getHTML()`, one shared drag handle (2 elements per block instead of ~12), plain-text fast path (no DOMPurify for markup-free text), identity-based diff on undo/redo.
- **BREM**: block→Markdown conversion has a DOM-free fast path for simple inline markup and the preview is built from a single sanitized fragment (5,000-block `setJSON`: ~2.6 s → ~0.4 s in jsdom).
- **BREW**: incremental block model; `getJSON` / `getHTML` no longer re-walk the DOM.
- **Styling policy**: the stylesheet is now structural-only (no colors, fonts, sizes, spacing, radii, shadows or variables); everything inherits from the host. Floating UI uses system colors (`Canvas`, `CanvasText`, `Highlight`) so it is legible on any page.
- IDs use Web Crypto (64 bits) instead of `Math.random().slice(2, 10)`.
- KaTeX loads only when a formula is first needed (previously at import time).
- ESM size limit is 34 kB gz (was 32): three modes, converters, paste cleaning and upload now ship.
- All production builds (ESM, UMD) are minified with terser.
- `dist/` is cleaned before every build (stale KaTeX chunks no longer accumulate in the package).
- ESM build keeps `dompurify` and `katex` external so consumer bundlers can dedupe them; KaTeX is loaded via dynamic `import('katex')`.
- UMD build no longer inlines KaTeX (core UMD ~30 kB gzip, down from ~206 kB).
- KaTeX CSS is no longer injected from jsDelivr by default.
- `package.json`: `exports` map (types/import/require/css), `sideEffects: ["**/*.css"]`, `files`, `engines`.
- README: documents new options, events, sizes, CSP, and the "no visual opinions" styling policy.

### Removed
- Theming CSS variable documentation (`--bre-color-*`); the library inherits styling from the host.
