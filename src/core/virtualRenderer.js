/**
 * Virtualized renderer for Best Rich Editor.
 *
 * Presents the same interface as createRenderer() but only renders
 * visible ± OVERSCAN blocks. Spacer divs above/below maintain scroll height.
 * Per-block heights are cached after measurement.
 *
 * Performance design:
 *  - Prefix sum array (Float64Array) gives O(1) spacer heights and O(log n)
 *    binary-search window finding. Rebuilt lazily when any height changes.
 *  - containerOffset is cached, only refreshed on resize → no getBoundingClientRect
 *    on scroll frames.
 *  - scrollParent is resolved once at attach time.
 *  - Both top- and bottom-entering blocks batched into DocumentFragments.
 *  - renderAll uses one DocumentFragment for the initial paint.
 *  - Heights measured after first paint so spacers are accurate from the start.
 *  - State subscriber only calls updateSpacers on block-count changes (not keystrokes).
 *
 * Usage: createVirtualRenderer(container, state)
 */
import { createBlockEl, registerSubBlocks as registerSubs } from './blockEl.js';

const OVERSCAN = 30;
const SLACK = 4; // re-pick the window only after it drifted this many blocks
const DEFAULT_BLOCK_HEIGHT = 56; // px estimate for unrendered blocks

export function createVirtualRenderer(container, state, ctx) {
  /** @type {Map<string, Element>} blockId → DOM element (visible blocks only) */
  const blockMap = new Map();

  /** @type {Map<string, number>} blockId → measured height in px */
  const heightCache = new Map();

  /** @type {Array<{id: string, type: string, data: object}>} */
  let blocks = [];

  let visibleStart = 0;
  let visibleEnd = -1;
  let rafPending = false;
  let destroyed = false;

  // Cached layout values — refreshed once at attach time and on resize.
  let scrollParent = null;
  let cachedContainerOffset = 0;

  // ── Prefix sum ──────────────────────────────────────────────────────────
  // prefixSums[i] = total height of blocks[0..i-1].
  // null means dirty — rebuilt lazily on next access via buildPrefixSums().
  // This makes calcTopHeight / calcBottomHeight O(1) and calcVisibleWindow
  // O(log n) (binary search) instead of O(n) linear scans.
  /** @type {Float64Array|null} */
  let prefixSums = null;

  let prefixGen = 0; // bumped on every invalidation; lets onScroll see that heights moved
  function invalidatePrefix() {
    prefixSums = null;
    prefixGen++;
  }

  function buildPrefixSums() {
    if (prefixSums !== null) return;
    const len = blocks.length;
    prefixSums = new Float64Array(len + 1);
    for (let i = 0; i < len; i++) {
      prefixSums[i + 1] = prefixSums[i] + estimateHeight(blocks[i].id);
    }
  }

  // Spacer elements maintain scroll height for off-screen blocks
  const topSpacer = document.createElement('div');
  topSpacer.className = 'bre-virt-spacer-top';

  const bottomSpacer = document.createElement('div');
  bottomSpacer.className = 'bre-virt-spacer-bottom';

  // Find the nearest scrollable ancestor (or window). Called once at attach.
  function findScrollParent(el) {
    let node = el.parentElement;
    while (node && node !== document.documentElement) {
      const style = window.getComputedStyle(node);
      if (/auto|scroll/.test(style.overflow + style.overflowY)) return node;
      node = node.parentElement;
    }
    return window;
  }

  function refreshContainerOffset() {
    if (!scrollParent) return;
    const rect = container.getBoundingClientRect();
    cachedContainerOffset = scrollParent === window
      ? rect.top + window.scrollY
      : rect.top + scrollParent.scrollTop;
  }

  function estimateHeight(id) {
    return heightCache.get(id) ?? DEFAULT_BLOCK_HEIGHT;
  }

  function measureBlock(id) {
    const el = blockMap.get(id);
    if (el) {
      const h = el.getBoundingClientRect().height;
      // Only invalidate prefix when height actually changed
      if (h > 0 && heightCache.get(id) !== h) {
        heightCache.set(id, h);
        invalidatePrefix();
      }
    }
  }

  /** Measure all currently-visible blocks and update spacers. */
  function measureVisibleAndUpdateSpacers() {
    for (let i = visibleStart; i <= visibleEnd; i++) {
      measureBlock(blocks[i].id);
    }
    updateSpacers();
  }

  // O(1) after prefix build
  function calcTopHeight() {
    buildPrefixSums();
    return prefixSums[visibleStart];
  }

  // O(1) after prefix build
  function calcBottomHeight() {
    buildPrefixSums();
    return prefixSums[blocks.length] - prefixSums[visibleEnd + 1];
  }

  function updateSpacers() {
    topSpacer.style.height = calcTopHeight() + 'px';
    bottomSpacer.style.height = calcBottomHeight() + 'px';
  }

  function renderBlockEl(block) {
    return createBlockEl(block, ctx);
  }

  function registerSubBlocks(columnsBlock) {
    const el = blockMap.get(columnsBlock.id);
    if (el) registerSubs(blockMap, el);
  }

  // ── Window calculation (O(log n) binary search) ───────────────────────────
  // Uses cached scrollParent + containerOffset — zero DOM reads per scroll frame
  // after the prefix sum is built.

  function calcVisibleWindow() {
    buildPrefixSums();

    let scrollTop, viewHeight;
    if (scrollParent === window) {
      scrollTop = window.scrollY;
      viewHeight = window.innerHeight;
    } else {
      scrollTop = scrollParent.scrollTop;
      viewHeight = scrollParent.clientHeight;
    }

    const viewTop = scrollTop - cachedContainerOffset;
    const viewBottom = viewTop + viewHeight;
    const n = blocks.length;

    // Binary search: first block whose bottom edge reaches viewTop
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (prefixSums[mid + 1] < viewTop) lo = mid + 1;
      else hi = mid;
    }
    const first = lo;
    const newStart = Math.max(0, lo - OVERSCAN);

    // Binary search: first block whose bottom edge reaches viewBottom
    lo = 0; hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (prefixSums[mid + 1] < viewBottom) lo = mid + 1;
      else hi = mid;
    }
    const newEnd = Math.min(n - 1, lo + OVERSCAN);

    return { newStart, newEnd, first, last: lo };
  }

  // ── Reconcile ────────────────────────────────────────────────────────────

  function reconcile(newStart, newEnd) {
    if (newStart === visibleStart && newEnd === visibleEnd) return false;

    // Capture the first currently-visible element BEFORE any removals. On a
    // backward jump past the whole window it gets removed below, so the insert
    // falls back to the bottom spacer when it is no longer attached.
    const firstCurrentEl = visibleStart <= visibleEnd && blocks[visibleStart]
      ? blockMap.get(blocks[visibleStart].id)
      : null;

    // Blocks leaving the window, top then bottom. Measure them all first, then
    // remove: interleaving reads and DOM writes would force a layout per block.
    const leaving = [];
    for (let i = visibleStart; i < newStart && i <= visibleEnd; i++) leaving.push(i);
    for (let i = Math.max(newEnd + 1, visibleStart); i <= visibleEnd; i++) leaving.push(i);
    for (const i of leaving) measureBlock(blocks[i].id);
    for (const i of leaving) {
      const el = blockMap.get(blocks[i].id);
      if (!el) continue;
      el.parentNode && el.parentNode.removeChild(el);
      blockMap.delete(blocks[i].id);
      // Columns register their sub-blocks too: drop those, or detached nodes pile up.
      if (blocks[i].type === 'columns') {
        for (const sub of el.querySelectorAll('[data-bre-block-id]')) blockMap.delete(sub.getAttribute('data-bre-block-id'));
      }
    }

    // Add new blocks entering from the top — batch in a fragment to preserve order
    if (newStart < visibleStart) {
      const frag = document.createDocumentFragment();
      for (let i = newStart; i < visibleStart && i <= newEnd; i++) {
        const el = renderBlockEl(blocks[i]);
        blockMap.set(blocks[i].id, el);
        frag.appendChild(el);
        if (blocks[i].type === 'columns') registerSubBlocks(blocks[i]);
      }
      const anchor = firstCurrentEl && firstCurrentEl.parentNode === container ? firstCurrentEl : bottomSpacer;
      container.insertBefore(frag, anchor);
    }

    // Add new blocks entering from the bottom — batch in a fragment
    if (newEnd > visibleEnd) {
      const frag = document.createDocumentFragment();
      for (let i = Math.max(visibleEnd + 1, newStart); i <= newEnd; i++) {
        const el = renderBlockEl(blocks[i]);
        blockMap.set(blocks[i].id, el);
        frag.appendChild(el);
        if (blocks[i].type === 'columns') registerSubBlocks(blocks[i]);
      }
      container.insertBefore(frag, bottomSpacer);
    }

    visibleStart = newStart;
    visibleEnd = newEnd;
    updateSpacers();
    return true;
  }

  // ── Scroll + Resize handlers ──────────────────────────────────────────────

  function onScroll() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (destroyed || !scrollParent || blocks.length === 0) return;
      // Measuring blocks (leaving ones in reconcile, entering ones after it) can
      // change the height estimates the window was picked from. Re-pick until the
      // estimates are stable (at most 3 passes) so a long jump never leaves the
      // viewport blank until the next scroll event.
      for (let pass = 0; pass < 3; pass++) {
        const gen = prefixGen;
        const { newStart, newEnd, first, last } = calcVisibleWindow();
        // Hysteresis: keep the current window while it still has SLACK blocks of
        // overscan on both sides and isn't oversized. Measured heights leave out
        // collapsed margins, so without this the window can flip by one block
        // every frame after scrolling stops (scroll anchoring nudges scrollTop).
        if (pass === 0 && visibleStart <= Math.max(0, first - SLACK) && visibleEnd >= Math.min(blocks.length - 1, last + SLACK)
          && visibleStart >= newStart - SLACK && visibleEnd <= newEnd + SLACK) break;
        if (!reconcile(newStart, newEnd)) break; // window unchanged: no DOM work, no reads
        measureVisibleAndUpdateSpacers();
        if (prefixGen === gen) break;
      }
    });
  }

  function onWindowResize() {
    refreshContainerOffset();
    if (blocks.length > 0) onScroll();
  }

  function attachScroll() {
    scrollParent = findScrollParent(container);
    refreshContainerOffset();
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onWindowResize, { passive: true });
  }

  function detachScroll() {
    if (scrollParent) {
      scrollParent.removeEventListener('scroll', onScroll);
      scrollParent = null;
    }
    window.removeEventListener('resize', onWindowResize);
  }

  // Keep internal blocks array in sync (drag reorder, insert, delete).
  // Only updateSpacers when block count changes — not on every keystroke.
  let prevBlockCount = 0;
  const unsubscribe = state.subscribe((doc) => {
    const countChanged = doc.blocks.length !== prevBlockCount;
    blocks = doc.blocks;
    invalidatePrefix(); // block list or order may have changed
    if (countChanged) {
      prevBlockCount = blocks.length;
      updateSpacers();
    }
  });

  // ── Public API (matches createRenderer interface) ─────────────────────────

  function renderAll(newBlocks) {
    detachScroll();
    blocks = newBlocks;
    prevBlockCount = blocks.length;
    blockMap.clear();
    heightCache.clear();
    invalidatePrefix();
    container.textContent = '';
    container.appendChild(topSpacer);
    container.appendChild(bottomSpacer);

    if (blocks.length === 0) {
      visibleStart = 0;
      visibleEnd = -1;
      updateSpacers();
      attachScroll();
      return;
    }

    // Initial window: first 2×OVERSCAN blocks
    visibleStart = 0;
    visibleEnd = Math.min(blocks.length - 1, OVERSCAN * 2);

    // Single DocumentFragment — one DOM write for all initial blocks
    const frag = document.createDocumentFragment();
    for (let i = visibleStart; i <= visibleEnd; i++) {
      const el = renderBlockEl(blocks[i]);
      blockMap.set(blocks[i].id, el);
      frag.appendChild(el);
      if (blocks[i].type === 'columns') registerSubBlocks(blocks[i]);
    }
    container.insertBefore(frag, bottomSpacer);

    topSpacer.style.height = '0px';
    bottomSpacer.style.height = calcBottomHeight() + 'px';

    attachScroll();

    // Measure actual heights after first paint — corrects spacer estimates.
    requestAnimationFrame(() => {
      if (!destroyed && scrollParent && blocks.length > 0) measureVisibleAndUpdateSpacers();
    });
  }

  /**
   * Re-render after a structural change (drag move, undo, keyboard move) WITHOUT
   * resetting scroll position: keep the current window and cached heights.
   */
  function refresh(newBlocks) {
    const oldStart = visibleStart;
    blocks = newBlocks;
    prevBlockCount = blocks.length;
    blockMap.clear();
    invalidatePrefix();
    container.textContent = '';
    container.appendChild(topSpacer);
    container.appendChild(bottomSpacer);
    if (blocks.length === 0) {
      visibleStart = 0;
      visibleEnd = -1;
      updateSpacers();
      return;
    }
    let start = Math.min(oldStart, blocks.length - 1);
    // Re-derive from the real scroll position when we can (cheap, cached offsets).
    if (scrollParent) {
      const w = calcVisibleWindow();
      start = w.newStart;
      visibleStart = start;
      visibleEnd = w.newEnd;
    } else {
      visibleStart = start;
      visibleEnd = Math.min(blocks.length - 1, start + OVERSCAN * 2);
    }
    const frag = document.createDocumentFragment();
    for (let i = visibleStart; i <= visibleEnd; i++) {
      const el = renderBlockEl(blocks[i]);
      blockMap.set(blocks[i].id, el);
      frag.appendChild(el);
      if (blocks[i].type === 'columns') registerSubBlocks(blocks[i]);
    }
    container.insertBefore(frag, bottomSpacer);
    updateSpacers();
  }

  /** Index (in the full document) of the first block currently in the DOM. */
  function firstRenderedIndex() {
    return visibleStart;
  }

  function updateBlock(block) {
    const existing = blockMap.get(block.id);
    if (!existing) return; // outside visible window — state already updated

    const newEl = renderBlockEl(block);
    existing.parentNode.replaceChild(newEl, existing);
    blockMap.set(block.id, newEl);

    if (block.type === 'columns') registerSubBlocks(block);
  }

  function insertBlock(block, afterId) {
    const afterIdx = blocks.findIndex(b => b.id === afterId);
    const insertIdx = afterIdx === -1 ? blocks.length : afterIdx + 1;

    if (insertIdx >= visibleStart && insertIdx <= visibleEnd + 1) {
      const el = renderBlockEl(block);
      blockMap.set(block.id, el);

      const afterEl = afterId ? blockMap.get(afterId) : null;
      if (afterEl && afterEl.parentNode) {
        afterEl.parentNode.insertBefore(el, afterEl.nextSibling);
      } else {
        container.insertBefore(el, bottomSpacer);
      }

      visibleEnd = Math.min(visibleEnd + 1, blocks.length - 1);
      if (block.type === 'columns') registerSubBlocks(block);
    }

    invalidatePrefix();
    updateSpacers();
  }

  function removeBlock(id) {
    const el = blockMap.get(id);
    if (el) {
      el.parentNode && el.parentNode.removeChild(el);
      blockMap.delete(id);
      if (visibleEnd > visibleStart) visibleEnd--;
    }
    invalidatePrefix();
    updateSpacers();
  }

  function getBlockEl(id) {
    return blockMap.get(id) || null;
  }

  function destroy() {
    destroyed = true;
    detachScroll();
    unsubscribe();
    blockMap.clear();
    heightCache.clear();
    container.textContent = '';
  }

  return {
    renderAll,
    updateBlock,
    insertBlock,
    removeBlock,
    getBlockEl,
    registerSubBlocks,
    refresh,
    firstRenderedIndex,
    destroy,
  };
}
