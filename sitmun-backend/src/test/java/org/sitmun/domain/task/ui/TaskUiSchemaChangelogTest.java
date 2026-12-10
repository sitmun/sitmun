package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/** Each shipped schema is written by a changeset per dialect; each copy must match. */
@DisplayName("UI schema changesets")
class TaskUiSchemaChangelogTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
  private static final Pattern STATEMENT =
      Pattern.compile(
          "SET tui_schema = (?:TO_CLOB\\()?'([^']*)'\\)?\\s*WHERE tui_name = '([^']+)'"
              + " AND \\(?tui_schema IS NULL");
  private static final String MAIN = "/db/changelog/releases/1.3.1.yaml";
  private static final String H2 = "/db/changelog-test/releases/1.3.1.yaml";

  private static String resource(String path) throws IOException {
    try (InputStream in = TaskUiSchemaChangelogTest.class.getResourceAsStream(path)) {
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  private static String changeSet(String changelog, String id) {
    int start = changelog.indexOf("id: " + id + "\n");
    assertThat(start).as("changeset %s", id).isNotNegative();
    int end = changelog.indexOf("  - changeSet:", start);
    return changelog.substring(start, end < 0 ? changelog.length() : end);
  }

  /**
   * The schema file a changeset must match: the current one, or the copy under {@code superseded/}
   * when a later changeset raised the version.
   */
  private static String shipped(String control, Map<String, Object> written) throws IOException {
    String current = "/task-ui/" + control + ".schema.json";
    if (version(MAPPER.readValue(resource(current), MAP)) == version(written)) {
      return current;
    }
    return "/task-ui/superseded/" + control + ".v" + version(written) + ".schema.json";
  }

  private static int version(Map<String, Object> schema) {
    return ((Number) ((Map<?, ?>) schema.get("x-sitmun")).get("version")).intValue();
  }

  static Stream<Arguments> changeSets() {
    return Stream.of(
        Arguments.of(MAIN, "1.3.1-task-ui-schema-print-map-postgresql", List.of("sitna.printMap")),
        Arguments.of(MAIN, "1.3.1-task-ui-schema-print-map-oracle", List.of("sitna.printMap")),
        Arguments.of(H2, "1.3.1-task-ui-schema-print-map-h2", List.of("sitna.printMap")),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-div-only-postgresql", ShippedTaskUiSchemas.DIV_ONLY),
        Arguments.of(MAIN, "1.3.1-task-ui-schema-div-only-oracle", ShippedTaskUiSchemas.DIV_ONLY),
        Arguments.of(H2, "1.3.1-task-ui-schema-div-only-h2", ShippedTaskUiSchemas.DIV_ONLY),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-boolean-number-postgresql",
            ShippedTaskUiSchemas.BOOLEAN_NUMBER),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-boolean-number-oracle",
            ShippedTaskUiSchemas.BOOLEAN_NUMBER),
        Arguments.of(
            H2, "1.3.1-task-ui-schema-boolean-number-h2", ShippedTaskUiSchemas.BOOLEAN_NUMBER),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-elevation-postgresql", ShippedTaskUiSchemas.ELEVATION),
        Arguments.of(MAIN, "1.3.1-task-ui-schema-elevation-oracle", ShippedTaskUiSchemas.ELEVATION),
        Arguments.of(H2, "1.3.1-task-ui-schema-elevation-h2", ShippedTaskUiSchemas.ELEVATION),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-wfs-edit-layer-postgresql", List.of("sitna.WFSEdit")),
        Arguments.of(MAIN, "1.3.1-task-ui-schema-wfs-edit-layer-oracle", List.of("sitna.WFSEdit")),
        Arguments.of(H2, "1.3.1-task-ui-schema-wfs-edit-layer-h2", List.of("sitna.WFSEdit")),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-data-loader-postgresql",
            ShippedTaskUiSchemas.SERVICE_REFERENCES),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-data-loader-oracle",
            ShippedTaskUiSchemas.SERVICE_REFERENCES),
        Arguments.of(
            H2, "1.3.1-task-ui-schema-data-loader-h2", ShippedTaskUiSchemas.SERVICE_REFERENCES),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-feature-info-postgresql",
            ShippedTaskUiSchemas.FEATURE_INFO),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-feature-info-oracle", ShippedTaskUiSchemas.FEATURE_INFO),
        Arguments.of(
            H2, "1.3.1-task-ui-schema-feature-info-h2", ShippedTaskUiSchemas.FEATURE_INFO));
  }

  @ParameterizedTest(name = "{1}")
  @MethodSource("changeSets")
  @DisplayName("writes the canonical schemas, within Oracle's literal limit")
  void writesCanonicalSchemas(String changelog, String id, List<String> controls)
      throws IOException {
    Matcher statement = STATEMENT.matcher(changeSet(resource(changelog), id));
    List<String> written = new ArrayList<>();
    while (statement.find()) {
      String json = statement.group(1);
      String control = statement.group(2);
      written.add(control);
      Map<String, Object> schema = MAPPER.readValue(json, MAP);
      assertThat(schema)
          .as("schema of %s in %s", control, id)
          .isEqualTo(MAPPER.readValue(resource(shipped(control, schema)), MAP));
      assertThat(json.getBytes(StandardCharsets.UTF_8).length).isLessThan(3500);
    }
    assertThat(written).containsExactlyElementsOf(controls);
  }
}
