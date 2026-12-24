/**
 * What is a price and what is not. Most of these come from real pages.
 *
 * The [brackets] show what the detector has to find, the second part what it is
 * worth. "$", "¥" and "kr" as a currency mean that the mark alone does not say
 * which dollar, yen or krone it is.
 */

const prices = [
  // Signs and codes on either side
  ['It costs [$5].', '5 $'],
  ['[$100], which is a lot', '100 $'],
  ['"[$5]"', '5 $'],
  ['~[$5]', '5 $'],
  ['*[$5]', '5 $'],
  ['[$ 5]', '5 $'],
  ['[$5]/month', '5 $'],
  ['[$5]+', '5 $'],
  ['+[EUR 150]', '150 EUR'],
  ['[5 USD].', '5 USD'],
  ['[5 dollars].', '5 $'],
  ['FOR [10 USD]', '10 USD'],
  ['UNDER [50 EUR]', '50 EUR'],
  ['[50 ₺] or [₺50]', '50 TRY, 50 TRY'],
  ['[50 ₪] or [₪50]', '50 ILS, 50 ILS'],
  ['[₩50,000]', '50000 KRW'],
  ['[₱1,299.00]', '1299 PHP'],
  ['[5,000,000 THB]', '5000000 THB'],
  ['[INR. 71,232.00] Sale', '71232 INR'],

  // Which dollar, yen or krone
  ['[US $50] or [US$50]', '50 USD, 50 USD'],
  ['[USD$ 50] or [50 USD$]', '50 USD, 50 USD'],
  ['[$50 USD] or [USD $50]', '50 USD, 50 USD'],
  ['[$33.99 CAD] 5 left', '33.99 CAD'],
  ['MSRP: [$1,299.99 USD]', '1299.99 USD'],
  ['[AU$50] or [HK$ 500]', '50 AUD, 500 HKD'],
  ['[R$ 1.234,56]', '1234.56 BRL'],
  ['[kr 775 SEK]', '775 SEK'],
  ['[¥5,000]', '5000 ¥'],
  ['[5,000円] and [5000元]', '5000 JPY, 5000 CNY'],

  // Short forms with a dot
  ['[kr. 1.299,00]', '1299 kr'],
  ['[1.299,00 kr.]', '1299 kr'],
  ['It costs [100 kr]. We ship today', '100 kr'],
  ['[100 zł.]', '100 PLN'],
  ['[Kč 100] or [100 Kč.]', '100 CZK, 100 CZK'],
  ['[Rs. 1,234] or [Rs 500]', '1234 INR, 500 INR'],
  ['[₹ 500]/-', '500 INR'],
  ['[Fr. 12.50] or [Fr 12.50]', '12.5 CHF, 12.5 CHF'],
  ['[R1,234.56] or [R 199.99]', '1234.56 ZAR, 199.99 ZAR'],
  ['[RM50.00]', '50 MYR'],
  ['[Rp50.000,00]', '50000 IDR'],

  // A dash instead of cents, French cents
  ['[€ 129,-] or [129,- €]', '129 EUR, 129 EUR'],
  ['[129,- kr]', '129 kr'],
  ['[6 027,-Ft] or [80,-Euro]', '6027 HUF, 80 EUR'],
  ['[€ 12,-]pro Stück', '12 EUR'],
  ['[1.234,- Kč]', '1234 CZK'],
  ['[CHF 12.–]', '12 CHF'],
  ['[Fr. 25.-]', '25 CHF'],
  ['[12€50]', '12.5 EUR'],

  // Thousands and decimals
  ['[€ 1 299,00] or [1 299,00 €]', '1299 EUR, 1299 EUR'],
  ['[EUR 1.299,00]', '1299 EUR'],
  ['[1.950.000 USD]', '1950000 USD'],
  ['[$4.008]', '4008 $'],
  ['[1 234 567 Ft]', '1234567 HUF'],
  ['[$1,234.5678]', '1234.5678 $'],
  ['[kr 7.500.00] Add to cart', '7500 kr'],
  ['[$0.0025]', '0.0025 $'],
  ['[$0.125] per kWh', '0.125 $'],
  ['[0.042 USD]', '0.042 USD'],
  ['[$3.459] / gal', '3.459 $'],
  ['[1,659 €] pro Liter', '1.659 EUR'],
  ['[$0.00001234]', '0.00001234 $'],

  // Millions and the like
  ['[£1.2m]', '1200000 GBP'],
  ['[$1.2T]', '1200000000000 $'],
  ['[$5tn]', '5000000000000 $'],
  ['[$2 trillion]', '2000000000000 $'],
  ['[$8.3 billion]', '8300000000 $'],
  ['[US$14.204 billion]', '14204000000 USD'],
  ['[$4.31 B] -2.68%', '4310000000 $'],
  ['[$2bil] in Euro Debt', '2000000000 $'],
  ['tops [$1 trln] or [$5bln]', '1000000000000 $, 5000000000 $'],
  ['[5 Mio. €] or [€5 Mrd]', '5000000 EUR, 5000000000 EUR'],
  ['[5 millió euró]', '5000000 EUR'],
  ['leur [200 millions de $] or [3 millions d’euros]', '200000000 $, 3000000 EUR'],
  ['[R$ 84,7 bilhões] or [R$ 39,9 mi]', '84700000000 BRL, 39900000 BRL'],
  ['[US$ 18 mil millones] en un solo día', '18000000000 USD'],
  ['[Rp339 M] or [Rp 2jt] or [Rp50rb]', '339000000000 IDR, 2000000 IDR, 50000 IDR'],
  ['[₹ 67.3L] or [₹5lakh] or [₹4,000 करोड़]', '6730000 INR, 500000 INR, 40000000000 INR'],
  ['[10万]〜[16万円]', '100000 JPY, 160000 JPY'],

  // Letters that only look like "million"
  ['[$5] M size', '5 $'],
  ['[$25] M L XL', '25 $'],
  ['[$20.00] M', '20 $'],
  ['[$20] T-shirt', '20 $'],
  ['[€5] m long', '5 EUR'],
  ['[$5] mi away', '5 $'],
  ['[€ 139.500] K.K.', '139500 EUR'],
  ['[$5,400] RB', '5400 $'],

  // Negative amounts
  ['[-EUR 5]', '-5 EUR'],
  ['Refund: [($20.00)]', '-20 $'],
  ['[($2.675M)]', '-2675000 $'],
  ['[35 euros] ([$38]) per person', '35 EUR, 38 $'],

  // Ranges
  ['[$5]-[$10]', '5 $, 10 $'],
  ['[$10] - [$20]', '10 $, 20 $'],
  ['[$10]-[20]', '10 $, 20 $'],
  ['[10] - [20 €]', '10 EUR, 20 EUR'],
  ['[10] to [20 euros]', '10 EUR, 20 EUR'],
  ['between [€10] and [€20]', '10 EUR, 20 EUR'],
  ['[100 EUR]-[200 EUR]', '100 EUR, 200 EUR'],
  ['[Rp100.000]-[Rp200.000]', '100000 IDR, 200000 IDR'],
  ['[$5]–[$10 million]', '5000000 $, 10000000 $'],
  ['[54,4]–[81,6 k €]', '54400 EUR, 81600 EUR'],
  ['[20]-[30 000 €]', '20000 EUR, 30000 EUR'],
  ['15-50 [277 $]', '277 $'],
  ['[5000]-[30000元]', '5000 CNY, 30000 CNY'],
  ['[4001]～[5000円]', '4001 JPY, 5000 JPY'],
  ['[$235]至[240]', '235 $, 240 $'],

  // Several prices in one text
  ['[€ 69.00] [€ 149.00] [€ 249.00] On request', '69 EUR, 149 EUR, 249 EUR'],
  ['[5 €] [10,50 €]', '5 EUR, 10.5 EUR'],
  ['[12,99 $] [15,99 $]', '12.99 $, 15.99 $'],
  ['[CAD 180,00 $] [180,00 $]', '180 CAD, 180 $'],
  ['[CAD\n180,00 $]\n1 item', '180 CAD'],
  ['[5 EUR] [10 USD]', '5 EUR, 10 USD'],
  ['[₺24.990] %25 [₺18.745] Tek çekim', '24990 TRY, 18745 TRY'],
  ['3 x [100 €] = [300 €]', '100 EUR, 300 EUR'],
  ['(7 Nächte à [CHF 100.00] = [CHF 700.00])', '100 CHF, 700 CHF'],
  ['[$ 353.900] [EUR 8.000] ≈ [US$ 8.641]', '353900 $, 8000 EUR, 8641 USD'],
  ['for [23.4 billion pounds] ([$31 billion]).', '23400000000 GBP, 31000000000 $'],

  // Other numbers next to a price
  ['Qty 5 [$10]', '10 $'],
  ['Qty 5 [$ 10] [$ 20]', '10 $, 20 $'],
  ['Qty 5 [EUR 10.00]', '10 EUR'],
  ['2 x [5 €]', '5 EUR'],
  ['2x[500 Ft]', '500 HUF'],
  ['Model 2 [€ 7,40] [€ 3,70]', '7.4 EUR, 3.7 EUR'],
  ['Pack of 2 [€ 7,40]', '7.4 EUR'],
  ['[29,99 €] 4,5 Sterne', '29.99 EUR'],
  ['ARTA435-62 [159,90 €]', '159.9 EUR'],
  ['Art. 435-62 [159,90 €]', '159.9 EUR'],
  ['Peace HS-761 [229,00 €]', '229 EUR'],
  ['bordový A4 [115,00 €] / bal bez DPH', '115 EUR'],
  ['Jagtkniv nr. 808 [850,00kr.]', '850 kr'],
  ['100 points = [$1]', '1 $'],

  // Texts that a page glued together
  ['Price[150€]', '150 EUR'],
  ['[$14.95]each', '14.95 $'],
  ['Prix[2 499,00 €]', '2499 EUR'],
  ['à partir de[51 629 $]', '51629 $'],
  ['[21 888 $]Épargnez [4 889 $]', '21888 $, 4889 $'],
  ['[R$ 1.000][R$ 50.000]', '1000 BRL, 50000 BRL'],
  ['[Rs. 799][Rs. 2,499]', '799 INR, 2499 INR'],
  ['Feste Kosten−[63 €]', '63 EUR'],

  // Words, endings and scripts without spaces
  ['[100 euró]ért', '100 EUR'],
  ['[100 EUR]-ért', '100 EUR'],
  ['[100 dollár]ért', '100 $'],
  ['[20 $]-os', '20 $'],
  ['起始价[1,800,000 CNY]', '1800000 CNY'],
  ['[US$65.00]價格', '65 USD'],
  ['1泊あたり[¥18,091]です', '18091 ¥'],
  ['[100 USD]를', '100 USD'],
  ['[$8.94]без ПДВ', '8.94 $'],
  ['Από[209 EUR]/ ανά άτομα', '209 EUR'],
  ['(כ-[28,000 ₪] לעובד)', '28000 ILS'],
];

const notPrices = [
  // Names, versions and models
  'Now with PHP 8.2 support', 'Requires PHP 7.4 or newer', 'Canon EOS R5', 'Ryzen 5 R5 3600', 'DeepSeek R1 is out',
  'Cloudflare R2 pricing', 'R 4.3 released', 'Rated R 18', '205/55 R16 91V', 'x86_R5', 'R2D2', 'B12$', 'kill -9 $PID',
  'CAD 2024 download', 'CAD 5-axis', 'ILS 27 approach', 'abc100USD', 'v1.0USD', 'SKU-100USD-XL', 'RM13 8BT', 'RM 035 watch',

  // Football, engines, fuel and shoes
  'UEFA Euro 2024 final', 'Euro 6 diesel engine', 'EURO 5', 'auto euro 5', '95 RON petrol', 'RON 98',
  'EUR 42 / UK 8 / US 9', 'Size EUR 42.5',

  // Words that are also a currency
  'Team won 3 titles', 'won 5 awards in 2019', 'In 2010 won the title', 'The 2 won the race', '800 brands',
  'real 4K video', '3 real people', '5 real reasons to switch', 'compre 1 leva outra',
  'Try 3 months free', 'TRY 3 MONTHS FREE', 'We try 5 things', 'I tried and try 2', '5 try outs',
  'She lost 20 pounds', '2 pounds of beef', 'a 5 pound bag', 'Pound 4 pound', '925 sterling silver', '3 kiwis and 2 apples',
  'Bucks 120, Celtics 110', 'Ayn Rand 1957', 'Yuan 2019', 'Ron 5 points', 'Lev 19:18', 'Lev 19,18', 'Lei 9610/98',
  'Det er nok 5 av dem', 'nok 3 dager', '10 Ft HDMI Cable', '6 Ft tall', 'The cable is 1.2m long',

  // Dates, times and other numbers
  'Mo-Fr 9:00', 'Mo -Fr 9-17 Uhr', 'Mo - Fr 8-12', 'Fr 8:00-18:00', 'Fr 12.05.2024', 'Fr. 8.00 - 13.00 Uhr',
  'CNY 2024 holiday', 'euro 2021', 'INR 2.5 to 3.0', '1,2,3 €', '$1,23,456.78', "$1'234.56",
  'starting at $159,3452027 i7', 'All Prices In USD. 7900 Balboa Blvd',

  // Exchange rates
  'EUR/USD 1.08', '1 USD = 0.92 EUR', '0.92 EUR = 1 USD', '1 EUR ≈ 117 RSD', '1$ = 51,05 ₺', '100 € = £83.48',

  // Money without an ECB rate
  'NT$500', '$100 ARS', 'ARS $100', 'COP $ 50.000', '$50 TWD each', '₴100', '100 ₽', '₦100', '100.000₫',
];

/** The same marks on a page that says where it is from. */
const onPages = [
  {
    page: { hostname: 'bolt.hu', language: 'hu' },
    prices: [['[10 Ft]', '10 HUF'], ['[6 ft]', '6 HUF'], ['[1 299 Ft] / db', '1299 HUF'], ['[20 $]-os', '20 $']],
  },
  {
    page: { hostname: 'shop.co.uk', language: 'en' },
    prices: [['[20 pounds]', '20 GBP']],
    notPrices: ['2 pounds of beef', 'She lost 20 pounds'],
  },
  {
    page: { hostname: 'shop.co.za', language: 'en' },
    prices: [['[R 500]', '500 ZAR'], ['[R100]-[R200]', '100 ZAR, 200 ZAR'], ['[R 1 299]', '1299 ZAR']],
    notPrices: ['R5-A', 'R16 tyres', 'Canon EOS R5'],
  },
  {
    page: { hostname: 'kedai.com.my' },
    prices: [['[RM8] only', '8 MYR'], ['[RM10]-[20]', '10 MYR, 20 MYR']],
  },
  {
    page: { language: 'tr' },
    prices: [['[50 TL]', '50 TRY'], ['[TRY 50]', '50 TRY']],
    notPrices: ['I tried and try 2'],
  },
  {
    page: { hostname: 'laden.ch', language: 'de' },
    prices: [['[Fr. 40]', '40 CHF'], ['[Fr 45]', '45 CHF']],
    notPrices: ['Mo-Fr 9:00', 'Fr 8:00-18:00', 'Fr 12.05.2024'],
  },
  {
    page: { hostname: 'jornal.com.br', language: 'pt-BR' },
    prices: [['[US$ 2,5 bi]', '2500000000 USD']],
    notPrices: ['Lei 9610/98', 'dia 20 de maio'],
  },
  {
    page: { hostname: 'magazin.ro', language: 'ro' },
    prices: [['[95 RON]', '95 RON'], ['[lei 20]', '20 RON']],
  },
  {
    page: { hostname: 'negozio.it', language: 'it' },
    prices: [['[euro 250]', '250 EUR'], ['[Euro 5,99]', '5.99 EUR']],
    notPrices: ['Euro 6', 'euro 2024'],
  },
  {
    page: { hostname: 'tienda.cl', language: 'es' },
    prices: [['[US$ 20]', '20 USD']],
    notPrices: ['$ 219.990'],
  },
  // A dash instead of cents is enough where people write their prices that way.
  {
    page: { hostname: 'butikk.no', language: 'no' },
    prices: [
      ['[899,-]', '899 NOK'], ['Frakt [kr 79,-] gratis over [1.449,-]', '79 kr, 1449 NOK'],
      ['Flat frakt på [79,-] for ordre under [999,-] til Norge', '79 NOK, 999 NOK'],
    ],
    notPrices: ['21 m2, - Pris?', '4. - 7. mars 2027'],
  },
  { page: { hostname: 'butik.se' }, prices: [['[5 179:-] [4 420:-]', '5179 SEK, 4420 SEK'], ['Fri frakt vid [799:-]*', '799 SEK']] },
  { page: { hostname: 'winkel.nl' }, prices: [['vanaf [1999,-]', '1999 EUR'], ['[60,-] tot [100,-]', '60 EUR, 100 EUR']] },
  { page: { hostname: 'boutique.ch' }, prices: [['Total [224.-]', '224 CHF']], notPrices: ['12.- 14. Mai'] },
  { page: { hostname: 'verein.de' }, prices: [['VVK [22,-] pro Person', '22 EUR']], notPrices: ['15.- 25.05.2026', 'die 2.-Bundesliga'] },
  {
    page: { language: 'en' },
    prices: [['[$1.125] / share', '1.125 $'], ['[$4.008]', '4008 $'], ['[$1,125] / share', '1125 $']],
  },
  {
    page: { hostname: 'laden.de', language: 'de' },
    prices: [['[1.299 €]', '1299 EUR'], ['[1,659 €]/l', '1.659 EUR'], ['[0,042 €]', '0.042 EUR']],
  },
];

module.exports = { prices, notPrices, onPages };
