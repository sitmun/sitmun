package org.sitmun.domain.task;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.sitmun.domain.DomainConstants.Services;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.task.ui.SitmunReferences;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.LayerRule;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.RowResult;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.data.rest.core.RepositoryConstraintViolationException;
import org.springframework.stereotype.Component;
import org.springframework.validation.Errors;

/**
 * Rejects basic task rows that the UI control's options schema does not accept. Runs after {@link
 * TaskBasicValidator}, which reports rows that are not {@code {name, type, value}} triples. A
 * reference to a record that does not exist is not refused: a layer or service may be deleted while
 * a task names it, and the profile then leaves it out.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE)
@RequiredArgsConstructor
public class TaskBasicControlValidator implements TaskValidator {

  private final TaskUiOptionsChecker checker;
  private final ServiceRepository serviceRepository;
  private final CartographyRepository cartographyRepository;

  @Override
  public boolean accept(Task task) {
    return isLegacyBasicTask(task) && task.getUi() != null && task.getUi().getSchema() != null;
  }

  @Override
  public void validate(Task task) throws RepositoryConstraintViolationException {
    Object parameters =
        task.getProperties() == null ? null : task.getProperties().get(PROPERTY_PARAMETERS);
    if (!(parameters instanceof List<?> rows)) {
      return;
    }
    Errors errors = init(task);
    for (RowResult result : checker.check(task.getUi().getSchema(), rows)) {
      if (!result.accepted() && result.name() != null) {
        errors.rejectValue(
            "properties",
            "parameters.notDeclared",
            new Object[] {result.name(), task.getUi().getName()},
            String.format(
                "[%s] %s for %s", result.name(), result.problem(), task.getUi().getName()));
      } else {
        for (Integer id : SitmunReferences.ids(result.value(), TaskUiOptionsChecker.REF_SERVICE)) {
          if (namesOtherService(id)) {
            errors.rejectValue(
                "properties",
                "parameters.serviceNotWms",
                new Object[] {result.name(), id, task.getUi().getName()},
                String.format(
                    "[%s] names service %d, which is not a WMS service, for %s",
                    result.name(), id, task.getUi().getName()));
          }
        }
        LayerRule rule = result.layerRule();
        for (Integer id : SitmunReferences.ids(result.value(), TaskUiOptionsChecker.REF_LAYER)) {
          if (rule != null && namesOtherLayer(id, rule)) {
            errors.rejectValue(
                "properties",
                "parameters.layerServiceType",
                new Object[] {result.name(), id, String.join(" or ", rule.serviceTypes())},
                String.format(
                    "[%s] names layer %d, whose service is not a %s service, for %s",
                    result.name(),
                    id,
                    String.join(" or ", rule.serviceTypes()),
                    task.getUi().getName()));
          }
        }
      }
    }
    if (errors.hasErrors()) {
      throw new RepositoryConstraintViolationException(errors);
    }
  }

  /**
   * The service exists and is not a WMS: dataLoader suggestions add WMS layers. A service that does
   * not exist is not refused, as it may be deleted while a suggestion names it.
   */
  private boolean namesOtherService(Integer id) {
    return serviceRepository
        .findById(id)
        .filter(service -> !Services.TYPE_WMS.equalsIgnoreCase(service.getType()))
        .isPresent();
  }

  /**
   * The layer exists and its service type is not one the option's {@code x-sitmun-layer} accepts. A
   * layer that does not exist is not refused, as it may be deleted while a task names it.
   */
  private boolean namesOtherLayer(Integer id, LayerRule rule) {
    return cartographyRepository
        .findById(id)
        .filter(layer -> layer.getService() == null || !rule.accepts(layer.getService().getType()))
        .isPresent();
  }
}
