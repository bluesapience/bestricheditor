/**
 * Formula block plugin — KaTeX rendered, click-to-edit.
 */
import { katexReady, getKaTeX, ensureKaTeXStyles } from '../utils/katex-lazy.js';
import { elt, escapeHTML } from '../utils/dom.js';
import { blockRegistry } from '../core/blockRegistry.js';
import { sanitizeToFragment, encodeLatexAttr } from '../utils/sanitize.js';
import { DEFAULT_MESSAGES } from '../core/messages.js';



function renderLatexInto(wrapper, latex, displayMode) {
  const katex = getKaTeX();
  if (!katex) return;
  try {
    // Sanitize KaTeX output too (project rule: no unsanitized innerHTML).
    wrapper.replaceChildren(sanitizeToFragment(
      katex.renderToString(latex, { displayMode, throwOnError: false, output: 'html' }),
      { allowKaTeX: true },
    ));
  } catch {
    wrapper.textContent = latex;
  }
}

blockRegistry.register('formula', {
  render(block, ctx) {
    const m = ctx?.messages || DEFAULT_MESSAGES;
    const latex = (block.data && block.data.latex) || '';
    const displayMode = block.data && block.data.displayMode != null ? block.data.displayMode : true;

    const wrapper = elt('div', {
      class: 'bre-formula',
      'data-bre-field': 'latex',
      tabindex: '0',
    });

    wrapper.dataset.breLatex = latex;

    if (!latex) {
      wrapper.appendChild(elt('span', { class: 'bre-formula-placeholder' }, m.formulaEmpty));
      return wrapper;
    }

    if (getKaTeX()) {
      renderLatexInto(wrapper, latex, displayMode);
    } else {
      // KaTeX chunk still downloading — show raw source, update once ready.
      wrapper.textContent = latex;
      katexReady.then(() => renderLatexInto(wrapper, latex, displayMode));
    }

    return wrapper;
  },

  toHTML(block) {
    const latex = (block.data && block.data.latex) || '';
    const displayMode = block.data && block.data.displayMode != null ? block.data.displayMode : true;
    if (!latex) return '';
    // The LaTeX source rides along as data-bre-latex so setHTML(getHTML()) can
    // rebuild the formula block instead of keeping rendered KaTeX spans.
    const open = `<div data-bre-type="formula" data-bre-latex="${escapeHTML(encodeLatexAttr(latex))}"${displayMode === false ? ' data-bre-display="false"' : ''}>`;
    const fallback = `${open}<code class="bre-formula-error">${escapeHTML(latex)}</code></div>`;
    const katex = getKaTeX();
    if (!katex) return fallback;
    try {
      return open + katex.renderToString(latex, { displayMode, throwOnError: false, output: 'html' }) + '</div>';
    } catch {
      return fallback;
    }
  },

  validate(block) {
    return block.data && typeof block.data.latex === 'string';
  },

  capabilities: {
    inline: false,
    marks: [],
    links: false,
  },
});
