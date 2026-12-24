/**
 * Prices that a page spreads over several elements: "$" + "40" + a raised "99",
 * "1 299" + "Ft", "29" + "€99", or even "$" + "1" + "8" + "0".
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
  function glue(joined, last, next, isRaised, isOneWord) {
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
    return isOneWord() ? '' : SEPARATOR;
  }

  /**
   * @param {string[]} texts - trimmed texts of neighbouring elements
   * @param {(index: number) => boolean} isRaised - does this text stand higher or smaller than the one before?
   * @param {(index: number) => boolean} isOneWord - are this text and the one before letters of the same word or number?
   * @returns {{ text: string, spans: Array<{ start: number, end: number }> }} where each text ended up
   */
  function join(texts, isRaised, isOneWord = () => false) {
    let text = '';
    const spans = texts.map((part, index) => {
      if (index > 0) text += glue(text, texts[index - 1], part, () => isRaised(index), () => isOneWord(index));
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

  // ---------------------------------------------------------------------------
  // Spelled out: "1" | "8" | "0" | " " | "k" | "r"
  // ---------------------------------------------------------------------------

  // Sites that animate a number put every letter into an element of its own. The functions
  // take `read`, which gives the text of a node as the site wrote it.
  const LETTER_TAGS = new Set(['span', 'i', 'b', 'em', 'strong', 'small', 'bdi', 'u', 'font']);
  const nodeText = node => node.nodeValue;
  const holdsOneThing = element => element.childNodes.length === 1 && LETTER_TAGS.has(element.localName);

  /** The outermost element that holds nothing but this one letter or space. Null for other texts. */
  function letterElement(node, read) {
    let element = null;
    if (read(node).length !== 1) return element;
    for (let parent = node.parentElement; parent && holdsOneThing(parent); parent = parent.parentElement) element = parent;
    return element;
  }

  /** The other way round: the letter or space in an element that holds nothing else. Null for other elements. */
  function letterIn(element, read) {
    let child = element;
    while (child.nodeType === Node.ELEMENT_NODE && holdsOneThing(child)) child = child.firstChild;
    return child !== element && child.nodeType === Node.TEXT_NODE && read(child).length === 1 ? child : null;
  }

  /**
   * All letters of the word or number around this one, and the spaces between them. Only the text itself
   * when it is not spelled out.
   */
  function lettersAround(node, read) {
    const element = letterElement(node, read);
    const collect = (step) => {
      const letters = [];
      for (let sibling = element?.[step]; sibling; sibling = sibling[step]) {
        const letter = letterIn(sibling, read);
        if (!letter) break;
        letters.push(letter);
      }
      while (letters.length && !read(letters[letters.length - 1]).trim()) letters.pop();
      return letters;
    };
    return [...collect('previousSibling').reverse(), node, ...collect('nextSibling')];
  }

  /** Do two letters stand next to each other in the same word? */
  function areNeighbours(previous, node, read = nodeText) {
    const element = letterElement(previous, read);
    return !!element && element === letterElement(node, read)?.previousSibling;
  }

  /** A box with space around its text, or one that does not grow with it. */
  function isCard(element) {
    const { display, overflow, paddingLeft, paddingRight, marginLeft, marginRight } = getComputedStyle(element);
    if ([paddingLeft, paddingRight, marginLeft, marginRight].some(space => parseFloat(space) > 1)) return true;
    if (display === 'inline') return false;
    return !display.startsWith('inline') || overflow !== 'visible' || String(element.computedStyleMap().get('width')) !== 'auto';
  }

  /**
   * Do the letters flow like those of a text, so that another amount can take their place? Digits on cards, the
   * wheels of a counter and raised cents do not. While the letters are hidden, only their styles tell.
   * @param {(node: Text) => boolean} isConverted - do these letters make place for an amount of ours already?
   */
  function isFlowing(letters, read, isConverted) {
    let first = null;
    let previous = null;
    for (const letter of letters) {
      const isOurs = isConverted(letter);
      if (isOurs) previous = null; // nothing to measure here
      if (isOurs && letter.nodeValue) continue; // the amount can have a size of its own
      const element = letterElement(letter, read);
      const { fontSize } = getComputedStyle(letter.parentElement);
      const { verticalAlign } = getComputedStyle(element);
      first ||= { fontSize, verticalAlign };
      if (fontSize !== first.fontSize || verticalAlign !== first.verticalAlign) return false;
      for (let box = letter.parentElement; box !== element.parentElement; box = box.parentElement) {
        if (isCard(box)) return false;
      }
      if (isOurs || !element.offsetWidth) continue;
      const { offsetTop: top, offsetLeft: left } = element;
      if (previous && top !== previous.top) return false;
      const step = previous && (left - previous.left) / parseFloat(fontSize);
      if (previous && /^\d\d$/.test(read(previous.letter) + read(letter)) && (step < 0.25 || step > 0.75)) return false;
      previous = { letter, top, left };
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // What the eye sees, for a selection, which is small enough to measure
  // ---------------------------------------------------------------------------

  function rectOf(node) {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  }

  /** Two texts on one line that look like parts of one number: letters, or digits without a gap. */
  function looksLikeOne(previous, node) {
    const [left, right] = [previous, node].map(rectOf);
    const isNear = (one, other, share) => Math.abs(one - other) < left.height * share;
    if (!isNear(left.top, right.top, 0.15) || !isNear(left.height, right.height, 0.15)) return false;
    if (areNeighbours(previous, node)) return true;
    return /[\d.,'’]$/.test(previous.nodeValue) && /^[\d.,'’]/.test(node.nodeValue) && isNear(left.right, right.left, 0.1);
  }

  /** Digits above each other: a counter that turns like a wheel has all ten of them, and only one shows. */
  function isWheel(previous, node) {
    if (!/^\d\d$/.test(previous.nodeValue + node.nodeValue) || !areNeighbours(previous, node)) return false;
    const [upper, lower] = [previous, node].map(rectOf);
    return Math.abs(lower.top - upper.top) > upper.height * 0.8;
  }

  return { join, touched, distribute, isRaised, letterIn, lettersAround, areNeighbours, isFlowing, looksLikeOne, isWheel };
})();
