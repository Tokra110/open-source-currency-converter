/**
 * Hybrid mode: finds the prices of a page and writes the converted amounts in their place.
 *
 * Only the values of the site's own text nodes change. Nothing is added to the
 * page or taken away, so the site's scripts and styles keep working and every
 * text can be put back exactly as it was. The original price shows on hover.
 *
 * A scan first reads all texts and then writes, because a price can depend on
 * what stands elsewhere: a "CAD" next to the total says what "$" means. Both
 * parts run in short slices. New content is converted before the browser paints it.
 */

/* eslint-disable no-var, no-unused-vars */
var PageScanner = (() => {
  const OBSERVED = { childList: true, subtree: true, characterData: true };
  const TOOLTIP_ID = 'currency-converter-tooltip';

  // Code, drawings and places where the user writes.
  const SKIPPED_TAGS = new Set([
    'script', 'style', 'noscript', 'template', 'textarea', 'select', 'option', 'title', 'code', 'pre', 'kbd', 'samp',
    'svg', 'math', 'canvas', 'iframe', 'object', 'embed',
  ]);
  const SKIPPED = [
    ...SKIPPED_TAGS, '[role="textbox"]', '.monaco-editor', '.CodeMirror', '.cm-editor', '.ace_editor', `#${TOOLTIP_ID}`,
    '.react-code-text', '.blob-code', '.hljs', // "echo $1" on GitHub and elsewhere
  ].join(', ');

  function isOffLimits(node) {
    const element = node.parentElement;
    return !!element && (element.isContentEditable || !!element.closest(SKIPPED));
  }

  const MAX_TEXT_LENGTH = 10000;
  const MAX_PRICES = 20000;

  const IDLE_TIMEOUT_MS = 250;
  const SLICE_MS = 10;
  // New content is converted at once, up to this much work, refilled at 10% of the passing time.
  const IMMEDIATE_MS = 25;
  const IMMEDIATE_REFILL = 0.1;
  // A site that settles a price through several values costs one change on screen.
  const SETTLE_MS = 100;
  const SETTLE_MAX_MS = 500;
  // Pages that React rendered on the server are left alone until its scripts have taken over.
  const HYDRATION_MAX_WAIT_MS = 2000;
  const LATE_SHADOW_ROOTS_MS = 1500;

  let settings = null;
  let rates = null;
  let enabled = false;
  let running = false;
  /** Records everything in debug mode, otherwise null. */
  let log = null;

  // ---------------------------------------------------------------------------
  // Converted texts
  // ---------------------------------------------------------------------------

  /** Text node -> the group it was converted with. A split price has several nodes in one group. */
  const groups = new WeakMap();
  /** Weak references to all groups, so that texts the site throws away can be freed. */
  let live = new Set();
  let priceCount = 0;
  /** Converted text -> the original. Sites copy their elements (sliders, sticky headers), also after we changed them. */
  const outputs = new Map();
  const MAX_OUTPUTS = 10000;

  function partOf(node) {
    const group = groups.get(node);
    return group ? group.parts.find(part => part.node === node) : null;
  }

  /** The text as the site wrote it. */
  function sourceOf(node) {
    const part = partOf(node);
    return part && node.nodeValue === part.shown ? part.source : node.nodeValue;
  }

  function isConverted(node) {
    const part = partOf(node);
    return !!part && node.nodeValue === part.shown;
  }

  /**
   * @param {{ parts: Array<{ node: Text, source: string, shown: string, shorter?: string }>, prices: number, label: string, shorterLabel?: string }} group
   *   `shorter` and `shorterLabel` only when the amounts can be written shorter still
   */
  function show(group) {
    for (const part of group.parts) {
      const previous = groups.get(part.node);
      if (previous) release(previous);
      groups.set(part.node, group);
    }
    write(group);
    group.reference = new WeakRef(group);
    live.add(group.reference);
    priceCount += group.prices;
    log?.addText('converted', group.parts[0].node, {
      from: group.parts.map(({ source }) => source).join(' | '),
      to: group.parts.map(({ shown }) => shown).join(' | '),
    });
  }

  function write(group) {
    for (const part of group.parts) {
      part.node.nodeValue = part.shown;
      if (HAS_DIGIT.test(part.shown)) {
        outputs.set(part.shown, group.isSplit ? null : { source: part.source, prices: group.prices, label: group.label });
        if (outputs.size > MAX_OUTPUTS) outputs.delete(outputs.keys().next().value); // the oldest
      }
    }
  }

  /** The place is too small for the whole amounts. */
  function shorten(group) {
    for (const part of group.parts) part.shown = part.shorter;
    group.label = group.shorterLabel;
    group.shorterLabel = null;
    write(group);
    log?.addText('shortened', group.parts[0].node, { to: group.parts.map(({ shown }) => shown).join(' | ') });
  }

  /** The price stays as it is. @returns {null} */
  function leave(node, price, why) {
    log?.addLeft(node, price, why);
    return null;
  }

  /** Forget a conversion and give the site its own texts back. */
  function release(group) {
    if (!live.delete(group.reference)) return;
    priceCount -= group.prices;
    if (hovered?.group === group) clearHover();
    group.fitted?.style.setProperty('font-size', group.siteFontSize);
    if (group.fitted && !group.fitted.getAttribute('style')) group.fitted.removeAttribute('style');
    for (const { node, source, shown } of group.parts) {
      if (groups.get(node) === group) groups.delete(node);
      if (node.nodeValue === shown) node.nodeValue = source;
    }
  }

  /** Drop groups whose texts left the page, so the count is about what is there now. */
  function recount() {
    priceCount = 0;
    for (const reference of live) {
      const group = reference.deref();
      if (!group) live.delete(reference);
      else if (group.parts[0].node.isConnected) priceCount += group.prices;
    }
  }

  function hasRoom() {
    if (priceCount >= MAX_PRICES) recount();
    return priceCount < MAX_PRICES;
  }

  // ---------------------------------------------------------------------------
  // What the page says about its currency
  // ---------------------------------------------------------------------------

  let page = null;
  let pageUrl = '';

  /** Many sites change the address without loading a new page. */
  function updatePage() {
    if (page && pageUrl === window.location.href) return;
    page = PageContext.fromDocument(document, window.location);
    pageUrl = window.location.href;
    log?.add('address', { address: pageUrl });
  }

  const isVisible = node => !!node.parentElement?.checkVisibility();

  const MAX_NEARBY_LEVELS = 12;
  const MAX_NEARBY_LENGTH = 2000;
  const NO_RATE = 'no rate';
  const SHARED_CURRENCIES = new Set(['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN', 'JPY', 'CNY', 'SEK', 'NOK', 'DKK', 'ISK']);
  const EXPLICIT_CODE = /(?:^|[^A-Za-zÀ-ɏ])[A-Z]{3}(?![A-Za-zÀ-ɏ])/;

  /** Element -> currencies that texts inside it name: by code ("CAD"), by sign ("US$") and by a hidden code. */
  let named = new WeakMap();
  let anyNamed = false;

  function nameCurrency(node, currency, by) {
    if (currency !== NO_RATE && !SHARED_CURRENCIES.has(currency)) return;
    const isShown = isVisible(node);
    if (!isShown && by === 'sign') return;
    const kind = isShown ? by : 'hidden';
    anyNamed = true;
    let element = node.parentElement;
    for (let level = 0; element && level < MAX_NEARBY_LEVELS; level++) {
      if (!named.has(element)) named.set(element, {});
      (named.get(element)[kind] ||= new Set()).add(currency);
      element = element.parentElement || element.getRootNode().host;
    }
  }

  /**
   * The currency that the surroundings of a price name for a shared mark.
   * @returns {string|null|undefined} null when they name two or one without a rate,
   *   undefined when they name none, or three and more (a list to choose from)
   */
  function nearbyCurrency(node, detection, by, lengths) {
    if (!anyNamed) return undefined;
    const isDollar = detection.currencies.includes('USD');
    let element = node.parentElement;
    for (let level = 0; element && element !== document.body && level < MAX_NEARBY_LEVELS; level++) {
      const currencies = named.get(element)?.[by];
      if (currencies?.size) {
        if (!lengths.has(element)) lengths.set(element, element.textContent.length);
        if (lengths.get(element) > MAX_NEARBY_LENGTH) return undefined;
        const fitting = [...currencies].filter(currency => detection.currencies.includes(currency) ||
          (isDollar && (currency === 'MXN' || currency === NO_RATE)));
        if (fitting.length > 2) return undefined;
        if (fitting.length === 2 || fitting[0] === NO_RATE) return null;
        if (fitting.length) return fitting[0];
      }
      element = element.parentElement || element.getRootNode().host;
    }
    return undefined;
  }

  /** @returns {string|null} The currency code, or null when the price stays as it is. */
  function resolveCurrency(node, detection, lengths) {
    const isShared = detection.currencies.length > 1;
    let byCode = isShared ? nearbyCurrency(node, detection, 'code', lengths) : undefined;
    if (isShared && byCode === undefined && !isVisible(node)) byCode = nearbyCurrency(node, detection, 'hidden', lengths);
    if (byCode) return byCode;
    const byPage = page.resolve(detection);
    if (byPage !== undefined) return byPage;
    if (byCode === null) return null;
    const bySign = nearbyCurrency(node, detection, 'sign', lengths);
    if (bySign !== undefined) return bySign;
    const proven = detection.currencies.filter(currency => page.usesCurrency(currency));
    return proven.length === 1 && !detection.currencies.includes('USD') ? proven[0] : chooseDetectedCurrency(detection, settings);
  }

  /** "EUR 383,12" in the header of a Hungarian news site is the rate of the day, not a price. */
  function isRateOfTheDay({ amount, original }, currency) {
    const home = page.homeCurrency;
    if (!home || home === currency || !/\d[.,](?!(?:00|99)(?!\d))\d{2,4}(?!\d)/.test(original)) return false;
    const rate = rateOf(home, rates) / rateOf(currency, rates);
    return Math.abs(amount / rate - 1) < 0.03 && (rate > 50 || EXPLICIT_CODE.test(original));
  }

  const HAS_CENTS = /\d[.,]\d{2,4}(?!\d)/;

  /**
   * "USD 82,37" next to "EUR 90,25" are rates of the day: their amounts differ just as the two
   * currencies do. The same price in two currencies has it the other way round.
   */
  function areRates(first, second) {
    if (first.currencies.length > 1 || second.currencies.length > 1) return false;
    if (!HAS_CENTS.test(first.original) || !HAS_CENTS.test(second.original)) return false;
    const unit = rateOf(first.currencies[0], rates) / rateOf(second.currencies[0], rates);
    const ratio = second.amount / first.amount;
    return unit !== 1 && Math.abs(ratio / unit - 1) < 0.025 && Math.abs(ratio * unit - 1) > 0.025;
  }

  const MAX_RATES_APART = 6;

  /** "1 EUR" | "=" | "366.27 HUF" */
  function areEqual(job, first, second) {
    return job.equalSigns.some(index => index >= first.index && index <= second.index) &&
      [first, second].some(({ detection }) => /^10{0,3}$/.test(detection.amount)) &&
      first.detection.currencies[0] !== second.detection.currencies[0];
  }

  /** Mark the rates among all prices that were read. */
  function findRates(job) {
    let previous = null;
    for (const { index, detections } of job.found) {
      for (const detection of detections) {
        if (previous && index - previous.index <= MAX_RATES_APART &&
          (areRates(previous.detection, detection) || areEqual(job, previous, { index, detection }))) {
          previous.detection.isRate = true;
          detection.isRate = true;
        }
        previous = { index, detection };
      }
    }
  }

  /** What stands on the page instead of a price, or null when the price stays. */
  function replacementFor(node, detection, lengths) {
    const { original } = detection;
    if (detection.isRate) return leave(node, original, 'exchange rate');
    const currency = resolveCurrency(node, detection, lengths);
    if (!currency) return leave(node, original, 'money without a rate, or two currencies nearby');
    if (currency === settings.targetCurrency) return leave(node, original, `already ${currency}`);
    const amount = convertAmount(detection.amount, currency, settings.targetCurrency, rates);
    if (amount === null) return leave(node, original, `no rate for ${currency}`);
    if (isRateOfTheDay(detection, currency)) return leave(node, original, 'exchange rate of the day');
    const options = { ...detection, outputFormat: settings.outputFormat };
    const mayBeShort = settings.shortAmounts && !detection.compact;
    return {
      start: detection.start,
      end: detection.end,
      value: formatConvertedPrice(amount, settings.targetCurrency, options),
      short: mayBeShort ? formatConvertedPrice(amount, settings.targetCurrency, { ...options, short: true }) : null,
      original: original.replace(/([$£¥฿₠-₿])\n/g, '$1').replace(/\s+/g, ' '),
      currency,
    };
  }

  /** "Original: $10, $20 (USD)", and the whole amounts when `values` has short ones */
  function describeOriginals(replacements, values) {
    const parts = replacements.map(({ original, currency }, index) => (
      replacements[index + 1]?.currency === currency ? original : `${original} (${currency})`
    ));
    const whole = replacements.filter(({ value }, index) => value !== values[index]).map(({ value }) => value);
    return `Original: ${parts.join(', ')}${whole.length ? `\nIn full: ${whole.join(', ')}` : ''}`;
  }

  // "$800" is four letters long, "283,636 Ft" ten.
  const MUCH_LONGER = 1.5;
  const SENTENCE_LENGTH = 25;

  /** A sentence has room for any amount. A button or a price tag does not. */
  function isInSentence(node, source, replacements) {
    let around = source.trim().length;
    for (const { original } of replacements) around -= original.length;
    // "The laptop costs" | "$800" | "in most shops"
    for (const { previousSibling, nextSibling } of [node, node.parentNode]) {
      if (previousSibling?.nodeType === Node.TEXT_NODE) around += previousSibling.nodeValue.trim().length;
      if (nextSibling?.nodeType === Node.TEXT_NODE) around += nextSibling.nodeValue.trim().length;
    }
    return around > SENTENCE_LENGTH;
  }

  /**
   * Put a group together. The whole amounts stand on the page, or short ones ("284k Ft") in
   * place of much shorter prices. When the place turns out to be too small, `fitAll` takes
   * the short ones too.
   * @param {(values: string[]) => string[]} place - puts an amount for each replacement into the texts of the nodes
   */
  function createGroup(nodes, replacements, hasRoom, place) {
    const values = replacements.map(({ value, short, original }) => (
      short && !hasRoom && value.length > original.length * MUCH_LONGER ? short : value
    ));
    const shortest = replacements.map(({ value, short }) => short || value);
    const canShorten = shortest.some((value, index) => value !== values[index]);
    const texts = place(values);
    const shorter = canShorten ? place(shortest) : [];
    return {
      parts: nodes.map((node, index) => ({ node, source: sourceOf(node), shown: texts[index], shorter: shorter[index] })),
      prices: replacements.length,
      label: describeOriginals(replacements, values),
      shorterLabel: canShorten ? describeOriginals(replacements, shortest) : null,
      isSplit: nodes.length > 1,
    };
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  const HAS_DIGIT = /\d/;
  const STARTS_WITH_NUMBER = /^[.,]?\d/;
  const ENDS_WITH_NUMBER = /\d(?:[.,]?[-–—]{1,2}|[.,])?$/;
  const EQUALS = /^[=≈]|[=≈]$/;
  const CENTS = /^(?:[.,]\d{1,2}(?!\d)|[.,]$|\d{2}(?!\d)|€\d{2}$|[.,]?[-–—]{1,2}$)/;

  /** Texts that a script or a user took over, so we leave them alone. */
  const abandoned = new WeakSet();

  function createJob(roots) {
    updatePage();
    const texts = [];
    for (const root of roots) collectTexts(root, texts);
    return {
      texts, since: performance.now(), read: 0, previous: null, words: new Map(), splits: [], found: [], equalSigns: [],
      written: 0, splitsWritten: 0, claimed: new Set(), lengths: new Map(),
    };
  }

  function collectTexts(root, texts) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = root; node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement;
        if ((!parent || !SKIPPED_TAGS.has(parent.localName)) && !abandoned.has(node)) texts.push(node);
      } else if (node.shadowRoot && !watched.has(node.shadowRoot)) {
        watch(node.shadowRoot);
        collectTexts(node.shadowRoot, texts);
      }
    }
  }

  function detect(text, loose = false) {
    return CurrencyDetector.detectAll(text, { numberFormat: settings.numberFormat, page: page, loose });
  }

  /** Read one text: which prices it holds, and whether it continues the text before. */
  function readText(job, node) {
    const own = sourceOf(node);
    if (!own.trim()) return;
    const word = wordOf(node, job.words);
    if (word?.isRead) return;
    if (word) word.isRead = true;
    const source = word ? word.text : own;
    const text = source.trim();
    if (source.length > MAX_TEXT_LENGTH) {
      log?.note(node, 'text too long');
      return;
    }
    if (!groups.has(node) && outputs.has(source)) {
      const original = outputs.get(source);
      if (original && !isOffLimits(node)) {
        const { prices, label } = original;
        show({ parts: [{ node, source: original.source, shown: source }], prices, label });
      }
      job.previous = null;
      return;
    }

    const previous = job.previous;
    const detections = HAS_DIGIT.test(text) ? detect(source, true) : [];
    const letters = word?.letters || [node];
    if (log && !detections.length) letters.forEach(letter => log.note(letter, 'no price seen'));
    const current = {
      first: letters[0],
      last: letters[letters.length - 1],
      text,
      startPrice: detections[0]?.start === source.indexOf(text) ? detections[0] : null,
      endPrice: detections[detections.length - 1]?.end === source.trimEnd().length ? detections[detections.length - 1] : null,
    };
    job.previous = current;

    // "129" | ",99 zł": on its own the second text would read as 99 zł.
    const continuesNumber = previous && /^[.,]\d/.test(text) && /\d$/.test(previous.text);
    if (continuesNumber && detections[0]?.start <= source.indexOf(text) + 1) {
      detections.shift();
      job.splits.push({ first: previous.last, second: current.first });
    }
    if (word) {
      detections.forEach(({ start, end }) => job.splits.push({ first: letters[start], second: letters[end - 1] }));
    } else if (detections.length && !isConverted(node)) {
      job.found.push({ node, source, detections, index: job.read });
    }
    for (const { sure, currencies, original } of detections) {
      if (!sure || currencies.length > 1) continue;
      page.noteCurrency(currencies[0]);
      nameCurrency(node, currencies[0], EXPLICIT_CODE.test(original) ? 'code' : 'sign');
    }
    if (EQUALS.test(text)) job.equalSigns.push(job.read);
    if (text.length === 3) {
      const code = CurrencyDetector.readCode(text) || (CurrencyMarks.foreignDollarCodes.has(text) ? NO_RATE : null);
      if (code) nameCurrency(node, code, 'code');
    }

    if (previous && belongsTogether(previous, current)) addPair(job, previous, current);
    // "129" | ",-" | "€": the sign belongs to a number that started earlier.
    if (previous && !previous.endPrice && ENDS_WITH_NUMBER.test(previous.text) && CENTS.test(text)) current.text = previous.text + text;
  }

  /** "$" and "40", "1 299" and "Ft", "$40" and ".99", "$40" and "CAD", "$1.7" and "trillion" */
  function belongsTogether(previous, { text, startPrice }) {
    const { endPrice } = previous;
    if (endPrice && CENTS.test(text) && !/[.,]\d{1,2}\D*$/.test(endPrice.original)) return true;
    if (endPrice && !endPrice.compact && CurrencyDetector.startsWithMultiplier(text)) return true;
    if (/^[,.:][-–—]$/.test(text) && /\d$/.test(previous.text)) return !endPrice; // "899" | ",-"
    if (startPrice) return startPrice.currencies.length > 1 && startPrice.currencies.includes(CurrencyDetector.readCode(previous.text));
    if (STARTS_WITH_NUMBER.test(text)) return !endPrice && CurrencyDetector.endsWithMark(previous.text);
    return ENDS_WITH_NUMBER.test(previous.text) && CurrencyDetector.startsWithMark(text);
  }

  /** Is a text hidden by itself, while the other one can show? */
  function isHiddenBeside(node, other) {
    if (node.parentElement?.checkVisibility() !== false) return false;
    for (let element = node.parentElement; element && !element.contains(other); element = element.parentElement) {
      if (getComputedStyle(element).display === 'none') return true;
    }
    return false;
  }

  /** A hidden price, meant for another screen size or a script, must not take the "CAD" away from the one that shows. */
  function addPair(job, previous, current) {
    const pair = { first: previous.last, second: current.first };
    const [number, mark] = (HAS_DIGIT.test(current.text) ? [current, previous] : [previous, current]).map(({ first }) => first);
    const isHidden = isHiddenBeside(number, mark) && !isHiddenBeside(mark, number) && !!connection(pair.first, pair.second);
    if (!isHidden) job.splits.push(pair);
    else if (number === current.first) job.previous = previous; // the next text may be the one that shows
  }

  // ---------------------------------------------------------------------------
  // Words that are spelled out, one letter in each element
  // ---------------------------------------------------------------------------

  const ENOUGH_LETTERS = /^(?:\d\d|.{3,})$/s; // "$" | "5" is a split price, "5" | "$" may be a rating and a price level
  const MAX_LETTERS = 60; // "Pay now 1,299.00 kr", but not a whole paragraph

  /**
   * The word or number that a letter is a part of.
   * @param {Map<Text, object|null>} words - what is known already. The site can change its letters, so only for one go.
   * @returns {{ letters: Text[], text: string }|null}
   */
  function wordOf(node, words) {
    if (sourceOf(node).length !== 1) return null;
    if (!words.has(node)) {
      const letters = SplitPrice.lettersAround(node, sourceOf);
      const text = letters.map(sourceOf).join('');
      const isWord = letters.length <= MAX_LETTERS && ENOUGH_LETTERS.test(text) && SplitPrice.isFlowing(letters, sourceOf, isConverted);
      const word = isWord ? { letters, text } : null;
      letters.forEach(letter => words.set(letter, word));
    }
    return words.get(node);
  }

  const shareWord = (first, second, words) => !!words.get(first) && words.get(first) === words.get(second);

  // ---------------------------------------------------------------------------
  // Prices split over several elements
  // ---------------------------------------------------------------------------

  const MAX_SPLIT_LEVELS = 5;
  // A price never crosses these. Other blocks may hold its parts, but not a code in front: "EUR | 383" is mostly a list of rates.
  const BOUNDARIES = new Set(['td', 'th', 'tr', 'li', 'dt', 'dd', 'button', 'body']);
  const PARAGRAPHS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  // "$20" above "USD / month": the code may stand in a paragraph of its own.
  const UNIT_CODE = /^[A-Z]{3}(?=\s*(?:$|[/*(),.;|]|(?:per|a|an|each|pro|par|por|al)\s))/;
  const BLOCKS = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'ul', 'ol', 'dl', 'table', 'form', 'figure']);

  /**
   * How two texts are related: null when they are too far from each other for one price.
   * @returns {{ scope: Element, acrossBlocks: boolean }|null} `scope` is the closest element around both
   */
  function connection(first, second) {
    const mayCrossParagraphs = UNIT_CODE.test(sourceOf(second).trim());
    let acrossBlocks = false;
    const crosses = (element, level) => {
      if (level >= MAX_SPLIT_LEVELS || BOUNDARIES.has(element.localName)) return false;
      const isParagraph = PARAGRAPHS.has(element.localName);
      if (isParagraph || BLOCKS.has(element.localName)) acrossBlocks = true;
      return !isParagraph || mayCrossParagraphs;
    };
    let scope = first.parentElement;
    for (let level = 0; scope && !scope.contains(second); level++, scope = scope.parentElement) {
      if (!crosses(scope, level)) return null;
    }
    if (!scope) return null;
    let element = second.parentElement;
    for (let level = 0; element !== scope; level++, element = element.parentElement) {
      if (!crosses(element, level)) return null;
    }
    return { scope, acrossBlocks };
  }

  /** "2" | "€" | "20": the sign belongs to the number that stands closer to it in the page. */
  function belongsElsewhere(first, second, scope) {
    const markIsLast = !HAS_DIGIT.test(sourceOf(second));
    const mark = markIsLast ? second : first;
    if (HAS_DIGIT.test(sourceOf(mark))) return false;
    const other = nextText(mark, markIsLast ? 'nextNode' : 'previousNode');
    if (!other || !(markIsLast ? STARTS_WITH_NUMBER : ENDS_WITH_NUMBER).test(sourceOf(other).trim())) return false;
    const closer = markIsLast ? connection(mark, other) : connection(other, mark);
    return !!closer && closer.scope !== scope && scope.contains(closer.scope);
  }

  function nextText(node, step) {
    const walker = document.createTreeWalker(node.getRootNode(), NodeFilter.SHOW_TEXT);
    walker.currentNode = node;
    let next = walker[step]();
    while (next && !sourceOf(next).trim()) next = walker[step]();
    return next;
  }

  const MAX_SKIPPED = 5;

  /** The texts around a pair that may belong to the same price: "-", "US", "$", "1", ",", "299", ".", "99" */
  function gatherPieces(first, second, words) {
    const lettersOf = node => wordOf(node, words)?.letters || [node];
    const number = HAS_DIGIT.test(sourceOf(second)) ? second : first;
    /** The next text in one direction. Texts that do not show together with the number are passed over. */
    const nextPiece = (nodes, isForward) => {
      let piece = nodes;
      for (let skipped = 0; skipped <= MAX_SKIPPED; skipped++) {
        const next = isForward ? nextText(piece[piece.length - 1], 'nextNode') : nextText(piece[0], 'previousNode');
        if (!next || !(isForward ? connection(second, next) : connection(next, first))) return [];
        piece = lettersOf(next);
        if (isHiddenBeside(next, number) === isHiddenBeside(number, next)) return piece;
      }
      return [];
    };

    const nodes = [...lettersOf(first)];
    if (!nodes.includes(second)) nodes.push(...lettersOf(second));
    for (let count = 0; count < 3; count++) nodes.unshift(...nextPiece(nodes, false));
    for (let count = 0; count < 5; count++) nodes.push(...nextPiece(nodes, true));
    return nodes;
  }

  /**
   * "1" | "2" | "9": digits of one number in elements of their own, which we cannot read safely.
   * A number that has cents already does not go on. Digits outside of the element that holds the
   * price are another number: the "3" of a shopping cart next to "679,00 kr.".
   */
  function touchesDigits(original, nodes, texts, first, last, words) {
    let scope = nodes[first].parentElement;
    while (scope && !scope.contains(nodes[last])) scope = scope.parentElement;
    const isGlued = (left, right) => /\d$/.test(sourceOf(nodes[left])) && /^\d/.test(sourceOf(nodes[right])) &&
      !shareWord(nodes[left], nodes[right], words) && scope?.contains(nodes[left]) && scope.contains(nodes[right]) &&
      nodes[left].parentElement !== nodes[right].parentElement && !connection(nodes[left], nodes[right])?.acrossBlocks;
    if (last + 1 < nodes.length && /^\d+$/.test(texts[last + 1]) && !HAS_CENTS.test(original) && isGlued(last, last + 1)) return true;
    return first > 0 && /^\d{1,3}$/.test(texts[first - 1]) && /^\d(?:\d{2})?(?!\d)/.test(texts[first]) && isGlued(first - 1, first);
  }

  const WRITTEN_LIKE_MONEY = /\d[.,]\d{2}(?!\d)|\d[.,:][-–—]|\d[.,'’ \u00a0\u202f]\d{3}(?!\d)/;

  /** Texts of different elements only seem to form a price more often than words of one text do. */
  function isSuspiciousSplit({ original, symbol, currencies }, pieces, texts, nodes, words) {
    const [first] = pieces;
    const last = pieces[pieces.length - 1];
    if (touchesDigits(original, nodes, texts, first, last, words)) return true;
    if (shareWord(nodes[first], nodes[last], words)) return false;
    const markFirst = !/^[-+(]?\d/.test(original);
    if (/[$£¥￥฿₠-₿円元원]/.test(original)) {
      // "4.5" | "$" is a rating and a price level.
      return !markFirst && (/^\d[.,]\d\s*[$£¥฿₠-₿]$/.test(original) || (/^\d+\s*\$$/.test(original) && page.decimalMark !== ','));
    }

    const acrossBlocks = pieces.slice(1).some(index => connection(nodes[index - 1], nodes[index]).acrossBlocks);
    // "EUR" above "383.12" is mostly a list of rates.
    if ((markFirst && acrossBlocks && CurrencyDetector.readCode(symbol)) || /[.,]\d{4}/.test(original)) return true;
    if (WRITTEN_LIKE_MONEY.test(original)) return false;
    // "Prices in EUR" | "2 items"
    if (markFirst && /\s/.test(texts[first].slice(0, -symbol.length).trim())) return true;
    if (currencies.some(currency => page.usesCurrency(currency))) return false;
    // "36" | "Kr" | "Krypton", "PHP" | "12 years"
    return acrossBlocks || symbol === 'Kr' || symbol === 'KR' || CurrencyMarks.codesLikeWords.has(symbol);
  }

  /** Read the texts of several elements as one. Null when that gives no price with both parts of the pair. */
  function readPieces(nodes, first, second, words) {
    const texts = nodes.map(node => sourceOf(node).trim() || sourceOf(node)); // a word can have a space
    const joined = SplitPrice.join(
      texts,
      index => SplitPrice.isRaised(nodes[index], nodes[index - 1]),
      index => shareWord(nodes[index - 1], nodes[index], words),
    );
    const detections = detect(joined.text);
    const main = detections.find((detection) => {
      const indexes = SplitPrice.touched(joined, detection);
      return indexes.includes(nodes.indexOf(first)) && indexes.includes(nodes.indexOf(second));
    });
    return main ? { nodes, texts, joined, detections, main } : null;
  }

  function convertSplit(job, { first, second }) {
    if (job.claimed.has(first) && job.claimed.has(second)) return null;
    if (!first.isConnected || !second.isConnected) return null;
    const words = new Map();
    const pair = log && [...new Set([first, second].map(node => wordOf(node, words)?.text || sourceOf(node).trim()))].join(' | ');
    const link = connection(first, second);
    if (!link) return leave(first, pair, 'too far from each other');
    if (belongsElsewhere(first, second, link.scope)) return leave(first, pair, 'the sign belongs to another number');
    if (isOffLimits(first) || isOffLimits(second)) return leave(first, pair, 'code, or a place to write');

    const around = gatherPieces(first, second, words);
    const reading = readPieces(around, first, second, words) ||
      readPieces(around.filter(node => link.scope.contains(node)), first, second, words);
    if (!reading) return leave(first, pair, 'no price when read together');

    const { nodes, texts, joined, detections, main } = reading;
    const pieces = SplitPrice.touched(joined, main);
    const isDone = pieces.every(index => isConverted(nodes[index]));
    if (pieces.some(index => job.claimed.has(nodes[index]))) return isDone ? null : leave(first, pair, 'a part of another price');
    const isRate = detections.some(other => other !== main && (areRates(main, other) || areRates(other, main)));
    if (isRate || isSuspiciousSplit(main, pieces, texts, nodes, words)) {
      // What stands around it came later: "$" | "1" has become "$" | "1" | "8" | "0".
      if (isDone) pieces.forEach(index => groups.has(nodes[index]) && release(groups.get(nodes[index])));
      return leave(first, pair, isRate ? 'exchange rates' : 'does not look like one price');
    }
    if (isDone) return null; // nothing changed since
    if (main.currencies.length === 1) page.noteCurrency(main.currencies[0]);

    // A second price in the same elements ("$" | "10 - 20") goes along.
    const replacements = detections
      .filter(detection => SplitPrice.touched(joined, detection).every(index => pieces.includes(index)))
      .map(detection => replacementFor(nodes[pieces[0]], detection, job.lengths));
    pieces.forEach(index => job.claimed.add(nodes[index]));
    if (replacements.includes(null)) return null;

    return createGroup(pieces.map(index => nodes[index]), replacements, false, (values) => {
      const results = SplitPrice.distribute(texts, joined, replacements.map((replacement, index) => ({ ...replacement, value: values[index] })));
      return pieces.map(index => sourceOf(nodes[index]).replace(texts[index], () => results[index]));
    });
  }

  // ---------------------------------------------------------------------------
  // Writing
  // ---------------------------------------------------------------------------

  function convertText(job, { node, source, detections }) {
    if (job.claimed.has(node) || !node.isConnected || sourceOf(node) !== source || isConverted(node)) return null;
    if (isOffLimits(node)) return leave(node, detections[0].original, 'code, or a place to write');

    // Proof for an unclear mark may have turned up after the text was read.
    const sure = detections.every(detection => detection.sure) ? detections : detect(source);
    if (log && sure !== detections) {
      detections.filter(({ start }) => !sure.some(price => price.start === start))
        .forEach(({ original }) => leave(node, original, 'needs proof that the page uses this currency'));
    }
    const replacements = sure.map(detection => replacementFor(node, detection, job.lengths)).filter(Boolean);
    if (!replacements.length) return null;
    return createGroup([node], replacements, isInSentence(node, source, replacements), (values) => {
      let shown = '';
      let position = 0;
      replacements.forEach(({ start, end }, index) => {
        shown += source.slice(position, start) + values[index];
        position = end;
      });
      return [shown + source.slice(position)];
    });
  }

  const MANY_TEXTS = 20;

  /** Work on a job until it is done or the time is up. @returns {boolean} done */
  function advance(job, hasTime) {
    while (job.read < job.texts.length) {
      readText(job, job.texts[job.read++]);
      if (job.read === job.texts.length) findRates(job);
      if (job.read % 25 === 0 && !hasTime()) return false;
    }

    const converted = [];
    let steps = 0;
    const isTimeUp = () => ++steps % 10 === 0 && !hasTime();
    let done = true;
    while (done && job.splitsWritten < job.splits.length && hasRoom()) {
      const group = convertSplit(job, job.splits[job.splitsWritten++]);
      if (group) converted.push(group);
      if (isTimeUp()) done = false;
    }
    while (done && job.written < job.found.length && hasRoom()) {
      const group = convertText(job, job.found[job.written++]);
      if (group) converted.push(group);
      if (isTimeUp()) done = false;
    }
    showAll(converted);
    if (done && job.texts.length >= MANY_TEXTS) log?.add('read', { texts: job.texts.length, took: Math.round(performance.now() - job.since) });
    return done;
  }

  function showAll(converted) {
    if (!converted.length) return;
    const before = converted.map(measure);
    converted.forEach(show);
    observer?.takeRecords(); // our own changes
    converted.forEach((group, index) => {
      if (before[index]) unfitted.push({ group, before: before[index] });
    });
    // Nothing is painted in a hidden tab, so the list would only grow there.
    if (unfitted.length > MAX_UNFITTED) unfitted = unfitted.filter(({ group }) => live.has(group.reference));
    if (unfitted.length && !fitHandle) fitHandle = requestAnimationFrame(fitAll);
  }

  // ---------------------------------------------------------------------------
  // Fitting longer amounts into tight boxes
  // ---------------------------------------------------------------------------

  const MIN_FONT_RATIO = 0.6;
  const MIN_FONT_SIZE_PX = 9;
  const MAX_UNFITTED = 1000;
  // An amount can also push away what stands next to it, which shows in the boxes further out.
  const BOXES_AROUND = 3;
  const NEW_LINE_RATIO = 1.5;
  const MIN_BOX_WIDTH_PX = 5; // smaller ones hide a text for screen readers
  let unfitted = [];
  let fitHandle = null;
  let measuringRange = null;

  /** The text that carries the converted amount. */
  function mainNode(group) {
    return (group.parts.find(({ shown }) => HAS_DIGIT.test(shown)) || group.parts[0]).node;
  }

  /** The element that holds nothing but the amount. */
  function elementOf(group) {
    const node = mainNode(group);
    const element = node.parentElement;
    return element?.textContent.trim() === node.nodeValue.trim() ? element : null;
  }

  /** Width of the price and how full its boxes are, from the inside out. Null when it is not on screen. */
  function measure(group) {
    const node = mainNode(group);
    measuringRange ||= document.createRange();
    measuringRange.selectNodeContents(node);
    const { width } = measuringRange.getBoundingClientRect();
    if (!width) return null;
    let box = node.parentElement;
    for (let level = 0; box && !box.clientWidth && level < 5; level++) box = box.parentElement;
    if (!box || box.clientWidth < MIN_BOX_WIDTH_PX) return null;
    const boxes = [];
    while (box && box !== document.body && box !== document.documentElement && boxes.length < (group.shorterLabel ? BOXES_AROUND : 1)) {
      const { clientWidth, clientHeight } = box;
      boxes.push({ height: clientHeight, overflowX: box.scrollWidth - clientWidth, overflowY: box.scrollHeight - clientHeight });
      box = box.parentElement;
    }
    return boxes.length ? { width, boxes } : null;
  }

  function isTooWide(before, after) {
    return after.overflowX > 1 && after.overflowX > before.overflowX + 1;
  }

  function isTooHigh(before, after) {
    return after.overflowY > 1 && before.overflowY <= 1;
  }

  /** Does the amount stick out, push something out of a box or start a new line? */
  function isCrowded(before, after) {
    return isTooWide(before.boxes[0], after.boxes[0]) || before.boxes.some((was, index) => {
      const is = after.boxes[index];
      const hasNewLine = was?.height > 0 && is?.height >= was.height * NEW_LINE_RATIO;
      return !!is && (hasNewLine || isTooHigh(was, is) || (is.overflowX > 1 && was.overflowX <= 1));
    });
  }

  /** An amount that no longer fits where the original price did is written shorter, then smaller. */
  function fitAll() {
    fitHandle = null;
    const measured = [];
    for (const { group, before } of unfitted) {
      if (!live.has(group.reference) || !(group.shorterLabel || elementOf(group))) continue;
      const after = measure(group);
      if (after) measured.push({ group, before, after });
    }
    unfitted = [];

    const crowded = measured.filter(({ group, before, after }) => group.shorterLabel && isCrowded(before, after));
    if (crowded.length) {
      crowded.forEach(({ group }) => shorten(group));
      observer?.takeRecords(); // our own changes
      for (const entry of measured) entry.after = measure(entry.group);
    }

    const tight = [];
    for (const { group, before, after } of measured) {
      if (!after) continue;
      const [was, is] = [before.boxes[0], after.boxes[0]];
      const tooHigh = isTooHigh(was, is);
      if (!tooHigh && !isTooWide(was, is)) continue;
      const element = elementOf(group);
      const ratio = tooHigh ? before.width / after.width : (after.width - is.overflowX) / after.width;
      if (element && ratio < 1) {
        tight.push({ group, element, ratio: Math.max(ratio, MIN_FONT_RATIO), size: parseFloat(getComputedStyle(element).fontSize) });
      }
    }
    for (const { group, element, ratio, size } of tight) {
      group.fitted = element;
      group.siteFontSize = element.style.fontSize;
      element.style.fontSize = `${Math.max(size * ratio, Math.min(size, MIN_FONT_SIZE_PX)).toFixed(1)}px`;
    }
  }

  // ---------------------------------------------------------------------------
  // The original price on hover
  // ---------------------------------------------------------------------------

  let hovered = null;

  function onPointerOver(event) {
    const element = event.composedPath()[0];
    if (hovered?.element === element) return;
    clearHover();
    if (element.nodeType !== Node.ELEMENT_NODE) return;
    for (const child of element.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !isConverted(child)) continue;
      const group = groups.get(child);
      hovered = { element, group, label: group.label, title: element.getAttribute('title') };
      element.setAttribute('title', group.label);
      return;
    }
  }

  function clearHover() {
    if (!hovered) return;
    const { element, label, title } = hovered;
    hovered = null;
    if (element.getAttribute('title') !== label) return; // the site changed it meanwhile
    if (title === null) element.removeAttribute('title');
    else element.setAttribute('title', title);
  }

  // ---------------------------------------------------------------------------
  // Scheduling
  // ---------------------------------------------------------------------------

  /** The job that is being worked on, and what to read after it. */
  let job = null;
  const waiting = new Set();
  let idleHandle = null;

  function schedule() {
    if (idleHandle !== null || (!job && !waiting.size)) return;
    idleHandle = window.requestIdleCallback(recorded((deadline) => {
      idleHandle = null;
      const end = performance.now() + SLICE_MS;
      const hasTime = () => performance.now() < end || (!deadline.didTimeout && deadline.timeRemaining() > 2);
      while ((job || waiting.size) && hasTime()) {
        if (!job) {
          job = createJob(outermost(waiting));
          waiting.clear();
        }
        if (advance(job, hasTime)) job = null;
      }
      schedule();
    }), { timeout: IDLE_TIMEOUT_MS });
  }

  /** Mistakes of our own go into the recording too. */
  function recorded(callback) {
    return (...args) => {
      try {
        callback(...args);
      } catch (error) {
        log?.addError(error);
        throw error;
      }
    };
  }

  /** Without the nodes that left the page or lie inside another one. */
  function outermost(nodes) {
    return [...nodes].filter((node) => {
      if (!node.isConnected) return false;
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (nodes.has(parent)) return false;
      }
      return true;
    });
  }

  let allowance = IMMEDIATE_MS;
  let allowanceAt = 0;

  /** Convert new content now, so that its original prices never show, unless the page changes too much. */
  function scanNow(roots) {
    const start = performance.now();
    allowance = Math.min(IMMEDIATE_MS, allowance + (start - allowanceAt) * IMMEDIATE_REFILL);
    if (job || waiting.size || allowance < 1) {
      roots.forEach(root => waiting.add(root));
    } else {
      const now = createJob(roots);
      if (!advance(now, () => performance.now() < start + allowance)) job = now;
      allowanceAt = performance.now();
      allowance = Math.max(0, allowance - (allowanceAt - start));
    }
    schedule();
  }

  // ---------------------------------------------------------------------------
  // Following the page
  // ---------------------------------------------------------------------------

  let observer = null;
  let watched = new WeakSet();
  /** Groups whose text the site has written again, waiting until it settles. */
  const unsettled = new Set();
  let settleTimer = null;
  let settleSince = 0;
  /** How often a site wrote the same text in one go, to notice a script that fights back. */
  const rewrites = new WeakMap();
  const MAX_REWRITES = 10;
  const REWRITES_WITHIN_MS = 50;

  function watch(root) {
    watched.add(root);
    observer?.observe(root, OBSERVED);
  }

  function isFight(node) {
    const now = performance.now();
    const record = rewrites.get(node);
    if (!record || now - record.since > REWRITES_WITHIN_MS) {
      rewrites.set(node, { since: now, count: 1 });
      return false;
    }
    return ++record.count > MAX_REWRITES;
  }

  /** The site wrote a new text over a converted price. Keep the old amount on screen until the new one settles. */
  function onRewrite(node, group) {
    const part = partOf(node);
    if (node.nodeValue === part.shown) return;
    log?.addText('site wrote', node, { was: part.source, now: node.nodeValue });
    if (node.nodeValue !== part.source) unsettle(group);
    if (isFight(node)) {
      log?.addText('gave up', node, { now: node.nodeValue });
      const text = node.nodeValue;
      release(group);
      node.nodeValue = text;
      abandoned.add(node);
      log?.note(node, 'given up, the site insists on its text');
      return;
    }
    part.source = node.nodeValue;
    node.nodeValue = part.shown;
  }

  /** The site replaced the text node of a converted price: the new node takes the place of the old one. */
  function adopt(node, group) {
    const [part] = group.parts;
    log?.addText('site replaced', node, { was: part.source, now: node.nodeValue });
    if (node.nodeValue !== part.source) unsettle(group);
    groups.delete(part.node);
    part.node = node;
    part.source = node.nodeValue;
    groups.set(node, group);
    node.nodeValue = part.shown;
  }

  function unsettle(group) {
    const now = performance.now();
    if (!unsettled.size) settleSince = now;
    unsettled.add(group);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(recorded(settle), Math.min(SETTLE_MS, Math.max(0, settleSince + SETTLE_MAX_MS - now)));
  }

  function settle() {
    const nodes = [...unsettled].filter(group => live.has(group.reference)).flatMap((group) => {
      release(group);
      return group.parts.map(part => part.node);
    });
    unsettled.clear();
    // All in one go: the originals are back for a moment and must not be painted.
    advance(createJob(outermost(new Set(nodes.filter(node => node.isConnected).map(widen)))), () => true);
    observer?.takeRecords();
  }

  const ONLY_NUMBER = /^[\d.,'’\s–—-]+$/;

  /**
   * What to read when these nodes are new. A text that a price can go on from or into, like
   * "25" next to an old "$", is read with what is around it. A number alone is nothing.
   */
  function withSurroundings(nodes) {
    const roots = new Set();
    const words = new Map();
    for (const node of nodes) {
      if (!node.isConnected) continue;
      const isText = node.nodeType === Node.TEXT_NODE;
      if (!isText && !isSmall(node)) {
        roots.add(node);
        continue;
      }
      const letter = isText ? node : SplitPrice.letterIn(node, sourceOf);
      const word = letter && wordOf(letter, words);
      const text = (word ? word.text : isText ? sourceOf(node) : node.textContent).trim();
      if (text && touchesPrice(word?.letters || [node], text)) roots.add(widen(node));
      else if (word || !ONLY_NUMBER.test(text)) roots.add(node); // any letter leads to its whole word
    }
    return outermost(roots);
  }

  /** Can the text before or after these new nodes belong to the same price? */
  function touchesPrice(nodes, text) {
    let last = nodes[nodes.length - 1];
    while (last.lastChild) last = last.lastChild;
    const previous = nextText(nodes[0], 'previousNode');
    const next = nextText(last, 'nextNode');
    if (ONLY_NUMBER.test(text) && (groups.has(previous) || groups.has(next))) return true;
    return (!!previous && goesOn(sourceOf(previous).trim(), text)) || (!!next && goesOn(text, sourceOf(next).trim()));
  }

  /** "$" | "40", "40" | "€", "$40" | "99", "$1.7" | "trillion", "CAD" | "$40": can a price go on from one text into the next? */
  function goesOn(left, right) {
    if (STARTS_WITH_NUMBER.test(right) && (/^[.,]$/.test(left) || CurrencyDetector.endsWithMark(left))) return true;
    if (HAS_DIGIT.test(right) && CurrencyDetector.readCode(left)) return true;
    if (CENTS.test(right) && /\d\s?€$/.test(left)) return true;
    return ENDS_WITH_NUMBER.test(left) &&
      (CENTS.test(right) || CurrencyDetector.startsWithMark(right) || CurrencyDetector.startsWithMultiplier(right));
  }

  function widen(node) {
    let root = node;
    for (let level = 0; level < 3; level++) {
      const parent = root.parentElement;
      if (!parent || BOUNDARIES.has(root.localName) || !isSmall(parent)) break;
      root = parent;
    }
    return root;
  }

  function isSmall(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
    let length = 0;
    for (let count = 0; walker.nextNode(); count++) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) length += node.nodeValue.length;
      if (count > 40 || length > 120) return false;
    }
    return true;
  }

  function onMutations(records) {
    const added = new Set();
    const tooltip = document.getElementById(TOOLTIP_ID);
    for (const record of records) {
      if (tooltip?.contains(record.target)) continue;
      if (record.type === 'characterData') {
        const group = groups.get(record.target);
        if (group) {
          onRewrite(record.target, group);
        } else {
          log?.addRewrite(record.target);
          added.add(record.target);
        }
        continue;
      }

      log?.addSiteChange(record);
      let replaced = null;
      for (const node of record.removedNodes) {
        if (node.isConnected) continue;
        const group = groups.get(node);
        if (group && group.parts.length === 1) replaced = group;
        else releaseBrokenSplits(node, added);
      }
      for (const node of record.addedNodes) {
        if (!node.isConnected || node === tooltip) continue;
        if (node.nodeType === Node.TEXT_NODE && replaced && !groups.has(node)) {
          adopt(node, replaced);
          replaced = null;
        } else if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.ELEMENT_NODE) {
          added.add(node);
        }
      }
    }

    if (added.size) scanNow(withSurroundings(added));
    observer.takeRecords();
  }

  /** The site took away one part of a split price. The others get their text back and are read again. */
  function releaseBrokenSplits(removed, added) {
    if (removed.nodeType === Node.ELEMENT_NODE && !isSmall(removed)) return;
    const walker = document.createTreeWalker(removed, NodeFilter.SHOW_TEXT);
    for (let node = removed; node; node = walker.nextNode()) {
      const group = groups.get(node);
      if (!group?.isSplit) continue;
      const left = group.parts.filter(part => part.node.isConnected);
      if (!left.length) continue;
      release(group);
      left.forEach(part => added.add(part.node));
    }
  }

  /** Shadow roots that were attached after we passed by. No event tells about them. */
  function findLateShadowRoots() {
    if (!running) return;
    const late = [];
    for (const element of document.querySelectorAll('*')) {
      if (!element.shadowRoot || watched.has(element.shadowRoot)) continue;
      watch(element.shadowRoot);
      late.push(element.shadowRoot);
    }
    if (!late.length) return;
    log?.add('found late', { shadowRoots: late.length });
    scanNow(late);
  }

  // ---------------------------------------------------------------------------
  // Starting and stopping
  // ---------------------------------------------------------------------------

  const REACT_ON_SERVER = [
    '#__next', '#___gatsby', '[data-reactroot]', 'script[src*="/_next/"]', 'script[src*="/entry.client"]',
  ].join(', ');
  const REACT_SERVER_DATA = /__(?:remixContext|reactRouterContext|staticRouterHydrationData)\b/;

  function isRenderedByReact() {
    return !!document.querySelector(REACT_ON_SERVER) ||
      [...document.scripts].some(script => !script.src && REACT_SERVER_DATA.test(script.textContent.slice(0, 200)));
  }

  /** React builds a page again when a text is not the one it expects. Other frameworks only correct the text. */
  function whenPageIsReady(callback) {
    if (document.readyState === 'complete' || !isRenderedByReact()) {
      callback();
      return;
    }
    let called = false;
    const once = () => {
      if (called) return;
      called = true;
      callback();
    };
    window.addEventListener('load', () => setTimeout(once, SETTLE_MS), { once: true });
    setTimeout(once, HYDRATION_MAX_WAIT_MS);
  }

  function shouldBeEnabled() {
    return !!rates && shouldLoadPageScannerRates(settings, getSiteHostname(window.location)) &&
      !isSensitiveEmbeddedFrame(document, window);
  }

  /** Frames of payment and login providers. */
  function isSensitiveEmbeddedFrame(frameDocument, frameWindow) {
    if (!frameWindow || frameWindow.top === frameWindow.self) return false;
    try {
      return !!frameDocument?.querySelector([
        'input[type="password"]',
        'input[autocomplete="current-password"]',
        'input[autocomplete="new-password"]',
        'input[autocomplete^="cc-"]',
        'input[autocomplete="one-time-code"]',
      ].join(', '));
    } catch {
      return true;
    }
  }

  function start() {
    log?.add('start asked');
    whenPageIsReady(() => {
      if (!enabled || running) return;
      running = true;
      log?.add('start');
      observer = new MutationObserver(recorded(onMutations));
      watched = new WeakSet();
      watch(document);
      document.addEventListener('mouseover', onPointerOver, { capture: true, passive: true });
      waiting.add(document.body);
      schedule();
      if (document.readyState === 'complete') setTimeout(findLateShadowRoots, LATE_SHADOW_ROOTS_MS);
      else window.addEventListener('load', () => setTimeout(findLateShadowRoots, LATE_SHADOW_ROOTS_MS), { once: true });
    });
  }

  function stop() {
    if (!running) return;
    running = false;
    log?.add('stop');
    observer.disconnect();
    observer = null;
    document.removeEventListener('mouseover', onPointerOver, { capture: true });
    cancelWork();
    restoreAll();
  }

  function cancelWork() {
    job = null;
    waiting.clear();
    if (idleHandle !== null) window.cancelIdleCallback(idleHandle);
    idleHandle = null;
    if (fitHandle) cancelAnimationFrame(fitHandle);
    fitHandle = null;
    unfitted = [];
    clearTimeout(settleTimer);
    unsettled.clear();
  }

  /** Put every text back as the site wrote it. */
  function restoreAll() {
    clearHover();
    for (const reference of live) {
      const group = reference.deref();
      if (group) release(group);
    }
    live = new Set();
    priceCount = 0;
    outputs.clear();
    observer?.takeRecords();
  }

  const SETTINGS_THAT_CHANGE_PRICES = [
    'targetCurrency', 'defaultDollarCurrency', 'defaultYenCurrency', 'defaultKrCurrency', 'numberFormat', 'outputFormat',
    'shortAmounts',
    'debugMode', // a recording that starts late has to see every price once
  ];

  /** Start, stop or refresh. Called with the settings and rates at first and after every change. */
  function update(newSettings, newRates) {
    const changed = JSON.stringify(rates) !== JSON.stringify(newRates) ||
      SETTINGS_THAT_CHANGE_PRICES.some(key => settings?.[key] !== newSettings[key]);
    settings = newSettings;
    rates = newRates;
    log = settings.debugMode ? DebugLog : null;
    enabled = shouldBeEnabled();
    if (!enabled) {
      stop();
    } else if (!running) {
      start();
    } else if (changed) {
      log?.add('refresh');
      cancelWork();
      restoreAll();
      scanNow([document.body]);
    }
  }

  /** For the report of the debug mode. */
  function describe() {
    return {
      enabled,
      running,
      hasRates: !!rates,
      isSensitiveFrame: isSensitiveEmbeddedFrame(document, window),
      prices: priceCount,
      waiting: waiting.size + (job ? 1 : 0),
      page: page && page.describe(),
    };
  }

  return {
    update, restoreAll, getReplacementCount: () => priceCount, isSensitiveEmbeddedFrame,
    sourceOf, isConverted, isOffLimits, describe, // for the debug mode
  };
})();
