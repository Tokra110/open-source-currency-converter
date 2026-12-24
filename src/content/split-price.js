/**
 * Prices that a page spreads over several elements: "$" + "40" + a raised "99",
 * "1 299" + "Ft", "29" + "€99".
 *
 * `join` puts the texts of the elements together so that the detector can read
 * them, `distribute` says what each element shows once the price is converted.
 */

/* eslint-disable no-var, no-unused-vars */
var SplitPrice = (() => {
  // A line break is a space for the detector, but never a part of a number. So
  // "Qty 2" + "500 Ft" cannot turn into "2 500 Ft".
  const SEPARATOR = '\n';

  /** What stands between the texts so far and the next one? Nothing when the next one continues the number. */
  function glue(joined, last, next, isRaised) {
    if (/\d$/.test(joined)) {
      if (/^(?:[.,](?:\d{1,3}(?!\d)|$)|[.,:][-–—]{1,2}(?!\d))/.test(next)) return ''; // 40 | .99, 1 | ,299, 129 | ,-
      if (/^€\d{2}$/.test(next)) return ''; // 29 | €99
      if (/^\d{2}(?!\d)/.test(next) && !/\d[.,]\d{1,2}$/.test(joined) && isRaised()) return '.'; // 40 | raised 99
      if (/^[-–—]{1,2}$/.test(next) && isRaised()) return ','; // 129 | raised -
    } else if (/\d[.,]$/.test(joined)) {
      // 40. | 99, but not "It was $15.00." | 20 or "Released in 2020." | 15
      if (/^\d{2,3}(?!\d)/.test(next) && !/[.,]\d{1,2}[.,]$/.test(joined) && !/[^\s\d.,'’$£¥₠-₿-]{4}/.test(last)) return '';
    } else if (/\d\s?€$/.test(joined)) {
      if (/^\d{2}$/.test(next) && isRaised()) return ''; // 29€ | raised 99
    }
    return SEPARATOR;
  }

  /**
   * @param {string[]} texts - trimmed texts of neighbouring elements
   * @param {(index: number) => boolean} isRaised - does this text stand higher or smaller than the one before?
   * @returns {{ text: string, spans: Array<{ start: number, end: number }> }} where each text ended up
   */
  function join(texts, isRaised) {
    let text = '';
    const spans = texts.map((part, index) => {
      if (index > 0) text += glue(text, texts[index - 1], part, () => isRaised(index));
      const start = text.length;
      text += part;
      return { start, end: text.length };
    });
    return { text, spans };
  }

  /** The texts that a stretch of the joined text touches. */
  function touched({ spans }, { start, end }) {
    const indexes = [];
    spans.forEach((span, index) => {
      if (span.start < end && start < span.end) indexes.push(index);
    });
    return indexes;
  }

  /**
   * Put the converted prices back into the separate texts. The value goes where the
   * number started, the other parts of the price ("$", "99") become empty.
   * @param {string[]} texts
   * @param {{ text: string, spans: object[] }} joined
   * @param {Array<{ start: number, end: number, value: string }>} replacements - in order, not overlapping
   * @returns {string[]}
   */
  function distribute(texts, joined, replacements) {
    const results = [...texts];
    // From the end, so that earlier positions stay right.
    for (const replacement of [...replacements].reverse()) {
      const indexes = touched(joined, replacement);
      const slices = indexes.map((index) => {
        const span = joined.spans[index];
        return { index, from: Math.max(replacement.start, span.start) - span.start, to: Math.min(replacement.end, span.end) - span.start };
      });
      const home = slices.find(({ index, from, to }) => /\d/.test(texts[index].slice(from, to)));
      for (const slice of slices) {
        const { index, from, to } = slice;
        results[index] = results[index].slice(0, from) + (slice === home ? replacement.value : '') + results[index].slice(to);
      }
    }
    return results;
  }

  const CENTS_NAME = /cent|decimal|fraction|superscript|(?:^|[\s_-])sup(?:$|[\s_-])/i;

  /** Is this text written higher or smaller than the one before, the way cents are? */
  function isRaised(node, previous) {
    const element = node.parentElement;
    if (element.closest('sup')) return true;
    if (CENTS_NAME.test(element.className) || CENTS_NAME.test(element.parentElement?.className)) return true;
    const style = getComputedStyle(element);
    return style.verticalAlign === 'super' || style.verticalAlign.includes('top') || parseFloat(style.verticalAlign) > 0 ||
      parseFloat(style.fontSize) < parseFloat(getComputedStyle(previous.parentElement).fontSize) * 0.85;
  }

  return { join, touched, distribute, isRaised };
})();
