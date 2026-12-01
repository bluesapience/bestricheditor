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

/** Character offsets of the selection's start and end within `el`. */
function selectionOffsets(el) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  return { start, end: start + range.toString().length, collapsed: range.collapsed };
}

/** Select the character range [start, end) of `el`'s text. */
function selectOffsets(el, start, end) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  const range = document.createRange();
  let pos = 0, node, startSet = false;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (!startSet && start <= pos + len) { range.setStart(node, start - pos); startSet = true; }
    if (startSet && end <= pos + len) { range.setEnd(node, end - pos); break; }
    pos += len;
  }
  if (!startSet) { range.selectNodeContents(el); range.collapse(false); }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

const INDENT = '  ';

/**
 * Tab / Shift+Tab inside a code field: indent or outdent the current line (or
 * every selected line). Goes through execCommand so native undo keeps working;
 * falls back to a direct text edit where execCommand is unavailable.
 * Returns true when it handled the key.
 */
export function indentCode(el, outdent) {
  const off = selectionOffsets(el);
  if (!off) return false;
  const text = el.textContent;
  if (!outdent && off.collapsed) {
    if (!document.execCommand('insertText', false, INDENT)) {
      el.textContent = text.slice(0, off.start) + INDENT + text.slice(off.end);
      setCursorOffset(el, off.start + INDENT.length);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  }
  const from = text.lastIndexOf('\n', off.start - 1) + 1;
  let to = text.indexOf('\n', Math.max(off.end - (off.collapsed ? 0 : 1), off.start));
  if (to === -1) to = text.length;
  const lines = text.slice(from, to).split('\n');
  let firstDelta = 0, total = 0;
  const changed = lines.map((line, i) => {
    let d;
    if (outdent) {
      const n = /^ {0,2}/.exec(line)[0].length || (line[0] === '\t' ? 1 : 0);
      d = -n; line = line.slice(n);
    } else if (line === '' && lines.length > 1) {
      d = 0; // keep blank lines blank
    } else {
      d = INDENT.length; line = INDENT + line;
    }
    if (i === 0) firstDelta = d;
    total += d;
    return line;
  }).join('\n');
  if (total === 0) return true;
  selectOffsets(el, from, to);
  if (!document.execCommand('insertText', false, changed)) {
    el.textContent = text.slice(0, from) + changed + text.slice(to);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const start = Math.max(from, off.start + firstDelta);
  selectOffsets(el, start, off.collapsed ? start : Math.max(start, off.end + total));
  return true;
}
