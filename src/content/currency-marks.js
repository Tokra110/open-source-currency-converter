/**
 * Every way a page can write a currency: symbols, short forms, codes and words,
 * and the words that multiply a number ("5 million", "3 Mrd.").
 *
 * Each mark has `currencies` (more than one when the mark is shared, like "$")
 * and `side`, the side of the number where it normally stands.
 */

/* eslint-disable no-var, no-unused-vars */
var CurrencyMarks = (() => {
  const DOLLARS = ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD'];
  const YEN = ['JPY', 'CNY'];
  const KRONER = ['SEK', 'NOK', 'DKK', 'ISK'];

  const mark = (currencies, side, options) => ({ currencies, side, ...options });

  const symbols = new Map([
    ['$', mark(DOLLARS, 'before')],
    ['€', mark(['EUR'], 'after')],
    ['£', mark(['GBP'], 'before')],
    ['¥', mark(YEN, 'before')],
    ['￥', mark(YEN, 'before')],
    ['₹', mark(['INR'], 'before')],
    ['₩', mark(['KRW'], 'before')],
    ['₺', mark(['TRY'], 'after')],
    ['₱', mark(['PHP'], 'before')],
    ['฿', mark(['THB'], 'before')],
    ['₪', mark(['ILS'], 'after')],
  ]);

  // Letters that touch the sign: "US$5", "CN¥5".
  const dollarPrefixes = new Map(Object.entries({
    US: 'USD', USD: 'USD', A: 'AUD', AU: 'AUD', AUD: 'AUD', C: 'CAD', CA: 'CAD', CAD: 'CAD',
    CDN: 'CAD', CAN: 'CAD', NZ: 'NZD', NZD: 'NZD', S: 'SGD', SG: 'SGD', SGD: 'SGD',
    HK: 'HKD', HKD: 'HKD', MX: 'MXN', Mex: 'MXN', MEX: 'MXN', MXN: 'MXN', R: 'BRL',
  }));
  const yenPrefixes = new Map(Object.entries({ CN: 'CNY', CNY: 'CNY', RMB: 'CNY', JP: 'JPY', JPY: 'JPY' }));

  // Letters with a space before the sign: "US $50". "A $50 gift" is an article and
  // "Los Angeles, CA $50" is a state, so those are not here.
  const spacedDollarPrefixes = new Set(['US', 'AU', 'NZ', 'SG', 'HK']);

  // Dollars and pesos without an ECB rate. "NT$500" must not read as 500 US dollars.
  const foreignDollarPrefixes = new Set((
    'NT TW TWD J JM JMD TT TTD EC XCD BZ BZD BDS BBD B BS BSD BN BND FJ FJD N NA NAD G GY GYD L LR LRD ' +
    'RD DOP AR ARS CL CLP COL COP U UY UYU MOP SR SRD SB SI T TOP WS ZW CU CUP Bs Ch KY KYD CI'
  ).split(' '));

  // The same dollars and pesos written as codes: "$100 ARS", "COP $50.000".
  const foreignDollarCodes = new Set((
    'ARS CLP COP COL UYU DOP TWD NTD JMD TTD BBD BSD BZD XCD FJD NAD LRD GYD SRD KYD BMD BND CUP CUC SBD ZWL'
  ).split(' '));

  // Short forms. Upper and lower case matter: "Ft" is forint, "ft" is mostly feet.
  // `dot`: may end with a dot ("kr. 100").
  // `proof`: also means something else, so the page has to show that it uses this
  // currency, unless the number is written like money.
  const abbreviations = new Map(Object.entries({
    kr: mark(KRONER, 'after', { dot: true }),
    Kr: mark(KRONER, 'after', { dot: true }),
    KR: mark(KRONER, 'after', { dot: true, proof: true }),
    'zł': mark(['PLN'], 'after', { dot: true }),
    'Zł': mark(['PLN'], 'after', { dot: true }),
    'ZŁ': mark(['PLN'], 'after', { dot: true }),
    zl: mark(['PLN'], 'after', { dot: true, proof: true }),
    'Kč': mark(['CZK'], 'after', { dot: true }),
    'kč': mark(['CZK'], 'after', { dot: true }),
    'KČ': mark(['CZK'], 'after', { dot: true }),
    Kc: mark(['CZK'], 'after', { dot: true, proof: true }),
    Ft: mark(['HUF'], 'after', { dot: true, proof: true }),
    FT: mark(['HUF'], 'after', { dot: true, proof: true }),
    ft: mark(['HUF'], 'after', { dot: true, proof: true }),
    lei: mark(['RON'], 'after'),
    Lei: mark(['RON'], 'after'),
    LEI: mark(['RON'], 'after'),
    Fr: mark(['CHF'], 'before', { dot: true, proof: true }),
    SFr: mark(['CHF'], 'before', { dot: true }),
    sFr: mark(['CHF'], 'before', { dot: true }),
    Sfr: mark(['CHF'], 'before', { dot: true }),
    R: mark(['ZAR'], 'before', { proof: true }),
    RM: mark(['MYR'], 'before'),
    Rp: mark(['IDR'], 'before', { dot: true }),
    RP: mark(['IDR'], 'before', { dot: true, proof: true }),
    Rs: mark(['INR'], 'before', { dot: true }),
    RS: mark(['INR'], 'before', { dot: true, proof: true }),
    TL: mark(['TRY'], 'after', { proof: true }),
    'лв': mark(['BGN'], 'after', { dot: true }),
  }));

  const codeAliases = new Map([['RMB', 'CNY'], ['NIS', 'ILS']]);
  const codes = new Set([...ECB_CURRENCIES, ...codeAliases.keys()]);

  // Codes that are also words, names or terms in some language. In small letters
  // they are not read as a currency: "try 3", "php 8", "Ron 20", "nok 5".
  const codesLikeWords = new Set(['TRY', 'PHP', 'RON', 'CAD', 'NOK', 'ILS', 'NIS', 'SEK', 'ISK', 'HUF', 'BGN']);

  // Words. `name`: also a person, a place or a verb, so it counts only in small
  // letters ("172 Lev Tolstoy Street") and never in front of a number ("won 3").
  const words = new Map();
  function addWords(currencies, list, options) {
    for (const word of list.split(' ')) words.set(word, mark(currencies, 'after', options));
  }
  addWords(['EUR'], 'euro euros euró euroa eurot eura evro evra evrov avro eiro eurų евро євро ευρώ');
  addWords(DOLLARS, (
    'dollar dollars dollár dólar dólares dolar dolari dolarów dolary dolarů dolara dolarjev ' +
    'dollaro dollari dollaria доллар доллара долларов долар долара доларів'
  ));
  addWords(DOLLARS, 'buck bucks', { name: true });
  addWords(['GBP'], 'quid', { name: true });
  addWords(['GBP'], 'pound pounds', { name: true, proof: true });
  addWords(['CHF'], 'franken franchi');
  addWords(['CHF'], 'franc francs', { name: true, proof: true });
  addWords(['SEK'], 'kronor krona');
  addWords(['NOK', 'DKK'], 'kroner krone');
  addWords(['ISK'], 'krónur króna kronur');
  addWords(['CZK'], 'korun koruna koruny korunas');
  addWords(['PLN'], 'zloty zlotys złoty złote złotych złotego zlotych');
  addWords(['HUF'], 'forint forints forintů forintov');
  addWords(['RON'], 'leu', { name: true });
  addWords(['TRY'], 'lira liras lirası', { name: true });
  addWords(['BRL'], 'reais');
  addWords(['MXN', 'PHP'], 'peso pesos', { proof: true });
  addWords(['JPY'], 'yen yens');
  addWords(['CNY'], 'yuan yuans renminbi kuai', { name: true });
  addWords(['INR'], 'rupee rupees');
  addWords(['KRW'], 'won', { name: true });
  addWords(['THB'], 'baht');
  addWords(['MYR'], 'ringgit ringgits');
  addWords(['IDR'], 'rupiah rupiahs');
  addWords(['ILS'], 'shekel shekels sheqel sheqels');
  addWords(['ZAR'], 'rand rands', { name: true });
  addWords(['BGN'], 'lev leva', { name: true, proof: true });

  // Hungarian puts its endings on the word itself: "100 euróért", "20 dollárból".
  const hungarianStems = [
    ['euró', mark(['EUR'], 'after')],
    ['dollár', mark(DOLLARS, 'after')],
    ['forint', mark(['HUF'], 'after')],
  ];
  const hungarianEnding = /^(?:[oa]?t|[oa]?s|[oa]?k|ért|ban?|ból|ra|ról|[rtv]al|nál|hoz|tól|ig|nyi|o?nként|já?(?:t|ba|val|ra|ból)?)$/;

  // Scripts that put no spaces between words.
  const unspaced = [
    ['円', mark(['JPY'], 'after')],
    ['元', mark(['CNY'], 'after')],
    ['원', mark(['KRW'], 'after')],
    ['บาท', mark(['THB'], 'after')],
  ];
  const unspacedMultipliers = new Map([
    ['千', 1e3], ['천', 1e3], ['万', 1e4], ['萬', 1e4], ['만', 1e4], ['億', 1e8], ['亿', 1e8], ['억', 1e8],
  ]);

  // "899,-" on a Norwegian page and "899:-" on a Swedish one are prices without any other mark.
  // Elsewhere "12.-" is mostly a date.
  const bareDashes = new Map([
    [',', new Set(['NOK', 'DKK', 'SEK', 'EUR', 'CZK', 'HUF'])],
    [':', new Set(['SEK'])],
    ['.', new Set(['CHF'])],
  ]);

  const phrases = new Map();
  function addPhrases(currency, list) {
    for (const phrase of list.split('|')) phrases.set(phrase, mark([currency], 'after'));
  }
  addPhrases('USD', (
    'us dollar|us dollars|american dollar|american dollars|dollars américains|dólares estadounidenses|' +
    'dólares americanos|amerikai dollár'
  ));
  addPhrases('AUD', 'australian dollar|australian dollars|aussie dollar|aussie dollars|ausztrál dollár');
  addPhrases('CAD', 'canadian dollar|canadian dollars|dollars canadiens|dólares canadienses|kanadai dollár');
  addPhrases('NZD', 'new zealand dollar|new zealand dollars|kiwi dollars');
  addPhrases('SGD', 'singapore dollar|singapore dollars');
  addPhrases('HKD', 'hong kong dollar|hong kong dollars');
  addPhrases('MXN', 'mexican peso|mexican pesos|pesos mexicanos');
  addPhrases('PHP', 'philippine peso|philippine pesos');
  addPhrases('GBP', 'pound sterling|pounds sterling|british pound|british pounds|livres sterling|libras esterlinas|angol font');
  addPhrases('CHF', 'swiss franc|swiss francs|francs suisses|schweizer franken|svájci frank');
  addPhrases('SEK', 'swedish krona|swedish kronor|svenska kronor|svéd korona');
  addPhrases('NOK', 'norwegian krone|norwegian kroner|norske kroner|norvég korona');
  addPhrases('DKK', 'danish krone|danish kroner|danske kroner|dán korona');
  addPhrases('ISK', 'icelandic krona|icelandic kronur|icelandic krónur');
  addPhrases('CZK', 'czech koruna|czech korunas|czech crowns|cseh korona');
  addPhrases('PLN', 'polish zloty|polish zlotys|lengyel zloty');
  addPhrases('HUF', 'hungarian forint|hungarian forints|magyar forint');
  addPhrases('RON', 'romanian leu|romanian lei|román lej');
  addPhrases('TRY', 'turkish lira|turkish liras|türk lirası|török líra');
  addPhrases('BRL', 'brazilian real|brazilian reais');
  addPhrases('ZAR', 'south african rand');
  addPhrases('JPY', 'japanese yen|japán jen');
  addPhrases('CNY', 'chinese yuan|kínai jüan');
  addPhrases('KRW', 'korean won|south korean won');
  addPhrases('THB', 'thai baht');
  addPhrases('MYR', 'malaysian ringgit');
  addPhrases('IDR', 'indonesian rupiah');
  addPhrases('INR', 'indian rupee|indian rupees');
  addPhrases('ILS', 'israeli shekel|israeli shekels|new israeli shekels');
  addPhrases('BGN', 'bulgarian lev|bulgarian leva');
  const phraseFirstWords = new Set([...phrases.keys()].map(phrase => phrase.split(' ')[0]));
  const phraseLastWords = new Set([...phrases.keys()].map(phrase => phrase.split(' ').pop()));

  // The page keeps its own word ("5 Mrd. €" becomes "1,800 Mrd. Ft"), so the exact
  // value matters only where the full amount is shown.
  const multipliers = new Map();
  function addMultipliers(multiplier, label, list) {
    for (const word of list.split(' ')) multipliers.set(word, { multiplier, label });
  }
  addMultipliers(1e3, 'K', (
    'thousand thousands ezer tisíc tis tys tausend tsd mille mila mil tusen tusind duizend bin ribu ribuan mii tisuća tisoč tuhatta ' +
    'тыс тысяча тысячи тысяч тисяч хиляди χιλ χιλιάδες אלף हजार हज़ार'
  ));
  addMultipliers(1e5, null, 'lakh lakhs lac lacs लाख');
  addMultipliers(1e6, 'M', (
    'million millions mio mn mm mln millió millionen millones millón millon milhões milhão milhoes milioni milione miljoen miljoner ' +
    'miljon miljoonaa miljonit miljoni miljonu milijonų milijona milijonov milijuna millioner milion miliony milionów milionů ' +
    'miliónov miliona milions milyon milioane juta jutaan млн миллион миллиона миллионов мільйон мільйона мільйонів милион милиона ' +
    'милиони εκατ εκατομμύρια εκατομμύριο מיליון'
  ));
  addMultipliers(1e7, null, 'crore crores cr करोड़ करोड़');
  addMultipliers(1e9, 'B', (
    'billion billions bn bln mrd milliard milliards milliarden milliárd miliard miliardy miliardów miliardi miliardo ' +
    'miljard miljarder miljardia miljardit milliarder miliar miliaran miliarde miliárd milijardi milijarde milyar mld mdr mds md mia ' +
    'bilhão bilhões bilhoes млрд миллиард миллиарда миллиардов мільярд мільярда мільярдів милиард милиарда милиарди ' +
    'δισ δισεκατομμύρια מיליארד'
  ));
  addMultipliers(1e12, 'T', (
    'trillion trillions tn trn trln triliun trilyon billió billionen billón billones trilhão trilhões трлн триллион триллиона триллионов'
  ));
  // Short ones may touch the number: "5bn", "3mio".
  const joinedMultipliers = new Set('bn bln mn mm mio mrd mln mld md mds tn trn trln cr ezer tys tsd lakh lac ribu juta'.split(' '));
  const letterMultipliers = new Map([
    ['k', multipliers.get('thousand')],
    ['m', multipliers.get('million')],
    ['b', multipliers.get('billion')],
    ['t', multipliers.get('trillion')],
  ]);

  // Short forms that mean this only next to one currency or on a page in one language:
  // "Rp339 M" is 339 billion, "₹67.3L" 67.3 lakh, "R$ 39,9 mi" 39.9 million.
  const [THOUSAND, LAKH, MILLION, BILLION, TRILLION] =
    ['thousand', 'lakh', 'million', 'billion', 'trillion'].map(word => multipliers.get(word));
  const PORTUGUESE = new Map([['mi', MILLION], ['bi', BILLION], ['tri', TRILLION]]);
  const localMultipliers = new Map([
    ['IDR', new Map([['M', BILLION], ['T', TRILLION], ['jt', MILLION], ['rb', THOUSAND]])],
    ['INR', new Map([['L', LAKH]])],
    ['BRL', PORTUGUESE],
    ['pt', PORTUGUESE],
    ['en', new Map([['mil', MILLION], ['bil', BILLION]])],
  ]);
  const localMultiplierWords = new Set([...localMultipliers.values()].flatMap(words => [...words.keys()]));

  return {
    symbols, dollarPrefixes, yenPrefixes, spacedDollarPrefixes, foreignDollarPrefixes, foreignDollarCodes,
    abbreviations, codes, codeAliases, codesLikeWords, words, hungarianStems, hungarianEnding,
    unspaced, unspacedMultipliers, bareDashes, phrases, phraseFirstWords, phraseLastWords,
    multipliers, joinedMultipliers, letterMultipliers, localMultipliers, localMultiplierWords,
  };
})();
