# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Tasks**: Every task form has **Display title**, a translatable field for the text users see in the viewer. When it is empty, the viewer shows the task name. Only template tasks had a title before ([#624](https://github.com/sitmun/sitmun/issues/624)).
- **Services**: A WFS service has **Accept POST**: **No**, **Authenticated users** or **Everyone**. It decides who may send an XML body through the proxy. Changing the type away from WFS sets it back to **No**.
- **Services**: A WFS service has **Allow Transaction**, off by default. It lets users with **Read and write** access to a layer edit it through the proxy. Changing the type away from WFS turns it off.
- **Services**: A service has **Send form requests as POST**, on by default. Off, a client's form request reaches the server as a GET.
- **Parameters**: A `FILTER` row may be **Narrowed by admin** (`NARROW`): the proxy joins its filter to the client's. The rule is offered on rows named `FILTER`, `ENV` and `VIEWPARAMS`.
- **Parameters**: A **Narrowed by admin** `ENV` or `VIEWPARAMS` row takes **Client values allowed**: the keys, or `key:value` pairs, a client may add to the row's pairs.
- **Locators**: **Geocoder configuration** lists the keys the viewer sends on a search: `text` and each filter's request parameter. Save stores each as a `request` row, and the backend refuses any other key.
- **Layer permissions**: The **Roles** tab of a layer permission has an **Access** column, **Read** or **Read and write**. A role added from the picker starts with **Read**.
- **Roles**: A role has **Permissions** and **Trees** tabs, read-only lists of the layer permissions and trees it is granted. Each name opens its own form, where the role is still assigned ([#581](https://github.com/sitmun/sitmun/issues/581)).
- **Layers**: The **Feature information** table has **Show** and **Edit** columns, and its **Options** column is now **Format options**, with the feature type's namespace and a note per option on what the proxy does with it. New rows start with **Show** on, except geometry. Ticking **Edit** ticks **Show**, and unticking **Show** unticks **Edit**.
- **Basic tasks**: Data Loader tasks have **Drag and drop files** and **Suggested WMS services**, a table with one row per suggestion: the name shown, a WMS service searched among the SITMUN services, and an optional group. Rows with the same group are stored together, and rows are reordered by dragging. The search lists proxied and blocked services apart, and choosing one shows a warning, as the viewer does not get it. Suggestions stored as typed addresses show under **Not sent to the viewer**.
- **Basic tasks**: When the task's UI control declares its options, such as `sitna.printMap`, a tab named after the control replaces **Parameters**. Its fields come from the control's schema: for print, **Element id**, **Logo** (viewer default, application logo, image URL or no logo) and the legend page **Orientation**. Values the schema refuses are marked on their field.
- **Basic tasks**: Stored rows the options tab cannot show are listed under **Not sent to the viewer**, and Save stays off until they are fixed or removed. Rows are still stored as `{name, type, value}`, and rows left untouched keep their order and text.
- **Basic tasks**: A task on a control whose only option is `div`, such as Scale Bar or Legend, shows a tab with **Element id** alone.
- **Basic tasks**: The options tab shows a boolean option as a Yes/No select, such as **Search layers** on Layer Catalog, and a number as a checked field, such as **Average tile size** on Offline Map Maker.
- **Basic tasks**: On a Search task, the search types are a **Search types** table instead of one JSON field each. A type is **Not set**, **Off** or **On**. Custom types have their own rows, added and removed in the table.
- **Basic tasks**: **On** opens a search type dialog. It picks a layer of a WFS service and loads the layer's fields with DescribeFeatureType, ticked as **Word 1** to **Word 3**, **Show** and **Key**. It also edits the suggestion text, list header, styles and a custom type's pattern. Other settings stay as JSON under **Other settings**. A layer of a blocked service shows a warning, and one of a proxied service a note. On a layer with field settings, only the fields marked **Show** are offered.
- **Basic tasks**: The **Search types** table has a **Check** column: **Sent to the map**, or **Left out** with the reason the proxy would refuse the type, such as `a client FILTER is refused beside a FIXED FILTER row`. The search type dialog shows the same check, the role and territory it was checked as with **Change**, and in how many of the task's role and territory pairs a role reaches the layer ([#508](https://github.com/sitmun/sitmun/issues/508)).
- **Basic tasks**: A search type's layer is stored as `{"sitmunRef":"layer","id":N}`. Save answers with the backend's refusal when the layer's service is not a WFS.
- **Basic tasks**: A search type stored under its 1.2 name, such as `placename`, is listed with that name and **Use current name**, which stores it under the current name on save.
- **Basic tasks**: Elevation on Measure, Draw Measure Modify and WFS Edit tasks is a choice of **Off**, **SITNA settings** or **Custom**, which shows a checked **Resolution** and **Number of points**.
- **Basic tasks**: Feature Info and Multi Feature Info tasks show **Active at start**, **Keep highlights**, **Share results** and **Elevation**. Multi Feature Info also shows **Selection modes**, a **Not set**, **Yes** or **No** select for each of **By point**, **By line** and **By area**.
- **Basic tasks**: A 3D View task has **3D basemap layer**, a search among the WMS and WMTS layers. It warns when the layer's service declares projections without EPSG:4326 or declares none.
- **Basic tasks**: A 3D View task has **Terrain**, **Fallback terrains** and **Scenes**. **Terrain** has an address and an attribution, and shows the viewer's terrain when the task names none; with no fallback listed, the 3D view asks no other server. A fallback is a quantized mesh; fallbacks and scenes are lists reordered by dragging.
- **Basic tasks**: The 3D basemap layer and each suggested WMS service are saved with their name. One that no longer exists shows that name and a warning, and the task still saves.
- **Basic tasks**: Search tasks show **Placeholder**, **Instructions**, **Minimum characters**, **Search coordinates**, **Search Spain with IGN CartoCiudad**, and one field per search type and **Custom search types**, each edited as its JSON. A type stored under its 1.2 name, such as `placename`, shows under that name and saves unchanged.
- **Basic tasks**: WFS Query tasks show **Elevation in downloads**: **Viewer default**, which offers none, **Off**, **SITNA settings** or **Custom**.
- **Basic tasks**: **Custom** elevation has **Elevation services**, a table of IDENA, IGN Spain and IGN France, each with an optional `https` address. The viewer keeps, for each point, the first service in the table that answers; rows are reordered by dragging.
- **Basic tasks**: An Overview Map task has **Overview map layer**, a search among the WMS and WMTS layers. A layer that no longer exists shows its name and a warning.
- **Basic tasks**: A Street View task has **Google Maps key** and the map width and height beside the panorama. The key shows as plain text, as every viewer user receives it.
- **UI controls**: A control that declares its options shows them in a read-only **Options schema** tab.
- **Layers**: **Details** warns under the layer names about any name the WMS service's capabilities do not publish. A name with its workspace, such as `ws:roads`, counts as published when the service lists `roads`. Save stays allowed, and a service that cannot be reached shows no warning or error ([#569](https://github.com/sitmun/sitmun/issues/569)).
- **Services**: A WMTS service reads its capabilities like a WMS one ([#553](https://github.com/sitmun/sitmun/issues/553)). **Fetch details from Service Capabilities** fills the name and description from `ows:ServiceIdentification` and the projections from the tile matrix sets. **Get layers** lists `Contents/Layer` by `ows:Identifier`; a registered layer gets every `Style`, with `isDefault="true"` as its default and `LegendURL` as its legend. Both buttons were hidden for WMTS.
- **Users**: The **Roles per Territory** table of a user has a **Territory type** column, also filled on a row just added ([#625](https://github.com/sitmun/sitmun/issues/625)).

### Changed

- **Applications**: The **Maintenance mode** hint says the backend now refuses the application's map, services and tasks to everyone, while clients still list it with its maintenance message.
- **i18n**: Messages quote names with each language's marks: “…” in English, «…» in Catalan, Spanish, Aranese and Portuguese, and « … » in French. Some used straight quotes. The Portuguese `language.default` notice named the parameter `idioma.default`.
- **Build**: Error-panel entry ids are `uuid` v4 instead of a timestamp plus `Math.random`.
- **Build**: The app starts with `platformBrowser` instead of the deprecated `@angular/platform-browser-dynamic`, and no longer uses the deprecated `@angular/animations`. The dashboard fade-in and the staggered KPI cards use CSS ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: `tsconfig.json` drops `baseUrl` and `downlevelIteration`, which TypeScript 7 removes, and no longer needs `ignoreDeprecations`. `paths` entries start with `./src/` ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Layers**: The **Styles** tab is on in production and follows **Service parameters**. Its notice says what reaches the viewer: the name of the default style, sent as WMS `STYLES` once per layer name ([#502](https://github.com/sitmun/sitmun/issues/502)). The other columns and the use-all-styles switch still do not.
- **Layers**: The **Styles** grid shows **Name**, **Default style**, **Title** and **Description**. **Title** and **Description** are translatable. The legend fields sit behind a new experimental flag, `layers-cartography-styles-legend`, off in production ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Layers**: The use-all-styles switch sits behind a new experimental flag, `layers-cartography-styles-use-all`, off in production. Its hint now gives the meaning from [sitmun-backend-core#121](https://github.com/sitmun/sitmun-backend-core/issues/121): one layer per style in the table. No client reads it yet. The **Styles** notice adds that the tab has no effect on WMTS and WFS layers ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Layers**: The **Styles** notice says that a WMTS background sends the default style as `Style` in GetTile, and that the name must match a style identifier in the service capabilities. Only WFS layers ignore the tab now.
- **Services**: A layer registered from WMS capabilities has no default style: WMS capabilities have no default marker, and with none the viewer asks for the server's own default. Its legend link comes from the first style listed. The first style was marked default ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Dependencies**: `@codemirror/view` 6.44.2 (was 6.38.1) and `@codemirror/state` 6.7.6 (was 6.5.2) ([#573](https://github.com/sitmun/sitmun/issues/573)).
- **Dependencies**: `fast-xml-parser` 5.12.1 (was 5.8.0), a security update.
- **Dependencies**: `echarts` 6.1.0 (was 5.6.0), which fixes an XSS advisory ([GHSA-fgmj-fm8m-jvvx](https://github.com/advisories/GHSA-fgmj-fm8m-jvvx)).
- **Services**: The service **Usage** chart keeps its legend above the bars. echarts 6 places it at the bottom by default, over the date labels.
- **Build**: `ng build` and `ng serve` use the Angular application builder instead of the deprecated browser builder. The build still writes to `dist/admin-app` with no `browser/` subfolder ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: The unused `ng test` target is removed, with `@angular-builders/jest` and `@angular-devkit/build-angular`. `pnpm test` still runs Jest directly ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: The unused Babel setup is removed: `.babelrc`, `@babel/core`, `@babel/preset-env` and `babel-jest`. `jest-preset-angular` compiles the tests without Babel ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: Lint fails on any API marked `@deprecated`. Charts keep every axis label inside the chart; the plot area moves by up to 6 px ([#159](https://github.com/sitmun/sitmun/issues/159)).
- **Build**: Data grids select rows through the AG Grid `rowSelection` object instead of the deprecated `checkboxSelection` column options. Selection works as before. Refs [#159](https://github.com/sitmun/sitmun/issues/159).
- **Build**: Grid column helpers are typed, so lint catches deprecated AG Grid options in them. Boolean columns and the map image layer drag column no longer set the deprecated `suppressMenu` and `suppressFilterButton` ([#159](https://github.com/sitmun/sitmun/issues/159)).

### Fixed

- **Login**: When an external provider such as CAS accepts a person who cannot enter SITMUN, the message says **You could not enter SITMUN with this account. Contact the administrator**. It said **Incorrect username and/or password**.
- **Layers**: The list refreshes as soon as a layer is deleted. It took the deletion for a failure and waited two seconds.
- **Duplicates**: Duplicating an application, layer, role, user or territory gives the copy new child rows and leaves the original its own. The copy used to take the original's parameters, filters, styles, service parameters, users per territory and permissions, which left the original without them, and a copied user got none of the positions. Fixes [#691](https://github.com/sitmun/sitmun/issues/691).
- **Layers**: A duplicated layer keeps the territories, permissions, styles, filters, fields and service parameters of tabs that were not opened before saving. Only the rows of opened tabs were copied.
- **Login**: A login refused by the attempt limit says **Too many failed login attempts. Try again later**. It said **Incorrect username and/or password** ([#642](https://github.com/sitmun/sitmun/issues/642)).
- **Services**: Duplicating a service copies its parameters into the new service. The layers stay with the original. Fixes [#682](https://github.com/sitmun/sitmun/issues/682).
- **Forms**: Saving a copy opens the edit form of the new copy. It opened the Dashboard instead.
- **Errors**: A save the backend refuses for a business rule shows the backend's reason, such as `ENV needs a proxied service`, instead of "Cannot complete this create because of database constraints".
- **Parameters**: The parameter row editor takes a value of up to 4000 characters, shows the count, and explains a longer value instead of stopping at 250 characters.
- **Tasks**: The SQL editor of a query task keeps the caret after the first key typed right after focusing it. That key could end up after everything typed next, so `SELECT` became `ELECT …S` ([#573](https://github.com/sitmun/sitmun/issues/573)).
- **Startup**: When the server answers setup status after the waiting page shows, the app opens the requested page. It opened the login page ([#575](https://github.com/sitmun/sitmun/issues/575)).
- **Services**: The **Service endpoint** column of the service list links to the URL and opens it in a new tab. It showed plain text.
- **Templates**: When a source fails on **Render**, the preview names the source and its error. It showed the raw reference, such as `{{nested_b.html}}`, and no error ([#583](https://github.com/sitmun/sitmun/issues/583)).
- **Services**: The service list opened with a health filter, as the dashboard **Services** cards open it, shows the **Status** filter as active.
- **Forms**: List grids no longer log AG Grid console warnings about `autoSizeStrategy`, `getFilterInstance` or the header checkbox of the template task and literal translation lists.
- **Forms**: Grids with a date column, such as the user **Positions** tab, no longer log the AG Grid console warning `invalid colDef property 'emptyValueKey'`.
- **Trees**: The **Load from service** dialog in **Tree structure** lists the WMS and WFS services with their columns. Opened soon after the tree loaded, it showed an empty grid.
- **Services**: A service that announces thousands of coordinate systems, as GeoServer does by default, can be saved after **Fetch details from Service Capabilities**. Save stayed off without a reason. The service keeps the common codes and as many others as fit.
- **Services**: **Fetch details from Service Capabilities** reads the coordinate system of a WMS that announces only one. Its code was split into letters.
- **Trees**: The layer nodes that **Load from service** adds are saved with their layer. They were saved without it, so each layer had to be chosen again in its node.
- **Trees**: Opening a tree warns about nodes whose style their layer no longer has and names them. The viewer draws those nodes with the layer's default style ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Trees**: A layer node's **Style** field lists the layer's styles and shows the stored one. It was always disabled at **Default** ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Layers**: Deleting a style that a tree node uses, from the **Styles** tab, names the style and says tree nodes use it: `Cannot delete "<style>" because it is being used by Tree nodes`. A delete from any relation tab without an entity type gets the same message when the backend names the referencing entity, through the new key `backend.error.data-integrity-violation.constraint.named` ([#502](https://github.com/sitmun/sitmun/issues/502)).
- **Forms**: Leaving a form while it is still saving waits for the save, and asks about unsaved changes only if the save failed.
- **Forms**: A relation grid requests its rows once when it opens. `DataGridComponent` loaded them in `ngOnInit` and again in `onGridReady`, so every relation tab, a fat layer's **Territorios** included, sent each GET twice ([#153](https://github.com/sitmun/sitmun/issues/153)).
- **Layers**: Loading feature properties marks the first geometry field as the layer geometry when none is marked. A layer with several geometry fields and no mark shows the first one by order as checked, which is the one the map draws. It showed the last ([#138](https://github.com/sitmun/sitmun/issues/138)).
- **Build**: The `docker-dev` build calls the backend on the address that serves the admin. It compiled `environment.ts`, whose `apiBaseURL` is `http://localhost:9000/backend`, so a development `front` image on another host port stayed on the waiting page. `docker-dev` now compiles `environment.docker-dev.ts`, which derives `backend` from `<base href>`. `ng serve` is unchanged. `jest/docker-dev-environment.spec.ts` checks it.
- **Services**: Reading a service's capabilities no longer shows the `backend.operation.saved` message. This covers the service form's get-metadata button (`entity.service.button.getMetadata`), loading the service layers, and adding a service to a tree. The capabilities lookup is a `POST` that saves nothing, so it sends `SUPPRESS_SUCCESS_NOTIFICATION`. A failed lookup still shows its error ([#391](https://github.com/sitmun/sitmun/issues/391)).
- **Users, roles, territories**: The two-step dialogs that add role assignments in the user, role, and territory forms list every candidate again and still reject a pair already assigned ([#386](https://github.com/sitmun/sitmun/issues/386)).
- **Services**: Registering a WMS layer that advertises several styles stores every style. `WMSCapabilitiesService.createStyle` now sets `defaultStyle` to `false`, and the first style still gets `true`. Before, only the first style had the field, so the backend rejected each other style with 400 on `defaultStyle` ([#384](https://github.com/sitmun/sitmun/issues/384)).
- **Services**: On a new service, the layers or feature types read from the service show the yellow «Capa no registrada» / «Tipo de entidad no registrado» status until they are registered, as on a saved service. The layers grid no longer receives `allNewElements`, which marked every fetched row `pendingCreation` («Pendiente crear»). Saving still creates only the rows registered with **Registrar** ([#371](https://github.com/sitmun/sitmun/issues/371)).
- **Services**: Removing rows on a service's **Capas** tab deselects them. They stayed selected, so pressing **Registrar** for another row changed the removed rows from «Pendiente borrar» to «Pendiente registrar» and saving created them as layers. `DataGridComponent.removeData` now calls `deselectAll()` after marking the rows `pendingDelete`, in every grid with a status column; grids without one keep the selection ([#430](https://github.com/sitmun/sitmun/issues/430)).
- **Services**: Undoing the only edit on a row restores the status the row had before the edit. A fetched, unregistered layer went from «Capa no registrada» to «Pendiente crear», because the undo set `pendingCreation` on every row with `newItem`. `DataGridComponent` now records the status that the first edit replaces with `pendingModify` and puts it back; an edit that did not change the status leaves it alone on undo ([#431](https://github.com/sitmun/sitmun/issues/431)).
- **More info advanced**: A parameter added on the **Parámetros** tab can be mapped to an included task under **Mapeo de parámetros** before the task is saved ([#373](https://github.com/sitmun/sitmun/issues/373)).
- **Build**: An admin build, the published `front` image included, no longer ships `assets/i18n/i18n-tree-resize-hint.spec.ts`. The Jest spec that locks the `entity.tree.image.*` wording sat in `src/assets`, which every build copies; it now lives in `src/app/components/trees/trees-form/`. Jest also ignores `<rootDir>/dist/`, so `pnpm test` after `pnpm run build` no longer runs a copied spec twice. `jest/test-layout.spec.ts` checks both ([#428](https://github.com/sitmun/sitmun/issues/428)).
- **Trees**: Opening and closing branches of a large cartography tree in the tree form no longer lags; folder and layer icons are unchanged ([#73](https://github.com/sitmun/sitmun/issues/73)).
- **i18n**: The French messages about a task group and about trees that do not fit their application were in English. The button that clears the linked task in locator and more information tasks has a translated accessible name.
- **Forms**: The dialog that adds territories, layers, tasks, trees, backgrounds, applications or roles to a form lists every one not yet added. One whose id was the id of an existing link, such as territory 8 on a task with link 8, was missing.

### Added

- **Services, layers**: A `STYLES` or `STYLE` parameter shows ⚠ in the parameter table, and the new-parameter dialog warns that it overrides the layer's style settings.
- **Services, layers**: The parameter tables show what uses each parameter, who sets it and which client values are allowed, and the new-parameter dialog edits them. A row with no use or rule shows as **Inactive**.

### Removed

- **Services**: A WMS service offers the parameter types `WMS`, `GETMAP` and `INFO` only. `OLPARAM` and `VARY` are no longer offered.

## [1.3.0] - 2026-11-12

### Added

- **First run**: While the built-in admin password is null or blank, every admin route opens on a three-step setup: welcome, database language, then that password. The selected language is the interface language when one was chosen, and otherwise the browser language. Saving a password is required and returns to login. Once the password exists, `/first-run` leaves the stepper. The interface follows the browser language, including Spanish, when no language is stored.
- **Startup**: While the server is still starting, the admin shows the same welcome card with a spinner and keeps trying, instead of an initialization error.
- **Language**: Portuguese (`pt-PT`) translations and flag ([sitmun-admin-app#485](https://github.com/sitmun/sitmun-admin-app/pull/485)).
- **SQL query tasks**: The SQL field is a CodeMirror editor with formatting, orange placeholders, and a red underline on an invalid placeholder. The parameter grid keeps a data type, Provided, and Optional, and derives Required. Test runs the saved task twice and shows the bound SQL, the numbered values, and a truncation notice. Test is off for a new task or while there are unsaved changes, and a hint asks to save first. Save does not depend on a test.
- **Templates**: The template form has an optional Title. The template list still shows the name. Duplicating a template prefixes the name and keeps the title ([sitmun-viewer-app#211](https://github.com/sitmun/sitmun-viewer-app/issues/211)).
- **Layers**: The layers list and the layer form show the linked service protocol beside the service. The value is the service type (`WMS`, `WMTS`, `WFS`, and the other stored codes) and is not saved as the cartography type ([#498](https://github.com/sitmun/sitmun-admin-app/issues/498)).
- **Layers**: Seeding feature-information fields adds geometry properties to the same parameter list as the other DescribeFeatureType attributes. A geometry row uses the same columns and editors, except its format stays `Geometry` and cannot be changed to a text, number, or date format. One geometry property is the layer geometry. Several default to the last until the administrator chooses. The options cell shows the GML type, that mark, and `preferredGeometryType` only when the GML type is generic Geometry. A specific GML type does not fill `preferredGeometryType`. Opening the form does not mark it dirty. `GEO_GEOMTYPE` is not written. The geometry-property contract is the operator's change on top of [#499](https://github.com/sitmun/sitmun-admin-app/issues/499).
- **Services / Layers**: The parameter type list follows the service protocol: WMS, GetMap, GetFeatureInfo, viewer tile settings, WFS, and OpenLayers. A stored code outside that set stays visible on the row being edited.
- **Layers**: The layer form edits fixed service parameters when the service is proxied. The tab is `LAYERS_SERVICE_PARAMETERS_FEATURE` and stays disabled while the service is not proxied ([sitmun-application-stack#90](https://github.com/sitmun/sitmun-application-stack/issues/90)).
- **Trees**: The folder metadata and dataset hints say the viewer information button appears when a description, a metadata URL, or a dataset URL is set ([sitmun-viewer-app#173](https://github.com/sitmun/sitmun-viewer-app/issues/173)).
- **Layers**: The feature-information field grid is on the cartography form without the experimental query-layer flag. The value column is the default-language label and can be translated per parameter. `N` and `P` edit fraction digits and padding. `F` chooses date or date and time, with a preview in the administrator language. A WFS DescribeFeatureType request seeds top-level element names ([sitmun-application-stack#77](https://github.com/sitmun/sitmun-application-stack/issues/77)).

### Changed

- **Language**: Portuguese includes the keys added after the `pt-PT` file landed. Every language file drops keys that no screen uses. `i18n-parity.spec.ts` requires each language file to match the English keys and to contain no empty value.
- **Layers**: Format `Geometry`, the geometry kind, and the preferred geometry type show the code-list description for the current language. A missing format code stays empty. A missing kind or preferred type shows the stored code.
- **Dependencies**: Node.js `24.22.0` (engines `^24.22.0 || ^26.0.0`), Angular `22.2.3`, and AG Grid Community `32.3.9`.

### Fixed

- **Data grid**: The filter button and the header selection checkbox have a translated accessible name in every language.
- **Layers**: A feature layer accepts one type name. A map-image layer still accepts a comma-separated list ([#157](https://github.com/sitmun/sitmun/issues/157)).
- **Layers**: A feature-service form says feature type for the members of the service, the query sentence, both scale hints, the dataset and metadata addresses, and the order hint. A map-image form still says layer ([#162](https://github.com/sitmun/sitmun/issues/162)).
- **Trees**: A folder hint says that only the first metadata link is stored, and that only the first dataset link is stored ([#162](https://github.com/sitmun/sitmun/issues/162)).
- **Trees**: The GetFeatureInfo filter is labeled as the feature-information filter, and the GetMap filter is labeled as the map filter ([#491](https://github.com/sitmun/sitmun-admin-app/issues/491)).
- **Trees**: Accepting a name or description translation on a saved node marks the form dirty and sends the node update ([#504](https://github.com/sitmun/sitmun-admin-app/issues/504)).
- **Trees**: Loading layers from a service attaches the cartography of that service when two services share a layer name ([#227](https://github.com/sitmun/sitmun-admin-app/issues/227)).
- **More Info Advanced**: A child task mapping stores the query parameter name. The option text stays the label ([#506](https://github.com/sitmun/sitmun-admin-app/issues/506)).
- **Services**: GetCapabilities trims surrounding spaces from the service URL and keeps the trimmed value on the form ([#233](https://github.com/sitmun/sitmun-admin-app/issues/233)).
- **Layers**: On a WFS cartography, the development-only styles, filters, feature-information, and legend copy says feature type. WMS copy is unchanged ([#492](https://github.com/sitmun/sitmun-admin-app/issues/492)).
- **Layers**: Loading feature properties marks a field as geometry only when the service types it as a GML geometry. A field named `geometry`, `geom`, `the_geom`, or `shape` with another type stays an ordinary field. Properties declared on parent types and in included or imported schemas are loaded, so INSPIRE `RoadLink` lists `centrelineGeometry`. When a WFS 1.1.0 description is unusable, the request is retried as WFS 2.0.0 ([#509](https://github.com/sitmun/sitmun-admin-app/issues/509)).
- **Languages**: Set as Default no longer stays disabled after open. Default-language lookups use a single `/api/` slash so Spring Security 7 accepts `findByName`.
- **Grids**: AG Grid 32 registers `CommunityFeaturesModule` so text/select cell editors mount. Date columns use the Instant-safe `datePicker` editor with `cellDataType: false` so Positions Alta/Baja edit no longer throws in `DateStringCellEditor`.
- **Tests**: Jest specs match Angular 22 realities (`ng-reflect-*` opt-in, HostListener rename, `@if (; as)` syntax, jsdom Location, FileReader under Node 24) and use a 30s default timeout.
- **Layers**: An Image feature-information field stores max width and max height in its options. The picture address stays unchanged.
- **Layers**: Image options label max width and max height. An empty value stays unset, so the viewer sizes the picture automatically.
- **Templates**: Roles and Territories assigned on the template, document-export, and map-image task forms persist after save ([#467](https://github.com/sitmun/sitmun-admin-app/issues/467)).

### Removed

- **Tooling**: SonarCloud wiring is removed. `pnpm run sonar`, `jest-sonar`, and `sonar-scanner` are gone. Coverage still writes `coverage/admin-app/lcov.info`.

## [1.2.9] - 2026-09-19

### Added

- **Auth**: Sliding `POST /api/authenticate/refresh` every 2 minutes. Resource 401s prove life with `/refresh`, not `/account` ([sitmun-backend-core#264](https://github.com/sitmun/sitmun-backend-core/issues/264)).
- **Users**: Positions tab columns are Territory, Position, Organization, Valid from / Valid until (ES Fecha de alta / Fecha de baja), Email, Type. Empty `createdDate` is “Not set”; empty `expirationDate` is Active. Header tooltips: first/last day the position is active (inclusive). `createdDate` is editable; pre-2000 dates stay visible. Inverted interval surfaces `entity.user.warning.position-inverted-interval`. Civil day follows the JVM/Compose `TZ` ([#462](https://github.com/sitmun/sitmun-admin-app/issues/462)).
- **Templates / Map image**: Task type 18 form, layer catalog, source reorder, and Plantilla Sources linking for map-image children.
- **Templates / Document export**: Task type 17 form restricted to PDF output (`downloadFormat` `pdf`).
- **Templates / TipTap**: PDF header, footer, and full-bleed region classes with validator rules.

### Security

- **Dependencies**: `npm audit --fix` (no `--force`) applied semver-compatible lockfile patches (48 → 32 advisories). Remaining Angular, TipTap, and echarts majors were not forced.
- **Templates / Preview**: Nested execute-child results render in a sandboxed iframe (`sandbox` with no allow-tokens). The main Template preview pane is still trusted HTML.

### Fixed

- **Dashboard**: Registration chart plots every day instead of capping at the last 30 points; README docker build updated to use `ENVIRONMENT=development` instead of the removed `BUILD_MODE=docker-dev`.
- **Literal translations**: Infinite grid reload no longer sticks on the loading spinner. Stale or destroyed AG Grid `getRows` now call `failCallback` so a replacement datasource can load.
- **Layers**: Relation tabs (Territories, Permissions, Trees, and experimental grids) load on tab select instead of all at form open. `saveAll` skips unvisited grids so Details-only save does not wait 5s ([sitmun-application-stack#41](https://github.com/sitmun/sitmun-application-stack/issues/41)).
- **Users**: Positions tab for built-in `admin` is shown only when leftover rows exist, and then as delete-only ([#456](https://github.com/sitmun/sitmun-admin-app/issues/456)). Hidden for `public`.
- **Templates / TipTap**: Attribute mustaches (`src`/`href`/`alt`/… ) stay literal attributes; chips apply only to HTML text. Source-aware protect is idempotent, chips `else if`, and T-wrap restores chips to raw mustaches before storing `<t>` payloads.
- **Templates / TipTap**: After intentional visual edits, authored `div` blocks, bare table cells (no injected `colgroup`/`min-width`), and links without `target`/`rel` keep their shape; toolbar-created links still get `target="_blank"` and `rel="noopener noreferrer"`.
- **Templates / TipTap**: Split editor+preview workspace fills available viewport height (was fixed ~428px; preview-only already did).
- **Templates / TipTap**: HTML comments survive visual round-trip via marker nodes (TipTap drops real `<!--…-->` on parse).
- **Templates / TipTap**: Unclosed or almost-closed HTML comments (`<!--` without a literal `-->`) no longer delete later markup on HTML↔visual switch; the comment is healed to `<!--…-->` and following tags stay siblings.
- **Templates / Preview**: Navigable links in the preview pane open in a new tab (`noopener`) so the admin SPA is not replaced.
- **Templates / Sources**: Memoize `rootParameterDefaults` (stable identity across CD) and prefer live Parameters grid rows for Sources prefill + Template preview `$…` context.
- **Templates / TipTap**: Mustache `img`/`iframe` `src` shows a binding placeholder in visual mode (no relative URL load); selection toolbar inspects/edits `src`/`alt`/`title`; serialize keeps literal attributes.
- **Templates**: `replaceReferenceAliasInHtml` renames single-quoted `data-sitmun-each` as well as double-quoted.
- **Tests**: Filter expected Jest `console.error` noise (`Code list … not initialized`, `NG0304`); TipTap-split triple-mustache normalize fixture.
- **Tests**: Entity form specs import standalone `EntityFormAlertsComponent` so NG0303 unknown-property errors are not emitted. `dialog-form` uses `configureLoggerForTests`.
- **Query tasks**: `configureForm` no-ops when scope is unset instead of logging an unknown type.

### Changed

- **CI / Dependabot**: npm updates target `dev` weekly. Angular, TipTap, and echarts majors are ignored; Angular and TipTap minors/patches are grouped into one PR each.
- **Services / Capabilities**: Fetch details/layers POST `helpers/capabilities` JSON (`url`, `type`, optional overlay credentials). Backend builds GetCapabilities (keeps `?map=`). Authentication other than None forces proxied on ([sitmun-backend-core#260](https://github.com/sitmun/sitmun-backend-core/issues/260)).
- **Tests**: `npm test` no longer collects coverage; `npm run test:coverage` writes `coverage/admin-app/lcov.info` and `reports/ut_report.xml` for Sonar. Jest stubs AG Grid, echarts, and the Material barrels so form specs do not compile the real libraries or unused Material modules.
- **Templates / Preview**: Preview language selector stays in the Template preview pane only; Sources Execute inherits that language (no Sources language UI).

## [1.2.8] - 2026-07-30

### Added

- **Layers**: The feature-information field grid is on the cartography form without the experimental query-layer flag. The value column is the default-language label and can be translated per parameter. `N` and `P` edit fraction digits and padding. `F` chooses date or date and time, with a preview in the administrator language. A WFS DescribeFeatureType request seeds top-level element names ([sitmun-application-stack#77](https://github.com/sitmun/sitmun-application-stack/issues/77)).
- **Templates**: Form tabs Details / Template / Sources with preview toggle and resizable sash; insert-from-Sources focuses Template.
- **Templates**: Bound-table **R** chip and table-only Reference rebind (orphan aliases stay visible); inline `{{…}}` code chips in the visual editor.

- **Templates** / **More Info Advanced**: TipTap HTML editor, ADMIN preview, linked-child execute-child dry-run (coords not required); typeId 16 MIA task configuration UI (runtime map render remains in the viewer).
- **Literal translations**: Admin CRUD, CSV import/export, and completion indicators.
- **Task types**: List and title-only form (`/taskType`, `/taskType/:id/taskTypeForm`) with side-menu entry (duplicate hidden); i18n strings in all five locales.
- **Languages** / **Language chrome**: `enabled`/`order` on language form/list (disabled excluded from menus/dialogs; default language cannot be disabled); toolbar/login show closed BCP-47 ISO and open API endonyms; UI language from `localStorage.lang` → `language.default` → static; guarded set-default workflow with missing-translation preview; `language.default` protected in configuration parameters.
- **Trees** / **Application trees**: `loadData` and `queryableActive` cartography toggles with admin-tree badges; application↔tree links via `/api/application-trees` with editable `order` ([sitmun-viewer-app#45](https://github.com/sitmun/sitmun-viewer-app/issues/45)).
- **Application**: Optional responsible institution, eligible PoC selector (built-in/blocked excluded), list warning indicator, and user-form impact warnings ([#316](https://github.com/sitmun/sitmun-admin-app/issues/316)).
- **Tests**: Jest coverage for WMS metadata parsing, service-form translation prefill, auth/session validation, admin guard feedback, HAL credentials, dialog/grid/URL/relation-selector regressions.

### Changed

- **Templates**: Preview does not post `appId`/`terId` (user-only coords; known APP_*/TERR_* render as bare names when unresolved); styles `.sitmun-template-error` / `.sitmun-template-known`; sash past max width closes Preview; sash past min width hides the editor (restore via left sash or toolbar).
- **Literal translations** / **Templates**: Language selectors and template preview use enabled languages only (template form refreshes languages on load); CSV import may still target/use disabled languages.
- **Templates**: `<t>` dictionary enrollment happens on backend Task save (no client ensure-after-save); TipTap nested inner HTML is the exact dictionary key.
- **Templates**: Split sash matches tree-editor resize (mat-card panes, flex width %, DOM drag outside Angular CD so TipTap does not reflow every pixel, persisted width).
- **Templates**: Preview show/hide moved into the editor toolbar (and close on the preview pane); external Editor/Split/Preview layout chips removed.
- **Templates**: Material Visual/HTML toggles, denser icon toolbar (format/table actions via `mat-icon-button` + tooltips), mat-select font/reference controls, and flatter workspace chrome (no nested Editor card).
- **Templates**: Visual/HTML/Preview sit in the main toolbar band (Preview independent of editor mode); preview pane starts closed.
- **Templates**: Format HTML and hide-preview are icon buttons; Render stays a labeled primary action.
- **Templates**: System variables (`{{#APP_NAME}}`) use amber inline chips, distinct from purple `#each` blocks and gray expression chips.
- **Templates**: Visual editor re-chips raw `{{…}}` on load/update (no longer requires HTML→Visual round-trip).
- **Templates**: Toolbar rows share a 36px control height (compact selects/inputs instead of tall outline fields).

- **Literal translations** / **Forms** / **Query tasks**: CSV import surfaces `literal_too_long` / `translation_too_long` over 4000 chars; remove unreachable character-limit warning icons; query-task save blocked when `#{param}` placeholders are undeclared.
- **Trees** / **Task types**: `visible`/`active` semantics aligned with backend; radio folder toggle limited to cartography trees; relation grids and tree-node pickers show localized `typeTitle` and request `lang`.
- **Connections**: Field hints, Tasks tab intro/quick search, and raised primary JDBC test button aligned with service/layer patterns.
- **Data grid**: `app-relation-grid` wrapper with capability flags and dirty tracking rolled out across admin form relation grids; auto discard/undo/redo when grids own pending changes; direct `app-data-grid` remains for entity lists, pickers, and the wrapper delegate.
- **Layers** / **Dialogs**: Relation-tab column widths tuned; template modals use shared `formDialogs` width (640px); picker modals hide export and size from column `minWidth`.
- **Auth** / **HAL**: Credentialed `authGuard` identity reload with admin-rights warning; coalesced `AuthExpiredInterceptor` `/api/account` probe after 401; Observable logout waits for cookie removal; HAL `Resource`/`AccountService` send `withCredentials: true`.

### Fixed

- **Templates**: TipTap preserves `data-sitmun-each` on query tables so Preview still expands rows after visual edits ([#441](https://github.com/sitmun/sitmun-admin-app/issues/441)).
- **Templates** / **i18n**: Forms and lists no longer throw `null.localeCompare` after `language.default` change; shared `compareNullableString` for sorts ([#440](https://github.com/sitmun/sitmun-admin-app/issues/440)).
- **i18n**: `BaseFormComponent` / tree-nodes / Literal translations read live `config.defaultLang` (no stale construction snapshot after Set-as-default).
- **Templates** / **i18n**: Sources copy buttons use `common.copy` (added in all locales); nested Plantilla cards label by task type so empty scope no longer shows `entity.task.query.scope.`.
- **Templates** / **MIA**: Duplicate prefix uses `common.copyPrefix` (was bare `copy_`).
- **Templates**: Nested Sources cards prefill Parameter fields from the open Plantilla’s saved defaults (parent overrides child task defaults unless the nested field is edited).

- **Layers**: Feature Information character-count hint no longer throws when `CharacterCountPipe` probes validators beside the string-assuming queryable-layers CSV validator; `parseLayerList` tolerates non-string probe values; apply `characterCount:500` on queryable layers.
- **Forms**: Restored modified-field highlight and translate-icon `(keydown)`; `CanDeactivateGuard` unsaved-changes ([#374](https://github.com/sitmun/sitmun-admin-app/issues/374)); route-id reload and save toolbar gated on loaded data; duplicate Save without extra edit ([#384](https://github.com/sitmun/sitmun-admin-app/issues/384)); plain-text URL/relation selects with `open_in_new` suffix ([#376](https://github.com/sitmun/sitmun-admin-app/issues/376)).
- **Trees**: Field-config booleans and Label default Extra info across dialog close ([#432](https://github.com/sitmun/sitmun-admin-app/issues/432)); radio/`loadByDefault` persistence and child validation; Applications/Roles relation grids link names (no id column).
- **Languages**: Translation dialog Accept gated on real edits; chrome menus refresh via `languagesToUse$`; list columns endonym / UI-locale name / Active / Order; endonym rows persist in `STM_TRANSLATION` for `Language.name`.
- **Services** / **Connections** / **Configuration Parameters**: Multilingual WMS Title/Abstract prefill into translation rows ([#46](https://github.com/sitmun/sitmun-application-stack/issues/46)); proxy+auth card with credentials disabled until proxy enabled; saved connection `GET …/test` without re-password ([#424](https://github.com/sitmun/sitmun-admin-app/issues/424)); proxy save shows normalization/default warnings ([#431](https://github.com/sitmun/sitmun-admin-app/issues/431)).
- **Layers** / **Territory** / **Background layers** / **Layers permits**: CSV mapping for `layers`/`queryableLayers`/`selectableLayers`; style dialog legend nesting; Trees tab keeps selection checkbox; Cartography/Permissions/Tasks dual navigation; Image URL open action; Type select keeps out-of-filter values.
- **Application** / **Task groups** / **Data grid** / **Dialogs** / **Navigation**: Parameters updater binds service update/delete; backgrounds order persists via HAL resources ([#428](https://github.com/sitmun/sitmun-admin-app/issues/428)); task-group add/remove persistence; `autoSizeStrategy`/status-dot fixes; dialog Add waits for validation; connection/task deep links corrected.
- **Auth** / **Messages** / **UX**: Backend URL matching hardened; `/api/account` 401 treated as anonymous; 401 toasts skipped for auth-expired flow; forbidden responses keep session with one notification; primary boolean accents; experimental tab icons `aria-hidden`.

### Removed

- **Auth** / **User**: Unused authority directives and `Principal` helpers; built-in `public`/`admin` forms no longer show the applications-as-point-of-contact tab ([#316](https://github.com/sitmun/sitmun-admin-app/issues/316)).

### Security

- **Templates**: ADMIN preview uses trusted HTML (`bypassSecurityTrustHtml`); editor validator is not a sanitizer — persisted HTML must be sanitized at viewer render ([#162](https://github.com/sitmun/sitmun-viewer-app/issues/162) / DOMPurify).
- **Auth** / **Forms**: Login via `POST /api/authenticate/admin` for `admin_access_token`; `AuthInterceptor` sends `X-SITMUN-Client: admin`; service, task-query, and connection password inputs use `type="password"` (BUG-033).

## [1.2.7] - 2026-06-05

### Added

- **Trees**: improved authoring UX with image validation (PNG/JPEG, 2 MB), duplicate-name save checks, node cartography/task linkage, hidden-in-viewer indicators, and unsaved-changes confirmation.
- **Trees**: introduced shared `TreeRulesService` for tree-type node behavior and validation rules.
- **User management**: richer user form guidance and validation UX (hints, counters, tab lead text, compact warnings with tab indicators) plus new read-only “Applications (point of contact)” tab and extended user-list columns.
- **User form relations**: manual territory picker for positions, relation-grid layout improvements, and i18n support for role/position warnings and tab guidance across all locales.
- **i18n**: completed missing keys for user hints/warnings and tab lead messages in ca/en/es/fr/oc-aranes; updated application creator hint wording for email-only publication.
- **Form alerts**: added shared `app-entity-form-alerts` + `FormFieldLabelResolver` for in-form validation/warning display; added compact warnings-panel mode and supporting global styles.
- **Data grid**: added dedicated clientSide/infinite column-layout paths, fixed-width selection checkbox column, and centered checkbox cell styling.

### Changed

- **Trees**: save trigger routed through `onTreeSaveRequested`; batch-delete tests and tree-form test helpers were extracted.
- **Entity forms**: required-field feedback and cross-tab warnings moved to `app-entity-form-alerts`; toolbar simplified to title/save/back.
- **Application form**: backend warnings and touristic tree rules now surface in alerts card; private-app/public-user warning shows on Roles tab.
- **User form**: alerts card moved above tabs, invalid-state indicators added, and toolbar/form internals simplified (`itemName`, `isNewOrDuplicated`, dead code removal, readonly table definitions).
- **Territory form**: `defaultZoomLevel` is now a standard extent-adjacent field and extent hints reflect runtime zoom behavior.
- **Data grid**: status column sizing/filter behavior tightened; Roles tab territorial-role column renamed with editable boolean renderer and clearer propagation context.
- **i18n**: position-warning semantics aligned with backend (`name`/`organization` required), blocked-user hint wording refined, and locale string corrections applied (including ca/es date labels).
- **Tests/tooling**: deprecated Angular test modules replaced with provider-based setup; `APP_INITIALIZER` moved to `provideAppInitializer`; TypeScript/ESLint/Node type tooling updated.
- **Build**: dev bundle budgets raised to 20 MB / 24 MB.

### Removed

- `FormValidationBannerComponent` (`app-form-validation-banner`) and toolbar validation/custom-warning inputs were removed from admin form toolbars and `sitmun-frontend-gui` exports.
- Feature flag `TERRITORY_FOCAL_POINT_FEATURE` and related `featureFlags.territoryFocalPoint.description` i18n keys.
- Territory form: separate `entity.territory.hint.defaultZoomLevel` field hint (covered by extent hint).

### Fixed

- Data grid: undo/redo handling fixed (counter timing, `source: 'undo'|'redo'`, boolean handling, checkbox stack behavior).
- Grid/list Jest expectations; `tsconfig.app.json` excludes test-only paths.

## [1.2.6] - 2026-05-08

### Added

- Functional route guard (`authGuard`, `CanActivateFn`) on the authenticated layout so access to the shell waits on a resolved identity from `Principal`.
- `LoginService` for credential login (`firstValueFrom` + `Principal.identity`), OIDC initiation (`initOidcLogin` with `client_type=admin`), `getEnabledAuthMethods`, and coordinated logout shared by the login page, toolbar, `AppComponent`, and `AuthExpiredInterceptor`.
- Jest coverage for `CallbackComponent` and expanded specs around login/auth where they ship with this change.

### Changed

- ngx-translate keys `callback.processing` and `callback.redirect` added across ca, en, es, fr, and oc-aranes for the post-OIDC callback screen.
- HttpClient cookie sessions: `AuthInterceptor` clones requests with `withCredentials: true`; `AuthService` authenticate and logout use `observe: 'response'` with the same flag.
- `AuthExpiredInterceptor` clears authentication through `LoginService` on 401/403 outside `authenticate` and the login route, with a redirect guard to avoid repeated navigation loops.
- `CallbackComponent` implemented as a standalone component (`TranslateModule` imports); after the OIDC redirect it navigates to the dashboard when identity exists, otherwise shows localized error feedback via `NotificationService`.
- GitHub Actions CI uses Node.js 20.19 (aligned with `package.json` engines and `.nvmrc`), runs ESLint before unit tests, and builds with the `production` Angular configuration and `/admin-app/` base href (the previous `testdeployment` profile is not defined in `angular.json`).
- `.npmrc` sets `legacy-peer-deps=true` so `npm ci` stays reproducible on npm 10 while the lockfile carries compatible-but-strict peer skew across `@angular/*` patch lines.

### Fixed

- ESLint `import/order` in `tree-node.service.spec.ts` and an unused spy binding in `data-tree.component.spec.ts` so `ng lint` passes in CI.
- Tree duplication: Save stays consistent when switching tabs (`canSave` matches `canSaveEntity`); Save is not enabled solely because the form is a duplicate—it follows real edits (form, grids, translations, or tree node pending changes). Saving from any tab still persists header and structure together (sitmun-admin-app#392).
- Task forms: align parameter modals and fix duplicate columns in task-edit grid.

## [1.2.5] - 2026-03-11

### Added

- Missing translations tracker dev tool with sidebar UI for identifying untranslated keys during development.
- Comprehensive test coverage for TreeNodeService achieving 100% statements, branches, functions, and lines coverage.
- Extensive test coverage improvements for TreesFormComponent and DataTreeComponent.
- Test suites for TreeNodeService covering all CRUD operations, relation management (tree, cartography, task, parent), and error handling scenarios.

### Changed

- Standardized form validation labels to use consistent `entity.*` i18n keys across all entity forms.
- Reorganized and completed all locale files (ca, en, es, fr, oc-aranes) with alphabetically sorted keys.
- **DataTreeComponent modernization**: Replaced deprecated Angular Material Tree APIs with modern `childrenAccessor` pattern, improving performance and maintainability.
- TreesFormComponent enhanced with tree type change warning dialog when existing nodes may be incompatible.
- TreeNodesComponent updated to work with modernized DataTreeComponent API and emit proper tree node updates.
- Type safety improvements throughout tree management components with proper TypeScript interfaces.
- Tree Structure tab content now loads lazily and tree rendering waits for codelist initialization to avoid early heavy work on form open.
- Tree/data-tree rendering callbacks were stabilized and node type/view mode label resolution now uses caches to reduce change detection churn.
- Tree node unit tests now rebuild codelist caches after injecting mocked codelists to match runtime behavior.

### Fixed

- Shortened Catalan label for permission groups to "Permisos a capes".
- Removed `[DEV]` prefix from trigger test error label in all locales.
- DataTreeComponent subscription cleanup using `takeUntilDestroyed` to prevent memory leaks.
- Tree expansion state persistence when filtering and reordering nodes.
- Restored tree save-constraint explanation banner in the toolbar by wiring `treeValidationWarningMessage` into `app-form-toolbar`.
- Resolved tree form unresponsiveness when opening existing trees and when entering the Tree Structure tab.
- Updated problem-detail translation-key tests to use the `backend.error.*` namespace.
- Removed temporary debugging instrumentation introduced during freeze/root-cause investigation.

### Removed

- Unused frontend-gui locale files (`src/app/frontend-gui/src/assets/i18n`).

## [1.2.4] - 2026-03-04

### Added

- Detailed validation error messages in notifications: show field-level errors from RFC 9457 `errors` array, i18n for `messageCode` (e.g. `validation.NotBlank`, `validation.BoundingBox`), multi-line display in notification component.
- Tree view mode handling with icons and labels for different view modes in tree nodes component.
- Task properties regression tests to prevent model drift.

### Changed

- Node.js requirement updated to `>=20.19.0` (engines).
- Angular framework upgraded to version 19 (^19.2.x) with latest features and performance improvements.
- Tree node type unification: consolidated `treenode.folder.type` and `treenode.leaf.type` into unified `treenode.node.type` for consistent node handling across the application.
- Task properties made opaque to improve encapsulation and type safety.

### Fixed

- Save failure: show a single error notification (interceptor only) and skip post-save logic; log error in component catch instead of calling ErrorHandlerService to avoid duplicate snackbar.
- Development API URL set to `http://localhost:9000/backend` so `ng serve` uses the Nginx proxy path and CORS works correctly.
- Tree duplication: await recursive node updates so child nodes complete before navigation; strip `_links` on duplicated nodes for clean create path (fixes #359).
- Tree node type handling and mapping dialog state stabilization.
- Aranés flag SVG metadata removed to fix language selector label display on login screen (fixes #360).

## [1.2.3] - 2026-02-26

### Added

- More Information task support for API/SQL/URL scopes in task configuration.
- API key input support for More Information API integrations.
- Additional form hints and i18n entries for URL and SQL parameterized More Information tasks.
- Test coverage for More Information task workflows.

### Changed

- More Information model/field mapping updated to use `type` semantics instead of previous `scope` naming.
- More Information form workflow and field behavior refined for cleaner payloads and easier cartography selection.

### Removed

- Redundant More Information parameter fields (`key`, `name`, `type`) from task configuration values.

## [1.2.2] - 2026-02-16

### Added

- System configuration menu for admin users.
- Tree type constraints enforcement for node type selection and validation.

## [1.2.1] - 2026-02-06

### Added

- OIDC authentication support with dynamically configured providers ([c4cfdb5](https://github.com/sitmun/sitmun-admin-app/commit/c4cfdb5ee))
- Callback component to handle backend redirection and JWT storage ([c4cfdb5](https://github.com/sitmun/sitmun-admin-app/commit/c4cfdb5ee))
- Cookie-based JWT transport using ngx-cookie-service for future HttpOnly cookie support ([c4cfdb5](https://github.com/sitmun/sitmun-admin-app/commit/c4cfdb5ee))
- OIDC provider buttons dynamically rendered below separator in login form ([c4cfdb5](https://github.com/sitmun/sitmun-admin-app/commit/c4cfdb5ee))
- Translation strings for OIDC authentication flows ([c4cfdb5](https://github.com/sitmun/sitmun-admin-app/commit/c4cfdb5ee))
- Callback component tests ([4d30914](https://github.com/sitmun/sitmun-admin-app/commit/4d309140))

### Changed

- Refactored auth constants for better organization ([dfd0ff3](https://github.com/sitmun/sitmun-admin-app/commit/dfd0ff3b))
- Updated to Material spinner component ([dfd0ff3](https://github.com/sitmun/sitmun-admin-app/commit/dfd0ff3b))
- Enhanced authentication test coverage ([dfd0ff3](https://github.com/sitmun/sitmun-admin-app/commit/dfd0ff3b))

## [1.2.0] - 2026-01-27

### Added

- New tree node view mode
- Help tooltips in node mapping and task edit attributes forms

### Fixed

- Numeric layer names handling in WMS capabilities processing
- Translation infrastructure with defensive programming and null checks
- Role form save payload to include form values via createObject
- Field rename from spatialSelectionConnectionId to spatialSelectionServiceId in layers form

## [1.1.1] - 2025-08-28

### Added

- Application header parameter configuration with customizable left and right sections
- Header display controls for SITMUN logo, application switcher, home menu, language selector, profile and logout buttons
- Enhanced task selection functionality on tree nodes with improved validation
- Application privacy controls through `appPrivate` property configuration

### Changed

- Modernized territory form component with BaseFormComponent pattern for consistency
- Enhanced tree node task selection with better validation and error messaging
- Improved warnings panel component with expandable interface and badge notifications

### Fixed

- Angular compiler strict template compliance issues across multiple components
- Background maps filtering in layers-permits grid to prevent display conflicts
- Error handling with localized messages for initialization and service capabilities
- Fallback message translation handling for better internationalization
- Application form initialization to ensure `isUnavailable` property is properly set
- Route-driven authentication layout with simplified auth flow
- Core/HAL module with dropped Node polyfills and modernized RxJS error handling

## [1.1.0] - 2025-08-03

### Added

- Warnings panel to surface user validation issues from backend
- Application privacy controls with `appPrivate` property
- Feature flag system with directive, pipe, component, and service
- Task edit management components for enhanced task administration
- User info component to toolbar for better user experience
- Email field to user form with validation
- Description field to territory form and model
- Search and replace functionality to data grid
- Roles management tab to trees form
- Tree node mapping fields and namespaces for XML
- Router link renderer for improved data grid functionality
- Application dashboard field
- Creator field and maintenance information to application form
- Character counter and validation to various forms
- Comprehensive logging facilities and URI template support
- Docker support for development environment

### Changed

- Migrated multiple components to `BaseFormComponent` pattern for consistency
- Modernized territory form component with `BaseFormComponent` pattern
- Migrated from TSLint to ESLint for better code quality
- Replaced Karma with Jest testing framework
- Enhanced error handling with localized messages
- Improved database connection validation
- Standardized side menu structure and translation handling
- Migrated from frontend-core to domain module architecture for better organization
- Reorganized HAL module as part of core with functional structure
- Modernized component architecture with base component patterns
- Updated RxJS from v6.6.0 to v7.8.1 for Angular 16 compatibility

### Fixed

- Route-driven authentication layout and simplified auth flow
- Angular compiler strict template compliance issues
- Background maps filtering in layers-permits grid
- Error handling and fallback message translation
- 403 errors now properly redirect to login page
- Logout functionality issues and prevented API request loops
- TypeScript compilation errors for Angular 16 compatibility
- Deprecated AG Grid and Angular form APIs
- Empty SCSS files and restored variables.scss
- Multiple territories assignment to multiple roles
- Task form validation and UI improvements
- Layer permissions and roles components
- AG Grid autoresize functionality
- Dashboard component issues
- Login functionality restoration

### Removed

- Node polyfills from core/hal module
- Syncfusion dependencies
- Protractor testing framework
- Unused save methods from domain services
- Redundant translations and improved structure

## [1.0.0] - 2024-11-12

### Added

- Initial stable release of SITMUN Admin Application
- Comprehensive user management interface
- Territory and application administration
- Cartography and service management
- Task management system with multiple task types (basic, query, edit)
- Tree and node management
- Background layers administration
- Role-based access control interface
- Connection management for database connections
- Multilingual support (Catalan, English, Spanish, French, Occitan)
- Responsive design with modern UI components
- Form validation and error handling
- Data grid functionality with AG Grid
- Authentication and authorization system
- REST API integration with HAL+JSON
- Comprehensive test suite with Karma and Jasmine

### Changed

- Implemented proper dependency management
- Enhanced code quality and maintainability

### Fixed

- Various bug fixes and improvements from development phase

[Unreleased]: https://github.com/sitmun/sitmun/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/sitmun/sitmun/compare/legacy/sitmun-admin-app/sitmun-admin-app/1.2.9...v1.3.0
[1.2.9]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.8...sitmun-admin-app/1.2.9
[1.2.8]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.7...sitmun-admin-app/1.2.8
[1.2.7]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.6...sitmun-admin-app/1.2.7
[1.2.6]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.5...sitmun-admin-app/1.2.6
[1.2.5]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.4...sitmun-admin-app/1.2.5
[1.2.4]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.3...sitmun-admin-app/1.2.4
[1.2.3]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.2...sitmun-admin-app/1.2.3
[1.2.2]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.1...sitmun-admin-app/1.2.2
[1.2.1]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.2.0...sitmun-admin-app/1.2.1
[1.2.0]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.1.1...sitmun-admin-app/1.2.0
[1.1.1]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.1.0...sitmun-admin-app/1.1.1
[1.1.0]: https://github.com/sitmun/sitmun-admin-app/compare/sitmun-admin-app/1.0.0...sitmun-admin-app/1.1.0
[1.0.0]: https://github.com/sitmun/sitmun-admin-app/releases/tag/sitmun-admin-app/1.0.0
