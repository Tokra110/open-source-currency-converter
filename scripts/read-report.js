/* eslint-disable no-console */
/**
 * Shows a report of the debug mode in a short form. A whole one can have thousands of lines.
 *
 *   node scripts/read-report.js report.json            what went back, what stayed, first and last events
 *   node scripts/read-report.js report.json '$19.99'   everything about the texts with these words
 */
const fs = require('fs');
const { load } = require('./load.js');

const MAX_LINES = 40;

const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

/** At most 40 lines, the first and the last ones. */
function some(lines) {
  if (lines.length <= MAX_LINES) return lines;
  const half = MAX_LINES / 2;
  return [...lines.slice(0, half), `  ... ${lines.length - MAX_LINES} more ...`, ...lines.slice(-half)];
}

function describeText({ text, says, shows, why, hidden, where }) {
  return `  #${text} "${oneLine(says)}" ${shows === undefined ? `stays, ${why}` : `shows "${oneLine(shows)}"`}${hidden ? ' (hidden)' : ''}  ${where}`;
}

function describeEvent({ at, what, text, where, ...details }) {
  const rest = Object.entries(details).map(([key, value]) => (
    `${key} ${Array.isArray(value) ? value.map(({ text: number, says }) => `#${number} "${oneLine(says)}"`).join(', ') : `"${oneLine(value)}"`}`
  ));
  return `  ${String(at).padStart(7)} ms  ${what}${text ? ` #${text}` : ''}  ${rest.join('  ')}${where ? `  ${where}` : ''}`;
}

/** Prices that were converted once and now stand there as the site wrote them. */
function findWentBack({ texts, events }) {
  const converted = events.filter(({ what }) => what === 'converted');
  const numbers = new Set(converted.map(({ text }) => text));
  const sources = new Set(converted.map(({ from }) => from.trim()));
  return texts.filter(({ text, says, shows }) => shows === undefined && (numbers.has(text) || sources.has(says.trim())));
}

function summarizeFrame(frame, words) {
  const { texts = [], events = [], scanner = {}, selection } = frame;
  const lines = [`== ${frame.isTop ? 'page' : 'frame'} ${frame.address}`];
  if (frame.error) lines.push(`  the report failed: ${frame.error}`);
  lines.push(`  ${scanner.running ? 'running' : 'NOT running'}, ${scanner.prices} prices, ${scanner.waiting} waiting, ` +
    `recorded from ${frame.recordedFrom} to ${frame.recordedTo} ms, ${frame.size}, ${frame.droppedEvents} events dropped`);
  if (!scanner.running) lines.push(`  ${JSON.stringify(scanner)}`);
  if (scanner.page) lines.push(`  the page says: ${JSON.stringify(scanner.page)}`);
  if (selection) lines.push(`  SELECTED "${oneLine(selection.says)}"  ${selection.where}`, `    ${selection.html}`);

  const section = (title, found) => found.length && lines.push(`-- ${title}: ${found.length}`, ...some(found));
  if (words) {
    const found = texts.filter(({ says, shows }) => `${says} ${shows}`.includes(words));
    const numbers = new Set(found.map(({ text }) => text));
    section('texts', found.flatMap(entry => [describeText(entry), ...(entry.html ? [`    ${entry.html}`] : [])]));
    section('events', events
      .filter(event => numbers.has(event.text) || JSON.stringify(event).includes(JSON.stringify(words).slice(1, -1)))
      .map(describeEvent));
    return lines;
  }
  section('errors', events.filter(({ what }) => what === 'error').map(describeEvent));
  section('went back', findWentBack(frame).map(describeText));
  section('stayed', texts.filter(({ why, hidden }) => /: /.test(why) && !/: already /.test(why) && !hidden).map(describeText));
  section('not read', texts.filter(({ why }) => why === 'not read').map(describeText));
  section('events', events.map(describeEvent));
  return lines;
}

/** @returns {string[]} lines to print */
function summarize(report, words = '') {
  const { DEFAULT_SETTINGS } = load(['src/shared/constants.js']);
  const changed = Object.entries(report.settings).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(DEFAULT_SETTINGS[key]));
  return [
    `NOTE: ${report.note || '(none)'}`,
    `version ${report.version}, saved ${report.saved}, rates from ${report.ratesFrom}, ${report.browser}`,
    `settings: ${changed.map(([key, value]) => `${key} ${JSON.stringify(value)}`).join(', ')}${report.isSiteDisabled ? ', DISABLED on this site' : ''}`,
    ...report.frames
      .filter(({ isTop, error, texts, events }) => isTop || error || texts?.length || events?.some(({ what }) => what === 'error'))
      .flatMap(frame => summarizeFrame(frame, words)),
  ];
}

if (require.main === module) {
  const [file, words] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: node scripts/read-report.js <report.json> [words of a price]');
    process.exitCode = 2;
  } else {
    console.log(summarize(JSON.parse(fs.readFileSync(file, 'utf8')), words).join('\n'));
  }
}

module.exports = { summarize };
