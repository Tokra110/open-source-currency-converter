# Changelog

All notable changes to this project are recorded here.

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.4.0] - 2026-12-24

### Added

- Prices that a page splits over several elements now convert as one in the common shop layouts, including raised cents, `129,-`, a code or unit in an element of its own, and numbers with one element for each digit, such as the total of a Shopify checkout.
- Ranges such as `$10-20` or `10 to 20 euros`, amounts written with millions or billions in many languages, and currency names with endings are recognized.
- Prices without any currency mark, such as `899,-` or `899:-`, convert on sites from the countries that write them that way.
- The country of a site, its language, and the currency a shop states for search engines, in its scripts, or in its Shopify checkout now tell which dollar, yen, or krone a bare symbol means. A selected price also takes the code next to it. The default from the settings applies when the page does not say.
- Old prices in Bulgarian lev and Croatian kuna convert with their fixed euro rates.
- Long amounts in forint, yen, won, rupiah, and króna get shorter where they are much longer than the original price or do not fit: `283,636 Ft` becomes `284k Ft`. The full amount shows on hover, and **Shorten long amounts** in the settings turns this off.

### Changed

- New look, made like a price tag. The icon is now solid yellow with a black euro sign, so it stands out on light and dark toolbars, and every size of it is drawn separately to stay sharp.
- The popup shows the chosen currency on a large tag, together with what a euro and a dollar are worth. The tag turns grey where prices are not converted. The popup also follows the dark mode of the system.
- The two modes have clearer names: **The whole page** (was Hybrid) and **Only what I select** (was Interactive).
- **Change** on the tag opens one list of all currencies, with a search by name, code, or sign, and **Back** as its first row.
- The tooltip for a selected price is now a price tag with larger text that points at the selection, and the styles of a page no longer change it.
- Prices now change in place without any animation. Only the text of a price changes, nothing is added to the page, and switching off restores every text exactly.
- Marks that also mean something else, such as `R`, `RM`, `TL`, `Ft`, or `pounds`, convert only when the page shows that it uses that currency.
- Large pages convert in a fraction of the time, and new content converts before it is painted.
- Very small amounts keep two significant digits, so `$0.002` no longer turns into zero, and large ones move to the word that fits: `$954 billion` becomes `328 trillion Ft`.
- The selection tooltip reads stored rates directly and also works on split prices.

### Removed

- The remaining animations of the popup and the selection tooltip, and with them the option to disable animations.

### Fixed

- Stopped converting look-alikes: versions and models (`PHP 8.2`, `Canon EOS R5`), sports and engine norms (`Euro 2024`, `Euro 6`), words (`won 3 titles`, `800 brands`), opening hours (`Mo-Fr 9:00`), and fuel (`95 RON`).
- Stopped converting exchange rates, dollars or pesos that have no European Central Bank rate, and `$1` in program code on GitHub.
- Fixed `$0.075` being read as 75, the second price of `$10 - $20` as negative, and sale prices as one number.
- Fixed labels disappearing from charts and fields disappearing from forms next to a price.
- Fixed prices staying unconverted next to the item count of a shopping cart.
- Fixed a selected total being read as its first digit, `CAD 180.00` as 1 CAD, where every digit has an element of its own.
- Fixed prices staying unconverted when they appear in place of another text, such as the shipping costs once an address is entered.

## [1.3.3] - 2026-07-25

### Changed

- Replaced the extension toolbar, popup, and packaged store icons with the new currency exchange logo.

## [1.3.2] - 2026-07-25

### Fixed

- Stopped converted prices from flickering while a page loads. A site that settles a price through several values now costs one redraw at the end instead of one per value.
- Made those later redraws silent, so only the first conversion of a price animates.
- Cleared out an earlier conversion when a text holding two prices is recalculated, instead of leaving it stranded beside the new values.

## [1.3.1] - 2026-07-25

### Fixed

- Kept converted prices in step with sites that recalculate them after the page has loaded, such as a checkout updating shipping once an address is entered.
- Fell back to the site's own price whenever a recalculated value can no longer be converted, so a stale converted amount is never left on screen.
- Cleared the hover label describing the original amount when a site replaces a row we had already converted.

## [1.3.0] - 2026-07-25

### Added

- Added Hybrid mode, combining automatic page conversion with selection tooltips.
- Added searchable target currencies, separate input and output formats, and clearer defaults for ambiguous symbols.
- Added support for embedded frames, open shadow roots, compact values, refunds, negative amounts, and Indian and Swiss grouping.
- Added a compact Settings view with disabled-site management and an option to disable animations.

### Changed

- Moved page scanning into small idle-time chunks and reduced repeated settings, rate, and DOM work.
- Applied per-site controls consistently to the top-level site and its embedded frames.
- Refined the popup into a shorter fixed-height layout with centered primary controls and scrollable settings.

### Fixed

- Prevented conversion inside editable, password, and payment controls.
- Improved currency detection when nearby context disambiguates a symbol or refund amount.
- Fixed scanning and updates inside connected shadow roots and embedded pages.

[Unreleased]: https://github.com/Tokra110/open-source-currency-converter/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/Tokra110/open-source-currency-converter/compare/v1.3.3...v1.4.0
[1.3.3]: https://github.com/Tokra110/open-source-currency-converter/compare/v1.3.2...v1.3.3
[1.3.2]: https://github.com/Tokra110/open-source-currency-converter/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/Tokra110/open-source-currency-converter/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Tokra110/open-source-currency-converter/releases/tag/v1.3.0
