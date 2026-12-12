import { Resource } from '@app/core/hal/resource/resource.model';

import { Role } from '../../role/models/role.model';
import { CartographyGroup } from './cartography-group.model';

/** Access a role has to the layers of a layer permission. */
export const CARTOGRAPHY_ACCESS = ['read', 'readWrite'] as const;
export type CartographyAccess = (typeof CARTOGRAPHY_ACCESS)[number];

/** A role on a layer permission (STM_ROL_GGI); its path id is `<permission>-<role>`. */
export class CartographyGroupRole extends Resource {
  public permission: CartographyGroup | string;
  public role: Role | string;
  public access: CartographyAccess;
}

export class CartographyGroupRoleProjection extends Resource {
  /** `<permission>-<role>`, the id in the resource path. */
  public key: string;
  public permissionId: number;
  public permissionName: string;
  public permissionType: string;
  public roleId: number;
  public roleName: string;
  public roleDescription: string;
  public access: CartographyAccess;
}
