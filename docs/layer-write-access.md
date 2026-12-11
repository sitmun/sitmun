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
| `show` | GetFeatureInfo, WFS Query and WFS Edit show the field. Hidden is not removed: GetFeature and GetFeatureInfo responses still carry every field, so a user who can read the layer can read a hidden field's value | viewer |
| `edit` | WFS Edit lets the user change it; a shown field without it is read only | proxy, viewer |
| `required` | an insert must give a value, and an update may not empty it | proxy |
| `default` | a value or system variable such as `#{USER_NAME}`, written by the proxy; a value the user sends for it is dropped | proxy |
| `setOn` | `create` (insert only) or `createAndUpdate` | proxy |

A layer with no `INFO` rows has no field rules. On a layer with rules, the proxy reads the feature type's namespace and geometry names from DescribeFeatureType (trying WFS 2.0.0, 1.1.0, then 1.0.0) and refuses a `Transaction` whose names do not resolve to that namespace and a listed field or a geometry, or when the schema cannot be read. An update may name a property without a prefix, as OpenLayers writes it. Values for a field without `edit` or with a default are dropped, and an update left with nothing to change is refused. The layer name must carry the prefix the viewer writes (`cat:municipis`): the proxy matches a `Transaction`'s type names to the saved layer names as written. The profile sends `show`, `edit` and `required`; `default` and `setOn` stay on the server. A row's name and label reach the viewer even without `show`. Sources: `TransactionFieldPolicy`, `TransactionFields`, `ProfileMapper.mapFeatureInfoFields`, `wfs-edit-control.handler.ts`, `wfs-query-control.handler.ts`, `feature-info-fields.ts`.
