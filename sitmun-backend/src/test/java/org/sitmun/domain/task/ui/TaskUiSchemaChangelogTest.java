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

  /** A changeset that replaces one shipped text of a schema, and only that text, by the next. */
  private static final Pattern UPGRADE =
      Pattern.compile(
          "SET tui_schema = (?:TO_CLOB\\()?'([^']*)'\\)?\\s*WHERE tui_name = '([^']+)' AND"
              + " (?:tui_schema = |DBMS_LOB\\.COMPARE\\(tui_schema, TO_CLOB\\()'([^']*)'\\)*(?: = 0)?;");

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
   * Controls whose first changesets are merged and write an earlier text: a later changeset per
   * dialect writes the shipped file. Each row: changelog, dialect, control, first and later id.
   */
  static Stream<Arguments> upgrades() {
    return Stream.of(
            Arguments.of("sitna.dataLoader", "data-loader", "dataloader-v2"),
            Arguments.of("sitna.threed", "threed-wfsquery", "threed-v2"),
            Arguments.of("sitna.measure", "elevation", "measure-v2"),
            Arguments.of("sitna.drawMeasureModify", "elevation", "drawmeasuremodify-v2"),
            Arguments.of("sitna.WFSEdit", "elevation", "wfsedit-v2"),
            Arguments.of("sitna.featureInfo", "feature-info", "featureinfo-v2"),
            Arguments.of("sitna.multiFeatureInfo", "feature-info", "multifeatureinfo-v2"),
            Arguments.of("sitna.WFSQuery", "threed-wfsquery", "wfsquery-v2"))
        .flatMap(
            upgrade ->
                Stream.of(
                        Arguments.of(MAIN, "postgresql"),
                        Arguments.of(MAIN, "oracle"),
                        Arguments.of(H2, "h2"))
                    .map(
                        dialect ->
                            Arguments.of(
                                dialect.get()[0],
                                dialect.get()[1],
                                upgrade.get()[0],
                                "1.3.1-task-ui-schema-" + upgrade.get()[1] + "-" + dialect.get()[1],
                                "1.3.1-task-ui-schema-"
                                    + upgrade.get()[2]
                                    + "-"
                                    + dialect.get()[1])));
  }

  @ParameterizedTest(name = "{4}")
  @MethodSource("upgrades")
  @DisplayName("replaces the first shipped schema, and only that text, by the canonical one")
  void upgradesFirstShippedSchema(
      String changelog, String dialect, String control, String firstId, String laterId)
      throws IOException {
    String text = resource(changelog);
    Matcher first =
        Pattern.compile(
                "SET tui_schema = (?:TO_CLOB\\()?'([^']*)'\\)?\\s*WHERE tui_name = '"
                    + Pattern.quote(control)
                    + "'")
            .matcher(changeSet(text, firstId));
    assertThat(first.find()).as("first statement").isTrue();
    Matcher upgrade = UPGRADE.matcher(changeSet(text, laterId));

    assertThat(upgrade.find()).as("upgrade statement").isTrue();
    assertThat(upgrade.group(2)).isEqualTo(control);
    assertThat(MAPPER.readValue(upgrade.group(1), MAP))
        .isEqualTo(MAPPER.readValue(resource("/task-ui/" + control + ".schema.json"), MAP));
    assertThat(upgrade.group(3)).as("the text it replaces").isEqualTo(first.group(1));
    assertThat(upgrade.group(1).getBytes(StandardCharsets.UTF_8).length).isLessThan(3500);
    assertThat(upgrade.find()).as("a second statement").isFalse();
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
