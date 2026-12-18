package org.sitmun.authorization.client.service;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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
import org.sitmun.domain.task.ui.SitmunReferences;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.LayerRule;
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
    return map(task, application, territory, ProfileReferences.NONE);
  }

  /**
   * Maps a Task to its DTO representation. A layer or service reference resolves to its profile id
   * ({@code layer/<id>}, {@code service/<id>}) when the profile publishes it, and is left out
   * otherwise.
   */
  @Override
  public TaskDto map(
      Task task, Application application, Territory territory, ProfileReferences profile) {
    String control = null;
    if (task.getUi() != null) {
      control = task.getUi().getName();
    }

    Map<String, Object> parameters = new HashMap<>();
    Map<String, Object> properties = task.getProperties();
    if (properties != null && task.getUi() != null && task.getUi().getSchema() != null) {
      parameters = declaredParameters(task, application, profile);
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
   * {@code sitmun} references resolved. Rejected rows are left out; an unresolved reference takes
   * with it the array element that holds it, or the whole row (see {@link SitmunReferences}).
   */
  @Nullable
  private Map<String, Object> declaredParameters(
      Task task, Application application, ProfileReferences profile) {
    Object rows = task.getProperties().get(PROPERTY_PARAMETERS);
    if (!(rows instanceof List<?> list)) {
      return null;
    }
    Map<String, Object> parameters = new HashMap<>();
    for (RowResult row : optionsChecker.check(task.getUi().getSchema(), list)) {
      Optional<Object> searchable =
          row.accepted() && isSearch(row.layerRule())
              ? searchable(task, row.name(), row.value(), profile)
              : Optional.ofNullable(row.value());
      Object value = searchable.orElse(null);
      if (!row.accepted()) {
        log.warn(
            "Task {}: row {} not sent to the viewer: {}", task.getId(), row.name(), row.problem());
      } else if (row.value() != null && searchable.isEmpty()) {
        continue;
      } else if (SitmunReferences.find(value).isEmpty()) {
        parameters.put(row.name(), value);
      } else {
        SitmunReferences.resolve(value, ref -> resolve(ref, row.layerRule(), application, profile))
            .ifPresentOrElse(
                resolved -> parameters.put(row.name(), resolved),
                () ->
                    log.info(
                        "Task {}: {} left out, its reference does not resolve",
                        task.getId(),
                        row.name()));
      }
    }
    return parameters.isEmpty() ? null : parameters;
  }

  private static boolean isSearch(@Nullable LayerRule rule) {
    return rule != null && LayerRule.USE_SEARCH.equals(rule.use());
  }

  /**
   * The search types of a row the proxy would accept for the profile's user: a named type, or empty
   * when it is refused; a list of custom types, without the refused ones. A type that names no
   * layer is kept as it is.
   */
  private static Optional<Object> searchable(
      Task task, String name, Object value, ProfileReferences profile) {
    if (value instanceof List<?> types) {
      return Optional.of(
          types.stream()
              .filter(type -> searchable(task, name, type, profile).isPresent())
              .toList());
    }
    if (!(value instanceof Map<?, ?> type)
        || !(type.get("layer") instanceof Map<?, ?> reference)
        || !TaskUiOptionsChecker.REF_LAYER.equals(reference.get(SitmunReferences.SITMUN_REF))
        || !(reference.get(SitmunReferences.ID) instanceof Number id)) {
      return Optional.ofNullable(value);
    }
    Optional<String> refusal = profile.searchCheck().refusal(id.intValue(), type);
    refusal.ifPresent(
        reason ->
            log.info(
                "Task {}: a search type of {} on layer {} left out: {}",
                task.getId(),
                name,
                id,
                reason));
    return refusal.isPresent() ? Optional.empty() : Optional.of(value);
  }

  private static Optional<Object> resolve(
      Map<?, ?> reference,
      @Nullable LayerRule layerRule,
      Application application,
      ProfileReferences profile) {
    Object kind = reference.get(SitmunReferences.SITMUN_REF);
    Integer id =
        reference.get(SitmunReferences.ID) instanceof Number n ? (Integer) n.intValue() : null;
    if (TaskUiOptionsChecker.REF_SERVICE.equals(kind)
        && id != null
        && profile.directServiceIds().contains(id)) {
      return Optional.of(PROFILE_SERVICE_ID_PREFIX + id);
    }
    if (TaskUiOptionsChecker.REF_LAYER.equals(kind)
        && id != null
        && (layerRule != null && layerRule.direct() ? profile.directLayerIds() : profile.layerIds())
            .contains(id)) {
      return Optional.of(PROFILE_LAYER_ID_PREFIX + id);
    }
    if (APPLICATION_LOGO.equals(kind) && application != null) {
      String logo = application.getLogo();
      return logo == null || logo.isBlank() ? Optional.empty() : Optional.of(logo);
    }
    return Optional.empty();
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
