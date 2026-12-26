# SITMUN root end-to-end tests

Browser E2E against backend-core. The default database is in-memory H2. No Docker Compose.

## Coverage

Every suite binds the ports in [Owned ports](#owned-ports). Run one suite at a time per checkout. Two checkouts can run suites at once when each sets its own `SITMUN_E2E_PORT_OFFSET`.

One row per behavior. The spec holds the assertions; this table says what each suite covers and where. Add a row for a new case rather than lengthening an existing one.

### Admin (`pnpm run e2e`)

Specs under `e2e/admin/`. Project `login` runs `login`, `login-limit`, `provider-login-refused` and `language-chrome`; `admin-forms` runs everything under `forms/`. Starts backend, admin, the WMS stub and the WMTS stub.

| Spec | Covers | Issues |
|---|---|---|
| `login.spec.ts` | Login reaches `/#/dashboard`; session refresh keeps an operator with no positions signed in | [sitmun-backend-core#264](https://github.com/sitmun/sitmun-backend-core/issues/264) |
| `login-limit.spec.ts` | A login refused by the attempt limit shows the limit message, not the wrong-password one. Attaches `admin-login-limit` | [#642](https://github.com/sitmun/sitmun/issues/642) |
| `provider-login-refused.spec.ts` | The page an external provider returns to, opened with no session, says that the account cannot enter SITMUN, not that the password is wrong. No provider runs. Attaches `admin-provider-login-refused` | |
| `language-chrome.spec.ts` | Login language follows the browser, then `language.default`; the menu shows endonyms | |
| `forms/startup-slow-status.spec.ts` | A setup status that answers after the waiting page keeps the requested route. Attaches `slow-startup-route` | [#575](https://github.com/sitmun/sitmun/issues/575) |
| `forms/role-form.spec.ts` | Role **Details**: validation, create, edit, reload. A role linked over the API to a seeded permission and tree lists each in the read-only **Permissions** and **Trees** tabs, linked to its own form, with no add or remove button. Other relation tabs not exercised. Attaches `role-tabs-before`, `role-permissions-after` and `role-trees-after` | [#581](https://github.com/sitmun/sitmun/issues/581) |
| `forms/user-form.spec.ts` | User **Details**: validation, create, edit, reload. **Roles per Territory** add dialog lists the right roles; the grid shows each territory's type, also on a newly added row (attaches `-before`/`-after` screenshots), and sorts and filters by it (attaches `-filter`) | [#386](https://github.com/sitmun/sitmun/issues/386), [#625](https://github.com/sitmun/sitmun/issues/625) |
| `forms/user-positions.spec.ts` | User **Positions**: column order, empty dates, Alta/Baja edits, tooltip, hidden for `public`, opens in under 3 s | [sitmun-admin-app#462](https://github.com/sitmun/sitmun-admin-app/issues/462) |
| `forms/user-positions-review.spec.ts` | Records a review video of editing Alta then Baja | |
| `forms/territory-form.spec.ts` | Territory **Details**: validation, create with type, edit, reload. Relation tabs not exercised | |
| `forms/field-limits.spec.ts` | Application name and user email follow the dictionary column lengths | |
| `forms/tree-svg-image.spec.ts` | Tree and touristic node SVG images persist without raster scaling | [sitmun-admin-app#330](https://github.com/sitmun/sitmun-admin-app/issues/330) |
| `forms/tree-load-from-service.spec.ts` | **Load from service** lists the services, and the layer nodes it adds are saved with their layer. Attaches `tree-loaded-from-service` | |
| `forms/layers-form.spec.ts` | Layer **Details**: validation, create, reload. Relation tabs load only when selected | [sitmun-application-stack#41](https://github.com/sitmun/sitmun-application-stack/issues/41) |
| `forms/layer-names-capabilities.spec.ts` | Layer **Details** warns about layer names the WMS capabilities do not publish, and the warning clears when they are fixed | [#569](https://github.com/sitmun/sitmun/issues/569) |
| `forms/layers-list-delete.spec.ts` | Deleting a layer from the grid removes it (204, then 404) | |
| `forms/data-grid-column-width.spec.ts` | The columns of a relation table with no widths of its own (a task's Roles) fill the table; attaches a screenshot of the table | |
- Add dialogs of relation tables: task 20 lists `Municipio B` and application 10001 lists the tree `Turistico`, whose ids match link ids; attaches a screenshot of each dialog (`e2e/admin/forms/relation-picker-ids.spec.ts`, project `admin-forms`)
| `forms/data-grid-selection.spec.ts` | Shared data grid selection: first-column checkboxes, row click does not select, delete follows the selection, no checkbox for built-in users or `language.default`, header select-all in relation dialogs, relation-grid CSV export headers | [#159](https://github.com/sitmun/sitmun/issues/159) |
| `forms/layer-style-in-use.spec.ts` | Deleting a style a tree node uses from the layer **Styles** tab answers 422, keeps the style, and the error names the style and **Tree nodes**; attaches a screenshot of it | [#502](https://github.com/sitmun/sitmun/issues/502) |
| `forms/duplicate-child-rows.spec.ts` | Duplicating an application, layer, role, user or territory over the UI gives the copy new parameters, filters, styles, service parameters, users per territory, permissions or positions equal to the original's, with new ids; the original keeps its rows. A layer is saved both with its tabs opened and with none opened. Attaches `<collection>-original-after-duplicate`, the original's first relation grid after the copy is saved | [#691](https://github.com/sitmun/sitmun/issues/691) |
| `forms/layer-feature-type-schema.spec.ts` | **Load properties from the service** reads a WFS schema without an `xsd:` prefix | [#419](https://github.com/sitmun/sitmun/issues/419) |
| `forms/layer-field-settings.spec.ts` | **Feature information** has **Name**, **Label**, **Show**, **Edit**, **Format**, **Format options** and **Order** in that order and the feature type's namespace; one note per option says what the proxy does with it (screenshot `layer-field-settings-notes`); ticking **Edit** saves `{show, edit}`; ticking **Edit** on a hidden field ticks **Show**, and unticking **Show** unticks **Edit**, saving no options. Attaches `layer-field-settings-before`/`-after` | |
| `forms/cartography-list.spec.ts` | `GET /api/cartographies?size=10000` answers 200 (MIA cartography autocomplete) | |
| `forms/service-type-options.spec.ts` | The service type list offers only WMS, WFS and WMTS | [sitmun-application-stack#101](https://github.com/sitmun/sitmun-application-stack/issues/101) |
| `forms/service-access-check.spec.ts` | The service access check shows each status with its observer and time | |
| `forms/service-capabilities-mapserver.spec.ts` | **Get Metadata** on a MapServer URL with `?map=`; a service that announces 8,000 coordinate systems can be saved (attaches `service-many-crs`) | [#391](https://github.com/sitmun/sitmun/issues/391) |
| `forms/service-capabilities-wfs.spec.ts` | **Get Metadata** and **Feature types** for a WFS service | [#382](https://github.com/sitmun/sitmun/issues/382) |
| `forms/service-capabilities-wmts.spec.ts` | **Get Metadata** for a WMTS service by KVP and by the RESTful `1.0.0/WMTSCapabilities.xml`; registering a WMTS layer stores its styles, with the `isDefault` one as default. Attaches screenshots of the form, the **Layers** tab and the layer **Styles** tab | [#553](https://github.com/sitmun/sitmun/issues/553) |
| `forms/service-layer-styles.spec.ts` | A layer registered from the Layers tab keeps all its styles | [#384](https://github.com/sitmun/sitmun/issues/384) |
| `forms/tree-node-style.spec.ts` | A tree node's **Style** field lists its layer's styles and shows the stored one; the tree form names a node whose style its layer no longer has | [#502](https://github.com/sitmun/sitmun/issues/502) |
| `forms/service-layer-styles.spec.ts` | Leaving the service form while its save finishes opens the next page with no unsaved-changes prompt | |
| `forms/service-new-layer-status.spec.ts` | On a new service, only registered layers are created; edits and removals of unregistered rows are not saved | [#371](https://github.com/sitmun/sitmun/issues/371), [#430](https://github.com/sitmun/sitmun/issues/430), [#431](https://github.com/sitmun/sitmun/issues/431) |
| `forms/task-type-filter.spec.ts` | **Tarea → Localizador** lists only locator tasks | [#372](https://github.com/sitmun/sitmun/issues/372) |
| `forms/task-title.spec.ts` | Every task form but the template one has a translatable **Display title**; a basic task saves it. Attaches `task-title-before`/`-after` screenshots | [#624](https://github.com/sitmun/sitmun/issues/624) |
| `forms/task-query-rules.spec.ts` | SQL query task save rules: placeholders, parameters, `MUN_INES`, `WITH`, reserved names | |
| `forms/task-query-test.spec.ts` | SQL query task **Probar** and **Formatear**: save-first state, bound values, paging, errors | |
| `forms/task-query-test-api.spec.ts` | SQL query test API: binding, saved command only, admin only, truncation | |
| `forms/mia-form.spec.ts` | More Info Advanced **Details**, parameters, child mapping, and render | |
| `forms/task-basic-ui-schema.spec.ts` | Basic task on `sitna.printMap`: fields generated from `TUI_SCHEMA`, **Not sent to the viewer** list blocking Save, rows saved in 1.3.0 format; `sitna.scaleBar` gets an **Element id** field alone; `sitna.layerCatalog` saves a boolean row from a Yes/No select and `sitna.offlineMapMaker` a checked number row; `sitna.measure` saves custom elevation settings and `sitna.WFSEdit` elevation off; `sitna.WFSEdit` offers no **Layer**; `sitna.featureInfo` saves `share` and `sitna.multiFeatureInfo` one selection mode; `sitna.threed` saves **3D basemap layer** picked from the layer search as a `layer` reference with the layer's name, and warns that the layer's service declares no projections; `sitna.threed` shows the viewer's default terrain, IGN's with its attribution, says that no fallback terrain is listed, offers an address and an attribution for **Terrain** and only QM as a fallback's type, and saves **Terrain** with its attribution, a quantized mesh in **Fallback terrains** and a scene in **Scenes** as `terrain`, `terrainFallback` and `scenes` rows, kept after a reload, and refuses a plain `http` terrain address; a `sitna.dataLoader` suggestion of a deleted service shows the stored service name and a warning, and still saves; `sitna.WFSQuery` saves elevation in downloads and offers no **Element id**; `sitna.dataLoader` **Suggested WMS services** is a table: the service search offers WMS services only and lists a proxied one apart with a warning, rows sharing a group are saved together, a dragged row is saved in its new place, and the backend refuses a WFS service; `sitna.measure` saves ordered elevation services, one at another `https` address; `sitna.overviewMap` saves **Overview map layer** picked among WMS and WMTS layers, and a deleted layer shows its stored name and a warning; `sitna.streetView` refuses a key with `&` and a size without a unit; `sitna.search` lists a `placename` row stored in 1.2 in the **Search types** table, refuses **Minimum characters** 0, stores **Off** for Streets as a boolean `false` row and keeps `placename` unchanged; read-only **Options schema** tab; a control without a schema (Attribution) keeps **Parameters**. Fixture `40_task_ui_schema_e2e.yaml`. Attaches `-before`/`-after` screenshots | |
| `forms/search-types-editor.spec.ts` | The Search tab's **Search types** table on `sitna.search` (task 24): **On** opens the dialog, which lists layers of WFS services (a proxied one with a note, not a warning), loads the chosen layer's fields from the stub's `/wfs-t` DescribeFeatureType, and stores the ticked Word, Show and Key fields, the template and the header with a layer reference; **Off** stores `false`; a custom type needs a pattern; a type stored under its 1.2 name moves to its current name on save with its other settings unchanged; a proxied layer with field settings offers only the fields marked Show; the **Check** column and the dialog's check say whether a type on a proxied layer, granted to a role of the task in a territory where the task is available, reaches the map, naming the proxy's reason (FIXED `FILTER` row, field settings, `CQL_FILTER` service row) or **Sent to the map** (a `NARROW` row), and **Change** checks it as another territory. Attaches `search-types-editor-before`, `search-types-editor-dialog`, `search-types-editor-after`, `search-types-editor-legacy` `search-types-shown-fields-before`/`-after`, and `search-type-check-before`/`-after`/`-dialog` |
| `forms/layer-permission-access.spec.ts` | A layer permission's **Roles** tab has an **Access** column; a role added with **Read** is saved as **Read and write**. Attaches `permission-access-before`/`-after` screenshots | |
| `forms/mia-unsaved-parameters.spec.ts` | An unsaved parameter row can be mapped and saves in one step | [#373](https://github.com/sitmun/sitmun/issues/373) |
| `forms/template-execute-child.spec.ts` | Plantilla preview and `execute-child` work without `appId` and `terId` | |
| `forms/template-nested-preview.spec.ts` | Nested Plantilla A→B preview, including the child's Catalan literal; a child that fails on **Render** shows an error naming it, not the raw reference. Attaches a `nested-child-failure` screenshot | [#583](https://github.com/sitmun/sitmun/issues/583) |
| `forms/template-table-each-preview.spec.ts` | `data-sitmun-each` survives a visual edit and still expands rows | [sitmun-admin-app#441](https://github.com/sitmun/sitmun-admin-app/issues/441) |
| `forms/template-attr-mustache-preview.spec.ts` | Mustaches in `src` and `href` stay literal through visual edits and preview | |
| `forms/template-task-relations.spec.ts` | Plantilla role and territory assignments persist | [sitmun-admin-app#467](https://github.com/sitmun/sitmun-admin-app/issues/467) |
| `forms/template-default-language.spec.ts` | Plantilla `<t>` enrollment and preview follow `language.default` | |
| `forms/language-default.spec.ts` | Cancelling **Set as Default** leaves `language.default` unchanged | |
| `forms/language-order.spec.ts` | A disabled or reordered language changes the login menu | |
| `forms/literal-translation-form.spec.ts` | Literal translations grid: create and reload; rows select only through the checkbox column, with no header select-all; loading overlay while a search loads, then the no-data overlay | [#159](https://github.com/sitmun/sitmun/issues/159) |

### Viewer (`pnpm run e2e:viewer`)

Specs under `e2e/viewer/`. Every project depends on `viewer-setup`.

| Project | Spec | Covers | Issues |
|---|---|---|---|
| `viewer-public` | `language-chrome.spec.ts` | Login language chrome and endonyms; a notification has its title in the viewer language. Attaches `notification-title` | |
| `viewer-public` | `public-access.spec.ts` | Public dashboard; private profile and its WMS answer 403; contact email rules | |
| `viewer-territory` | `territory-information.spec.ts` | Public and signed-in: the territory information button on the application page and in the dashboard territory dialog opens the territory page with its applications and description; selecting the territory still opens the map | [#497](https://github.com/sitmun/sitmun/issues/497) |
| `viewer-embedded` | `embedded-map.spec.ts` | `embedded-map/{app}/{territory}/{lang}` opens without login, shows and requests the address language, and loads in a cross-origin `iframe`; a non-public application shows **You cannot open this map.** and stays on the address | [#416](https://github.com/sitmun/sitmun/issues/416) |
| `viewer-language` | `language-reload-warning.spec.ts` | On a map, a language change asks first; cancel keeps language and map, confirm reloads in the new language | [#180](https://github.com/sitmun/sitmun/issues/180) |
| `viewer-password` | `password-access.spec.ts`, `sitna-offline-cache.spec.ts`, `login-limit.spec.ts`, `provider-login-refused.spec.ts` | Password login, private profile, proxy token, secured WMS; session refresh; expired positions. `login-limit.spec.ts` spends the login limit of a new username and checks that the refused login shows one translated notification and no error dialog; attaches `login-limit`. `provider-login-refused.spec.ts` opens the page an external provider returns to with no session, no provider running, and checks the message; attaches `provider-login-refused`. `sitna-offline-cache.spec.ts` checks that SITNA registers the viewer's `ServiceWorker.js` as its own, that it is the only worker, that proxy requests still carry the token, and that a file SITNA caches through it loads while the browser is offline. Attaches `sitna-offline-cache-before` and `sitna-offline-cache-after` | [sitmun-backend-core#264](https://github.com/sitmun/sitmun-backend-core/issues/264), [sitmun-backend-core#184](https://github.com/sitmun/sitmun-backend-core/issues/184) |
| `viewer-password` | `profile-positions.spec.ts` | `/user/profile` positions table matches the admin wording | [sitmun-viewer-app#177](https://github.com/sitmun/sitmun-viewer-app/issues/177) |
| `viewer-password` | `restricted-share-link.spec.ts` | A restricted share link returns to the same map after login, or shows no access | |
| `viewer-catalog` | `layer-catalog.spec.ts` | Catalog radios and load controls, row layout, Capas rows | #92, #135, #142 |
| `viewer-catalog` | `layer-catalog.spec.ts` | The Capas more-button chevron flips after expand and collapse | [#172](https://github.com/sitmun/sitmun/issues/172) |
| `viewer-catalog` | `layer-catalog.spec.ts` | A WFS leaf loads, shows a legend swatch, and its popup shows only the INFO list | [sitmun-application-stack#91](https://github.com/sitmun/sitmun-application-stack/issues/91) |
| `viewer-catalog` | `folder-catalog-info.spec.ts` | The folder information window follows the folder kind | |
| `viewer-legend` | `legend.spec.ts` | Capas and the Legend task show symbology when DescribeLayer and GetLegendGraphic fail | #164 |
| `viewer-basemap` | `basemap-none.spec.ts` | **No base map** clears the background and keeps catalog layers; opening a map sends no request to `navarra.es` | #167 |
| `viewer-overview` | `overview-map-wmts.spec.ts` | A WMTS overview layer is found | [#388](https://github.com/sitmun/sitmun/issues/388) |
| `viewer-overview` | `overview-map-proxy.spec.ts` | The overview GetMap goes through the proxy with the token | [#421](https://github.com/sitmun/sitmun/issues/421) |
| `viewer-overview` | `overview-map-layer.spec.ts` | The overview draws the WMS or WMTS layer its task names; a deleted layer or none draws the default. Attaches screenshots | |
| `viewer-elevation-streetview` | `elevation-services.spec.ts` | Feature Info elevation asks the services its task lists, at their own or overridden addresses, and shows the first in list order (hosts route-mocked). Attaches screenshots | |
| `viewer-elevation-streetview` | `street-view-key.spec.ts` | Street View loads the Google Maps script with the task's key, or none (Google route-mocked) | |
| `viewer-broken-background` | `broken-background.spec.ts` | A broken WMTS background is skipped with a warning and the map loads | [#380](https://github.com/sitmun/sitmun/issues/380) |
| `viewer-scale` | `scale-controls.spec.ts` | Scale, scale bar and scale selector do not overlap; the selector shows the scale of the map (attaches a screenshot) | [#374](https://github.com/sitmun/sitmun/issues/374) |
| `viewer-toolbar` | `navigation-bar-collapse.spec.ts` | On a map, **Hide toolbar** collapses the navigation bar to zero height and **Show toolbar** restores it | [#159](https://github.com/sitmun/sitmun/issues/159) |
| `viewer-toolbar` | `map-extent-history.spec.ts` | **Previous view** and **Next view** sit under Home in the toolbar column. After a pan, **Previous view** returns the map to the extent before it and **Next view** goes forward again; each is disabled with nothing to go to. Attaches `extent-history-before` / `extent-history-after` | [#181](https://github.com/sitmun/sitmun/issues/181) |
| `viewer-share-3d` | `share-3d-camera.spec.ts` | A share link saved in 3D reopens with the saved camera; a flat one stays flat. Needs WebGL | [#175](https://github.com/sitmun/sitmun/issues/175) |
| `viewer-share-3d` | `threed-view.spec.ts` | Every test that opens 3D with the default terrain reads `qm-mdt.idee.es`. Saving a `div` row on the 3D View task answers 400. The 3D view opens with its canvas in `#tc-slot-threed`. Attaches `threed-view`; the globe is blank, since no seed background has EPSG:4326 tiles. With `baseLayer` set to seed layer PNOA on the 3D View task, the 3D view requests PNOA GetMap in geographic coordinates (`CRS:84`) and the globe shows it; attaches `threed-view-basemap`. That test reads `www.ign.es`. With nothing stored, the 3D view asks IGN's `layer.json` (`qm-mdt.idee.es`), no Navarra address and no fallback, and the map's attribution line lists "CC BY 4.0 scne.es" under **Others…** in 3D only; attaches `threed-terrain-attribution`. With `terrain` and a first `terrainFallback` on hosts the test answers for, the 3D view asks each for `layer.json` and does not ask the default terrain. With IGN's terrain and a fallback whose `layer.json` answers 404, the 3D view finishes loading (`globe.tilesLoaded`, **2D** enabled); before the `api-sitna` patch it stalled. With IGN's quantized mesh (`qm-mdt.idee.es`) as `terrain`, the height the 3D view's terrain gives at Montserrat's summit is within 40 m of 1229 m; attaches `threed-terrain-relief`. That test reads `qm-mdt.idee.es`. With one `scenes` entry, **3D Scenes** at the end of the Layers panel lists its title with the opacity slider clear of it, and turning the scene on asks for its `tileset.json`; attaches `threed-scenes-panel`. The tileset is one glTF box (`helpers/box-tileset.ts`): with the camera turned to it, Cesium reports its tile's content loaded; attaches `threed-scene-box`. With a `scenes` entry whose tileset declares `3DTILES_draco_point_compression` (`helpers/point-cloud-tileset.ts`, one uncompressed `pnts` grid), turning it on shows the point size box and colour list; in English (`en` stored as the language) the box's title is "Point size" and the list reads RGB, Classification, Height, and in Catalan (`ca`) the heading is "Escenes 3D", the title "Mida del punt" and the list RGB, Classificació, Alçada. Before the `api-sitna` patch and the map style's `scene.*` strings, the title was `scene.point.size`, the list Spanish with a broken "Clasificación", and the Catalan heading `scene.title`. Attaches `threed-scenes-pointcloud-en-US` and `threed-scenes-pointcloud-ca-ES` with Classification picked | |
| `viewer-print` | `task-ui-schema-profile.spec.ts` | Print task options in the profile: an undeclared row is refused on save, a `null` logo is sent as `null`, the `application.logo` reference resolves and reaches SITNA. After **Print**, SITNA's logo slot holds the application logo, the viewer default `logo_orange.png` when the task stores none, and nothing for `null`. With a stub WMS layer on, the downloaded PDF has a portrait map page and a legend page turned by `legend.orientation`: landscape when stored, portrait when not. Attaches `legend-landscape.pdf`, `legend-portrait.pdf` and `print-with-logo-after` | |
| `viewer-wfs-edit` | `wfs-edit-write-access.spec.ts` | Saving a `layer` row on the WFS Edit task answers 400, and the profile task has none; the profile marks a layer `editable` only with `readWrite`. Through the proxy, a WFS `Transaction` on the layer path reaches the stub's `/wfs-t` with `readWrite` and is refused with 403 with `read`. With a `readWrite` and a `read` layer loaded, only the first shows its edit toggle and is listed in WFS Edit, and choosing it opens an edit session. Attaches `wfs-edit-layer-list` and `wfs-edit-in-use` | The stub's `/wfs-t` GetFeature answers like GeoServer, with `app:`-prefixed properties and a `gml:boundedBy` envelope: on a layer with no field rows, the form for a new point lists the schema fields `code`, `place`, `secret`, `note`, `population` and `surveyed` once each, without prefix or GML properties. An existing feature shows the same fields with its values, and no field has a remove button; **Sync changes** sends its edited `code` as `app:code`, and its cleared `population` as a property with no value, not `NaN`. With the default `downloadElevation`, the download dialog opens and offers **Include elevations**. Attaches `wfs-edit-new-feature-form`, `wfs-edit-existing-feature-form` and `wfs-edit-download-elevation`. |
| `viewer-wfs-edit` | `layer-field-settings.spec.ts` | Layer field settings on the stub's `/wfs-t`: the profile sends `show` and `edit`; the proxy drops values for read-only and hidden fields, accepts an insert without `code` and an update that empties it, accepts an update's unprefixed property name, and refuses an insert or update that names a field the layer does not list or outside the feature type's namespace. Reads return only shown fields: GetFeature (GET and POST) loses `secret`, GetFeatureInfo JSON is stripped and HTML refused, a projection, filter, sort or `valueReference` on `secret` and `CQL_FILTER` are refused, DescribeFeatureType lists `code`, `place`, the write-only `note` and the geometry but not `secret`, the service path may not read or describe the layer, and an update or delete by value is refused. The WFS Edit form for a new point shows the fields it can fill with their labels, `code` and the write-only `note`, and leaves out the read-only `place`; an edited feature shows `place` read only with its value, aligned with the inputs; no field has a remove button; WFS Query offers the shown fields with their labels. WFS Edit's **Sync changes** sends a drawn feature and an edited one through the proxy: the stub receives the typed code and note, without the read-only or hidden values; a deleted feature reaches the stub as a Delete by id. Attaches `wfs-edit-field-settings`, `wfs-edit-existing-feature-read-only`, `wfs-query-field-settings` and `wfs-edit-sync-new-before`/`-after`, `wfs-edit-sync-edit-before`/`-after`, `wfs-edit-sync-delete-before`/`-after` | |
| `viewer-wfs-edit` | `layer-field-settings-geoserver.spec.ts` | Opt-in, when `SITMUN_E2E_GEOSERVER_URL` is set: the same proxy checks with WFS 1.1.0 and 2.0.0 Transactions against a GeoServer publishing `cat:municipis` (namespace `http://sitmun.e2e/catalunya`) with WFS-T; it reads the inserted feature back from GeoServer and deletes it. DescribeFeatureType through the proxy, in both versions, lists `codimuni`, `nommuni` and `geom` but not `nomcomar` or the unlisted `aream5000`. `SITMUN_E2E_GEOSERVER_USER` and `SITMUN_E2E_GEOSERVER_PASSWORD` default to GeoServer's `admin`/`geoserver` | |
| `viewer-wfs-edit` | `wfs-query-results.spec.ts` | WFS Query on the stub's `/wfs-t` layer, whose fields have labels: a query on `code` returns the feature as GeoJSON, and in the results table the labelled number column has `tc-numeric` and the date column `tc-date`. **Export to Excel** downloads an `.xlsx` with the number and the date as Excel values, and a feature that lacks an attribute keeps its values under the right headers. The results download offers **Include elevations** only when the task stores `displayElevation`. Attaches `wfs-query-results-columns`, `wfs-query-download-default` and `wfs-query-download-elevation`. |
| `viewer-wfs-edit` | `wfs-query-geoserver.spec.ts` | Opt-in, when `SITMUN_E2E_GEOSERVER_URL` is set (see `layer-field-settings-geoserver.spec.ts`): a WFS Query for `nommuni` Abrera on `cat:municipis` through the proxy. The results download offers **Include elevations** only when the task stores `displayElevation`. The GeoJSON download has GeoServer's vertices in WGS 84, in 2D unticked and with a height on each position ticked; heights come from SITNA's default elevation services, so the run needs the internet. Attaches `geoserver-wfs-query-*` screenshots and both files | |
| `viewer-print` | `print-map.spec.ts` | Print preview page sizes, scrolling and buttons | [sitmun-viewer-app#160](https://github.com/sitmun/sitmun-viewer-app/issues/160), [#181](https://github.com/sitmun/sitmun-viewer-app/issues/181), [#182](https://github.com/sitmun/sitmun-viewer-app/issues/182) |
| `viewer-gfi-fields` | `gfi-field-list.spec.ts` | GetFeatureInfo include list with a more-info link; a listed field without `show` stays hidden. Attaches `gfi-field-without-show` | |
| `viewer-gfi-fields` | `gfi-node-consultable.spec.ts` | A non-queryable tree node, or the Capas GFI toggle off, sends no GetFeatureInfo | [#377](https://github.com/sitmun/sitmun/issues/377) |
| `viewer-gfi-fields` | `gfi-shared-service-parameters.spec.ts` | One identify over two layers of one service asks each on its own address, lists both, and keeps a layer filter on its layer | [#202](https://github.com/sitmun/sitmun/issues/202) |
| `viewer-gfi-fields` | `gfi-info-controls.spec.ts` | Feature Information and Multi Feature Information granted together load the map with no `pageerror` or `GlobalErrorHandler` error | |
| `viewer-gfi` | `gfi-html-embed.spec.ts` | HTML GetFeatureInfo iframes respect `X-Frame-Options` | [sitmun-viewer-app#169](https://github.com/sitmun/sitmun-viewer-app/issues/169) |
| `viewer-sql-query` | `sql-query-binding.spec.ts` | SQL task parameter binding, validation and the 1000-row cap | |
| `viewer-sql-query` | `task-title.spec.ts` | The locator list names a locator task by its display title, not its internal name. Attaches `viewer-locator-title` | [#624](https://github.com/sitmun/sitmun/issues/624) |
| `viewer-shapefile` | `shapefile-import.spec.ts` | A zipped shapefile opened from Data Loader becomes a work layer with its three features | [#257](https://github.com/sitmun/sitmun/security/dependabot/257) |
| `viewer-data-loader` | `data-loader-suggestions.spec.ts` | A dataLoader task suggests direct SITMUN WMS services: the profile sends `service/<id>` and the viewer lists each at its stored address; suggestions of a proxied or a blocked service are left out. Attaches a screenshot of the Data Loader panel | |
| `viewer-search` | `search-ign.spec.ts`, `search-ign-inspire.spec.ts`, `search-layer.spec.ts`, `search-proxy.spec.ts` | The map search box with no stored search types sends no request to IDENA's WFS, lists CartoCiudad results from recorded answers (`e2e/fixtures/cartociudad/`) under one group, sends only the typed text to `candidates` and the picked id and type to `find`, and draws and zooms to the picked municipality; it still finds coordinates; a task with only a custom type and `ignGeocoder` `false` calls neither IDENA nor CartoCiudad; a search type stored as `true` (fixture task 9041 in `40_task_ui_schema_e2e.yaml`) is not sent and IDENA is not called; a type stored under its 1.2 name `placename` still asks its own WFS. Fixture task 10041 also sits on `sitna.search`. Attaches `search-ign-before`, `search-ign-after` and `search-ign-result` screenshots. `search-layer.spec.ts` seeds a WFS layer on the stub `/wfs-t`: a named type and a custom type on that layer list its feature from GetFeature; a type on a blocked layer is left out of the profile; saving a type that names a WMS layer answers 400. Attaches `search-layer-suggestions`. `search-proxy.spec.ts` seeds a proxied WFS service on the stub's `/wfs-private` (basic auth, no CORS) with its own permission group: a custom type on that layer lists its feature through the layer's proxy route, DescribeFeatureType and both GetFeature requests answer 200, the stub sees only accepted credentials and no count request; the route answers 200 to the granted user, 403 once the grant is revoked, and the profile then leaves the type out. A search the route denies (grant revoked after the map loaded) or refuses (a FIXED `FILTER` row added) shows "You are not allowed to run this search." or "This search could not be run." instead of "No results found". Attaches `search-proxy-before`, `search-proxy-after`, `search-proxy-result`, `search-refused-before` and `search-refused-after`. `search-ign-inspire.spec.ts` seeds a proxied WFS service on the stub's `/wfs-ign`, which replays IGN's INSPIRE place-name WFS from `e2e/fixtures/ign/` and, like IGN, answers 400 to any format but `application/geo+json` and 500 to a filter that is not FES 2.0 or uses an undeclared prefix: a custom type with path fields and `namespaces` lists Gavarda and Gavarra for `Gavar`, not Gavadà, and the picked place is read through the layer route with `gn` and `base` declared. Attaches `search-inspire-before`, `search-inspire-after` and `search-inspire-result` | |
| `viewer-parameters` | `parameter-scope.spec.ts` | WMS, GETMAP and INFO parameters reach only their operations | |
| `viewer-styles` | `layer-styles.spec.ts` | The layer default style reaches GetMap as `STYLES`, once per `LAYERS` name, direct and proxied, and after `LAYERS` changes; a tree node's own style wins over the layer default; a `STYLES` row in Service parameters overrides it | [#502](https://github.com/sitmun/sitmun/issues/502) |
| `viewer-styles` | `layer-styles.spec.ts` | A WMTS background in the seed background group sends its layer default style as GetTile `Style`; with none, or a name the capabilities do not list, it sends the style marked `isDefault`, not the first one listed. Screenshots of the stub's red (`default`) and blue (`alt`) tiles are attached to the report | |
| `viewer-styles` | `layer-styles.spec.ts` | A WMTS layer in a tree folder loads from **Available Layers** and sends its layer default style as GetTile `Style`; a tree node style wins over it | [#558](https://github.com/sitmun/sitmun/issues/558) |
| `viewer-styles` | `layer-styles.spec.ts` | The **Loaded Layers** legend of a WMS layer is the `LegendURL` of the style GetMap asks for: the layer default style or the tree node style, not the first style listed. Attaches screenshots of the legend | |
| `viewer-styles` | `layer-styles.spec.ts` | The **Legend** panel of a WMS layer drawn in its tree node style shows that style: a `LEGENDURL` legend shows its `LegendURL`, and a `LEGENDGRAPHIC` legend sends `STYLE` on every GetLegendGraphic image request. A `LINK` legend with a fixed `legendURL` replaces the style legend in **Loaded Layers**. Attaches `legend-url`, `legend-graphic` and `wlm-fixed-legend` screenshots | [#561](https://github.com/sitmun/sitmun/issues/561) |
| `viewer-styles` | `layer-styles.spec.ts` | The **Loaded Layers** legend of a WMTS layer is the `LegendURL` of the style its tiles use: the tree node style, the layer default style, or the capabilities `isDefault` style | |
| `viewer-unknown-layer` | `unknown-layer-name.spec.ts` | A layer name missing from the WMS capabilities does not stop the published names from drawing, on a direct and on a proxied service; the map warns with the missing names. Attaches `unknown-layer-name` | [#568](https://github.com/sitmun/sitmun/issues/568) |
| `viewer-redirect` | `redirected-capabilities.spec.ts` | A proxied WMS whose URL answers 307 draws through the proxy, which adds the service `STYLES` row the upstream requires | [#502](https://github.com/sitmun/sitmun/issues/502) |
| `viewer-mia` | `mia-render.spec.ts` | More Info Advanced overlay: render, errors, re-render, late responses | [sitmun-viewer-app#162](https://github.com/sitmun/sitmun-viewer-app/pull/162) |
| `viewer-mia` | `mia-sql-coordinates.spec.ts` | A MIA identify sends the clicked X/Y; a SQL child binds them as `${clickX}`/`${clickY}` | [#359](https://github.com/sitmun/sitmun/issues/359) |

- The WMS stub uses Basic auth, serves an open `/legend` PNG, and answers GetFeatureInfo for `34_TOPO_TX` as JSON. Its `/last-query` reports the last request other than GetCapabilities, because the backend's service check probes stub services with GetCapabilities every second; `recent` lists every request. Its AMB layers list style `alt` before `default`, each with a swatch legend at `/amb/legend/<style>.png`; GetLegendGraphic answers with the swatch of its `STYLE`, or of `default` with none. The WMTS stub (`e2e:wmts-stub`) also runs; its layer `styled` paints each GetTile style in its own colour, serves a legend swatch per style at `/legend/<style>.png`, and records the last request at `/last-query`. Production Liquibase is not modified.
- Capas trash-then-clear is covered in viewer Jest (`layer-catalog-control.handler`), not here.
- MIA helpers: `e2e/viewer/helpers/mia.ts`.

### MIA cross (`pnpm run e2e:mia-cross`)

Starts admin, viewer, proxy, and the WMS stub on one H2. Specs under `e2e/mia-cross/`.

| Spec | Covers |
|---|---|
| `mia-template-viewer.spec.ts` | Plantilla HTML and Catalan literals reach the overlay; type-17 PDF export from its own bar while a second MIA adds another; `language.default` change |
| `mia-mapping.spec.ts` | A feature attribute mapped to a Plantilla `$param` |
| `mia-nested-viewer.spec.ts` | Nested Plantilla A→B in the overlay |
| `mia-public-viewer.spec.ts` | Public-user render and PDF export |
| `mia-gfi-click.spec.ts` | A map click's GetFeatureInfo opens the live overlay (strict, no simulated fallback) |
| `mia-solrustic-gfi.spec.ts` | IDE Menorca `tu007rts_ccavalls`: Capas GFI opens a Plantilla with SQL sections |

- H2 loads the test changelog, then `e2e/fixtures/20_menorca_solrustic_mia_e2e.yaml`.
- Outside this harness: the full TipTap toolbar, binary children, filterable columns, Docker profile Liquibase salvage.

### First run (`pnpm run e2e:first-run`)

Own H2 database (`SITMUN_E2E_FIRST_RUN=1` clears the admin password). Starts admin and backend.

| Spec | Covers |
|---|---|
| `admin/first-run.spec.ts` | The welcome step follows the browser language; saving a language and password returns to login with the new password |

### Application contact (`pnpm run e2e:application-contact`)

Starts admin, viewer, and one backend.

| Spec | Covers |
|---|---|
| `application-contact/responsible-institution.spec.ts` | An institution set in the admin appears in the viewer's application details |

### Mobile web (`pnpm run e2e:mobile:web`)

API-only through the gateway; does not start the Ionic web shells. Starts backend, proxy, MBTiles, WMTS stub, and gateway. Setup makes application `1` an edition app and creates an edition user.

| Spec | Covers | Issues |
|---|---|---|
| `mobile/edition-auth.spec.ts` | Edition login returns a Bearer token, not a cookie; it exchanges for a proxy token, lists only `ED` apps, and cannot call account or admin APIs; expired-only grants get 403 | [sitmun-backend-core#184](https://github.com/sitmun/sitmun-backend-core/issues/184) |
| `mobile/proxy-auth.spec.ts` | The middleware rejects a missing bearer, an access token as proxy credential, and a wrong territory | |
| `mobile/mbtiles-auth.spec.ts` | MBTiles estimate and create through the middleware with an opaque job handle; direct `/mbtiles` is not routed | |
| `mobile/touristic-public.spec.ts` | Anonymous clients list touristic apps; private profiles are denied | |
| `mobile/proxy-token-renewal.spec.ts` | A proxy-token request through the middleware is allowed, the same token expired gets 401, and a token reissued from the same access token is allowed again | [#196](https://github.com/sitmun/sitmun/issues/196) |

### Mobile Android (`pnpm run e2e:mobile:android`)

Builds debug APKs from temporary copies of `sitmun-mobile/*` and runs Maestro flows (`E2E_MOBILE_ANDROID_FLOWS=edition-login-limit,edition-map-close-x` runs only the named ones; `E2E_MOBILE_ANDROID_SHARD=1` runs one of the lists in `mobile/android/shards.json`, which CI runs as parallel jobs, and a new flow must be in one of them) on an API 36 emulator or device (CI: `google_apis` x86_64 image, 3 cores, 4 GB RAM). Needs `adb`, `ANDROID_HOME` or `ANDROID_SDK_ROOT`, and the Maestro CLI. Flows read the WebView through the Android accessibility tree, not `androidWebViewHierarchy: devtools`: on the CI emulator the WebView DevTools socket sometimes stops answering, and each Maestro step then waits on it. The runner sets `hide_error_dialogs` on the device, so an app that stops responding is killed rather than covered by an ANR dialog, and fails any Maestro flow that runs past 15 minutes; it then saves a screenshot, the UI hierarchy, `top` and memory to the flow's folder under `test-results/mobile-android/maestro/`.

| Flow | Covers |
|---|---|
| `mobile/android/edition-login-denied.yaml` | Edition login with wrong credentials. A login that works is `common/edition-login.yaml`, which every map and upload flow runs first |
| `mobile/android/edition-login-limit.yaml` | Edition login refused by the attempt limit: spends a new username's limit through the API, then the login form shows the limit message, not the wrong-password one; screenshot `login-limit` ([#642](https://github.com/sitmun/sitmun/issues/642)) |
| `mobile/android/edition-instance-http.yaml` | Edition instance dialog: a plain `http://` address outside the local hosts is refused; the local gateway address is saved and its host shows on the login form ([#640](https://github.com/sitmun/sitmun/issues/640)) |
| `mobile/android/edition-login-exit.yaml` | Edition login: Android back opens the exit dialog in the app language; its exit button closes the app ([#643](https://github.com/sitmun/sitmun/issues/643)) |
| `mobile/android/edition-login-offline.yaml` | Edition login in airplane mode, after one online login: a wrong password is refused, the right one opens the application list; screenshots `login-offline-refused` and `login-offline-opened` ([#639](https://github.com/sitmun/sitmun/issues/639)) |
| `mobile/android/touristic-public.yaml` | Touristic public profile |
| `mobile/android/touristic-parent-header.yaml` | Touristic list page: opening a page from the home menu shows the parent node's description above its children; the home menu shows none ([#200](https://github.com/sitmun/sitmun/issues/200)) |
| `mobile/android/edition-map-add-back.yaml` | Edition map: "+" → back closes only the form and the map stays → "+" opens the point form again |
| `mobile/android/edition-map-point-back.yaml` | Edition map: "Choose on the map" → confirm keeps the place; the saved point is there. Tap it → back → tap it opens the point form again |
| `mobile/android/edition-map-close-x.yaml` | Edition map: X → "+" opens the point form again |
| `mobile/android/edition-map-private.yaml` | Edition map of a private application: background tiles reach the WMTS stub and a tap on the layer's point opens its form; after the 30 s proxy token, moving the map loads more tiles; screenshot `private-map` |
| `mobile/android/edition-upload-cleared-fields.yaml` | Edition upload ([#194](https://github.com/sitmun/sitmun/issues/194)): a server point's population 0 shows as 0; clearing its place, population, surveyed and photo → the Update writes each as a Property with no Value, never `null` |
| `mobile/android/edition-upload-double-tap.yaml` | Edition upload: a new point, then two quick taps on the upload button → the WFS gets one Insert; screenshot `double-tap-uploaded` |
| `mobile/android/edition-upload-proxy-token-expired.yaml` | Edition upload ([#196](https://github.com/sitmun/sitmun/issues/196)): a new point, then a wait past the proxy token → the upload gets a new proxy token and the WFS-T Insert reaches the WFS with no new login. Only `code` is filled, so the Insert has no element for the empty place, population, surveyed or photo ([#194](https://github.com/sitmun/sitmun/issues/194)) |
| `mobile/android/edition-upload-access-token-expired.yaml` | Edition upload ([#196](https://github.com/sitmun/sitmun/issues/196)): a new point, then a wait past the access token → "session expired" opens login and nothing reaches the WFS; after a new login the point is still pending and its upload sends the Insert |
| `mobile/android/edition-upload-token-request-fails.yaml` | Edition upload ([#196](https://github.com/sitmun/sitmun/issues/196)): the proxy token has expired and the request for a new one fails (user blocked, access token still valid) → "session expired" opens login and nothing reaches the WFS; once unblocked and logged in, the point is still pending and its upload sends the Insert |

- The edition flows use an `edition` tree with one editable layer: an edit task on a WFS layer served by the WMS stub's `/wfs-edit`, whose one point sits at the map's opening centre with population 0, a date and a photo. The stub keeps every Transaction body at `/wfs-edit/transactions`; `scripts/wfs-edit-check.js` reads the one an upload sent. `common/edition-edit-map.yaml` logs in, opens the map and turns on edition for it. The edition flows start with `common/edition-launch.yaml`, which waits up to 120 s for the first screen. `common/edition-credentials.yaml` checks the typed username and password in the accessibility tree before it taps Access, and types both again up to twice: the emulator can drop a typed character. They press the real Android back button.
- The backend issues 30 s proxy tokens and 300 s access tokens in this suite (`PROXY_TOKEN_MS` and `ACCESS_TOKEN_MS` in `e2e/scripts/e2e-mobile-android.mjs`, passed to `e2e-backend-mobile.mjs`); production keeps 15 min and 1 h. The app treats an access token as expired 30 s before its `exp`, so every flow must reach its upload within 270 s of its login. `scripts/edition-user-blocked.js` blocks and unblocks the user through the admin API with a `PATCH` of `blocked` alone.
- Before the APK builds, the gateway contracts run: missing bearer, wrong territory, access token as proxy, MBTiles job flow up to the downloaded file.
- Uses `adb reverse` on the gateway port. Records source and APK hashes, and Maestro debug output, under `test-results/mobile-android/`.
- Start the emulator with `-gpu host`. With software rendering (`hw.gpu.enabled=no`), the API 34 guest showed "Process system isn't responding" on a loaded host and the flows timed out.
- Does not run `adb shell am kill-all`: it ANRs `system`/`systemui` and hides the WebView.

## Prerequisites

Node is the root `.nvmrc`. pnpm is `packageManager` in the root `package.json`. Run `pnpm ci` from the repo root.

- Java 17
- Admin dependencies, from the repo root: `pnpm ci --filter ./sitmun-admin...`
- Viewer dependencies, from the repo root: `pnpm ci --filter ./sitmun-viewer...`
- Chromium: `pnpm run e2e:install` (re-run after `@playwright/test` upgrades)

### Playwright browser missing

If launch fails with `browserType.launch: Executable doesn't exist` (a Cursor sandbox cache path contains `cursor-sandbox-cache/.../playwright/`):

```bash
pnpm run e2e:install
```

Rerun the suite outside the sandbox. A missing browser executable is environment setup.

## Owned ports

[`e2e/ports.mjs`](ports.mjs) holds every port. Configs, specs, `e2e/scripts/`, the admin and viewer `proxy.conf.e2e.mjs`, and `sitmun-viewer/scripts/serve-e2e.mjs` import it. The Menorca fixture gets the WMS stub URL as the Liquibase property `e2eWmsStubUrl`.

`SITMUN_E2E_PORT_OFFSET` shifts every port. It must be a multiple of 10 from 0 to 90; anything else fails at config load. Unset means 0. The ports stay inside 29200–29299, which has no IANA TCP assignment and sits below the Linux ephemeral range.

| Process | Port (offset 0) |
| ------- | ---- |
| Backend (`bootRun` H2) | 29200 |
| Mobile gateway (`/backend`, `/middleware`) | 29201 |
| Proxy middleware | 29202 |
| MBTiles (internal; not on gateway) | 29203 |
| Secured WMS stub | 29204 |
| WMTS stub | 29205 |
| Admin (`ng serve` E2E) | 29206 |
| Viewer (static `serve-e2e`) | 29207 |

The suite starts its own processes and fails if a port is already in use (`reuseExistingServer: false`). Run a second suite from another checkout with its own offset:

```bash
# checkout A
pnpm run e2e:viewer
# checkout B, at the same time
SITMUN_E2E_PORT_OFFSET=10 pnpm run e2e
```

The offset prevents port clashes, not memory pressure. On a 16 GB machine, two suites at once is the limit: a third pushed swap to 16 of 17 GB and failed UI waits. `SITMUN_E2E_SKIP_BUILD=1` reuses `sitmun-viewer/dist` instead of building it again, which removes the largest memory spike. Use it only when that build matches the viewer source.

## Commands

```bash
# from the repo root
pnpm ci
pnpm run e2e:install

# admin
pnpm run e2e
pnpm run e2e:ui
pnpm run e2e --project=admin-forms

# viewer (+ proxy + secured stub)
pnpm run e2e:viewer
pnpm run e2e:viewer:ui
pnpm run e2e:viewer --project=viewer-public
pnpm run e2e:viewer --project=viewer-password
pnpm run e2e:viewer --project=viewer-embedded
pnpm run e2e:viewer --project=viewer-catalog
pnpm run e2e:viewer --project=viewer-legend
pnpm run e2e:viewer --project=viewer-basemap
pnpm run e2e:viewer --project=viewer-overview
pnpm run e2e:viewer --project=viewer-broken-background
pnpm run e2e:viewer --project=viewer-scale
pnpm run e2e:viewer --project=viewer-toolbar
pnpm run e2e:viewer --project=viewer-share-3d
pnpm run e2e:viewer --project=viewer-mia

# MIA / Plantilla / literal cross-stack (admin + viewer + proxy + stub)
pnpm run e2e:mia-cross
pnpm run e2e:mia-cross:ui

# admin → viewer responsible institution (shared backend)
pnpm run e2e:application-contact

# mobile edition auth + MBTiles via middleware
pnpm run e2e:mobile:web
# Android emulator + Maestro
# pnpm run e2e:mobile:android
```

## Credential boundaries (mobile edition)

| Credential | Used for |
| ---------- | -------- |
| `access_token` (JSON Bearer) | Backend `/api/authenticate/mobile` session; ED client reads; `POST /api/authenticate/proxy` |
| `proxy_token` (JSON Bearer) | Middleware `/middleware/**` only (map proxy + MBTiles) |
| `X-SITMUN-Proxy-Key` | Proxy → backend `/api/config/proxy` and `/api/config/proxy/mbtiles` |
| Opaque `jobHandle` | MBTiles status/file; bound to principal/app/territory |

Browser `/api/authenticate` and `/api/authenticate/admin` remain cookie-only empty-body logins. Pre-change edition APKs that called `/api/authenticate` for JWT JSON are unsupported.

## TDD workflow

For covered behavior spanning a browser and multiple components:

1. Add or extend the smallest spec that reproduces the expected behavior.
2. Run its file or Playwright project and confirm the expected failure.
3. Implement the minimum change and rerun the targeted test.
4. Run focused tests in each changed module.
5. Run the full affected root suite before handoff.

Use module unit or slice tests for isolated logic and both layers when a
cross-stack regression also has meaningful local contracts. Extend this
harness or document the gap when the behavior is outside current coverage.

## State model

- Fresh in-memory H2 database per suite run (Playwright `reuseExistingServer` is always `false`), unless `SITMUN_E2E_DATASOURCE_URL` names an existing database. That path does not drop it. Both paths load the test changelog: the shipped master, then fixture rows in the 10000 band. On an upgraded database the shipped changesets are already recorded, so only the fixture changeset runs.
- On H2 the harness also loads `e2e/fixtures/*.yaml`: the Menorca MIA rows, and tree `19900` whose node `19901` keeps a style its layer no longer lists. `SITMUN_E2E_DATASOURCE_URL` skips them, and so do the specs that read them.
- Liquibase seeds `admin` / `admin`
- Admin form tests create unique entities and delete them via authenticated API cleanup
- Viewer setup provisions a dedicated regular user (password suite) plus disposable PoC users for applications 10002/10003; rewrites seeded WMS service 10003 to the local stub through the admin API; adds task-availability for `sitna.layerCatalog` / `workLayerManager` and patches tree-node `loadData`/`active` fixtures for catalog E2E; H2 is discarded when backend exits
- Application-contact suite uses one shared backend for admin write and viewer read of the same application row
- Auth/fixture files live under `e2e/.auth/` (gitignored)
- Seed IDs for viewer / mia-cross / mobile setup are declared in [e2e/viewer/fixtures.ts](viewer/fixtures.ts) and [e2e/mobile/fixtures.ts](mobile/fixtures.ts) (examples: app `1`, WMS service `3`, MIA parent task `42`, Menorca app `12` / territory `4` / GEO `1304` / tree node `12094`). Liquibase drift of those IDs fails E2E opaquely.

## Credential boundaries (viewer)

| Credential | Used for |
| ---------- | -------- |
| `viewer_access_token` cookie | Backend APIs after password login |
| `proxy_token` (IndexedDB) | Bearer on `/middleware/**` only |
| `X-SITMUN-Proxy-Key` | Proxy → backend `/api/config/proxy` |
| Upstream Basic auth | Proxy → local WMS stub |

## Failure artifacts

- HTML report: `playwright-report/`
- Traces / screenshots / videos: `test-results/`
- Android Maestro debug (CI upload on failure): `test-results/mobile-android/maestro/`
- Treat reports as restricted CI artifacts; do not paste Authorization values from traces into tickets

```bash
pnpm exec playwright show-report
```

## Limitations

- Default database is in-memory H2. `SITMUN_E2E_DATASOURCE_URL` points this admin backend at an existing database, runs the test changelog with `drop-first` false, and is the upgraded PostgreSQL 16 run. The PostgreSQL 16 upgrade job sets that URL and runs `pnpm run e2e`. Viewer, mia-cross, application-contact, and mobile stay on H2; do not set the variable for those suites.
- No OIDC login
- Admin suite does not cover Application / Layer `app-relation-grid` **CRUD** except MIA Parameters add+reload in `mia-form.spec.ts` and Plantilla Roles/Territories add+reload in `template-task-relations.spec.ts`. Layers form now asserts lazy association GETs for Territories / Permissions / Trees (not grid CRUD). Role/User/Territory/MIA Details create/edit and application-contact (Application Details field) are separate and do not exercise relation-grid CRUD
- Viewer suite covers configuration + proxy GetCapabilities, plus layer-catalog radio/`loadData` DOM contracts; not full SITNA tile painting
- Mobile web suite is API-level (gateway + backend + proxy + MBTiles); it does not drive the Ionic UI in Chromium
- Edition mobile WFS origin (`/proxy/...` vs Capacitor `https://localhost`) is covered by edition Jest, not `e2e:mobile:web`
- Touristic GPS permission sheet and tablet APK layout are not in Maestro or Playwright
- Mobile Android suite does not harden release manifests (app Android source is unchanged)
- MBTiles protected-source credentials, job-handle key rotation multi-key support, rate/size/time limits, and iOS are absent from this harness
- SITNA identify, simulate, and catalog layout measurements use `page.evaluate` on TC or DOM boxes as harness hooks.
