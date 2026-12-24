/**
 * The price tag that shows what a selected price is worth.
 * Exposes the CurrencyTooltip global (IIFE pattern for content script compatibility).
 */

/* eslint-disable no-var, no-unused-vars */
var CurrencyTooltip = (() => {
  const GAP = 12; // between the tag and the selected text, with room for the tip
  const WINDOW_MARGIN = 8;
  const TIP_MARGIN = 32; // the tip stays away from the cut corner

  let tag = null;
  let shown = null; // the conversion that the tag shows
  let range = null;
  let onCurrencyChange = null;

  /** "1,234.50 USD", or "(1,234.50 USD)" for a refund that the page writes that way. */
  function describe(amount, currencyCode, { outputFormat, negativeStyle, compact }) {
    const inParentheses = negativeStyle === 'parentheses';
    const number = formatCompactCurrencyAmount(inParentheses ? Math.abs(amount) : amount, currencyCode, compact, outputFormat);
    return inParentheses ? `(${number} ${currencyCode})` : `${number} ${currencyCode}`;
  }

  const describeConverted = data => describe(data.convertedAmount, data.targetCurrency, data);

  async function copyValue(data) {
    try {
      await navigator.clipboard.writeText(describeConverted(data));
      return true;
    } catch {
      return false; // pages without https have no clipboard
    }
  }

  function create(name, className, ...children) {
    const element = document.createElement(name);
    element.className = className;
    element.append(...children);
    if (name === 'button') element.type = 'button';
    return element;
  }

  function createCopyButton() {
    const button = create('button', 'cc-copy-button', 'Copy');
    button.addEventListener('click', async () => {
      button.textContent = await copyValue(shown) ? 'Copied' : 'Failed';
      setTimeout(() => { button.textContent = 'Copy'; }, TIMING.COPY_DISPLAY_MS);
    });
    return button;
  }

  /** "$" can be one of several dollars. The reader can pick another one. */
  function createChoices(currencies) {
    return create('div', 'cc-currency-list', create('span', 'cc-label', 'Read as'), ...currencies.map((currency) => {
      const pill = create('button', 'cc-currency-pill', currency);
      pill.addEventListener('click', () => onCurrencyChange(currency));
      return pill;
    }));
  }

  function createTag(currencies) {
    const element = create('div', '', create(
      'div',
      'cc-tag',
      create('div', 'cc-original-value'),
      create('div', 'cc-result', create('span', 'cc-value'), createCopyButton()),
      ...(currencies.length > 1 ? [createChoices(currencies)] : []),
    ));
    element.id = 'currency-converter-tooltip';
    element.setAttribute('role', 'tooltip');
    // A click on the tag keeps the selection and is none of the page's business.
    element.addEventListener('mousedown', event => event.preventDefault());
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      element.addEventListener(type, event => event.stopPropagation());
    }
    return element;
  }

  function fill() {
    const converted = describeConverted(shown);
    tag.setAttribute('aria-label', `Converted: ${converted}`);
    tag.querySelector('.cc-original-value').textContent = describe(shown.originalAmount, shown.originalCurrency, shown);
    tag.querySelector('.cc-value').textContent = converted;
    tag.querySelectorAll('.cc-currency-pill').forEach((pill) => {
      const isActive = pill.textContent === shown.originalCurrency;
      pill.classList.toggle('active', isActive);
      pill.setAttribute('aria-pressed', String(isActive));
    });
  }

  /** Above the selected text, or below it where there is no room. On whole pixels, so that the text is sharp. */
  function place() {
    const text = range.getBoundingClientRect();
    tag.style.left = '0';
    tag.style.top = '0';
    const box = tag.getBoundingClientRect();
    const middle = text.left + text.width / 2;
    const farthest = document.documentElement.clientWidth - box.width - WINDOW_MARGIN;
    const left = Math.max(WINDOW_MARGIN, Math.min(farthest, middle - box.width / 2));
    const isBelow = text.top - box.height - GAP < 0;
    const top = isBelow ? text.bottom + GAP : text.top - box.height - GAP;
    tag.classList.toggle('cc-below', isBelow);
    tag.style.left = `${Math.round(left - box.left)}px`;
    tag.style.top = `${Math.round(top - box.top)}px`;
    tag.style.setProperty('--cc-tip', `${Math.max(TIP_MARGIN, Math.min(box.width - TIP_MARGIN, middle - left))}px`);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') remove();
  }

  /**
   * Show a conversion next to the selected text, or change the one that is shown.
   * @param {object} data
   * @param {(currency: string) => void} onChange - called when the reader picks another currency for the sign
   */
  function show(data, onChange) {
    if (!tag) {
      const selection = window.getSelection();
      if (!selection.rangeCount) return;
      range = selection.getRangeAt(0);
      tag = createTag(data.possibleCurrencies || []);
      document.body.append(tag);
      document.addEventListener('mousedown', remove);
      document.addEventListener('keydown', onKeyDown);
    }
    shown = data;
    onCurrencyChange = onChange;
    fill();
    place();
  }

  function remove() {
    if (!tag) return;
    document.removeEventListener('mousedown', remove);
    document.removeEventListener('keydown', onKeyDown);
    tag.remove();
    tag = null;
    shown = null;
    range = null;
    onCurrencyChange = null;
  }

  return { show, remove, copyValue };
})();
