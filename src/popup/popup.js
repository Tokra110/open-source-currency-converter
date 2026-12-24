document.addEventListener('DOMContentLoaded', async () => {
    // DOM Elements
    const extensionEnabled = document.getElementById('extensionEnabled');
    const settingsToggle = document.getElementById('settingsToggle');
    const mainContent = document.getElementById('mainContent');
    const primaryPanel = document.getElementById('primaryPanel');
    const settingsPanel = document.getElementById('settingsPanel');
    const modeAuto = document.getElementById('modeAuto');
    const modeInteractive = document.getElementById('modeInteractive');
    const targetCurrency = document.getElementById('targetCurrency');
    const currencySearch = document.getElementById('currencySearch');
    const defaultDollarCurrency = document.getElementById('defaultDollarCurrency');
    const defaultYenCurrency = document.getElementById('defaultYenCurrency');
    const defaultKrCurrency = document.getElementById('defaultKrCurrency');
    const numberFormat = document.getElementById('numberFormat');
    const outputFormat = document.getElementById('outputFormat');
    const shortAmounts = document.getElementById('shortAmounts');
    const disableAnimations = document.getElementById('disableAnimations');
    const lastSynced = document.getElementById('lastSynced');
    const syncBtn = document.getElementById('syncBtn');
    const msgLog = document.getElementById('msgLog');
    const disabledSitesList = document.getElementById('disabledSitesList');
    const disabledSitesEmpty = document.getElementById('disabledSitesEmpty');
    const debugMode = document.getElementById('debugMode');
    const reportSection = document.getElementById('reportSection');
    const reportNote = document.getElementById('reportNote');
    const reportBtn = document.getElementById('reportBtn');
    const reportHint = document.getElementById('reportHint');

    // Site Toggle Elements
    const siteToggleContainer = document.getElementById('siteToggleContainer');
    const siteHostnameEl = document.getElementById('siteHostname');
    const siteStatusDot = document.getElementById('siteStatusDot');
    const siteToggleBtn = document.getElementById('siteToggleBtn');
    let currentHostname = null;
    let currentSiteDisabled = false;

    // Load Settings
    const data = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
    const settings = { ...DEFAULT_SETTINGS, ...data[STORAGE_KEYS.SETTINGS] };
    let selectedTargetCurrency = settings.targetCurrency;
    populateCurrencyDropdown(targetCurrency, '', selectedTargetCurrency);

    // Apply UI State
    extensionEnabled.checked = settings.extensionEnabled;
    updateGlobalState(settings.extensionEnabled);
    setActivePanel(false);
    renderDisabledSites(settings.disabledDomains);

    // Init Site Toggle
    initSiteToggle(settings);

    if (settings.conversionMode === 'interactive') {
        modeInteractive.checked = true;
    } else {
        modeAuto.checked = true;
    }

    targetCurrency.value = settings.targetCurrency;
    defaultDollarCurrency.value = settings.defaultDollarCurrency;
    defaultYenCurrency.value = settings.defaultYenCurrency;
    defaultKrCurrency.value = settings.defaultKrCurrency;
    numberFormat.value = settings.numberFormat;
    outputFormat.value = settings.outputFormat;
    shortAmounts.checked = settings.shortAmounts;
    disableAnimations.checked = settings.disableAnimations;
    applyAnimationsPreference(settings.disableAnimations);
    debugMode.checked = settings.debugMode;
    showReportSection(settings.debugMode);

    // Load last sync time from local storage (where rates are cached)
    const ratesData = await chrome.storage.local.get(STORAGE_KEYS.RATES_TIMESTAMP);
    updateLastSyncedTime(ratesData[STORAGE_KEYS.RATES_TIMESTAMP]);

    // Event Listeners

    // 1. Global Toggle
    extensionEnabled.addEventListener('change', () => {
        const isEnabled = extensionEnabled.checked;
        updateGlobalState(isEnabled);
        saveSetting('extensionEnabled', isEnabled);
    });

    settingsToggle.addEventListener('click', () => {
        setActivePanel(!mainContent.classList.contains('settings-active'));
    });

    // 2. Mode Switch
    const modeInputs = document.getElementsByName('conversionMode');
    modeInputs.forEach(input => {
        input.addEventListener('change', (e) => {
            if (e.target.checked) {
                saveSetting('conversionMode', e.target.value);
            }
        });
    });

    // 3. Dropdowns
    targetCurrency.addEventListener('change', (e) => {
        if (!e.target.value) return;
        selectedTargetCurrency = e.target.value;
        saveSetting('targetCurrency', selectedTargetCurrency);
        currencySearch.value = '';
        populateCurrencyDropdown(targetCurrency, '', selectedTargetCurrency);
    });
    currencySearch.addEventListener('input', (e) => {
        const autoSelectedCode = populateCurrencyDropdown(
            targetCurrency,
            e.target.value,
            selectedTargetCurrency,
        );
        if (autoSelectedCode && autoSelectedCode !== selectedTargetCurrency) {
            selectedTargetCurrency = autoSelectedCode;
            saveSetting('targetCurrency', selectedTargetCurrency);
        }
    });
    defaultDollarCurrency.addEventListener('change', (e) => saveSetting('defaultDollarCurrency', e.target.value));
    defaultYenCurrency.addEventListener('change', (e) => saveSetting('defaultYenCurrency', e.target.value));
    defaultKrCurrency.addEventListener('change', (e) => saveSetting('defaultKrCurrency', e.target.value));
    numberFormat.addEventListener('change', (e) => saveSetting('numberFormat', e.target.value));
    outputFormat.addEventListener('change', (e) => saveSetting('outputFormat', e.target.value));
    shortAmounts.addEventListener('change', () => saveSetting('shortAmounts', shortAmounts.checked));
    disableAnimations.addEventListener('change', () => {
        applyAnimationsPreference(disableAnimations.checked);
        saveSetting('disableAnimations', disableAnimations.checked);
    });

    // 4. Sync Button
    syncBtn.addEventListener('click', async () => {
        syncBtn.textContent = 'Syncing...';
        syncBtn.disabled = true;

        try {
            const response = await chrome.runtime.sendMessage({ type: 'manual-sync' });
            if (response && response.status === 'success') {
                updateLastSyncedTime(response.timestamp);
                showMsg('Rates updated!');
                // Note: Timestamp is stored in local storage by service worker, not in sync settings
            } else if (response && response.status === 'rate-limited') {
                showMsg(`Try again in ${response.remainingSeconds}s`);
            } else {
                showMsg('Sync failed.');
            }
        } catch (err) {
            console.error(err);
            showMsg('Error syncing.');
        } finally {
            syncBtn.textContent = 'Sync Now';
            syncBtn.disabled = false;
        }
    });

    // 5. Debug mode
    debugMode.addEventListener('change', () => {
        showReportSection(debugMode.checked);
        saveSetting('debugMode', debugMode.checked);
    });
    reportBtn.addEventListener('click', saveReport);
    reportNote.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveReport();
    });

    // Helpers - Debounced settings save to prevent race conditions
    const pendingChanges = {};
    let saveDebounceTimer = null;

    function saveSetting(key, value) {
        pendingChanges[key] = value;

        if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
        saveDebounceTimer = setTimeout(async () => {
            const changesToSave = { ...pendingChanges };
            // Clear pending before async operation
            Object.keys(pendingChanges).forEach(k => delete pendingChanges[k]);

            const current = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
            const newSettings = { ...DEFAULT_SETTINGS, ...current[STORAGE_KEYS.SETTINGS], ...changesToSave };
            await chrome.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: newSettings });
        }, 100);
    }

    function updateGlobalState(isEnabled) {
        if (isEnabled) {
            mainContent.classList.remove('disabled');
        } else {
            mainContent.classList.add('disabled');
        }
    }

    function applyAnimationsPreference(disabled) {
        document.body.classList.toggle('animations-disabled', disabled);
    }

    function setActivePanel(showSettings) {
        mainContent.classList.toggle('settings-active', showSettings);
        primaryPanel.setAttribute('aria-hidden', String(showSettings));
        settingsPanel.setAttribute('aria-hidden', String(!showSettings));
        primaryPanel.inert = showSettings;
        settingsPanel.inert = !showSettings;
        if (showSettings) settingsPanel.scrollTop = 0;
        settingsToggle.classList.toggle('active', showSettings);
        settingsToggle.setAttribute('aria-pressed', String(showSettings));
        settingsToggle.setAttribute('aria-label', showSettings ? 'Close settings' : 'Open settings');
    }

    function showReportSection(visible) {
        reportSection.hidden = !visible;
        document.body.classList.toggle('debug-mode', visible);
    }

    /** Save what the page recorded as a file. Nothing is sent anywhere. */
    async function saveReport() {
        if (reportBtn.disabled) return;
        reportBtn.disabled = true;
        reportHint.textContent = 'Collecting...';
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            const frames = tab ? await collectFrameReports(tab.id) : [];
            if (frames.length) {
                await writeReport(frames);
                reportHint.textContent = 'Saved to your downloads.';
            } else {
                reportHint.textContent = 'Nothing recorded here. Reload the page first.';
            }
        } catch (err) {
            console.error(err);
            reportHint.textContent = 'The report could not be saved.';
        } finally {
            reportBtn.disabled = false;
        }
    }

    /**
     * Ask every frame of the page for its recording. A frame says first that it is
     * preparing one, so that a slow frame is not missed. Resolves to an empty list when
     * nobody answers: a page of the browser itself, or one that is older than the extension.
     */
    function collectFrameReports(tabId) {
        const NO_ANSWER_MS = 1000;
        const LAST_ANSWER_MS = 250;
        const GIVE_UP_MS = 10000;
        return new Promise((resolve) => {
            const frames = [];
            let preparing = 0;
            let timer = setTimeout(finish, NO_ANSWER_MS);
            const giveUpTimer = setTimeout(finish, GIVE_UP_MS);
            const port = chrome.tabs.connect(tabId, { name: REPORT_PORT });

            function finish() {
                clearTimeout(timer);
                clearTimeout(giveUpTimer);
                port.disconnect();
                resolve(frames);
            }

            port.onMessage.addListener(({ type, frame }) => {
                clearTimeout(timer);
                if (type === 'preparing') {
                    preparing++;
                } else {
                    preparing--;
                    frames.push(frame);
                }
                if (preparing === 0) timer = setTimeout(finish, LAST_ANSWER_MS);
            });
            port.onDisconnect.addListener(() => {
                void chrome.runtime.lastError; // nobody there
                finish();
            });
        });
    }

    async function writeReport(frames) {
        const synced = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
        const local = await chrome.storage.local.get([STORAGE_KEYS.RATES, STORAGE_KEYS.RATES_TIMESTAMP]);
        // The list of disabled sites concerns no one else.
        const { disabledDomains, ...usedSettings } = { ...DEFAULT_SETTINGS, ...synced[STORAGE_KEYS.SETTINGS] };
        const now = new Date();
        const report = {
            note: reportNote.value.trim(),
            version: chrome.runtime.getManifest().version,
            browser: navigator.userAgent,
            languages: navigator.languages,
            saved: now.toISOString(),
            settings: usedSettings,
            isSiteDisabled: disabledDomains.includes(currentHostname),
            ratesFrom: local[STORAGE_KEYS.RATES_TIMESTAMP],
            rates: local[STORAGE_KEYS.RATES],
            frames: frames.sort((a, b) => Number(!!b.isTop) - Number(!!a.isTop)),
        };

        const time = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 1)], { type: 'application/json' }));
        link.download = `currency-report-${currentHostname || 'page'}-${time}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }

    function renderDisabledSites(domains) {
        disabledSitesList.textContent = '';
        const sortedDomains = [...new Set(domains || [])].sort();
        disabledSitesEmpty.hidden = sortedDomains.length > 0;

        sortedDomains.forEach((domain) => {
            const item = document.createElement('li');
            item.className = 'disabled-site-row';

            const label = document.createElement('span');
            label.textContent = domain;

            const enableButton = document.createElement('button');
            enableButton.type = 'button';
            enableButton.className = 'disabled-site-enable';
            enableButton.textContent = 'Enable';
            enableButton.addEventListener('click', async () => {
                const freshData = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
                const freshSettings = { ...DEFAULT_SETTINGS, ...freshData[STORAGE_KEYS.SETTINGS] };
                await saveDisabledDomains(
                    (freshSettings.disabledDomains || []).filter((entry) => entry !== domain),
                );
            });

            item.append(label, enableButton);
            disabledSitesList.appendChild(item);
        });
    }

    async function saveDisabledDomains(domains) {
        const cleanedDomains = [...new Set(domains || [])].sort();
        const freshData = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
        const freshSettings = { ...DEFAULT_SETTINGS, ...freshData[STORAGE_KEYS.SETTINGS] };
        await chrome.storage.sync.set({
            [STORAGE_KEYS.SETTINGS]: {
                ...freshSettings,
                disabledDomains: cleanedDomains,
            },
        });

        renderDisabledSites(cleanedDomains);
        if (currentHostname) {
            currentSiteDisabled = cleanedDomains.includes(currentHostname);
            updateSiteUI();
        }
    }

    function populateCurrencyDropdown(select, query, selectedCode) {
        const state = getCurrencySearchState(query, selectedCode);
        const { codes, autoSelectedCode } = state;
        select.textContent = '';

        if (!state.selectedCode) {
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.disabled = true;
            placeholder.selected = true;
            placeholder.textContent = codes.length
                ? `Select from ${codes.length} matches`
                : 'No matching currencies';
            select.appendChild(placeholder);
        }

        codes.forEach(code => {
            const option = document.createElement('option');
            option.value = code;
            option.textContent = `${code} - ${CURRENCY_NAMES[code]}`;
            select.appendChild(option);
        });

        if (state.selectedCode) {
            select.value = state.selectedCode;
        }
        return autoSelectedCode;
    }

    function updateLastSyncedTime(timestamp) {
        if (!timestamp) {
            lastSynced.textContent = 'Synced: Never';
            return;
        }
        const date = new Date(timestamp);
        lastSynced.textContent = `Synced: ${date.toLocaleTimeString()} ${date.toLocaleDateString()}`;
    }

    function showMsg(text) {
        msgLog.textContent = text;
        setTimeout(() => {
            msgLog.textContent = '';
        }, 3000);
    }

    async function initSiteToggle(settings) {
        // Get current tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (!tab || !tab.url || !tab.url.startsWith('http')) {
            return; // Not a web page
        }

        try {
            currentHostname = new URL(tab.url).hostname;
        } catch (e) {
            return;
        }

        // Show container
        siteToggleContainer.style.display = 'flex';
        siteHostnameEl.textContent = currentHostname;
        siteHostnameEl.title = currentHostname; // Tooltip for long names

        currentSiteDisabled = (settings.disabledDomains || []).includes(currentHostname);
        updateSiteUI();

        // Click Handler
        siteToggleBtn.addEventListener('click', async () => {
            // Re-fetch latest settings to avoid race conditions
            const freshData = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
            const freshSettings = { ...DEFAULT_SETTINGS, ...freshData[STORAGE_KEYS.SETTINGS] };
            let currentList = freshSettings.disabledDomains || [];

            if (currentSiteDisabled) {
                // Was disabled, now enable -> remove from list
                currentList = currentList.filter(domain => domain !== currentHostname);
            } else {
                // Was enabled, now disable -> add to list
                if (!currentList.includes(currentHostname)) {
                    currentList.push(currentHostname);
                }
            }

            await saveDisabledDomains(currentList);
        });
    }

    function updateSiteUI() {
        if (currentSiteDisabled) {
            siteStatusDot.classList.add('disabled');
            siteToggleBtn.classList.add('disabled');
            siteToggleBtn.textContent = 'Disabled';
            siteToggleBtn.setAttribute('aria-label', `Enable extension on ${currentHostname}`);
        } else {
            siteStatusDot.classList.remove('disabled');
            siteToggleBtn.classList.remove('disabled');
            siteToggleBtn.textContent = 'Enabled';
            siteToggleBtn.setAttribute('aria-label', `Disable extension on ${currentHostname}`);
        }
    }
});
