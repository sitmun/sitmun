import { Injectable, Injector } from '@angular/core';

import { RestService } from '@app/core/hal/rest/rest.service';

import { CartographyGroupRole } from '../models/cartography-group-role.model';

/** Roles on layer permissions, with their access level. */
@Injectable()
export class CartographyGroupRoleService extends RestService<CartographyGroupRole> {
  constructor(injector: Injector) {
    super(CartographyGroupRole, 'cartography-group-roles', injector);
  }

  /** A link to the role on a permission, by its `<permission>-<role>` key. */
  proxyByKey(key: string): CartographyGroupRole | null {
    // The path id is the composite key; createProxy only appends it to the collection URL.
    return this.createProxy(key as unknown as number);
  }
}
