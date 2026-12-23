# Changelog

## [Unreleased]

### Added

- **Tests**: Root `e2e:mobile:android` logs in in airplane mode: a wrong password is refused, the right one opens the application list ([#639](https://github.com/sitmun/sitmun/issues/639)).
- **Login**: The login page shows the host of the instance the login goes to ([#640](https://github.com/sitmun/sitmun/issues/640)).
- **Tests**: Root `e2e:mobile:android` checks that the instance dialog refuses a plain `http://` address and that the login page shows the saved host ([#640](https://github.com/sitmun/sitmun/issues/640)).
- **Tests**: Root `e2e:mobile:android` presses Android back on the login screen, checks the exit dialog is in Catalan, and taps its exit button ([#643](https://github.com/sitmun/sitmun/issues/643)).
- **Auth**: Configurable `authenticationPath` (default `/api/authenticate/mobile`); two-token lifecycle (`access_token` for backend, `proxy_token` for middleware); trusted-origin Authorization helper (exact origin match).
- **MBTiles**: Estimate/create/status/file through authenticated middleware routes using service/layer IDs.
- **Tests**: Root `e2e:mobile:web` checks that the middleware answers 401 to an expired proxy token and accepts one reissued from the same access token, the reply the upload retry relies on ([#196](https://github.com/sitmun/sitmun/issues/196)).
- **Tests**: Root `e2e:mobile:android` uses 30 s proxy and 300 s access tokens and uploads after each expires, and after a refused proxy-token request: renewal with no new login, or "session expired" with the change still pending ([#196](https://github.com/sitmun/sitmun/issues/196)).
- **Tests**: Root `e2e:mobile:android` uploads a new point and a point with cleared fields to a WFS-T stub and checks the Transaction: empty fields are left out of an Insert and written with no Value in an Update, a server 0 shows as 0 ([#194](https://github.com/sitmun/sitmun/issues/194)).
- **Tests**: Root `e2e:mobile:android` opens a private application and checks that its background and its layer are drawn, also after the first proxy token expires.
- **Tests**: Root `e2e:mobile:android` taps the upload button twice and checks that the WFS gets one Transaction.


### Changed

- **Dependencies**: `xmlbuilder2` is 5.1.4 (was 3.1.1). 4.x shipped no browser build, so the app bundle could not resolve Node's `url` and `events`; 5.x ships one again. It also drops the `js-yaml` 3.15.2 override, since 5.x depends on `js-yaml` 4.
- **Build**: The app starts with `platformBrowser` instead of the deprecated `@angular/platform-browser-dynamic`. The unused `@angular/animations` dependency is removed ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng build` and `ng serve` use the Angular application builder instead of the deprecated browser builder. The build still writes to `www`, where Capacitor reads it, with no `browser/` subfolder ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `ng serve` drops the unused `ci` configuration, which set an option the dev server does not accept. The production build no longer lists the app's CommonJS dependencies as warnings ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `tsconfig.json` drops `baseUrl` and `downlevelIteration`, which TypeScript 7 removes, and no longer needs `ignoreDeprecations`. Imports that resolved from the project root (`src/app/...`, `src/environments/...`) use the new `@app/*` and `@environments/*` aliases ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Language**: The unused `download.scope` label is removed from every language file. `i18n-parity.spec.ts` requires each language file to match the English keys and to contain no empty value.
- **Database**: The error thrown when the local database cannot open or be set up carries the original error as `cause`.
- **Android**: Capacitor 8, API 36, and `CapacitorHttp`. SQLite is `@capacitor-community/sqlite` 8.1.1. Port of [edition-mobile-app#27](https://github.com/sitmun/edition-mobile-app/pull/27), which replaces [edition-mobile-app#26](https://github.com/sitmun/edition-mobile-app/pull/26).
- **WFS**: Map layers and offline feature download use `layer.url` when the profile sets a per-layer proxy address ([sitmun-application-stack#90](https://github.com/sitmun/sitmun-application-stack/issues/90)).
- **Auth**: Login field is `access_token` (not `id_token`); Bearer attachment matches trusted base URL path prefixes (middleware first) so gateways send `proxy_token` to `/middleware/**` and `access_token` to `/backend/**`.
- **MBTiles** / **Proxy**: Downloads use Capacitor HTTP `downloadFile` with Bearer; map/resource and MBTiles URLs share the middleware base (`…/middleware/proxy/{app}/{ter}/…`); removed `config.mbtilesUrl`, backend→middleware string rewrite, and dead `localhost:8080/proxy` default.
- **Build**: Lint fails on any API marked `@deprecated`. Feature photos keep `Camera.getPhoto` until [#549](https://github.com/sitmun/sitmun/issues/549) ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Map**: A layer's map requests carry only its service's parameters from the profile. The proxy applies layer parameters.

### Fixed

- **Feature info**: A tap on the map shows the information of the layers that loaded when the service of another layer does not answer. One such layer stopped it for all of them.
- **Database**: Operations on the phone's databases run one after another. Overlapping ones could read or write the other's database: an application opened right after the list appeared could offer territories of the public user, and an edit could be lost.
- **Map**: The background and the layers of a private application are drawn. The map asked the proxy for them without the user's login, so the proxy refused them. The login goes only to the proxy of the instance the user signed in to.
- **Map**: Two quick taps on the upload button send the edits once. Each tap sent them, so a new point was created twice. The map is covered until the upload ends: an edit saved meanwhile was deleted without being sent.
- **Login**: ACCEDIR stays disabled until there is a user and a password ([#639](https://github.com/sitmun/sitmun/issues/639)).
- **Login**: A login refused by the attempt limit says **Too many failed login attempts. Try again later**. It said **Incorrect username or password** ([#642](https://github.com/sitmun/sitmun/issues/642)).
- **Login**: While a login runs, ACCEDIR is disabled and shows a spinner, so a second tap no longer starts a second login (Fixes [#644](https://github.com/sitmun/sitmun/issues/644)).
- **Login**: The instance dialog refuses an address that is not a URL, and a plain `http://` address except `localhost`, `127.0.0.1` and `10.0.2.2`. A saved `http://` instance gets no password: the login shows the same message. Closing the dialog without Registrar drops the edit (Fixes [#640](https://github.com/sitmun/sitmun/issues/640)).
- **Login**: The exit dialog opened by the Android back button on the login page is in the chosen language, and its exit button closes the app (Fixes [#643](https://github.com/sitmun/sitmun/issues/643)).
- **Upload**: Edits saved on the phone upload after the map is opened again: the upload buttons turn on once the layer has loaded them, instead of failing with "changes were not saved" ([#196](https://github.com/sitmun/sitmun/issues/196)).
- **WFS**: Edited points upload through the SITMUN proxy again, instead of failing with "No teniu permís per canviar aquesta capa" (Fixes [#629](https://github.com/sitmun/sitmun/issues/629)).
- **Map**: After the point form or another map panel is closed with the Android back button, it opens again from its button (Fixes [#590](https://github.com/sitmun/sitmun/issues/590)).
- **Map**: When a point is placed on the map, the pin tip is drawn at the centre of the map, where the point is saved, instead of at a fixed screen position that missed it when the header was taller, as on edge-to-edge Android (Fixes [#591](https://github.com/sitmun/sitmun/issues/591)).
- **Map**: The map opens when a layer tree has a folder with no children. The empty folder adds no layers (Fixes [#626](https://github.com/sitmun/sitmun/issues/626)).
- **Accessibility**: In the application list, the application name is a button that a keyboard can reach with Tab and open with Enter or Space. `ng lint` reports no problems and CI runs it without a problem-count allowance (Fixes [#305](https://github.com/sitmun/sitmun/issues/305)).
- **Map**: The online map uses the application projection (`application.srs`, for example EPSG:25831) instead of always EPSG:3857, and falls back to EPSG:3857 when the projection is unknown. WMTS layers whose only grid is in that projection now draw: the IDEIB 1956 and 1984 orthophotos showed nothing over Menorca because API-CNIG built their EPSG:25831 tile grid from an EPSG:3857 extent ([#313](https://github.com/sitmun/sitmun/issues/313)). The offline MBTiles map stays in EPSG:3857.
- **Map**: An application whose application and territory have no projection opens on its territory with its layers, reading the profile centre and extent as EPSG:25831 as the viewer does, instead of showing the whole world with no layers (Fixes [#589](https://github.com/sitmun/sitmun/issues/589)).
- **Download**: A background job that fails, returns an error, or does not finish stops the progress dialog and shows `download.backgroundFailed`. The application and its layers are not stored as downloaded ([#312](https://github.com/sitmun/sitmun/issues/312)).
- **Download**: A ticked tree node with an editing task and no cartography is downloaded. A node with cartography and no task no longer throws ([#314](https://github.com/sitmun/sitmun/issues/314)).
- **Applications**: Main list and offline cache show `name` when `title` is null ([#5](https://github.com/sitmun/edition-mobile-app/issues/5)).
- **Map**: Delete stays hidden while a point is added ([#189](https://github.com/sitmun/sitmun/issues/189)).
- **Map**: Saving a point closes the form ([#190](https://github.com/sitmun/sitmun/issues/190)).
- **Map**: Closing the form clears the selected point. Editing its geometry does not ([#184](https://github.com/sitmun/sitmun/issues/184)).
- **Applications**: An empty list while offline says that no applications are saved on the device ([#192](https://github.com/sitmun/sitmun/issues/192)).
- **MBTiles**: Estimate and download send numeric service and layer ids ([#203](https://github.com/sitmun/sitmun/issues/203)).
- **Upload**: A refused change says the user is not allowed, and the server text stays as a detail. No connection says the changes stay on the device. An expired session says the session expired ([#187](https://github.com/sitmun/sitmun/issues/187)).
- **Map**: A new point reuses a fix from the last minute and stops waiting after 15 seconds. The accuracy is shown. If there is no position, the point is not placed. The location button lets the user choose the place on the map ([#191](https://github.com/sitmun/sitmun/issues/191)).
- **WFS**: Relative `/proxy/{app}/{ter}/WFS/{id}` task URLs resolve against the middleware base instead of the Capacitor WebView origin. GetFeature/Transaction send `Authorization: Bearer` for the middleware origin ([#6](https://github.com/sitmun/edition-mobile-app/issues/6)).
- **Upload**: Saving an existing point sends only the fields the user changed, and its location only when the user moved it. An unchanged photo is not sent again ([#188](https://github.com/sitmun/sitmun/issues/188)).
- **Auth**: With an expired session, the applications, map, and download screens open the login screen with the session-expired message instead of calling the backend ([#195](https://github.com/sitmun/sitmun/issues/195)).
- **Auth** / **i18n**: Failed login shows an error message; validation errors use i18n keys (`home.loginError`, `home.instanceRequired`) instead of hardcoded Spanish.

[unreleased]: https://github.com/sitmun/sitmun/compare/legacy/sitmun-application-stack/sitmun-application-stack/1.2.9...HEAD

### Security

- **Login**: Offline login asks for the user and password and opens the user's data only when they match that user's last online login on the phone. It used to list every earlier user and open their data with no password. After this update, each user must log in online once before logging in offline (Fixes [#639](https://github.com/sitmun/sitmun/issues/639)).
- **Storage**: On Android and iOS the local databases are encrypted with SQLCipher, using a random key kept in the device keystore or keychain; databases from an earlier version are encrypted the first time they open, with unsent edits kept. Android backup and device-to-device transfer leave out the app's data. Clearing the app's data loses the key, and the databases with it. The web build stays unencrypted (Fixes [#641](https://github.com/sitmun/sitmun/issues/641)).
