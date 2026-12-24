/**
 * Service worker for the Open Source Currency Converter extension.
 * Handles: rate fetching alarms, message routing.
 * Uses importScripts to load shared modules and rates.
 */

importScripts('../shared/constants.js', 'rates.js');

let resolvedRatesCache = null;
let rateResolutionPromise = null;

function rememberResolvedRates(rates, timestamp = new Date().toISOString()) {
  if (rates) {
    resolvedRatesCache = { rates, timestamp };
  }
  return rates;
}

// --- Installation and alarm setup ---

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
  if (!existing[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.sync.set({
      [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS,
    });
  }

  try {
    rememberResolvedRates(await fetchRatesWithRetry());
  } catch (err) {
    console.warn('[OpenSourceCurrencyConverter] Failed to fetch initial rates:', err.message);
  }

  chrome.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_PERIOD_MINUTES });
});

// --- Alarm handler ---

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;

  try {
    rememberResolvedRates(await fetchRatesWithRetry());
  } catch (err) {
    console.warn('[OpenSourceCurrencyConverter] Alarm rate refresh failed, using cached rates:', err.message);
  }
});

// --- Message handler (single listener for the popup and the content scripts) ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'manual-sync') {
    handleManualSync(sendResponse);
    return true; // async response
  }
  if (message.type === 'get-rates') {
    handleGetRates(sendResponse);
    return true; // async response
  }
  return false;
});

/**
 * Content scripts read the stored rates themselves and ask only when those are missing or too old.
 */
async function handleGetRates(sendResponse) {
  const rates = await resolveRates();
  sendResponse({ rates });
}

// --- Manual Sync & Rate Limiting ---

let lastManualSync = 0;
const MANUAL_SYNC_COOLDOWN_MS = 60 * 1000; // 1 minute

async function handleManualSync(sendResponse) {
  const now = Date.now();
  const timeSinceLast = now - lastManualSync;

  if (timeSinceLast < MANUAL_SYNC_COOLDOWN_MS) {
    const remainingSeconds = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - timeSinceLast) / 1000);
    sendResponse({ status: 'rate-limited', remainingSeconds });
    return;
  }

  try {
    const rates = await fetchRatesWithRetry();
    lastManualSync = Date.now();

    // Get the timestamp we just saved
    const { timestamp } = await getCachedRates();
    rememberResolvedRates(rates, timestamp);

    sendResponse({ status: 'success', timestamp });
  } catch (err) {
    console.error('[OpenSourceCurrencyConverter] Manual sync failed:', err);
    sendResponse({ status: 'error', message: err.message });
  }
}

/**
 * Resolve rates, falling back to a fresh fetch if cache is empty or stale.
 * @returns {Object|null} Rate map or null if completely unavailable
 */
async function resolveRates() {
  if (
    resolvedRatesCache?.rates &&
    !isRateStale(resolvedRatesCache.timestamp)
  ) {
    return resolvedRatesCache.rates;
  }

  if (rateResolutionPromise) return rateResolutionPromise;

  rateResolutionPromise = resolveRatesUncached()
    .finally(() => {
      rateResolutionPromise = null;
    });
  return rateResolutionPromise;
}

async function resolveRatesUncached() {
  const { rates, timestamp } = await getCachedRates();

  if (rates && !isRateStale(timestamp)) {
    return rememberResolvedRates(rates, timestamp);
  }

  if (rates && isRateStale(timestamp)) {
    console.warn('[OpenSourceCurrencyConverter] Cached rates are stale, attempting refresh.');
    try {
      return rememberResolvedRates(await fetchRatesWithRetry());
    } catch (err) {
      console.warn('[OpenSourceCurrencyConverter] Refresh failed, using stale rates:', err.message);
      return rememberResolvedRates(rates, timestamp);
    }
  }

  // No cached rates at all
  console.warn('[OpenSourceCurrencyConverter] No cached rates, attempting fresh fetch.');
  try {
    return rememberResolvedRates(await fetchRatesWithRetry());
  } catch (err) {
    console.error('[OpenSourceCurrencyConverter] Rate fetch failed:', err.message);
    return null;
  }
}
