import { mount, tick, execLog } from './env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditor } from '../src/core/editor.js';

const doc = (blocks) => ({ id: 'd', version: 1, created: 1, updated: 1, blocks });

// Representative document covering the block types that have a Markdown/HTML form.
const FIXTURE = doc([
  { id: '1', type: 'heading', data: { level: 1, html: 'Title' } },
  { id: '2', type: 'heading', data: { level: 3, html: 'Sub' } },
  { id: '3', type: 'paragraph', data: { html: 'Hello <strong>bold</strong> and <em>italic</em> and <code>code</code> and <a href="https://example.com/">link</a>' } },
  { id: '4', type: 'bulleted_list', data: { html: 'bullet one' } },
  { id: '5', type: 'bulleted_list', data: { html: 'bullet two' } },
  { id: '6', type: 'numbered_list', data: { html: 'first' } },
  { id: '7', type: 'numbered_list', data: { html: 'second' } },
  { id: '8', type: 'quote', data: { html: 'a quote' } },
  { id: '9', type: 'code', data: { code: 'const x = 1;', language: 'js' } },
  { id: '10', type: 'divider', data: {} },
  { id: '11', type: 'table', data: { rows: [['H1', 'H2'], ['a', 'b']] } },
  { id: '12', type: 'image', data: { src: 'https://example.com/a.png', alt: 'pic', caption: '' } },
]);

const text = (b) => (b.data.html ?? b.data.text ?? b.data.code ?? '').replace(/<[^>]*>/g, '');

test('D9 regression: BRE document loaded into BREM no longer becomes empty', () => {
  const bre = createEditor(mount(), { mode: 'BRE' });
  bre.setJSON(FIXTURE);
  const brem = createEditor(mount(), { mode: 'BREM' });
  brem.setJSON(bre.getJSON());
  const md = brem.getJSON().blocks[0].data.markdown;
  assert.ok(md.length > 0, 'markdown is not empty');
  assert.match(md, /^# Title/m);
  assert.match(md, /\*\*bold\*\*/);
  assert.match(md, /^- bullet one/m);
  assert.match(md, /^1\. first/m);
  assert.match(md, /^> a quote/m);
  assert.match(md, /```js\nconst x = 1;\n```/);
  assert.match(md, /^---/m);
  assert.match(md, /\| H1 \| H2 \|/);
  bre.destroy(); brem.destroy();
});

test('BRE → BREM → BRE preserves block types and text', () => {
  const bre = createEditor(mount(), { mode: 'BRE' });
  bre.setJSON(FIXTURE);
  const brem = createEditor(mount(), { mode: 'BREM' });
  brem.setJSON(bre.getJSON());
  const back = createEditor(mount(), { mode: 'BRE' });
  back.setJSON(brem.getJSON({ as: 'blocks' }));
  const a = FIXTURE.blocks;
  const b = back.getJSON().blocks;
  assert.deepEqual(b.map((x) => x.type), a.map((x) => x.type));
  assert.deepEqual(b.map(text), a.map(text));
  assert.equal(b[0].data.level, 1);
  assert.equal(b[1].data.level, 3);
  assert.equal(b[8].data.language, 'js');
  assert.deepEqual(b[10].data.rows, a[10].data.rows);
  assert.match(b[2].data.html, /<strong>bold<\/strong>/);
  assert.match(b[2].data.html, /href="https:\/\/example\.com\/"/);
  bre.destroy(); brem.destroy(); back.destroy();
});

test('BRE document loads into BREW and back without losing blocks', () => {
  const bre = createEditor(mount(), { mode: 'BRE' });
  bre.setJSON(FIXTURE);
  const brew = createEditor(mount(), { mode: 'BREW' });
  brew.setJSON(bre.getJSON());
  const out = brew.getJSON().blocks;
  assert.deepEqual(out.map((x) => x.type), FIXTURE.blocks.map((x) => x.type));
  assert.deepEqual(out.map(text), FIXTURE.blocks.map(text));
  bre.destroy(); brew.destroy();
});

test('BREM document loads into BRE and BREW as real blocks', () => {
  const brem = createEditor(mount(), { mode: 'BREM' });
  brem.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: '## Hi\n\ntext **b**\n\n1. one\n2. two' } }]));
  const j = brem.getJSON();
  for (const mode of ['BRE', 'BREW']) {
    const ed = createEditor(mount(), { mode });
    ed.setJSON(j);
    assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['heading', 'paragraph', 'numbered_list', 'numbered_list'], mode);
    ed.destroy();
  }
  brem.destroy();
});

test('all modes share the editor API surface', () => {
  for (const mode of ['BRE', 'BREM', 'BREW']) {
    const ed = createEditor(mount(), { mode });
    for (const fn of ['getJSON', 'setJSON', 'getHTML', 'setHTML', 'destroy', 'setReadOnly', 'isReadOnly', 'focus', 'blur', 'isEmpty', 'on', 'off']) {
      assert.equal(typeof ed[fn], 'function', `${mode}.${fn}`);
    }
    ed.destroy();
  }
});

test('all modes: readOnly option + setReadOnly, no change on programmatic set', async () => {
  for (const mode of ['BRE', 'BREM', 'BREW']) {
    let changes = 0;
    const host = mount();
    const ed = createEditor(host, { mode, readOnly: true, onChange: () => { changes++; } });
    assert.ok(ed.isReadOnly(), mode);
    ed.setJSON(doc([{ id: 'a', type: 'paragraph', data: { html: 'x' } }]));
    await tick(350);
    assert.equal(changes, 0, mode + ' setJSON must not fire change');
    assert.equal(host.querySelectorAll('textarea:not([readonly]):not([hidden]), [contenteditable="true"]').length, 0, mode + ' not editable');
    ed.setReadOnly(false);
    assert.ok(!ed.isReadOnly(), mode);
    ed.destroy();
  }
});

test('all modes: ready event fires with the editor', async () => {
  for (const mode of ['BRE', 'BREM', 'BREW']) {
    let got = null;
    const ed = createEditor(mount(), { mode, onReady: (e) => { got = e; } });
    await tick();
    assert.ok(got, mode);
    ed.destroy();
  }
});

test('all modes: destroy leaves no DOM behind', () => {
  for (const mode of ['BRE', 'BREM', 'BREW']) {
    const host = mount();
    const ed = createEditor(host, { mode });
    ed.destroy();
    assert.equal(host.children.length, 0, mode);
  }
});

test('BREW: hostile HTML is neutralised on setHTML/getHTML', () => {
  const ed = createEditor(mount(), { mode: 'BREW' });
  ed.setHTML('<p>ok<img src=x onerror=alert(1)></p><script>alert(1)</script><a href="javascript:alert(1)">x</a>');
  const html = ed.getHTML();
  assert.doesNotMatch(html, /onerror|<script|javascript:/i);
  ed.destroy();
});

test('BREM: preview is sanitized', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREM' });
  ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: '<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))\n\n<script>alert(1)</script>' } }]));
  const preview = host.querySelector('.bre-brem-preview');
  assert.equal(preview.querySelectorAll('script, img, iframe, [onerror], [onclick]').length, 0, 'no live hostile elements');
  assert.equal(preview.querySelectorAll('a[href^="javascript:" i]').length, 0);
  ed.destroy();
});

test('i18n: messages override UI strings', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', messages: { placeholder: 'Escribe aquí', editorLabel: 'Editor' } });
  assert.equal(host.querySelector('[data-bre-field]').getAttribute('data-bre-placeholder'), 'Escribe aquí');
  assert.equal(host.querySelector('.bre-editor').getAttribute('aria-label'), 'Editor');
  ed.destroy();
});

test('i18n: dir option sets direction', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BRE', dir: 'rtl' });
  assert.equal(host.querySelector('.bre-editor').getAttribute('dir'), 'rtl');
  ed.destroy();
});

test('embedAllowlist is honored by BREM and BREW output', () => {
  const vid = doc([{ id: 'v', type: 'video', data: { src: 'https://www.youtube.com/watch?v=abcdefghijk' } }]);
  for (const mode of ['BREM', 'BREW']) {
    const allowed = createEditor(mount(), { mode, embedAllowlist: ['youtube.com'] });
    allowed.setJSON(vid);
    assert.match(allowed.getHTML(), /<iframe/, mode + ' allows youtube');
    const blocked = createEditor(mount(), { mode, embedAllowlist: [] });
    blocked.setJSON(vid);
    assert.doesNotMatch(blocked.getHTML(), /<iframe/, mode + ' blocks when not allowlisted');
    allowed.destroy(); blocked.destroy();
  }
});

test('BREW: typing into a bare text node gets wrapped in a paragraph', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  const surface = host.querySelector('.bre-brew-surface');
  surface.appendChild(document.createTextNode('typed on a bare line'));
  surface.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(surface.firstElementChild.nodeName, 'P');
  assert.equal(surface.firstElementChild.textContent, 'typed on a bare line');
  ed.destroy();
});

// ── BREW: select / delete blocks ─────────────────────────────────────────────
const brewDoc = () => doc([
  { id: 'p1', type: 'paragraph', data: { html: 'before' } },
  { id: 'img', type: 'image', data: { src: 'https://example.com/a.png', alt: 'a', caption: '' } },
  { id: 'hr', type: 'divider', data: {} },
  { id: 'tbl', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } },
  { id: 'p2', type: 'paragraph', data: { html: 'after' } },
]);
const brewTypes = (ed) => ed.getJSON().blocks.map((b) => b.type);
const ev = (el, type, props = {}) => {
  const e = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, props);
  el.dispatchEvent(e);
  return e;
};

test('BREW: click selects media (no dialog); Backspace deletes it', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const fig = host.querySelector('figure[data-bre-type="image"]');
  ev(fig.querySelector('img') || fig, 'click');
  assert.ok(fig.hasAttribute('data-bre-selected'), 'selected');
  assert.equal(host.querySelector('.bre-brew-media-dialog'), null, 'a click never opens the dialog');
  ev(fig, 'keydown', { key: 'Backspace' });
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph', 'divider', 'table', 'paragraph']);
  ed.destroy();
});

test('BREW: divider click-select + Delete; Escape deselects; focusing elsewhere deselects', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const hr = host.querySelector('.bre-brew-surface hr');
  ev(hr, 'click');
  assert.ok(hr.hasAttribute('data-bre-selected'));
  ev(hr, 'keydown', { key: 'Escape' });
  assert.ok(!hr.hasAttribute('data-bre-selected'));
  ev(hr, 'click');
  ev(host.querySelector('.bre-brew-surface p'), 'focusin');
  assert.ok(!hr.hasAttribute('data-bre-selected'));
  ev(hr, 'click');
  ev(hr, 'keydown', { key: 'Delete' });
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph', 'image', 'table', 'paragraph']);
  ed.destroy();
});

test('BREW: "Delete table" button removes the whole table', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const btn = host.querySelector('[data-bre-table-action="del-block"]');
  assert.ok(btn, 'button exists');
  assert.equal(btn.textContent, 'Delete table');
  ev(btn, 'click');
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph', 'image', 'divider', 'paragraph']);
  ed.destroy();
});

test('BREW: double-click media opens the dialog with a Remove button that deletes it', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const fig = host.querySelector('figure[data-bre-type="image"]');
  ev(fig, 'dblclick');
  const dialog = host.querySelector('.bre-brew-media-dialog');
  assert.ok(dialog, 'dialog opened');
  const remove = dialog.querySelector('.bre-brew-link-remove');
  assert.ok(remove, 'Remove button present');
  remove.click();
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph', 'divider', 'table', 'paragraph']);
  ed.destroy();
});

test('BREW: Enter on a selected media block opens its dialog', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const fig = host.querySelector('figure[data-bre-type="image"]');
  ev(fig, 'click');
  ev(fig, 'keydown', { key: 'Enter' });
  assert.ok(host.querySelector('.bre-brew-media-dialog'));
  ed.destroy();
});

test('BREW read-only: no selection, no dialog, no table controls', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW', readOnly: true });
  ed.setJSON(brewDoc());
  const fig = host.querySelector('figure[data-bre-type="image"]');
  ev(fig, 'click');
  ev(fig, 'dblclick');
  assert.equal(host.querySelectorAll('[data-bre-selected]').length, 0);
  assert.equal(host.querySelector('.bre-brew-media-dialog'), null);
  assert.ok(host.querySelector('.bre-table-controls').hidden);
  ed.destroy();
});

test('BREW: formula click opens an edit dialog (Remove deletes it)', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x^2', displayMode: true } }]));
  const f = host.querySelector('[data-bre-type="formula"]');
  ev(f, 'click');
  const dlg = host.querySelector('.bre-brew-link-dialog');
  assert.ok(dlg, 'formula dialog opened (no window.prompt)');
  dlg.querySelector('.bre-brew-link-remove').click();
  await tick(5);
  assert.equal(brewTypes(ed).includes('formula'), false);
  ed.destroy();
});

test('BREW: captions under image/audio/video are editable inline and saved', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: 'old' } },
    { id: 'v', type: 'video', data: { src: 'https://example.com/a.mp4', caption: '' } },
  ]));
  const caps = host.querySelectorAll('figcaption.bre-media-caption');
  assert.equal(caps.length, 2);
  for (const c of caps) assert.equal(c.getAttribute('contenteditable'), 'true');
  assert.ok(caps[1].getAttribute('data-bre-placeholder'), 'placeholder text for empty caption');
  // click in the caption must not select the block / open a dialog
  ev(caps[0], 'click');
  assert.equal(host.querySelectorAll('[data-bre-selected]').length, 0);
  // type into captions
  caps[0].textContent = 'A new caption';
  ev(caps[0], 'input');
  caps[1].textContent = 'Video caption';
  ev(caps[1], 'input');
  await tick(5);
  const blocks = ed.getJSON().blocks;
  assert.equal(blocks[0].data.caption, 'A new caption');
  assert.equal(blocks[1].data.caption, 'Video caption');
  assert.match(ed.getHTML(), /<figcaption>A new caption<\/figcaption>/);
  // Enter commits instead of inserting a line break
  const enter = ev(caps[0], 'keydown', { key: 'Enter' });
  assert.ok(enter.defaultPrevented);
  // read-only locks them
  ed.setReadOnly(true);
  for (const c of host.querySelectorAll('figcaption.bre-media-caption')) assert.equal(c.getAttribute('contenteditable'), 'false');
  ed.setReadOnly(false);
  for (const c of host.querySelectorAll('figcaption.bre-media-caption')) assert.equal(c.getAttribute('contenteditable'), 'true');
  ed.destroy();
});

test('BREW: dialogs open next to what they edit, not at the editor corner', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const root = host.querySelector('.bre-editor');
  root.getBoundingClientRect = () => ({ top: 100, bottom: 900, left: 50, right: 850, width: 800, height: 800 });
  const fig = host.querySelector('figure[data-bre-type="image"]');
  fig.getBoundingClientRect = () => ({ top: 300, bottom: 420, left: 200, right: 500, width: 300, height: 120 });
  ev(fig, 'dblclick');
  const dlg = host.querySelector('.bre-brew-media-dialog');
  assert.ok(dlg);
  assert.equal(dlg.style.top, '200px', 'top-left corner on the image: 300 - 100');
  assert.equal(dlg.style.left, '150px', 'left edge on the image: 200 - 50');
  assert.equal(dlg.style.width, '300px', 'spans the block it edits (image is 300 wide)');
  dlg.querySelector('.bre-brew-link-cancel').click();
  // far-right anchors are clamped inside the editor
  fig.getBoundingClientRect = () => ({ top: 300, bottom: 420, left: 840, right: 900, width: 60, height: 120 });
  const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 280; } });
  ev(fig, 'dblclick');
  const dlg2 = host.querySelector('.bre-brew-media-dialog');
  assert.equal(dlg2.style.left, '520px', 'clamped: 800 - 280');
  if (origOffsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetWidth);
  else delete HTMLElement.prototype.offsetWidth;
  ed.destroy();
});

test('BREW: every media block has Edit / Remove buttons (works for iframe video, audio, image)', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 'a', type: 'audio', data: { src: 'https://example.com/a.mp3', caption: '' } },
    { id: 'v', type: 'video', data: { src: 'https://www.youtube.com/watch?v=abcdefghijk', caption: '' } },
    { id: 'm', type: 'video', data: { src: 'https://example.com/a.mp4', caption: '' } },
  ]));
  const figs = host.querySelectorAll('figure[data-bre-type]');
  assert.equal(figs.length, 4);
  assert.ok(figs[2].querySelector('iframe'), 'youtube is an iframe (clicks never reach the page)');
  for (const f of figs) {
    assert.ok(f.querySelector('[data-bre-media-action="edit"]'), f.getAttribute('data-bre-type') + ' has Edit');
    assert.ok(f.querySelector('[data-bre-media-action="remove"]'));
  }
  // Edit button opens the dialog for the iframe video; Remove deletes it
  ev(figs[2].querySelector('[data-bre-media-action="edit"]'), 'click');
  assert.ok(host.querySelector('.bre-brew-media-dialog'), 'edit opens the dialog');
  host.querySelector('.bre-brew-link-cancel').click();
  ev(figs[2].querySelector('[data-bre-media-action="remove"]'), 'click');
  ev(figs[1].querySelector('[data-bre-media-action="remove"]'), 'click');
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['image', 'video']);
  // the buttons never leak into the saved document or exported HTML
  assert.doesNotMatch(ed.getHTML(), /button|bre-media-controls/);
  assert.doesNotMatch(JSON.stringify(ed.getJSON()), /button|bre-media-controls/);
  // read-only hides them
  ed.setReadOnly(true);
  for (const c of host.querySelectorAll('.bre-media-controls')) assert.ok(c.hidden);
  ed.destroy();
});

// ── BREW: adding a line after a non-text last block ──────────────────────────
test('BREW: clicking empty space below a non-text last block adds a paragraph', async () => {
  for (const last of [
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 't', type: 'table', data: { rows: [['a'], ['b']] } },
    { id: 'h', type: 'divider', data: {} },
    { id: 'c', type: 'code', data: { code: 'x', language: '' } },
  ]) {
    const host = mount();
    const ed = createEditor(host, { mode: 'BREW' });
    ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'text' } }, last]));
    const surface = host.querySelector('.bre-brew-surface');
    ev(surface, 'click'); // target === surface: the blank area
    await tick(5);
    const types = brewTypes(ed);
    assert.deepEqual(types, ['paragraph', last.type, 'paragraph'], last.type + ' → new trailing paragraph');
    assert.equal(surface.lastElementChild.nodeName, 'P');
    ed.destroy();
  }
});

test('BREW: clicking below a text last block does not pile up empty paragraphs', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'text' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  for (let i = 0; i < 3; i++) ev(surface, 'click');
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph']);
  ed.destroy();
});

test('BREW: ArrowDown on a selected last block creates the next line; between blocks it selects/moves', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'p', type: 'paragraph', data: { html: 'top' } },
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 'h', type: 'divider', data: {} },
  ]));
  const surface = host.querySelector('.bre-brew-surface');
  const fig = surface.querySelector('figure');
  ev(fig, 'click');
  ev(fig, 'keydown', { key: 'ArrowDown' }); // next is the divider (non-text): selects it
  const hr = surface.querySelector('hr');
  assert.ok(hr.hasAttribute('data-bre-selected'));
  ev(hr, 'keydown', { key: 'ArrowDown' }); // divider is last: new paragraph
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['paragraph', 'image', 'divider', 'paragraph']);
  ed.destroy();
});

test('BREW: media controls float on the top-left while selected/hovered (CSS contract)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../src/bre.base.css', import.meta.url), 'utf8');
  assert.match(css, /\.bre-media-controls\s*\{[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*inset-inline-start:\s*0/);
  assert.match(css, /figure\[data-bre-selected\] \.bre-media-controls:not\(\[hidden\]\)/);
  assert.match(css, /figure:hover \.bre-media-controls:not\(\[hidden\]\)/);
  assert.match(css, /\.bre-media-controls\s*\{\s*display:\s*none/);
});

test('BREW: formula dialog sits just below its line and spans the block width', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'f', type: 'formula', data: { latex: 'x^2', displayMode: true } }]));
  host.querySelector('.bre-editor').getBoundingClientRect = () => ({ top: 100, bottom: 900, left: 50, right: 850, width: 800, height: 800 });
  const f = host.querySelector('[data-bre-type=\"formula\"]');
  const block = f.closest('p') || f;
  block.getBoundingClientRect = () => ({ top: 160, bottom: 200, left: 50, right: 850, width: 800, height: 40 });
  f.getBoundingClientRect = () => ({ top: 170, bottom: 190, left: 300, right: 340, width: 40, height: 20 });
  ev(f, 'click');
  const dlg = host.querySelector('.bre-brew-link-dialog');
  assert.ok(dlg);
  assert.equal(dlg.style.width, '800px', 'block width, not the tiny formula width');
  assert.equal(dlg.style.top, '106px', 'just below the line: block bottom 200 - root top 100 + 6');
  assert.equal(dlg.style.left, '0px');
  ed.destroy();
});

test('BREW end of doc: ↓ from a table\'s last row exits to a new line; ↑ from the first row selects the block above', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 't', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']] } },
  ]));
  const cell = (r) => host.querySelector(`[data-bre-table-row="${r}"]`);
  const down = ev(cell(0), 'keydown', { key: 'ArrowDown' });
  assert.ok(!down.defaultPrevented, 'not the last row: native behaviour');
  const out = ev(cell(1), 'keydown', { key: 'ArrowDown' });
  assert.ok(out.defaultPrevented);
  await tick(5);
  assert.deepEqual(brewTypes(ed), ['image', 'table', 'paragraph']);
  ev(cell(0), 'keydown', { key: 'ArrowUp' });
  assert.ok(host.querySelector('figure').hasAttribute('data-bre-selected'), '↑ from the first row selects the image above');
  ed.destroy();
});

// ── BREW accessibility ───────────────────────────────────────────────────────
test('BREW a11y: selecting/deleting is announced; the selected block has a role and name', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const fig = host.querySelector('figure[data-bre-type="image"]');
  ev(fig, 'click');
  assert.equal(fig.getAttribute('role'), 'group');
  assert.ok(fig.getAttribute('aria-label'));
  await tick(30);
  const live = host.querySelector('[role="status"][aria-live="polite"]');
  assert.ok(live && /selected/i.test(live.textContent), 'announced: ' + (live && live.textContent));
  ev(fig, 'keydown', { key: 'Delete' });
  await tick(30);
  assert.match(live.textContent, /deleted/i);
  ed.destroy();
});

test('BREW a11y: media buttons say which block they act on', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  const labels = Array.from(host.querySelectorAll('[data-bre-media-action]')).map((b) => b.getAttribute('aria-label'));
  assert.ok(labels.includes('Edit image') && labels.includes('Remove image'), labels.join(','));
  ed.destroy();
});

test('BREW a11y: ↓ at the end of a paragraph / ↑ at the start selects the adjacent image or divider (keyboard route to Edit/Remove)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'p1', type: 'paragraph', data: { html: 'above' } },
    { id: 'i', type: 'image', data: { src: 'https://example.com/a.png', alt: '', caption: '' } },
    { id: 'p2', type: 'paragraph', data: { html: 'below' } },
    { id: 'hr', type: 'divider', data: {} },
  ]));
  const surface = host.querySelector('.bre-brew-surface');
  const [p1, , p2] = surface.children;
  const fig = surface.querySelector('figure');
  const sel = window.getSelection();
  const at = (node, off) => { sel.removeAllRanges(); const r = document.createRange(); r.setStart(node, off); r.collapse(true); sel.addRange(r); };
  at(p1.firstChild, 1); // mid-text: native caret movement
  assert.ok(!ev(p1, 'keydown', { key: 'ArrowDown' }).defaultPrevented);
  at(p1.firstChild, p1.firstChild.length); // end of the paragraph
  assert.ok(ev(p1, 'keydown', { key: 'ArrowDown' }).defaultPrevented);
  assert.ok(fig.hasAttribute('data-bre-selected'), '↓ selects the image below');
  at(p2.firstChild, 0);
  ev(p2, 'keydown', { key: 'ArrowUp' });
  assert.ok(fig.hasAttribute('data-bre-selected'), '↑ at the start selects the image above');
  at(p2.firstChild, p2.firstChild.length);
  ev(p2, 'keydown', { key: 'ArrowDown' });
  assert.ok(surface.querySelector('hr').hasAttribute('data-bre-selected'), '↓ selects the divider below');
  ed.destroy();
});

test('BREW: table/media control buttons keep focus on mousedown (controls would hide before the click in Safari/Firefox)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(brewDoc());
  assert.ok(ev(host.querySelector('[data-bre-table-action="add-row"]'), 'mousedown').defaultPrevented);
  assert.ok(ev(host.querySelector('[data-bre-media-action="edit"]'), 'mousedown').defaultPrevented);
  ed.destroy();
});

// ── Headerless tables (hasHeader) ───────────────────────────────────────────
const headerless = () => doc([{ id: 'h', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']], hasHeader: false } }]);
const headed = (extra = {}) => doc([{ id: 'h', type: 'table', data: { rows: [['a', 'b'], ['c', 'd']], ...extra } }]);

for (const mode of ['BRE', 'BREW']) {
  test(`${mode}: headerless table renders only <td> and round-trips hasHeader:false`, async () => {
    const host = mount();
    const ed = createEditor(host, { mode });
    ed.setJSON(headerless());
    assert.equal(host.querySelectorAll('table th, table thead').length, 0);
    assert.equal(host.querySelectorAll('table td').length, 4);
    const t = ed.getJSON().blocks.find((b) => b.type === 'table');
    assert.equal(t.data.hasHeader, false);
    assert.deepEqual(t.data.rows, [['a', 'b'], ['c', 'd']]);
    assert.doesNotMatch(ed.getHTML(), /<th|<thead/);
    ed.destroy();
  });

  test(`${mode}: legacy / explicit-header tables still render a header`, () => {
    for (const data of [{}, { hasHeader: true }]) {
      const host = mount();
      const ed = createEditor(host, { mode });
      ed.setJSON(headed(data));
      assert.equal(host.querySelectorAll('table thead th').length, 2);
      assert.equal(host.querySelectorAll('table tbody td').length, 2);
      assert.notEqual(ed.getJSON().blocks.find((b) => b.type === 'table').data.hasHeader, false);
      assert.match(ed.getHTML(), /<th>a<\/th>/);
      ed.destroy();
    }
  });

  test(`${mode}: row/column controls work on a headerless table`, async () => {
    const host = mount();
    const ed = createEditor(host, { mode });
    ed.setJSON(headerless());
    const click = (a) => { host.querySelector(`[data-bre-table-action="${a}"]`).click(); };
    click('add-row'); await tick(5);
    click('add-col'); await tick(5);
    let t = ed.getJSON().blocks.find((b) => b.type === 'table');
    assert.equal(t.data.rows.length, 3);
    assert.equal(t.data.rows[0].length, 3);
    assert.equal(t.data.hasHeader, false);
    assert.equal(host.querySelectorAll('table th').length, 0);
    for (let i = 0; i < 4; i++) { click('del-row'); await tick(5); }
    t = ed.getJSON().blocks.find((b) => b.type === 'table');
    assert.ok(t.data.rows.length >= 1, 'never deletes the last row');
    ed.destroy();
  });
}

test('BRE→BREW: hasHeader:false survives a cross-mode load', () => {
  const a = createEditor(mount(), { mode: 'BRE' });
  a.setJSON(headerless());
  const b = createEditor(mount(), { mode: 'BREW' });
  b.setJSON(a.getJSON());
  assert.equal(b.getJSON().blocks.find((x) => x.type === 'table').data.hasHeader, false);
  a.destroy(); b.destroy();
});

// ── BREM render cache (preview + getHTML share one sanitize) ────────────────
import { parseMarkdown } from '../src/utils/markdown.js';
import { sanitizeHTML } from '../src/utils/sanitize.js';

test('BREM cache: getHTML equals a direct parse+sanitize, repeatably', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  ed.setJSON(FIXTURE);
  const md = ed.getJSON().blocks[0].data.markdown;
  const direct = sanitizeHTML(parseMarkdown(md, {}), { allowKaTeX: true, allowMedia: true });
  assert.equal(ed.getHTML(), direct);
  assert.equal(ed.getHTML(), direct, 'second call (cache hit) is identical');
  ed.destroy();
});

test('BREM cache: preview stays intact after getHTML, and edits invalidate both', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREM' });
  ed.setJSON(FIXTURE);
  const before = host.querySelector('.bre-brem-preview').innerHTML;
  ed.getHTML();
  assert.equal(host.querySelector('.bre-brem-preview').innerHTML, before);
  // user edit via the textarea
  const ta = host.querySelector('textarea');
  ta.value = '# Changed';
  ta.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(ed.getHTML(), /Changed/);
  assert.doesNotMatch(ed.getHTML(), /Hello/);
  // programmatic reload
  ed.setJSON(FIXTURE);
  assert.match(ed.getHTML(), /Hello/);
  assert.match(host.querySelector('.bre-brem-preview').innerHTML, /Hello/);
  ed.destroy();
});

test('BREM cache: empty document and hostile markdown stay safe', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  assert.equal(ed.getHTML(), '');
  ed.setJSON({ id: 'x', version: 1, created: 1, updated: 1, blocks: [{ id: 'm', type: 'markdown', data: { markdown: '<script>alert(1)</script>[x](javascript:alert(1))' } }] });
  assert.doesNotMatch(ed.getHTML(), /<script|javascript:/i);
  ed.destroy();
});

// ── BREM headerless tables ──────────────────────────────────────────────────
test('BREM: headerless table → markdown → preview / blocks stays headerless', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  ed.setJSON(headerless());
  const md = ed.getJSON().blocks[0].data.markdown;
  assert.match(md, /^\|\s*\|\s*\|\n\| --- \| --- \|\n\| a \| b \|\n\| c \| d \|/);
  assert.doesNotMatch(ed.getHTML(), /<th|<thead/);
  assert.equal((ed.getHTML().match(/<td>/g) || []).length, 4);
  const t = ed.getJSON({ as: 'blocks' }).blocks.find((b) => b.type === 'table');
  assert.equal(t.data.hasHeader, false);
  assert.deepEqual(t.data.rows, [['a', 'b'], ['c', 'd']]);
  ed.destroy();
});

test('BREM: headed and legacy tables keep their header', () => {
  for (const data of [{}, { hasHeader: true }]) {
    const ed = createEditor(mount(), { mode: 'BREM' });
    ed.setJSON(headed(data));
    assert.match(ed.getHTML(), /<th>a<\/th>/);
    const t = ed.getJSON({ as: 'blocks' }).blocks.find((b) => b.type === 'table');
    assert.notEqual(t.data.hasHeader, false);
    assert.deepEqual(t.data.rows, [['a', 'b'], ['c', 'd']]);
    ed.destroy();
  }
});

test('BREM: blank-header table with no body rows keeps its header', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  ed.setJSON({ id: 'x', version: 1, created: 1, updated: 1, blocks: [{ id: 'm', type: 'markdown', data: { markdown: '|  |  |\n| --- | --- |' } }] });
  assert.match(ed.getHTML(), /<thead>/);
  ed.destroy();
});

test('headerless table survives BRE → BREM → BREW', () => {
  const bre = createEditor(mount(), { mode: 'BRE' });
  bre.setJSON(headerless());
  const brem = createEditor(mount(), { mode: 'BREM' });
  brem.setJSON(bre.getJSON());
  const brew = createEditor(mount(), { mode: 'BREW' });
  brew.setJSON(brem.getJSON({ as: 'blocks' }));
  assert.equal(brew.getJSON().blocks.find((b) => b.type === 'table').data.hasHeader, false);
  bre.destroy(); brem.destroy(); brew.destroy();
});

// ── BREM image upload ───────────────────────────────────────────────────────
const upFile = (name = 'pic.png', body = 'x') => new window.File([body], name, { type: 'image/png' });
const dropOn = (el, files) => ev(el, 'drop', { dataTransfer: { files, types: ['Files'] } });
const pasteOn = (el, files, text = '') => ev(el, 'paste', { clipboardData: { files, getData: (t) => (t === 'text/plain' ? text : '') } });
const gate = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
function bremUp(extra = {}, text = 'hello world', caret = 6) {
  const host = mount();
  const errs = [], changes = [];
  const ed = createEditor(host, { mode: 'BREM', onError: (e) => errs.push(e), onChange: (d) => changes.push(d), ...extra });
  ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'm', type: 'markdown', data: { markdown: text } }] });
  host.querySelector('.bre-brem-toggle').click(); // enter edit mode
  const ta = host.querySelector('textarea');
  ta.setSelectionRange(caret, caret);
  return { host, ed, ta, errs, changes, md: () => ed.getJSON().blocks[0].data.markdown };
}

test('BREM upload: a dropped image becomes a placeholder at the caret, then the real image', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.ta, [upFile()]);
  assert.equal(t.ta.value, 'hello ![Uploading pic.png…]()world');
  assert.equal(t.md(), t.ta.value);
  g.release();
  await tick(20);
  assert.equal(t.ta.value, 'hello ![pic](https://cdn.example.com/pic.png)world');
  assert.equal(t.md(), t.ta.value);
  await tick(350);
  assert.equal(t.changes.length >= 1, true, 'a change event fired');
  assert.match(t.changes[t.changes.length - 1].blocks[0].data.markdown, /!\[pic\]\(https:\/\/cdn\.example\.com\/pic\.png\)/);
  t.ed.destroy();
});

test('BREM upload: a selection is replaced by the placeholder', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } }, 'hello world', 0);
  t.ta.setSelectionRange(0, 5);
  dropOn(t.ta, [upFile()]);
  assert.equal(t.ta.value, '![Uploading pic.png…]() world');
  g.release(); await tick(20);
  t.ed.destroy();
});

test('BREM upload: pasting an image file uploads it; pasting text is untouched', async () => {
  const t = bremUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const textPaste = pasteOn(t.ta, [], 'plain');
  assert.equal(textPaste.defaultPrevented, false);
  const e = pasteOn(t.ta, [upFile()]);
  assert.ok(e.defaultPrevented);
  await tick(20);
  assert.equal(t.ta.value, 'hello ![pic](https://cdn.example.com/pic.png)world');
  t.ed.destroy();
});

test('BREM upload: two separate drops of same-named files get distinct placeholders and land correctly', async () => {
  const gates = [gate(), gate()]; let n = 0;
  const t = bremUp({ uploadImage: async () => { const i = n++; await gates[i].p; return 'https://cdn.example.com/' + i + '.png'; } }, 'a|b', 1);
  dropOn(t.ta, [upFile('same.png')]);
  t.ta.setSelectionRange(t.ta.value.length, t.ta.value.length);
  dropOn(t.ta, [upFile('same.png')]);
  const phs = t.ta.value.match(/!\[Uploading[^\]]*\]\(\)/g);
  assert.equal(phs.length, 2);
  assert.notEqual(phs[0], phs[1]);
  gates[1].release(); await tick(20);
  gates[0].release(); await tick(20);
  assert.equal(t.ta.value, 'a![same](https://cdn.example.com/0.png)|b![same](https://cdn.example.com/1.png)');
  t.ed.destroy();
});

test('BREM upload: several files in one drop upload only the first and report once', async () => {
  const calls = [];
  const t = bremUp({ uploadImage: async (f) => { calls.push(f.name); return 'https://cdn.example.com/' + f.name; } });
  dropOn(t.ta, [upFile('a.png'), upFile('b.png'), upFile('c.png')]);
  await tick(20);
  assert.deepEqual(calls, ['a.png']);
  assert.equal(t.errs.length, 1);
  assert.equal(t.errs[0].file.name, 'b.png');
  assert.equal((t.ta.value.match(/!\[/g) || []).length, 1);
  t.ed.destroy();
});

test('BREM upload: a placeholder the user deleted discards the result silently', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.ta, [upFile()]);
  t.ta.value = 'completely new text';
  ev(t.ta, 'input');
  g.release(); await tick(20);
  assert.equal(t.ta.value, 'completely new text');
  assert.equal(t.errs.length, 0);
  t.ed.destroy();
});

test('BREM upload: text typed around the placeholder is kept', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.ta, [upFile()]);
  t.ta.value = 'AAA ' + t.ta.value + ' ZZZ';
  ev(t.ta, 'input');
  g.release(); await tick(20);
  assert.equal(t.ta.value, 'AAA hello ![pic](https://cdn.example.com/pic.png)world ZZZ');
  assert.equal(t.md(), t.ta.value);
  t.ed.destroy();
});

test('BREM upload: every failure removes the placeholder and reports one error', async () => {
  const hooks = [
    async () => { throw new Error('boom'); },
    async () => undefined,
    async () => 'javascript:alert(1)',
    async () => 'data:image/png;base64,AAAA',
  ];
  for (const uploadImage of hooks) {
    const t = bremUp({ uploadImage });
    dropOn(t.ta, [upFile()]);
    await tick(20);
    assert.equal(t.ta.value, 'hello world');
    assert.equal(t.errs.length, 1);
    assert.equal(t.errs[0].type, 'upload');
    t.ed.destroy();
  }
  const big = bremUp({ uploadMaxSize: 3, uploadImage: async () => 'https://cdn.example.com/a.png' });
  dropOn(big.ta, [upFile('big.png', '12345')]);
  await tick(20);
  assert.equal(big.ta.value, 'hello world');
  assert.equal(big.errs.length, 1);
  big.ed.destroy();
});

test('BREM upload: awkward file names still produce exactly one valid image', async () => {
  for (const name of ['a](b).png', 'my photo (1).png', '日本語.png', '😀 party.png', 'x'.repeat(300) + '.png']) {
    const t = bremUp({ uploadImage: async () => 'https://cdn.example.com/p.png' });
    dropOn(t.ta, [upFile(name)]);
    await tick(20);
    const html = t.ed.getHTML();
    assert.equal((html.match(/<img\b/g) || []).length, 1, name);
    assert.match(html, /src="https:\/\/cdn\.example\.com\/p\.png"/, name);
    t.ed.destroy();
  }
});

test('BREM upload: with no hook an image drop or paste is swallowed and reported', async () => {
  const t = bremUp({});
  const d = dropOn(t.ta, [upFile()]);
  const p = pasteOn(t.ta, [upFile()]);
  await tick(10);
  assert.ok(d.defaultPrevented && p.defaultPrevented);
  assert.equal(t.errs.length, 2);
  assert.equal(t.ta.value, 'hello world');
  t.ed.destroy();
});

test('BREM upload: dropping on the preview enters edit mode and appends on its own line', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREM', uploadImage: async () => 'https://cdn.example.com/pic.png' });
  ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'm', type: 'markdown', data: { markdown: 'first line' } }] });
  dropOn(host.querySelector('.bre-brem-preview'), [upFile()]);
  const ta = host.querySelector('textarea');
  assert.equal(ta.hidden, false, 'edit mode');
  assert.equal(ta.value, 'first line\n![Uploading pic.png…]()');
  await tick(20);
  assert.equal(ta.value, 'first line\n![pic](https://cdn.example.com/pic.png)');
  ed.destroy();
});

test('BREM upload: destroy() while pending and read-only are safe', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.ta, [upFile()]);
  t.ed.destroy();
  g.release(); await tick(20);
  assert.equal(t.errs.length, 0);

  const roHost = mount();
  const roErrs = []; let called = 0;
  const ro = createEditor(roHost, { mode: 'BREM', readOnly: true, onError: (x) => roErrs.push(x), uploadImage: async () => { called++; return 'https://cdn.example.com/pic.png'; } });
  ro.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'm', type: 'markdown', data: { markdown: 'fixed' } }] });
  const e = dropOn(roHost.querySelector('.bre-brem-preview'), [upFile()]);
  await tick(10);
  assert.ok(e.defaultPrevented, 'the browser must not navigate to the dropped file');
  assert.equal(called, 0);
  assert.equal(roErrs.length, 0);
  assert.equal(ro.getJSON().blocks[0].data.markdown, 'fixed');
  ro.destroy();
});

test('BREM upload: the root is marked while files are dragged over it', () => {
  const t = bremUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const root = t.host.querySelector('.bre-editor--brem');
  ev(root, 'dragenter', { dataTransfer: { types: ['Files'] } });
  assert.equal(root.getAttribute('data-bre-dragover'), 'true');
  dropOn(root, []);
  assert.equal(root.hasAttribute('data-bre-dragover'), false);
  t.ed.destroy();
});

// ── BREW image upload ───────────────────────────────────────────────────────
function brewUp(extra = {}, html = 'hello world', offset = 5) {
  const host = mount();
  const errs = [];
  const ed = createEditor(host, { mode: 'BREW', onError: (e) => errs.push(e), ...extra });
  ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'p', type: 'paragraph', data: { html } }] });
  const surface = host.querySelector('.bre-brew-surface');
  const text = surface.querySelector('p').firstChild;
  const r = document.createRange();
  r.setStart(text, offset); r.collapse(true);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  const types = () => ed.getJSON().blocks.map((b) => b.type);
  return { host, ed, surface, errs, types };
}

test('BREW upload: a dropped image splits the paragraph at the caret and never serializes the placeholder', async () => {
  const g = gate();
  const t = brewUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  const e = dropOn(t.surface, [upFile()]);
  assert.ok(e.defaultPrevented);
  assert.ok(t.surface.querySelector('[data-bre-upload]'), 'placeholder shown while uploading');
  assert.deepEqual(t.types(), ['paragraph', 'paragraph'], 'placeholder is not in the model');
  assert.doesNotMatch(t.ed.getHTML(), /Uploading/);
  g.release(); await tick(20);
  assert.equal(t.surface.querySelector('[data-bre-upload]'), null);
  assert.deepEqual(t.types(), ['paragraph', 'image', 'paragraph']);
  const blocks = t.ed.getJSON().blocks;
  assert.equal(blocks[0].data.html, 'hello');
  assert.equal(blocks[1].data.src, 'https://cdn.example.com/pic.png');
  assert.equal(blocks[1].data.alt, 'pic');
  assert.equal(blocks[2].data.html, ' world');
  t.ed.destroy();
});

test('BREW upload: pasting an image file uploads it at the selection; text paste is untouched', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const e = pasteOn(t.surface, [upFile()]);
  assert.ok(e.defaultPrevented);
  await tick(20);
  assert.deepEqual(t.types(), ['paragraph', 'image', 'paragraph']);
  t.ed.destroy();
});

test('BREW upload: the toolbar image button opens a single-select picker when a hook is set', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  ev(t.host.querySelector('[data-bre-cmd="image"], button[aria-label="Insert image"]'), 'mousedown');
  const input = t.host.querySelector('input[type="file"]');
  assert.ok(input, 'file picker opened');
  assert.equal(input.hasAttribute('multiple'), false);
  Object.defineProperty(input, 'files', { value: [upFile()] });
  input.dispatchEvent(new window.Event('change'));
  await tick(20);
  assert.deepEqual(t.types(), ['paragraph', 'image', 'paragraph']);
  t.ed.destroy();
});

test('BREW upload: without a hook the toolbar image button still opens the URL dialog', () => {
  const t = brewUp({});
  ev(t.host.querySelector('[data-bre-cmd="image"], button[aria-label="Insert image"]'), 'mousedown');
  assert.equal(t.host.querySelector('input[type="file"]'), null);
  assert.ok(t.host.querySelector('[role="dialog"]'), 'URL dialog');
  t.ed.destroy();
});

test('BREW upload: every failure removes the placeholder and reports one error', async () => {
  const hooks = [async () => { throw new Error('boom'); }, async () => undefined, async () => 'javascript:alert(1)', async () => 'data:image/png;base64,AAAA'];
  for (const uploadImage of hooks) {
    const t = brewUp({ uploadImage });
    dropOn(t.surface, [upFile()]);
    await tick(20);
    assert.equal(t.surface.querySelector('[data-bre-upload]'), null);
    assert.equal(t.errs.length, 1);
    assert.equal(t.errs[0].type, 'upload');
    assert.ok(!t.types().includes('image'));
    t.ed.destroy();
  }
  const big = brewUp({ uploadMaxSize: 3, uploadImage: async () => 'https://cdn.example.com/a.png' });
  dropOn(big.surface, [upFile('big.png', '12345')]);
  await tick(20);
  assert.equal(big.errs.length, 1);
  assert.ok(!big.types().includes('image'));
  big.ed.destroy();
});

test('BREW upload: a placeholder the user removed discards the result', async () => {
  const g = gate();
  const t = brewUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.surface, [upFile()]);
  t.surface.querySelector('[data-bre-upload]').remove();
  g.release(); await tick(20);
  assert.ok(!t.types().includes('image'));
  assert.equal(t.errs.length, 0);
  t.ed.destroy();
});

test('BREW upload: with no hook an image drop or bare paste is swallowed and reported', async () => {
  const t = brewUp({});
  const d = dropOn(t.surface, [upFile()]);
  const p = pasteOn(t.surface, [upFile()]);
  await tick(10);
  assert.ok(d.defaultPrevented && p.defaultPrevented);
  assert.equal(t.errs.length, 2);
  assert.deepEqual(t.types(), ['paragraph']);
  t.ed.destroy();
});

test('BREW upload: several files in one drop upload only the first and report once', async () => {
  const calls = [];
  const t = brewUp({ uploadImage: async (f) => { calls.push(f.name); return 'https://cdn.example.com/' + f.name; } });
  dropOn(t.surface, [upFile('a.png'), upFile('b.png'), upFile('c.png')]);
  await tick(20);
  assert.deepEqual(calls, ['a.png']);
  assert.equal(t.errs.length, 1);
  assert.equal(t.errs[0].file.name, 'b.png');
  assert.equal(t.types().filter((x) => x === 'image').length, 1);
  t.ed.destroy();
});

test('BREW upload: destroy() or setJSON() while pending does not throw or insert stale content', async () => {
  for (const act of ['destroy', 'setJSON']) {
    const g = gate();
    const t = brewUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
    dropOn(t.surface, [upFile()]);
    if (act === 'destroy') t.ed.destroy();
    else t.ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'q', type: 'paragraph', data: { html: 'new' } }] });
    g.release(); await tick(20);
    assert.equal(t.errs.length, 0, act);
    if (act === 'setJSON') { assert.deepEqual(t.types(), ['paragraph']); t.ed.destroy(); }
  }
});

test('BREW upload: read-only swallows the drop without uploading', async () => {
  let called = 0;
  const t = brewUp({ readOnly: true, uploadImage: async () => { called++; return 'https://cdn.example.com/pic.png'; } });
  const e = dropOn(t.surface, [upFile()]);
  await tick(10);
  assert.ok(e.defaultPrevented);
  assert.equal(called, 0);
  assert.equal(t.errs.length, 0);
  t.ed.destroy();
});

test('BREW upload: the root is marked while files are dragged over it', () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const root = t.host.querySelector('.bre-editor--brew');
  ev(root, 'dragenter', { dataTransfer: { types: ['Files'] } });
  assert.equal(root.getAttribute('data-bre-dragover'), 'true');
  dropOn(root, []);
  assert.equal(root.hasAttribute('data-bre-dragover'), false);
  t.ed.destroy();
});

// ── Review fixes ────────────────────────────────────────────────────────────
const pasteMixed = (el, files, html, text) => ev(el, 'paste', { clipboardData: { files, getData: (t) => (t === 'text/html' ? html : t === 'text/plain' ? text : '') } });

test('BREM upload: pasting files together with text pastes the text; an <img>-only clipboard uploads', async () => {
  let called = 0;
  const t = bremUp({ uploadImage: async () => { called++; return 'https://cdn.example.com/pic.png'; } });
  const textPaste = pasteMixed(t.ta, [upFile()], '<table><tr><td>1</td></tr></table>', '1');
  assert.equal(textPaste.defaultPrevented, false);
  await tick(10);
  assert.equal(called, 0);
  const imgPaste = pasteMixed(t.ta, [upFile()], '<img src="https://e.com/a.png">', '');
  assert.ok(imgPaste.defaultPrevented);
  await tick(20);
  assert.equal(called, 1);
  t.ed.destroy();
});

test('BREM upload: a result arriving in read-only mode inserts nothing and leaves no placeholder', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.ta, [upFile()]);
  t.ed.setReadOnly(true);
  g.release(); await tick(20);
  assert.equal(t.md(), 'hello world');
  t.ed.destroy();
});

test('BREW upload: pasting files together with text does not upload', async () => {
  let called = 0;
  const t = brewUp({ uploadImage: async () => { called++; return 'https://cdn.example.com/pic.png'; } });
  pasteMixed(t.surface, [upFile()], '<table><tr><td>1</td></tr></table>', '1');
  await tick(20);
  assert.equal(called, 0);
  assert.equal(t.surface.querySelector('[data-bre-upload]'), null);
  t.ed.destroy();
});

test('BREW upload: a result arriving in read-only mode inserts nothing and leaves no placeholder', async () => {
  const g = gate();
  const t = brewUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  dropOn(t.surface, [upFile()]);
  t.ed.setReadOnly(true);
  g.release(); await tick(20);
  assert.ok(!t.types().includes('image'));
  assert.equal(t.surface.querySelector('[data-bre-upload]'), null);
  t.ed.destroy();
});

test('BREW upload: dropping inside a formula does not duplicate the formula', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW', uploadImage: async () => 'https://cdn.example.com/pic.png' });
  ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'f', type: 'formula', data: { latex: 'a+b+c', displayMode: true } }] });
  const surface = host.querySelector('.bre-brew-surface');
  const span = surface.querySelector('[data-bre-type="formula"]');
  // Plain text before KaTeX loads, nested KaTeX markup after: use the first text node either way.
  const textNode = document.createTreeWalker(span, window.NodeFilter.SHOW_TEXT).nextNode();
  const r = document.createRange(); r.setStart(textNode, Math.min(1, textNode.length)); r.collapse(true);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  dropOn(surface, [upFile()]);
  await tick(20);
  const types = ed.getJSON().blocks.map((b) => b.type);
  assert.equal(types.filter((x) => x === 'formula').length, 1, 'formula stays single: ' + types);
  assert.equal(types.filter((x) => x === 'image').length, 1);
  ed.destroy();
});

test('BREW upload: a second drop onto a placeholder never leaves an orphan fragment', async () => {
  const gates = [gate(), gate()]; let n = 0;
  const t = brewUp({ uploadImage: async () => { const i = n++; await gates[i].p; return 'https://cdn.example.com/' + i + '.png'; } });
  dropOn(t.surface, [upFile('one.png')]);
  const ph = t.surface.querySelector('[data-bre-upload]');
  const r = document.createRange(); r.setStart(ph.firstChild, 4); r.collapse(true);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  dropOn(t.surface, [upFile('two.png')]);
  gates[0].release(); gates[1].release(); await tick(30);
  assert.equal(t.surface.querySelector('[data-bre-upload]'), null, 'no placeholder left behind');
  assert.equal(t.types().filter((x) => x === 'image').length, 2);
  t.ed.destroy();
});

test('BREW upload: splitting a paragraph keeps an inline image next to the caret', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/new.png' }, '<img src="https://example.com/inline.png" alt="">text', 0);
  const p = t.surface.querySelector('p');
  const r = document.createRange(); r.setStart(p, 1); r.collapse(true); // right after the <img>
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  dropOn(t.surface, [upFile()]);
  await tick(20);
  const srcs = Array.from(t.surface.querySelectorAll('img')).map((i) => i.getAttribute('src'));
  assert.ok(srcs.includes('https://example.com/inline.png'), 'inline image survives: ' + srcs);
  assert.ok(srcs.includes('https://cdn.example.com/new.png'));
  t.ed.destroy();
});

// ── Deferred-minor fixes ────────────────────────────────────────────────────
test('BREM upload: "$" sequences in a file name appear verbatim in the placeholder', () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/p.png'; } });
  dropOn(t.ta, [upFile("x$'y$&z$`w.png")]);
  assert.ok(t.ta.value.includes("![Uploading x$'y$&z$`w.png…]()"), t.ta.value);
  g.release();
  t.ed.destroy();
});

test('BREM upload: a backtick in the file name cannot break the image', async () => {
  const t = bremUp({ uploadImage: async () => 'https://cdn.example.com/p.png' }, 'see `x and ', 11);
  dropOn(t.ta, [upFile('we`ird.png')]);
  await tick(20);
  const html = t.ed.getHTML();
  assert.equal((html.match(/<img\b/g) || []).length, 1, html);
  t.ed.destroy();
});

test('BREM upload: the user\'s selection survives the placeholder swap', async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/p.png'; } });
  dropOn(t.ta, [upFile()]);
  const start = t.ta.value.indexOf('world');
  t.ta.setSelectionRange(start, start + 5);
  g.release(); await tick(20);
  assert.equal(t.ta.value.slice(t.ta.selectionStart, t.ta.selectionEnd), 'world');
  t.ed.destroy();
});

test('BREW upload: a selected range is replaced by the pasted image', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/p.png' }, 'hello world', 0);
  const text = t.surface.querySelector('p').firstChild;
  const r = document.createRange(); r.setStart(text, 3); r.setEnd(text, 8); // "lo wo"
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  pasteOn(t.surface, [upFile()]);
  await tick(20);
  const blocks = t.ed.getJSON().blocks;
  assert.deepEqual(blocks.filter((b) => b.type !== 'image').map((b) => b.data.html), ['hel', 'rld']);
  t.ed.destroy();
});

// ── BREM upload keeps native undo (execCommand while focused) ───────────────
// jsdom has no editing commands, so emulate the two the editor uses on the textarea.
function withEditingCommands(fn) {
  const orig = document.execCommand;
  const calls = [];
  document.execCommand = (cmd, _ui, val) => {
    const ta = document.activeElement;
    if (!ta || ta.tagName !== 'TEXTAREA') return false;
    calls.push({ cmd, val, selected: ta.value.slice(ta.selectionStart, ta.selectionEnd) });
    if (cmd === 'insertText') ta.setRangeText(val, ta.selectionStart, ta.selectionEnd, 'end');
    else if (cmd === 'delete') ta.setRangeText('', ta.selectionStart, ta.selectionEnd, 'end');
    else return false;
    ta.dispatchEvent(new window.Event('input', { bubbles: true }));
    return true;
  };
  return Promise.resolve(fn(calls)).finally(() => { document.execCommand = orig; });
}

test('BREM upload: while focused, the placeholder and its swap go through insertText (undo-friendly)', () => withEditingCommands(async (calls) => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  t.ta.focus();
  t.ta.setSelectionRange(6, 6);
  dropOn(t.ta, [upFile()]);
  assert.equal(t.ta.value, 'hello ![Uploading pic.png…]()world');
  assert.equal(t.md(), t.ta.value, 'model follows the textarea');
  g.release(); await tick(20);
  assert.equal(t.ta.value, 'hello ![pic](https://cdn.example.com/pic.png)world');
  assert.equal(t.md(), t.ta.value);
  assert.deepEqual(calls.map((c) => c.cmd), ['insertText', 'insertText']);
  assert.equal(calls[1].selected, '![Uploading pic.png…]()', 'the swap replaces exactly the placeholder');
  t.ed.destroy();
}));

test('BREM upload: a failure while focused removes the placeholder with the delete command', () => withEditingCommands(async (calls) => {
  const t = bremUp({ uploadImage: async () => { throw new Error('boom'); } });
  t.ta.focus();
  t.ta.setSelectionRange(6, 6);
  dropOn(t.ta, [upFile()]);
  await tick(20);
  assert.equal(t.ta.value, 'hello world');
  assert.equal(t.md(), 'hello world');
  assert.equal(calls[calls.length - 1].cmd, 'delete');
  assert.equal(calls[calls.length - 1].selected, '![Uploading pic.png…]()');
  t.ed.destroy();
}));

test('BREM upload: when the textarea is not focused the swap writes directly and never steals focus', () => withEditingCommands(async (calls) => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  t.ta.focus();
  dropOn(t.ta, [upFile()]);
  const before = calls.length;
  t.ta.blur();
  g.release(); await tick(20);
  assert.equal(calls.length, before, 'no editing command while unfocused');
  assert.equal(t.ta.value, 'hello ![pic](https://cdn.example.com/pic.png)world');
  assert.notEqual(document.activeElement, t.ta);
  t.ed.destroy();
}));

test('BREM upload: the user\'s selection survives a focused insertText swap', () => withEditingCommands(async () => {
  const g = gate();
  const t = bremUp({ uploadImage: async () => { await g.p; return 'https://cdn.example.com/pic.png'; } });
  t.ta.focus();
  dropOn(t.ta, [upFile()]);
  const start = t.ta.value.indexOf('world');
  t.ta.setSelectionRange(start, start + 5);
  g.release(); await tick(20);
  assert.equal(t.ta.value.slice(t.ta.selectionStart, t.ta.selectionEnd), 'world');
  t.ed.destroy();
}));

// ── BREW: Cmd+Z / Redo for an upload (the browser can't see our DOM writes) ──
const history = (el, inputType) => { const e = new window.Event('beforeinput', { bubbles: true, cancelable: true }); e.inputType = inputType; el.dispatchEvent(e); return e; };
const brewSnapshot = (t) => t.ed.getJSON().blocks.map((b) => b.type + ':' + (b.data.html ?? b.data.src ?? ''));

test('BREW upload undo: Undo removes the image and restores the split paragraph; Redo brings it back', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const original = brewSnapshot(t);
  dropOn(t.surface, [upFile()]);
  await tick(20);
  const withImage = brewSnapshot(t);
  assert.deepEqual(t.types(), ['paragraph', 'image', 'paragraph']);

  const undo = history(t.surface, 'historyUndo');
  assert.ok(undo.defaultPrevented, 'handled by the editor');
  assert.deepEqual(brewSnapshot(t), original);
  assert.equal(t.surface.querySelector('[data-bre-upload]'), null);

  const redo = history(t.surface, 'historyRedo');
  assert.ok(redo.defaultPrevented);
  assert.deepEqual(brewSnapshot(t), withImage);
  t.ed.destroy();
});

test('BREW upload undo: once the user types, Undo is left to the browser', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  dropOn(t.surface, [upFile()]);
  await tick(20);
  ev(t.surface.querySelector('p'), 'input'); // the user typed something
  assert.equal(history(t.surface, 'historyUndo').defaultPrevented, false);
  t.ed.destroy();
});

test('BREW upload undo: failed and overlapping uploads leave no editor-handled undo entry', async () => {
  const failed = brewUp({ uploadImage: async () => { throw new Error('boom'); } });
  dropOn(failed.surface, [upFile()]);
  await tick(20);
  assert.equal(history(failed.surface, 'historyUndo').defaultPrevented, false);
  failed.ed.destroy();

  const gates = [gate(), gate()]; let n = 0;
  const two = brewUp({ uploadImage: async () => { const i = n++; await gates[i].p; return 'https://cdn.example.com/' + i + '.png'; } });
  dropOn(two.surface, [upFile('a.png')]);
  dropOn(two.surface, [upFile('b.png')]);
  gates[0].release(); gates[1].release(); await tick(30);
  assert.equal(history(two.surface, 'historyUndo').defaultPrevented, false, 'overlapping uploads: no stale snapshots');
  assert.equal(two.surface.querySelector('[data-bre-upload]'), null);
  two.ed.destroy();
});

test('BREW upload undo: a new document drops the entries; later Undo is the browser\'s', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  dropOn(t.surface, [upFile()]);
  await tick(20);
  t.ed.setJSON({ id: 'd', version: 1, created: 1, updated: 1, blocks: [{ id: 'q', type: 'paragraph', data: { html: 'new' } }] });
  assert.equal(history(t.surface, 'historyUndo').defaultPrevented, false);
  assert.deepEqual(brewSnapshot(t), ['paragraph:new']);
  t.ed.destroy();
});

test('BREW upload undo: a second upload after the first can be undone on its own', async () => {
  const t = brewUp({ uploadImage: async (f) => 'https://cdn.example.com/' + f.name });
  dropOn(t.surface, [upFile('one.png')]);
  await tick(20);
  const afterOne = brewSnapshot(t);
  const last = t.surface.querySelector('p:last-of-type');
  const r = document.createRange(); r.selectNodeContents(last); r.collapse(false);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  dropOn(t.surface, [upFile('two.png')]);
  await tick(20);
  assert.equal(t.types().filter((x) => x === 'image').length, 2);
  assert.ok(history(t.surface, 'historyUndo').defaultPrevented);
  assert.deepEqual(brewSnapshot(t), afterOne);
  t.ed.destroy();
});

test('BREW upload undo: Ctrl/Cmd+Z and Shift+Z (keydown) work even with no native history', async () => {
  const t = brewUp({ uploadImage: async () => 'https://cdn.example.com/pic.png' });
  const original = brewSnapshot(t);
  dropOn(t.surface, [upFile()]);
  await tick(20);
  const withImage = brewSnapshot(t);
  const undo = ev(t.surface, 'keydown', { key: 'z', ctrlKey: true });
  assert.ok(undo.defaultPrevented);
  assert.deepEqual(brewSnapshot(t), original);
  const redo = ev(t.surface, 'keydown', { key: 'z', metaKey: true, shiftKey: true });
  assert.ok(redo.defaultPrevented);
  assert.deepEqual(brewSnapshot(t), withImage);
  // nothing left to undo: the keystroke is not intercepted
  ev(t.surface, 'keydown', { key: 'z', ctrlKey: true });
  assert.equal(ev(t.surface, 'keydown', { key: 'z', ctrlKey: true }).defaultPrevented, false);
  t.ed.destroy();
});

// ── BREW: the link dialog is laid out like the formula dialog ───────────────
function stubLinkLayout(host) {
  host.querySelector('.bre-editor').getBoundingClientRect = () => ({ top: 100, bottom: 900, left: 50, right: 850, width: 800, height: 800 });
  const block = host.querySelector('.bre-brew-surface p');
  block.getBoundingClientRect = () => ({ top: 160, bottom: 200, left: 50, right: 850, width: 800, height: 40 });
  return block;
}

test('BREW: editing an existing link opens a dialog just below its line, spanning the block width', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'see <a href="https://example.com/">this link</a> now' } }]));
  stubLinkLayout(host);
  const a = host.querySelector('.bre-brew-surface a');
  a.getBoundingClientRect = () => ({ top: 170, bottom: 190, left: 300, right: 360, width: 60, height: 20 });
  ev(a, 'click');
  const dlg = host.querySelector('.bre-brew-link-dialog');
  assert.ok(dlg, 'link dialog opened');
  assert.equal(dlg.style.width, '800px', 'block width, not the link width');
  assert.equal(dlg.style.top, '106px', 'just below the line: block bottom 200 - root top 100 + 6');
  assert.equal(dlg.style.left, '0px');
  ed.destroy();
});

test('BREW: adding a link from the toolbar opens the same full-width dialog under the current line', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'select this text please' } }]));
  stubLinkLayout(host);
  const text = host.querySelector('.bre-brew-surface p').firstChild;
  const r = document.createRange(); r.setStart(text, 7); r.setEnd(text, 11);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  ev(host.querySelector('button[aria-label="Insert link"]'), 'mousedown');
  const dlg = host.querySelector('.bre-brew-link-dialog');
  assert.ok(dlg, 'link dialog opened');
  assert.equal(dlg.style.width, '800px');
  assert.equal(dlg.style.top, '106px');
  assert.equal(dlg.querySelector('input').value, 'this', 'selected text prefilled');
  ed.destroy();
});

test('setHTML(getHTML()) keeps formulas, embedded video and columns in every mode', async () => {
  const { loadKaTeX } = await import('../src/utils/katex-lazy.js');
  await loadKaTeX();
  const src = doc([
    { id: 'f1', type: 'formula', data: { latex: 'E=mc^2', displayMode: true } },
    { id: 'f2', type: 'formula', data: { latex: 'a<b', displayMode: false } },
    { id: 'v', type: 'video', data: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', caption: 'clip' } },
    { id: 'c', type: 'columns', data: { columns: [
      [{ id: 'l', type: 'paragraph', data: { html: 'LEFT' } }],
      [{ id: 'r', type: 'paragraph', data: { html: 'RIGHT <span data-bre-type="formula" data-bre-latex="x">$x$</span>' } }],
    ] } },
    { id: 'img', type: 'image', data: { src: 'https://example.com/a.png', alt: 'a', caption: '' } },
  ]);
  for (const mode of ['BRE', 'BREW', 'BREM']) {
    const a = createEditor(mount(), { mode });
    a.setJSON(src);
    const html = a.getHTML();
    assert.doesNotMatch(html, /<p>\s*<\/p>/, `${mode}: no empty <p> pairs`);
    const b = createEditor(mount(), { mode: 'BRE' });
    b.setHTML(html);
    const blocks = b.getJSON().blocks;
    const types = blocks.map((x) => x.type);
    const f = blocks.filter((x) => x.type === 'formula');
    assert.deepEqual(f.map((x) => [x.data.latex, x.data.displayMode]), [['E=mc^2', true], ['a<b', false]], `${mode}: formulas`);
    const v = blocks.find((x) => x.type === 'video');
    assert.ok(v, `${mode}: video kept (${types})`);
    assert.match(v.data.src, /dQw4w9WgXcQ/);
    if (mode === 'BRE') { // BREW and BREM flatten columns on load, by design
      const c = blocks.find((x) => x.type === 'columns');
      assert.ok(c, `${mode}: columns kept (${types})`);
      assert.equal(c.data.columns.length, 2);
      assert.equal(c.data.columns[0][0].data.html, 'LEFT');
      assert.match(c.data.columns[1][0].data.html, /data-bre-latex="x"/);
    }
    assert.ok(types.includes('image'), `${mode}: image kept`);
    a.destroy(); b.destroy();
  }
});

test('setHTML: hostile data-bre-video-src and formula attributes are neutralised', () => {
  const b = createEditor(mount(), { mode: 'BRE' });
  b.setHTML('<figure data-bre-video-src="javascript:alert(1)"></figure><div data-bre-type="formula" data-bre-latex="x" onclick="alert(1)" style="color:red"><img src=x onerror=alert(1)></div>');
  const blocks = b.getJSON().blocks;
  assert.ok(!blocks.some((x) => x.type === 'video'));
  assert.deepEqual(blocks.map((x) => x.type), ['formula']);
  assert.doesNotMatch(b.getHTML(), /onclick|onerror|javascript:/);
  b.destroy();
});

test('getJSON(): repeat calls return the same object in BREW and BREM until something changes', () => {
  for (const mode of ['BREW', 'BREM']) {
    const ed = createEditor(mount(), { mode });
    ed.setJSON(FIXTURE);
    const a = ed.getJSON();
    assert.equal(ed.getJSON(), a, `${mode}: same object`);
    if (mode === 'BREM') {
      const blocks = ed.getJSON({ as: 'blocks' });
      assert.notEqual(blocks, a);
      assert.equal(ed.getJSON().blocks[0].type, 'markdown', 'as:blocks does not mutate the cached doc');
    }
    ed.setHTML('<p>changed</p>');
    assert.notEqual(ed.getJSON(), a, `${mode}: new object after a change`);
    ed.destroy();
  }
});

test('BREW: Markdown typing shortcuts', () => {
  const cases = [['# ', 'heading'], ['## ', 'heading'], ['- ', 'bulleted_list'], ['1. ', 'numbered_list'], ['> ', 'quote'], ['```', 'code'], ['---', 'divider']];
  for (const [typed, type] of cases) {
    const host = mount();
    const ed = createEditor(host, { mode: 'BREW' });
    ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: '' } }]));
    const surface = host.querySelector('.bre-brew-surface');
    surface.focus();
    const p = surface.querySelector('p');
    p.replaceChildren(document.createTextNode(typed.replace(/ $/, '\u00a0')));
    const r = document.createRange(); r.setStart(p.firstChild, typed.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const ev = new window.Event('input', { bubbles: true });
    ev.inputType = 'insertText';
    p.dispatchEvent(ev);
    const blocks = ed.getJSON().blocks;
    assert.equal(blocks[0].type, type, typed);
    if (type === 'heading') assert.equal(blocks[0].data.level, typed.trim().length);
    assert.doesNotMatch(JSON.stringify(blocks[0].data), /#|```|---|&gt;/, 'trigger text removed: ' + typed);
    ed.destroy();
  }
});

// ── 0.6.2 review regressions ──────────────────────────────────────────────────

test('formulas with ]> --> or </style in the LaTeX survive JSON and HTML round-trips in every mode', async () => {
  const { loadKaTeX } = await import('../src/utils/katex-lazy.js');
  await loadKaTeX();
  const tricky = ['a[i]>b', 'x-->y', 'a]]>b', '\\text{</style>}', '50\\%', 'p<q'];
  const src = doc(tricky.map((latex, i) => ({ id: 'f' + i, type: 'formula', data: { latex, displayMode: i % 2 === 0 } })));
  for (const mode of ['BRE', 'BREW', 'BREM']) {
    const a = createEditor(mount(), { mode });
    a.setJSON(src);
    if (mode !== 'BREM') {
      assert.deepEqual(a.getJSON().blocks.map((b) => b.data.latex), tricky, `${mode}: setJSON keeps the LaTeX`);
    }
    const b = createEditor(mount(), { mode: 'BRE' });
    b.setHTML(a.getHTML());
    const got = b.getJSON().blocks;
    assert.deepEqual(got.map((x) => x.type), tricky.map(() => 'formula'), `${mode}: all come back as formulas`);
    assert.deepEqual(got.map((x) => x.data.latex), tricky, `${mode}: LaTeX intact`);
    a.destroy(); b.destroy();
  }
});

test('setHTML: formula attributes on other elements, and stray content in .bre-columns, are not lost', () => {
  const b = createEditor(mount(), { mode: 'BRE' });
  b.setHTML('<ul><li data-bre-type="formula" data-bre-latex="x">item</li><li>two</li></ul>'
    + '<p data-bre-type="formula" data-bre-latex="y">real paragraph</p>');
  assert.deepEqual(b.getJSON().blocks.map((x) => [x.type, x.data.html]),
    [['bulleted_list', 'item'], ['bulleted_list', 'two'], ['paragraph', 'real paragraph']]);
  b.setHTML('<div class="bre-columns"><p>STRAY</p><div class="bre-column"><p>L</p></div><div class="bre-column"><p>R</p></div>tail</div>');
  const text = JSON.stringify(b.getJSON().blocks);
  for (const s of ['STRAY', 'L', 'R', 'tail']) assert.match(text, new RegExp(s), s + ' kept');
  b.setHTML('<figure data-bre-video-src="mailto:a@b.c"></figure><figure data-bre-video-src="//evil.example/x"></figure>');
  assert.ok(!b.getJSON().blocks.some((x) => x.type === 'video'), 'video import is http(s) only');
  b.destroy();
});

// ── Review round 3: hang, BREW code/shortcuts, links, legacy formulas ─────────

test('Markdown: a "|" line that is not a table does not hang (all modes)', async () => {
  const { markdownToBlocks, parseMarkdown: pm } = await import('../src/utils/markdown.js');
  for (const md of ['|a', '| total | count', 'x\n|a|b|\n', '|a|\n|b|\n', 'text\n| not a table']) {
    const blocks = markdownToBlocks(md);
    assert.ok(blocks.length > 0, JSON.stringify(md));
    assert.match(pm(md), /<p>/);
  }
  for (const mode of ['BRE', 'BREW', 'BREM']) {
    const ed = createEditor(mount(), { mode });
    ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: '| total | count' } }]));
    assert.match(ed.getHTML(), /total/);
    ed.destroy();
  }
});

test('formulas stored by 0.6.1 and earlier with ]> in data-bre-latex load in every mode', async () => {
  const { loadKaTeX } = await import('../src/utils/katex-lazy.js');
  await loadKaTeX();
  const legacy = doc([{ id: 'p', type: 'paragraph', data: { html: 'see <span data-bre-type="formula" data-bre-latex="a[i]&gt;b" data-bre-display="false">$a[i]&gt;b$</span> here' } }]);
  for (const mode of ['BRE', 'BREW', 'BREM']) {
    const ed = createEditor(mount(), { mode });
    ed.setJSON(legacy);
    // The source must survive in getJSON's stored html (not just the span's $…$ text).
    const jb = ed.getJSON({ as: 'blocks' }).blocks.find((x) => /see/.test(x.data.html || ''));
    const js = jb && new DOMParser().parseFromString(jb.data.html, 'text/html').querySelector('[data-bre-type="formula"]');
    const { readLatex: rl } = await import('../src/utils/sanitize.js');
    assert.equal(js && rl(js), 'a[i]>b', `${mode}: LaTeX kept in getJSON`);
    const b = createEditor(mount(), { mode: 'BRE' });
    b.setHTML(ed.getHTML());
    const p = b.getJSON().blocks.find((x) => /see/.test(x.data.html || ''));
    assert.ok(p, `${mode}: paragraph kept`);
    const span = new DOMParser().parseFromString(p.data.html, 'text/html').querySelector('[data-bre-type="formula"]');
    assert.ok(span, `${mode}: formula span kept`);
    const { readLatex } = await import('../src/utils/sanitize.js');
    assert.equal(readLatex(span), 'a[i]>b', `${mode}: source intact after HTML round-trip`);
    ed.destroy(); b.destroy();
  }
});

test('formula sources containing a literal %3C or %25 are not rewritten', () => {
  const tricky = ['50\\%25', '\\href{x%3Cb%3E}{y}', 'a%3Eb'];
  for (const mode of ['BRE', 'BREW']) {
    const a = createEditor(mount(), { mode });
    a.setJSON(doc(tricky.map((latex, i) => ({ id: 'f' + i, type: 'formula', data: { latex, displayMode: true } }))));
    const b = createEditor(mount(), { mode: 'BRE' });
    b.setHTML(a.getHTML());
    assert.deepEqual(b.getJSON().blocks.map((x) => x.data.latex), tricky, mode);
    a.destroy(); b.destroy();
  }
});

test('HTML import: inline-only formula paragraph stays a paragraph; empty data-bre-latex keeps text', () => {
  const a = createEditor(mount(), { mode: 'BRE' });
  a.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: '<span data-bre-type="formula" data-bre-latex="x" data-bre-display="false">$x$</span>' } }]));
  const b = createEditor(mount(), { mode: 'BRE' });
  b.setHTML(a.getHTML());
  assert.equal(b.getJSON().blocks[0].type, 'paragraph');
  b.setHTML('<div data-bre-type="formula" data-bre-latex="">text</div>');
  assert.equal(b.getJSON().blocks[0].type, 'paragraph');
  assert.match(b.getJSON().blocks[0].data.html, /text/);
  a.destroy(); b.destroy();
});

test('BREM getHTML: media with surrounding text emits no empty <p></p>', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: '![a](https://e.com/a.png) after\n\nbefore ![b](https://e.com/b.png) ![c](https://e.com/c.png)' } }]));
  const html = ed.getHTML();
  assert.doesNotMatch(html, /<p>\s*<\/p>/);
  assert.equal((html.match(/<figure/g) || []).length, 3);
  assert.match(html, /<p>after<\/p>/);
  ed.destroy();
});

function brewTypeShortcut(ed, host, typed, props = {}) {
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: '' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  surface.focus();
  const p = surface.querySelector('p');
  p.replaceChildren(document.createTextNode(typed));
  const r = document.createRange(); r.setStart(p.firstChild, typed.length); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const ev = new window.Event('input', { bubbles: true });
  Object.assign(ev, { inputType: 'insertText' }, props);
  p.dispatchEvent(ev);
  return ed.getJSON().blocks[0];
}

test('BREW Markdown shortcuts: not while composing, not on paste, not "12. ", not when disabled', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  assert.equal(brewTypeShortcut(ed, host, '# ', { isComposing: true }).type, 'paragraph');
  const twelve = brewTypeShortcut(ed, host, '12. ');
  assert.equal(twelve.type, 'paragraph');
  assert.match(twelve.data.html, /12\./, 'number kept');
  assert.equal(brewTypeShortcut(ed, host, '1) ').type, 'numbered_list');
  // Paste of "---" through the editor's own plain-text path.
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'x' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  const p = surface.querySelector('p');
  p.replaceChildren();
  const r = document.createRange(); r.setStart(p, 0); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const pe = new window.Event('paste', { bubbles: true, cancelable: true });
  pe.clipboardData = { getData: (t) => (t === 'text/plain' ? '---' : ''), files: [], items: [], types: ['text/plain'] };
  p.dispatchEvent(pe);
  assert.ok(!ed.getJSON().blocks.some((b) => b.type === 'divider'), 'pasted --- stays text');
  ed.destroy();
  const host2 = mount();
  const off = createEditor(host2, { mode: 'BREW', markdownShortcuts: false });
  assert.equal(brewTypeShortcut(off, host2, '# ').type, 'paragraph');
  off.destroy();
});

test('BREW code: <br> inside <pre> reads as a newline; multi-line Tab keeps lines; Esc+Shift+Tab leaves', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'x', language: '' } }]));
  const code = host.querySelector('pre code');
  // What Chrome leaves after Enter / multi-line insertText inside <pre>.
  code.replaceChildren('one', document.createElement('br'), 'two', document.createElement('br'), 'three');
  assert.equal(ed.getJSON().blocks[0].data.code, 'one\ntwo\nthree');
  host.querySelector('.bre-brew-surface').focus();
  const r = document.createRange(); r.selectNodeContents(code);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const tab = (props) => { const e = new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...props }); code.dispatchEvent(e); return e; };
  assert.equal(tab().defaultPrevented, true);
  assert.equal(ed.getJSON().blocks[0].data.code, '  one\n  two\n  three');
  code.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  code.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }));
  assert.equal(tab({ shiftKey: true }).defaultPrevented, false, 'Shift+Tab after Escape leaves');
  assert.equal(ed.getJSON().blocks[0].data.code, '  one\n  two\n  three');
  ed.destroy();
});

// ── Review round 4: BREW lists, undo cleanup, perf paths, sanitizer hook ──────

test('BREW list and divider shortcuts make top-level blocks; text after the trigger is kept', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  for (const [typed, type] of [['- ', 'bulleted_list'], ['1. ', 'numbered_list']]) {
    ed.setJSON(doc([{ id: 'a', type: 'paragraph', data: { html: 'first' } }, { id: 'p', type: 'paragraph', data: { html: '' } }]));
    const surface = host.querySelector('.bre-brew-surface');
    surface.focus();
    const p = surface.querySelectorAll('p')[1];
    p.replaceChildren(document.createTextNode(typed.replace(/ $/, '\u00a0') + 'rest'));
    const r = document.createRange(); r.setStart(p.firstChild, typed.length); r.collapse(true);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText';
    p.dispatchEvent(ev);
    const blocks = ed.getJSON().blocks;
    assert.deepEqual(blocks.map((b) => b.type), ['paragraph', type], typed);
    assert.equal(blocks[1].data.html, 'rest', typed);
    assert.doesNotMatch(ed.getHTML(), /<p>\s*<[uo]l>/, 'no list nested in a paragraph');
    assert.ok(surface.querySelector(':scope > ul, :scope > ol'), 'list is a direct child of the surface');
  }
  ed.destroy();
});

test('BREW: an emptied document keeps its paragraph (native undo intact) and shows the placeholder on it', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'x' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  const p = surface.querySelector('p');
  assert.equal(p.hasAttribute('data-bre-empty'), false);
  for (const inputType of ['deleteContentBackward', 'historyUndo']) {
    p.replaceChildren(document.createElement('br'));
    const ev = new window.Event('input', { bubbles: true }); ev.inputType = inputType;
    p.dispatchEvent(ev);
    assert.equal(surface.childNodes.length, 1, inputType + ': paragraph kept');
    assert.ok(p.getAttribute('data-bre-empty'), inputType + ': placeholder shown');
    assert.equal(ed.isEmpty(), true);
  }
  p.replaceChildren('typed');
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = 'd';
  p.dispatchEvent(ev);
  assert.equal(p.hasAttribute('data-bre-empty'), false, 'placeholder goes away once there is text');
  ed.destroy();
});

test('BREW: a display-off formula block and an inline-only formula paragraph keep their types', () => {
  const ed = createEditor(mount(), { mode: 'BREW' });
  ed.setJSON(doc([
    { id: 'f', type: 'formula', data: { latex: 'x', displayMode: false } },
    { id: 'p', type: 'paragraph', data: { html: '<span data-bre-type="formula" data-bre-latex="y" data-bre-display="false">$y$</span>' } },
  ]));
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['formula', 'paragraph']);
  ed.setHTML('<p><span data-bre-type="formula" data-bre-latex="z" data-bre-display="false">$z$</span></p>');
  assert.equal(ed.getJSON().blocks[0].type, 'paragraph');
  ed.destroy();
});

test('BREW code: a trailing <br> placeholder is not an extra newline', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'x', language: '' } }]));
  const code = host.querySelector('pre code');
  code.replaceChildren('one', document.createElement('br'), document.createElement('br'));
  assert.equal(ed.getJSON().blocks[0].data.code, 'one\n');
  ed.destroy();
});

test('Code indent: large selections are one rewrite and one input; small BREW ones stay native', async () => {
  // BREW's native path is bounded by lines × block length (NATIVE_INDENT_BUDGET).
  const { execLog } = await import('./env.mjs');
  const lines = Array.from({ length: 300 }, (_, i) => 'line ' + i);
  for (const mode of ['BRE', 'BREW']) {
    const host = mount();
    const ed = createEditor(host, { mode });
    ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: lines.join('\n'), language: '' } }]));
    const field = mode === 'BRE' ? host.querySelector('[data-bre-field="code"]') : host.querySelector('pre code');
    (mode === 'BRE' ? field : host.querySelector('.bre-brew-surface')).focus();
    const r = document.createRange(); r.selectNodeContents(field);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    let inputs = 0;
    const count = () => inputs++;
    host.addEventListener('input', count);
    execLog.length = 0;
    field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    host.removeEventListener('input', count);
    assert.equal(ed.getJSON().blocks[0].data.code, lines.map((l) => '  ' + l).join('\n'), mode);
    assert.equal(inputs, 1, `${mode}: one input event`);
    assert.equal(execLog.filter(([c]) => c === 'insertText' || c === 'delete').length, 0, `${mode}: no per-line execCommand`);
    ed.destroy();
  }
  // Up to 20 lines in BREW: per-line native edits (browser undo keeps working).
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'a\nb\nc', language: '' } }]));
  const code = host.querySelector('pre code');
  host.querySelector('.bre-brew-surface').focus();
  const r = document.createRange(); r.selectNodeContents(code);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  execLog.length = 0;
  code.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(ed.getJSON().blocks[0].data.code, '  a\n  b\n  c');
  assert.equal(execLog.filter(([c]) => c === 'insertText').length, 3, 'one native insert per line');
  ed.destroy();
});

test('Sanitizer: legacy formula sources upgrade in every attribute form; look-alike text is untouched; no throw on lone surrogates', async () => {
  const { sanitizeHTML, readLatex, latexAttrs } = await import('../src/utils/sanitize.js');
  const read = (html) => {
    const el = new DOMParser().parseFromString(sanitizeHTML(html), 'text/html').querySelector('[data-bre-type="formula"]');
    return el && readLatex(el);
  };
  assert.equal(read('<span data-bre-type="formula" data-bre-latex="a]&gt;b">x</span>'), 'a]>b');
  assert.equal(read('<span data-bre-type="formula" DATA-BRE-LATEX="a]&gt;b">x</span>'), 'a]>b');
  assert.equal(read('<span data-bre-type="formula" data-bre-latex=a]&gt;b>x</span>'), 'a]>b');
  assert.equal(read('<span data-bre-type="formula" data-bre-latex="x--&gt">x</span>'), 'x-->');
  assert.equal(read('<span title="a>b" data-bre-type="formula" data-bre-latex="a]&gt;b">x</span>'), 'a]>b');
  const cap = sanitizeHTML('<figure data-bre-caption="use data-bre-latex=\'a>b\' ok"><img src="https://e.com/a.png"></figure>');
  assert.match(cap, /data-bre-caption="use data-bre-latex='a&gt;b' ok"/, 'caption text not rewritten');
  assert.doesNotThrow(() => sanitizeHTML('<span data-bre-latex="&#xD800;&lt;">x</span>'));
  assert.doesNotThrow(() => latexAttrs('a<\uD800'));
});

test('BREM: getHTML is cached per render and refreshed after a change', () => {
  const ed = createEditor(mount(), { mode: 'BREM' });
  ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: Array.from({ length: 2000 }, (_, i) => 'para ' + i).join('\n\n') } }]));
  const a = ed.getHTML();
  const frag = ed.getHTML();
  assert.equal(frag, a, 'repeat call returns the cached string');
  ed.setJSON(doc([{ id: 'm', type: 'markdown', data: { markdown: 'changed' } }]));
  assert.notEqual(ed.getHTML(), a);
  assert.match(ed.getHTML(), /changed/);
  ed.destroy();
});

test('Markdown: separator rows, image inside bold, and indented sole formulas', async () => {
  const { parseMarkdown: pm, markdownToBlocks: mb } = await import('../src/utils/markdown.js');
  const md = '| total | count\n| a-b | 3\n| c | 4';
  assert.doesNotMatch(pm(md), /<table/, 'a "-" in a data row is not a separator');
  assert.match(pm(md), /a-b/);
  assert.match(pm('| h |\n| :-- |\n| x |'), /<table/);
  const html = pm('**![a](https://e.com/a.png)** tail');
  assert.doesNotMatch(html, /<p>(\s|<strong><\/strong>)*<\/p>/, 'no empty paragraph');
  assert.doesNotMatch(html, /<strong>\s*<figure/, 'figure not inside <strong>');
  assert.match(html, /<p><strong> ?<\/strong> ?tail<\/p>|<p>(<strong><\/strong>)?\s*tail<\/p>/);
  assert.match(pm('  $x^2$'), /^<div data-bre-type="formula"/);
  assert.equal(mb('  $x^2$')[0].type, 'formula');
});

// ── Review round 5: BREW shortcuts next to lists / around formulas, code <br> ──

function brewTyped(host, ed, html, pIndex, typed) {
  ed.setHTML(html);
  const surface = host.querySelector('.bre-brew-surface');
  surface.focus();
  const p = surface.querySelectorAll(':scope > p')[pIndex];
  const t = document.createTextNode(typed.replace(/ $/, '\u00a0'));
  p.insertBefore(t, p.firstChild);
  const r = document.createRange(); r.setStart(t, typed.length); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = typed.slice(-1);
  p.dispatchEvent(ev);
  return surface;
}

test('BREW list/divider shortcuts next to a list leave the text as typed (no lossy conversion); headings still convert', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  const kinds = () => ed.getJSON().blocks.map((b) => b.type + ':' + (b.data.html ?? ''));
  // Chrome would merge a replaced range into the adjacent list and lose the text,
  // and a direct DOM conversion corrupts native undo: so these don't convert.
  brewTyped(host, ed, '<p>x</p><ul><li>b</li></ul>', 0, '- ');
  assert.deepEqual(kinds(), ['paragraph:- x', 'bulleted_list:b']);
  brewTyped(host, ed, '<ol><li>a</li></ol><p>x</p>', 0, '1. ');
  assert.deepEqual(kinds(), ['numbered_list:a', 'paragraph:1. x']);
  // A heading next to a list converts (formatBlock is clean there).
  brewTyped(host, ed, '<p>x</p><ul><li>b</li></ul>', 0, '# ');
  assert.deepEqual(kinds(), ['heading:x', 'bulleted_list:b']);
  // Away from lists, lists convert as usual.
  brewTyped(host, ed, '<p>first</p><p>x</p>', 1, '- ');
  assert.deepEqual(kinds(), ['paragraph:first', 'bulleted_list:x']);
  ed.destroy();
});

test('BREW shortcut in a paragraph with an inline formula does not fire; the formula stays intact', async () => {
  const { loadKaTeX } = await import('../src/utils/katex-lazy.js');
  await loadKaTeX();
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'see <span data-bre-type="formula" data-bre-latex="x^2" data-bre-display="false">$x^2$</span> here' } }]));
  await tick(20);
  const surface = host.querySelector('.bre-brew-surface');
  const p = surface.querySelector('p');
  const f0 = p.querySelector('[data-bre-type="formula"]');
  surface.focus(); // before placing the caret: focusing can reset the selection
  const t = document.createTextNode('## ');
  p.insertBefore(t, p.firstChild);
  const r = document.createRange(); r.setStart(t, 3); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = ' ';
  p.dispatchEvent(ev);
  assert.equal(surface.querySelector(':scope > h2'), null, 'not converted');
  assert.equal(p.querySelector('[data-bre-type="formula"]'), f0, 'formula element untouched');
  assert.equal(f0.getAttribute('contenteditable'), 'false');
  assert.ok(f0.querySelector('.katex'));
  const b = ed.getJSON().blocks[0];
  assert.equal(b.type, 'paragraph');
  assert.match(b.data.html, /^##(?:&nbsp;|\u00a0)see <span data-bre-type="formula"/);
  ed.destroy();
});

test('BREW code: Tab maps positions through <br> without rewriting them (trailing empty line kept)', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: 'x', language: '' } }]));
  const code = host.querySelector('pre code');
  // Chrome after "line1", Enter, Enter: two newlines + its trailing placeholder.
  code.replaceChildren('line1', document.createElement('br'), document.createElement('br'), document.createElement('br'));
  assert.equal(ed.getJSON().blocks[0].data.code, 'line1\n\n');
  host.querySelector('.bre-brew-surface').focus();
  const r = document.createRange(); r.setStart(code, 3); r.collapse(true); // before the placeholder <br>
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  code.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(ed.getJSON().blocks[0].data.code, 'line1\n\n  ');
  assert.ok(code.querySelectorAll('br').length >= 2, 'existing <br>s were not rewritten to text');
  ed.destroy();
});

test('readLatex falls back to the plain attribute when the encoded one is malformed', async () => {
  const { readLatex } = await import('../src/utils/sanitize.js');
  const el = document.createElement('span');
  el.setAttribute('data-bre-latex', 'x');
  el.setAttribute('data-bre-latex-enc', '%E0%A4%A');
  assert.equal(readLatex(el), 'x');
});

test('Markdown table-separator check stays linear on near-miss lines', async () => {
  const { parseMarkdown: pm } = await import('../src/utils/markdown.js');
  const line = '| a |\n|-' + ' '.repeat(100000) + 'x';
  const t0 = Date.now();
  pm(line);
  assert.ok(Date.now() - t0 < 2000, 'quadratic backtracking would take many seconds here');
  for (const sep of ['| --- | :--: |', '|---|', '| -- ', '|-|-|', '| --- |  ', '|:-:']) {
    assert.match(pm('| h | i |\n' + sep + '\n| a | b |'), /<table/, sep);
  }
});

// ── Review round 6: empty document output, placeholder copies, <div> lines, indent cap ──

test('BREW: an emptied document reads as empty (getHTML "" and no blocks); an empty heading does not', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'x' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  const p = surface.querySelector('p');
  p.replaceChildren(document.createElement('br'));
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'deleteContentBackward';
  p.dispatchEvent(ev);
  assert.equal(ed.getHTML(), '');
  assert.deepEqual(ed.getJSON().blocks, []);
  ed.setJSON(doc([{ id: 'h', type: 'heading', data: { level: 1, html: '' } }]));
  assert.equal(ed.getJSON().blocks[0].type, 'heading');
  ed.destroy();
});

test('BREW: a placeholder copied onto a new line by Enter is cleared', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: '' } }]));
  const surface = host.querySelector('.bre-brew-surface');
  const p1 = surface.querySelector('p') || surface.appendChild(document.createElement('p'));
  p1.setAttribute('data-bre-empty', 'x');
  const p2 = p1.cloneNode(true); // what Chrome does on Enter
  surface.appendChild(p2);
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertParagraph';
  p2.dispatchEvent(ev);
  assert.equal(surface.querySelectorAll('[data-bre-empty]').length, 0);
  ed.destroy();
});

test('BREW: shortcuts work on the bare <div> line Chrome creates after leaving a list', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setHTML('<p>a</p>');
  const surface = host.querySelector('.bre-brew-surface');
  const div = document.createElement('div');
  surface.appendChild(div);
  surface.focus();
  const t = document.createTextNode('# ');
  div.appendChild(t);
  const r = document.createRange(); r.setStart(t, 2); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = ' ';
  div.dispatchEvent(ev);
  assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), ['paragraph', 'heading']);
  ed.destroy();
});

test('BREW code: many short selected lines use the one-step rewrite (no per-line command)', async () => {
  const { execLog } = await import('./env.mjs');
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  const lines = Array.from({ length: 300 }, (_, i) => String(i % 10));
  ed.setJSON(doc([{ id: 'c', type: 'code', data: { code: lines.join('\n'), language: '' } }]));
  const code = host.querySelector('pre code');
  host.querySelector('.bre-brew-surface').focus();
  const r = document.createRange(); r.selectNodeContents(code);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  execLog.length = 0;
  code.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(execLog.filter(([c]) => c === 'insertText').length, 0);
  assert.equal(ed.getJSON().blocks[0].data.code, lines.map((l) => '  ' + l).join('\n'));
  ed.destroy();
});

// ── Pre-release review: neighbours, undo seed, loaded empty paragraph, parser ──

test('BREW list/divider shortcuts leave the block below untouched', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  for (const [trig, type] of [['- ', 'bulleted_list'], ['1. ', 'numbered_list'], ['---', 'divider']]) {
    for (const [below, belowType] of [['<h2>Head</h2>', 'heading'], ['<pre><code>x = 1\ny = 2</code></pre>', 'code'], ['<blockquote>q</blockquote>', 'quote']]) {
      const surface = brewTyped(host, ed, '<p>intro</p><p>x</p>' + below, 1, trig);
      if (trig === '---') continue; // "---x" isn't a trigger; covered below
      const types = ed.getJSON().blocks.map((b) => b.type);
      assert.deepEqual(types, ['paragraph', type, belowType], trig + below);
      assert.ok(surface.querySelector(':scope > ul, :scope > ol'));
    }
  }
  ed.setJSON(doc([
    { id: 'a', type: 'paragraph', data: { html: 'intro' } },
    { id: 'b', type: 'paragraph', data: { html: '' } },
    { id: 'c', type: 'heading', data: { level: 2, html: 'Head' } },
  ]));
  const p = host.querySelectorAll('.bre-brew-surface > p')[1];
  p.replaceChildren('---');
  const r = document.createRange(); r.setStart(p.firstChild, 3); r.collapse(true);
  const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = '-';
  p.dispatchEvent(ev);
  const types = ed.getJSON().blocks.map((b) => b.type);
  assert.equal(types[1], 'divider');
  assert.equal(types[types.length - 1], 'heading');
  ed.destroy();
});

test('BREW: focusing an empty editor gives the caret a paragraph; the document still reads as empty', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.focus();
  const surface = host.querySelector('.bre-brew-surface');
  assert.equal(surface.innerHTML.replace(/ data-bre-[a-z-]+="[^"]*"/g, ''), '<p><br></p>');
  assert.equal(ed.getHTML(), '');
  assert.deepEqual(ed.getJSON().blocks, []);
  ed.destroy();
  const ro = mount();
  const ed2 = createEditor(ro, { mode: 'BREW', readOnly: true });
  ed2.focus();
  assert.equal(ro.querySelector('.bre-brew-surface').childNodes.length, 0, 'read-only stays empty');
  ed2.destroy();
});

test('BREW: a loaded empty paragraph keeps its block and id until the user edits', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.setJSON(doc([{ id: 'keep', type: 'paragraph', data: { html: '' } }]));
  assert.deepEqual(ed.getJSON().blocks.map((b) => [b.id, b.type]), [['keep', 'paragraph']]);
  const p = host.querySelector('.bre-brew-surface > p');
  const fire = () => { const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'deleteContentBackward'; p.dispatchEvent(ev); };
  p.replaceChildren('a'); fire();
  assert.equal(ed.getJSON().blocks[0].data.html, 'a');
  p.replaceChildren(document.createElement('br')); fire();
  assert.deepEqual(ed.getJSON().blocks, [], 'emptied by the user');
  assert.equal(ed.getHTML(), '');
  ed.destroy();
});

test('Markdown: runs of unclosed delimiters parse in linear time, with unchanged results', () => {
  const t0 = Date.now();
  for (const s of ['[a]('.repeat(40000), '['.repeat(60000), '['.repeat(60000) + ']', '['.repeat(60000) + '](', '[a](" '.repeat(30000), '!['.repeat(40000),
    'x' + '_a '.repeat(50000), '<u>'.repeat(50000), '[a](' + ' '.repeat(60000) + 'y z)', 'x' + '_'.repeat(40001)]) parseMarkdown(s);
  assert.ok(Date.now() - t0 < 4000, 'took ' + (Date.now() - t0) + ' ms');
  assert.match(parseMarkdown('[a]("x [b](https://e.com) c'), /<a href="https:\/\/e\.com"[^>]*>b<\/a>/);
  assert.match(parseMarkdown('[x [y](https://e.com) [z](https://f.com "t)")'), /href="https:\/\/e\.com"[\s\S]*href="https:\/\/f\.com"/);
  assert.match(parseMarkdown('[x](  https://e.com   "a b"  )'), /<a href="https:\/\/e\.com"/);
  assert.match(parseMarkdown('_a *b <u>c</u>* d_'), /<em>a <em>b <u>c<\/u><\/em> d<\/em>/);
});

test('HTML import: upper-case formula attributes are read', () => {
  const ed = createEditor(mount(), { mode: 'BRE' });
  ed.setHTML('<p>a <SPAN DATA-BRE-TYPE="formula" DATA-BRE-LATEX="x^2"><span class="katex">r</span></SPAN> b</p>');
  const html = ed.getJSON().blocks[0].data.html;
  assert.match(html, /\$x\^2\$/);
  assert.doesNotMatch(html, /katex/);
  ed.destroy();
});

test('BREW: Backspace keeps the lone empty paragraph, and still works when there is something to delete', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  const surface = host.querySelector('.bre-brew-surface');
  const blocked = () => {
    const ev = new window.Event('beforeinput', { bubbles: true, cancelable: true }); ev.inputType = 'deleteContentBackward';
    return !surface.firstChild.dispatchEvent(ev);
  };
  ed.focus();
  assert.equal(blocked(), true, 'focused empty editor');
  ed.setJSON(doc([{ id: 'k', type: 'paragraph', data: { html: '' } }]));
  assert.equal(blocked(), true, 'loaded empty paragraph');
  surface.firstChild.replaceChildren('a');
  assert.equal(blocked(), false, 'text');
  ed.setJSON(doc([{ id: 'a', type: 'paragraph', data: { html: '' } }, { id: 'b', type: 'paragraph', data: { html: '' } }]));
  assert.equal(blocked(), false, 'two empty paragraphs');
  ed.setJSON(doc([{ id: 'h', type: 'heading', data: { level: 1, html: '' } }]));
  surface.focus();
  window.getSelection().collapse(surface.firstChild, 0);
  assert.equal(blocked(), true, 'empty heading');
  assert.equal(surface.firstChild.nodeName, 'P', 'becomes a paragraph');
  ed.setJSON(doc([{ id: 'k', type: 'quote', data: { html: '' } }]));
  surface.focus();
  window.getSelection().collapse(surface.firstChild, 0);
  assert.equal(blocked(), true, 'empty quote');
  assert.equal(surface.innerHTML.replace(/ data-bre-[a-z-]+="[^"]*"/g, ''), '<p><br></p>', 'quote becomes a plain paragraph');
  ed.setJSON(doc([{ id: 'k', type: 'code', data: { code: '', language: '' } }]));
  assert.equal(blocked(), true, 'empty code block');
  assert.equal(ed.getJSON().blocks[0].type, 'code', 'code block stays');
  for (const html of ['\u00a0', '<br><br>']) {
    ed.setJSON(doc([{ id: 'k', type: 'paragraph', data: { html: 'x' } }]));
    surface.firstChild.innerHTML = html;
    assert.equal(blocked(), false, 'spaces / soft break: ' + html);
  }
  ed.destroy();
});

test('BREW: the Code button on an empty paragraph puts the caret inside the code block', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  ed.focus();
  const btn = host.querySelector('button[data-brew-cmd="code"]');
  window.getSelection().collapse(host.querySelector('.bre-brew-surface > p'), 0); // jsdom's focus() moves it to the root
  btn.dispatchEvent(new window.Event('mousedown', { bubbles: true, cancelable: true }));
  const surface = host.querySelector('.bre-brew-surface');
  const code = surface.querySelector('pre code');
  if (code) {
    assert.ok(code.contains(window.getSelection().anchorNode));
    assert.equal(window.getSelection().anchorOffset, 0, 'caret before the placeholder line');
    assert.ok(code.querySelector('br'), 'a line to type on: Chrome types outside an empty <code>');
    assert.equal(ed.getJSON().blocks[0].data.code, '');
  } else assert.fail('no code block');
  ed.destroy();
});

test('Markdown tables: loose separator rows are accepted, data rows are not', () => {
  for (const sep of ['|---+---|', '| ---- | |', '| -- - | --- |', '| --- | :--: |']) {
    assert.match(parseMarkdown('| a | b |\n' + sep + '\n| 1 | 2 |'), /<table/, sep);
  }
  for (const row of ['| a-b | 3 |', '| + | - |', '| | |']) {
    assert.doesNotMatch(parseMarkdown('| a | b |\n' + row + '\n| 1 | 2 |'), /<table/, row);
  }
});

test('BREW heading/quote shortcuts convert a paragraph with soft breaks whole; a trigger after a break stays text', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  const fireAt = (p, node, trig) => {
    window.getSelection().collapse(node, trig.length);
    const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = ' ';
    p.dispatchEvent(ev);
  };
  const fresh = (...nodes) => {
    ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'x' } }]));
    const p = host.querySelector('.bre-brew-surface > p');
    p.replaceChildren(...nodes);
    return p;
  };
  const br = () => document.createElement('br');
  for (const [trig, type] of [['# ', 'heading'], ['> ', 'quote']]) {
    brewTyped(host, ed, '<p>line1<br>line2</p>', 0, trig);
    assert.deepEqual(ed.getJSON().blocks.map((b) => [b.type, b.data.html]), [[type, 'line1<br>line2']], trig);
    for (const rest of ['text', '']) {
      const p = fresh(trig + rest, br(), br());
      fireAt(p, p.firstChild, trig);
      assert.deepEqual(ed.getJSON().blocks.map((b) => b.type), [type], trig + rest + ' with trailing breaks');
      assert.equal(host.querySelector('.bre-brew-surface > p'), null);
    }
    const p = fresh(br(), trig);
    fireAt(p, p.lastChild, trig);
    assert.equal(ed.getJSON().blocks[0].type, 'paragraph', trig + 'after a soft break');
  }
  ed.destroy();
});

test('BREW: shortcuts on a bare <div> line go through a <p>; one with several breaks stays text', () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW' });
  for (const [breaks, type] of [[0, 'bulleted_list'], [2, 'paragraph']]) {
    ed.setJSON(doc([{ id: 'p', type: 'paragraph', data: { html: 'mid' } }]));
    const surface = host.querySelector('.bre-brew-surface');
    const d = document.createElement('div');
    d.append('- ');
    for (let i = 0; i < breaks; i++) d.append(document.createElement('br'));
    surface.append(d);
    surface.focus();
    window.getSelection().collapse(d.firstChild, 2);
    execLog.length = 0;
    const ev = new window.Event('input', { bubbles: true }); ev.inputType = 'insertText'; ev.data = ' ';
    d.dispatchEvent(ev);
    assert.equal(ed.getJSON().blocks[1].type, type);
    assert.equal(execLog.some(([c, v]) => c === 'formatBlock' && v === '<p>'), breaks === 0);
  }
  ed.destroy();
});

test('BREW: a failed upload in an empty editor puts the paragraph back', async () => {
  const host = mount();
  const ed = createEditor(host, { mode: 'BREW', uploadImage: async () => { throw new Error('no'); } });
  const surface = host.querySelector('.bre-brew-surface');
  ed.focus();
  window.getSelection().collapse(surface.firstChild, 0);
  const ev = new window.Event('paste', { bubbles: true, cancelable: true });
  const file = new File(['x'], 'a.png', { type: 'image/png' });
  ev.clipboardData = { getData: () => '', types: ['Files'], files: [file], items: [] };
  surface.firstChild.dispatchEvent(ev);
  await tick(50);
  assert.equal(surface.querySelector('[data-bre-upload]'), null);
  assert.equal(surface.children.length, 1);
  assert.equal(surface.firstChild.nodeName, 'P');
  assert.deepEqual(ed.getJSON().blocks, []);
  ed.destroy();
});
