package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.test.TaskUiSchemaFiles;
import tools.jackson.databind.ObjectMapper;

/**
 * 1.3.1 adds {@code STM_TSK_UI.TUI_SCHEMA} and writes each shipped schema once, loading its file
 * from {@code releases/1.3.1/task-ui/}. The H2 test changelog runs the main one, so it gets the
 * same changesets.
 */
@DisplayName("UI schema changesets")
class TaskUiSchemaChangelogTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final String RELEASE = "/db/changelog/releases/1.3.1.yaml";
  private static final Pattern WRITE =
      Pattern.compile(
          "id: 1\\.3\\.1-task-ui-schema-([a-z]+)\\n(?:(?!  - changeSet:).*\\n)*?"
              + "\\s+name: tui_schema\\n"
              + "\\s+valueClobFile: 1\\.3\\.1/task-ui/(\\S+)\\.schema\\.json\\n"
              + "\\s+where: tui_name = '([^']+)'\\n");

  private static String resource(String path) throws IOException {
    try (InputStream in = TaskUiSchemaChangelogTest.class.getResourceAsStream(path)) {
      assertThat(in).as(path).isNotNull();
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  private static List<String> filesOf(Path folder) throws IOException {
    try (Stream<Path> files = Files.list(folder)) {
      return files
          .map(file -> file.getFileName().toString())
          .map(name -> name.substring(0, name.length() - ".schema.json".length()))
          .sorted()
          .toList();
    }
  }

  @Test
  @DisplayName("each shipped control has one changeset that loads its own file")
  void writesEachSchemaOnceFromItsFile() throws IOException {
    List<String> written =
        WRITE
            .matcher(resource(RELEASE))
            .results()
            .peek(
                m -> {
                  assertThat(m.group(2)).as("file of %s", m.group(1)).isEqualTo(m.group(3));
                  assertThat(m.group(3).replace("sitna.", "").toLowerCase(Locale.ROOT))
                      .as("id of %s", m.group(3))
                      .isEqualTo(m.group(1));
                })
            .map(m -> m.group(3))
            .sorted()
            .toList();

    assertThat(written)
        .doesNotHaveDuplicates()
        .isEqualTo(ShippedTaskUiSchemas.all().sorted().toList())
        .isEqualTo(filesOf(TaskUiSchemaFiles.folder("1.3.1")));
  }

  @Test
  @DisplayName("no other changeset writes a schema")
  void onlyTheSchemaChangesetsWriteSchemas() throws IOException {
    String release = resource(RELEASE);
    assertThat(release.split("name: tui_schema\\n", -1))
        .as("tui_schema columns: the added column and one per loaded schema")
        .hasSize(ShippedTaskUiSchemas.all().toList().size() + 2);
    assertThat(release).doesNotContain("SET tui_schema");
    assertThat(resource("/db/changelog-test/releases/1.3.1.yaml"))
        .doesNotContainIgnoringCase("tui_schema");
  }

  @Test
  @DisplayName("1.3.1 ships every schema at version 1")
  void firstReleaseIsVersionOne() throws IOException {
    for (String control : filesOf(TaskUiSchemaFiles.folder("1.3.1"))) {
      Map<?, ?> schema =
          MAPPER.readValue(
              TaskUiSchemaFiles.folder("1.3.1").resolve(control + ".schema.json").toFile(),
              Map.class);
      assertThat(((Map<?, ?>) schema.get("x-sitmun")).get("version")).as(control).isEqualTo(1);
    }
  }
}
