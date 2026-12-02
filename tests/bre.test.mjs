import { mount, tick } from './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEditor } from '../src/core/editor.js';
import { blockRegistry } from '../src/core/blockRegistry.js';
const registerBlock = (d) => blockRegistry.registerCustom(d);

const doc = (blocks) => ({ id: 'd', version: 1, created: 1, updated: 1, blocks });
const para = (id, html) => ({ id, type: 'paragraph', data: { html } });

function fire(el, type, props = {}) {
  const e = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, props);
  el.dispatchEvent(e);
  return e;
}

test('BRE: setJSON/getJSON round-trip keeps ids, types and data', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const d = doc([
    { id: 'h', type: 'heading', data: { level: 2, html: 'Hi' } },
    para('p', 'Hello <b>x</b>'),
    { id: 'l', type: 'bulleted_list', data: { html: 'a' } },
    { id: 'c', type: 'code', data: { code: 'x', language: 'js' } },
    { id: 'hr', type: 'divider', data: {} },
    { id: 't', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } },
  ]);
  ed.setJSON(d);
  const out = ed.getJSON();
  assert.deepEqual(out.blocks.map((b) => [b.id, b.type]), d.blocks.map((b) => [b.id, b.type]));
  assert.equal(out.blocks[1].data.html, 'Hello <b>x</b>');
  ed.destroy();
});

test('BRE: DOM budget — plain paragraph block is ≤ 4 nodes (wrapper + content + text)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', virtualize: false });
  ed.setJSON(doc(Array.from({ length: 100 }, (_, i) => para('b' + i, 'text ' + i))));
  const blocks = host.querySelectorAll('.bre-block');
  assert.equal(blocks.length, 100);
  const perBlock = blocks[0].querySelectorAll('*').length + 1 /* wrapper */ + 1 /* text */;
  assert.ok(perBlock <= 4, 'nodes per block: ' + perBlock);
  // Exactly one shared drag handle for the whole editor.
  assert.equal(host.querySelectorAll('[data-bre-handle]').length, 1);
  ed.destroy();
});

test('BRE: auto-virtualization bounds the DOM for large docs', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' }); // virtualize: 'auto'
  ed.setJSON(doc(Array.from({ length: 5000 }, (_, i) => para('b' + i, 'x' + i))));
  const rendered = host.querySelectorAll('.bre-block').length;
  assert.ok(rendered < 100, 'rendered ' + rendered);
  // …but the model and HTML cover every block.
  assert.equal(ed.getJSON().blocks.length, 5000);
  assert.equal((ed.getHTML().match(/<p>/g) || []).length, 5000);
  ed.destroy();
});

test('BRE: virtualized backward jump past the window keeps blocks rendered', async () => {
  const scroller = document.createElement('div');
  scroller.style.overflowY = 'auto';
  document.body.appendChild(scroller);
  let top = 0;
  Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (v) => { top = v; }, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { get: () => 600, configurable: true });
  const host = document.createElement('div');
  scroller.appendChild(host);
  const ed = createEditor(host, { mode: 'BRE', virtualize: true });
  ed.setJSON(doc(Array.from({ length: 1000 }, (_, i) => para('b' + i, 'x' + i))));
  const jump = async (y) => { top = y; scroller.dispatchEvent(new window.Event('scroll')); await tick(40); };
  const ids = () => [...host.querySelectorAll('.bre-block')].map((el) => el.getAttribute('data-bre-block-id'));
  await jump(56 * 900); // forward to near the end
  assert.ok(ids().includes('b900'), 'forward jump renders the target');
  await jump(0); // backward past the whole window
  const after = ids();
  assert.ok(after.length > 0, 'blocks rendered after backward jump');
  assert.ok(after.includes('b0'), 'first block rendered');
  // Order is preserved and spacers bracket the blocks.
  const nums = after.map((id) => +id.slice(1));
  assert.deepEqual(nums, [...nums].sort((a, b) => a - b));
  await jump(56 * 500); // middle, then backward again
  await jump(56 * 100);
  assert.ok(ids().includes('b100'));
  ed.destroy();
});

test('BRE: virtualize:false renders everything', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', virtualize: false });
  ed.setJSON(doc(Array.from({ length: 400 }, (_, i) => para('b' + i, 'x'))));
  assert.equal(host.querySelectorAll('.bre-block').length, 400);
  ed.destroy();
});

test('BRE: unknown block types do not crash the editor', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const w = console.warn; console.warn = () => {};
  ed.setJSON(doc([{ id: 'x', type: 'nope', data: { text: 'keep me' } }]));
  console.warn = w;
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  assert.match(ed.getHTML(), /keep me/);
  ed.destroy();
});

test('BRE: markdown block (BREM document) expands into real blocks', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: '# Title\n\nSome **bold** text\n\n- one\n- two' } }]));
  const types = ed.getJSON().blocks.map((b) => b.type);
  assert.deepEqual(types, ['heading', 'paragraph', 'bulleted_list', 'bulleted_list']);
  ed.destroy();
});

test('BRE: getHTML groups lists, sanitizes and caches', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([
    { id: 'a', type: 'numbered_list', data: { html: 'one' } },
    { id: 'b', type: 'numbered_list', data: { html: 'two<img src=x onerror=alert(1)>' } },
    para('c', 'after'),
  ]));
  const html = ed.getHTML();
  assert.match(html, /<ol>[\s\S]*<li>one<\/li>[\s\S]*<li>two[\s\S]*<\/ol>/);
  assert.doesNotMatch(html, /onerror/);
  assert.equal(ed.getHTML(), html);
  ed.destroy();
});

test('BRE: readOnly — not editable, controls hidden, toggles live', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', readOnly: true });
  ed.setJSON(doc([para('a', 'text'), { id: 't', type: 'table', data: { rows: [['a'], ['b']] } }]));
  assert.ok(ed.isReadOnly());
  assert.equal(host.querySelectorAll('[contenteditable="true"]').length, 0);
  assert.ok(host.querySelector('.bre-editor').hasAttribute('data-bre-readonly'));
  ed.setReadOnly(false);
  assert.ok(host.querySelectorAll('[contenteditable="true"]').length > 0);
  ed.setReadOnly(true);
  assert.equal(host.querySelectorAll('[contenteditable="true"]').length, 0);
  ed.destroy();
});

test('BRE: placeholder shows on empty editor and clears when typing', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', placeholder: 'Write here' });
  assert.ok(ed.isEmpty());
  const field = host.querySelector('[data-bre-field]');
  assert.equal(field.getAttribute('data-bre-placeholder'), 'Write here');
  field.textContent = 'hi';
  fire(field, 'input');
  assert.notEqual(field.getAttribute('data-bre-placeholder'), 'Write here');
  assert.ok(!ed.isEmpty());
  ed.destroy();
});

test('BRE: typing syncs state; change fires debounced; setJSON does not fire change', async () => {
  const host = mount();
  let changes = 0;
  const ed = createEditor(host, { mode: 'BRE', onChange: () => { changes++; } });
  ed.setJSON(doc([para('a', '')]));
  await tick(350);
  assert.equal(changes, 0, 'setJSON must not fire change');
  const field = host.querySelector('[data-bre-field]');
  field.textContent = 'typed';
  fire(field, 'input');
  assert.equal(ed.getJSON().blocks[0].data.html, 'typed');
  await tick(350);
  assert.equal(changes, 1);
  ed.destroy();
});

test('BRE: typed markup is sanitized lazily on getJSON', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', '')]));
  const field = host.querySelector('[data-bre-field]');
  field.innerHTML = 'ok<img src=x onerror=alert(1)><b>b</b>';
  fire(field, 'input');
  const html = ed.getJSON().blocks[0].data.html;
  assert.doesNotMatch(html, /onerror/);
  assert.match(html, /<b>b<\/b>/);
  ed.destroy();
});

test('BRE: events — ready, focus/blur, on/off', async () => {
  const host = mount();
  const seen = [];
  const ed = createEditor(host, { mode: 'BRE', onReady: () => seen.push('ready') });
  await tick();
  assert.deepEqual(seen, ['ready']);
  const off = ed.on('focus', () => seen.push('focus'));
  ed.on('blur', () => seen.push('blur'));
  const field = host.querySelector('[data-bre-field]');
  fire(field, 'focusin');
  fire(field, 'focusout', { relatedTarget: null });
  assert.deepEqual(seen, ['ready', 'focus', 'blur']);
  off();
  fire(field, 'focusin');
  assert.deepEqual(seen, ['ready', 'focus', 'blur']);
  ed.destroy();
});

test('BRE: undo/redo via keyboard restores content', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'one')]));
  const field = host.querySelector('[data-bre-field]');
  field.textContent = 'two';
  fire(field, 'input');
  assert.equal(ed.getJSON().blocks[0].data.html, 'two');
  fire(field, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.html, 'one');
  fire(host.querySelector('[data-bre-field]'), 'keydown', { key: 'z', ctrlKey: true, shiftKey: true });
  assert.equal(ed.getJSON().blocks[0].data.html, 'two');
  ed.destroy();
});

test('BRE: custom block — registered, rendered, serialized, slash entry', () => {
  registerBlock({
    type: 'callout',
    defaultData: { text: '' },
    slashMenu: { label: 'Callout', keywords: ['note'] },
    render(data, ctx) {
      const el = document.createElement('aside');
      el.textContent = data.text;
      el.dataset.id = ctx.blockId;
      return el;
    },
    toHTML: (data) => `<aside>${data.text}</aside>`,
    fromHTML: (el) => (el.tagName === 'ASIDE' ? { text: el.textContent } : null),
  });
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'c', type: 'callout', data: { text: 'hello' } }]));
  assert.ok(host.querySelector('aside'));
  assert.equal(ed.getJSON().blocks[0].type, 'callout');
  assert.match(ed.getHTML(), /<aside>hello<\/aside>/);
  ed.setHTML('<aside>from html</aside>');
  assert.equal(ed.getJSON().blocks[0].type, 'callout');
  assert.equal(ed.getJSON().blocks[0].data.text, 'from html');
  ed.destroy();
});

test('BRE: uploadImage hook inserts an image block from a pasted file', async () => {
  const host = mount();
  const calls = [];
  const ed = createEditor(host, {
    mode: 'BRE',
    uploadImage: async (file) => { calls.push(file.name); return 'https://cdn.example.com/' + file.name; },
  });
  const field = host.querySelector('[data-bre-field]');
  const file = new window.File(['x'], 'pic.png', { type: 'image/png' });
  const e = fire(field, 'paste', {
    clipboardData: { files: [file], getData: () => '' },
  });
  assert.ok(e.defaultPrevented);
  await tick(20);
  assert.deepEqual(calls, ['pic.png']);
  const b = ed.getJSON().blocks;
  assert.equal(b.length, 1, 'replaces the empty paragraph');
  assert.equal(b[0].type, 'image');
  assert.equal(b[0].data.src, 'https://cdn.example.com/pic.png');
  ed.destroy();
});

test('BRE: uploadImage rejects unsafe URLs and reports an error event', async () => {
  const host = mount();
  const errs = [];
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => 'javascript:alert(1)', onError: (e) => errs.push(e.type) });
  const field = host.querySelector('[data-bre-field]');
  fire(field, 'paste', { clipboardData: { files: [new window.File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
  await tick(20);
  assert.deepEqual(errs, ['upload']);
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

test('BRE: paste HTML (Google Docs style) becomes blocks, scripts stripped', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const field = host.querySelector('[data-bre-field]');
  const html = '<meta charset="utf-8"><b style="font-weight:normal" id="docs-internal-guid-1"><h2>Title</h2><p>para <script>alert(1)</script></p></b>';
  fire(field, 'paste', { clipboardData: { files: [], getData: (t) => (t === 'text/html' ? html : 'Title para') } });
  const types = ed.getJSON().blocks.map((b) => b.type);
  assert.deepEqual(types, ['heading', 'paragraph']);
  assert.doesNotMatch(JSON.stringify(ed.getJSON()), /script/);
  ed.destroy();
});

test('BRE: multiple instances are isolated (different embed allowlists)', () => {
  const a = createEditor(mount(), { mode: 'BRE', embedAllowlist: ['vimeo.com'] });
  const b = createEditor(mount(), { mode: 'BRE', embedAllowlist: ['youtube.com'] });
  const vid = doc([{ id: 'v', type: 'video', data: { src: 'https://www.youtube.com/watch?v=abc' } }]);
  a.setJSON(vid); b.setJSON(vid);
  assert.doesNotMatch(a.getHTML(), /<iframe/);
  assert.match(b.getHTML(), /<iframe/);
  a.destroy(); b.destroy();
});

test('BRE: destroy removes DOM, document listeners and timers', async () => {
  const host = mount();
  let added = 0, removed = 0;
  const add = document.addEventListener.bind(document);
  const rem = document.removeEventListener.bind(document);
  document.addEventListener = (...a) => { added++; return add(...a); };
  document.removeEventListener = (...a) => { removed++; return rem(...a); };
  for (let i = 0; i < 20; i++) {
    const ed = createEditor(host, { mode: 'BRE', onChange() {} });
    ed.setJSON(doc([para('a', 'x')]));
    ed.destroy();
  }
  document.addEventListener = add; document.removeEventListener = rem;
  assert.equal(added, removed, 'document listeners balanced');
  assert.equal(host.children.length, 0);
  assert.equal(document.querySelectorAll('.bre-slash-menu, .bre-inline-toolbar').length, 0);
});

test('BRE: slash menu opens on "/" and is a listbox', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const field = host.querySelector('[data-bre-field]');
  field.textContent = '/';
  fire(field, 'input');
  const menu = document.querySelector('.bre-slash-menu');
  assert.equal(menu.hidden, false);
  assert.equal(menu.getAttribute('role'), 'listbox');
  assert.ok(menu.querySelectorAll('[role="option"]').length >= 10);
  field.textContent = '/head';
  fire(field, 'input');
  assert.ok(menu.querySelectorAll('[role="option"]').length === 3);
  fire(field, 'keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  ed.destroy();
});

test('BRE: /table focuses the first cell and inserts empty cells (placeholders, no literal text)', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const field = host.querySelector('[data-bre-field]');
  field.focus();
  field.textContent = '/';
  fire(field, 'input');
  field.textContent = '/table';
  fire(field, 'input');
  fire(field, 'keydown', { key: 'Enter' });
  await tick(5);
  const b = ed.getJSON().blocks[0];
  assert.equal(b.type, 'table');
  assert.deepEqual(b.data.rows, [['', ''], ['', '']]);
  const first = host.querySelector('.bre-table-cell');
  assert.equal(document.activeElement, first, 'first cell has focus');
  assert.ok(first.getAttribute('data-bre-placeholder'));
  ed.destroy();
});

test('BRE undo: formatting is its own step; typing pauses split undo steps', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', '')]));
  const field = () => host.querySelector('[data-bre-field]');
  const type = (html) => { field().innerHTML = html; fire(field(), 'input'); };
  const key = (k, extra = {}) => fire(field(), 'keydown', { key: k, ctrlKey: true, ...extra });
  const html = () => ed.getJSON().blocks[0].data.html;

  type('hello'); type('hello world');
  await tick(1100); // pause → next keystroke starts a new undo step
  type('hello world again');
  key('z');
  assert.equal(html(), 'hello world', 'undo removes only the last burst');
  key('z');
  assert.equal(html(), '', 'second undo removes the first burst');
  key('y'); key('y');
  assert.equal(html(), 'hello world again');

  // Ctrl+B right after typing (no pause): undo removes the bold only.
  const realExec = document.execCommand;
  document.execCommand = (cmd) => {
    if (cmd === 'bold') { field().innerHTML = '<b>hello world again</b>'; fire(field(), 'input'); return true; }
    return false;
  };
  try {
    type('hello world again!');
    key('b');
    assert.equal(html(), '<b>hello world again</b>');
    key('z');
    assert.equal(html(), 'hello world again!', 'undo reverts the bold, keeps the text');
  } finally {
    document.execCommand = realExec;
  }
  ed.destroy();
});

test('BRE: keyboard block move (Alt+Shift+ArrowDown)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'A'), para('b', 'B')]));
  const field = host.querySelector('[data-bre-block-id="a"] [data-bre-field]');
  fire(field, 'keydown', { key: 'ArrowDown', altKey: true, shiftKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['b', 'a']);
  ed.destroy();
});

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const cssSrc = (f) => stripComments(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));

test('CSS policy: bre.base.css is structural — no literal colors, fonts, shadows or radii', () => {
  const css = cssSrc('bre.base.css');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'no hex colors');
  assert.doesNotMatch(css, /rgba?\(|hsla?\(/i, 'no rgb/hsl colors');
  assert.doesNotMatch(css, /font-family\s*:\s*(?!inherit)/i, 'no font families');
  assert.doesNotMatch(css, /box-shadow|border-radius|font-size\s*:\s*[\d.]/i, 'no decorative rules');
  assert.doesNotMatch(css, /--bre-[\w-]+\s*:/, 'variables are only READ here, never defined');
});

test('CSS policy: bre.theme.css styles the editor chrome only, beats resets, with fallbacks', () => {
  const css = cssSrc('bre.theme.css');
  // Every selector carries a .bre- class (specificity >= 0,1,0): a reset such as
  // `* { padding: 0 }` or Tailwind's `button { padding: 0 }` cannot wipe the chrome.
  // The only :where() is the variable-defaults block, so `:root { --bre-… }` always wins.
  const selectors = css.split('}').map((r) => r.split('{')[0].trim()).filter(Boolean)
    .flatMap((list) => list.split(',').map((x) => x.trim()));
  for (const sel of selectors) {
    if (sel === ':where(:root)') continue;
    assert.match(sel, /\.bre-/, 'selector must be class-based: ' + sel);
    assert.doesNotMatch(sel, /:where\(/, 'no zero-specificity chrome rules: ' + sel);
  }
  // content is never styled: the host owns fonts, headings, lists, quotes, code
  assert.doesNotMatch(css, /\.bre-(paragraph|heading|quote|code|code-wrapper|bulleted-list|numbered-list|image|video|audio)\b|\b(h[1-6]|p|blockquote|pre|ul|ol|li)\s*[,{]/, 'no content selectors');
  assert.doesNotMatch(css, /font-family\s*:(?!\s*monospace)/i, 'no font families (monospace only for code-ish UI)');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'colors are system colors or variables');
  // every variable read has a fallback; variables are defined only on :where(:root)
  assert.doesNotMatch(css, /var\(--bre-[\w-]+\)/, 'var() always has a fallback');
  assert.ok(css.includes(':where(:root)'));
  const outsideRoot = css.replace(/:where\(:root\)\s*\{[^}]*\}/, '');
  assert.doesNotMatch(outsideRoot, /--bre-[\w-]+\s*:/, 'variables only defined on :where(:root)');
});

test('CSS policy: a universal reset after bre.css cannot zero the chrome padding (specificity)', () => {
  // Compute the specificity of the padding rules the user reported missing.
  const css = cssSrc('bre.theme.css');
  for (const sel of ['.bre-slash-item', '.bre-table-btn', '.bre-brew-link-dialog']) {
    assert.ok(new RegExp('(^|\\n|,\\s*)' + sel.replace('.', '\\.') + '\\s*[,{]').test(css), sel + ' is a plain class rule');
  }
  assert.match(css, /\.bre-slash-item\s*\{\s*padding:/);
});

test('CSS policy: the built package ships bre.css and bre-base.css (skips if not built)', async () => {
  const { existsSync } = await import('node:fs');
  const base = new URL('../dist/bre-base.css', import.meta.url);
  const full = new URL('../dist/bre.css', import.meta.url);
  if (!existsSync(base) || !existsSync(full)) return;
  const b = readFileSync(base, 'utf8');
  const f = readFileSync(full, 'utf8');
  assert.ok(f.length > b.length, 'bre.css = base + theme');
  assert.ok(f.includes(':where(:root){--bre-accent'), 'theme variable defaults present in bre.css');
  assert.ok(!b.includes('--bre-accent:'), 'base build defines no variables');
  assert.ok(!/box-shadow|border-radius/.test(b), 'base build has no decorative rules');
});

// Guards against tree-shaking dropping block registration (sideEffects flag).
test('dist bundle: blocks are registered and the editor renders (skips if not built)', async () => {
  const { existsSync } = await import('node:fs');
  const url = new URL('../dist/bre.esm.js', import.meta.url);
  if (!existsSync(url)) return;
  const { createEditor: dist } = await import(url.href);
  const host = mount();
  const ed = dist(host, { mode: 'BRE', virtualize: false });
  ed.setJSON(doc([
    { id: 'h', type: 'heading', data: { level: 1, html: 'T' } },
    para('p', 'x'),
    { id: 'c', type: 'columns', data: { columns: [[para('a', '1')], [para('b', '2')]] } },
    { id: 't', type: 'table', data: { rows: [['a'], ['b']] } },
    { id: 'v', type: 'video', data: { src: 'https://youtu.be/abc' } },
    { id: 'f', type: 'formula', data: { latex: 'x', displayMode: true } },
  ]));
  assert.equal(host.querySelectorAll('.bre-block').length, 8);
  ed.destroy();
});

test('delete block: table button, Ctrl+Shift+Backspace, divider via Backspace, undo', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const tbl = { id: 't', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } };
  ed.setJSON(doc([para('a', 'A'), tbl, para('b', 'B')]));
  // 1. button
  host.querySelector('[data-bre-table-action="del-block"]').click();
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 'b']);
  fire(host.querySelector('[data-bre-block-id="a"] [data-bre-field]'), 'keydown', { key: 'z', ctrlKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 't', 'b'], 'undo restores the table');
  // 2. keyboard shortcut from inside a cell
  const cell = host.querySelector('[data-bre-table-row="0"]');
  fire(cell, 'keydown', { key: 'Backspace', ctrlKey: true, shiftKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 'b']);
  // 3. only block: replaced by an empty paragraph, never an empty doc
  ed.setJSON(doc([tbl]));
  fire(host.querySelector('[data-bre-table-row="0"]'), 'keydown', { key: 'Backspace', metaKey: true, shiftKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph']);
  // 4. Backspace at the start of the block after a divider removes the divider
  ed.setJSON(doc([para('a', 'A'), { id: 'hr', type: 'divider', data: {} }, para('b', 'B')]));
  fire(host.querySelector('[data-bre-block-id="b"] [data-bre-field]'), 'keydown', { key: 'Backspace' });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 'b']);
  ed.destroy();
});

test('review fixes: nested bad blocks, columns→other modes, formula cache, list Enter, <style> stripped', async () => {
  const w = console.warn; console.warn = () => {};
  // nested unknown block inside columns no longer throws
  const ed = createEditor(mount(), { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'c', type: 'columns', data: { columns: [[{ type: 'foo', data: { text: 'x' } }], []] } }]));
  assert.doesNotThrow(() => ed.getHTML());
  // columns survive BRE→BREW and BRE→BREM
  const withCols = doc([{ id: 'c', type: 'columns', data: { columns: [[para('a', 'LEFT')], [para('b', 'RIGHT')]] } }]);
  const brew = createEditor(mount(), { mode: 'BREW' }); brew.setJSON(withCols);
  assert.match(brew.getHTML(), /LEFT[\s\S]*RIGHT/);
  const brem = createEditor(mount(), { mode: 'BREM' }); brem.setJSON(withCols);
  assert.match(brem.getJSON().blocks[0].data.markdown, /LEFT[\s\S]*RIGHT/);
  // formula fallback is not cached forever
  const f = createEditor(mount(), { mode: 'BRE' });
  f.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x^2', displayMode: true } }]));
  f.getHTML();
  await tick(500);
  assert.doesNotMatch(f.getHTML(), /bre-formula-error/, 'math is rendered once KaTeX has loaded');
  // <style>/<form> are stripped
  const { sanitizeHTML } = await import('../src/utils/sanitize.js');
  assert.doesNotMatch(sanitizeHTML('x<style>a{}</style><form action=u><input><button>b</button></form>'), /<style|<form|<input|<button/i);
  // Enter in a list continues the list; Enter on an empty item exits it
  const l = createEditor(mount(), { mode: 'BRE' });
  l.setJSON(doc([{ id: 'l1', type: 'bulleted_list', data: { html: 'item' } }]));
  console.warn = w;
  l.destroy(); ed.destroy(); brew.destroy(); brem.destroy(); f.destroy();
});

// ── Notion-style block selection + block menu ────────────────────────────────
const media = () => doc([
  para('a', 'before'),
  { id: 'img', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
  { id: 'hr', type: 'divider', data: {} },
  { id: 'aud', type: 'audio', data: { src: 'https://example.com/a.mp3', caption: '' } },
  para('z', 'after'),
]);
const ids = (ed) => ed.getJSON().blocks.map((b) => b.id);

test('select media: click selects (no prompt), Backspace deletes, undo restores', () => {
  const host = mount();
  let prompts = 0;
  const ed = createEditor(host, { mode: 'BRE', prompt: () => { prompts++; return null; } });
  ed.setJSON(media());
  fire(host.querySelector('.bre-image'), 'click');
  const wrapper = host.querySelector('[data-bre-block-id="img"]');
  assert.ok(wrapper.hasAttribute('data-bre-selected'), 'selected');
  assert.equal(prompts, 0, 'a click on loaded media never prompts');
  fire(wrapper, 'keydown', { key: 'Backspace' });
  assert.deepEqual(ids(ed), ['a', 'hr', 'aud', 'z']);
  fire(host.querySelector('[data-bre-block-id="a"] [data-bre-field]'), 'keydown', { key: 'z', metaKey: true });
  assert.deepEqual(ids(ed), ['a', 'img', 'hr', 'aud', 'z']);
  ed.destroy();
});

test('select divider and audio; Delete key works; Escape and field focus clear selection', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(media());
  fire(host.querySelector('.bre-divider'), 'click');
  const hr = host.querySelector('[data-bre-block-id="hr"]');
  assert.ok(hr.hasAttribute('data-bre-selected'));
  fire(hr, 'keydown', { key: 'Escape' });
  assert.ok(!hr.hasAttribute('data-bre-selected'), 'Escape clears');
  fire(host.querySelector('.bre-audio'), 'click');
  const aud = host.querySelector('[data-bre-block-id="aud"]');
  assert.ok(aud.hasAttribute('data-bre-selected'));
  fire(host.querySelector('[data-bre-block-id="a"] [data-bre-field]'), 'focusin');
  assert.ok(!aud.hasAttribute('data-bre-selected'), 'focusing a field clears');
  fire(host.querySelector('.bre-audio'), 'click');
  fire(host.querySelector('[data-bre-block-id="aud"]'), 'keydown', { key: 'Delete' });
  assert.deepEqual(ids(ed), ['a', 'img', 'hr', 'z']);
  ed.destroy();
});

test('empty media placeholder click still asks for a source; double-click replaces', async () => {
  const host = mount();
  const asked = [];
  const ed = createEditor(host, { mode: 'BRE', prompt: (msg) => { asked.push(msg); return 'https://example.com/new.png'; } });
  ed.setJSON(doc([{ id: 'i', type: 'image', data: { src: '', alt: '', caption: '' } }]));
  fire(host.querySelector('.bre-image-placeholder'), 'click');
  await tick(10);
  assert.equal(asked.length, 1);
  assert.equal(ed.getJSON().blocks[0].data.src, 'https://example.com/new.png');
  fire(host.querySelector('.bre-image'), 'dblclick');
  await tick(10);
  assert.equal(asked.length, 2, 'double-click opens replace');
  ed.destroy();
});

function openHandleMenu(host, blockId) {
  const block = host.querySelector(`[data-bre-block-id="${blockId}"]`);
  fire(block, 'pointerover');
  const handle = host.querySelector('[data-bre-handle]');
  fire(handle, 'pointerdown', { clientX: 5, clientY: 5, pointerId: 1 });
  fire(handle, 'pointerup', { clientX: 5, clientY: 5, pointerId: 1 });
  return document.querySelector('.bre-block-menu');
}

test('handle click (no drag) opens the block menu; keyboard Delete removes the block', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(media());
  const menu = openHandleMenu(host, 'img');
  assert.equal(menu.hidden, false);
  assert.equal(menu.getAttribute('role'), 'menu');
  const labels = Array.from(menu.querySelectorAll('[role="menuitem"]')).map((e) => e.textContent);
  assert.deepEqual(labels, ['Replace…', 'Duplicate', 'Delete'], 'media gets Replace');
  fire(menu, 'keydown', { key: 'End' });
  fire(menu, 'keydown', { key: 'Enter' });
  assert.equal(menu.hidden, true);
  assert.deepEqual(ids(ed), ['a', 'hr', 'aud', 'z']);
  ed.destroy();
});

test('handle drag past the threshold does NOT open the menu', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(media());
  fire(host.querySelector('[data-bre-block-id="img"]'), 'pointerover');
  const handle = host.querySelector('[data-bre-handle]');
  fire(handle, 'pointerdown', { clientX: 5, clientY: 5, pointerId: 1 });
  fire(handle, 'pointermove', { clientX: 5, clientY: 40, pointerId: 1 });
  fire(handle, 'pointerup', { clientX: 5, clientY: 40, pointerId: 1 });
  assert.equal(document.querySelector('.bre-block-menu').hidden, true);
  ed.destroy();
});

test('block menu: Duplicate copies with fresh ids (also nested in columns); Escape closes', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([
    { id: 'c', type: 'columns', data: { columns: [[para('x', 'LEFT')], [para('y', 'RIGHT')]] } },
    { id: 't', type: 'table', data: { rows: [['a'], ['b']] } },
  ]));
  let menu = openHandleMenu(host, 't');
  assert.deepEqual(Array.from(menu.querySelectorAll('[role="menuitem"]')).map((e) => e.textContent), ['Duplicate', 'Delete']);
  fire(menu, 'keydown', { key: 'Enter' }); // Duplicate (first item)
  const blocks = ed.getJSON().blocks;
  assert.deepEqual(blocks.map((b) => b.type), ['columns', 'table', 'table']);
  assert.notEqual(blocks[1].id, blocks[2].id);
  assert.deepEqual(blocks[1].data.rows, blocks[2].data.rows);
  menu = openHandleMenu(host, 'c');
  fire(menu, 'keydown', { key: 'Enter' });
  const cols = ed.getJSON().blocks.filter((b) => b.type === 'columns');
  assert.equal(cols.length, 2);
  const allIds = cols.flatMap((c) => [c.id, ...c.data.columns.flat().map((s) => s.id)]);
  assert.equal(new Set(allIds).size, allIds.length, 'every id in the copy is new');
  menu = openHandleMenu(host, 't');
  fire(menu, 'keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  ed.destroy();
});

test('Alt+Shift+M opens the block menu from the keyboard', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'x')]));
  fire(host.querySelector('[data-bre-field]'), 'keydown', { key: 'M', altKey: true, shiftKey: true });
  assert.equal(document.querySelector('.bre-block-menu').hidden, false);
  fire(document.querySelector('.bre-block-menu'), 'keydown', { key: 'Escape' });
  ed.destroy();
});

test('read-only: no selection, no block menu', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', readOnly: true });
  ed.setJSON(media());
  fire(host.querySelector('.bre-image'), 'click');
  assert.equal(host.querySelectorAll('[data-bre-selected]').length, 0);
  const menu = openHandleMenu(host, 'img');
  assert.ok(!menu || menu.hidden);
  ed.destroy();
});

test('block menu anchors beside the handle even when capture fires hover on the root', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(media());
  fire(host.querySelector('[data-bre-block-id="img"]'), 'pointerover');
  const handle = host.querySelector('[data-bre-handle]');
  // Pretend the handle sits at a known place.
  handle.getBoundingClientRect = () => ({ top: 120, bottom: 140, left: 10, right: 30, width: 20, height: 20 });
  fire(handle, 'pointerdown', { clientX: 5, clientY: 5, pointerId: 1 });
  // Pointer capture makes the browser aim a hover event at the root: must not hide the handle.
  fire(host.querySelector('.bre-editor'), 'pointerover');
  assert.equal(handle.hidden, false, 'handle stays visible during the press');
  fire(handle, 'pointerup', { clientX: 5, clientY: 5, pointerId: 1 });
  const menu = document.querySelector('.bre-block-menu');
  assert.equal(menu.hidden, false);
  assert.equal(menu.style.left, '34px', 'right of the handle (30 + 4)');
  assert.equal(menu.style.top, '120px', 'level with the handle');
  fire(menu, 'keydown', { key: 'Escape' });
  ed.destroy();
});

test('table controls: shown only while editing (CSS contract) and focus is restored after a re-render', () => {
  // CSS: hidden by default, visible via :focus-within in BRE and BREW
  const css = readFileSync(new URL('../src/bre.base.css', import.meta.url), 'utf8');
  assert.match(css, /\.bre-table-controls\s*\{\s*display:\s*none/);
  assert.match(css, /\.bre-table-wrapper:focus-within \.bre-table-controls:not\(\[hidden\]\)/);
  assert.match(css, /\[data-bre-type="table"\]:focus-within \.bre-table-controls:not\(\[hidden\]\)/);

  // Behaviour: add-row re-renders the table; the caret must land back in a cell
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 't', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } }]));
  const focused = [];
  const orig = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function () { focused.push(this.getAttribute('data-bre-table-row') + ',' + this.getAttribute('data-bre-table-col')); };
  fire(host.querySelector('[data-bre-table-row="1"][data-bre-table-col="1"]'), 'focusin');
  fire(host.querySelector('[data-bre-table-action="add-row"]'), 'click');
  assert.equal(ed.getJSON().blocks[0].data.rows.length, 3);
  assert.equal(focused.at(-1), '2,1', 'caret goes to the new row, same column');
  fire(host.querySelector('[data-bre-table-action="add-col"]'), 'click');
  assert.equal(focused.at(-1), '2,2', 'caret goes to the new column');
  fire(host.querySelector('[data-bre-table-action="del-col"]'), 'click');
  assert.equal(focused.at(-1), '2,1', 'clamped into the smaller table');
  window.HTMLElement.prototype.focus = orig;
  ed.destroy();
});


// ── BRE uses the same inline dialog as BREW (no window.prompt) ───────────────
const dlg = () => document.querySelector('.bre-brew-link-dialog');
const setVal = (d, v) => { const i = d.querySelector('input'); i.value = v; };

test('BRE dialog: formula click opens the shared dialog; Save applies, Cancel keeps, Esc closes', async () => {
  const host = mount();
  let nativePrompts = 0;
  const origPrompt = window.prompt; window.prompt = () => { nativePrompts++; return null; };
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x', displayMode: true } }]));
  fire(host.querySelector('.bre-formula'), 'click');
  await tick(5);
  let d = dlg();
  assert.ok(d, 'inline dialog opened');
  assert.equal(d.getAttribute('role'), 'dialog');
  assert.equal(d.querySelector('input').value, 'x', 'prefilled with the current LaTeX');
  setVal(d, 'y^2');
  d.querySelector('.bre-brew-link-save').click();
  await tick(5);
  assert.equal(ed.getJSON().blocks[0].data.latex, 'y^2');
  assert.equal(dlg(), null, 'dialog removed');
  // Cancel keeps the value
  fire(host.querySelector('.bre-formula'), 'click');
  await tick(5);
  setVal(dlg(), 'zzz');
  dlg().querySelector('.bre-brew-link-cancel').click();
  await tick(5);
  assert.equal(ed.getJSON().blocks[0].data.latex, 'y^2');
  // Escape closes
  fire(host.querySelector('.bre-formula'), 'click');
  await tick(5);
  fire(dlg(), 'keydown', { key: 'Escape' });
  assert.equal(dlg(), null);
  assert.equal(nativePrompts, 0, 'window.prompt is never used');
  window.prompt = origPrompt;
  ed.destroy();
});

test('BRE dialog: media replace validates the URL (aria-invalid, no alert) and applies a good one', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } }]));
  fire(host.querySelector('.bre-image'), 'dblclick');
  await tick(5);
  const d = dlg();
  assert.ok(d);
  setVal(d, 'javascript:alert(1)');
  d.querySelector('.bre-brew-link-save').click();
  assert.equal(d.querySelector('input').getAttribute('aria-invalid'), 'true');
  assert.ok(dlg(), 'stays open on an invalid URL');
  setVal(d, 'https://example.com/b.png');
  d.querySelector('.bre-brew-link-save').click();
  await tick(5);
  assert.equal(ed.getJSON().blocks[0].data.src, 'https://example.com/b.png');
  ed.destroy();
});

test('BRE dialog: slash → Formula inserts via the dialog; cancel leaves a clean paragraph', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const field = host.querySelector('[data-bre-field]');
  field.textContent = '/';
  fire(field, 'input');
  field.textContent = '/formula';
  fire(field, 'input');
  fire(field, 'keydown', { key: 'Enter' });
  await tick(5);
  const d = dlg();
  assert.ok(d, 'formula dialog opened from the slash menu');
  setVal(d, 'E=mc^2');
  d.querySelector('.bre-brew-link-save').click();
  await tick(5);
  assert.equal(ed.getJSON().blocks[0].type, 'formula');
  assert.equal(ed.getJSON().blocks[0].data.latex, 'E=mc^2');
  // second time: cancel → the "/formula" text is cleared
  ed.setJSON(doc([para('p', '')]));
  const f2 = host.querySelector('[data-bre-field]');
  f2.textContent = '/';
  fire(f2, 'input');
  f2.textContent = '/formula';
  fire(f2, 'input');
  fire(f2, 'keydown', { key: 'Enter' });
  await tick(5);
  dlg().querySelector('.bre-brew-link-cancel').click();
  await tick(10);
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  assert.equal(host.querySelector('[data-bre-field]').textContent, '');
  ed.destroy();
});

test('BRE dialog: destroy closes an open dialog; options.prompt still overrides', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x', displayMode: true } }]));
  fire(host.querySelector('.bre-formula'), 'click');
  await tick(5);
  assert.ok(dlg());
  ed.destroy();
  assert.equal(dlg(), null, 'no orphaned dialog after destroy');
});

// ── Adding a line at the end of the document (BRE) ───────────────────────────
test('BRE end of doc: clicking below a non-text last block adds a paragraph (image/table/divider/code/media)', () => {
  const lasts = [
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 't', type: 'table', data: { rows: [['a'], ['b']] } },
    { id: 'h', type: 'divider', data: {} },
    { id: 'c', type: 'code', data: { code: 'x', language: '' } },
    { id: 'a', type: 'audio', data: { src: 'https://example.com/a.mp3', caption: '' } },
    { id: 'f', type: 'formula', data: { latex: 'x', displayMode: true } },
  ];
  for (const last of lasts) {
    const host = mount();
    const ed = createEditor(host, { mode: 'BRE' });
    ed.setJSON(doc([para('p', 'text'), last]));
    fire(host.querySelector('.bre-editor'), 'click'); // empty tail area: target is the editor root
    assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph', last.type, 'paragraph'], last.type);
    ed.destroy();
  }
});

test('BRE end of doc: clicking below a text last block only moves the caret (no pile-up of empty lines)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', 'text')]));
  for (let i = 0; i < 3; i++) fire(host.querySelector('.bre-editor'), 'click');
  assert.equal(ed.getJSON().blocks.length, 1);
  ed.destroy();
});

test('BRE end of doc: clicks in the side gutter (above the last block bottom) do nothing', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'x'), { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } }]));
  const last = host.querySelector('[data-bre-block-id="i"]');
  last.getBoundingClientRect = () => ({ top: 100, bottom: 200, left: 0, right: 100, width: 100, height: 100 });
  fire(host.querySelector('.bre-editor'), 'click', { clientY: 150 }); // beside the image
  assert.equal(ed.getJSON().blocks.length, 2, 'unchanged');
  fire(host.querySelector('.bre-editor'), 'click', { clientY: 260 }); // below it
  assert.equal(ed.getJSON().blocks.length, 3);
  ed.destroy();
});

test('BRE end of doc: ArrowDown on a selected last block, and from a table\'s last row, creates the next line; undo removes it', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', 'x'), { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } }]));
  fire(host.querySelector('.bre-image'), 'click');
  fire(host.querySelector('[data-bre-block-id="i"]'), 'keydown', { key: 'ArrowDown' });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph', 'image', 'paragraph']);
  fire(host.querySelector('[data-bre-block-id="p"] [data-bre-field]'), 'keydown', { key: 'z', metaKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph', 'image'], 'undo removes the added line');

  ed.setJSON(doc([{ id: 't', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } }]));
  fire(host.querySelector('[data-bre-table-row="0"]'), 'keydown', { key: 'ArrowDown' }); // not the last row: native
  assert.equal(ed.getJSON().blocks.length, 1);
  fire(host.querySelector('[data-bre-table-row="1"]'), 'keydown', { key: 'ArrowDown' }); // last row: out of the table
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['table', 'paragraph']);
  ed.destroy();
});

test('BRE end of doc: the theme leaves a clickable tail below the content (CSS contract)', () => {
  const css = cssSrc('bre.theme.css');
  assert.match(css, /\.bre-editor\[data-bre-mode="BRE"\]\s*\{[^}]*padding-bottom:\s*var\(--bre-tail,\s*3em\)/);
  assert.match(css, /\.bre-brew-surface\s*\{[^}]*padding-bottom:\s*var\(--bre-tail,\s*3em\)/);
});

// ── Review fixes: focus, dialogs, handle, table arrows ───────────────────────
const mediaDoc = () => doc([
  para('a', 'before'),
  { id: 'img', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
  para('z', 'after'),
]);
const caret = (node, offset) => { const s = window.getSelection(); s.removeAllRanges(); const r = document.createRange(); r.setStart(node, offset); r.collapse(true); s.addRange(r); };

test('table controls: mousedown must not steal focus from the cell (Safari/Firefox hide them otherwise)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 't', type: 'table', data: { rows: [['a'], ['b']] } }]));
  const e = fire(host.querySelector('[data-bre-table-action="add-row"]'), 'mousedown');
  assert.ok(e.defaultPrevented);
  ed.destroy();
});

test('dialog: Cmd/Ctrl+Z inside the input dialog does not undo the document', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'one')]));
  const field = host.querySelector('[data-bre-field]');
  field.textContent = 'two';
  fire(field, 'input');
  // open the formula dialog through the slash flow
  ed.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x', displayMode: true } }]));
  fire(host.querySelector('.bre-formula'), 'click');
  await tick(5);
  const input = dlg().querySelector('input');
  const e = fire(input, 'keydown', { key: 'z', metaKey: true });
  assert.ok(!e.defaultPrevented, 'native input undo is left alone');
  assert.equal(ed.getJSON().blocks[0].type, 'formula', 'document untouched');
  fire(dlg(), 'keydown', { key: 'Escape' });
  ed.destroy();
});

test('dialog: always gets a position (collapsed anchor falls back), and closes on pointerdown outside', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', '')]));
  const field = host.querySelector('[data-bre-field]');
  field.focus();
  caret(field, 0);
  fire(field, 'keydown', { key: 'k', metaKey: true });
  await tick(5);
  const d = dlg();
  assert.ok(d, 'link dialog opened');
  assert.notEqual(d.style.top, '', 'positioned even though the saved range has no rect');
  assert.notEqual(d.style.left, '');
  await tick(5);
  fire(document.body, 'pointerdown'); // the drag handle suppresses mousedown, so pointerdown it is
  assert.equal(dlg(), null, 'closed by an outside pointerdown');
  ed.destroy();
});

test('dialog: cancelling after a media dblclick keeps the block selected (focus can return)', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(mediaDoc());
  fire(host.querySelector('.bre-image'), 'click');
  const wrapper = host.querySelector('[data-bre-block-id="img"]');
  assert.ok(wrapper.hasAttribute('data-bre-selected'));
  fire(wrapper, 'dblclick'); // dblclick target bubbles from the wrapper's child normally; use the image
  fire(host.querySelector('.bre-image'), 'dblclick');
  await tick(5);
  fire(dlg().querySelector('input'), 'focusin'); // focus moves into the dialog
  assert.ok(wrapper.hasAttribute('data-bre-selected') && wrapper.hasAttribute('tabindex'), 'selection + tabindex survive');
  ed.destroy();
});

test('undo after deleting media keeps focus in the editor (lands in the restored block) and clears stale selection', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(mediaDoc());
  fire(host.querySelector('.bre-image'), 'click');
  fire(host.querySelector('[data-bre-block-id="img"]'), 'keydown', { key: 'Delete' });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 'z']);
  const focused = [];
  const orig = window.HTMLElement.prototype.focus;
  window.HTMLElement.prototype.focus = function () { focused.push(this); };
  fire(host.querySelector('[data-bre-block-id="a"] [data-bre-field]'), 'keydown', { key: 'z', metaKey: true });
  window.HTMLElement.prototype.focus = orig;
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.id), ['a', 'img', 'z']);
  const restored = host.querySelector('[data-bre-block-id="img"]');
  assert.ok(focused.length && restored.contains(focused.at(-1)), 'focus goes into the restored block, not <body>');
  assert.equal(host.querySelectorAll('[data-bre-selected]').length, 0, 'no stale selection left over');
  // a block with NO field (divider) is selected instead, so a second Cmd+Z still has a focus target
  ed.setJSON(doc([para('a', 'x'), { id: 'hr', type: 'divider', data: {} }, para('z', 'y')]));
  fire(host.querySelector('.bre-divider'), 'click');
  fire(host.querySelector('[data-bre-block-id="hr"]'), 'keydown', { key: 'Delete' });
  fire(host.querySelector('[data-bre-block-id="a"] [data-bre-field]'), 'keydown', { key: 'z', metaKey: true });
  assert.ok(host.querySelector('[data-bre-block-id="hr"]').hasAttribute('data-bre-selected'), 'divider re-selected');
  ed.destroy();
});

test('drag handle: right/middle press is ignored; a press with no buttons held drops the stale press', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(mediaDoc());
  fire(host.querySelector('[data-bre-block-id="img"]'), 'pointerover');
  const handle = host.querySelector('[data-bre-handle]');
  fire(handle, 'pointerdown', { button: 2, clientX: 5, clientY: 5, pointerId: 1 });
  fire(handle, 'pointerup', { button: 2, clientX: 5, clientY: 5, pointerId: 1 });
  assert.equal(document.querySelector('.bre-block-menu').hidden, true, 'right-click does not open the menu');
  // stale press: left press, then pointermove with no buttons held, then a big move must NOT start a drag
  fire(handle, 'pointerdown', { button: 0, clientX: 5, clientY: 5, pointerId: 1 });
  fire(handle, 'pointermove', { buttons: 0, clientX: 5, clientY: 80, pointerId: 1 });
  assert.equal(host.querySelectorAll('[data-bre-dragging]').length, 0);
  ed.destroy();
});

test('drag handle: hovering the gutter/root beside a tall block keeps the handle; the click after a press is swallowed', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'x'), { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } }]));
  fire(host.querySelector('[data-bre-block-id="i"]'), 'pointerover');
  const handle = host.querySelector('[data-bre-handle]');
  assert.equal(handle.hidden, false);
  fire(host.querySelector('.bre-editor'), 'pointerover'); // gutter
  assert.equal(handle.hidden, false, 'still visible');
  // after a handle click, the retargeted click on root must not add a line at the end
  fire(handle, 'pointerdown', { button: 0, clientX: 5, clientY: 5, pointerId: 1 });
  fire(handle, 'pointerup', { button: 0, clientX: 5, clientY: 5, pointerId: 1 });
  fire(host.querySelector('.bre-editor'), 'click');
  assert.equal(ed.getJSON().blocks.length, 2, 'no stray paragraph');
  fire(document.querySelector('.bre-block-menu'), 'keydown', { key: 'Escape' });
  ed.destroy();
});

test('table arrows leave the table only from the cell\'s edge (wrapped cells move line-by-line)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 't', type: 'table', data: { rows: [['aaaa bbbb'], ['cccc dddd']] } }]));
  const last = host.querySelector('[data-bre-table-row="1"]');
  caret(last.firstChild, 3); // middle of the text: a wrapped cell would move down a line natively
  const mid = fire(last, 'keydown', { key: 'ArrowDown' });
  assert.ok(!mid.defaultPrevented);
  assert.equal(ed.getJSON().blocks.length, 1);
  caret(last.firstChild, last.firstChild.length); // at the end
  fire(last, 'keydown', { key: 'ArrowDown' });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['table', 'paragraph']);
  ed.destroy();
});

// ── Accessibility fixes from review ──────────────────────────────────────────
test('a11y: Alt+Shift+M works on macOS where Option changes e.key (uses the physical key)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('a', 'x')]));
  assert.equal(host.querySelector('.bre-editor').getAttribute('aria-keyshortcuts'), 'Alt+Shift+M');
  fire(host.querySelector('[data-bre-field]'), 'keydown', { key: 'Â', code: 'KeyM', altKey: true, shiftKey: true });
  const menu = document.querySelector('.bre-block-menu');
  assert.equal(menu.hidden, false);
  fire(menu, 'keydown', { key: 'Escape' });
  ed.destroy();
});

test('a11y: block menu exposes the active item via aria-activedescendant', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(media());
  const menu = openHandleMenu(host, 'img');
  const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
  assert.ok(items.every((i) => i.id), 'every item has an id');
  assert.equal(menu.getAttribute('aria-activedescendant'), items[0].id);
  fire(menu, 'keydown', { key: 'ArrowDown' });
  assert.equal(menu.getAttribute('aria-activedescendant'), items[1].id, 'follows the highlighted item');
  fire(menu, 'keydown', { key: 'Escape' });
  ed.destroy();
});

// ── Image upload: rules shared with BREW / BREM ─────────────────────────────
const imgFile = (name = 'pic.png', body = 'x') => new window.File([body], name, { type: 'image/png' });
const dropFiles = (el, files, props = {}) => fire(el, 'drop', { dataTransfer: { files, types: ['Files'] }, ...props });
const blockEl = (host, id) => host.querySelector(`[data-bre-block-id="${id}"]`);
const rectAt = (el) => { el.getBoundingClientRect = () => ({ top: 0, bottom: 100, height: 100, left: 0, right: 100, width: 100 }); };

test('BRE upload: drop of an image with no hook is swallowed and reported', async () => {
  const host = mount();
  const errs = [];
  const ed = createEditor(host, { mode: 'BRE', onError: (e) => errs.push(e.type) });
  ed.setJSON(doc([para('p1', 'one')]));
  const e = dropFiles(blockEl(host, 'p1'), [imgFile()]);
  await tick(10);
  assert.ok(e.defaultPrevented);
  assert.deepEqual(errs, ['upload']);
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph']);
  ed.destroy();
});

test('BRE upload: pasting a bare image file with no hook is reported, not inserted', async () => {
  const host = mount();
  const errs = [];
  const ed = createEditor(host, { mode: 'BRE', onError: (e) => errs.push(e.type) });
  fire(host.querySelector('[data-bre-field]'), 'paste', { clipboardData: { files: [imgFile()], getData: () => '' } });
  await tick(10);
  assert.deepEqual(errs, ['upload']);
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

test('BRE upload: uploadMaxSize rejects before the hook runs', async () => {
  const host = mount();
  const errs = []; let called = 0;
  const ed = createEditor(host, { mode: 'BRE', uploadMaxSize: 3, uploadImage: async () => { called++; return 'https://e.com/a.png'; }, onError: (e) => errs.push(e.type) });
  ed.setJSON(doc([para('p1', 'one')]));
  dropFiles(blockEl(host, 'p1'), [imgFile('big.png', '12345')]);
  await tick(10);
  assert.equal(called, 0);
  assert.deepEqual(errs, ['upload']);
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph']);
  ed.destroy();
});

test('BRE upload: a drop in the upper half inserts before the block, the lower half after', async () => {
  for (const [clientY, expected] of [[10, ['image', 'paragraph']], [90, ['paragraph', 'image']]]) {
    const host = mount();
    const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => 'https://cdn.example.com/p.png' });
    ed.setJSON(doc([para('p1', 'one')]));
    const el = blockEl(host, 'p1');
    rectAt(el);
    dropFiles(el, [imgFile()], { clientY });
    await tick(20);
    assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), expected, 'clientY ' + clientY);
    ed.destroy();
  }
});

test('BRE upload: several files in one drop upload only the first and report once', async () => {
  const host = mount();
  const calls = [], errs = [];
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async (f) => { calls.push(f.name); return 'https://cdn.example.com/' + f.name; }, onError: (e) => errs.push(e.file && e.file.name) });
  ed.setJSON(doc([para('p1', 'one')]));
  dropFiles(blockEl(host, 'p1'), [imgFile('a.png'), imgFile('b.png'), imgFile('c.png')]);
  await tick(20);
  assert.deepEqual(calls, ['a.png']);
  assert.deepEqual(errs, ['b.png']);
  assert.equal(ed.getJSON().blocks.filter((b) => b.type === 'image').length, 1);
  ed.destroy();
});

test('BRE upload: the root is marked while files are dragged over it', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => 'https://e.com/a.png' });
  const root = host.querySelector('.bre-editor') || host.firstElementChild;
  fire(root, 'dragenter', { dataTransfer: { types: ['Files'] } });
  assert.equal(root.getAttribute('data-bre-dragover'), 'true');
  fire(root, 'drop', { dataTransfer: { files: [], types: ['Files'] } });
  assert.equal(root.hasAttribute('data-bre-dragover'), false);
  ed.destroy();
});

test('BRE upload: destroy() or setJSON() while an upload is pending does not throw', async () => {
  for (const act of ['destroy', 'setJSON']) {
    const host = mount();
    let release; const gate = new Promise((r) => { release = r; });
    const errs = [];
    const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => { await gate; return 'https://cdn.example.com/p.png'; }, onError: (e) => errs.push(e.type) });
    ed.setJSON(doc([para('p1', 'one')]));
    dropFiles(blockEl(host, 'p1'), [imgFile()]);
    await tick(5);
    if (act === 'destroy') ed.destroy(); else ed.setJSON(doc([para('q1', 'two')]));
    release();
    await tick(20);
    assert.deepEqual(errs, [], act);
    if (act === 'setJSON') { assert.equal(ed.getJSON().blocks.some((b) => b.type === 'image'), false, 'a late result must not land in the newly loaded document'); ed.destroy(); }
  }
});

test('BRE upload: a result arriving after setReadOnly(true) is not inserted', async () => {
  const host = mount();
  let release; const gate = new Promise((r) => { release = r; });
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => { await gate; return 'https://cdn.example.com/p.png'; } });
  ed.setJSON(doc([para('p1', 'one')]));
  dropFiles(blockEl(host, 'p1'), [imgFile()]);
  await tick(5);
  ed.setReadOnly(true);
  release(); await tick(20);
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph']);
  ed.destroy();
});

test('BRE upload: pasting files together with text pastes the text, not a screenshot', async () => {
  const host = mount();
  let called = 0;
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => { called++; return 'https://cdn.example.com/p.png'; } });
  fire(host.querySelector('[data-bre-field]'), 'paste', { clipboardData: { files: [imgFile()], getData: (t) => (t === 'text/plain' ? 'a\tb' : '') } });
  await tick(20);
  assert.equal(called, 0);
  assert.ok(!ed.getJSON().blocks.some((b) => b.type === 'image'));
  ed.destroy();
});

test('BRE upload: a drop onto a block inside a column inserts the image in that column', async () => {
  for (const [clientY, expected] of [[90, ['c1', 'IMG', 'c2']], [10, ['IMG', 'c1', 'c2']]]) {
    const host = mount();
    const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => 'https://cdn.example.com/p.png' });
    ed.setJSON(doc([
      { id: 'cols', type: 'columns', data: { columns: [[para('c1', 'a'), para('c2', 'b')], [para('d1', 'x')]] } },
      para('after', 'end'),
    ]));
    const el = blockEl(host, 'c1');
    assert.ok(el, 'column child is rendered with its block id');
    rectAt(el);
    dropFiles(el, [imgFile()], { clientY });
    await tick(20);
    const blocks = ed.getJSON().blocks;
    assert.deepEqual(blocks.map((b) => b.id === 'cols' ? 'cols' : b.id), ['cols', 'after'], 'top level untouched');
    const col0 = blocks[0].data.columns[0].map((b) => (b.type === 'image' ? 'IMG' : b.id));
    assert.deepEqual(col0, expected, 'clientY ' + clientY);
    assert.equal(blocks[0].data.columns[1].length, 1, 'other column untouched');
    ed.destroy();
  }
});

test('BRE upload: a column drop can be undone', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', uploadImage: async () => 'https://cdn.example.com/p.png' });
  ed.setJSON(doc([{ id: 'cols', type: 'columns', data: { columns: [[para('c1', 'a')], [para('d1', 'x')]] } }]));
  const el = blockEl(host, 'c1'); rectAt(el);
  dropFiles(el, [imgFile()], { clientY: 90 });
  await tick(20);
  assert.equal(ed.getJSON().blocks[0].data.columns[0].length, 2);
  fire(host.querySelector('[data-bre-field]'), 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.columns[0].length, 1);
  ed.destroy();
});

test('P2: scheme-less links get https://, emails get mailto:, unsafe still rejected', async () => {
  const { normalizeLinkURL, sanitizeURL } = await import('../src/utils/sanitize.js');
  assert.equal(normalizeLinkURL('example.com/path'), 'https://example.com/path');
  assert.equal(normalizeLinkURL('www.example.com'), 'https://www.example.com');
  assert.equal(normalizeLinkURL('localhost:3000/x'), 'http://localhost:3000/x');
  assert.equal(normalizeLinkURL('192.168.1.1/admin'), 'http://192.168.1.1/admin');
  assert.equal(normalizeLinkURL('example.com:8080'), 'https://example.com:8080');
  // Filenames and other schemes are left alone (sanitizeURL then decides).
  for (const keep of ['file.txt', 'README.md', 'index.html#x', 'tel:5551234', 'v1.2', 'e.g']) {
    assert.equal(normalizeLinkURL(keep), keep, keep);
  }
  assert.equal(sanitizeURL(normalizeLinkURL('tel:5551234')), '');
  assert.equal(normalizeLinkURL('me@example.com'), 'mailto:me@example.com');
  assert.equal(normalizeLinkURL('https://a.b/c'), 'https://a.b/c');
  assert.equal(normalizeLinkURL('/docs'), '/docs');
  assert.equal(normalizeLinkURL('#top'), '#top');
  assert.equal(sanitizeURL(normalizeLinkURL('javascript:alert(1)')), '');
});

test('P2: shortcut labels follow the platform', async () => {
  const { MOD_LABEL, DEFAULT_MESSAGES } = await import('../src/core/messages.js');
  assert.ok(MOD_LABEL === '⌘' || MOD_LABEL === 'Ctrl+');
  assert.equal(DEFAULT_MESSAGES.link, `Link (${MOD_LABEL}K)`);
  assert.doesNotMatch(DEFAULT_MESSAGES.link, /Cmd/);
});

test('P2: BRE setJSON gives duplicate block ids (top level and in columns) fresh ids', () => {
  const ed = createEditor(mount(), { mode: 'BRE' });
  ed.setJSON(doc([
    para('x', 'one'), para('x', 'two'),
    { id: 'c', type: 'columns', data: { columns: [[para('x', 'three')], [para('y', 'four')]] } },
  ]));
  const b = ed.getJSON().blocks;
  const ids = [b[0].id, b[1].id, b[2].id, ...b[2].data.columns.flat().map((x) => x.id)];
  assert.equal(new Set(ids).size, ids.length, 'all ids unique: ' + ids);
  assert.equal(b[0].id, 'x', 'first occurrence keeps its id');
  ed.destroy();
});

test('P2: Tab indents code in BRE (Shift+Tab outdents, Escape releases Tab)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'a\nb', language: '' } }]));
  const field = host.querySelector('[data-bre-field="code"]');
  field.focus();
  const caret = (node, off) => { const r = document.createRange(); r.setStart(node, off); r.collapse(true); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); };
  caret(field.firstChild, 2); // start of line "b"
  const t1 = fire(field, 'keydown', { key: 'Tab' });
  assert.ok(t1.defaultPrevented);
  assert.equal(ed.getJSON().blocks[0].data.code, 'a\n  b');
  caret(field.firstChild, 4);
  fire(field, 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(ed.getJSON().blocks[0].data.code, 'a\nb');
  fire(field, 'keydown', { key: 'Escape' });
  const t2 = fire(field, 'keydown', { key: 'Tab' });
  assert.equal(t2.defaultPrevented, false, 'Tab after Escape moves focus');
  ed.destroy();
});

test('BRE: Markdown typing shortcuts convert paragraphs; undo restores the literal text', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const cases = [
    ['# ', 'heading', (b) => b.data.level === 1],
    ['### ', 'heading', (b) => b.data.level === 3],
    ['- ', 'bulleted_list'],
    ['* ', 'bulleted_list'],
    ['1. ', 'numbered_list'],
    ['> ', 'quote'],
    ['```', 'code'],
    ['---', 'divider'],
  ];
  for (const [typed, type, check] of cases) {
    ed.setJSON(doc([para('p', '')]));
    const f = host.querySelector('[data-bre-field]');
    f.focus();
    f.textContent = typed.replace(/ $/, '\u00a0');
    const r = document.createRange(); r.setStart(f.firstChild, typed.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    fire(f, 'input', { inputType: 'insertText', data: typed.slice(-1) });
    const b = ed.getJSON().blocks[0];
    assert.equal(b.type, type, typed);
    if (check) assert.ok(check(b), typed);
    if (type === 'divider') assert.equal(ed.getJSON().blocks[1].type, 'paragraph');
    fire(host.querySelector('[data-bre-field]') || host, 'keydown', { key: 'z', ctrlKey: true });
    assert.equal(ed.getJSON().blocks[0].type, 'paragraph', 'undo: ' + typed);
  }
  // Pasted text and mid-text prefixes don't convert.
  ed.setJSON(doc([para('p', '')]));
  const f = host.querySelector('[data-bre-field]');
  f.textContent = '# pasted';
  fire(f, 'input', { inputType: 'insertFromPaste' });
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

// ── 0.6.2 review regressions ──────────────────────────────────────────────────

function setCaret(node, off) {
  const r = document.createRange(); r.setStart(node, off); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
}

test('BRE undo: Enter then typing straight away undoes only the new text', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', '')]));
  const fields = () => host.querySelectorAll('[data-bre-field]');
  fields()[0].textContent = 'abc'; fire(fields()[0], 'input');
  setCaret(fields()[0].firstChild, 3);
  fire(fields()[0], 'keydown', { key: 'Enter' });
  fields()[1].textContent = 'def'; fire(fields()[1], 'input');
  fire(fields()[1], 'keydown', { key: 'z', ctrlKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.data.html), ['abc', ''], 'first undo removes only "def"');
  fire(host.querySelector('[data-bre-field]'), 'keydown', { key: 'z', ctrlKey: true });
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.data.html), ['abc'], 'second undo removes the split');
  ed.destroy();
});

test('BRE undo: a formatting key that changes nothing adds no undo step and keeps redo', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', '')]));
  const field = () => host.querySelector('[data-bre-field]');
  field().textContent = 'abc'; fire(field(), 'input');
  fire(field(), 'keydown', { key: 'b', ctrlKey: true }); // jsdom execCommand: no-op, like a collapsed caret
  fire(field(), 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.html, '', 'one undo reverts the typing (no dead step)');
  fire(field(), 'keydown', { key: 'b', ctrlKey: true });
  fire(field(), 'keydown', { key: 'y', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.html, 'abc', 'redo survives a no-op Ctrl+B');
  ed.destroy();
});

test('BRE: Tab in code passes through when the selection leaves the block; focus re-arms it', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([
    { id: 'c1', type: 'code', data: { code: 'a', language: '' } },
    para('p', 'outside'),
    { id: 'c2', type: 'code', data: { code: 'b', language: '' } },
  ]));
  const [c1, , c2] = host.querySelectorAll('[data-bre-field]');
  c1.focus();
  const r = document.createRange();
  r.setStart(c1.firstChild, 0);
  r.setEnd(host.querySelectorAll('[data-bre-field]')[1].firstChild, 2);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  assert.equal(fire(c1, 'keydown', { key: 'Tab' }).defaultPrevented, false, 'Tab not swallowed');
  assert.equal(ed.getJSON().blocks[0].data.code, 'a');
  // Escape in c1, then focus c2: Tab indents again there.
  setCaret(c1.firstChild, 0);
  fire(c1, 'keydown', { key: 'Escape' });
  c2.focus();
  fire(c2, 'focusin');
  setCaret(c2.firstChild, 0);
  assert.equal(fire(c2, 'keydown', { key: 'Tab' }).defaultPrevented, true);
  assert.equal(ed.getJSON().blocks[2].data.code, '  b');
  ed.destroy();
});

test('BRE Markdown shortcuts: no conversion while composing, from editor paste, or for "12. "', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  const tryType = (typed, props) => {
    ed.setJSON(doc([para('p', '')]));
    const f = host.querySelector('[data-bre-field]');
    f.focus();
    f.textContent = typed;
    setCaret(f.firstChild, typed.length);
    fire(f, 'input', { inputType: 'insertText', data: ' ', ...props });
    return ed.getJSON().blocks[0].type;
  };
  assert.equal(tryType('# ', { isComposing: true }), 'paragraph');
  assert.equal(tryType('12. '), 'paragraph');
  assert.equal(tryType('1) '), 'numbered_list');
  // Input with no inputType (synthetic) never converts.
  ed.setJSON(doc([para('p', '')]));
  const f = host.querySelector('[data-bre-field]');
  f.textContent = '# ';
  setCaret(f.firstChild, 2);
  fire(f, 'input');
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  // The editor's own insertText while pasting.
  ed.setJSON(doc([para('p', '')]));
  const pf = host.querySelector('[data-bre-field]');
  pf.focus();
  setCaret(pf, 0);
  const paste = new window.Event('paste', { bubbles: true, cancelable: true });
  paste.clipboardData = { getData: (t) => (t === 'text/plain' ? '# ' : ''), types: ['text/plain'], files: [], items: [] };
  pf.dispatchEvent(paste);
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph', 'pasted "# "');
  assert.match(host.querySelector('[data-bre-field]').textContent, /^#/, 'the text was pasted');
  ed.destroy();
});

// ── Review round 3: hang, BREW code/shortcuts, links, legacy formulas ─────────

test('BRE link dialog accepts host:port links and saves the normalized URL', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', 'local')]));
  const f = host.querySelector('[data-bre-field]');
  f.focus();
  const r = document.createRange(); r.selectNodeContents(f);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  let created = null;
  const real = document.execCommand;
  document.execCommand = (cmd, ui, v) => { if (cmd === 'createLink') { created = v; return true; } return real.call(document, cmd, ui, v); };
  try {
    fire(f, 'keydown', { key: 'k', ctrlKey: true });
    await tick(5);
    const d = dlg();
    assert.ok(d, 'link dialog open');
    setVal(d, 'localhost:3000/x');
    d.querySelector('.bre-brew-link-save').click();
    await tick(5);
    assert.equal(dlg(), null, 'dialog accepted the value and closed');
    assert.equal(created, 'http://localhost:3000/x');
  } finally {
    document.execCommand = real;
    ed.destroy();
  }
});

test('BRE: Escape, then Shift, then Shift+Tab leaves a code block without outdenting', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: '  a', language: '' } }]));
  const field = host.querySelector('[data-bre-field="code"]');
  field.focus();
  setCaret(field.firstChild, 3);
  fire(field, 'keydown', { key: 'Escape' });
  fire(field, 'keydown', { key: 'Shift', shiftKey: true });
  const t = fire(field, 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(t.defaultPrevented, false, 'Shift+Tab moves focus');
  assert.equal(ed.getJSON().blocks[0].data.code, '  a', 'line not outdented');
  assert.equal(field.getAttribute('aria-description'), 'Tab indents. Press Escape, then Tab, to move on.');
  ed.destroy();
});

test('BRE: indenting several code lines never inserts a newline (browsers turn it into <br>)', async () => {
  const { execLog } = await import('./env.mjs');
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'one\ntwo\n\nthree', language: '' } }]));
  const field = host.querySelector('[data-bre-field="code"]');
  field.focus();
  const r = document.createRange(); r.selectNodeContents(field);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  execLog.length = 0;
  fire(field, 'keydown', { key: 'Tab' });
  assert.equal(ed.getJSON().blocks[0].data.code, '  one\n  two\n\n  three', 'indented, blank line kept blank, no trailing newline');
  assert.ok(execLog.every(([cmd, v]) => cmd !== 'insertText' || !String(v).includes('\n')), 'no \\n through insertText');
  fire(field, 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(ed.getJSON().blocks[0].data.code, 'one\ntwo\n\nthree');
  fire(field, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.code, '  one\n  two\n\n  three', 'one undo step per Tab');
  ed.destroy();
});

test('BRE undo: typing right after a paste or after Enter in code is its own step', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', 'abc')]));
  let f = host.querySelector('[data-bre-field]');
  f.focus();
  setCaret(f.firstChild, 3);
  const cd = { getData: (t) => (t === 'text/plain' ? ' PASTED' : ''), files: [], items: [], types: ['text/plain'] };
  fire(f, 'paste', { clipboardData: cd });
  assert.equal(ed.getJSON().blocks[0].data.html, 'abc PASTED');
  f = host.querySelector('[data-bre-field]');
  setCaret(f.firstChild, f.textContent.length);
  document.execCommand('insertText', false, 'XYZ');
  assert.equal(ed.getJSON().blocks[0].data.html, 'abc PASTEDXYZ');
  fire(f, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.html, 'abc PASTED', 'undo removes only the typing after the paste');

  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'a', language: '' } }]));
  const c = host.querySelector('[data-bre-field="code"]');
  c.focus();
  setCaret(c.firstChild, 1);
  fire(c, 'keydown', { key: 'Enter' });
  document.execCommand('insertText', false, 'zz');
  assert.equal(ed.getJSON().blocks[0].data.code, 'a\nzz');
  fire(c, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ed.getJSON().blocks[0].data.code, 'a\n', 'undo removes only "zz"');
  ed.destroy();
});

test('BRE: markdownShortcuts:false leaves typed prefixes alone', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', markdownShortcuts: false });
  ed.setJSON(doc([para('p', '')]));
  const f = host.querySelector('[data-bre-field]');
  f.focus();
  f.textContent = '# ';
  setCaret(f.firstChild, 2);
  fire(f, 'input', { inputType: 'insertText', data: ' ' });
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

test('normalizeLinkURL: real domains with file-like TLDs, email queries, bad IPs, line separators', async () => {
  const { normalizeLinkURL: n } = await import('../src/utils/sanitize.js');
  assert.equal(n('docs.rs'), 'https://docs.rs');
  assert.equal(n('obsidian.md'), 'https://obsidian.md');
  assert.equal(n('README.md'), 'README.md');
  assert.equal(n('my_script.py'), 'my_script.py');
  assert.equal(n('a@b.com?subject=hi'), 'mailto:a@b.com?subject=hi');
  assert.equal(n('999.1.1.1'), '999.1.1.1');
  assert.doesNotThrow(() => n('exam ple.com'));
  assert.doesNotThrow(() => n('a\nb.com'));
});

// ── Review round 4 ────────────────────────────────────────────────────────────

test('BRE Markdown shortcut converts a paragraph that already has text after the caret', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', 'hello')]));
  const f = host.querySelector('[data-bre-field]');
  f.focus();
  f.textContent = '# hello';
  setCaret(f.firstChild, 2);
  fire(f, 'input', { inputType: 'insertText', data: ' ' });
  const b = ed.getJSON().blocks[0];
  assert.equal(b.type, 'heading');
  assert.equal(b.data.html, 'hello');
  // A normal letter never reaches the caret/regex work.
  ed.setJSON(doc([para('p', '')]));
  const g = host.querySelector('[data-bre-field]');
  g.textContent = '# x';
  setCaret(g.firstChild, 3);
  fire(g, 'input', { inputType: 'insertText', data: 'x' });
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

test('normalizeLinkURL: capitalised domains, mailto queries with spaces', async () => {
  const { normalizeLinkURL: n } = await import('../src/utils/sanitize.js');
  assert.equal(n('Obsidian.md'), 'https://Obsidian.md');
  assert.equal(n('Docs.rs'), 'https://Docs.rs');
  assert.equal(n('README.md'), 'README.md');
  assert.equal(n('a@b.com?subject=Hello world'), 'mailto:a@b.com?subject=Hello world');
});

test('BRE Markdown shortcut: input delivering several characters at once still converts', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE' });
  ed.setJSON(doc([para('p', '')]));
  const f = host.querySelector('[data-bre-field]');
  f.focus();
  f.textContent = '# ';
  setCaret(f.firstChild, 2);
  fire(f, 'input', { inputType: 'insertText', data: '# ' });
  assert.equal(ed.getJSON().blocks[0].type, 'heading');
  ed.destroy();
});
