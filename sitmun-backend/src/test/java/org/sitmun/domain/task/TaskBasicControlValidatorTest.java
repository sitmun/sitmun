package org.sitmun.domain.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.task.type.TaskType;
import org.sitmun.domain.task.ui.TaskUI;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.springframework.data.rest.core.RepositoryConstraintViolationException;
import org.springframework.validation.FieldError;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@DisplayName("Basic task rows checked against the UI control's options schema")
class TaskBasicControlValidatorTest {

  private final ServiceRepository services = mock(ServiceRepository.class);
  private final CartographyRepository layers = mock(CartographyRepository.class);

  private final TaskBasicControlValidator validator =
      new TaskBasicControlValidator(new TaskUiOptionsChecker(), services, layers);

  private static Map<String, Object> printMapSchema() throws IOException {
    return schema("sitna.printMap");
  }

  private static Map<String, Object> schema(String control) throws IOException {
    try (InputStream in =
        TaskBasicControlValidatorTest.class.getResourceAsStream(
            "/task-ui/" + control + ".schema.json")) {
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

  @Test
  @DisplayName("WFS Edit declares no layer: the viewer lists the loaded layers the user may edit")
  void wfsEditTakesNoLayer() throws IOException {
    Task task = task(schema("sitna.WFSEdit"), List.of(layerRow(10)));

    assertThatThrownBy(() -> validator.validate(task))
        .isInstanceOf(RepositoryConstraintViolationException.class)
        .satisfies(
            e ->
                assertThat(
                        ((RepositoryConstraintViolationException) e).getErrors().getFieldErrors())
                    .extracting(FieldError::getDefaultMessage)
                    .singleElement()
                    .asString()
                    .startsWith("[layer] "));
  }

  @Test
  @DisplayName("dataLoader accepts suggested WMS services and rejects other or missing services")
  void suggestedServicesMustBeWms() throws IOException {
    when(services.findById(20))
        .thenReturn(Optional.of(Service.builder().id(20).type("WMS").build()));
    when(services.findById(21))
        .thenReturn(Optional.of(Service.builder().id(21).type("WFS").build()));
    when(services.findById(22)).thenReturn(Optional.empty());

    Map<String, Object> schema = schema("sitna.dataLoader");
    assertThatCode(() -> validator.validate(task(schema, List.of(suggestionsRow(20)))))
        .doesNotThrowAnyException();
    for (int id : List.of(21, 22)) {
      assertThatThrownBy(() -> validator.validate(task(schema, List.of(suggestionsRow(20, id)))))
          .as("service %d", id)
          .isInstanceOf(RepositoryConstraintViolationException.class)
          .satisfies(
              e ->
                  assertThat(
                          ((RepositoryConstraintViolationException) e).getErrors().getFieldErrors())
                      .extracting(FieldError::getDefaultMessage)
                      .containsExactly(
                          "[wmsSuggestions] names service "
                              + id
                              + ", which is not a WMS service, for sitna.printMap"));
    }
  }

  @Test
  @DisplayName("The 3D basemap must be a layer that exists")
  void threedBaseLayerMustExist() throws IOException {
    when(layers.existsById(30)).thenReturn(true);
    when(layers.existsById(31)).thenReturn(false);

    Map<String, Object> schema = schema("sitna.threed");
    assertThatCode(() -> validator.validate(task(schema, List.of(baseLayerRow(30)))))
        .doesNotThrowAnyException();
    assertThatThrownBy(() -> validator.validate(task(schema, List.of(baseLayerRow(31)))))
        .isInstanceOf(RepositoryConstraintViolationException.class)
        .satisfies(
            e ->
                assertThat(
                        ((RepositoryConstraintViolationException) e).getErrors().getFieldErrors())
                    .extracting(FieldError::getDefaultMessage)
                    .containsExactly(
                        "[baseLayer] names layer 31, which does not exist, for sitna.printMap"));
  }

  private static Map<String, Object> baseLayerRow(int id) {
    return Map.of(
        "name",
        "baseLayer",
        "type",
        "sitmun",
        "value",
        "{\"sitmunRef\":\"layer\",\"id\":" + id + "}");
  }

  private static Map<String, Object> suggestionsRow(int... ids) {
    StringBuilder items = new StringBuilder();
    for (int id : ids) {
      if (!items.isEmpty()) {
        items.append(',');
      }
      items
          .append("{\"name\":\"S")
          .append(id)
          .append("\",\"url\":{\"sitmunRef\":\"service\",\"id\":")
          .append(id)
          .append("}}");
    }
    return Map.of(
        "name", "wmsSuggestions", "type", "array", "value", "[{\"items\":[" + items + "]}]");
  }

  private static Map<String, Object> layerRow(int id) {
    return Map.of(
        "name",
        "layer",
        "type",
        "sitmun",
        "value",
        "{\"sitmunRef\":\"cartography\",\"id\":" + id + "}");
  }
}
