# Layer write access

A role reaches a layer through a layer permission. Each (permission, role) link has an access level, stored in `STM_ROL_GGI.RGG_ACCESS`:

| Value | Meaning |
|---|---|
| `read` | the role sees and queries the permission's layers. Links that existed before 1.3.1 get this value |
| `readWrite` | `read`, and the role may send WFS `Transaction` requests for those layers through the proxy |

When a layer reaches a user through several permissions, the highest level wins. The admin sets the level in the **Access** column of the permission's **Roles** tab (`/api/cartography-group-roles`, id `<permission>-<role>`). Roles linked through the older `/api/cartography-groups/{id}/roles` association get `read`.

## Where it is enforced

| Layer | Behavior | Source |
|---|---|---|
| Proxy | A WFS `Transaction` on the layer path `/proxy/{app}/{territory}/WFS/{service}/{layer}` is refused unless a role of the user in that application and territory reaches the layer with `readWrite`. A `Transaction` on the service path is refused for everyone, as before | `ServiceResourceAccessValidator`, `OgcLayerAccess.allowCartography` |
| Profile | A layer the user reaches with `readWrite` has `"editable": true`. Others omit the key | `AuthorizationService.buildProfile`, `ProfileMapper.completeLayers` |
| Viewer | WFS Edit lists, selects and shows the edit toggle only for loaded profile layers marked `editable`. This is feedback only: the proxy is the boundary | `wfs-edit-control.handler.ts` |

## Field settings

A layer's `INFO` rows (**Feature information** in the admin) also govern its fields. Each row's `options` JSON may hold:

| Key | Meaning | Enforced by |
|---|---|---|
| `show` | the field is readable: reads return it, and a read may filter or sort on it. GetFeatureInfo, WFS Query and WFS Edit show it. A field without `show` is removed from every read; see below | proxy, viewer |
| `edit` | WFS Edit lets the user change it; a shown field without it is read only. The admin form ticks `show` with `edit` and unticks `edit` with `show`; a row stored with `edit` but no `show` (through the API, or before this rule) is write-only: WFS Edit offers an empty input and reads never return the value | admin, proxy, viewer |

A layer with no `INFO` rows has no field rules. On a layer with rules, the proxy reads the feature type's namespace and geometry names from DescribeFeatureType (trying WFS 2.0.0, 1.1.0, then 1.0.0) and refuses a `Transaction` whose names do not resolve to that namespace and a listed field or a geometry, or when the schema cannot be read. An update may name a property without a prefix, as OpenLayers writes it. Values for a field without `edit` are dropped, and an update left with nothing to change is refused. The proxy matches a `Transaction`'s type names to the saved layer names as written, so the layer name carries the prefix the viewer writes (`cat:municipis`). A layer saved without a prefix also matches the service's prefix when it is the only one the service declares in `NAMESPACES`. An update property names one field. The profile sends `show` and `edit`. No field is required, and the proxy writes no value of its own. A row's name and label reach the viewer even without `show`. Sources: `TransactionFieldPolicy`, `TransactionFields`, `ProfileMapper.mapFeatureInfoFields`, `wfs-edit-control.handler.ts`, `wfs-query-control.handler.ts`, `feature-info-fields.ts`.

### Reads

On the layer path of a layer with rules, the proxy returns only the readable fields: those with `show`, and the geometry (DescribeFeatureType's geometry properties and rows whose format is `Geometry`). The same set applies to every user, whatever the access level.

| Request | What the proxy does |
|---|---|
| GetFeature (GET) | sets `PROPERTYNAME` to the readable fields when the request has none; refuses a `PROPERTYNAME`, `SORTBY` or `FILTER` that names another field, more than one type name, and `CQL_FILTER` |
| GetFeature (POST) | adds a `PropertyName` per readable field to each `Query` that has none in the namespace its WFS version reads (taken from the root element); refuses a body whose `PropertyName`, `XlinkPropertyName`, `ValueReference` or `valueReference` attribute, in any namespace, names another field, or that calls the `property` function |
| GetPropertyValue | allowed only for a readable `valueReference`, with the same checks on filters and sort |
| Other WFS operations (`LockFeature`, `GetFeatureWithLock`…) | refused |
| GetFeatureInfo | `INFO_FORMAT` (WMTS: `INFOFORMAT`) must be JSON or GML; `SORTBY` names only readable fields; `STYLES` names only the layer's styles. The middleware keeps the readable properties and the geometry of each feature; a body that is not a GeoJSON or GML feature collection, or an exception report, becomes a 502 |
| DescribeFeatureType | the middleware keeps only the properties with `show` or `edit` and the geometry properties; a body that is not an XML Schema, or an exception report, becomes a 502 |
| GetMap | only an image format other than SVG; `SORTBY` names only readable fields; `STYLES` names only the layer's styles |
| Any request | `CQL_FILTER` is refused; `FILTER` may name only readable fields; with no readable field, GetFeature, GetPropertyValue and GetFeatureInfo are refused |
| Update, Delete | must pick features by id (`ResourceId`, `FeatureId`, `GmlObjectId`); a filter on a field's value is refused. A layer's `NARROW` `FILTER` row is written in after this check |
| Service path | GetFeature, GetFeatureInfo, DescribeFeatureType and other WFS reads naming a layer with rules are refused: only the layer path applies the rules |

Not covered here: GetMap styles are served as the upstream defines them. A service that is reachable without the proxy bypasses all of this. Sources: `FieldReads`, `TransactionFieldPolicy.readable`, `TransactionFieldPolicy.describable`, `OgcLayerAccess.exposesFields`, `ProxyConfigurationService.readableFields`, `FeatureInfoFieldsResponseDecorator`, `FeatureTypeFieldsResponseDecorator`.
