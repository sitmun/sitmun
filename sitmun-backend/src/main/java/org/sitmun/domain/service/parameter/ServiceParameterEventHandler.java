package org.sitmun.domain.service.parameter;

import jakarta.validation.constraints.NotNull;
import org.sitmun.authorization.proxy.parameter.ProxiedOnly;
import org.sitmun.domain.service.Service;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.data.rest.core.annotation.HandleBeforeCreate;
import org.springframework.data.rest.core.annotation.HandleBeforeSave;
import org.springframework.data.rest.core.annotation.RepositoryEventHandler;
import org.springframework.stereotype.Component;

@Component
@RepositoryEventHandler
public class ServiceParameterEventHandler {

  public static final String TYPE_NOT_ALLOWED = "Parameter type %s is not allowed on a %s service.";

  private final ParameterRowValidator validator;

  public ServiceParameterEventHandler(ParameterRowValidator validator) {
    this.validator = validator;
  }

  @HandleBeforeCreate
  public void handleBeforeCreate(@NotNull ServiceParameter parameter) {
    requireProxiedService(parameter);
    parameter.keepRuleWhenOmitted();
    validator.check(parameter);
  }

  @HandleBeforeSave
  public void handleBeforeSave(@NotNull ServiceParameter parameter) {
    requireProxiedService(parameter);
    parameter.keepRuleWhenOmitted();
    validator.check(parameter);
  }

  private static void requireProxiedService(ServiceParameter parameter) {
    Service service = parameter.getService();
    if (service != null
        && !Boolean.TRUE.equals(service.getIsProxied())
        && ProxiedOnly.row(parameter.getName(), parameter.getValue())) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION, ProxiedOnly.ROW.formatted(parameter.getName()));
    }
  }
}
