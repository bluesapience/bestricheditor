// Shared jsdom bootstrap for tests. Import this FIRST in every test file.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
for (const k of [
  'window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'DocumentFragment', 'Event',
  'CustomEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  'DOMParser', 'Range', 'Selection', 'NodeFilter', 'HTMLTextAreaElement', 'KeyboardEvent', 'FocusEvent', 'File', 'DataTransfer',
]) {
  if (w[k] !== undefined) {
    try { Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true }); } catch { /* ignore */ }
  }
}
globalThis.window = w;
globalThis.document = w.document;
// jsdom lacks execCommand / scrollIntoView. execCommand emulates what Chrome
// does inside a contenteditable for the commands the editor uses — 'insertText',
// 'delete', 'insertHTML' and 'formatBlock' (edit at the selection, then fire
// `input`) — so tests exercise the path browsers take rather than only the
// code's fallbacks. Like Chrome, a call made while another execCommand's `input`
// is being dispatched is refused (returns false). Other commands are
// "unsupported". Calls are recorded in `execLog` for assertions.
export const execLog = [];
let execDepth = 0;
const EMULATED = new Set(['insertText', 'delete', 'insertHTML', 'formatBlock']);
w.document.execCommand = (cmd, _ui, value) => {
  execLog.push([cmd, value]);
  if (!EMULATED.has(cmd) || execDepth > 0) return false;
  const sel = w.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  const start = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
  const host = start && start.closest('[contenteditable="true"]');
  if (!host) return false;
  let target = start;
  if (cmd === 'delete') {
    if (r.collapsed) return false;
    r.deleteContents();
  } else if (cmd === 'insertText') {
    r.deleteContents();
    const t = w.document.createTextNode(String(value));
    r.insertNode(t);
    r.setStartAfter(t);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  } else if (cmd === 'insertHTML') {
    const tpl = w.document.createElement('template');
    tpl.innerHTML = String(value); // test-only emulation of the browser's own parse
    // Chrome: block markup over a paragraph's whole contents replaces the
    // paragraph; a range ending at host level after a paragraph is moved into the
    // next block, which is merged (here: demoted to a <p>).
    const p = r.startContainer;
    const blockMarkup = tpl.content.firstElementChild && /^(UL|OL|HR|H[1-6]|BLOCKQUOTE|PRE)$/.test(tpl.content.firstElementChild.nodeName);
    const after = r.endContainer === host && !r.collapsed ? host.childNodes[r.endOffset] : null;
    if (after && after.nodeType === 1) {
      const np = w.document.createElement('p');
      np.append(...after.childNodes);
      after.replaceWith(np);
    }
    if (blockMarkup && p.parentNode === host && p === r.endContainer && r.startOffset === 0 && r.endOffset === p.childNodes.length) {
      r.selectNode(p);
    }
    r.deleteContents();
    const lastNode = tpl.content.lastChild;
    r.insertNode(tpl.content);
    if (lastNode) {
      const end = w.document.createRange();
      end.selectNodeContents(lastNode.nodeType === 1 ? lastNode : lastNode.parentNode);
      end.collapse(false);
      sel.removeAllRanges();
      sel.addRange(end);
    }
    target = host;
  } else { // formatBlock: retag the host's top-level block that holds the caret
    const tag = String(value).replace(/[<>]/g, '').toLowerCase();
    let block = r.startContainer;
    while (block && block.parentNode !== host) block = block.parentNode;
    if (!block || block.nodeType !== 1 || !/^(p|div|h[1-6]|blockquote|pre)$/.test(tag)) return false;
    const nb = w.document.createElement(tag);
    const br = block.querySelector('br');
    if (r.collapsed && br && br.parentNode === block && (block.textContent || block.querySelectorAll('br').length > 1)) {
      // Chrome: at a caret only the line is converted, nested in the paragraph.
      while (block.firstChild !== br) nb.appendChild(block.firstChild);
      br.replaceWith(nb);
      if (!nb.firstChild) nb.appendChild(w.document.createElement('br'));
      sel.collapse(nb, 0);
    } else {
    while (block.firstChild) nb.appendChild(block.firstChild);
    if (!nb.firstChild) nb.appendChild(w.document.createElement('br'));
    block.replaceWith(nb);
    const c = w.document.createRange();
    c.setStart(nb, 0);
    sel.removeAllRanges();
    sel.addRange(c);
    }
    target = nb;
  }
  host.normalize(); // browsers keep typed text in one node; live ranges follow
  const ev = new w.Event('input', { bubbles: true });
  ev.inputType = cmd === 'insertText' ? 'insertText' : cmd === 'delete' ? 'deleteContentBackward'
    : cmd === 'insertHTML' ? 'insertFromPaste' : 'formatBlock';
  ev.data = cmd === 'insertText' ? String(value) : null;
  execDepth++;
  try { (target.isConnected ? target : host).dispatchEvent(ev); } finally { execDepth--; }
  return true;
};
w.Element.prototype.scrollIntoView = function () {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

export function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return host;
}
