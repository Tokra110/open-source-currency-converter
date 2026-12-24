/* eslint-disable no-console */
const assert = require('assert');
const { load, plain } = require('./load.js');

const FILES = ['src/shared/constants.js', 'src/background/rates.js', 'src/background/service-worker.js'];
const XML = `<Cube time='2026-12-23'>
  <Cube currency='USD' rate='1.1000'/>
  <Cube currency="HUF" rate="360.50" />
  <Cube currency='XXX' rate='0'/>
</Cube>`;

/** Start the service worker with these stored values. `answer` is what the ECB sends. */
function start(local, answer = XML) {
  const calls = { reads: 0, fetches: 0 };
  let onMessage = null;
  const context = load(FILES, {
    AbortController,
    clearTimeout,
    setTimeout: (callback, delay) => setTimeout(callback, delay > 5000 ? delay : 1), // no waiting between retries
    console: { ...console, warn: () => {}, error: () => {} },
    importScripts: () => {},
    fetch: async () => {
      calls.fetches++;
      return { ok: true, status: 200, text: async () => answer };
    },
    chrome: {
      runtime: {
        onInstalled: { addListener: () => {} },
        onMessage: { addListener: (listener) => { onMessage = listener; } },
      },
      alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
      storage: {
        sync: { get: async () => ({}), set: async () => {} },
        local: {
          get: async () => {
            calls.reads++;
            await new Promise(resolve => setTimeout(resolve, 5));
            return local;
          },
          set: async values => Object.assign(local, values),
        },
      },
    },
  });
  const ask = type => new Promise(resolve => assert.strictEqual(onMessage({ type }, {}, resolve), true));
  return { calls, context, local, ask, send: type => onMessage({ type }, {}, () => {}) };
}

async function run() {
  const now = new Date().toISOString();
  const lastWeek = new Date(Date.now() - 7 * 24 * 3600000).toISOString();

  // Many tabs that ask at the same time cost one look into the storage.
  const fresh = start({ rates: { USD: 1.2 }, ratesTimestamp: now });
  const answers = await Promise.all([fresh.ask('get-rates'), fresh.ask('get-rates')]);
  assert.deepStrictEqual(plain(answers), [{ rates: { USD: 1.2 } }, { rates: { USD: 1.2 } }]);
  assert.deepStrictEqual(fresh.calls, { reads: 1, fetches: 0 });

  // Old rates are replaced, missing ones fetched.
  for (const stored of [{ rates: { USD: 1.2 }, ratesTimestamp: lastWeek }, {}]) {
    const worker = start(stored);
    assert.deepStrictEqual(plain((await worker.ask('get-rates')).rates), { USD: 1.1, HUF: 360.5 });
    assert.deepStrictEqual(plain(worker.local.rates), { USD: 1.1, HUF: 360.5 });
    assert.strictEqual(worker.context.isRateStale(worker.local.ratesTimestamp), false);
  }

  // An answer without rates must not wipe out the stored ones.
  const broken = start({ rates: { USD: 1.2 }, ratesTimestamp: lastWeek }, '<html>Maintenance</html>');
  assert.deepStrictEqual(plain((await broken.ask('get-rates')).rates), { USD: 1.2 });
  assert.deepStrictEqual(broken.local.rates, { USD: 1.2 });

  // The popup may ask for new rates once a minute.
  const popup = start({});
  assert.strictEqual((await popup.ask('manual-sync')).status, 'success');
  assert.strictEqual((await popup.ask('manual-sync')).status, 'rate-limited');
  assert.strictEqual(popup.calls.fetches, 1);

  assert.strictEqual(popup.send('something-else'), false);

  console.log('service-worker: all tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
