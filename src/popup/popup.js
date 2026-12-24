/** The currencies that match what was typed, the best matches first. Without a query it is all of them by name. */
function findCurrencies(query) {
    const text = query.trim().toLowerCase();
    const rank = (code) => {
        const name = CURRENCY_NAMES[code].toLowerCase();
        const sign = (CURRENCY_CODE_TO_SYMBOL[code] || '').toLowerCase();
        if ([code.toLowerCase(), name, sign].some(word => word.startsWith(text))) return 0;
        if (name.includes(` ${text}`)) return 1;
        return name.includes(text) || sign.includes(text) ? 2 : null;
    };
    return Object.keys(CURRENCY_NAMES)
        .map(code => ({ code, rank: rank(code) }))
        .filter(match => match.rank !== null)
        .sort((a, b) => a.rank - b.rank || CURRENCY_NAMES[a.code].localeCompare(CURRENCY_NAMES[b.code]))
        .map(match => match.code);
}

/** What one unit of two well-known currencies is worth, the way a shelf label shows the price of a kilo. */
function describeRates(target, rates, outputFormat) {
    const sources = ['EUR', 'USD', 'GBP'].filter(code => code !== target).slice(0, 2);
    return sources.flatMap((source) => {
        const value = convertAmount(1, source, target, rates);
        if (!value) return [];
        const number = formatNumber(value, resolveOutputLocale(outputFormat), {
            maximumSignificantDigits: 5, maximumFractionDigits: 4, roundingPriority: 'lessPrecision',
        });
        return `1 ${CURRENCY_CODE_TO_SYMBOL[source]} = ${number} ${CURRENCY_CODE_TO_SYMBOL[target]}`.replace(/ /g, '\u00a0');
    });
}

/** "today at 14:32" or "23 Dec at 14:32", with the clock of the browser's language. */
function describeTime(date) {
    const time = date.toLocaleTimeString([], { timeStyle: 'short' });
    const isToday = date.toDateString() === new Date().toDateString();
    const day = isToday ? 'today' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${day} at ${time}`;
}

document.addEventListener('DOMContentLoaded', async () => {
    const element = id => document.getElementById(id);
    const SWITCHES = ['extensionEnabled', 'shortAmounts'];
    const SELECTS = ['defaultDollarCurrency', 'defaultYenCurrency', 'defaultKrCurrency', 'numberFormat', 'outputFormat'];
    const MESSAGE_MS = 4000;

    const search = element('currencySearch');
    const list = element('currencyList');
    const ratesStatus = element('ratesStatus');
    const syncBtn = element('syncBtn');

    const storedSettings = async () => ({
        ...DEFAULT_SETTINGS,
        ...(await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS],
    });

    let settings = await storedSettings();
    let rates = null;
    let ratesTimestamp = null;
    let currentHostname = null;
    let saving = Promise.resolve();
    let messageTimer = null;

    await Promise.all([loadRates(), findSite()]);
    render();
    document.body.classList.remove('loading');

    // ---------------------------------------------------------------------------
    // Settings
    // ---------------------------------------------------------------------------

    /** Show a change at once and write it on top of what is stored, one after the other. */
    function change(values) {
        settings = { ...settings, ...values };
        render();
        saving = saving
            .then(async () => chrome.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: { ...await storedSettings(), ...values } }))
            .catch(err => console.error(err));
    }

    SWITCHES.forEach(id => element(id).addEventListener('change', () => change({ [id]: element(id).checked })));
    SELECTS.forEach(id => element(id).addEventListener('change', () => change({ [id]: element(id).value })));
    document.getElementsByName('conversionMode').forEach((input) => {
        input.addEventListener('change', () => change({ conversionMode: input.value }));
    });
    element('siteEnabled').addEventListener('change', () => turnSite(currentHostname, element('siteEnabled').checked));

    function turnSite(hostname, isOn) {
        const others = settings.disabledDomains.filter(domain => domain !== hostname);
        change({ disabledDomains: isOn ? others : [...others, hostname].sort() });
    }

    /** The site of the open tab. Pages of the browser itself have none. */
    async function findSite() {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.url?.startsWith('http')) currentHostname = new URL(tab.url).hostname;
    }

    // ---------------------------------------------------------------------------
    // What the popup shows
    // ---------------------------------------------------------------------------

    function render() {
        const { targetCurrency, extensionEnabled, conversionMode, disabledDomains } = settings;
        const isSiteOn = !disabledDomains.includes(currentHostname);

        SWITCHES.forEach((id) => { element(id).checked = settings[id]; });
        SELECTS.forEach((id) => { element(id).value = settings[id]; });
        element(conversionMode === 'interactive' ? 'modeInteractive' : 'modeAuto').checked = true;

        element('powerText').textContent = extensionEnabled ? 'On' : 'Off';
        element('controls').inert = !extensionEnabled;
        document.body.classList.toggle('is-off', !extensionEnabled || !isSiteOn);

        element('targetCode').textContent = targetCurrency;
        element('targetSign').textContent = CURRENCY_CODE_TO_SYMBOL[targetCurrency];
        element('targetName').textContent = CURRENCY_NAMES[targetCurrency];
        element('openCurrencies').setAttribute('aria-label', `Convert to ${CURRENCY_NAMES[targetCurrency]}. Change the currency.`);
        element('targetRates').replaceChildren(...describeRates(targetCurrency, rates, settings.outputFormat).map((text) => {
            const rate = document.createElement('span');
            rate.textContent = text;
            return rate;
        }));

        element('siteRow').hidden = !currentHostname;
        element('siteEnabled').checked = isSiteOn;
        element('siteHostname').textContent = currentHostname;
        element('siteHostname').title = currentHostname || '';
        renderDisabledSites(disabledDomains);
        showRatesTime();
    }

    function renderDisabledSites(domains) {
        element('disabledSitesEmpty').hidden = domains.length > 0;
        element('disabledSitesList').replaceChildren(...domains.map((domain) => {
            const name = document.createElement('span');
            name.className = 'title';
            name.textContent = domain;
            name.title = domain;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'button';
            button.textContent = 'Turn on';
            button.setAttribute('aria-label', `Turn on for ${domain}`);
            button.addEventListener('click', () => turnSite(domain, true));
            const row = document.createElement('li');
            row.className = 'row';
            row.append(name, button);
            return row;
        }));
    }

    // ---------------------------------------------------------------------------
    // The three views
    // ---------------------------------------------------------------------------

    function show(view, focused) {
        const height = Math.min(document.body.offsetHeight, window.innerHeight);
        document.body.style.height = view === 'mainView' ? '' : `${height}px`;
        document.querySelectorAll('.view').forEach((item) => { item.hidden = item.id !== view; });
        focused.focus();
    }

    const showMain = opener => show('mainView', opener);

    element('openSettings').addEventListener('click', () => show('settingsView', element('settingsView').querySelector('.back')));
    element('openCurrencies').addEventListener('click', () => {
        search.value = '';
        renderCurrencies();
        show('currencyView', search);
        list.querySelector('.active').scrollIntoView({ block: 'center' });
    });
    for (const [view, opener] of [['settingsView', 'openSettings'], ['currencyView', 'openCurrencies']]) {
        element(view).querySelectorAll('.back').forEach(button => button.addEventListener('click', () => showMain(element(opener))));
        element(view).addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault(); // it would close the popup
            showMain(element(opener));
        });
    }

    // ---------------------------------------------------------------------------
    // Choosing a currency
    // ---------------------------------------------------------------------------

    function renderCurrencies() {
        const codes = findCurrencies(search.value);
        list.replaceChildren(...codes.map((code) => {
            const row = document.createElement('li');
            row.id = `currency-${code}`;
            row.dataset.code = code;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', String(code === settings.targetCurrency));
            for (const [className, text] of [['sign', CURRENCY_CODE_TO_SYMBOL[code]], ['name', CURRENCY_NAMES[code]], ['code', code]]) {
                const part = document.createElement('span');
                part.className = className;
                part.textContent = text;
                row.append(part);
            }
            return row;
        }));
        element('noCurrency').hidden = codes.length > 0;
        list.hidden = codes.length === 0;
        setActive(!search.value.trim() && element(`currency-${settings.targetCurrency}`) || list.firstElementChild);
    }

    /** The row that Enter takes. */
    function setActive(row) {
        list.querySelector('.active')?.classList.remove('active');
        search.setAttribute('aria-activedescendant', row?.id || '');
        if (!row) return;
        row.classList.add('active');
        row.scrollIntoView({ block: 'nearest' });
    }

    function choose(row) {
        if (!row) return;
        change({ targetCurrency: row.dataset.code });
        showMain(element('openCurrencies'));
    }

    search.addEventListener('input', renderCurrencies);
    search.addEventListener('keydown', (event) => {
        const active = list.querySelector('.active');
        if (event.key === 'ArrowDown') setActive(active?.nextElementSibling || active);
        else if (event.key === 'ArrowUp') setActive(active?.previousElementSibling || active);
        else if (event.key === 'Enter') choose(active);
        else return;
        event.preventDefault();
    });
    list.addEventListener('click', event => choose(event.target.closest('li')));

    // ---------------------------------------------------------------------------
    // Exchange rates
    // ---------------------------------------------------------------------------

    async function loadRates() {
        const stored = await chrome.storage.local.get([STORAGE_KEYS.RATES, STORAGE_KEYS.RATES_TIMESTAMP]);
        rates = stored[STORAGE_KEYS.RATES];
        ratesTimestamp = stored[STORAGE_KEYS.RATES_TIMESTAMP];
    }

    function showRatesTime() {
        clearTimeout(messageTimer);
        ratesStatus.textContent = ratesTimestamp ? `Updated ${describeTime(new Date(ratesTimestamp))}` : 'Not loaded yet';
    }

    /** In place of the time, for a moment. */
    function showRatesMessage(text) {
        ratesStatus.textContent = text;
        messageTimer = setTimeout(showRatesTime, MESSAGE_MS);
    }

    syncBtn.addEventListener('click', async () => {
        clearTimeout(messageTimer);
        ratesStatus.textContent = 'Updating...';
        syncBtn.disabled = true;
        try {
            const answer = await chrome.runtime.sendMessage({ type: 'manual-sync' });
            if (answer?.status === 'success') {
                await loadRates();
                render();
            } else if (answer?.status === 'rate-limited') {
                showRatesMessage(`Try again in ${answer.remainingSeconds} seconds`);
            } else {
                showRatesMessage('The bank did not answer. Try again later.');
            }
        } catch (err) {
            console.error(err);
            showRatesMessage('That did not work. Try again later.');
        } finally {
            syncBtn.disabled = false;
        }
    });
});
