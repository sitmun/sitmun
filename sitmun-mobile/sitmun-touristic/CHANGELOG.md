# Changelog

## [Unreleased]

### Changed

- **Dependencies**: `xmlbuilder2` is 5.1.4 (was 3.1.1). 4.x shipped no browser build, so the app bundle could not resolve Node's `url` and `events`; 5.x ships one again. It also drops the `js-yaml` 3.15.2 override, since 5.x depends on `js-yaml` 4.
- **Dependencies**: Capacitor 9.2.0 and its plugins at 9.x (`@capacitor-community/sqlite` 9.0.0). Android builds with Gradle 9.8.2 and Android Gradle Plugin 9.4.1, and targets API 37 with a minimum of API 26 (was 24). `@capacitor/cli` now uses `tar` 8, which clears the `tar` advisories in `pnpm audit`. `capacitor.config.ts` sets `SystemBars.insetsHandling` to `css`, the Capacitor 8 default, so the edge-to-edge layout does not change. `capacitor-native-settings` 8.2.0 has no Capacitor 9 release and builds unchanged.
- **Build**: The app starts with `platformBrowser` instead of the deprecated `@angular/platform-browser-dynamic`, and the Jest harness uses `@angular/platform-browser/testing`. The unused `@angular/animations` dependency is removed ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng build` and `ng serve` use the Angular application builder instead of the deprecated browser builder. The build still writes to `www`, where Capacitor reads it, with no `browser/` subfolder ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng serve` drops the unused `ci` configuration, which set an option the dev server does not accept. The production build no longer lists the app's CommonJS dependencies as warnings ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `tsconfig.json` drops `baseUrl` and `downlevelIteration`, which TypeScript 7 removes, and no longer needs `ignoreDeprecations`. Imports that resolved from the project root (`src/app/...`, `src/environments/...`) use the new `@app/*` and `@environments/*` aliases ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Dependencies**: XML responses are parsed with `@xmldom/xmldom` 0.8.15 instead of the abandoned `xmldom` 0.6.0, which has open security advisories and no patched release.
- **Language**: The unused `btnLabel.extraInfo`, `btnLabel.mailto`, and `nearme.title` labels are removed from every language file.
- **Database**: The error thrown when the local database cannot open or be set up carries the original error as `cause`.
- **Build**: Lint fails on any API marked `@deprecated` ([#159](https://github.com/sitmun/sitmun/issues/159)).

### Fixed

- **Accessibility**: List cards, item images, the menu tiles, the route graphic, the Near me settings link and the footer Home button are buttons that a keyboard can reach with Tab and open with Enter or Space. Menu tile images are marked decorative and the route graphic is named after its route. `ng lint` reports no problems and CI runs it without a problem-count allowance (Fixes [#307](https://github.com/sitmun/sitmun/issues/307)).
- **Accessibility**: The footer Exit button exits with Enter or Space, and Tab focuses the whole button instead of only its icon, which ignored both keys ([#307](https://github.com/sitmun/sitmun/issues/307)).
- **Requests**: A task with `body` parameters sends `Content-Type: application/json` with its JSON `POST`. The proxy accepts a JSON body only with that type.
- **Android**: Capacitor 8 targets API 36. HTTP calls use `CapacitorHttp`. SQLite is `@capacitor-community/sqlite` 8.1.1 ([touristic-mobile-app#16](https://github.com/sitmun/touristic-mobile-app/pull/16)).
- **Near me / GPS**: Location reads call `Geolocation.requestPermissions`. Denied access opens Android Location settings (not only application details) so GPS can be enabled. `cap sync` registers the Geolocation plugin ([#5](https://github.com/sitmun/touristic-mobile-app/issues/5)).
- **Layout**: Tablet landscape menu icons no longer overlap; tree list titles wrap and descriptions stay visible; toolbar titles ellipsize beside the language select ([#3](https://github.com/sitmun/touristic-mobile-app/issues/3)).

[unreleased]: https://github.com/sitmun/sitmun/compare/legacy/sitmun-application-stack/sitmun-application-stack/1.2.9...HEAD
