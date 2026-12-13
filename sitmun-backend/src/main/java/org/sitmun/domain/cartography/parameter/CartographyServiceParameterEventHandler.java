package org.sitmun.domain.cartography.parameter;

import jakarta.validation.constraints.NotNull;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ParameterRowValidator;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.data.rest.core.annotation.HandleBeforeCreate;
import org.springframework.data.rest.core.annotation.HandleBeforeSave;
import org.springframework.data.rest.core.annotation.RepositoryEventHandler;
import org.springframework.stereotype.Component;

@Component
@RepositoryEventHandler
public class CartographyServiceParameterEventHandler {

  public static final String PROXIED_REQUIRED =
      "Layer service parameters require a proxied service. Remove them before turning proxy off.";

  private final ParameterRowValidator validator;

  public CartographyServiceParameterEventHandler(ParameterRowValidator validator) {
    this.validator = validator;
  }

  @HandleBeforeCreate
  public void handleBeforeCreate(@NotNull CartographyServiceParameter parameter) {
    requireProxiedService(parameter);
    parameter.keepRuleWhenOmitted();
    validator.check(parameter);
  }

  @HandleBeforeSave
  public void handleBeforeSave(@NotNull CartographyServiceParameter parameter) {
    requireProxiedService(parameter);
    parameter.keepRuleWhenOmitted();
    validator.check(parameter);
  }

  static void requireProxiedService(CartographyServiceParameter parameter) {
    Cartography cartography = parameter.getCartography();
    Service service = cartography == null ? null : cartography.getService();
    if (service == null || !Boolean.TRUE.equals(service.getIsProxied())) {
      throw new BusinessRuleException(ProblemTypes.DATA_INTEGRITY_VIOLATION, PROXIED_REQUIRED);
    }
  }
}
