package org.sitmun.domain.cartography.parameter;

import jakarta.validation.constraints.NotNull;
import org.sitmun.domain.service.parameter.ParameterRowValidator;
import org.springframework.data.rest.core.annotation.HandleBeforeCreate;
import org.springframework.data.rest.core.annotation.HandleBeforeSave;
import org.springframework.data.rest.core.annotation.RepositoryEventHandler;
import org.springframework.stereotype.Component;

@Component
@RepositoryEventHandler
public class CartographyParameterEventHandler {

  private final ParameterRowValidator validator;

  public CartographyParameterEventHandler(ParameterRowValidator validator) {
    this.validator = validator;
  }

  @HandleBeforeCreate
  public void handleBeforeCreate(@NotNull CartographyParameter parameter) {
    validator.check(parameter);
  }

  @HandleBeforeSave
  public void handleBeforeSave(@NotNull CartographyParameter parameter) {
    validator.check(parameter);
  }
}
