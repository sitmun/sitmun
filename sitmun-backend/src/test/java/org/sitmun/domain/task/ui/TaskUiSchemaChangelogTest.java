package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/** The printMap schema is written by one changeset per dialect; each copy must match. */
@DisplayName("printMap schema changesets")
class TaskUiSchemaChangelogTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final Pattern LITERAL =
      Pattern.compile("SET tui_schema = (?:TO_CLOB\\()?'(.*?)'\\)?\\s*WHERE", Pattern.DOTALL);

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

  @ParameterizedTest(name = "{1}")
  @CsvSource({
    "/db/changelog/releases/1.3.1.yaml, 1.3.1-task-ui-schema-print-map-postgresql",
    "/db/changelog/releases/1.3.1.yaml, 1.3.1-task-ui-schema-print-map-oracle",
    "/db/changelog-test/releases/1.3.1.yaml, 1.3.1-task-ui-schema-print-map-h2"
  })
  @DisplayName("writes the canonical schema, within Oracle's literal limit")
  void writesCanonicalSchema(String changelog, String id) throws IOException {
    Matcher literal = LITERAL.matcher(changeSet(resource(changelog), id));
    assertThat(literal.find()).as("UPDATE literal in %s", id).isTrue();
    String json = literal.group(1);

    TypeReference<Map<String, Object>> map = new TypeReference<>() {};
    assertThat(MAPPER.readValue(json, map))
        .isEqualTo(MAPPER.readValue(resource("/task-ui/sitna.printMap.schema.json"), map));
    assertThat(json.getBytes(StandardCharsets.UTF_8).length).isLessThan(3500);
    assertThat(List.of(json)).noneMatch(s -> s.contains("'"));
  }
}
