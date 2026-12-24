/**
 * Loads the settings and the rates, starts the page scanner in Hybrid mode and
 * shows the tooltip for a selected price in both modes.
 */

(() => {
  const siteHostname = getSiteHostname(window.location);
  let settings = null;
  let ratesPromise = null;
  let selectionTimer = null;

  // ---------------------------------------------------------------------------
  // Settings and rates
  // ---------------------------------------------------------------------------

  async function loadSettings() {
    let stored = null;
    try {
      stored = (await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
    } catch (err) {
      console.warn('[OpenSourceCurrencyConverter] Failed to load settings:', err);
    }
    settings ||= { ...DEFAULT_SETTINGS, ...stored }; // a change that came in meanwhile is newer
    DebugLog.turn(settings.debugMode);
    await updateScanner();
  }

  /**
   * The stored rates. When they are too old, the service worker fetches new ones, and
   * those arrive as a storage change. The page does not wait for them.
   */
  async function loadRates() {
    const stored = await chrome.storage.local.get([STORAGE_KEYS.RATES, STORAGE_KEYS.RATES_TIMESTAMP]);
    const rates = stored[STORAGE_KEYS.RATES];
    if (rates && !isRateStale(stored[STORAGE_KEYS.RATES_TIMESTAMP])) return rates;
    const answer = chrome.runtime.sendMessage({ type: 'get-rates' });
    if (!rates) return (await answer)?.rates || null;
    answer.catch(() => {}); // the old rates will do
    return rates;
  }

  function getRates() {
    ratesPromise ||= loadRates()
      .catch((err) => {
        console.warn('[OpenSourceCurrencyConverter] Failed to load rates:', err);
        return null;
      })
      .then((rates) => {
        if (!rates) ratesPromise = null; // try again next time
        return rates;
      });
    return ratesPromise;
  }

  async function updateScanner() {
    const current = settings;
    const rates = shouldLoadPageScannerRates(current, siteHostname) ? await getRates() : null;
    if (settings === current) PageScanner.update(current, rates);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    const newSettings = area === 'sync' && changes[STORAGE_KEYS.SETTINGS];
    const newRates = area === 'local' && changes[STORAGE_KEYS.RATES]?.newValue;
    if (newSettings) {
      settings = { ...DEFAULT_SETTINGS, ...newSettings.newValue };
      DebugLog.turn(settings.debugMode);
      if (isEnabledHere()) CurrencyTooltip.setTheme(settings.theme);
      else CurrencyTooltip.remove();
    }
    if (newRates) ratesPromise = Promise.resolve(newRates);
    if (settings && (newSettings || newRates)) updateScanner();
  });

  // ---------------------------------------------------------------------------
  // The tooltip for a selection
  // ---------------------------------------------------------------------------

  function isEnabledHere() {
    return !!settings?.extensionEnabled && !settings.disabledDomains?.includes(siteHostname);
  }

  function onSelectionChange() {
    CurrencyTooltip.remove();
    clearTimeout(selectionTimer);
    selectionTimer = null;
    if (!isEnabledHere() || window.getSelection()?.isCollapsed) return;
    selectionTimer = setTimeout(convertSelection, TIMING.DEBOUNCE_MS);
  }

  /**
   * The selected text, or null when it is too long for a price or cannot be read. The parts of a split
   * price ("$" | "40" | raised "99", "1" | "8" | "0") are put together the way the page shows them.
   */
  function readSelection(range) {
    const nodes = [];
    const texts = [];
    let length = 0;
    const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    walker.currentNode = range.startContainer;
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE || range.comparePoint(node, node.length) < 0) continue;
      if (range.comparePoint(node, 0) > 0) break;
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.length;
      const value = node.nodeValue.slice(from, to);
      const previous = nodes[nodes.length - 1];
      const isSpaceInNumber = !!value && !!previous && SplitPrice.areNeighbours(previous, node); // "1" | " " | "2" | "9" | "9"
      const text = value.trim() || (isSpaceInNumber ? value : '');
      if (!text || !node.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (previous && SplitPrice.isWheel(previous, node)) return null;
      length += text.length;
      if (length > LIMITS.MAX_SELECTION_LENGTH) return null;
      nodes.push(node);
      texts.push(text);
    }
    return SplitPrice.join(
      texts,
      index => SplitPrice.isRaised(nodes[index], nodes[index - 1]),
      index => SplitPrice.looksLikeOne(nodes[index - 1], nodes[index]),
    ).text;
  }

  const MAX_NEARBY_LENGTH = 200;
  const CODE = /(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])/g;

  /** The "CAD" that stands next to a selected "180,00 $". Null when there is none, or more than one. */
  function codeNearby(range, currencies) {
    const { commonAncestorContainer: around } = range;
    for (let element = around.nodeType === Node.ELEMENT_NODE ? around : around.parentElement; element; element = element.parentElement) {
      if (element.textContent.length > MAX_NEARBY_LENGTH) return null;
      const codes = new Set(element.innerText?.match(CODE)?.filter(code => currencies.includes(code)));
      if (codes.size) return codes.size === 1 ? [...codes][0] : null;
    }
    return null;
  }

  async function convertSelection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !isEnabledHere()) return;
    const range = selection.getRangeAt(0);
    const text = readSelection(range);
    if (!text || !/\d/.test(text)) return;

    const page = PageContext.fromDocument(document, window.location);
    const detection = CurrencyDetector.detectCurrency(text, settings.numberFormat, { page });
    const named = detection?.currencies.length > 1 ? codeNearby(range, detection.currencies) : null;
    const currency = named || (detection && page.resolve(detection));
    if (DebugLog.isOn) DebugLog.add('selected', { says: text, price: detection?.original, currency });
    if (!detection || currency === null) return; // null: money without a rate

    const request = selectionTimer;
    const rates = await getRates();
    if (!rates || request !== selectionTimer) return; // the selection changed meanwhile
    const from = currency || chooseDetectedCurrency(detection, settings);
    const choices = [...new Set([...detection.currencies, from])];
    if (from !== settings.targetCurrency) showConversion(detection, from, choices, rates);
  }

  function showConversion(detection, from, choices, rates) {
    const convertedAmount = convertAmount(detection.amount, from, settings.targetCurrency, rates);
    if (convertedAmount === null) return;
    CurrencyTooltip.show({
      originalAmount: detection.amount,
      originalCurrency: from,
      possibleCurrencies: choices,
      convertedAmount,
      targetCurrency: settings.targetCurrency,
      outputFormat: settings.outputFormat,
      disableAnimations: settings.disableAnimations,
      negativeStyle: detection.negativeStyle,
      compact: detection.compact,
    }, settings.theme, currency => showConversion(detection, currency, choices, rates));
  }

  document.addEventListener('selectionchange', onSelectionChange);
  window.addEventListener('pagehide', () => {
    clearTimeout(selectionTimer);
    CurrencyTooltip.remove();
  });
  loadSettings();
})();
