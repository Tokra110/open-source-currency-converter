/* eslint-disable no-console */
// Opens the pages of scripts/pages in headless Chrome. Each page loads the content
// scripts, plays its part and sends back what it found and what it expected.
// For one page only: node scripts/browser.test.js changes 'layouts?late=texts'
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT } = require('./load.js');

const LATE = ['elements', 'texts', 'other-texts', 'new-texts', 'style'].map(way => `layouts?late=${way}`);
const PAGES = process.argv.length > 2 ? process.argv.slice(2) : ['layouts', ...LATE, 'changes', 'short', 'selection', 'report', 'popup'];
const TIMEOUT_MS = 30000;
const CONTENT_TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

const chromePath = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find(candidate => candidate && fs.existsSync(candidate));

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const { css, js } = manifest.content_scripts[0];
const contentScripts = [
  ...css.map(file => `<link rel="stylesheet" href="/${file}">`),
  ...js.map(file => `<script src="/${file}"></script>`),
].join('\n');

/** A server for the project folder that waits for the results of one page. */
function serve(onResult) {
  return http.createServer((request, response) => {
    if (request.url === '/result') {
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => {
        response.end();
        onResult(JSON.parse(body));
      });
      return;
    }
    const file = path.join(ROOT, path.normalize(new URL(request.url, 'http://localhost').pathname));
    const type = CONTENT_TYPES[path.extname(file)];
    if (!type || !fs.existsSync(file)) {
      response.statusCode = 404;
      response.end();
      return;
    }
    const content = fs.readFileSync(file);
    const isPage = type === 'text/html';
    response.setHeader('content-type', type === 'font/woff2' ? type : `${type}; charset=utf-8`);
    response.end(isPage ? content.toString().replace('<!-- content scripts -->', () => contentScripts) : content);
  });
}

/** @returns {Promise<Array<[string, *, *]>>} name, found, expected */
async function open(page) {
  const [name, query = ''] = page.split('?');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'currency-converter-test-'));
  let server;
  let chrome;
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`${page} sent no results`)), TIMEOUT_MS);
      server = serve(resolve).listen(0, '127.0.0.1', () => {
        chrome = spawn(chromePath, [
          '--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--window-size=1400,1000',
          `--user-data-dir=${profile}`,
          `http://127.0.0.1:${server.address().port}/scripts/pages/${name}.html?${query}`,
        ], { stdio: 'ignore', detached: true });
        chrome.on('error', reject);
      });
    });
  } finally {
    clearTimeout(timer);
    server?.close();
    if (chrome?.pid) {
      const closed = new Promise((resolve) => { chrome.on('exit', resolve); });
      // The whole group: a process that ends later would write into the profile again.
      process.kill(-chrome.pid, 'SIGKILL');
      await closed;
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function check(page) {
  const run = async () => {
    const results = await open(page);
    const wrong = results.filter(([, found, expected]) => JSON.stringify(found) !== JSON.stringify(expected));
    return { page, count: results.length, wrong };
  };
  const first = await run();
  if (!first.wrong.length) return first;
  // Some checks look at every frame on the screen. A busy computer can spoil one run, a mistake spoils both.
  console.log(`${page}: ${first.wrong.length} wrong, trying again`);
  return run();
}

async function main() {
  if (!chromePath) throw new Error('A Chrome or Chromium executable is required');
  const outcomes = await Promise.all(PAGES.map(check));
  for (const { page, wrong } of outcomes) {
    for (const [name, found, expected] of wrong) {
      console.error(`${page}: ${name}\n  found    ${JSON.stringify(found)}\n  expected ${JSON.stringify(expected)}`);
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) {
    console.log(`browser: all tests passed, ${outcomes.map(({ page, count }) => `${count} checks on ${page}`).join(', ')}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
