# UI control options schema

A basic task stores its options as rows `{name, type, value}` in `STM_TASK.TAS_PARAMS`. Since 1.3.1, the UI control the task uses (`STM_TSK_UI`) can declare which rows it accepts, as a closed JSON Schema in `TUI_SCHEMA`.

| `TUI_SCHEMA` | Admin | Backend on save | Client profile |
|---|---|---|---|
| `NULL` | **Parameters** grid, free rows | type and value checks only | every row with a value |
| set | a tab named after the control, fields generated from the schema | rows checked against the schema; 400 on any problem | only rows the schema accepts |

Only database upgrades write the column. The REST API returns it read-only (`GET /api/task-uis/{id}`), and the admin shows it on the control's **Options schema** tab.

## Shape

Each schema is a file in `sitmun-backend/src/main/resources/db/changelog/releases/<version>/task-ui/<control>.schema.json`. `releases/1.3.1.yaml` adds the column and has one changeset per control, `1.3.1-task-ui-schema-<control>`, that loads its file with `valueClobFile`, so there is no literal size limit ([changelog rule 3](database-changelogs.md)). A release's files are not edited after it ships: a later release that changes a schema adds its own file and changeset. `TaskUiSchemaChangelogTest` checks one changeset per control and that no other changeset writes the column. Every schema must meet `task-ui/sitmun-ui-schema.meta.json`. A schema that does not is treated as accepting no row.

- The top level is `type: object`, `additionalProperties: false`. Each property is one option, that is, one row name.
- `x-sitmun`: `owner` (`sitmun` or `installation`), `version`, `order`, the order the admin shows the options in, and `viewerOnly` (optional), the keys of the control's `controlDefaults` that are the viewer's own and not task options.
- `x-sitmun-types` on each option: the row types it may be stored as.
- `x-sitmun-refs` on an option whose value holds SITMUN references, as a `sitmun` row or nested in an `array` or `object` row: the references it allows: `application.logo`, `layer` or `service`.
- `x-sitmun-layer` (optional) on an option that allows `layer`: which layers its references may name. `serviceTypes` lists the service types a saved reference may have (`WMS`, `WMTS`, `WFS`); with `direct: true` the profile resolves only a layer whose service is neither proxied nor blocked; with `use: "search"` the object holding the reference is a SITNA search type, which the profile resolves only when the proxy would accept the requests SITNA sends for it. `sitna.search` sets `{"serviceTypes":["WFS"],"use":"search"}`.
- `x-sitmun-editor` (optional): how the admin edits the option, when its shape alone does not say. `{"kind":"groupedRows","groupBy":"group","rows":"items"}` edits an array of groups as one table: a row per item of each group's `rows` array, with a column for the group's `groupBy` text. Rows with the same text are stored in one group, in the order the group first appears. `{"kind":"searchType"}` marks a search type, stored as `false` or an object of settings; `currentName` on a 1.2 name names the option it stands for. `{"kind":"searchTypes"}` marks the list of custom search types. The admin shows every option so marked as rows of one **Search types** table. `TaskUiOptionsCheckerTest` checks that each `currentName` names another search type.
- Value keywords: `type`, `enum`, `pattern`, `minimum`, `maximum`, `items`, `minItems`, `uniqueItems`, `properties`, `additionalProperties: false`, `required`, `oneOf`, `$ref` to `#/$defs/…`, `default`, `title`, `description`. `format` is not allowed, so the backend (networknt) and the admin (ajv) apply the same rules.
- `title` and `description` hold admin translation keys.

## Checks per row

A row is accepted when:

1. its name is a declared option, and no earlier row has the same name;
2. its type is listed in the option's `x-sitmun-types`;
3. its value reads as that type (a `null` row stores JSON `null`, not the text `"null"`);
4. every `sitmunRef` in the value, the value itself for a `sitmun` row or nested at any depth, is listed in `x-sitmun-refs`;
5. the value meets the option's schema.

The cases both implementations are tested against are in `sitmun-backend/src/test/resources/task-ui/sitna.printMap.cases.json`.

## The `sitmun` row type

`{"name":"logo","type":"sitmun","value":"{\"sitmunRef\":\"application.logo\"}"}` asks the backend for a value at profile time. `application.logo` becomes the application's logo URL. When the application has none, the option is left out and the viewer's default applies.

A reference with an `id` names one record: `{"sitmunRef":"layer","id":10,"name":"PNOA"}` a layer, as the 3D basemap of `sitna.threed` does, and `{"sitmunRef":"service","id":7,"name":"IGN base"}` a service. Both kinds follow the same rules:

- The `id` is the reference. `name` is optional and is a label: the record's name when the admin last saved the task. Nothing checks it against the record, and the profile and the viewer ignore it.
- The record may be deleted while a task names it. Saving does not refuse a reference to a record that does not exist; it answers 400 only for a service that exists and is not a WMS, and for a layer that exists and whose service type the option's `x-sitmun-layer` does not list (`TaskBasicControlValidator`).
- The profile sends the reference as its profile id, `layer/10` or `service/7`, and only when it publishes that record, and, under `x-sitmun-layer` `direct`, when the layer's service is direct, or under `use` `search`, when the search type passes `SearchTypeProxyCheck`; otherwise it leaves the option or the item out (`ProfileReferences`, `TaskBasicService`).
- The admin shows the record's current name. When the records load it takes the current name of each one a stored reference names; that does not mark the task as changed, and the next save writes it. For a record that no longer exists it shows the stored `name`, or `#id` without one, and a warning; a record that exists and is of a type the option cannot name gets its own warning (`task-ui-options-editor.ts`, `nameRecords`; `task-ui-options.component.ts`, `recordLabel`, `recordWarning`).

`sitna.dataLoader` references carry `name`. `sitna.threed` declares `baseLayer` with its `name`, `terrain`, `terrainFallback` and `scenes`.

A reference can also sit inside an `array` or `object` row, as `{"sitmunRef":"service","id":7}` does in each dataLoader suggestion. The profile replaces each one by its value; one that does not resolve takes with it the array element that holds it, or the whole option when no array holds it (`SitmunReferences`).

## sitna.printMap

| Option | Row types | Accepted values |
|---|---|---|
| `div` | `string` | an element id, `^[A-Za-z][A-Za-z0-9_:.-]{0,99}$`; default `tc-slot-print` |
| `logo` | `string`, `null`, `sitmun` | an http(s) URL or a path relative to the viewer; `null` for no logo; `application.logo`; default `assets/logos/logo_orange.png` |
| `legend` | `object` | `{"orientation": "portrait" \| "landscape"}`; `orientation` default `portrait` |

`legend.visible` is not declared: SITNA 4.10 does not read it, and prints the legend page whenever a visible WMS layer has a legend.

## Controls whose only option is `div`

SITNA 4.10 documents only `ControlOptions.div` for these controls (`TC/Cfg.js`, `MapControlsOptions`), and `controlDefaults` sets only `div`. Each schema declares `div` as `sitna.printMap` does, with that control's default:

| Control | `div` default |
|---|---|
| `sitna.basemapSelector` | `tc-slot-bms` |
| `sitna.fullScreen` | `tc-slot-fullscreen` |
| `sitna.legend` | `tc-slot-legend` |
| `sitna.navBar` | `tc-slot-nav` |
| `sitna.scale` | `tc-slot-scale` |
| `sitna.scaleBar` | `tc-slot-scalebar` |
| `sitna.scaleSelector` | `tc-slot-scaleselector` |
| `sitna.share` | `tc-slot-share` |
| `sitna.workLayerManager` | `tc-slot-wlm` |

## Controls with boolean and number options

These schemas declare `div` with the control's default, plus the options below. A `default` comes from `controlDefaults`; an option with none there has none in the schema, and the admin offers **Not set** for it.

| Control | Option | Row type | Accepted values |
|---|---|---|---|
| `sitna.coordinates` | `showGeo` | `boolean` | `true`, `false`; no default |
| `sitna.layerCatalog` | `enableSearch` | `boolean` | default `true` |
| `sitna.download` | `deselectableTabs` | `boolean` | default `false` |
| `sitna.geolocation` | `displayElevation` | `boolean` | default `true` |
| `sitna.offlineMapMaker` | `offlineMapHintDiv` | `string` | an element id, as `div`; no default |
| `sitna.offlineMapMaker` | `averageTileSize` | `number` | 1 or more; no default |

A `boolean` or `number` row stores its value as JSON text (`"false"`, `"31000"`). The checker reads the whole text as JSON, so `yes` is not a boolean and `12kb` not a number; the admin reads it the same way. The admin shows a boolean as a Yes/No select and a number as a text field.

## Controls with elevation options

SITNA takes `displayElevation` (`sitna.measure`, `sitna.drawMeasureModify`) and `downloadElevation` (`sitna.WFSEdit`) as a boolean or as `ElevationOptions` (`TC/control/Measure.js`, `TC/control/WFSEdit.js`, `TC/tool/Elevation.js`). The schema declares them as `oneOf`:

| Branch | Row | Admin choice |
|---|---|---|
| `false` | `boolean` `"false"` | **Off** |
| `true` | `boolean` `"true"` | **SITNA settings**; not offered when `true` is the default (`downloadElevation`) |
| object with `resolution` (number, 1 or more) and `sampleNumber` (integer, 1 or more), at least one set | `object` | **Custom**, a field for each |

The custom branch also takes `services`. The viewer merges a stored row over `controlDefaults` key by key, so a stored `displayElevation` replaces the default `{"resolution": 100}` whole (`control-handler-base.ts`, `mergeWithParameters`).

### Elevation services

`services` is an ordered list of SITNA's own elevation services, each `{"name": ..., "url"?: ...}`. SITNA asks every service in the list at once and, for each point, keeps the first valid value in list order (`TC/tool/Elevation.js` lines 103-195). With no `services`, SITNA asks IDENA, IGN Spain, IGN France and Google in that order (line 62); without a Google key, Google answers nothing.

| `name` | Admin label | Protocol | SITNA default `url` |
|---|---|---|---|
| `elevationServiceIDENA` | IDENA (Navarre) | WPS POST | `//idena.navarra.es/ogc/wps` (`ElevationServiceIDENA.js` line 9) |
| `elevationServiceIGNEs` | IGN Spain | OGC API Processes, `url` + `/execution` | `https://api-processes.idee.es/processes/getElevation` (`ElevationServiceIGNEs.js` line 7) |
| `elevationServiceIGNFr` | IGN France | Géoplateforme REST | `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json` (`ElevationServiceIGNFr.js` line 13) |

`url` points the same protocol at another `https` address; empty keeps SITNA's. IGN France still reads its resource list from `data.geopf.fr` whatever `url` says (`ElevationServiceIGNFr.js` line 8). A service is a SITNA name, not a SITMUN service: SITMUN has no WPS or OGC API Processes service type.

Left out, and refused on save because the schema is closed:

| SITNA input | Read at | Why left out |
|---|---|---|
| a bare name string in `services` | `Elevation.js` lines 72-93 | Same as `{"name": ...}`; one stored form |
| `elevationServiceGoogle`, `googleMapsKey`, `allowedGeometryTypes` | `ElevationServiceGoogle.js` line 74; `ElevationService.js` docs | Google left out of SITMUN's elevation |
| `process`, `coverageClass`, `minimumElevation` | `ElevationService.js` lines 24-36; `ElevationServiceIDENA.js` lines 10-12 | Internals of one service's protocol; a changed value breaks SITNA's parser |
| `request`, `parseResponse` | `ElevationService.js` lines 24-36 | Functions; JSON stores none |
| map-level `elevation`, `googleMapsKey` | `Map.js` lines 3235-3265 | Map options, not a task's; SITMUN has no task for them |

| Control | Options | Defaults |
|---|---|---|
| `sitna.measure` | `div`, `displayElevation` | `tc-slot-measure`, `{"resolution": 100}` |
| `sitna.drawMeasureModify` | `div`, `displayElevation` | `tc-slot-drawmeasuremodify`, `{"resolution": 100}` |
| `sitna.WFSEdit` | `div`, `downloadElevation`, `highlightChanges`, `showOriginalFeatures`, `snapping` (booleans) | `tc-slot-wfsedit`, `true`; the three booleans have none |

`styles`, `layer`, `mode` and `snapping` of the measure controls are not declared: `controlDefaults` sets none of them.

## sitna.overviewMap

SITNA 4.10 reads `div` and `layer` (`TC/control/OverviewMap.js` lines 6-7). The schema declares both:

| Option | Row type | Accepted values |
|---|---|---|
| `div` | `string` | element id; default `tc-slot-ovmap` |
| `layer` | `sitmun` | `{"sitmunRef": "layer", "id": <layer id>, "name"?: <label>}` |

`layer` names a SITMUN layer as the 3D View's `baseLayer` does: the profile sends `layer/<id>` only when it already publishes that layer, and the viewer turns it into the layer's WMS or WMTS options (`overview-map-control.handler.ts`). A deleted layer is accepted on save, left out of the profile, and shown in the admin with its stored name and a warning. The admin searches WMS and WMTS layers only.

With no `layer`, or one left out of the profile, the viewer sends the application's situation map, else the first background (`resolveLayerFromSituationMap`, `resolveFirstBasemap`). SITNA itself prefers the main basemap's `overviewMapLayer` over `layer` (lines 104-105, 125-126), and falls back to its own layer when the chosen one cannot draw in the map's projection (lines 92-97).

Left out:

| SITNA input | Read at | Why left out |
|---|---|---|
| `layer` as a basemap id string | lines 46-89 | SITMUN references records, not SITNA ids |
| `layer` of type `VECTOR`, `KML` or `WFS` | lines 46-89 | The viewer gives every WFS background a raster `overviewMapLayer` (`map-configuration.service.ts`); an overview needs an image layer |

## sitna.streetView

SITNA 4.10 documents `div`, `googleMapsKey` and `viewDiv` (`TC/control/StreetView.js` lines 6-12) and also reads `ovmapW` and `ovmapH` (lines 495-496, default `25vh`).

| Option | Row type | Accepted values |
|---|---|---|
| `div` | `string` | element id; default `tc-slot-streetview` |
| `googleMapsKey` | `string` | letters, digits, `_` and `-`, 1 to 100; no default |
| `ovmapW`, `ovmapH` | `string` | a number with `px`, `vh`, `vw`, `vmin`, `vmax`, `em`, `rem` or `%`; no default |

SITNA appends the key to the Google Maps script address unencoded (`'&key=' + key`, line 96), so the pattern refuses `&`, `=` and spaces. The key reaches every viewer user, as Google's browser keys do; the admin shows it as plain text, since masking a value every user's browser receives protects nothing. The admin hint asks for a key restricted to the viewer's address. With no key, SITNA uses the map's `googleMapsKey` (line 94), which SITMUN does not set.

`ovmapW` and `ovmapH` size the map beside an open panorama. They take a CSS length, not `calc()`.

Left out:

| SITNA input | Read at | Why left out |
|---|---|---|
| `viewDiv` | lines 74-79 | A missing element id makes SITNA throw (`Util.js` lines 401-415); the viewer lays out the panorama itself |

## sitna.search

The search box (`TC/control/Search.js`, SITNA 4.10). Schema version 1 declares the box's own options and which search types run. Each search type's settings stay open JSON until the layer editor replaces them, except `layer`: a reference to the SITMUN layer the type searches.

| Option | Row type | Accepted values |
|---|---|---|
| `div` | `string` | element id; default `tc-slot-search` |
| `placeHolder` | `string` | any text (lines 2728-2729) |
| `instructions` | `string` | any text; the box's and button's `title` (lines 2741-2743) |
| `minimumPatternLength` | `number` | integer of 1 or more; SITNA uses 3 when empty (lines 2417, 4118) |
| `coordinates` | `boolean` | default `true` |
| `ignGeocoder` | `boolean` | default `true`; the viewer adds IGN's CartoCiudad search type (`ign-geocoder-search-type.ts`) |
| `municipality`, `town`, `street`, `postalAddress`, `cadastralParcel` | `boolean`, `object` | `false` (the default), or an object with at least one key |
| `placeName`, `placeNameMunicipality`, `council` | `boolean`, `object` | `false`, or an object with at least one key; no default |
| `placename`, `placenamemunicipality`, `urban`, `locality`, `number`, `cadastral` | `boolean`, `object` | as above. SITNA renames each to its current type (lines 3737-3743); rows stored in 1.2 use these names |
| `customSearchTypes` | `array` | one or more objects |

A search type, named or custom, may name a layer: `{"layer":{"sitmunRef":"layer","id":7},"queryProperties":{"firstQueryWord":["nom"]},"outputProperties":["nom"]}`.

- Saving refuses a layer whose service is not a WFS (400, `TaskBasicControlValidator`).
- The profile sends the type only when it publishes the layer and the layer's service is not blocked. On a proxied service, `SearchTypeProxyCheck` builds the requests SITNA sends, all by GET: DescribeFeatureType, the typing GetFeature with a filter on the queried fields, and the GetFeature of a picked result with a filter on `dataIdProperty`. It runs each through the proxy's `ServiceResourceAccessValidator` for the profile's user. A type the proxy would refuse is left out, for example on a layer with a `FIXED` `FILTER` row, a `NARROW` filter in another filter version, or field settings that hide a queried field. A named type is then left out, a custom type dropped from the list ([#508](https://github.com/sitmun/sitmun/issues/508)).
- On a proxied service the viewer searches the layer's proxy address (`layer.url`); SITNA reads the WFS capabilities through that address too.
- The viewer replaces `layer` with the layer's WFS: `url` (the service address), `featureType` (the layer's type names, kept as saved, `prefix:name`), `featurePrefix: ""`, `outputFormat: "JSON"` unless the type stores one, so SITNA sends that name unchanged (lines 1495-1503), `version` when the service has a `VERSION` parameter, and `geometryName` when the profile publishes one (`search-control.handler.ts`). These replace what SITNA would take from IDENA for a named type (line 3451). The other keys, such as `queryProperties`, `outputProperties` and `dataIdProperty`, come from the stored object: SITNA's IDENA values apply to any key it leaves out.
- A custom type inherits nothing from IDENA, so it needs `suggestionTemplate` (`{0}` for the first of `outputProperties`) and `dataIdProperty`, and, when its `suggestionListHead` `color` names a style key such as `strokeColor`, `styles`. Without them SITNA throws and lists "No results found" (`#fetchSearch`, `getColor`).

A search type stored as `true` or `{}` is refused: SITNA would then search Navarra's IDENA WFS with its own settings, and an object merges shallowly over those settings (line 3802). The admin lists the search types in one **Search types** table (`task-ui-options.component.html`, `searchTypesTable`):

- Each type has a row with its state: **Not set** (no row), **Off** (`false`) or **On**. A 1.2 name has a row only when the task stores it, tagged with that name. **Use current name** moves its settings to the option `currentName` names, if that option is not set; the next save renames the row.
- **On**, **Edit** and **Add custom search type** open a dialog (`search-type-dialog.component.ts`). It edits the layer, picked among the layers of WFS services. A blocked service is listed with a warning, as the profile leaves its types out; a proxied one with a note, as the profile leaves out a type the proxy would refuse. On a layer with field settings, only the fields marked **Show** are offered (`LayerShownFieldsService`). Once a layer is chosen, the dialog loads its fields with DescribeFeatureType through the backend, as the layer form does (`FeatureTypeFieldsService`). Each field has a box for each list it can be in: **Word 1** to **Word 3** (`queryProperties`), **Show** (`outputProperties`) and **Key** (`dataIdProperty`). A field can also be added by name. The dialog also edits the suggestion text (`suggestionTemplate`), the list header (`suggestionListHeader.labelKey`, `colorSource`), the pattern of a custom type (`parserPattern`, which must compile) and `styles` as JSON.
- Any other setting, or a setting in a shape the form does not write, such as a per-feature-type list or a typed `url`, stays in **Other settings** as JSON and is stored unchanged (`search-type-settings.ts`).
- The dialog checks the settings against the option's schema before it closes.

Left out:

| SITNA input | Read at | Why left out |
|---|---|---|
| `share`, `queryableFeatures` | lines 2421, 2505 | `SITNA.Map` moves top-level booleans into `allowedSearchTypes` before the control reads them (`SITNA/Map.js` lines 340-358) |
| `url`, `version`, `featurePrefix` | lines 2413-2415 | They set the source of SITNA's own IDENA types |
| `allowedSearchTypes` | lines 3713-3715 | `SITNA.Map` builds it from the top-level types |
| `road`, `roadMilestone`, `commonwealth`, `roadmilestone` | `Consts.searchType` | Their parsers are Spanish road codes or IDENA data; not declared until a layer can back them |

## Configurations and the tests that cover them

| Configuration | Schema case (`*.cases.json`) | Viewer Jest | E2E |
|---|---|---|---|
| elevation: no `services` | `sitna.measure` | `measure-control.handler.spec.ts` | `elevation-services.spec.ts`: no services asks all three |
| elevation: each service alone | `sitna.measure` | same, `it.each` per name | same, one test per service |
| elevation: ordered list | `sitna.measure`, `sitna.WFSQuery` | same | same, two orders: the first service's value shows |
| elevation: `url` per service | `sitna.measure` | same | same, one test per service at a mocked address |
| elevation: bare string, Google, `http` url, empty list, extra key, a SITMUN service | `sitna.measure` (invalid) | — | — |
| elevation: admin list, order and url check | — | admin `task-ui-options-form.spec.ts` | `task-basic-ui-schema.spec.ts`: services listed, in order |
| overviewMap: WMS layer | `sitna.overviewMap`: a SITMUN layer | `overview-map-control.handler.spec.ts` | `overview-map-layer.spec.ts`: PNOA drawn |
| overviewMap: WMTS layer | same; the schema does not tell layer kinds apart | same, matrix set and format | same, WMTS stub tiles asked |
| overviewMap: deleted layer | same; the profile leaves it out (`TaskBasicService`) | same | same, default layer; admin warning in `task-basic-ui-schema.spec.ts` |
| overviewMap: no layer | — | same | same; `overview-map-proxy.spec.ts`, `overview-map-wmts.spec.ts` |
| overviewMap: profile id string, SITNA layer options, a service, an extra key | `sitna.overviewMap` (invalid) | — | — |
| streetView: key | `sitna.streetView` | `street-view-control.handler.spec.ts` | `street-view-key.spec.ts`: key sent to the mocked Google script |
| streetView: no key | — | same | same, no `key` parameter |
| streetView: `ovmapW`, `ovmapH` | `sitna.streetView` | same | not reached: sizing applies only once a Google panorama opens |
| streetView: `&` in key, empty key, unitless or `calc()` size, `viewDiv` | `sitna.streetView` (invalid) | — | admin `task-basic-ui-schema.spec.ts` for the key and width |
| search: no rows | `sitna.search` | `search-control.handler.spec.ts` | `search-ign.spec.ts`: CartoCiudad, no IDENA request |
| search: a type stored under its 1.2 name | `sitna.search`: every legacy name | — | `search-ign.spec.ts`: the type's WFS is asked; admin `task-basic-ui-schema.spec.ts` shows its JSON and saves it unchanged |
| search: a type stored as `true` or `{}` | `sitna.search` (invalid) | — | `search-ign.spec.ts`: not sent, no IDENA request |
| search: admin table and dialog, fields from the layer, Off | — | admin `search-type-settings.spec.ts`, `task-ui-options-editor.spec.ts` | admin `search-types-editor.spec.ts` |
| search: admin custom type with a pattern | — | same | same |
| search: admin rename of a 1.2 name, other settings kept | — | same | same |
| search: `minimumPatternLength` 0 or 2.5, empty `customSearchTypes`, `road`, `share`, `url` | `sitna.search` (invalid) | — | admin `task-basic-ui-schema.spec.ts` for the length |
| search: a named or custom type on a direct WFS layer | `sitna.search`: a SITMUN layer | `search-control.handler.spec.ts` | `search-layer.spec.ts`: GetFeature to the layer, its feature listed |
| search: a type on a proxied layer | same; `SearchTypeProxyCheck` | `search-control.handler.spec.ts` | `search-proxy.spec.ts`: requests on the layer route with the service credentials; left out once the grant is gone |
| search: a type on an INSPIRE WFS (IGN place names), with `outputFormat` `application/geo+json`, path fields and `namespaces` | `sitna.search`: a type on an INSPIRE WFS; a namespace that is not a URI and no namespaces are refused | — | `search-ign-inspire.spec.ts`: the typing and picked GetFeature ask for GeoJSON, their FES 2.0 filters declare the prefixes, names are read from the nested properties |
| search: a type on a blocked layer | same; the profile leaves it out (`TaskBasicService`) | — | `search-layer.spec.ts`: not in the profile |
| search: a layer missing from the profile or not on a WFS | — | same: named type off, custom type dropped | — |
| search: a layer on a WMS service | — (needs the database) | — | `search-layer.spec.ts`: 400 |
| search: a service instead of a layer, no `id`, a profile id string | `sitna.search` (invalid) | — | — |

## Feature info controls

`sitna.featureInfo` and `sitna.multiFeatureInfo` declare `active` and `persistentHighlights` (documented in `TC/control/FeatureInfo.js` and `MultiFeatureInfo.js`), and `share` and `displayElevation`, which SITNA reads but does not document (`FeatureInfoCommons.js`, `MultiFeatureInfo.js`). `displayElevation` uses the elevation `oneOf` above. `sitna.featureInfo` has no `div`: `controlDefaults` sets none.

`modes` (`multiFeatureInfo`) is an object of three booleans, `point`, `polyline` and `polygon`, at least one set. The admin shows each as **Not set**, **Yes** or **No** and stores only the modes set. The viewer merges a stored `modes` over the default `modes` (`multi-feature-info-control.handler.ts`): SITNA turns an absent `polyline` off, so without the merge storing `point: false` would also drop the line mode. A mode as an options object (`active`, `filterStyle`) is not declared, so such a row is listed under **Not sent to the viewer**. The `modes` default, `{"point": {"active": true}, …}`, is the viewer's own value and is not one the admin offers.

| Control | Options | Defaults |
|---|---|---|
| `sitna.featureInfo` | `active`, `persistentHighlights`, `share`, `displayElevation` | none, `false`, none, `{"resolution": 100}` |
| `sitna.multiFeatureInfo` | `div`, `active`, `persistentHighlights`, `share`, `displayElevation`, `modes` | `tc-slot-multifeatureinfo`, `true`, `false`, `true`, `{"resolution": 100}`, every mode `{"active": true}` |

`displayMode`, `styles`, `featureCount` and the other `FeatureInfoCommons` options are not declared: `controlDefaults` sets none of them.

## sitna.threed and sitna.WFSQuery

Both list `div` in `x-sitmun.viewerOnly`.

| Control | Options | Defaults | `viewerOnly` |
|---|---|---|---|
| `sitna.threed` | `baseLayer`, `terrain`, `terrainFallback`, `scenes` | none, IGN's terrain, no fallback, none | `div`, the element SITNA draws the 3D view in. An id the page lacks breaks 3D (`ThreeD.set3D` throws), so the viewer takes it from `controlDefaults` only (`map-configuration.service.ts`, `toViews`) |
| `sitna.WFSQuery` | `displayElevation` | none | `div`: the handler passes no `div` to SITNA (`wfs-query-control.handler.ts`) |

The viewer sends SITNA no 3D control list: SITNA brings into 3D every control that has a 3D module (`TC/view/ThreeD.js`), and a list in `views.threeD.controls` changed nothing in a browser run.

`baseLayer` (`sitna.threed`) names the layer of the 3D basemap, as the `sitmun` row `{"sitmunRef":"layer","id":N,"name":"…"}`. It has no default.

- **Admin**: the 3D View tab has **3D basemap layer**, a search among the WMS and WMTS layers. It warns, and still saves, when the layer's service declares projections without EPSG:4326, or declares none to check (`task-ui-options.component.ts`, `geographicWarning`). A stored layer that was deleted shows its stored name and the warning that it no longer exists; one that exists and is not WMS or WMTS warns of that instead.
- **Save**: checks the shape of the reference only.
- **Profile**: the reference never adds a layer. The layer stays in the profile only when the user's roles already reach it in the territory, and then the task sends `baseLayer` as `layer/<id>`; otherwise the option is left out (`AuthorizationService.pruneProfile`, `ProfileReferences`).
- **Viewer**: builds that layer's SITNA options as it does for a background and sets them as `fallbackLayer` on every WMS and WMTS background (`map-configuration.service.ts`, `toBaseLayers`).
- **SITNA**: in 3D it draws a background itself when the background has EPSG:4326, and its `fallbackLayer` otherwise (`TC/view/ThreeD.js`, `setBaseLayer`). With neither, the globe is blank and the selector greys the background. In the flat map SITNA reads `fallbackLayer` only for a background it cannot draw in the map's projection (`TC/Map.js`, `setBaseLayer`).

### 3D terrain and scenes

`terrain`, `terrainFallback` and `scenes` (`sitna.threed`) name the servers the 3D view takes its relief and its 3D Tiles from. SITNA 4.10 reads them in `views.threeD` (`TC/view/ThreeD.js`, `viewProto.init`).

| Option | Row type | Accepted values | Default |
|---|---|---|---|
| `terrain` | `object` | `{"url", "attribution"?}`; `url` is the folder of a quantized mesh's `layer.json` | `{"url": "https://qm-mdt.idee.es/1.0.0/terrain/", "attribution": "CC BY 4.0 scne.es"}` |
| `terrainFallback` | `array` | `{"type": "QM", "url", "noDataValue"}` items; empty is no fallback | `[]` |
| `scenes` | `array` | one or more of `{"title", "url", "height"?}`; `url` is a 3D Tiles `tileset.json` or its folder | none: the 3D view has no Scenes control |

Every `url` starts with `https://` or with `//`, which follows the viewer's protocol (`$defs/url`).

- **Defaults**: the terrain is IGN's national quantized mesh, and there is no fallback. Both are written in `controlDefaults` `sitna.threed` of `app-config.json`, so the viewer always sends them or the task's own, and `TaskUiSchemaViewerDefaultsTest` keeps schema and viewer equal. SITNA's own defaults differ: Navarra's 5 m terrain (`ThreeD.js:1900-1910`), and IGN's as fallback when `terrainFallback` is absent. The viewer therefore sends `terrainFallback: []` rather than leaving it out.
- **IGN's terrain**: its `layer.json` names the layer `sistema05`, has tiles to level 16, and leaves `attribution` empty (confirmed by fetching it on 2026-12-15). A 5 m grid is inferred from that name, not confirmed by IGN. IGN's conditions of use ask for CC BY 4.0 attribution, and IDEE catalogue records give it as "CC BY 4.0 scne.es". That text is inferred for this service: no record for `qm-mdt.idee.es` itself was found.
- **What SITNA reads**: given `terrainFallback`, empty included, the view builds a `MergeTerrainProvider` from `terrain` and the fallbacks (`ThreeD.js:1920-1942`, `:3162-3163`). That provider asks each in order for a tile and takes the first whose heights are not 0, or the last one's (`MergeTerrainProvider.js:85-122`). The schema declares a field only where 4.10 reads it and uses it; the lines are those of `api-sitna` 4.10.0 under `TC/`.

  | Entry | Field | Read at |
  |---|---|---|
  | `terrain` | `url` | `cesium/MergeTerrainProvider.js:46`, passed to `CesiumTerrainProvider.fromUrl` |
  | fallback | `type` | `view/ThreeD.js:1922` and `:1931`; `cesium/MergeTerrainProvider.js:42` |
  | fallback | `noDataValue` | `view/ThreeD.js:1922`: an entry without it is replaced by SITNA's default fallback |
  | fallback | `url` | `view/ThreeD.js:1927`, then `cesium/MergeTerrainProvider.js:46` |

  | `terrain` | `attribution` | not SITNA: the viewer (`terrain-attribution.ts`) |

  Not declared:
  - `terrain.credit`: SITNA passes it to Cesium (`MergeTerrainProvider.js:47`), but the 3D view removes Cesium's credit container (`ThreeD.js:3316-3319`). In a browser run the credit text was nowhere in the page.
  - `terrain.noDataValue` and `terrain.attributions`: read only without fallbacks (`ThreeD.js:3166-3190`), which the view never reaches. A fallback's `credit` is not copied (`ThreeD.js:1926-1938`).
  - `terrain.type`: without one, SITNA takes an address that contains `WMTS` or `WCS` for that kind of server (`MergeTerrainProvider.js:36`, `:42`), so a quantized mesh address must contain neither.
  - A `WCS` fallback: in browser runs against IGN's WCS (`https://servicios.idee.es/wcs-inspire/mdt`, coverage `Elevacion4258_25`) SITNA drew no relief. A TIFF format fails on every tile with `cesium.createTaskProcessorWorker(...) is not a function` (`OGCTerrainProvider.js:165-171`), so the tile is the ellipsoid, height 0. A PNG, JPEG or GIF is read as one 8-bit band scaled from `lowest` to `highest` (`OGCTerrainProvider.js:454-462`), and IGN stretches each PNG to its own range: Montserrat's summit, 1229 m, read about 3600 m. `x-bil` is fetched as an image. Its fields `layerName`, `coverageName`, `format`, `minLevel`, `maxLevel`, `lowest`, `highest`, `offset` and `constraints` go with it.
  - A `WMTS` fallback: SITNA 4.10 names a `WMTSTerrainProvider` that it does not ship.
- **Attribution**: SITNA removes Cesium's credits, so the viewer shows `terrain.attribution` itself, in SITNA's attribution line under **Others…**, while the 3D view is open (`terrain-attribution.ts`). A terrain the task stores replaces the default whole, so it shows its own attribution or none.
- **Order of fallbacks**: any order loads. SITNA 4.10 gave the ellipsoid for a tile whose server had it with heights of 0 (sea) when no later server gave it (`MergeTerrainProvider.js:85-122`); Cesium could then not refine that tile's children, and the 3D view never finished loading, its **2D** button disabled. The viewer's patch of `api-sitna` gives the server's own tile instead (`patches/api-sitna@4.10.0.patch`). Order still decides which server's heights a tile takes.
- **Scenes**: `scenes` becomes `controls3D.scenes.list` (`TC/control/Scenes.js`), a control that exists only in the 3D view. `visible` and `opacity` are not declared: SITNA 4.10 loads no scene from a configured `visible`, and passes no `opacity` when the user shows one (`setSceneVisibility`). `title` is one text; SITNA also takes one per language. SITNA adds the control when the 3D view first opens, collapsed under **3D Scenes** at the end of the viewer's Layers panel.
- **Admin**: the 3D View tab has **Terrain**, an address and an attribution, and **Fallback terrains** and **Scenes**, lists of items that are added, removed and dragged into order. A fallback's **Type** has one value, QM, on which a new fallback starts. **Terrain** shows the default under its description, as "The viewer uses …"; **Fallback terrains** says that with none listed the 3D view asks no other server. An option whose value is an array of closed objects is edited as such a list (`task-ui-options-editor.ts`, `listField`).
- **Save and profile**: the rows are checked against the schema and sent as stored. They hold no SITMUN reference.
- **Viewer**: `toViews` takes each option from the first 3D task that stores it, else from `controlDefaults`; a stored value replaces the default whole (`map-configuration.service.ts`).

`displayElevation` (`sitna.WFSQuery`) is read by SITNA but not documented (`TC/control/WFSQuery.js`). It uses the elevation `oneOf` above. With a value, the download of query results offers **Include elevations**. With none, and no map elevation, it offers none. `styles` and `highlightStyles` are not declared: `controlDefaults` sets neither.

Ticked, **Include elevations** adds a height to every position, from SITNA's default elevation services (IGN Spain's `api-processes.idee.es` in the GeoServer test). SITNA 4.10 failed to open the download dialog when the elevation options had no `resolution`, as with `true`. The viewer's patch of `api-sitna` fixes that (`patches/api-sitna@4.10.0.patch`, `FeatureDownloadDialog.js`).

The files are `releases/1.3.1/task-ui/<control>.schema.json`; `ShippedTaskUiSchemas` lists every shipped control for the backend tests.

An option's `default` is the value used when the task stores none. The admin shows it and never stores it:
- as a text field's starting value; left on its default, or emptied, the field stores no row;
- as the hint of the **Viewer default** choice;
- as a select's starting value, named for example "Portrait (default)". A select left on, or set back to, its default stores no row.

A top-level option's `default` is the control's entry in `controlDefaults` of `sitmun-viewer/src/assets/config/app-config.json`, and `TaskUiSchemaViewerDefaultsTest` fails when the two differ. A key in `x-sitmun.viewerOnly` is left out of the comparison, and must not be a declared option. A sub-option's `default` is SITNA's own, as `legend.orientation` is in `TC/control/PrintMap.js`.

## sitna.WFSEdit layers

`sitna.WFSEdit` declares no layer. The viewer's layer list holds the loaded layers the profile marks `editable` (`wfs-edit-control.handler.ts`). See [Layer write access](layer-write-access.md).

## sitna.dataLoader

| Option | Row type | Accepted values |
|---|---|---|
| `div` | `string` | an element id; default `tc-slot-xdata` |
| `enableDragAndDrop` | `boolean` | default `true` |
| `wmsSuggestions` | `array` | one or more groups `{"group"?: text, "items": [{"name": text, "url": {"sitmunRef":"service","id":N,"name"?: text}}, …]}`, each with one or more items |

A suggestion names a SITMUN service, never a typed address. Saving answers 400 when the service exists and is not a WMS. A suggestion of a deleted service is saved, left out of the profile, and shown in the admin with the stored service name and a warning. The admin edits the suggestions as a table (`x-sitmun-editor` `groupedRows`): one row per suggestion, with the name shown, the service, searched among the WMS services, and an optional group; rows are reordered by dragging. The search lists proxied and blocked services apart, and the admin warns when one is chosen.

Only direct services are suggested: services neither proxied nor blocked (`ProfileReferences.isDirect`). A task brings the direct services its suggestions name into the profile, as it brings its own service (`TaskOptionReferences`, `AuthorizationService`), so everyone who has the task gets them. The profile sends `url` as `service/<id>`, and the viewer replaces it with the service's stored URL (`dataloader-control.handler.ts`). A suggestion of a proxied or blocked service is left out of the profile; the viewer also leaves out a group left with none. Saving does not refuse such a suggestion, since the service can be changed later: it is sent again once the service is direct.

A proxied service is not suggested because SITNA's panel lists every layer of the capabilities it reads, while the proxy answers only for the layers the user reaches. Suggesting proxied services, such as intranet ones, needs the proxy to rewrite capabilities to those layers first. The user can still type any WMS address in the panel; suggestions are a list kept by operators, not a limit.

`wmsSuggestions` stored as typed addresses (the 1.3.0 shape) is not sent and shows under **Not sent to the viewer** until removed.
