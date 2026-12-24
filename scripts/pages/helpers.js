/**
 * Shared by the pages that browser.test.js opens: a stand-in for the browser's
 * extension functions, so that the content scripts run as they are, and the report.
 */

const RATES = {
  USD: 1.1, CAD: 1.6, AUD: 1.7, GBP: 0.85, CHF: 0.95, HUF: 360, PLN: 4.3, CZK: 25, RON: 5, SEK: 11, NOK: 11.5, DKK: 7.46,
  JPY: 160, CNY: 8, BRL: 6, INR: 95, MXN: 20, PHP: 65, ZAR: 20,
};

// Interactive at first, so that a page can note its texts before anything changes. Whole
// amounts, because short.html is the page for the short ones.
const stored = {
  sync: {
    settings: {
      conversionMode: 'interactive', targetCurrency: 'HUF', outputFormat: 'us', shortAmounts: false, theme: 'light', disableAnimations: true,
    },
  },
  local: { rates: RATES, ratesTimestamp: new Date().toISOString() },
};
const calls = { sync: 0, local: 0, messages: [] };
const storageListeners = [];
const connectListeners = new Set();

const area = name => ({
  get: async () => {
    calls[name]++;
    return structuredClone(stored[name]);
  },
});

window.chrome = {
  runtime: {
    sendMessage: async ({ type }) => {
      calls.messages.push(type);
      return { rates: RATES };
    },
    onConnect: {
      addListener: listener => connectListeners.add(listener),
      removeListener: listener => connectListeners.delete(listener),
    },
  },
  storage: {
    sync: area('sync'),
    local: area('local'),
    onChanged: { addListener: listener => storageListeners.push(listener) },
  },
};

/** Change stored values the way the popup and the service worker do. */
function store(name, values) {
  const changes = {};
  for (const [key, newValue] of Object.entries(values)) {
    changes[key] = { oldValue: stored[name][key], newValue };
    stored[name][key] = newValue;
  }
  storageListeners.forEach(listener => listener(structuredClone(changes), name));
}

const changeSettings = values => store('sync', { settings: { ...stored.sync.settings, ...values } });

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));

async function waitFor(condition, ms = 3000) {
  const end = performance.now() + ms;
  while (!condition() && performance.now() < end) await wait(20);
}

/** The text of a node as a reader sees it, with shadow roots and without what has the attribute "hidden". */
function textOf(node) {
  const readAll = element => [...(element.shadowRoot || element).childNodes].filter(child => !child.hidden).map(read).join('');
  const read = child => (child.nodeType === Node.TEXT_NODE ? child.nodeValue : readAll(child));
  return read(node).replace(/\s+/g, ' ').trim();
}

/** Put every letter of a text into an element of its own, the way sites do that animate their numbers. */
function spellOut(element, text = element.textContent, tag = 'span') {
  element.replaceChildren(...[...text].map((letter) => {
    const child = document.createElement(tag);
    child.textContent = letter;
    return child;
  }));
}

const results = [];

function check(name, found, expected) {
  results.push(structuredClone([name, found, expected]));
}

/** Run the checks of a page and send the results to browser.test.js. */
async function report(run) {
  try {
    await run();
  } catch (error) {
    results.push(['the page itself', String(error.stack), 'no error']);
  }
  await fetch('/result', { method: 'POST', body: JSON.stringify(results) });
}
