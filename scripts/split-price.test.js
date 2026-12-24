/* eslint-disable no-console */
const assert = require('assert');
const { DETECTOR, load, plain } = require('./load.js');

const { SplitPrice, CurrencyDetector } = load(DETECTOR);

/** `^` marks a text that stands higher or smaller than the one before, the way cents do. */
function read(parts) {
  const texts = parts.map(part => part.replace(/^\^/, ''));
  const joined = SplitPrice.join(texts, index => parts[index].startsWith('^'));
  return { texts, joined, detections: CurrencyDetector.detectAll(joined.text) };
}

// The texts of the elements, the price they form together, and what each shows when that price becomes "X".
for (const [parts, price, shown] of [
  [['$', '40', '^99'], 40.99, ['', 'X', '']],
  [['$', '40', '.', '99'], 40.99, ['', 'X', '', '']],
  [['$', '40.', '99'], 40.99, ['', 'X', '']],
  [['$40', '^99'], 40.99, ['X', '']],
  [['$40', '.99'], 40.99, ['X', '']],
  [['$', '1', ',', '299', '.', '99'], 1299.99, ['', 'X', '', '', '', '']],
  [['1.299', '^,', '99', 'Lei'], 1299.99, ['X', '', '', '']],
  [['129', ',99 zł'], 129.99, ['X', '']],
  [['129', ',-', '€'], 129, ['X', '', '']],
  [['129', '^-', '€'], 129, ['X', '', '']],
  [['29', '€99'], 29.99, ['X', '']],
  [['29€', '^99'], 29.99, ['X', '']],
  [['-', '$', '5.00'], 5, ['-', '', 'X']], // the minus stays where it is
  [['From $', '40', '/night'], 40, ['From ', 'X', '/night']],
  [['$40', 'CAD'], 40, ['X', '']],
  [['5', 'EUR', '/ MTok'], 5, ['X', '', '/ MTok']],
]) {
  const { texts, joined, detections } = read(parts);
  const message = JSON.stringify(parts);
  assert.strictEqual(detections.length, 1, message);
  assert.strictEqual(detections[0].amount, price, message);
  assert.deepStrictEqual(plain(SplitPrice.distribute(texts, joined, [{ ...detections[0], value: 'X' }])), shown, message);
}

// Texts that stand next to each other but do not belong to one number.
for (const [parts, prices] of [
  [['Qty 2', '500 Ft'], [500]],
  [['It was $15.00.', '20,00 €'], [15, 20]],
  [['Released in 2020.', '15 $'], [15]],
  [['$40', '99'], [40]],
  [['12', '679,00 €'], [679]],
  [['$15.00', '^20'], [15]],
]) {
  assert.deepStrictEqual(plain(read(parts).detections.map(({ amount }) => amount)), prices, JSON.stringify(parts));
}

// Two prices in the same elements.
const range = read(['$', '10 - 20']);
const values = ['A', 'B'];
assert.deepStrictEqual(
  plain(SplitPrice.distribute(range.texts, range.joined, range.detections.map((detection, index) => ({ ...detection, value: values[index] })))),
  ['', 'A - B'],
);
assert.deepStrictEqual(plain(SplitPrice.touched(range.joined, range.detections[0])), [0, 1]);

// A number that is spelled out, one letter in each element
assert.strictEqual(SplitPrice.join([...'1 299,00 kr'], () => false, () => true).text, '1 299,00 kr');
assert.strictEqual(SplitPrice.join(['CAD', ...'180.00'], () => false, index => index > 1).text, 'CAD\n180.00');
assert.strictEqual(SplitPrice.join(['CAD', ...'180.00'], () => false).text, 'CAD\n1\n8\n0.\n0\n0');

console.log('split-price: all tests passed');
