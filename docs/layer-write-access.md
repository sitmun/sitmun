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
| Viewer | WFS Edit hides its edit toggle, and selects no layer, for a profile layer that is not `editable`. This is feedback only: the proxy is the boundary | `wfs-edit-control.handler.ts` |

Gap (inferred, not verified in a browser): the admin offers for WFS Edit a layer whose WFS is its spatial selection service while its own service is a WMS. The proxy matches a layer path only to the layer's own service (`ServiceResourceAccessValidator`), so a `Transaction` for that layer through the spatial selection service is refused even with `readWrite`.
