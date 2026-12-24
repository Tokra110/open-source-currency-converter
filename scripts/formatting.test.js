/* eslint-disable no-console */
const assert = require('assert');
const { load } = require('./load.js');

const context = load(['src/shared/constants.js']);

assert.strictEqual(context.DEFAULT_SETTINGS.outputFormat, 'smart');
assert.strictEqual(context.resolveOutputLocale('smart', 'hu-HU'), 'hu-HU');
assert.strictEqual(context.resolveOutputLocale('us', 'hu-HU'), 'en-US');
assert.strictEqual(context.resolveOutputLocale('eu', 'en-US'), 'de-DE');

const amounts = [
  [1234.5, 'USD', 'us', '1,234.50'],
  [1234.5, 'USD', 'eu', '1.234,50'],
  [3272.7, 'HUF', 'us', '3,273'],
  // Tiny amounts keep two digits that say something: "$0.002 per request".
  [0.6545, 'HUF', 'us', '0.65'],
  [5.42, 'HUF', 'us', '5.4'],
  [0.00184, 'EUR', 'us', '0.0018'],
  [0, 'HUF', 'us', '0'],
  [0, 'EUR', 'us', '0.00'],
];
for (const [amount, currency, format, expected] of amounts) {
  assert.strictEqual(context.formatCurrencyAmount(amount, currency, format), expected);
}

const compact = (multiplier, label, text) => ({ multiplier, label, text });
for (const [amount, form, expected] of [
  [1020000, compact(1e6, 'M'), '1.02M'],
  // The letter follows the new amount: "$80K" is 26 million forints.
  [26181818, compact(1e3, 'K', 'K'), '26.18M'],
  [392727272727, compact(1e9, 'B', 'B'), '392.73B'],
  // English and Hungarian words follow too, others stay the word of the page: "5 Mrd. €".
  [1636363636, compact(1e6, 'M', 'million'), '1.64\u00a0billion'],
  [327735362427421, compact(1e9, 'B', 'billion'), '328\u00a0trillion'],
  [1636363636, compact(1e6, 'M', 'Million'), '1.64\u00a0Billion'],
  [1800000000, compact(1e6, 'M', 'millió'), '1.8\u00a0milliárd'],
  [1964e9, compact(1e9, 'B', 'Mrd.'), '1,964\u00a0Mrd.'],
  // No short form fits, so the whole amount is shown.
  [4500, compact(1e4, null, ''), '4,500.00'],
  [250, compact(1e6, 'M', 'million'), '250.00'],
]) {
  assert.strictEqual(context.formatCompactCurrencyAmount(amount, 'EUR', form, 'us'), expected);
}

const price = (amount, options) => context.formatConvertedPrice(amount, 'HUF', { outputFormat: 'us', ...options });
assert.strictEqual(price(3272.7), '3,273\u00a0Ft');
assert.strictEqual(price(-3272.7, { negativeStyle: 'sign' }), '-3,273\u00a0Ft');
assert.strictEqual(price(-3272.7, { negativeStyle: 'parentheses' }), '(3,273\u00a0Ft)');
assert.strictEqual(price(26181818, { compact: compact(1e3, 'K', 'K') }), '26.18M\u00a0Ft');

const rates = { USD: 1.1, HUF: 360 };
assert.strictEqual(Math.round(context.convertAmount(10, 'USD', 'HUF', rates)), 3273);
assert.strictEqual(context.convertAmount(10, 'EUR', 'HUF', rates), 3600);
assert.strictEqual(context.convertAmount(360, 'HUF', 'EUR', rates), 1);
// The euro replaced these for good, the ECB no longer lists them.
assert.strictEqual(context.convertAmount(195.583, 'BGN', 'EUR', rates), 100);
assert.strictEqual(context.convertAmount(753.45, 'HRK', 'EUR', rates), 100);
assert.strictEqual(context.convertAmount(10, 'THB', 'HUF', rates), null);
assert.strictEqual(context.convertAmount(10, 'USD', 'HUF', null), null);

const hoursAgo = hours => new Date(Date.now() - hours * 3600000).toISOString();
assert.strictEqual(context.isRateStale(hoursAgo(1)), false);
assert.strictEqual(context.isRateStale(hoursAgo(49)), true);
assert.strictEqual(context.isRateStale(null), true);

console.log('formatting: all tests passed');
