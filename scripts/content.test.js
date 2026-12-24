/* eslint-disable no-console */
// How the content script gets its settings and rates. Selections are tested in browser.test.js.
const assert = require('assert');
const { load } = require('./load.js');

const RATES = { USD: 1.2 };
const NEW_RATES = { USD: 1.3 };
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** Start the content script on a page of shop.example with these stored values. */
async function open(settings, local) {
  const calls = { settings: 0, rates: 0, messages: [], updates: [] };
  let onChanged = null;
  const context = load(['src/shared/constants.js', 'src/content/content.js'], {
    setTimeout,
    clearTimeout,
    document: { addEventListener: () => {} },
    window: {
      location: { hostname: 'frame.example', ancestorOrigins: ['https://shop.example'] },
      addEventListener: () => {},
    },
    chrome: {
      runtime: {
        sendMessage: async ({ type }) => {
          calls.messages.push(type);
          return { rates: NEW_RATES };
        },
      },
      storage: {
        sync: { get: async () => { calls.settings++; return { settings }; } },
        local: { get: async () => { calls.rates++; return local; } },
        onChanged: { addListener: (listener) => { onChanged = listener; } },
      },
    },
    CurrencyTooltip: { remove: () => {}, setTheme: () => {} },
    DebugLog: { turn: () => {} },
    PageScanner: { update: (...args) => calls.updates.push(args) },
  });
  await settle();
  return {
    calls,
    lastUpdate: () => calls.updates[calls.updates.length - 1],
    change: async (area, changes) => { onChanged(changes, area); await settle(); },
    defaults: context.DEFAULT_SETTINGS,
  };
}

async function run() {
  const now = new Date().toISOString();
  const lastWeek = new Date(Date.now() - 7 * 24 * 3600000).toISOString();

  // Interactive mode needs no rates until something is selected.
  const page = await open({ conversionMode: 'interactive' }, { rates: RATES, ratesTimestamp: now });
  assert.strictEqual(page.calls.settings, 1);
  assert.strictEqual(page.calls.rates, 0);
  assert.strictEqual(page.calls.updates.length, 1);
  assert.strictEqual(page.lastUpdate()[0].targetCurrency, page.defaults.targetCurrency);
  assert.strictEqual(page.lastUpdate()[1], null);

  // Hybrid mode reads the stored rates once and does not wake the service worker.
  await page.change('sync', { settings: { newValue: { conversionMode: 'auto' } } });
  assert.strictEqual(page.lastUpdate()[1], RATES);
  await page.change('sync', { settings: { newValue: { conversionMode: 'auto', targetCurrency: 'HUF' } } });
  assert.strictEqual(page.lastUpdate()[0].targetCurrency, 'HUF');
  assert.deepStrictEqual([page.calls.settings, page.calls.rates, page.calls.messages.length], [1, 1, 0]);

  // New rates reach an open page.
  await page.change('local', { rates: { newValue: NEW_RATES }, ratesTimestamp: { newValue: now } });
  assert.strictEqual(page.lastUpdate()[1], NEW_RATES);

  // A disabled site, also from inside a frame of it.
  await page.change('sync', { settings: { newValue: { conversionMode: 'auto', disabledDomains: ['shop.example'] } } });
  assert.strictEqual(page.lastUpdate()[1], null);

  // Old rates are used at once while the service worker fetches new ones.
  const late = await open({ conversionMode: 'auto' }, { rates: RATES, ratesTimestamp: lastWeek });
  assert.strictEqual(late.lastUpdate()[1], RATES);
  assert.deepStrictEqual(late.calls.messages, ['get-rates']);

  // Without stored rates the page waits for the service worker.
  const first = await open(undefined, {});
  assert.strictEqual(first.lastUpdate()[1], NEW_RATES);
  assert.deepStrictEqual(first.calls.messages, ['get-rates']);

  console.log('content: all tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
