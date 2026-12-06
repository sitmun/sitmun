# Changelog

## [Unreleased]

### Changed

- **Build**: The app starts with `platformBrowser` instead of the deprecated `@angular/platform-browser-dynamic`, and the Jest harness uses `@angular/platform-browser/testing`. The unused `@angular/animations` dependency is removed ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng build` and `ng serve` use the Angular application builder instead of the deprecated browser builder. The build still writes to `www`, where Capacitor reads it, with no `browser/` subfolder ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng serve` drops the unused `ci` configuration, which set an option the dev server does not accept. The production build no longer lists the app's CommonJS dependencies as warnings ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `tsconfig.json` drops `baseUrl` and `downlevelIteration`, which TypeScript 7 removes, and no longer needs `ignoreDeprecations`. Imports that resolved from the project root (`src/app/...`, `src/environments/...`) use the new `@app/*` and `@environments/*` aliases ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Dependencies**: XML responses are parsed with `@xmldom/xmldom` 0.8.15 instead of the abandoned `xmldom` 0.6.0, which has open security advisories and no patched release.
- **Language**: The unused `btnLabel.extraInfo`, `btnLabel.mailto`, and `nearme.title` labels are removed from every language file.
- **Database**: The error thrown when the local database cannot open or be set up carries the original error as `cause`.
- **Build**: Lint fails on any use of an API marked `@deprecated` (`@typescript-eslint/no-deprecated`). Pages read their navigation state from `Router.currentNavigation` instead of the deprecated `getCurrentNavigation()` ([#159](https://github.com/sitmun/sitmun/issues/159)).

### Fixed

- **Android**: Capacitor 8 targets API 36. HTTP calls use `CapacitorHttp`. SQLite is `@capacitor-community/sqlite` 8.1.1 ([touristic-mobile-app#16](https://github.com/sitmun/touristic-mobile-app/pull/16)).
- **Near me / GPS**: Location reads call `Geolocation.requestPermissions`. Denied access opens Android Location settings (not only application details) so GPS can be enabled. `cap sync` registers the Geolocation plugin ([#5](https://github.com/sitmun/touristic-mobile-app/issues/5)).
- **Layout**: Tablet landscape menu icons no longer overlap; tree list titles wrap and descriptions stay visible; toolbar titles ellipsize beside the language select ([#3](https://github.com/sitmun/touristic-mobile-app/issues/3)).

[unreleased]: https://github.com/sitmun/sitmun/compare/legacy/sitmun-application-stack/sitmun-application-stack/1.2.9...HEAD
