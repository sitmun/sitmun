package org.sitmun.authorization.client.service;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jetbrains.annotations.Nullable;
import org.sitmun.authorization.client.dto.TaskDto;
import org.sitmun.authorization.client.service.support.BasicParameterValueConverter;
import org.sitmun.authorization.client.service.support.BasicParameterValueType;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.parameter.TaskParameter;
import org.sitmun.domain.task.parameter.TaskParameterProcessor;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.RowResult;
import org.sitmun.domain.territory.Territory;
import org.sitmun.infrastructure.util.ParameterValidator;
import org.springframework.stereotype.Component;

/**
 * Service for mapping basic tasks to DTOs. Handles conversion of task properties to appropriate
 * parameter types.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TaskBasicService implements TaskMapper {

  private static final String APPLICATION_LOGO = "application.logo";

  private final TaskParameterProcessor taskParameterProcessor;
  private final BasicParameterValueConverter parameterValueConverter;
  private final TaskUiOptionsChecker optionsChecker;

  /**
   * Checks if the task is a basic task type.
   *
   * @param task Task to check
   * @return true if task is a basic task type
   */
  public boolean accept(Task task) {
    return isBasicTask(task);
  }

  /**
   * Maps a Task to its DTO representation.
   *
   * @param task Task to map
   * @param application Associated application
   * @param territory Associated territory
   * @return TaskDto with mapped properties
   */
  public TaskDto map(Task task, Application application, Territory territory) {
    return map(task, application, territory, Set.of());
  }

  /**
   * Maps a Task to its DTO representation; a layer reference resolves to its profile layer id when
   * the layer is in {@code profileLayerIds}, and is left out otherwise.
   */
  @Override
  public TaskDto map(
      Task task, Application application, Territory territory, Set<Integer> profileLayerIds) {
    String control = null;
    if (task.getUi() != null) {
      control = task.getUi().getName();
    }

    Map<String, Object> parameters = new HashMap<>();
    Map<String, Object> properties = task.getProperties();
    if (properties != null && task.getUi() != null && task.getUi().getSchema() != null) {
      parameters = declaredParameters(task, application, profileLayerIds);
    } else if (properties != null) {
      List<TaskParameter> taskParameters = taskParameterProcessor.parse(task);
      ParameterValidator.validateNoProvidedVariables(taskParameters, "Basic");
      parameters = convertToJsonObject(taskParameters);
    }
    return TaskDto.builder()
        .id(TASK_PROFILE_ID_PREFIX + task.getId())
        .uiControl(control)
        .typeId(task.getType() != null ? task.getType().getId() : null)
        .parameters(parameters)
        .build();
  }

  /**
   * Parameters of a task whose UI control declares its options: only rows the schema accepts, with
   * {@code sitmun} references resolved. Rejected rows and unresolved references are left out.
   */
  @Nullable
  private Map<String, Object> declaredParameters(
      Task task, Application application, Set<Integer> profileLayerIds) {
    Object rows = task.getProperties().get(PROPERTY_PARAMETERS);
    if (!(rows instanceof List<?> list)) {
      return null;
    }
    Map<String, Object> parameters = new HashMap<>();
    for (RowResult row : optionsChecker.check(task.getUi().getSchema(), list)) {
      if (!row.accepted()) {
        log.warn(
            "Task {}: row {} not sent to the viewer: {}", task.getId(), row.name(), row.problem());
      } else if (row.reference() == null) {
        parameters.put(row.name(), row.value());
      } else {
        Object resolved = resolve(row.reference(), row.value(), application, profileLayerIds);
        if (resolved == null) {
          log.info(
              "Task {}: {} left out, {} is not set", task.getId(), row.name(), row.reference());
        } else {
          parameters.put(row.name(), resolved);
        }
      }
    }
    return parameters.isEmpty() ? null : parameters;
  }

  @Nullable
  private static Object resolve(
      String reference, Object value, Application application, Set<Integer> profileLayerIds) {
    if (TaskUiOptionsChecker.REF_CARTOGRAPHY.equals(reference)
        && value instanceof Map<?, ?> ref
        && ref.get("id") instanceof Number id
        && profileLayerIds.contains(id.intValue())) {
      return PROFILE_LAYER_ID_PREFIX + id.intValue();
    }
    if (APPLICATION_LOGO.equals(reference) && application != null) {
      String logo = application.getLogo();
      return logo == null || logo.isBlank() ? null : logo;
    }
    return null;
  }

  /**
   * Converts parsed task parameters to JSON object structure with type-based conversion.
   *
   * @param taskParameters Parsed task parameters
   * @return Map of converted parameters or null if empty
   */
  @Nullable
  private Map<String, Object> convertToJsonObject(List<TaskParameter> taskParameters) {
    Map<String, Object> parameters = new HashMap<>();

    for (TaskParameter param : taskParameters) {
      if (param.type() != null && param.rawValue() != null) {
        typeBasedConversion(param.type(), param.rawValue(), parameters, param.name());
      }
    }
    return parameters.isEmpty() ? null : parameters;
  }

  /**
   * Converts parameter value based on its type using {@link BasicParameterValueConverter}.
   *
   * @param typeString Parameter type string
   * @param value Parameter value
   * @param parameters Target parameters map
   * @param name Parameter name
   */
  private void typeBasedConversion(
      String typeString, String value, Map<String, Object> parameters, String name) {
    BasicParameterValueType type = BasicParameterValueType.from(typeString);
    if (type == null) {
      log.warn("Unknown type {} for parameter {}", typeString, name);
      return;
    }
    Object converted = parameterValueConverter.convert(type, value);
    if (converted != null || type == BasicParameterValueType.NULL) {
      parameters.put(name, converted);
    }
  }
}
