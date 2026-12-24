/**
 * What the page itself says about its currency and its way of writing numbers.
 *
 * A bare "$", "kr" or "R" means different things on different sites. The country
 * in the address, the declared language and the data a shop adds for search
 * engines answer that better than one fixed default. The same facts are the proof
 * for marks that also mean something else, such as "Ft" (forint or feet).
 */

/* eslint-disable no-var, no-unused-vars */
var PageContext = (() => {
  const COUNTRY_CURRENCY = {
    US: 'USD', PR: 'USD', EC: 'USD', SV: 'USD', AU: 'AUD', CA: 'CAD', NZ: 'NZD', SG: 'SGD', HK: 'HKD', MX: 'MXN',
    SE: 'SEK', NO: 'NOK', DK: 'DKK', FO: 'DKK', GL: 'DKK', IS: 'ISK',
    JP: 'JPY', CN: 'CNY', KR: 'KRW', TH: 'THB', ID: 'IDR', MY: 'MYR', PH: 'PHP', IN: 'INR',
    GB: 'GBP', CH: 'CHF', LI: 'CHF', HU: 'HUF', CZ: 'CZK', PL: 'PLN', RO: 'RON',
    TR: 'TRY', IL: 'ILS', ZA: 'ZAR', BR: 'BRL',
    AT: 'EUR', BE: 'EUR', BG: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR', GR: 'EUR',
    HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR', LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR',
    // The ECB has no rate for these, but their marks look like others that have one.
    AR: 'ARS', CL: 'CLP', CO: 'COP', UY: 'UYU', PY: 'PYG', DO: 'DOP', CU: 'CUP', TW: 'TWD', JM: 'JMD',
    TT: 'TTD', BB: 'BBD', BS: 'BSD', BN: 'BND', FJ: 'FJD', NA: 'NAD', GY: 'GYD', LR: 'LRD',
    PK: 'PKR', LK: 'LKR', NP: 'NPR', MU: 'MUR', MD: 'MDL',
  };

  // Countries that write their own money with a mark another currency also uses.
  const DOLLAR_SIGN = new Set([
    'US', 'PR', 'EC', 'SV', 'AU', 'CA', 'NZ', 'SG', 'HK', 'MX', 'AR', 'CL', 'CO', 'UY', 'DO', 'CU', 'TW', 'JM', 'TT',
    'BB', 'BS', 'BN', 'FJ', 'NA', 'GY', 'LR',
  ]);
  const PESO_COUNTRIES = new Set(['AR', 'CL', 'CO', 'UY', 'DO', 'CU']);
  const RUPEE_COUNTRIES = new Set(['IN', 'PK', 'LK', 'NP', 'MU']);
  const LEU_COUNTRIES = new Set(['RO', 'MD']);

  // Country domains that sites elsewhere use for their looks.
  const DECORATIVE_DOMAINS = new Set(['co', 'gl', 'is', 'id', 'in', 'my', 'li', 'pr', 'gy']);

  // The country behind a language, where the language alone settles it.
  const LANGUAGE_COUNTRY = {
    sv: 'SE', nb: 'NO', nn: 'NO', no: 'NO', da: 'DK', is: 'IS', ja: 'JP', ko: 'KR', th: 'TH', id: 'ID', ms: 'MY',
    fil: 'PH', tl: 'PH', hi: 'IN', mr: 'IN', gu: 'IN', te: 'IN', kn: 'IN', ml: 'IN', pa: 'IN',
    hu: 'HU', cs: 'CZ', pl: 'PL', ro: 'RO', bg: 'BG', tr: 'TR', he: 'IL', iw: 'IL', af: 'ZA', zu: 'ZA', xh: 'ZA',
  };

  const DOT_DECIMAL_LANGUAGES = new Set((
    'en zh ja ko th he iw hi mr gu ta te kn ml pa bn ur ms fil tl si ne my cy ga mt'
  ).split(' '));
  const DOT_DECIMAL_COUNTRIES = new Set(['MX', 'US', 'PR', 'GT', 'HN', 'NI', 'SV', 'DO', 'PA', 'PE', 'CH', 'LI']);

  // A mark counts as proven when the page shows this many prices that leave no doubt.
  const ENOUGH_PRICES = 2;

  function countryFromHostname(hostname) {
    const labels = String(hostname || '').toLowerCase().split('.');
    const domain = labels[labels.length - 1];
    if (labels.length < 2) return null;
    if (domain === 'uk') return 'GB';
    const country = domain.toUpperCase();
    if (!COUNTRY_CURRENCY[country]) return null;
    // "shop.co.id" and "com.co" are national, "get.co" is not.
    const isNational = labels.length > 2 && /^(?:com?|or|net|org|gov|edu|ac|go|web|my|nom|gob)$/.test(labels[labels.length - 2]);
    if (DECORATIVE_DOMAINS.has(domain) && !isNational) return null;
    return country;
  }

  function readLanguage(value) {
    const [language, ...rest] = String(value || '').trim().toLowerCase().split(/[-_]/);
    const country = rest.find(part => part.length === 2)?.toUpperCase() || null;
    return { language: language || null, country };
  }

  /**
   * @param {{ hostname?: string, siteHostname?: string, language?: string, declared?: string[], guessed?: () => string|null }} facts
   *   `declared`: currencies the page states for search engines. `guessed`: read from its scripts, on demand.
   */
  function create({ hostname = '', siteHostname = '', language = '', declared = [], guessed = () => null } = {}) {
    const spoken = readLanguage(language);
    const domainCountry = countryFromHostname(hostname) || countryFromHostname(siteHostname);
    // "en-US" is what many tools write into every page, so it says nothing about the country.
    const languageCountry = spoken.country && spoken.country !== 'US' ? spoken.country : null;
    const homeCountry = spoken.country ? null : LANGUAGE_COUNTRY[spoken.language] || null;
    const countries = [domainCountry, languageCountry, homeCountry].filter(Boolean);
    const own = new Set([...declared, ...countries.map(country => COUNTRY_CURRENCY[country])]);
    const seen = new Map();
    let guess;

    function guessedCurrency() {
      if (guess === undefined) guess = guessed() || null;
      return guess;
    }

    let decimalMark = null;
    if (spoken.language) {
      const dot = DOT_DECIMAL_LANGUAGES.has(spoken.language) ||
        ((spoken.language === 'es' || spoken.language === 'de' || spoken.language === 'it') &&
          (DOT_DECIMAL_COUNTRIES.has(spoken.country) || DOT_DECIMAL_COUNTRIES.has(domainCountry)));
      decimalMark = dot ? '.' : ',';
    }

    const usesPesoSign = countries.some(country => PESO_COUNTRIES.has(country)) ||
      (spoken.language === 'es' && decimalMark === ',' && domainCountry !== 'ES' && spoken.country !== 'ES');

    /** Prices that leave no doubt also prove the unclear marks of the same currency. */
    function noteCurrency(currency) {
      seen.set(currency, (seen.get(currency) || 0) + 1);
    }

    function usesCurrency(currency) {
      return own.has(currency) || (seen.get(currency) || 0) >= ENOUGH_PRICES;
    }

    /**
     * Which currency does a shared mark mean here?
     * @returns {string|null|undefined} The code, null for money without a rate, undefined when the page does not say.
     */
    function resolve({ currencies, symbol = '' }) {
      const sign = symbol.toLowerCase();

      if (currencies.length === 1) {
        const country = countries[0];
        if (currencies[0] === 'INR' && /^(?:rs|rupees?)$/.test(sign) && RUPEE_COUNTRIES.has(country)) {
          return country === 'IN' ? 'INR' : null;
        }
        if (currencies[0] === 'RON' && /^(?:lei|leu)$/.test(sign) && LEU_COUNTRIES.has(country)) {
          return country === 'RO' ? 'RON' : null;
        }
        return currencies[0];
      }

      const isDollar = currencies.includes('USD');
      const allowed = currency => currencies.includes(currency) || (isDollar && currency === 'MXN');
      const stated = declared.find(allowed);
      if (stated) return stated;

      for (const country of countries) {
        const currency = COUNTRY_CURRENCY[country];
        if (allowed(currency) && !(isDollar && country === homeCountry)) return currency;
        if (isDollar && DOLLAR_SIGN.has(country)) {
          // "$" is the local peso there, "dólares" are US dollars.
          return sign === '$' ? null : 'USD';
        }
      }

      const found = guessedCurrency();
      return found && allowed(found) ? found : undefined;
    }

    /** For the report of the debug mode. */
    function describe() {
      return { hostname, siteHostname, language, declared, countries, guessed: guess, seen: Object.fromEntries(seen) };
    }

    return {
      countries, homeCurrency: COUNTRY_CURRENCY[countries[0]] || null,
      decimalMark, usesPesoSign, language: spoken.language,
      noteCurrency, usesCurrency, resolve, describe,
    };
  }

  const DECLARED_SELECTOR = [
    'meta[property="og:price:currency"]', 'meta[property="product:price:currency"]', '[itemprop="priceCurrency"]',
  ].join(', ');
  const CURRENCY_CODE = /^[A-Z]{3}$/;
  const SCRIPT_CURRENCY = /["'](?:priceCurrency|currencyCode|currency_code|currency|currencyIso|shopCurrency|active)["']\s*:\s*["']([A-Z]{3})["']/g;
  const MAX_SCRIPT_LENGTH = 300000;
  const MAX_SCRIPTS_LENGTH = 1500000;

  function readDeclaredCurrencies(root) {
    const found = new Set();
    for (const element of root.querySelectorAll(DECLARED_SELECTOR)) {
      const code = (element.getAttribute('content') || element.textContent || '').trim().toUpperCase();
      if (CURRENCY_CODE.test(code)) found.add(code);
    }
    for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
      for (const match of script.textContent.matchAll(/"priceCurrency"\s*:\s*"([A-Za-z]{3})"/g)) {
        found.add(match[1].toUpperCase());
      }
    }
    return [...found];
  }

  /** The currency that a shop's own data name, when they agree on one. Shopify's checkout has them in a meta element. */
  function guessCurrencyFromScripts(root) {
    const counts = new Map();
    let total = 0;
    let length = 0;
    const data = [...root.querySelectorAll('meta[name="serialized-graphql"]')].map(meta => meta.content.slice(0, MAX_SCRIPT_LENGTH));
    const scripts = [...root.querySelectorAll('script:not([src])')].map(script => script.textContent);
    for (const text of [...data, ...scripts]) {
      if (text.length > MAX_SCRIPT_LENGTH || !/currency/i.test(text)) continue;
      length += text.length;
      if (length > MAX_SCRIPTS_LENGTH) break;
      for (const match of text.matchAll(SCRIPT_CURRENCY)) {
        counts.set(match[1], (counts.get(match[1]) || 0) + 1);
        total++;
      }
    }
    for (const [code, count] of counts) {
      if (count >= total * 0.8) return code;
    }
    return null;
  }

  function fromDocument(root, location) {
    let declared = [];
    try {
      declared = readDeclaredCurrencies(root);
    } catch {
      // A page we cannot read this way simply has no declared currency.
    }
    return create({
      hostname: location?.hostname,
      siteHostname: getSiteHostname(location),
      language: root.documentElement?.lang || '',
      declared,
      guessed: () => guessCurrencyFromScripts(root),
    });
  }

  return { create, fromDocument, countryFromHostname };
})();
