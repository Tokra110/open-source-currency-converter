/**
 * Debug mode: records what happens to the prices of a page, so that a problem can be reported.
 *
 * The recording lives in the memory of the page and ends with it. Only the popup can
 * ask for it, to save it as a file. While the mode is off, nothing is recorded.
 */

/* eslint-disable no-var, no-unused-vars */
var DebugLog = (() => {
  // How a page starts says the most, and so does what happened last.
  const MAX_EVENTS = 5000;
  const KEPT_FROM_START = 1500;
  const DROPPED_AT_ONCE = 500;
  const MAX_TEXTS = 4000;
  const MAX_TEXTS_PER_EVENT = 10;
  const MAX_TEXT_LENGTH = 200;
  const TOOLTIP = '#currency-converter-tooltip';

  let isOn = false;
  let since = 0;
  let events = [];
  let dropped = 0;

  /** Every text node gets a number, so that one price can be followed through the recording. */
  let numbers = new WeakMap();
  let lastNumber = 0;
  /** Text node -> why it stays as it is */
  let outcomes = new WeakMap();
  /** Text node -> the last event about a text that is no price, such as a clock */
  let repeated = new WeakMap();

  function turn(on) {
    if (isOn === !!on) return;
    isOn = !!on;
    since = Math.round(performance.now());
    events = [];
    dropped = 0;
    numbers = new WeakMap();
    outcomes = new WeakMap();
    repeated = new WeakMap();
    if (isOn) chrome.runtime.onConnect.addListener(answer);
    else chrome.runtime.onConnect.removeListener(answer);
  }

  // ---------------------------------------------------------------------------
  // Recording
  // ---------------------------------------------------------------------------

  /** @returns {object} the event, with the time since the page was opened */
  function add(what, details) {
    const event = { at: Math.round(performance.now()), what, ...details };
    events.push(event);
    if (events.length > MAX_EVENTS) {
      events.splice(KEPT_FROM_START, DROPPED_AT_ONCE);
      dropped += DROPPED_AT_ONCE;
    }
    return event;
  }

  function numberOf(node) {
    if (!numbers.has(node)) numbers.set(node, ++lastNumber);
    return numbers.get(node);
  }

  const cut = text => (text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}...` : text);

  /** Something happened to one text. */
  function addText(what, node, details) {
    return add(what, { text: numberOf(node), ...details, where: where(node) });
  }

  /** This price, or what looks like one, stays as it is. */
  function addLeft(node, price, why) {
    const outcome = `${price}: ${why}`;
    if (outcomes.get(node) === outcome) return;
    outcomes.set(node, outcome);
    addText('left', node, { price: cut(price), why });
  }

  /** What became of a text that needs no event of its own. */
  function note(node, why) {
    outcomes.set(node, why);
  }

  function addError(error) {
    add('error', { error: cut(String(error?.stack || error)) });
  }

  /** The site wrote to a text that is not converted. All its changes are one event. */
  function addRewrite(node) {
    if (!/\d/.test(node.nodeValue)) return;
    const now = cut(node.nodeValue);
    const last = repeated.get(node);
    if (last) Object.assign(last, { now, times: last.times + 1, until: Math.round(performance.now()) });
    else repeated.set(node, addText('site wrote', node, { now, times: 1 }));
  }

  /** The site added or removed something. */
  function addSiteChange(record) {
    const removed = textsOf(record.removedNodes, node => !node.isConnected && PageScanner.isConverted(node));
    if (removed.length) add('site removed', { ...listTexts(removed), where: where(record.target) });
    const added = textsOf(record.addedNodes, node => /\d/.test(node.nodeValue));
    if (added.length) add('site added', { ...listTexts(added), where: where(record.target) });
  }

  function textsOf(roots, isWanted) {
    const texts = [];
    for (const root of roots) {
      for (const node of root.nodeType === Node.TEXT_NODE ? [root] : allTexts(root)) {
        if (isWanted(node) && !node.parentElement?.closest(TOOLTIP)) texts.push(node);
      }
    }
    return texts;
  }

  function listTexts(nodes) {
    return {
      count: nodes.length,
      texts: nodes.slice(0, MAX_TEXTS_PER_EVENT).map(node => ({ text: numberOf(node), says: cut(PageScanner.sourceOf(node)) })),
    };
  }

  // ---------------------------------------------------------------------------
  // Describing a place
  // ---------------------------------------------------------------------------

  const MAX_STEPS = 6;

  /** "div#price > span.a-price > span": enough to find the place again. */
  function where(node) {
    const steps = [];
    let element = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
    while (element && steps.length < MAX_STEPS) {
      if (element.nodeType === Node.ELEMENT_NODE) {
        const classes = (element.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
        steps.unshift([element.localName + (element.id ? `#${element.id}` : ''), ...classes].map(name => name.slice(0, 40)).join('.'));
        if (element.id) break;
      }
      element = element.parentNode || element.host; // out of a shadow root
    }
    return steps.join(' > ');
  }

  const MAX_LEVELS_UP = 3;
  const MAX_AROUND = 300;
  const MAX_ELEMENTS = 200;
  const MAX_HTML_LENGTH = 6000;
  const MAX_VALUE_LENGTH = 120;
  const UNNEEDED = 'script, style, noscript, template, svg, iframe, object, embed, video, audio, canvas';
  const KEPT_ATTRIBUTES = /^(?:id|class|style|lang|dir|hidden|role|slot|content|colspan|aria-.*|item.*|data-.*)$/;

  /**
   * The elements around a place the way the site built them, to build the case again in a test.
   * `data-css` holds what decides the reading of a price: display, font size, vertical position, size.
   */
  function htmlAround(element) {
    let root = element;
    for (let level = 0; level < MAX_LEVELS_UP; level++) {
      const parent = root.parentElement;
      if (!parent || parent === document.body || parent.textContent.length > MAX_AROUND) break;
      root = parent;
    }
    if (root.querySelectorAll('*').length > MAX_ELEMENTS) return null;

    // In a document of its own nothing loads and no web component starts.
    const copy = document.implementation.createHTMLDocument('').importNode(root, true);
    const nodes = allNodes(root);
    allNodes(copy).forEach((twin, index) => {
      const node = nodes[index];
      if (node.nodeType === Node.TEXT_NODE) twin.nodeValue = cut(PageScanner.sourceOf(node));
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      for (const { name, value } of [...twin.attributes]) {
        if (!KEPT_ATTRIBUTES.test(name)) twin.removeAttribute(name);
        else if (value.length > MAX_VALUE_LENGTH) twin.setAttribute(name, value.slice(0, MAX_VALUE_LENGTH));
      }
      const { display, fontSize, verticalAlign } = getComputedStyle(node);
      const { width, height } = node.getBoundingClientRect();
      twin.setAttribute('data-css', `${display} ${fontSize} ${verticalAlign} ${Math.round(width)}x${Math.round(height)}`);
    });
    copy.querySelectorAll(UNNEEDED).forEach(twin => twin.remove());
    return copy.outerHTML.slice(0, MAX_HTML_LENGTH);
  }

  function allNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
    const nodes = [root];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  // ---------------------------------------------------------------------------
  // The report
  // ---------------------------------------------------------------------------

  // What the reader writes is nobody's business, and scripts are no texts.
  const UNREAD_TAGS = new Set(['script', 'style', 'noscript', 'template', 'title', 'textarea', 'select', 'option']);
  const MAX_SNIPPETS = 40;

  function* allTexts(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = root; node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!UNREAD_TAGS.has(node.parentElement?.localName)) yield node;
      } else if (node.shadowRoot) {
        yield* allTexts(node.shadowRoot);
      }
    }
  }

  /** Every text of the page that has a number or a currency, and what became of it. */
  function readTexts() {
    const texts = [];
    const places = new Set();
    let more = 0;
    for (const node of allTexts(document.documentElement)) {
      const source = PageScanner.sourceOf(node);
      const text = source.trim();
      if (!text || node.parentElement?.closest(TOOLTIP)) continue;
      const hasNumber = /\d/.test(text);
      if (!hasNumber && (text.length > 40 || !(CurrencyDetector.startsWithMark(text) || CurrencyDetector.endsWithMark(text)))) continue;
      if (texts.length >= MAX_TEXTS) {
        more++;
        continue;
      }

      const entry = { text: numberOf(node), says: cut(source) };
      if (PageScanner.isConverted(node)) entry.shows = cut(node.nodeValue);
      else if (hasNumber) entry.why = outcomes.get(node) || (PageScanner.isOffLimits(node) ? 'code, or a place to write' : 'not read');
      const element = node.parentElement || node.getRootNode().host;
      if (!element?.checkVisibility()) entry.hidden = true;
      entry.where = where(node);
      // A price that was left alone comes with the elements around it, once for each kind of place.
      if (element && !entry.hidden && /: /.test(entry.why) && places.size < MAX_SNIPPETS && !places.has(entry.where)) {
        places.add(entry.where);
        entry.html = htmlAround(element);
      }
      texts.push(entry);
    }
    return { texts, more };
  }

  /** The reader can select a price to point at it. */
  function readSelection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const start = range.commonAncestorContainer;
    const element = start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement;
    if (!element) return null;
    return { says: cut(range.toString()), where: where(element), html: htmlAround(element) };
  }

  function report() {
    const { texts, more } = readTexts();
    return {
      address: window.location.href,
      isTop: window === window.top,
      title: document.title,
      state: document.readyState,
      size: `${window.innerWidth}x${window.innerHeight}`,
      opened: new Date(performance.timeOrigin).toISOString(),
      recordedFrom: since,
      recordedTo: Math.round(performance.now()),
      scanner: PageScanner.describe(),
      selection: readSelection(),
      // Frames that send no report of their own can hold the price that is missing here.
      frames: [...document.querySelectorAll('iframe')].map(({ src, clientWidth, clientHeight }) => (
        { src: src.slice(0, MAX_TEXT_LENGTH), size: `${clientWidth}x${clientHeight}` }
      )),
      texts,
      moreTexts: more,
      droppedEvents: dropped,
      events,
    };
  }

  /** The popup asks all frames of the page at once and has to know how many reports it waits for. */
  function answer(port) {
    if (port.name !== REPORT_PORT) return;
    port.postMessage({ type: 'preparing' });
    try {
      port.postMessage({ type: 'report', frame: report() });
    } catch (error) {
      port.postMessage({ type: 'report', frame: { address: window.location.href, error: String(error.stack), events } });
    }
  }

  return { turn, add, addText, addLeft, addRewrite, addSiteChange, addError, note, report, get isOn() { return isOn; } };
})();
