package org.sitmun.domain.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.client.service.support.BasicParameterValueConverter;
import org.sitmun.domain.task.type.TaskType;
import org.sitmun.domain.task.ui.TaskUI;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.springframework.data.rest.core.RepositoryConstraintViolationException;
import org.springframework.validation.FieldError;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@DisplayName("Basic task rows checked against the UI control's options schema")
class TaskBasicControlValidatorTest {

  private final TaskBasicControlValidator validator =
      new TaskBasicControlValidator(new TaskUiOptionsChecker(new BasicParameterValueConverter()));

  private static Map<String, Object> printMapSchema() throws IOException {
    try (InputStream in =
        TaskBasicControlValidatorTest.class.getResourceAsStream(
            "/task-ui/sitna.printMap.schema.json")) {
      return new ObjectMapper().readValue(in, new TypeReference<>() {});
    }
  }

  private static Task task(Map<String, Object> schema, List<?> rows) {
    TaskUI ui = TaskUI.builder().id(20).name("sitna.printMap").build();
    ui.setSchema(schema);
    Map<String, Object> properties = new HashMap<>();
    properties.put("parameters", rows);
    return Task.builder()
        .ui(ui)
        .type(TaskType.builder().id(1).build())
        .properties(properties)
        .build();
  }

  @Test
  @DisplayName("Accepts only basic tasks whose UI control has a schema")
  void acceptsOnlyWithSchema() throws IOException {
    assertThat(validator.accept(task(printMapSchema(), List.of()))).isTrue();
    assertThat(validator.accept(task(null, List.of()))).isFalse();
    Task noUi = task(printMapSchema(), List.of());
    noUi.setUi(null);
    assertThat(validator.accept(noUi)).isFalse();
  }

  @Test
  @DisplayName("Rejects undeclared and invalid rows, naming each one")
  void rejectsUndeclaredAndInvalidRows() throws IOException {
    Task task =
        task(
            printMapSchema(),
            List.of(
                Map.of("name", "div", "type", "string", "value", "print"),
                Map.of("name", "orientationDefault", "type", "string", "value", "landscape"),
                Map.of("name", "legend", "type", "object", "value", "{\"visible\":true}")));

    assertThatThrownBy(() -> validator.validate(task))
        .isInstanceOf(RepositoryConstraintViolationException.class)
        .satisfies(
            e -> {
              List<FieldError> errors =
                  ((RepositoryConstraintViolationException) e).getErrors().getFieldErrors();
              assertThat(errors).extracting(FieldError::getField).containsOnly("properties");
              assertThat(errors)
                  .extracting(FieldError::getDefaultMessage)
                  .anyMatch(m -> m.contains("[orientationDefault]"))
                  .anyMatch(m -> m.contains("[legend]"))
                  .noneMatch(m -> m.contains("[div]"));
            });
  }

  @Test
  @DisplayName("Leaves malformed rows to TaskBasicValidator")
  void toleratesMalformedRows() throws IOException {
    Task task = task(printMapSchema(), List.of("not a row", Map.of("name", "div")));

    assertThatCode(() -> validator.validate(task)).doesNotThrowAnyException();
  }
}
