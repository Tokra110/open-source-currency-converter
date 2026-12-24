/* eslint-disable no-console */
const assert = require('assert');
const { summarize } = require('./read-report.js');

const report = {
  note: 'changes back',
  version: '1.3.3',
  saved: '2026-12-24T10:00:00.000Z',
  browser: 'Chrome',
  settings: { targetCurrency: 'HUF', debugMode: true, numberFormat: 'auto' },
  frames: [
    {
      address: 'https://shop.example/',
      isTop: true,
      scanner: { running: true, prices: 1, waiting: 0, page: { language: 'en' } },
      selection: { says: '20 pounds', where: 'p > i', html: '<i>20 pounds</i>' },
      texts: [
        { text: 1, says: '$10', shows: '3,273 Ft', where: 'b' },
        { text: 3, says: '$20', why: 'not read', where: 'b.price' },
        { text: 4, says: '20 pounds', why: '20 pounds: needs proof', where: 'p > i' },
        { text: 5, says: '500 Ft', why: '500 Ft: already HUF', where: 'p' },
      ],
      events: [
        { at: 100, what: 'converted', text: 1, from: '$10', to: '3,273 Ft', where: 'b' },
        { at: 110, what: 'converted', text: 2, from: '$20', to: '6,545 Ft', where: 'b.price' },
        { at: 900, what: 'site added', count: 1, texts: [{ text: 3, says: '$20' }], where: 'div' },
      ],
    },
    { address: 'https://ad.example/', texts: [], events: [] },
  ],
};

const lines = summarize(report);
const text = lines.join('\n');
assert.ok(text.includes('NOTE: changes back'));
assert.ok(text.includes('settings: targetCurrency "HUF", debugMode true\n'), 'only settings that differ from the defaults');
assert.ok(text.includes('SELECTED "20 pounds"'));
assert.ok(!text.includes('ad.example'), 'frames without prices say nothing');
// Another text node than before, but the same price: the site has put the original back.
assert.deepStrictEqual(lines.slice(lines.indexOf('-- went back: 1') + 1)[0], '  #3 "$20" stays, not read  b.price');
assert.ok(text.includes('-- stayed: 1\n  #4 "20 pounds"'));
assert.ok(text.includes('900 ms  site added  count "1"  texts #3 "$20"  div'));

const about = summarize(report, '$20').join('\n');
assert.ok(about.includes('6,545 Ft'));
assert.ok(!about.includes('3,273 Ft'));

console.log('read-report: all tests passed');
