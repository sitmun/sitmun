package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.RowResult;
import org.sitmun.test.TaskUiSchemaFiles;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@DisplayName("UI control options checked against TUI_SCHEMA")
class TaskUiOptionsCheckerTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();

  private final TaskUiOptionsChecker checker = new TaskUiOptionsChecker();

  record Case(String reason, boolean valid, List<String> invalid, List<Map<String, Object>> rows) {}

  static Map<String, Object> printMapSchema() throws IOException {
    return TaskUiSchemaFiles.read("sitna.printMap");
  }

  /**
   * Every {@code <control>.cases.json} next to a shipped schema; the admin reads the same files.
   */
  static Stream<Arguments> cases() {
    return ShippedTaskUiSchemas.all()
        .filter(control -> exists("/task-ui/" + control + ".cases.json"))
        .flatMap(
            control -> {
              try {
                List<Case> cases =
                    read("/task-ui/" + control + ".cases.json", new TypeReference<>() {});
                return cases.stream()
                    .map(c -> Arguments.of(control + ": " + c.reason(), control, c));
              } catch (IOException e) {
                throw new UncheckedIOException(e);
              }
            });
  }

  private static boolean exists(String resource) {
    return TaskUiOptionsCheckerTest.class.getResource(resource) != null;
  }

  private static <T> T read(String resource, TypeReference<T> type) throws IOException {
    try (InputStream in = TaskUiOptionsCheckerTest.class.getResourceAsStream(resource)) {
      return MAPPER.readValue(in, type);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("cases")
  @DisplayName("Rows from the shared cases files")
  void sharedCases(String reason, String control, Case c) throws IOException {
    Map<String, Object> schema = TaskUiSchemaFiles.read(control);
    List<RowResult> results = checker.check(schema, c.rows());

    assertThat(results).hasSize(c.rows().size());
    List<String> rejected =
        results.stream().filter(r -> !r.accepted()).map(RowResult::name).toList();
    if (c.valid()) {
      assertThat(rejected).as(reason).isEmpty();
    } else {
      assertThat(rejected).as(reason).containsExactlyInAnyOrderElementsOf(c.invalid());
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("org.sitmun.domain.task.ui.ShippedTaskUiSchemas#all")
  @DisplayName("Shipped schema meets the SITMUN meta-schema")
  void shippedSchemaMeetsMetaSchema(String control) throws IOException {
    Map<String, Object> schema = TaskUiSchemaFiles.read(control);
    assertThat(checker.metaSchemaErrors(schema)).isEmpty();
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("org.sitmun.domain.task.ui.ShippedTaskUiSchemas#all")
  @DisplayName("A search type's currentName names another search type of the same schema")
  @SuppressWarnings("unchecked")
  void currentNameNamesSearchType(String control) throws IOException {
    Map<String, Map<String, Object>> options =
        (Map<String, Map<String, Object>>) TaskUiSchemaFiles.read(control).get("properties");
    options.forEach(
        (name, option) -> {
          if (option.get("x-sitmun-editor") instanceof Map<?, ?> editor
              && editor.get("currentName") instanceof String current) {
            assertThat(current).as("currentName of %s", name).isNotEqualTo(name);
            assertThat(options.get(current))
                .as("option %s that %s names", current, name)
                .isNotNull()
                .extracting(target -> target.get("x-sitmun-editor"))
                .isEqualTo(Map.of("kind", "searchType"));
          }
        });
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("org.sitmun.domain.task.ui.ShippedTaskUiSchemas#divOnly")
  @DisplayName("A div-only schema accepts an element id and nothing else")
  void divOnlySchemaAcceptsOnlyDiv(String control) throws IOException {
    Map<String, Object> schema = TaskUiSchemaFiles.read(control);
    List<RowResult> results =
        checker.check(
            schema,
            List.of(
                Map.of("name", "div", "type", "string", "value", "slot-1"),
                Map.of("name", "div", "type", "string", "value", "1 slot"),
                Map.of("name", "enableSearch", "type", "boolean", "value", "true"),
                Map.of("variable", "columnA", "optional", true)));

    assertThat(results).extracting(RowResult::accepted).containsExactly(true, false, false, false);
  }

  @Test
  @DisplayName("A schema outside the meta-schema rejects every row")
  void schemaOutsideMetaSchemaRejectsRows() {
    Map<String, Object> schema =
        Map.of(
            "type",
            "object",
            "additionalProperties",
            true,
            "properties",
            Map.of("div", Map.of("x-sitmun-types", List.of("string"))));
    List<RowResult> results =
        checker.check(schema, List.of(Map.of("name", "div", "type", "string", "value", "print")));

    assertThat(checker.metaSchemaErrors(schema)).isNotEmpty();
    assertThat(results).singleElement().satisfies(r -> assertThat(r.accepted()).isFalse());
  }

  @Test
  @DisplayName("Accepted rows carry the converted value")
  void acceptedRowsCarryConvertedValue() throws IOException {
    List<RowResult> results =
        checker.check(
            printMapSchema(),
            List.of(
                Map.of(
                    "name", "legend", "type", "object", "value", "{\"orientation\":\"landscape\"}"),
                Map.of(
                    "name",
                    "logo",
                    "type",
                    "sitmun",
                    "value",
                    "{\"sitmunRef\":\"application.logo\"}")));

    assertThat(results.get(0).value()).isEqualTo(Map.of("orientation", "landscape"));
    assertThat(results.get(1).value()).isEqualTo(Map.of("sitmunRef", "application.logo"));
    assertThat(results.get(1).reference()).isEqualTo("application.logo");
  }

  @Test
  @DisplayName("A nested reference must be listed in x-sitmun-refs")
  void nestedReferenceMustBeListed() {
    Map<String, Object> schema =
        Map.of(
            "type",
            "object",
            "additionalProperties",
            false,
            "x-sitmun",
            Map.of("owner", "sitmun", "version", 1),
            "properties",
            Map.of("links", Map.of("x-sitmun-types", List.of("array"), "type", "array")));
    List<RowResult> results =
        checker.check(
            schema,
            List.of(
                Map.of(
                    "name",
                    "links",
                    "type",
                    "array",
                    "value",
                    "[{\"url\":{\"sitmunRef\":\"service\",\"id\":7}}]")));

    assertThat(results)
        .singleElement()
        .satisfies(r -> assertThat(r.problem()).contains("refers to service"));
  }
}
