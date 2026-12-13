package org.sitmun.domain.cartography.permission;

import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

@Tag(name = "cartography group role")
@RepositoryRestResource(
    collectionResourceRel = "cartography-group-roles",
    path = "cartography-group-roles",
    excerptProjection = CartographyPermissionRoleProjection.class)
public interface CartographyPermissionRoleRepository
    extends JpaRepository<CartographyPermissionRole, CartographyPermissionRole.Key> {}
