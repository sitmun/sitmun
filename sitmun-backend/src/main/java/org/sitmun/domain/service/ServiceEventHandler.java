package org.sitmun.domain.service;

import jakarta.validation.constraints.NotNull;
import java.util.ArrayList;
import java.util.List;
import org.sitmun.authorization.proxy.parameter.ProxiedOnly;
import org.sitmun.authorization.proxy.parameter.StoredRows;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterEventHandler;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.service.parameter.ServiceParameterRepository;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.data.rest.core.annotation.HandleBeforeCreate;
import org.springframework.data.rest.core.annotation.HandleBeforeSave;
import org.springframework.data.rest.core.annotation.RepositoryEventHandler;
import org.springframework.stereotype.Component;

@Component
@RepositoryEventHandler
public class ServiceEventHandler {

  static final String AUTH_NONE = "None";

  public static final String TYPE_CHANGE_DISABLES =
      "A %s service ignores these parameters: %s. Remove them before changing the type.";

  private final CartographyServiceParameterRepository cartographyServiceParameterRepository;
  private final ServiceParameterRepository serviceParameterRepository;

  public ServiceEventHandler(
      CartographyServiceParameterRepository cartographyServiceParameterRepository,
      ServiceParameterRepository serviceParameterRepository) {
    this.cartographyServiceParameterRepository = cartographyServiceParameterRepository;
    this.serviceParameterRepository = serviceParameterRepository;
  }

  @HandleBeforeCreate
  public void handleBeforeCreate(@NotNull Service service) {
    if (service.getPassword() != null && service.getPassword().isEmpty()) {
      service.setPassword(null);
    }
    forceProxiedWhenAuthenticated(service);
  }

  @HandleBeforeSave
  public void handleBeforeSave(@NotNull Service service) {
    keepPassword(service);
    forceProxiedWhenAuthenticated(service);
    if (!Boolean.TRUE.equals(service.getIsProxied())
        && service.getId() != null
        && cartographyServiceParameterRepository.existsByCartography_Service_Id(service.getId())) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          CartographyServiceParameterEventHandler.PROXIED_REQUIRED);
    }
    requireProxiedRows(service);
    requireParameterTypes(service);
  }

  private void requireProxiedRows(Service service) {
    if (Boolean.TRUE.equals(service.getIsProxied()) || service.getId() == null) {
      return;
    }
    List<String> rows =
        serviceParameterRepository.findByService_Id(service.getId()).stream()
            .filter(row -> ProxiedOnly.row(row.getName(), row.getValue()))
            .map(ServiceParameter::getName)
            .sorted()
            .toList();
    if (!rows.isEmpty()) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          ProxiedOnly.SWITCH_OFF.formatted(String.join(", ", rows)));
    }
  }

  /**
   * Refuses a type change that turns working rows off. Rows the stored type already ignored, as on
   * a TC service, stay as they are and keep the service savable.
   */
  private void requireParameterTypes(Service service) {
    if (service.getId() == null) {
      return;
    }
    List<String> disabled = new ArrayList<>();
    for (ServiceParameter row : serviceParameterRepository.findByService_Id(service.getId())) {
      if (disables(service, row.getType())) {
        disabled.add(row.getName() + " (" + row.getType() + ")");
      }
    }
    for (CartographyServiceParameter row :
        cartographyServiceParameterRepository.findByCartography_Service_Id(service.getId())) {
      if (disables(service, row.getType())) {
        disabled.add(row.getName() + " (" + row.getType() + ", layer)");
      }
    }
    if (!disabled.isEmpty()) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          TYPE_CHANGE_DISABLES.formatted(service.getType(), String.join(", ", disabled)));
    }
  }

  /** A null stored type, on a service not loaded from the database, counts every row as working. */
  private static boolean disables(Service service, String rowType) {
    boolean working =
        service.getStoredType() == null
            || !StoredRows.operations(service.getStoredType(), rowType).isEmpty();
    return working && StoredRows.operations(service.getType(), rowType).isEmpty();
  }

  private static void keepPassword(Service service) {
    if (service.getPassword() == null) {
      service.setPassword(service.getStoredPassword());
    } else if (service.getPassword().isEmpty()) {
      service.setPassword(null);
    }
  }

  private static void forceProxiedWhenAuthenticated(Service service) {
    String mode = service.getAuthenticationMode();
    if (mode != null && !mode.isBlank() && !AUTH_NONE.equals(mode)) {
      service.setIsProxied(true);
    }
  }
}
