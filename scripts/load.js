/** Load source files the way the browser does: one after the other into the same globals, without a browser. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

const DETECTOR = [
  'src/shared/constants.js',
  'src/content/currency-marks.js',
  'src/content/currency-detector.js',
  'src/content/page-context.js',
  'src/content/split-price.js',
];

function load(files, globals = {}) {
  const context = vm.createContext({ console, Intl, URL, ...globals });
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

/** Objects from a `vm` context have other prototypes, which `assert.deepStrictEqual` does not accept. */
const plain = value => JSON.parse(JSON.stringify(value));

module.exports = { ROOT, DETECTOR, load, plain };
