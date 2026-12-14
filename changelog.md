# Changelog

## v1.1.0 (2026-12-15)

### Changed

* **Single-source history per year (removed cross-source double counting):** Previously, Playback Reporting history could be combined with Jellyfin's played flags and the built-in recorder, causing duplicate counts. Each year now uses the best single source available (Playback Reporting -> built-in recorder -> played flags).

### Added

* **Music / Audio section:** Reads `Audio` history from the Playback Reporting database and generates **Music (Top Tracks)**, **Top Artists & Composers**, and **Top Albums** share cards (plus hero highlights) when a user listened to music that year.

* **Time-of-day watching rhythm:** Added a 24-hour activity chart (12 AM – 11 PM) with five watching personality labels (*Early Bird*, *Lunch Breaker*, *Afternoon Unwinder*, *Evening Unwinder*, *Vampire*) and a highlighted peak watching window covering at least 1/3 of total watch time.

* **Year-over-year comparison:** Shows percentage change compared to the previous year on the **Time watched** card whenever previous-year stats exist.

* **Download all button:** Export every share card in the currently selected format (Story or Wide) with one click.

* **Configurable duration cap:** Caps abnormally long Playback Reporting durations relative to the item's actual runtime ($\max\left(\frac{10 - \log_{10}(x/2 + 1/60)}{8},\ 1.05\right)$ times runtime, with $x$ in hours). Can be toggled in plugin settings.

* **Configurable minimum playtime filter:** Ignores brief plays shorter than a configurable percentage of the item's runtime (default: `10%`).

### Improved

* **Missing-time fallback & poster recovery:** Playback Reporting rows with missing durations are now resolved against Jellyfin's library by matching item type (and skipped if not found). Added a name/episode-pattern fallback when `ItemId`s change after library rescans, recovering both runtimes and series artwork.

* **Zero-duration glitch protection:** Prevents repeated 0-second failed-start entries on the same day from inflating watch time or binge-day totals.

* **Longer stats caching:** Increased in-memory stats cache from 3 minutes to 1 hour, keyed on filter settings so configuration changes take effect immediately.

## v1.0.0

* Initial release of Wrapped for Jellyfin with per-user and server-wide yearly stats, Story and Wide PNG share cards, Playback Reporting support, built-in playback recorder, and played-flag fallback.