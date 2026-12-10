# UI control options schema

A basic task stores its options as rows `{name, type, value}` in `STM_TASK.TAS_PARAMS`. Since 1.3.1, the UI control the task uses (`STM_TSK_UI`) can declare which rows it accepts, as a closed JSON Schema in `TUI_SCHEMA`.

| `TUI_SCHEMA` | Admin | Backend on save | Client profile |
|---|---|---|---|
| `NULL` | **Parameters** grid, free rows | type and value checks only | every row with a value |
| set | a tab named after the control, fields generated from the schema | rows checked against the schema; 400 on any problem | only rows the schema accepts |

Only database upgrades write the column. The REST API returns it read-only (`GET /api/task-uis/{id}`), and the admin shows it on the control's **Options schema** tab.

## Shape

The canonical file for `sitna.printMap` is `sitmun-backend/src/main/resources/task-ui/sitna.printMap.schema.json`; the changesets in `releases/1.3.1.yaml` carry a minified copy, and `TaskUiSchemaChangelogTest` keeps them equal. Every schema must meet `task-ui/sitmun-ui-schema.meta.json`. A schema that does not is treated as accepting no row.

- The top level is `type: object`, `additionalProperties: false`. Each property is one option, that is, one row name.
- `x-sitmun`: `owner` (`sitmun` or `installation`), `version`, and `order`, the order the admin shows the options in.
- `x-sitmun-types` on each option: the row types it may be stored as.
- `x-sitmun-refs` on an option that accepts `sitmun` rows: the references it allows. Only `application.logo` exists.
- Value keywords: `type`, `enum`, `pattern`, `minimum`, `maximum`, `items`, `uniqueItems`, `properties`, `additionalProperties: false`, `required`, `oneOf`, `$ref` to `#/$defs/…`, `default`, `title`, `description`. `format` is not allowed, so the backend (networknt) and the admin (ajv) apply the same rules.
- `title` and `description` hold admin translation keys.

## Checks per row

A row is accepted when:

1. its name is a declared option, and no earlier row has the same name;
2. its type is listed in the option's `x-sitmun-types`;
3. its value reads as that type (a `null` row stores JSON `null`, not the text `"null"`);
4. for a `sitmun` row, its `sitmunRef` is listed in `x-sitmun-refs`;
5. the value meets the option's schema.

The cases both implementations are tested against are in `sitmun-backend/src/test/resources/task-ui/sitna.printMap.cases.json`.

## The `sitmun` row type

`{"name":"logo","type":"sitmun","value":"{\"sitmunRef\":\"application.logo\"}"}` asks the backend for a value at profile time. `application.logo` becomes the application's logo URL. When the application has none, the option is left out and the viewer's default applies.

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

`ElevationOptions.services` is not declared. The viewer merges a stored row over `controlDefaults` key by key, so a stored `displayElevation` replaces the default `{"resolution": 100}` whole (`control-handler-base.ts`, `mergeWithParameters`).

| Control | Options | Defaults |
|---|---|---|
| `sitna.measure` | `div`, `displayElevation` | `tc-slot-measure`, `{"resolution": 100}` |
| `sitna.drawMeasureModify` | `div`, `displayElevation` | `tc-slot-drawmeasuremodify`, `{"resolution": 100}` |
| `sitna.WFSEdit` | `div`, `downloadElevation`, `highlightChanges`, `showOriginalFeatures`, `snapping` (booleans) | `tc-slot-wfsedit`, `true`; the three booleans have none |

`styles`, `layer`, `mode` and `snapping` of the measure controls are not declared: `controlDefaults` sets none of them.

## Feature info controls

`sitna.featureInfo` and `sitna.multiFeatureInfo` declare `active` and `persistentHighlights` (documented in `TC/control/FeatureInfo.js` and `MultiFeatureInfo.js`), and `share` and `displayElevation`, which SITNA reads but does not document (`FeatureInfoCommons.js`, `MultiFeatureInfo.js`). `displayElevation` uses the elevation `oneOf` above. `sitna.featureInfo` has no `div`: `controlDefaults` sets none.

`modes` (`multiFeatureInfo`) is an object of three booleans, `point`, `polyline` and `polygon`, at least one set. The admin shows each as **Not set**, **Yes** or **No** and stores only the modes set. The viewer merges a stored `modes` over the default `modes` (`multi-feature-info-control.handler.ts`): SITNA turns an absent `polyline` off, so without the merge storing `point: false` would also drop the line mode. A mode as an options object (`active`, `filterStyle`) is not declared, so such a row is listed under **Not sent to the viewer**. The `modes` default, `{"point": {"active": true}, …}`, is the viewer's own value and is not one the admin offers.

| Control | Options | Defaults |
|---|---|---|
| `sitna.featureInfo` | `active`, `persistentHighlights`, `share`, `displayElevation` | none, `false`, none, `{"resolution": 100}` |
| `sitna.multiFeatureInfo` | `div`, `active`, `persistentHighlights`, `share`, `displayElevation`, `modes` | `tc-slot-multifeatureinfo`, `true`, `false`, `true`, `{"resolution": 100}`, every mode `{"active": true}` |

`displayMode`, `styles`, `featureCount` and the other `FeatureInfoCommons` options are not declared: `controlDefaults` sets none of them.

The canonical files are `task-ui/<control>.schema.json`; `ShippedTaskUiSchemas` lists every shipped control for the backend tests.

An option's `default` is the value used when the task stores none. The admin shows it and never stores it:
- as a text field's starting value; left on its default, or emptied, the field stores no row;
- as the hint of the **Viewer default** choice;
- as a select's starting value, named for example "Portrait (default)". A select left on, or set back to, its default stores no row.

A top-level option's `default` is the control's entry in `controlDefaults` of `sitmun-viewer/src/assets/config/app-config.json`, and `TaskUiSchemaViewerDefaultsTest` fails when the two differ. A sub-option's `default` is SITNA's own, as `legend.orientation` is in `TC/control/PrintMap.js`.
