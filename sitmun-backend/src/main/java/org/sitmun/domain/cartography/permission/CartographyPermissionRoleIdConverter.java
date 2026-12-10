package org.sitmun.domain.cartography.permission;

import java.io.Serializable;
import org.springframework.data.rest.webmvc.spi.BackendIdConverter;
import org.springframework.stereotype.Component;

/** Request id {@code <permission>-<role>} of a {@link CartographyPermissionRole}. */
@Component
public class CartographyPermissionRoleIdConverter implements BackendIdConverter {

  @Override
  public Serializable fromRequestId(String id, Class<?> entityType) {
    return id == null ? null : CartographyPermissionRole.Key.parse(id);
  }

  @Override
  public String toRequestId(Serializable id, Class<?> entityType) {
    return id.toString();
  }

  @Override
  public boolean supports(Class<?> type) {
    return CartographyPermissionRole.class.equals(type);
  }
}
