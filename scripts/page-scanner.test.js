/* eslint-disable no-console */
// What the scanner does to a page is tested in a real browser, see browser.test.js.
const assert = require('assert');
const { DETECTOR, load } = require('./load.js');

const context = load([...DETECTOR, 'src/content/page-scanner.js']);

// Frames of payment and login providers stay untouched, the same form on the site itself does not matter.
const embedded = { top: {}, self: {} };
const withForm = { querySelector: () => ({ tagName: 'INPUT' }) };
const withoutForm = { querySelector: () => null };
assert.strictEqual(context.PageScanner.isSensitiveEmbeddedFrame(withoutForm, embedded), false);
assert.strictEqual(context.PageScanner.isSensitiveEmbeddedFrame(withForm, embedded), true);
assert.strictEqual(context.PageScanner.isSensitiveEmbeddedFrame(withForm, { top: null, self: null }), false);

const isScanned = settings => (
  context.shouldLoadPageScannerRates({ ...context.DEFAULT_SETTINGS, ...settings }, 'shop.example')
);
assert.strictEqual(isScanned({}), true);
assert.strictEqual(isScanned({ conversionMode: 'interactive' }), false);
assert.strictEqual(isScanned({ extensionEnabled: false }), false);
assert.strictEqual(isScanned({ disabledDomains: ['shop.example'] }), false);

// The site of a frame is the page around it.
for (const [hostname, ancestorOrigins] of [
  ['', ['https://frame.example', 'https://shop.example']],
  ['frame.example', ['https://shop.example']],
  ['shop.example', []],
]) {
  assert.strictEqual(context.getSiteHostname({ hostname, ancestorOrigins }), 'shop.example');
}

console.log('page-scanner: all tests passed');
