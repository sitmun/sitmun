package org.sitmun.domain.cartography.permission;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.rest.core.config.Projection;

@Projection(name = "view", types = CartographyPermissionRole.class)
public interface CartographyPermissionRoleProjection {

  /** {@code <permission>-<role>}, the id in the resource path. */
  @Value("#{target.id.toString()}")
  String getKey();

  @Value("#{target.permission.id}")
  Integer getPermissionId();

  @Value("#{target.permission.name}")
  String getPermissionName();

  @Value("#{target.permission.type}")
  String getPermissionType();

  @Value("#{target.role.id}")
  Integer getRoleId();

  @Value("#{target.role.name}")
  String getRoleName();

  @Value("#{target.role.description}")
  String getRoleDescription();

  @Value("#{target.access}")
  String getAccess();
}
