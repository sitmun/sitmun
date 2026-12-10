package org.sitmun.domain.task;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.sitmun.domain.DomainConstants.Services;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.task.ui.SitmunReferences;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.RowResult;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.data.rest.core.RepositoryConstraintViolationException;
import org.springframework.stereotype.Component;
import org.springframework.validation.Errors;

/**
 * Rejects basic task rows that the UI control's options schema does not accept. Runs after {@link
 * TaskBasicValidator}, which reports rows that are not {@code {name, type, value}} triples.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE)
@RequiredArgsConstructor
public class TaskBasicControlValidator implements TaskValidator {

  private final TaskUiOptionsChecker checker;
  private final CartographyRepository cartographyRepository;
  private final ServiceRepository serviceRepository;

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
      } else if (TaskUiOptionsChecker.REF_CARTOGRAPHY.equals(result.reference())
          && !namesLayerWithWfs(result.value())) {
        errors.rejectValue(
            "properties",
            "parameters.layerWithoutWfs",
            new Object[] {result.name(), task.getUi().getName()},
            String.format(
                "[%s] names a layer without a WFS for %s", result.name(), task.getUi().getName()));
      } else {
        for (Integer id : SitmunReferences.ids(result.value(), TaskUiOptionsChecker.REF_SERVICE)) {
          if (!namesWmsService(id)) {
            errors.rejectValue(
                "properties",
                "parameters.serviceNotWms",
                new Object[] {result.name(), id, task.getUi().getName()},
                String.format(
                    "[%s] names service %d, which is not a WMS service, for %s",
                    result.name(), id, task.getUi().getName()));
          }
        }
      }
    }
    if (errors.hasErrors()) {
      throw new RepositoryConstraintViolationException(errors);
    }
  }

  /** The layer exists and has a WFS: its own service, or its spatial selection service. */
  private boolean namesLayerWithWfs(Object value) {
    if (!(value instanceof Map<?, ?> ref) || !(ref.get("id") instanceof Number id)) {
      return false;
    }
    return cartographyRepository
        .findById(id.intValue())
        .filter(TaskBasicControlValidator::hasWfs)
        .isPresent();
  }

  /** The service exists and is a WMS: dataLoader suggestions add WMS layers. */
  private boolean namesWmsService(Integer id) {
    return serviceRepository
        .findById(id)
        .filter(service -> Services.TYPE_WMS.equalsIgnoreCase(service.getType()))
        .isPresent();
  }

  @SuppressWarnings("deprecation")
  private static boolean hasWfs(Cartography cartography) {
    return Services.isWfsService(cartography.getService())
        || Services.isWfsService(cartography.getSpatialSelectionService());
  }
}
