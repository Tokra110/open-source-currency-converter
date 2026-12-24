# Open Source Currency Converter

A privacy-focused Manifest V3 Chrome extension that finds currency amounts on webpages and converts them using daily European Central Bank rates.

## Features

- Two conversion modes:
  - **Hybrid:** Converts prices across the page and also shows selection tooltips.
  - **Interactive:** Leaves the page unchanged and shows conversions only when you select a price.
- Detects currency symbols, ISO codes, and currency names in many languages.
- Tells prices from look-alikes such as `PHP 8.2`, `Euro 2024`, or `Canon EOS R5`.
- Handles US, European, Indian, and Swiss number grouping.
- Supports ranges, negative amounts, accounting-style refunds, and compact values such as `$2.5M`.
- Converts prices that a page splits over several elements, and prices in embedded frames and open shadow roots.
- Works out from the page what an ambiguous symbol such as `$`, `¥`, or `kr` means, and lets you choose the default when the page does not say.
- Keeps input detection and converted-value display formats separate.
- Shortens long amounts, such as `283,636 Ft` to `284k Ft`, where the full amount does not fit.
- Copies converted values from the selection tooltip.
- Disables the extension on individual sites.
- Changes prices in place, without motion and without touching the layout of the page.
- Uses cached ECB rates when the network is unavailable.
- Contains no analytics, tracking, ads, or remote code.

## Installation for development

1. Clone this repository.
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode**.
4. Select **Load unpacked** and choose this project folder.
5. Reload the extension from `chrome://extensions/` after changing source files.

There is no build step. Chrome loads the project source directly.

## Configuration

Select the extension icon to open the popup.

- **Extension toggle:** Enable or disable the extension everywhere.
- **On this site:** Enable or disable conversion for the current top-level site and all its frames.
- **Mode:** Choose Hybrid or Interactive behavior.
- **Convert to:** Search for and select the target currency.
- **Currency recognition:** Choose what ambiguous symbols mean when the page does not say.
- **Number formats:** Configure how source prices are read and converted values are displayed.
- **Shorten long amounts:** On by default. Writes amounts in forint, yen, won, rupiah, or króna with `k` or `M` where the full amount is much longer than the original price or does not fit. Sentences keep the full amount, and hovering always shows it.
- **Disable animations:** Show the popup and the selection tooltip without motion.
- **Debug mode:** Record what happens to the prices of each page. See [Reporting a problem](#reporting-a-problem).
- **Disabled sites:** Review and re-enable sites from one list.
- **Sync now:** Refresh ECB rates manually, subject to a one-minute rate limit.

## How it works

### Hybrid mode

The extension reads the text of the page in short slices and writes the converted amounts in place of the prices. Only the text changes: nothing is added to the page, and switching the extension off puts every price back exactly as it was. Hover over a converted price to see the original amount. Selecting a price that was left alone opens the conversion tooltip.

A number next to a currency mark is not always a price. Marks that also mean something else, such as `R`, `Ft`, or `pounds`, count only when the page shows that it uses that currency: by the country of its address, its language, the currency a shop states for search engines, or other prices on the page. The same facts tell which dollar or krone is meant. Tables of exchange rates stay as they are, and so does money that the European Central Bank has no rate for.

Dynamic page updates, embedded frames, and open shadow roots are followed as they appear. Editable fields, embedded password and payment forms, code, and drawings are excluded.

### Interactive mode

Select text containing a currency amount. A tooltip appears near the selection with the converted amount. For an ambiguous symbol, the tooltip lets you switch between the possible source currencies. You can also copy the converted value.

## Reporting a problem

1. Switch on **Debug mode** in the settings and reload the page.
2. When a price is wrong, select it on the page to point at it.
3. Open the popup, write what is wrong, and choose **Save report**.

The report is a file in your downloads. It holds the address of the page, its texts that contain numbers, what the extension did to them, and your settings. Nothing is sent anywhere, so look through the file before you attach it to an [issue](https://github.com/Tokra110/open-source-currency-converter/issues). `node scripts/read-report.js <file>` shows it in a short form.

## Rate source

Exchange rates come from the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html). ECB rates use EUR as the base, so non-EUR pairs are calculated through EUR.

Rates are cached locally for offline use. User settings are stored with `chrome.storage.sync` and may be synchronized by Chrome when browser sync is enabled.

## Tests

Run the regression suite with:

```bash
for file in scripts/*.test.js; do node "$file"; done
```

`browser.test.js` opens its test pages in headless Chrome or Chromium. The other tests need only Node.

## Packaging

Create the Chrome Web Store archive with:

```bash
python scripts/pack_extension.py
```

The output is `open-source-currency-converter.zip`.

## Releases

Notable changes are recorded in [CHANGELOG.md](CHANGELOG.md). Published
versions and their Chrome Web Store archives are available from
[GitHub Releases](https://github.com/Tokra110/open-source-currency-converter/releases).

## License

This project is available under the [MIT License](LICENSE).
