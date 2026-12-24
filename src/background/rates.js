/**
 * ECB exchange rate fetching and caching.
 * Uses globals from constants.js (loaded via importScripts).
 */

const FETCH_TIMEOUT_MS = 10000;
const MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 2000;

/**
 * Fetch latest rates from the ECB XML endpoint.
 * Returns a map of { currency: units per euro }.
 */
async function fetchRates() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(ECB_API_URL, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`ECB API returned ${response.status}`);
    }

    const xmlText = await response.text();
    const rates = parseEcbXml(xmlText);
    if (Object.keys(rates).length === 0) throw new Error('ECB answer holds no rates');

    await chrome.storage.local.set({
      [STORAGE_KEYS.RATES]: rates,
      [STORAGE_KEYS.RATES_TIMESTAMP]: new Date().toISOString(),
    });

    return rates;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Retry wrapper for fetchRates with exponential backoff.
 * Skips retries for client errors (4xx) except 429 (rate limit).
 */
async function fetchRatesWithRetry() {
  let lastError;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await fetchRates();
    } catch (err) {
      lastError = err;
      if (err.message?.includes('returned 4') && !err.message.includes('429')) {
        throw err;
      }
      if (attempt < MAX_RETRIES - 1) {
        const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }
  throw lastError;
}

/**
 * Parse ECB XML to extract currency rates.
 * The XML contains <Cube currency="USD" rate="1.1919"/> elements.
 */
function parseEcbXml(xmlText) {
  const rates = {};
  const regex = /<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]\s*\/>/g;
  let match;

  while ((match = regex.exec(xmlText)) !== null) {
    const currency = match[1];
    const rate = parseFloat(match[2]);
    if (Number.isFinite(rate) && rate > 0) {
      rates[currency] = rate;
    }
  }

  return rates;
}

/**
 * Get cached rates from storage.
 * Returns { rates, timestamp } or { rates: null, timestamp: null }.
 */
async function getCachedRates() {
  const result = await chrome.storage.local.get([
    STORAGE_KEYS.RATES,
    STORAGE_KEYS.RATES_TIMESTAMP,
  ]);
  return {
    rates: result[STORAGE_KEYS.RATES] || null,
    timestamp: result[STORAGE_KEYS.RATES_TIMESTAMP] || null,
  };
}
