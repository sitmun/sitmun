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
              + " AND tui_schema IS NULL");

  /**
   * A changeset that replaces one shipped text of a schema, and only that text, by the next. Oracle
   * takes the next text as one literal or as several joined ones, each within its literal limit.
   */
  private static final Pattern UPGRADE =
      Pattern.compile(
          "SET tui_schema = ('[^']*'|TO_CLOB\\('[^']*'\\)(?: \\|\\| TO_CLOB\\('[^']*'\\))*)"
              + "\\s*WHERE tui_name = '([^']+)' AND"
              + " (?:tui_schema = |DBMS_LOB\\.COMPARE\\(tui_schema, TO_CLOB\\()'([^']*)'\\)*(?: = 0)?;");

  private static final Pattern LITERAL = Pattern.compile("'([^']*)'");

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
            MAIN,
            "1.3.1-task-ui-schema-feature-info-postgresql",
            ShippedTaskUiSchemas.FEATURE_INFO),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-feature-info-oracle", ShippedTaskUiSchemas.FEATURE_INFO),
        Arguments.of(H2, "1.3.1-task-ui-schema-feature-info-h2", ShippedTaskUiSchemas.FEATURE_INFO),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-threed-wfsquery-postgresql",
            ShippedTaskUiSchemas.VIEWER_ONLY),
        Arguments.of(
            MAIN, "1.3.1-task-ui-schema-threed-wfsquery-oracle", ShippedTaskUiSchemas.VIEWER_ONLY),
        Arguments.of(
            H2, "1.3.1-task-ui-schema-threed-wfsquery-h2", ShippedTaskUiSchemas.VIEWER_ONLY),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-overview-streetview-postgresql",
            ShippedTaskUiSchemas.OVERVIEW_STREETVIEW),
        Arguments.of(
            MAIN,
            "1.3.1-task-ui-schema-overview-streetview-oracle",
            ShippedTaskUiSchemas.OVERVIEW_STREETVIEW),
        Arguments.of(
            H2,
            "1.3.1-task-ui-schema-overview-streetview-h2",
            ShippedTaskUiSchemas.OVERVIEW_STREETVIEW));
  }

  /**
   * Controls whose schema has shipped more than one text: the changesets that wrote each, in order.
   * The first writes where no schema is stored; each later one writes where the text before it is
   * still stored. Each row: changelog, dialect, control, ids.
   */
  static Stream<Arguments> upgrades() {
    Map<String, List<String>> shipped =
        Map.of(
            "sitna.dataLoader", List.of("data-loader", "dataloader-v2"),
            "sitna.threed", List.of("threed-wfsquery", "threed-v2", "threed-v3"),
            "sitna.measure", List.of("elevation", "measure-v2"),
            "sitna.drawMeasureModify", List.of("elevation", "drawmeasuremodify-v2"),
            "sitna.WFSEdit", List.of("elevation", "wfsedit-v2"),
            "sitna.featureInfo", List.of("feature-info", "featureinfo-v2"),
            "sitna.multiFeatureInfo", List.of("feature-info", "multifeatureinfo-v2"),
            "sitna.WFSQuery", List.of("threed-wfsquery", "wfsquery-v2"));
    return shipped.entrySet().stream()
        .flatMap(
            control ->
                Stream.of(List.of(MAIN, "postgresql"), List.of(MAIN, "oracle"), List.of(H2, "h2"))
                    .map(
                        dialect ->
                            Arguments.of(
                                dialect.get(0),
                                dialect.get(1),
                                control.getKey(),
                                control.getValue().stream()
                                    .map(
                                        topic ->
                                            "1.3.1-task-ui-schema-" + topic + "-" + dialect.get(1))
                                    .toList())));
  }

  @ParameterizedTest(name = "{2} {1}")
  @MethodSource("upgrades")
  @DisplayName("each changeset replaces the text before it, and only that; the last is canonical")
  void upgradesShippedSchemas(String changelog, String dialect, String control, List<String> ids)
      throws IOException {
    String text = resource(changelog);
    Matcher first =
        Pattern.compile(
                "SET tui_schema = (?:TO_CLOB\\()?'([^']*)'\\)?\\s*WHERE tui_name = '"
                    + Pattern.quote(control)
                    + "'")
            .matcher(changeSet(text, ids.get(0)));
    assertThat(first.find()).as("first statement").isTrue();
    String stored = first.group(1);

    for (String id : ids.subList(1, ids.size())) {
      Matcher upgrade = UPGRADE.matcher(changeSet(text, id));
      assertThat(upgrade.find()).as("upgrade statement of %s", id).isTrue();
      assertThat(upgrade.group(2)).isEqualTo(control);
      assertThat(upgrade.group(3)).as("the text %s replaces", id).isEqualTo(stored);
      List<String> literals =
          LITERAL.matcher(upgrade.group(1)).results().map(m -> m.group(1)).toList();
      if (dialect.equals("oracle")) {
        assertThat(literals)
            .as("literals of %s", id)
            .allSatisfy(
                literal ->
                    assertThat(literal.getBytes(StandardCharsets.UTF_8).length).isLessThan(3500));
        assertThat(stored.getBytes(StandardCharsets.UTF_8).length).isLessThan(3500);
      }
      stored = String.join("", literals);
      assertThat(upgrade.find()).as("a second statement in %s", id).isFalse();
    }
    assertThat(MAPPER.readValue(stored, MAP))
        .isEqualTo(MAPPER.readValue(resource("/task-ui/" + control + ".schema.json"), MAP));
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
      if (!ShippedTaskUiSchemas.UPGRADED.contains(control)) {
        assertThat(MAPPER.readValue(json, MAP))
            .as("schema of %s in %s", control, id)
            .isEqualTo(MAPPER.readValue(resource("/task-ui/" + control + ".schema.json"), MAP));
      }
      assertThat(json.getBytes(StandardCharsets.UTF_8).length).isLessThan(3500);
    }
    assertThat(written).containsExactlyElementsOf(controls);
  }
}
