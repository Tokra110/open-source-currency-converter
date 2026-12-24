/* eslint-disable no-console */
const assert = require('assert');
const { DETECTOR, load } = require('./load.js');

const { PageContext, CurrencyDetector } = load(DETECTOR);

const DOLLAR = { symbol: '$', currencies: ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD'] };
const DOLLAR_WORD = { ...DOLLAR, symbol: 'dólares' };
const KRONE = { symbol: 'kr', currencies: ['SEK', 'NOK', 'DKK', 'ISK'] };
const YEN = { symbol: '¥', currencies: ['JPY', 'CNY'] };
const RUPEE = { symbol: 'Rs', currencies: ['INR'] };
const LEU = { symbol: 'lei', currencies: ['RON'] };

// What a shared mark means on a page. `undefined`: the page does not say, so the
// setting decides. `null`: money that has no rate, so the price stays.
for (const [facts, mark, expected] of [
  [{ hostname: 'shop.com.au' }, DOLLAR, 'AUD'],
  [{ hostname: 'shop.ca' }, DOLLAR, 'CAD'],
  [{ language: 'en-CA' }, DOLLAR, 'CAD'],
  [{ language: 'fr-CA' }, DOLLAR, 'CAD'],
  [{ language: 'en-US' }, DOLLAR, undefined],
  [{ language: 'en' }, DOLLAR, undefined],
  [{ hostname: 'shop.de', language: 'de' }, DOLLAR, undefined],
  [{ hostname: 'tienda.com.mx' }, DOLLAR, 'MXN'],
  [{ hostname: 'tienda.cl' }, DOLLAR, null],
  [{ hostname: 'tienda.cl' }, DOLLAR_WORD, 'USD'],
  [{ hostname: 'tienda.com.co' }, DOLLAR, null],
  [{ hostname: 'startup.co' }, DOLLAR, undefined],
  [{ hostname: 'shop.com.tw' }, DOLLAR, null],
  [{ hostname: 'checkout.example', siteHostname: 'shop.co.nz' }, DOLLAR, 'NZD'],
  [{ hostname: 'butik.se' }, KRONE, 'SEK'],
  [{ hostname: 'butikk.no' }, KRONE, 'NOK'],
  [{ language: 'da' }, KRONE, 'DKK'],
  [{ language: 'en' }, KRONE, undefined],
  [{ language: 'ja' }, YEN, 'JPY'],
  [{ hostname: 'shop.com.cn' }, YEN, 'CNY'],
  [{ hostname: 'shop.in' }, RUPEE, 'INR'],
  [{ hostname: 'shop.com.pk' }, RUPEE, null],
  [{ hostname: 'magazin.md' }, LEU, null],
  [{ hostname: 'magazin.ro' }, LEU, 'RON'],
  // What the shop tells search engines wins over the address, its scripts come last.
  [{ hostname: 'shop.com.au', declared: ['USD'] }, DOLLAR, 'USD'],
  [{ declared: ['EUR'] }, DOLLAR, undefined],
  [{ language: 'en', guessed: () => 'CAD' }, DOLLAR, 'CAD'],
  [{ language: 'en', guessed: () => 'EUR' }, DOLLAR, undefined],
]) {
  const page = PageContext.create(facts);
  assert.strictEqual(page.resolve(mark), expected, `${mark.symbol} on ${JSON.stringify(facts)}`);
}

// The data of a shop: in its scripts, in the checkout of Shopify, for search engines. They have to agree.
const code = currency => `{"amount":"14.0","currencyCode":"${currency}"}`;
for (const [elements, expected] of [
  [{ 'script:not([src])': [{ textContent: code('CAD') }] }, 'CAD'],
  [{ 'meta[name="serialized-graphql"]': [{ content: code('CAD') + ' '.repeat(400000) }] }, 'CAD'],
  [{ 'script:not([src])': [{ textContent: code('CAD') + ' '.repeat(400000) }] }, undefined],
  [{ 'script:not([src])': [{ textContent: code('CAD') + code('USD') }] }, undefined],
  [{ 'script[type="application/ld+json"]': [{ textContent: '{"priceCurrency":"AUD"}' }], 'script:not([src])': [{ textContent: code('CAD') }] }, 'AUD'],
  [{}, undefined],
]) {
  const root = { documentElement: { lang: 'en' }, querySelectorAll: selector => elements[selector] || [] };
  const page = PageContext.fromDocument(root, { hostname: 'shop.example', href: 'https://shop.example/' });
  assert.strictEqual(page.resolve(DOLLAR), expected, Object.keys(elements).join());
}

// Country domains that sites elsewhere use for their looks.
for (const [hostname, country] of [
  ['www.shop.hu', 'HU'], ['shop.co.uk', 'GB'], ['get.co', null], ['shop.com.co', 'CO'], ['shop.co.id', 'ID'],
  ['notion.is', null], ['example.com', null], ['localhost', null], ['', null],
]) {
  assert.strictEqual(PageContext.countryFromHostname(hostname), country, hostname);
}

for (const [facts, decimalMark] of [
  [{ language: 'en' }, '.'], [{ language: 'de' }, ','], [{ language: 'de-CH' }, '.'], [{ language: 'es' }, ','],
  [{ language: 'es-MX' }, '.'], [{ hostname: 'laden.ch', language: 'de' }, '.'], [{ hostname: 'shop.de' }, null],
]) {
  assert.strictEqual(PageContext.create(facts).decimalMark, decimalMark, JSON.stringify(facts));
}

assert.strictEqual(PageContext.create({ hostname: 'hirek.hu' }).homeCurrency, 'HUF');
assert.strictEqual(PageContext.create({ language: 'en' }).homeCurrency, null);

// Two prices without doubt prove the unclear marks of the same currency.
const page = PageContext.create({ language: 'en' });
assert.strictEqual(page.usesCurrency('GBP'), false);
assert.strictEqual(CurrencyDetector.detectAll('20 pounds', { page }).length, 0);
page.noteCurrency('GBP');
assert.strictEqual(page.usesCurrency('GBP'), false);
page.noteCurrency('GBP');
assert.strictEqual(page.usesCurrency('GBP'), true);
assert.strictEqual(CurrencyDetector.detectAll('20 pounds', { page }).length, 1);

console.log('page-context: all tests passed');
