/**
 * Finds prices in a piece of text.
 *
 * The text is read number by number. For each number the whole word or symbol on
 * each side is looked up, so "800 brands" never matches "rands" and "Mo-Fr 9:00"
 * never matches the Swiss "Fr". A number becomes a price only when that neighbour
 * is a currency mark and `judge` finds nothing that speaks against it: many marks
 * are also names of other things ("PHP 8.2", "Euro 6", "R16", "won 3 titles").
 *
 * Some marks need proof from the page ("10 Ft" can be feet). `detectAll` reports
 * them with `sure: false` when asked to, and the page scanner looks for the proof.
 */

/* eslint-disable no-var */
var CurrencyDetector = (() => {
  const marks = CurrencyMarks;

  // Verdicts of `judge`.
  const NO = 0;
  const NEEDS_PROOF = 1;
  const YES = 2;

  // The patterns name their letters and signs by range ("a-zÀ-ɏ", "₠-₿") because this file
  // loads in every frame of every page, and each \\p{L} makes that a tenth of a millisecond slower.
  const HAS_DIGIT = /\d/;
  // 1,234.50 | 1.234,50 | 1 234,50 | 1'234.50, then 1,23,456.78 (India), then a plain number.
  const NUMBER = new RegExp(
    "(?!0)\\d{1,3}([.,'’ \\u00a0\\u202f\\u2009])\\d{3}(?:\\1\\d{3})*(?!\\d)(?:[.,]\\d+)?" +
    '|\\d{1,2}(?:,\\d{2})+,\\d{3}(?!\\d)(?:\\.\\d+)?' +
    '|\\d+(?:[.,]\\d+)?',
    'g',
  );
  // "129,-" "129.–" "129:-": a dash where the cents would be.
  const DASH_CENTS = /[.,:][-–—−]{1,2}(?!\d)/y;
  // Scripts whose words touch their neighbours: "起始价500元", "US$65価格", "100 USD를".
  const TOUCHING_SCRIPT = /[\u0e00-\u0eff\u1000-\u109f\u1100-\u11ff\u1780-\u17ff\u3005-\u3007\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff66-\uff9f]/;
  const ZERO_WIDTH = /[\u200b-\u200f\u2060\u2066-\u2069\ufeff]/;
  const ANY_CURRENCY_SIGN = /[$¢-¥֏؋৲৳૱௹฿៛₠-₿﷼＄￠￡￥￦]/;

  function isDigit(char) {
    return char >= '0' && char <= '9';
  }

  let anyLetter = null;

  /** A letter that can continue a word. Chinese, Thai and the like end every word before them. */
  function isLetter(char) {
    if (!char) return false;
    if (char < '\u0080') return (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z');
    anyLetter ||= new RegExp('[\\p{L}\\p{M}]', 'u');
    return anyLetter.test(char) && (char < '\u0e00' || !TOUCHING_SCRIPT.test(char));
  }

  function isSpace(char) {
    if (!char) return false;
    if (char === ' ' || char === '\n' || char === '\t' || char === '\r') return true;
    if (char < '\u00a0') return false;
    return char === '\u00a0' || char === '\u202f' || char === '\u2009' || char === '\u200a' ||
      char === '\u3000' || ZERO_WIDTH.test(char);
  }

  function isDash(char) {
    return char === '-' || char === '−' || char === '–' || char === '—';
  }

  // A longer dash is punctuation, never a sign.
  function isMinus(char) {
    return char === '-' || char === '−';
  }

  /** How far apart are two parts of a price? 0: not at all, 1: a space, 2: they stand on two lines or in two elements. */
  function gapBetween(text, start, end) {
    if (start >= end) return 0;
    return text.slice(start, end).includes('\n') ? 2 : 1;
  }

  function skipSpaces(text, index, step) {
    let at = index;
    while (isSpace(text[at])) at += step;
    return at;
  }

  function wordEnd(text, start) {
    let at = start;
    while (isLetter(text[at])) at++;
    return at;
  }

  /** Start of the word whose last letter is at `last`. */
  function wordStart(text, last) {
    let at = last;
    while (at >= 0 && isLetter(text[at])) at--;
    return at + 1;
  }

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------

  /** Split "1.234,50" into its parts. Null when it is not one number (a date, a version). */
  function readNumber(raw) {
    const number = { whole: raw, cents: '', group: '', groups: null, indian: false, doubleDot: false };
    const separators = raw.match(/[^\d]/g);
    if (!separators) return number;

    const last = separators[separators.length - 1];
    const lastAt = raw.lastIndexOf(last);
    const digits = value => value.replace(/[^\d]/g, '');
    const groups = raw.split(last);

    if (separators.every(separator => separator === last)) {
      const regular = groups[0].length <= 3 && groups.slice(1).every(group => group.length === 3);
      number.whole = digits(raw);
      number.group = last;
      if (regular) {
        if (groups.length === 2 && groups[0] === '0') return { ...number, whole: '0', cents: groups[1], group: '' }; // 0.075
        // "1.234" is a thousand or has three decimals. The currency and the page decide.
        if (groups.length === 2 && (last === '.' || last === ',')) number.groups = groups;
        return number;
      }
      if (groups.length === 2) {
        // "$159,3452027" is a price and a year glued together. "$0.00001234" is a price.
        if (groups[1].length > 4 && groups[0].length > 1) return null;
        return { ...number, whole: groups[0], cents: groups[1], group: '' };
      }
      const tail = groups[groups.length - 1];
      if (last === ',' && tail.length === 3) return { ...number, indian: true };
      // "€1.299.99": some shops write both marks the same way. "1.2.34" stays a version.
      if (tail.length === 2 && groups[0].length <= 3 && groups.slice(1, -1).every(group => group.length === 3)) {
        return { ...number, whole: digits(raw.slice(0, lastAt)), cents: tail, doubleDot: true };
      }
      return null;
    }

    if (separators.indexOf(last) !== separators.length - 1 || (last !== '.' && last !== ',')) return null;
    const head = raw.slice(0, lastAt);
    const indian = separators[0] === ',' && head.split(',').slice(1, -1).some(group => group.length === 2);
    return { ...number, whole: digits(head), cents: raw.slice(lastAt + 1), group: separators[0], indian };
  }

  /**
   * Parse a number string that may use US or EU formatting.
   * @param {string} numStr - Raw number string (e.g. "1,000.50" or "1.000,50")
   * @param {string} format - 'auto', 'us', or 'eu'
   * @returns {number|null}
   */
  function parseNumber(numStr, format) {
    if (!numStr || !numStr.trim()) return null;
    const cleaned = numStr.trim().replace(/[\s'’]/g, '');
    if (format === 'us') return parseFloat(cleaned.replace(/,/g, ''));
    if (format === 'eu') return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));

    const decimalAt = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
    if (decimalAt === -1) return parseFloat(cleaned);
    const separator = cleaned[decimalAt];
    const mixed = cleaned.includes('.') && cleaned.includes(',');
    const single = cleaned.indexOf(separator) === decimalAt;
    if (!mixed && !(single && cleaned.length - decimalAt !== 4)) return parseFloat(cleaned.replace(/[.,]/g, ''));
    return parseFloat(`${cleaned.slice(0, decimalAt).replace(/[.,]/g, '')}.${cleaned.slice(decimalAt + 1)}`);
  }

  /** "62 159,90" without the "62 ". Null when nothing usable is left. */
  function withoutFirstGroup(number) {
    if (!isSpace(number.group)) return null;
    const cut = number.raw.indexOf(number.group) + 1;
    const raw = number.raw.slice(cut);
    const rest = raw[0] === '0' ? null : readNumber(raw);
    return rest && { ...rest, raw, start: number.start + cut, end: number.end, dash: number.dash };
  }

  /** All numbers of a text. Those that cannot be a price are marked `broken`. */
  function readNumbers(text, from) {
    const numbers = [];
    let found;
    NUMBER.lastIndex = from;
    while ((found = NUMBER.exec(text)) !== null) {
      let start = found.index;
      let end = start + found[0].length;

      // Dates, versions, IP addresses: "12.05.2024", "5.6.40". Drop the whole chain.
      if ((text[end] === '.' || text[end] === ',') && isDigit(text[end + 1])) {
        while ((text[end] === '.' || text[end] === ',') && isDigit(text[end + 1])) {
          end++;
          while (isDigit(text[end])) end++;
        }
        NUMBER.lastIndex = end;
        numbers.push({ start, end, broken: true });
        continue;
      }

      const number = readNumber(found[0]);
      const previous = text[start - 1];
      const beyond = text[start - 2];
      let broken = !number;
      if (previous === '.' || previous === ',') {
        if (isDigit(beyond)) {
          broken = true;
        } else if (number && !number.group && !number.cents && number.whole.length <= 2 &&
          (beyond === undefined || isSpace(beyond) || /[-−+~<>=:($£¥₠-₿]/.test(beyond))) {
          number.cents = number.whole; // .99
          number.whole = '';
          start--;
        }
      } else if ((previous === ':' || previous === '/') && isDigit(beyond)) {
        broken = true; // 18:00, 04/09/28
      } else if (previous === '#' || previous === '№' || previous === '_' || marks.unspacedMultipliers.has(previous)) {
        broken = true;
      }
      if (text[end] === ':' && isDigit(text[end + 1])) broken = true; // 8:00

      if (broken) {
        numbers.push({ start, end, broken: true });
        continue;
      }

      number.raw = text.slice(start, end);
      number.start = start;
      number.end = end;
      DASH_CENTS.lastIndex = end;
      if (!number.cents && DASH_CENTS.test(text)) {
        number.dash = true;
        number.end = DASH_CENTS.lastIndex;
        NUMBER.lastIndex = number.end;
      }
      numbers.push(number);
    }
    return numbers;
  }

  // "$3.459 / gal", "1,659 € pro Liter": fuel and power are sold in tenths of a cent.
  const PER = String.raw`^\s*(?:[A-Z]{3}\s*)?(?:\/|per\b|pro\b|a\b|par\b|al\b)\s*(?:1\s*)?`;
  const PER_LITRE = new RegExp(`${PER}(?:l|ltr|lit(?:er|re|ro|r)?|gal(?:lon)?|kwh|mwh|min(?:ute)?)\\b`, 'i');
  const PER_PIECE = new RegExp(`${PER}(?:share|unit|piece|pc|pcs|stk|stück|each|yd|yard|gb|call|token|image|request)\\b`, 'i');
  const ZERO_DECIMALS = new Set(ZERO_DECIMAL_CURRENCIES);

  /** Is the separator in "1.234" a decimal mark? Mostly it is a thousand, even "$4.008" on a page in English. */
  function hasThreeDecimals({ number, mark, multiplier }, page, after) {
    const decimalMark = page?.decimalMark;
    if (multiplier) return number.group === (decimalMark || '.'); // US$14.204 billion
    if (ZERO_DECIMALS.has(mark.currencies[0]) || number.groups[0].length > 1) return false;
    if (!decimalMark) return PER_LITRE.test(after);
    return number.group === decimalMark && (PER_LITRE.test(after) || PER_PIECE.test(after));
  }

  function valueOf(price, format, page, after) {
    const { number } = price;
    if (format === 'us' || format === 'eu') return parseNumber(number.raw, format);
    if (number.groups && hasThreeDecimals(price, page, after)) return parseFloat(number.groups.join('.'));
    return parseFloat(number.cents ? `${number.whole || '0'}.${number.cents}` : number.whole);
  }

  // ---------------------------------------------------------------------------
  // The marks around a number
  // ---------------------------------------------------------------------------

  /** Look up a whole word. */
  function lookUpWord(word, page) {
    const abbreviation = marks.abbreviations.get(word);
    if (abbreviation) return { kind: 'abbreviation', ...abbreviation };

    if (word.length === 3) {
      const code = word.toUpperCase();
      if (marks.codes.has(code)) {
        const currency = marks.codeAliases.get(code) || code;
        const found = { kind: 'code', code, currencies: [currency], side: 'after' };
        if (word === code) return found;
        // "100 eur" is money, "try 3" and "20 Ron" are not.
        return { ...found, informal: true, likeWord: marks.codesLikeWords.has(code) && !page?.usesCurrency(currency) };
      }
    }

    const lower = word.toLowerCase();
    const known = marks.words.get(lower);
    if (known) return { kind: 'word', word: lower, ...known };

    for (const [stem, info] of marks.hungarianStems) {
      if (!lower.startsWith(stem)) continue;
      const ending = lower.slice(stem.length);
      if (marks.hungarianEnding.test(ending)) return { kind: 'word', word: stem, ending, ...info };
    }
    return null;
  }

  function foreignMark(token, start, end) {
    return { kind: 'foreign', token, currencies: [], start, end };
  }

  /** "Canadian dollars", "pounds sterling": up to three words from `index` on. */
  function readPhrase(text, index) {
    let at = index;
    let phrase = '';
    let found = null;
    for (let count = 0; count < 3; count++) {
      const end = wordEnd(text, at);
      if (end === at) break;
      phrase += (count ? ' ' : '') + text.slice(at, end).toLowerCase();
      const info = marks.phrases.get(phrase);
      if (info) found = { kind: 'phrase', token: text.slice(index, end), ...info, start: index, end };
      if (!isSpace(text[end]) && text[end] !== '-') break;
      at = end + 1;
    }
    return found;
  }

  /** "EUR/USD" names an exchange rate, "100 EUR/hó" a price per month. */
  function isCurrencyPair(text, end) {
    return text[end] === '/' && marks.codes.has(text.slice(end + 1, end + 4)) && !isLetter(text[end + 4]);
  }

  // "500 T€" and "20 TEUR" are thousands in German, "35 MSEK" are millions.
  const CODE_WITH_MULTIPLIER = /^([kKTM])([A-Z]{3})$/;

  /** The mark that starts at `index`. */
  function readMarkAt(text, index, page) {
    const char = text[index];
    const symbol = marks.symbols.get(char);
    if (symbol) return { kind: 'symbol', token: char, ...symbol, start: index, end: index + 1 };
    if (!isLetter(char)) {
      for (const [sign, info] of marks.unspaced) {
        if (text.startsWith(sign, index)) return { kind: 'symbol', token: sign, ...info, start: index, end: index + sign.length };
      }
      return char && ANY_CURRENCY_SIGN.test(char) ? foreignMark(char, index, index + 1) : null;
    }

    const end = wordEnd(text, index);
    const word = text.slice(index, end);
    if (text[end] === '$') { // 100 HK$
      const code = marks.dollarPrefixes.get(word);
      if (code) return { kind: 'symbol', token: `${word}$`, currencies: [code], side: 'before', start: index, end: end + 1 };
      if (marks.foreignDollarPrefixes.has(word)) return foreignMark(`${word}$`, index, end + 1);
    }

    if (marks.phraseFirstWords.has(word.toLowerCase())) {
      const phrase = readPhrase(text, index);
      if (phrase) return phrase;
    }

    const scaled = CODE_WITH_MULTIPLIER.exec(word);
    if (scaled && marks.codes.has(scaled[2]) && !marks.codesLikeWords.has(scaled[2])) {
      const code = scaled[2];
      const multiplier = marks.letterMultipliers.get(scaled[1] === 'M' ? 'm' : 'k');
      return {
        kind: 'code', code, token: word, currencies: [marks.codeAliases.get(code) || code], side: 'after',
        start: index, end, multiplier: { ...multiplier, text: scaled[1], end },
      };
    }

    if (marks.foreignDollarCodes.has(word) || (marks.codes.has(word) && isCurrencyPair(text, end))) return foreignMark(word, index, end);
    const found = lookUpWord(word, page);
    if (!found) return null;
    // Leave the Hungarian ending out of the mark: "100 euró" + "ért".
    const markEnd = found.ending ? index + found.word.length : end;
    return { ...found, token: text.slice(index, markEnd), start: index, end: markEnd };
  }

  /** Is a word that starts at `start` only the end of a longer name? "Mo-Fr", "x86_R5", "EUR/USD 1.08" */
  function continuesName(text, start, floor) {
    const previous = text[start - 1];
    if (previous === undefined || !/[\d_#&/\\.@+–-]/.test(previous)) return false;
    if (floor > 0 && start - 1 <= floor) return false; // Rp100.000-Rp200.000
    // "(+Rp20.000)", "8 orang @Rp 50.000", " -EUR 5"
    return !(/[@+–-]/.test(previous) && (start < 2 || isSpace(text[start - 2]) || /[([]/.test(text[start - 2])));
  }

  /** The mark whose last character is at `last`. */
  function readMarkEnding(text, last, floor, page) {
    const char = text[last];
    const symbol = marks.symbols.get(char);
    if (symbol) {
      const start = wordStart(text, last - 1);
      const prefix = text.slice(start, last);
      if (prefix) {
        const code = char === '$' ? marks.dollarPrefixes.get(prefix) : (char === '¥' ? marks.yenPrefixes.get(prefix) : null);
        if (code) return { kind: 'symbol', token: prefix + char, currencies: [code], side: 'before', start, end: last + 1 };
        if (char === '$' && marks.foreignDollarPrefixes.has(prefix)) return foreignMark(prefix + char, start, last + 1);
      }
      return { kind: 'symbol', token: char, ...symbol, start: last, end: last + 1 };
    }

    // "U$S 100" is how South America writes US dollars.
    if ((char === 'S' || char === 'D') && text.slice(last - 2, last) === 'U$' && !isLetter(text[last - 3])) {
      return { kind: 'symbol', token: `U$${char}`, currencies: ['USD'], side: 'before', start: last - 2, end: last + 1 };
    }

    const dotted = char === '.' && isLetter(text[last - 1]);
    const lastLetter = dotted ? last - 1 : last;
    if (!isLetter(text[lastLetter])) {
      return ANY_CURRENCY_SIGN.test(char) ? foreignMark(char, last, last + 1) : null;
    }

    const start = wordStart(text, lastLetter);
    const word = text.slice(start, lastLetter + 1);
    if (text[start - 1] === '$' && !dotted && word.length > 1 && marks.dollarPrefixes.has(word)) { // $CA 100
      return { kind: 'symbol', token: `$${word}`, currencies: [marks.dollarPrefixes.get(word)], side: 'before', start: start - 1, end: last + 1 };
    }
    if (continuesName(text, start, floor)) return null;

    if (!dotted && marks.phraseLastWords.has(word.toLowerCase()) && isSpace(text[start - 1])) {
      let from = start;
      for (let count = 0; count < 2; count++) {
        const previous = skipSpaces(text, from - 1, -1);
        if (!isLetter(text[previous])) break;
        from = wordStart(text, previous);
        const info = marks.phrases.get(text.slice(from, last + 1).toLowerCase().replace(/\s+/g, ' '));
        if (info) return { kind: 'phrase', token: text.slice(from, last + 1), ...info, start: from, end: last + 1 };
      }
    }

    const found = lookUpWord(word, page);
    if (!found || found.ending || (dotted && !found.dot && found.kind !== 'code')) return null;
    return { ...found, token: word, dotted, start, end: last + 1 };
  }

  function isCompatible(narrow, wide) {
    return narrow.currencies.length > 0 && narrow.currencies.every(currency => wide.currencies.includes(currency));
  }

  /** The mark in front of a number, with the minus of "USD -5" and "$-5". */
  function readMarkBefore(text, number, floor, page) {
    let at = number.start - 1;
    let negative = false;
    if (isMinus(text[at]) || text[at] === '+') {
      // "PHP-3.01" and "A-10" are names. "$-5" and "USD -5" have a sign.
      if (isLetter(text[at - 1])) return null;
      negative = isMinus(text[at]);
      at--;
    }
    const last = skipSpaces(text, at, -1);
    if (last < floor) return null;
    const mark = readMarkEnding(text, last, floor, page);
    if (!mark || mark.start < floor) return null;
    mark.gap = gapBetween(text, last + 1, at + 1);
    mark.negative = negative;
    if (mark.kind !== 'symbol' || mark.token.length > 1) return mark;

    // A code in front of the sign: "USD $50", "US $50", "EUR €5".
    const beforeLast = skipSpaces(text, mark.start - 1, -1);
    if (beforeLast < floor || !isLetter(text[beforeLast])) return mark;
    const start = wordStart(text, beforeLast);
    const word = text.slice(start, beforeLast + 1);
    if (start < floor || /[\d_/-]/.test(text[start - 1])) return mark;
    if (mark.token === '$' && marks.foreignDollarCodes.has(word)) return foreignMark(`${word} $`, start, mark.end);
    const isCode = marks.codes.has(word) && isCompatible({ currencies: [marks.codeAliases.get(word) || word] }, mark);
    const isCountry = mark.token === '$' && marks.spacedDollarPrefixes.has(word);
    if (!isCode && !isCountry) return mark;
    const currency = isCode ? marks.codeAliases.get(word) || word : marks.dollarPrefixes.get(word);
    return { ...mark, token: text.slice(start, mark.end), currencies: [currency], start };
  }

  // "18 mil millones", "2 mil milhões": a thousand millions.
  const THOUSAND_MILLIONS = /\s(?:millones|milh[õo]es)\b/y;

  /** The multiplier at `index`: "2M", "5 million", "3 Mrd.", "5万". */
  function readMultiplier(text, index) {
    if (marks.unspacedMultipliers.has(text[index])) {
      return { multiplier: marks.unspacedMultipliers.get(text[index]), label: null, text: '', end: index + 1 };
    }

    const joined = isLetter(text[index]);
    const start = joined ? index : skipSpaces(text, index, 1);
    if (!isLetter(text[start])) return null;
    let end = wordEnd(text, start);
    const word = text.slice(start, end);
    const lower = word.toLowerCase();
    if (isDigit(text[end]) || text[end] === '²' || text[end] === '³') return null;

    if (word.length === 1) {
      // "5 m" is a length unless the letter touches the number or the sign: "5m $", "5 M€", "81,6 k €".
      const signFollows = marks.symbols.has(text[lower === 'k' ? skipSpaces(text, end, 1) : end]);
      if (!joined && !signFollows && word === lower) return null;
      if (word === 't') return null;
      const known = marks.letterMultipliers.get(word === 'T' && signFollows ? 'k' : lower);
      if (known) return { ...known, text: word, end, joined, letter: true };
      return marks.localMultiplierWords.has(word) ? { local: true, text: word, end, joined } : null;
    }

    let known = marks.multipliers.get(lower);
    if (!known) return marks.localMultiplierWords.has(word) ? { local: true, text: word, end, joined } : null;
    if (joined && lower === 'mil') return { ...known, local: true, text: word, end, joined }; // $5mil
    if (joined && word.length < 5 && !marks.joinedMultipliers.has(lower)) return null;
    if (lower === 'mm' && !joined) return null; // millimetres
    THOUSAND_MILLIONS.lastIndex = end;
    if (lower === 'mil' && THOUSAND_MILLIONS.test(text)) {
      end = THOUSAND_MILLIONS.lastIndex;
      known = marks.multipliers.get('billion');
    }
    // The dot belongs to "Mio." and "Mrd.", but ends the sentence after "million".
    if (text[end] === '.' && !isDigit(text[end + 1]) && word.length <= 4) {
      if (lower === 'mil') known = marks.multipliers.get('million'); // "10 mil. Kč"
      end++;
    }
    return { ...known, text: text.slice(start, end), end, joined };
  }

  // "5 millones de euros", "3 millions d'euros", "2 milioni di euro".
  const CONNECTOR = /\s*(?:de|di|d['’])\s*(?=\D)/y;
  // "10 $ CA", "100$US", "$50 US".
  const COUNTRY_AFTER_DOLLAR = /\s?(US|USD|CAD|CDN|AU|AUD|NZ|NZD|HK|HKD|SG|SGD|MXN)(?![A-Za-zÀ-ɏ\d])/y;

  function countryAfterDollar(text, index) {
    COUNTRY_AFTER_DOLLAR.lastIndex = index;
    const found = COUNTRY_AFTER_DOLLAR.exec(text);
    return found ? { currencies: [marks.dollarPrefixes.get(found[1])], end: COUNTRY_AFTER_DOLLAR.lastIndex } : null;
  }

  /** The mark after a number, with "million" and the like in between. */
  function readAfter(text, number, page) {
    const read = (from) => {
      const at = skipSpaces(text, from, 1);
      const mark = readMarkAt(text, at, page);
      if (!mark) return null;
      mark.gap = gapBetween(text, from, at);
      if (mark.token === '$') {
        const country = countryAfterDollar(text, mark.end);
        if (country) Object.assign(mark, country, { token: text.slice(mark.start, country.end) });
      } else if (mark.kind === 'symbol') { // "5 € EUR"
        const codeAt = skipSpaces(text, mark.end, 1);
        const code = text.slice(codeAt, codeAt + 3);
        if (isExplicitCode(code, mark) && !isLetter(text[codeAt + 3])) mark.end = codeAt + 3;
      }
      return mark;
    };

    const multiplier = number.dash ? null : readMultiplier(text, number.end);
    if (!multiplier || multiplier.local) {
      const mark = read(number.end);
      return { mark, multiplier: mark?.multiplier || multiplier };
    }
    CONNECTOR.lastIndex = multiplier.end;
    const connected = !multiplier.letter && CONNECTOR.test(text);
    const mark = read(connected ? CONNECTOR.lastIndex : multiplier.end);
    return { mark, multiplier };
  }

  function isExplicitCode(code, mark) {
    return marks.codes.has(code) && mark.currencies.length === 1 &&
      (marks.codeAliases.get(code) || code) === mark.currencies[0];
  }

  // ---------------------------------------------------------------------------
  // Judging: is this number next to a currency mark a price?
  // ---------------------------------------------------------------------------

  const SHOE_SIZES = /\b(?:UK|US|CM|JP|BR|COL|sizes?|gr\.|gr(?:ö|oe)(?:ß|ss)en?|maat|mérete?k?|taille|pointure|talla|taglia|velikost|rozmiar|schuh)\b/i;
  const PALLETS = /^\s*-?(?:pallets?|palett?en?|raklap|norm|certificates?|zertifikat)/i;
  const CAD_SOFTWARE = /^\s*(?:&|\+|-|\/|(?:and|or)\s)?\s*(?:software|program|files?|drawing|model|tool|design|system|user|block|librar|operator|engineer|draft|apps?\b|cam\b|viewer|workstation|package|solution|data|import|export|convers|course|axis|vendor|platform|format|seat|licen[cs]e)/i;
  const FUEL = /octane|okt[aá]n|petrol|gasoline|benzin|unleaded|\bfuel|\be5\b|\be10\b|\baki\b/i;
  const WEEKDAY_BEFORE = /(?:^|[^a-zß-ɏ])(?:mo|di|mi|do|sa|so|lu|ma|me|je|ve|montag|bis)\.?\s*[-–,&/+]?\s*$/i;
  const WEEKDAY_WITH_TIME = /(?:^|[^A-Za-zÀ-ɏ])(?:Mo|Di|Mi|Do|Sa|So)\.?:?\s*\d|\b[Uu]hr\b/;
  const TIME_AFTER = /^\s*(?:h\b|hod|óra|am\b|pm\b|a\.m|p\.m|[-–]\s*\d{1,2}(?::\d\d|\s*h\b))/i;
  const TYRES = /\b(?:tyres?|tires?|rims?|wheels?|mags?|radial|pneu|reifen)\b|\d{3}\s?\/\s?\d{2}/i;
  const NAME_GOES_ON = /^-[a-zß-ÿ]/;
  const UK_POSTCODE_AFTER = /^\s?\d[A-Z]{2}\b/;
  const FEET = /\b(?:elev|altitude|feet|foot|sq|square|depth|deep|height|high|tall|long|length|wide|width|cable|cord|hose|rope|ladder|summit|vertical|climb|gain|boat|ceiling|hdmi|usb|pvc)/i;
  const WEIGHT_AFTER = /^\s*(?:of\b(?!\s*(?:debt|fines?|funding|cash|damage|savings?|benefits?|tax|investment|profit))|per\s+(?:sq|cubic|acre|foot|inch|100)|(?:and\s+\d+\s+)?ounces?|oz\b|lighter|heavier|less\b|overweight|boneless|skinless|organic|ground|fresh|lean|beef|chicken|pork|meat|flour|butter|sugar|weight|force|foot|feet|torque)/i;
  const VALUE_BEHIND = /^\s*\((?:[a-z]+\s)?(?:US|CA|AU?|C)?[$€]/;
  const WEIGHT_NEAR = /\b(?:weigh\w*|lbs?|lost?|losing|gain\w*|shed|lift\w*|squat|bench|deadlift|carry|carries|payload|towing|tractive|thrust|kg|kilograms?|muscle|body\s?fat|capacity|loads?)\b/i;
  const NOT_SWISS_FRANCS = /^\s*(?:cfa|cfp|fcfa|fran[çc]ais|belges?|congolais|rwandais|burundais|guinéens?|luxemb|malgaches?)/i;
  const BULLION_AFTER = /^\s*(?:of\s+)?(?:silver|gold)/i;
  const MEDICAL = /warfarin|coumadin|anticoag|prothrombin|clotting|coagul|bleed|therapeutic|target\s+range|patient|dos(?:e|ing)\b/i;
  const PRONOUN_AFTER_WON = /^\s+(?:the|a|an|by|his|her|their|its|over|against|with|at|on|three|two|one|four|five|first)\b/i;

  /** Written the way money is: "5.00", "1,200", "5,-". */
  function isMoneyShaped(number) {
    return number.cents?.length === 2 || !!number.dash || (!!number.group && number.group !== ' ');
  }

  // "2024 EUR" heads a column of a balance sheet, "1999 EUR" and "2000 EUR" are prices.
  function isLikelyYear({ group, cents, dash, whole }) {
    return !group && !cents && !dash && whole.length === 4 && whole >= '1990' && whole <= '2035' &&
      !/(?:00|50|95|98|99)$/.test(whole);
  }

  function isAnyYear({ group, cents, dash, whole }) {
    return !group && !cents && !dash && /^(?:1[89]|20)\d\d$/.test(whole);
  }

  function isShoeSize({ whole, cents }, before, after) {
    return whole >= 15 && whole <= 50 && /^(?:0|5|33|66)?$/.test(cents) &&
      (SHOE_SIZES.test(before.slice(-25)) || SHOE_SIZES.test(after.slice(0, 25)));
  }

  /** @returns {number} NO, NEEDS_PROOF or YES */
  function judge(candidate, text, page) {
    const { mark, number, side } = candidate;
    const context = {
      text,
      page,
      after: text.slice(candidate.end, candidate.end + 40),
      before: text.slice(Math.max(0, candidate.start - 40), candidate.start),
      small: parseInt(number.whole || '0', 10),
      money: isMoneyShaped(number) || !!candidate.multiplier,
      proven: mark.currencies.some(currency => page?.usesCurrency(currency)),
    };
    const { after } = context;
    const [currency] = mark.currencies;

    if (number.whole.length > 1 && number.whole[0] === '0') return NO; // 007, 035
    if (number.indian && currency !== 'INR') return NO;
    if ((number.group === "'" || number.group === '’') && currency !== 'CHF' && currency !== 'EUR') return NO;
    if (side === 'before' && /^\s?[%‰°](?!\s?\d)/.test(after)) return NO; // "₺24.990 %25" is Turkish for 25% off
    if (/^[\\^_{]/.test(after)) return NO; // LaTeX: 10$^\circ$

    if (mark.kind === 'dash') return YES;
    if (mark.kind === 'symbol') return judgeSymbol(candidate, context);
    // The number goes on: "R5-A", "Lei 9610/98", "R 8 x 3". "RM10-RM20" is a range.
    if (side === 'before' && /^(?:[-–][A-ZÀ-Þ]|\/\d|\s?[x×]\s?\d|["″”])/.test(after) &&
      !after.startsWith(mark.token, 1)) return NO;
    if (mark.kind === 'phrase') return YES;
    if (mark.kind === 'code') return judgeCode(candidate, context);
    if (mark.kind === 'word') return judgeWord(candidate, context);
    return judgeAbbreviation(candidate, context);
  }

  function judgeSymbol({ mark, number, side }, { after, small, page }) {
    if (mark.token === '원') return small >= 100 || number.group ? YES : NO; // 3원칙
    if (mark.token !== '$') return YES;
    if (side === 'after' && mark.gap && !number.group && !number.cents && isLetter(after[0])) return NO; // kill -9 $PID
    // "$ 219.990" on a Spanish page is a peso of Argentina, Chile or Colombia.
    if (side === 'before' && number.group === '.' && page?.usesPesoSign) return NO;
    return YES;
  }

  function judgeCode(candidate, { text, after, before, small, money, proven }) {
    const { mark, number, side } = candidate;
    const inFront = side === 'before';
    const versionLike = number.cents.length <= 1 && !number.group && !candidate.multiplier;

    if ((mark.likeWord || mark.dotted) && !money) return NO; // "try 3", "in USD. 7900 Balboa Blvd"
    if (mark.informal && inFront && !money && !/^(?:USD|EUR|GBP)$/.test(mark.code)) return NO;
    if (isLikelyYear(number)) return NO;

    switch (mark.code) {
      case 'PHP': // PHP 8.2, PHP7
        return small < 10 && versionLike && !(proven && mark.gap) ? NO : YES;
      case 'TRY': // TRY 3 MONTHS FREE
        if (money || (proven && small >= 10)) return YES;
        return !inFront && small >= 10 ? YES : NO;
      case 'INR': // INR 2.5 is also a blood test
        return small < 10 && versionLike && (!proven || MEDICAL.test(text)) ? NO : YES;
      case 'RON': // 95 RON and RON 98 are petrol
        if (proven || money || small < 87 || small > 102) return YES;
        return FUEL.test(text) ? NO : (inFront ? NEEDS_PROOF : YES);
      case 'CAD': // Top 10 CAD software, 3CAD, CAD 5-axis
        if (money) return YES;
        if (inFront ? NAME_GOES_ON.test(after) : !mark.gap && small < 10) return NO;
        return CAD_SOFTWARE.test(after) ? NO : YES;
      case 'ILS': // ILS 27, the landing system of runway 27
        return inFront && !money && !proven && small <= 36 ? NO : YES;
      case 'EUR':
        if (!inFront || number.group) return YES;
        if (isShoeSize(number, before, after)) return NO;
        return small <= 6 && PALLETS.test(after) ? NO : YES;
      default:
        return YES;
    }
  }

  function judgeWord({ mark, number, side }, { text, before, after, small, money, proven }) {
    // "Euro 6", "Euro 2024", "Bucks 120", "won 3", "Rand 1957" name something.
    // "Euro 5,99" is a price because of the way the number is written.
    if (side === 'before') {
      if (money) return !mark.name && number.group !== ' ' ? YES : NO;
      if (mark.token !== 'euro' || small < 10 || isAnyYear(number) || isShoeSize(number, before, after)) return NO;
      return proven ? YES : NEEDS_PROOF;
    }
    if (mark.name && !money && (isAnyYear(number) || mark.token !== mark.word)) return NO;

    switch (mark.word) {
      case 'euro': // "1.6 Euro 5", "UK 9 Euro 43"
        if (/^\s?[1-7][a-e]?(?![A-Za-zÀ-ɏ\d.,])/.test(after)) return NO;
        return small <= 15 && /^\s?(?:3[4-9]|4\d)(?![\d.,])/.test(after) ? NO : YES;
      case 'won': // "The 2 won the race"
        return (money || small >= 1000) && !PRONOUN_AFTER_WON.test(after) ? YES : NO;
      case 'pound':
      case 'pounds':
        if (VALUE_BEHIND.test(after)) return YES; // 23.4 billion pounds ($31 billion)
        if (WEIGHT_AFTER.test(after) || WEIGHT_NEAR.test(text)) return NO;
        return proven ? YES : NEEDS_PROOF;
      case 'franc':
      case 'francs':
        if (NOT_SWISS_FRANCS.test(after)) return NO;
        return proven ? YES : NEEDS_PROOF;
      case 'peso':
      case 'pesos':
        return proven ? YES : NO;
      case 'shekel':
      case 'shekels':
        return BULLION_AFTER.test(after) ? NO : YES;
      default:
        return mark.proof && !proven ? NEEDS_PROOF : YES;
    }
  }

  function judgeAbbreviation(candidate, { text, after, before, small, money, proven }) {
    const { mark, number, side } = candidate;
    const inFront = side === 'before';

    switch (mark.token) {
      case 'R': { // R199.99 is rand. R16, R5 and R 4.3 are tyres, cameras and software.
        if (!inFront || NAME_GOES_ON.test(after)) return NO;
        if (candidate.multiplier) return candidate.multiplier.letter && !proven ? NEEDS_PROOF : YES;
        if (number.cents.length === 2 || number.group === ',') return YES;
        if (number.cents || small < 10 || (small < 25 && TYRES.test(text)) || /\d\s?$/.test(before)) return NO;
        return proven && number.group !== '.' ? YES : NEEDS_PROOF;
      }
      case 'RM': // RM13 8BT is a postcode, RM750 a power supply, RM 1 a tool
        if (!inFront || UK_POSTCODE_AFTER.test(after) || NAME_GOES_ON.test(after)) return NO;
        return money || proven ? YES : NEEDS_PROOF;
      case 'RP':
      case 'Rp': // nothing costs 99 rupiah, but "Rp90-120 juta" is a range of millions
        if (small > 0 && small < 100 && !candidate.multiplier && !/^\s?[-–~]\s?\d/.test(after)) return NO;
        return mark.token === 'Rp' || proven || money ? YES : NEEDS_PROOF;
      case 'Fr': // Fr 9-17 Uhr is Friday, Fr 12.05. a date
        if (WEEKDAY_BEFORE.test(before) || TIME_AFTER.test(after) || WEEKDAY_WITH_TIME.test(`${before} ${after}`)) return NO;
        if (!mark.dotted && /^\./.test(after) && /^(?:0\d|1[0-2])$/.test(number.cents)) return NO;
        if (money || (mark.dotted && small >= 10)) return YES;
        return proven && small >= 25 ? YES : NEEDS_PROOF;
      case 'Ft':
      case 'FT':
      case 'ft': // 6 Ft tall, 10 Ft cable
        if (proven) return YES;
        if (mark.token !== 'Ft' || FEET.test(text)) return NO;
        return small >= 1000 || !candidate.knowsPage ? YES : NEEDS_PROOF;
      case 'lei':
      case 'Lei':
      case 'LEI': // "Lei 9610/98" is a law in Brazil
        return !inFront || money || proven ? YES : NO;
      default:
        if (proven || (money && mark.token !== 'RS')) return YES;
        return mark.proof || (!inFront && mark.side === 'before') ? NEEDS_PROOF : YES;
    }
  }

  // ---------------------------------------------------------------------------
  // Putting a number and its marks together
  // ---------------------------------------------------------------------------

  /** Where the text goes on behind a mark and its dot: "Rs. 799Rs. 2,499". */
  function behindMark(text, mark) {
    return skipSpaces(text, mark.dot && text[mark.end] === '.' ? mark.end + 1 : mark.end, 1);
  }

  /**
   * Does the mark after a number belong to the next number instead?
   * "Qty 5 $10", "Model 2 € 7,40 € 3,70" yes, "5 € 10,50 €" and "5 $ 10 $" no.
   */
  function belongsToNext(text, mark, hasOwnMark, numbers, index, page) {
    const next = numbers[index + 1];
    if (!next || behindMark(text, mark) !== next.start) return false;
    const gapAfter = gapBetween(text, mark.end, next.start);
    if (gapAfter !== mark.gap) return gapAfter < mark.gap;
    if (hasOwnMark) return true;
    const isMostlyInFront = mark.side === 'before';
    if (!isMostlyInFront && (isMoneyShaped(numbers[index]) || !isMoneyShaped(next))) return false;

    // When the last number of the row has no mark behind it, every mark stands in front.
    for (let last = index + 1; ; last++) {
      const follower = readMarkAt(text, skipSpaces(text, numbers[last].end, 1), page);
      if (!follower || (isMostlyInFront && follower.token !== mark.token)) return true;
      if (numbers[last + 1]?.start !== behindMark(text, follower)) return false;
    }
  }

  /** May this character follow the last character of a price? */
  function hasCleanEnd(text, end, mark, endsWithMark, number) {
    const next = text[end];
    if (next === undefined) return true;
    if (next === '_') return false;
    if (!endsWithMark) {
      if ((!isLetter(next) && !isDigit(next)) || number.dash) return true; // € 12,-pro Stück
      // Two texts glued together: "$14.95each", "$15Current price". "$2x" is mathematics.
      if (mark.kind !== 'symbol') return false;
      if (number.cents.length === 2) return true;
      const following = text[end + 1];
      return isLetter(following) && next !== next.toLowerCase() && following === following.toLowerCase();
    }
    if (mark.kind === 'symbol' || mark.ending) return true;
    if (isLetter(next) || isDigit(next)) return false;
    // "100 EUR-ért" has a Hungarian ending, "SKU-100USD-XL" and "CAD-CAM" are names.
    if (next === '-' && isLetter(text[end + 1])) {
      return mark.kind !== 'word' && text[end + 1] === text[end + 1].toLowerCase();
    }
    return true;
  }

  const LABEL_BEFORE = /(?:^|[^a-zß-ɏ])(?:nr|no|nº|n°|art|ref|sku|model|type?|str|vel|size)\.?:?\s*$/i;
  const HEBREW = /[\u0590-\u05ff]/;

  /**
   * May a price start with this number?
   * @returns {'yes'|'no'|'range'|'cut'} 'range': only as the second number of one ("5-10 €").
   *   'cut': only without its first group of digits, which ends something else ("A4 115,00 €").
   */
  function cleanStart(text, number, mark, floor) {
    const { start } = number;
    const previous = text[start - 1];
    const beyond = text[start - 2];
    const spaced = isSpace(number.group);
    const isSign = mark.kind === 'symbol' && mark.token !== '$';
    if (previous === undefined) return 'yes';
    // Right after another price: "200Ft400Ft", "100 EUR-200 EUR".
    if (floor > 0 && (start === floor || (start - 1 === floor && isDash(previous)))) return 'yes';

    if (isLetter(previous)) {
      if (/[xX]/.test(previous) && !isLetter(beyond)) return 'yes'; // 2x500 Ft
      const upper = previous !== previous.toLowerCase();
      if (!isLetter(beyond) || (upper && number.cents.length !== 2)) return spaced ? 'cut' : 'no'; // A4, SKU100
      // Two texts glued together: "Price150€", "Preis12,50 EUR", "Από209 EUR".
      return isSign || previous > '\u007f' || number.cents.length === 2 || number.group ? 'yes' : 'no';
    }
    if (previous === '_') return 'no';
    if (isDash(previous)) {
      if (isDigit(beyond)) return 'range';
      if (isLetter(beyond) && !HEBREW.test(beyond)) return spaced ? 'cut' : (isSign ? 'yes' : 'no'); // HS-761 229,00 €
    }
    return spaced && hasLabelBefore(text, start) ? 'cut' : 'yes';
  }

  function hasLabelBefore(text, start) {
    return LABEL_BEFORE.test(text.slice(Math.max(0, start - 10), start));
  }

  /** The multiplier behind the number of "€5M" and "$4.31 B", or null when it says something else. */
  function scaleOf(text, multiplier, mark, number, page) {
    const next = text[multiplier.end];
    if (isLetter(next) || isDigit(next)) return null;
    const local = marks.localMultipliers.get(mark.currencies[0])?.get(multiplier.text) ||
      marks.localMultipliers.get(page?.language || 'en')?.get(multiplier.text);
    if (local) return { ...multiplier, ...local };
    if (!multiplier.multiplier) return null;
    if (!multiplier.letter || multiplier.joined) return multiplier;
    // "$5 M" yes, "$5 M size", "$20.00 M" (a size too), "$20 T-shirt" and "R 5 K" no.
    if (mark.kind !== 'symbol' || (multiplier.text === 'M' && /^\d[059]$/.test(number.cents))) return null;
    const rest = text.slice(multiplier.end, multiplier.end + 6);
    if ((/^[-'’&+]/.test(rest) || (/^[/.]/.test(rest) && isLetter(rest[1]))) && !/^\/m²?\b/.test(rest)) return null; // € 139.500 K.K.
    const following = rest.trimStart()[0];
    if (!isLetter(following) && !isDigit(following)) return multiplier;
    return number.cents && /^\s+(?:[a-zß-ÿ]{2}|\d)/.test(rest) ? multiplier : null;
  }

  /** The money of the page for a price such as "899,-". */
  function bareDashMark(text, number, page) {
    const home = page?.homeCurrency;
    const separator = text[number.start + number.raw.length];
    if (!marks.bareDashes.get(separator)?.has(home)) return null;
    if (separator === '.' && /^\s*\d/.test(text.slice(number.end, number.end + 4))) return null; // 12.- 14. Mai
    return { kind: 'dash', token: text.slice(number.start + number.raw.length, number.end), currencies: [home], side: 'after', gap: 0 };
  }

  /** Every way to read one number as a price, the best guess first. */
  function readCandidates(text, numbers, index, floor, page) {
    const candidates = [];
    const number = numbers[index];
    const left = readMarkBefore(text, number, floor, page);
    const { mark: right, multiplier } = readAfter(text, number, page);
    const samePrice = left && right && (isCompatible(right, left) || isCompatible(left, right));
    const rightIsFree = right && !belongsToNext(text, right, left && !samePrice, numbers, index, page);

    if (left && left.kind !== 'foreign') {
      // In "€ 69.00 € 149.00" the second sign belongs to the second number.
      const repeats = right?.token === left.token && numbers[index + 1]?.start === behindMark(text, right);
      if (samePrice && rightIsFree && !repeats && hasCleanEnd(text, right.end, right, true)) {
        // Two marks for one price: "$33.99 CAD", "kr 775 SEK", "€5 EUR".
        const narrow = isCompatible(right, left) ? right : left;
        const kind = left.kind === 'symbol' || right.kind === 'symbol' ? 'symbol' : narrow.kind;
        candidates.push({
          number, mark: { ...narrow, kind, gap: left.gap, negative: left.negative }, side: 'before', multiplier,
          start: left.start, end: right.end,
        });
        return candidates;
      }
      // "EUR 498.20₸" states a rate, the amount is in the other currency. "$100 ARS" are pesos.
      if (right?.kind === 'foreign' && (!right.gap || (left.token === '$' && rightIsFree))) return candidates;

      const scaled = multiplier && !right?.multiplier ? scaleOf(text, multiplier, left, number, page) : null;
      let mark = left;
      let end = scaled ? scaled.end : number.end;
      if (left.token === '$' && !scaled) {
        const country = countryAfterDollar(text, end); // $50 US
        if (country) {
          mark = { ...left, ...country };
          end = country.end;
        }
      }
      if (repeats || hasCleanEnd(text, end, mark, false, number)) {
        candidates.push({ number, mark, side: 'before', multiplier: scaled, start: left.start, end });
      }
      if (repeats) return candidates;
    }

    if (rightIsFree && right.kind !== 'foreign' && hasCleanEnd(text, right.end, right, true)) {
      const start = cleanStart(text, number, right, floor);
      const own = start === 'cut' ? withoutFirstGroup(number) : number;
      if (start !== 'no' && own) {
        const candidate = {
          number: own, mark: right, side: 'after', multiplier, start: own.start, end: right.end,
          mustBeRange: start === 'range',
        };
        // "12€50" is 12.50 in French.
        const cents = right.token === '€' && !right.gap && !number.cents && !number.group && !multiplier &&
          /^\d{2}(?![\d.,])/.exec(text.slice(right.end, right.end + 3));
        if (cents) {
          candidate.number = { ...number, cents: cents[0] };
          candidate.end += 2;
        }
        candidates.push(candidate);
      }
    }

    const bare = !left && !right && number.dash ? bareDashMark(text, number, page) : null;
    if (bare && cleanStart(text, number, bare, floor) === 'yes') {
      candidates.push({ number, mark: bare, side: 'after', multiplier: null, start: number.start, end: number.end });
    }
    return candidates;
  }

  /** One slot per number, with its price when it has one. */
  function readSlots(text, numbers, page) {
    let floor = 0;
    return numbers.map((number, index) => {
      const slot = { number, price: null };
      if (number.broken || number.start < floor) {
        if (number.broken) floor = Math.max(floor, number.end);
        return slot;
      }
      for (const candidate of readCandidates(text, numbers, index, floor, page)) {
        candidate.knowsPage = !!page;
        candidate.verdict = judge(candidate, text, page);
        if (candidate.verdict > (slot.price?.verdict || NO)) slot.price = candidate;
      }
      if (slot.price) floor = slot.price.end;
      else slot.multiplier = readMultiplier(text, number.end);
      return slot;
    });
  }

  const DASH_GAP = /^\s?(?:[-–—−~〜～]|至|到)\s?$/;
  const WORD_GAP = /^\s(?:to|bis|tot|til|till|à|a|al|až|do)\s$/i;
  const AND_GAP = /^\s(?:and|und|et|y|e|och|og|a|i|és)\s$/i;
  const BETWEEN = /(?:^|[^a-zß-ɏ])(?:between|zwischen|entre|tra|fra|mellem|mellan|mezi|między|from|von|de|od|ab|da)\s*$/i;

  /** "10-20 €", "$10-20", "5–10 million USD": one mark for two numbers. */
  function readRanges(text, slots, page) {
    for (let index = 0; index < slots.length - 1; index++) {
      const first = slots[index];
      const second = slots[index + 1];
      if (first.number.broken || second.number.broken) continue;
      if (first.price && second.price) {
        shareMultiplier(text, first.price, second.price);
        continue;
      }
      if (!first.price && !second.price) continue;
      const low = Number(first.number.whole);
      const high = Number(second.number.whole);
      if (low > high && !(first.price || second.price).multiplier) continue;

      const firstEnd = first.price ? first.price.end : first.multiplier?.end || first.number.end;
      const secondStart = second.price ? second.price.start : second.number.start;
      const gap = text.slice(firstEnd, secondStart);
      const dash = DASH_GAP.test(gap);
      const spaced = isSpace(gap[0]);
      if (!dash && !WORD_GAP.test(gap) && !(AND_GAP.test(gap) && BETWEEN.test(text.slice(0, first.number.start)))) continue;

      if (first.price) {
        if (first.price.side !== 'before') continue;
        const end = second.multiplier?.end || second.number.end;
        const rest = text.slice(end, end + 12);
        if (isLetter(rest[0]) || /^[°²³_]|^\s?%|^[-–/]\d/.test(rest)) continue;
        // "$10 - 20 pieces": with spaces around the dash the second number may count something else.
        if (spaced && isLetter(rest.trimStart()[0]) && !/^\s*(?:per|a|an|each|pro|par)\b/i.test(rest)) continue;
        second.price = { ...first.price, number: second.number, multiplier: second.multiplier, start: second.number.start, end };
        if (second.multiplier && !first.price.multiplier) first.price.multiplier = { ...second.multiplier, borrowed: true };
        first.price.range = true;
        second.price.range = true;
      } else {
        const { start } = first.number;
        if (second.price.side !== 'after' || isLetter(text[start - 1]) || hasLabelBefore(text, start) ||
          cleanStart(text, first.number, second.price.mark, 0) !== 'yes') continue;
        // "20-30 000 €" starts at 20 thousand. "15-50 277 $" is no range.
        const inThousands = low > 0 && low * 1000 <= high && !!second.number.group;
        if (inThousands && (first.number.group || first.number.cents || high % 1000)) continue;
        // "Pack of 5 - 20 €" has a dash between two things, "Price: 5 - 20 €" a range.
        const lead = text.slice(0, first.number.start).trimEnd();
        if (dash && spaced && lead && !/[:(,;|•>]$/.test(lead) && !BETWEEN.test(lead)) continue;
        const own = first.multiplier || (second.price.multiplier && { ...second.price.multiplier, borrowed: true }) ||
          (inThousands && { multiplier: 1000 });
        first.price = {
          ...second.price, number: first.number, multiplier: own || null, mustBeRange: false,
          start: first.number.start, end: firstEnd,
        };
        first.price.range = true;
        second.price.range = true;
      }
    }
    for (const slot of slots) {
      if (!slot.price?.mustBeRange || slot.price.range) continue;
      const number = withoutFirstGroup(slot.price.number); // Art. 435-62 159,90 €
      slot.price = number && { ...slot.price, number, start: number.start };
    }
  }

  // "$5–$10 million" means five million too, "$500 to $1 million" does not.
  function shareMultiplier(text, first, second) {
    if (first.multiplier || !second.multiplier || second.multiplier.borrowed) return;
    const gap = text.slice(first.end, second.start);
    if (!DASH_GAP.test(gap) && !WORD_GAP.test(gap)) return;
    if (first.mark.currencies[0] !== second.mark.currencies[0]) return;
    if (Number(first.number.whole) <= Number(second.number.whole)) first.multiplier = { ...second.multiplier, borrowed: true };
  }

  const EQUALS_MONEY = /^\s*[=≈]\s*(?:(?:[A-Z]{3}|[$£¥฿₠-₿])\s?\d|\d[\d.,]*\s?(?:[A-Z]{3}(?![A-Za-z])|[$£¥฿₠-₿]))/;
  const MONEY_EQUALS = /(?:\d\s?(?:[A-Z]{3}|[$£¥฿₠-₿])|(?:[A-Z]{3}|[$£¥฿₠-₿])\s?\d[\d.,]*)\s*[=≈]\s*$/;
  const EQUALS = /^\s*[=≈]\s*$/;

  /** "1 USD = 0.92 EUR" and "117 RSD = 1 EUR" state a rate. Converting it says nothing, so both sides stay. */
  function dropRates(text, slots) {
    for (let index = 0; index < slots.length; index++) {
      const { price } = slots[index];
      if (!price || !/^10{0,3}$/.test(price.number.whole) || Number(price.number.cents)) continue;
      const next = slots[index + 1]?.price;
      const nextEquals = next && EQUALS.test(text.slice(price.end, next.start));
      // "7 nights at €100 = €700" is a sum.
      if (nextEquals && next.mark.currencies[0] === price.mark.currencies[0]) continue;
      if (nextEquals || EQUALS_MONEY.test(text.slice(price.end, price.end + 30))) {
        slots[index].price = null;
        if (nextEquals) slots[index + 1].price = null;
      } else if (MONEY_EQUALS.test(text.slice(Math.max(0, price.start - 30), price.start))) {
        const previous = slots[index - 1]?.price;
        const previousEquals = previous && EQUALS.test(text.slice(previous.end, price.start));
        if (previousEquals && previous.mark.currencies[0] === price.mark.currencies[0]) continue;
        slots[index].price = null;
        if (previousEquals) slots[index - 1].price = null;
      }
    }
  }

  /** The minus of "-$20" and "-20 €". "10 - 20 €" and "Bonus - $20" have a dash, not a sign. */
  function readSign(text, start, floor) {
    const sign = text[start - 1];
    if (start - 1 < floor || (!isMinus(sign) && sign !== '+')) return null;
    const beyond = text[start - 2];
    if (beyond !== undefined && !isSpace(beyond) && !/[([:=|~"'*>]/.test(beyond)) return null;
    return { negative: isMinus(sign), start: start - 1 };
  }

  /** Is the dot of "100 kr." a part of the mark? "It costs 100 kr. We ship today" needs it to end the sentence. */
  function ownsDot(text, start, end) {
    if (text[end + 1] === '\n') return true;
    const rest = text.slice(end + 1, end + 12).trimStart();
    if (rest) return rest[0] === rest[0].toLowerCase();
    return text.slice(0, start).trim().split(/\s+/).length <= 3;
  }

  function buildDetection(text, price, floor, format, page) {
    const { mark, number, side, multiplier } = price;
    let { start, end } = price;
    const value = valueOf(price, format, page, text.slice(end, end + 24));
    if (!Number.isFinite(value) || value > 1e15) return null;

    let negative = !!mark.negative && !price.range;
    // Right after another price the dash stands between the two.
    const followsPrice = floor > 0 && !text.slice(floor, start - 1).trim();
    const sign = negative || followsPrice ? null : readSign(text, start, floor);
    if (sign?.negative) { // the plus of "+$5" stays on the page
      start = sign.start;
      negative = true;
    }
    if (side === 'after' && mark.dot && text[end] === '.' && ownsDot(text, start, end)) end++;

    let negativeStyle = negative ? 'sign' : null;
    const left = skipSpaces(text, start - 1, -1);
    const right = skipSpaces(text, end, 1);
    // "($20.00)" on its own is a refund. "35 euros ($38)" is not.
    if (!sign && !negative && text[left] === '(' && text[right] === ')' && /(?:^|:)\s*$/.test(text.slice(0, left))) {
      start = left;
      end = right + 1;
      negative = true;
      negativeStyle = 'parentheses';
    }

    // Without the rounding "8.3 billion" becomes 8300000000.000001.
    const amount = Number((value * (multiplier?.multiplier || 1)).toPrecision(15));
    const detection = {
      amount: negative ? -amount : amount,
      currencies: [...mark.currencies],
      original: text.slice(start, end),
      symbol: mark.token,
      start,
      end,
      negativeStyle,
      sure: price.verdict === YES,
    };
    if (multiplier?.text) {
      const { label, joined } = multiplier;
      detection.compact = { multiplier: multiplier.multiplier, label, text: multiplier.text, joined: !!joined };
    }
    if (mark.ending) detection.ending = mark.ending;
    return detection;
  }

  /**
   * Find every price in a text.
   *
   * @param {string} text
   * @param {{ numberFormat?: string, page?: object, startIndex?: number, loose?: boolean }} options
   *   `page` comes from PageContext. `loose` also returns the marks that need proof.
   * @returns {Array<{ amount: number, currencies: string[], original: string, symbol: string, start: number, end: number, sure: boolean }>}
   */
  function detectAll(text, options = {}) {
    if (!text || !HAS_DIGIT.test(text)) return [];
    const { numberFormat = 'auto', page = null, startIndex = 0, loose = false } = options;

    const slots = readSlots(text, readNumbers(text, startIndex), page);
    if (!slots.some(slot => slot.price)) return [];
    dropRates(text, slots);
    readRanges(text, slots, page);

    const detections = [];
    let floor = 0;
    for (const { price } of slots) {
      if (!price || price.verdict === NO || (price.verdict === NEEDS_PROOF && !loose)) continue;
      const detection = buildDetection(text, price, floor, numberFormat, page);
      if (!detection || detection.start < floor) continue;
      floor = detection.end;
      detections.push(detection);
    }
    return detections;
  }

  /**
   * Find the first price in a selection. A mark that needs proof from the page
   * counts when the selection is little more than the price itself.
   *
   * @param {string} text - Selected text to analyze
   * @param {string} numberFormat - 'auto', 'us', or 'eu'
   * @param {{ maxLength?: number, startIndex?: number, page?: object }} options
   */
  function detectCurrency(text, numberFormat = 'auto', options = {}) {
    if (!text) return null;
    if (Number.isFinite(options.maxLength) && text.length > options.maxLength) return null;
    const startIndex = Number.isFinite(options.startIndex) ? Math.max(0, Math.floor(options.startIndex)) : 0;
    if (startIndex >= text.length) return null;

    const detections = detectAll(text, { numberFormat, page: options.page, startIndex, loose: true });
    const selected = text.trim().length;
    return detections.find(({ sure, original }) => sure || original.length >= selected * 0.5) || null;
  }

  /** The text begins with a mark that could belong to a number in the element before: "Ft / db". */
  function startsWithMark(text) {
    const mark = readMarkAt(text, 0, null);
    // "$$" is a price level, "$PID" a variable.
    return !!mark && mark.kind !== 'foreign' && !isLetter(text[mark.end]) && !isDigit(text[mark.end]) && !marks.symbols.has(text[mark.end]);
  }

  /** The text ends with a mark that could belong to a number in the next element: "From $". */
  function endsWithMark(text) {
    const mark = readMarkEnding(text, text.length - 1, 0, null);
    return !!mark && mark.kind !== 'foreign' && !marks.symbols.has(text[mark.start - 1]);
  }

  /** The text begins with a word such as "trillion" or "Mrd.", which could belong to a price in the element before. */
  function startsWithMultiplier(text) {
    const found = readMultiplier(text, 0);
    return !!found && found.multiplier >= 1e6 && found.text.length > 3;
  }

  /** The currency of a text that is only a currency code: "CAD". */
  function readCode(text) {
    return marks.codes.has(text) ? marks.codeAliases.get(text) || text : null;
  }

  return { detectCurrency, detectAll, startsWithMark, endsWithMark, startsWithMultiplier, readCode };
})();
