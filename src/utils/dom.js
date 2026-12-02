/**
 * DOM helpers for Best Rich Editor.
 */
import { sanitizeHTML } from './sanitize.js';

/**
 * Create a DOM element with attributes and children.
 * Handles class, data-* attributes, boolean attributes (disabled, checked, etc.)
 */
export function elt(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, value);
    }
  }
  for (const child of children) {
    if (child == null) continue;
    if (typeof child === 'string') {
      el.appendChild(document.createTextNode(child));
    } else if (child instanceof Node) {
      el.appendChild(child);
    }
  }
  return el;
}

/**
 * Escape HTML entities to prevent XSS.
 */
export function escapeHTML(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Populate an inline-content element from block data.
 * Plain text takes the textContent fast path (no parsing, no sanitizing);
 * markup goes through DOMPurify.
 */
export function setInlineContent(el, data) {
  if (data && typeof data.html === 'string') {
    const html = data.html;
    if (html.indexOf('<') === -1 && html.indexOf('&') === -1) {
      el.textContent = html;
    } else {
      el.innerHTML = sanitizeHTML(html);
    }
  } else if (data && typeof data.text === 'string') {
    el.textContent = data.text;
  }
}

/**
 * Return the closest ancestor element (or self) with data-bre-block-id.
 */
export function closestBlock(el) {
  let node = el;
  while (node && node !== document) {
    if (node.hasAttribute && node.hasAttribute('data-bre-block-id')) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * Get the character offset of the cursor within a contenteditable element.
 */
export function getCursorOffset(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  const preCaretRange = range.cloneRange();
  preCaretRange.selectNodeContents(el);
  preCaretRange.setEnd(range.endContainer, range.endOffset);
  return preCaretRange.toString().length;
}

/**
 * Set the cursor to a specific character offset within a contenteditable element.
 */
export function setCursorOffset(el, offset) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  let remaining = offset;
  let node = walker.nextNode();

  // Handle empty element
  if (!node) {
    const range = document.createRange();
    range.setStart(el, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return;
  }

  while (node) {
    const len = node.textContent.length;
    if (remaining <= len) {
      const range = document.createRange();
      range.setStart(node, remaining);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    remaining -= len;
    node = walker.nextNode();
  }

  // If offset is beyond content, place at end
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Returns true if the cursor is at offset 0 in the element.
 */
export function isCursorAtStart(el) {
  return getCursorOffset(el) === 0;
}

/**
 * Returns true if the cursor is at the end of the element's text content.
 */
export function isCursorAtEnd(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const offset = getCursorOffset(el);
  return offset === el.textContent.length;
}

/**
 * True when the caret sits at the very start / end of `el`'s content (no text
 * before/after it). With no selection inside `el` it returns true — callers use
 * this to decide whether an arrow key should leave the element.
 */
export function caretAtEdge(el, edge) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return true;
  const r = sel.getRangeAt(0);
  const probe = document.createRange();
  probe.selectNodeContents(el);
  if (edge === 'end') probe.setStart(r.endContainer, r.endOffset);
  else probe.setEnd(r.startContainer, r.startOffset);
  return probe.toString().length === 0;
}

/** Keys that are only modifiers (pressed alone before a shortcut such as Shift+Tab). */
export const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

// ── Code fields: text with <br> line breaks ─────────────────────────────────
// Chrome stores a newline typed into a <pre> as <br>, and keeps one extra <br>
// at the very end as a placeholder after a trailing newline. Code positions
// below count every <br> as one "\n" except that final placeholder, and the
// live DOM is never rewritten just to normalise it (that would break the
// browser's undo history).

/** Ordered text/<br> pieces of a code element, minus the trailing placeholder <br>. */
function codeSegments(el) {
  const segs = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) segs.push({ n, len: n.nodeValue.length });
    else if (n.nodeName === 'BR') segs.push({ n, len: 1, br: true });
  }
  const tail = segs.length && segs[segs.length - 1].br ? segs.pop() : null;
  return { segs, tail };
}

/** The code text of `el`, reading <br> as "\n" (the same rule BREW's model uses). */
export function codeTextOf(el) {
  let t = '';
  for (const s of codeSegments(el).segs) t += s.br ? '\n' : s.n.nodeValue;
  return t;
}

function before(node) {
  return [node.parentNode, Array.prototype.indexOf.call(node.parentNode.childNodes, node)];
}

/** DOM point for code offset `target`. */
function pointAt(el, target, cs) {
  let pos = 0;
  for (const s of cs.segs) {
    if (s.br) { if (target <= pos) return before(s.n); pos += 1; continue; }
    if (target <= pos + s.len) return [s.n, target - pos];
    pos += s.len;
  }
  return cs.tail ? before(cs.tail.n) : [el, el.childNodes.length];
}

/** Code offset of a DOM point inside `el` (a walk that stops at the point; no cloning). */
function offsetOf(el, container, offset, total) {
  const cs = codeSegments(el);
  const at = document.createRange();
  at.setStart(container, offset);
  let pos = 0;
  for (const s of cs.segs) {
    if (s.n === container) return Math.min(pos + offset, total);
    if (at.comparePoint(s.n, 0) >= 0) break; // this piece starts at/after the point
    pos += s.len;
  }
  return Math.min(pos, total);
}

/** Code offsets of the selection's start and end within `el`, or null if it leaves `el`. */
function selectionOffsets(el, total) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const start = offsetOf(el, range.startContainer, range.startOffset, total);
  const end = range.collapsed ? start : offsetOf(el, range.endContainer, range.endOffset, total);
  return { start, end, collapsed: range.collapsed };
}

/** Select the code range [start, end) of `el`. */
function selectOffsets(el, start, end) {
  const cs = codeSegments(el);
  const range = document.createRange();
  range.setStart(...pointAt(el, start, cs));
  range.setEnd(...pointAt(el, end, cs));
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

const INDENT = '  ';
const NATIVE_MAX_LINES = 64;

/**
 * Replace the code range [a, b) of `el` with `str` through execCommand, so the
 * browser's undo keeps working; falls back to a direct text edit. `str` never
 * contains a newline.
 */
function editOffsets(el, a, b, str) {
  selectOffsets(el, a, b);
  const ok = str ? document.execCommand('insertText', false, str) : document.execCommand('delete');
  if (!ok) {
    const t = codeTextOf(el);
    el.textContent = t.slice(0, a) + str + t.slice(b);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/**
 * Tab / Shift+Tab inside a code field: indent or outdent the current line (or
 * every selected line). No newline is ever inserted, so lines can't merge or
 * gain a trailing break. A single line always edits through execCommand. A
 * multi-line edit goes through execCommand one line start at a time when it has
 * at most 64 lines and lines × block length ≤ `nativeBudget` (keeps the
 * browser's undo history, which BREW relies on); otherwise it is one direct
 * rewrite with one input event (fast at any size; BRE has its own undo).
 * Returns true when handled.
 */
export function indentCode(el, outdent, nativeBudget = 0) {
  const text = codeTextOf(el);
  const off = selectionOffsets(el, text.length);
  if (!off) return false;
  if (!outdent && off.collapsed) {
    editOffsets(el, off.start, off.start, INDENT);
    selectOffsets(el, off.start + INDENT.length, off.start + INDENT.length);
    return true;
  }
  const from = off.start === 0 ? 0 : text.lastIndexOf('\n', off.start - 1) + 1;
  let to = text.indexOf('\n', Math.max(off.end - (off.collapsed ? 0 : 1), off.start));
  if (to === -1) to = text.length;
  const starts = [];
  for (let p = from; ;) {
    starts.push(p);
    const nl = text.indexOf('\n', p);
    if (nl === -1 || nl >= to) break;
    p = nl + 1;
  }
  // Per line: the change in leading width.
  const deltas = starts.map((ls, k) => {
    const line = text.slice(ls, k + 1 < starts.length ? starts[k + 1] - 1 : to);
    if (outdent) return -(/^ {0,2}/.exec(line)[0].length || (line[0] === '\t' ? 1 : 0));
    return line === '' && starts.length > 1 ? 0 : INDENT.length; // blank lines stay blank
  });
  const total = deltas.reduce((a, d) => a + d, 0);
  if (total === 0) { selectOffsets(el, off.start, off.end); return true; }
  // Native per-line edits only for small edits: each costs the browser about
  // O(block length), and even short lines cost ~0.3–0.5 ms apiece in Chrome.
  if (starts.length > 1 && (starts.length > NATIVE_MAX_LINES || starts.length * text.length > nativeBudget)) {
    let next = text.slice(0, from);
    for (let k = 0; k < starts.length; k++) {
      const seg = text.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : to);
      next += deltas[k] > 0 ? INDENT + seg : seg.slice(-deltas[k]);
    }
    el.textContent = next + text.slice(to);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    // Last line first, so earlier offsets stay valid.
    for (let k = starts.length - 1; k >= 0; k--) {
      const ls = starts[k];
      if (deltas[k] > 0) editOffsets(el, ls, ls, INDENT);
      else if (deltas[k] < 0) editOffsets(el, ls, ls - deltas[k], '');
    }
  }
  const start = Math.max(from, off.start + deltas[0]);
  selectOffsets(el, start, off.collapsed ? start : Math.max(start, off.end + total));
  return true;
}
