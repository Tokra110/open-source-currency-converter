/* eslint-disable no-console */
// What the popup calculates. How it looks and what its controls do is tested in browser.test.js.
const assert = require('assert');
const { load } = require('./load.js');

const { findCurrencies, describeRates, describeTime, CURRENCY_NAMES } = load(
  ['src/shared/constants.js', 'src/popup/popup.js'],
  { document: { addEventListener: () => {} } },
);
const list = found => Array.from(found).join(' ');

// Searching for a currency: by name, by code and by sign.
assert.strictEqual(list(findCurrencies('hun')), 'HUF');
assert.strictEqual(list(findCurrencies('EUR')), 'EUR');
assert.strictEqual(list(findCurrencies(' ft ')), 'HUF');
assert.strictEqual(list(findCurrencies('dollar')), 'AUD CAD HKD NZD SGD USD');
assert.strictEqual(findCurrencies('$')[0], 'USD', 'the currency that owns the sign comes first');
assert.strictEqual(findCurrencies('won')[0], 'KRW', 'a word inside of a name');
assert.strictEqual(findCurrencies('ro')[0], 'RON', 'what begins with the letter comes before what holds it');
assert.strictEqual(list(findCurrencies('bitcoin')), '');
assert.strictEqual(findCurrencies('').length, Object.keys(CURRENCY_NAMES).length);
assert.strictEqual(findCurrencies('')[0], 'AUD', 'all of them by name');

// The rates on the tag: two well-known currencies other than the one that is chosen.
const rates = { USD: 1.0664, GBP: 0.8652, HUF: 391.25, JPY: 166.4, IDR: 17820.4 };
const describe = (code, format = 'us', from = rates) => Array.from(describeRates(code, from, format)).join(', ').replace(/\u00a0/g, ' ');
assert.strictEqual(describe('HUF'), '1 € = 391.25 Ft, 1 $ = 366.89 Ft');
assert.strictEqual(describe('HUF', 'eu'), '1 € = 391,25 Ft, 1 $ = 366,89 Ft');
assert.strictEqual(describe('EUR'), '1 $ = 0.9377 €, 1 £ = 1.1558 €');
assert.strictEqual(describe('USD'), '1 € = 1.0664 $, 1 £ = 1.2325 $');
assert.strictEqual(describe('IDR'), '1 € = 17,820 Rp, 1 $ = 16,711 Rp');
assert.strictEqual(describe('HUF', 'us', null), '', 'nothing before the first rates');

const now = new Date();
assert.match(describeTime(now), /^today at \d/);
assert.match(describeTime(new Date(2020, 1, 3, 14, 32)), /^3 Feb at \d/);

console.log('popup: all tests passed');
