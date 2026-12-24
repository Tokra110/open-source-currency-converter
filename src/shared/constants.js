/**
 * Currency constants and mappings for the extension.
 * All rates from ECB are EUR-based.
 *
 * Uses `var` so these are true globals accessible across content scripts,
 * the service worker (via importScripts), and the popup.
 */

/* eslint-disable no-var */

var CURRENCY_NAMES = {
  EUR: 'Euro',
  USD: 'US dollar',
  JPY: 'Japanese yen',
  GBP: 'Pound sterling',
  CHF: 'Swiss franc',
  AUD: 'Australian dollar',
  CAD: 'Canadian dollar',
  NZD: 'New Zealand dollar',
  SEK: 'Swedish krona',
  NOK: 'Norwegian krone',
  DKK: 'Danish krone',
  ISK: 'Icelandic krona',
  CZK: 'Czech koruna',
  HUF: 'Hungarian forint',
  PLN: 'Polish zloty',
  RON: 'Romanian leu',
  TRY: 'Turkish lira',
  BGN: 'Bulgarian lev',
  HRK: 'Croatian kuna',
  BRL: 'Brazilian real',
  MXN: 'Mexican peso',
  CNY: 'Chinese yuan',
  HKD: 'Hong Kong dollar',
  IDR: 'Indonesian rupiah',
  ILS: 'Israeli shekel',
  INR: 'Indian rupee',
  KRW: 'South Korean won',
  MYR: 'Malaysian ringgit',
  PHP: 'Philippine peso',
  SGD: 'Singapore dollar',
  THB: 'Thai baht',
  ZAR: 'South African rand',
};

function filterCurrencyCodes(query, currencyNames = CURRENCY_NAMES) {
  const normalizedQuery = String(query || '').trim().toLowerCase();
  return Object.keys(currencyNames)
    .filter((code) => {
      if (!normalizedQuery) return true;
      return code.toLowerCase().includes(normalizedQuery) ||
        currencyNames[code].toLowerCase().includes(normalizedQuery);
    })
    .sort();
}

function getCurrencySearchState(query, selectedCode, currencyNames = CURRENCY_NAMES) {
  const codes = filterCurrencyCodes(query, currencyNames);
  const autoSelectedCode = codes.length === 1 ? codes[0] : null;
  return {
    codes,
    selectedCode: autoSelectedCode || (codes.includes(selectedCode) ? selectedCode : ''),
    autoSelectedCode,
  };
}

var CURRENCY_CODE_TO_SYMBOL = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CNY: '¥',
  INR: '₹',
  KRW: '₩',
  SEK: 'kr',
  NOK: 'kr',
  DKK: 'kr',
  ISK: 'kr',
  CHF: 'Fr',
  PLN: 'zł',
  HUF: 'Ft',
  CZK: 'Kč',
  RON: 'lei',
  TRY: '₺',
  BRL: 'R$',
  ZAR: 'R',
  PHP: '₱',
  THB: '฿',
  MYR: 'RM',
  IDR: 'Rp',
  ILS: '₪',
  MXN: 'Mex$',
  AUD: 'A$',
  CAD: 'C$',
  NZD: 'NZ$',
  SGD: 'S$',
  HKD: 'HK$',
  BGN: 'лв',
  HRK: 'kn',
};

var ECB_CURRENCIES = Object.keys(CURRENCY_NAMES);

// Currencies that typically don't use decimal places (or have very low unit value)
var ZERO_DECIMAL_CURRENCIES = ['HUF', 'JPY', 'KRW', 'IDR', 'ISK'];

function resolveOutputLocale(outputFormat, browserLocale) {
  if (outputFormat === 'us') return 'en-US';
  if (outputFormat === 'eu') return 'de-DE';
  return browserLocale;
}

// The euro replaced these for good, so the ECB no longer lists them. Old prices still convert.
var FIXED_RATES = { EUR: 1, BGN: 1.95583, HRK: 7.5345 };

/** How much of a currency one euro is worth. Undefined when the ECB has no rate for it. */
function rateOf(currency, rates) {
  return FIXED_RATES[currency] || rates?.[currency];
}

/**
 * Every pair goes through the euro.
 * @returns {number|null} null when a rate is missing
 */
function convertAmount(amount, from, to, rates) {
  const fromRate = rateOf(from, rates);
  const toRate = rateOf(to, rates);
  return fromRate && toRate && Number.isFinite(amount) ? (amount / fromRate) * toRate : null;
}

var RATES_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/** @param {string|null} timestamp - when the rates were fetched */
function isRateStale(timestamp) {
  return !timestamp || Date.now() - new Date(timestamp).getTime() > RATES_MAX_AGE_MS;
}

// Creating a formatter takes far longer than using it, and a page can hold thousands of prices.
var numberFormatters = new Map();

function formatNumber(value, locale, options) {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options);
    numberFormatters.set(key, formatter);
  }
  return formatter.format(value);
}

function formatCurrencyAmount(amount, currencyCode, outputFormat = 'smart', browserLocale) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return String(amount);

  const locale = resolveOutputLocale(outputFormat, browserLocale);
  const digits = ZERO_DECIMAL_CURRENCIES.includes(currencyCode) ? 0 : 2;
  // "$0.002 per request" must not turn into "0 €" or "1 Ft".
  const size = Math.abs(amount);
  if (size > 0 && size < (digits ? 0.1 : 10)) return formatNumber(amount, locale, { maximumSignificantDigits: 2 });
  return formatNumber(amount, locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

var SCALE_LETTERS = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
// Below this a letter saves nothing: "9.5k" is as long as "9,500".
var MIN_SCALED_AMOUNT = 10000;
var SCALE_WORDS = [
  [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']],
  [[1e12, 'billió'], [1e9, 'milliárd'], [1e6, 'millió']],
];

/** The short forms an amount may take, from the largest: "$80K" can become "26.18M", "5 million" "1.64 billion". */
function scalesFor({ label, multiplier, text = '' }) {
  if (!label) return [];
  if (!text || /^(?:k|m|b|t|mm|mn|bn|tn)$/i.test(text)) return SCALE_LETTERS;
  const words = SCALE_WORDS.find(scales => scales.some(([, word]) => word === text.toLowerCase()));
  if (!words) return multiplier >= 1e6 ? [[multiplier, text]] : []; // "5 Mrd." keeps the word of the page
  const isCapitalized = text[0] !== text[0].toLowerCase();
  return words.map(([value, word]) => [value, isCapitalized ? word[0].toUpperCase() + word.slice(1) : word]);
}

/** Format an amount that was written in a short form. Without one that fits, the whole amount is shown. */
function formatCompactCurrencyAmount(amount, currencyCode, compact, outputFormat = 'smart', browserLocale) {
  const scales = compact && Math.abs(amount) >= MIN_SCALED_AMOUNT ? scalesFor(compact) : [];
  const scale = scales.find(([value]) => Math.abs(amount) >= value);
  if (!scale) return formatCurrencyAmount(amount, currencyCode, outputFormat, browserLocale);

  const [value, name] = scale;
  const isWord = scales !== SCALE_LETTERS;
  const number = formatNumber(amount / value, resolveOutputLocale(outputFormat, browserLocale), {
    maximumFractionDigits: isWord && Math.abs(amount / value) >= 100 ? 0 : 2,
  });
  return isWord ? `${number}\u00a0${name}` : `${number}${name}`;
}

/**
 * "284k" for 283,636 forints: three digits that count.
 * @returns {string|null} null for small amounts and for currencies whose amounts are short anyway
 */
function formatShortAmount(amount, currencyCode, outputFormat = 'smart', browserLocale) {
  if (!ZERO_DECIMAL_CURRENCIES.includes(currencyCode)) return null;
  const rounded = Number(amount.toPrecision(3)); // first, so that 999,999 is "1M" and not "1,000k"
  if (Math.abs(rounded) < MIN_SCALED_AMOUNT) return null;
  const [value, letter] = SCALE_LETTERS.find(([scale]) => Math.abs(rounded) >= scale);
  const locale = resolveOutputLocale(outputFormat, browserLocale);
  return `${formatNumber(rounded / value, locale, { maximumSignificantDigits: 3 })}${letter}`;
}

/**
 * A converted price as it stands on the page: "3,273 Ft". The space never breaks the line.
 * @param {{ outputFormat?: string, compact?: object, negativeStyle?: string, short?: boolean }} options
 * @returns {string|null} null when `short` is asked for and there is no short form
 */
function formatConvertedPrice(amount, currencyCode, { outputFormat, compact, negativeStyle, short } = {}) {
  const inParentheses = negativeStyle === 'parentheses';
  const value = inParentheses ? Math.abs(amount) : amount;
  const number = short
    ? formatShortAmount(value, currencyCode, outputFormat)
    : formatCompactCurrencyAmount(value, currencyCode, compact, outputFormat);
  if (number === null) return null;
  const label = `${number}\u00a0${CURRENCY_CODE_TO_SYMBOL[currencyCode] || currencyCode}`;
  return inParentheses ? `(${label})` : label;
}

var TIMING = {
  DEBOUNCE_MS: 300,
  TOOLTIP_CLOSE_DELAY_MS: 50,
  COPY_DISPLAY_MS: 1500,
  VALUE_TRANSITION_MS: 300,
  STATUS_DISPLAY_MS: 1500,
  STATUS_FADE_MS: 300,
};

var LIMITS = {
  MAX_SELECTION_LENGTH: 200,
};

var ECB_API_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

var ALARM_NAME = 'refreshRates';
var ALARM_PERIOD_MINUTES = 1440; // 24 hours

var DEFAULT_SETTINGS = {
  targetCurrency: 'USD', // Default target currency
  defaultDollarCurrency: 'USD', // Default for generic '$'
  defaultYenCurrency: 'JPY', // Default for generic '¥'
  defaultKrCurrency: 'SEK', // Default for generic 'kr'
  numberFormat: 'auto', // 'auto', 'us', 'eu'
  outputFormat: 'smart', // 'smart' follows browser locale; 'us' and 'eu' are explicit
  extensionEnabled: true, // Master toggle
  conversionMode: 'auto', // 'auto' (wholescan) or 'interactive' (tooltip)
  theme: 'system', // 'system', 'light', 'dark'
  disabledDomains: [], // List of domains where extension is disabled
  shortAmounts: false, // Write 283,636 Ft as 284k Ft where the whole amount is too long
  disableAnimations: false, // Show the popup and the tooltip without motion
  debugMode: false // Record what happens to the prices, for a report from the popup
};

/** The popup asks a page for its recording through a connection with this name. */
var REPORT_PORT = 'report';

function getSiteHostname(locationValue) {
  const ancestorOrigins = locationValue?.ancestorOrigins;
  if (ancestorOrigins?.length) {
    for (let index = ancestorOrigins.length - 1; index >= 0; index--) {
      try {
        const hostname = new URL(ancestorOrigins[index]).hostname;
        if (hostname) return hostname;
      } catch {
        // Ignore malformed ancestor origins and continue to the frame URL.
      }
    }
  }
  return locationValue?.hostname || '';
}

function shouldLoadPageScannerRates(settings, hostname) {
  if (!settings?.extensionEnabled || settings.conversionMode !== 'auto') return false;
  return !settings.disabledDomains?.includes(hostname);
}

/** The currency that a mark stands for when the page does not say: "$", "¥" and "kr" follow the settings. */
function chooseDetectedCurrency(detection, settings) {
  const currencies = detection?.currencies;
  if (!Array.isArray(currencies) || currencies.length === 0) return null;

  const preferred = [
    settings?.defaultDollarCurrency,
    settings?.defaultYenCurrency,
    settings?.defaultKrCurrency,
  ];
  return preferred.find(currency => currencies.includes(currency)) || currencies[0];
}

var STORAGE_KEYS = {
  SETTINGS: 'settings',
  RATES: 'rates',
  RATES_TIMESTAMP: 'ratesTimestamp',
};
