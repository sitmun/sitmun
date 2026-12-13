package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * The admin shows a schema option's {@code default} as the value the viewer uses when the task
 * stores none. For a top-level option that value lives in the viewer's {@code controlDefaults}; the
 * two must agree. Sub-option defaults (such as {@code legend.orientation}) are SITNA's own and not
 * compared here.
 */
@DisplayName("UI schema defaults match the viewer's control defaults")
class TaskUiSchemaViewerDefaultsTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
  private static final Path VIEWER_CONFIG =
      Path.of("..", "sitmun-viewer", "src", "assets", "config", "app-config.json");

  @ParameterizedTest
  @MethodSource("org.sitmun.domain.task.ui.ShippedTaskUiSchemas#all")
  @SuppressWarnings("unchecked")
  void schemaDefaultsAreTheViewerDefaults(String control) throws IOException {
    Map<String, Object> schema;
    try (InputStream in = getClass().getResourceAsStream("/task-ui/" + control + ".schema.json")) {
      schema = MAPPER.readValue(in, MAP);
    }
    Map<String, Object> controlDefaults =
        (Map<String, Object>)
            MAPPER.readValue(Files.readString(VIEWER_CONFIG), MAP).get("controlDefaults");
    Map<String, Object> viewer = (Map<String, Object>) controlDefaults.get(control);

    Map<String, Object> declared = new HashMap<>();
    ((Map<String, Map<String, Object>>) schema.get("properties"))
        .forEach(
            (name, option) -> {
              if (option.containsKey("default")) {
                declared.put(name, option.get("default"));
              }
            });

    assertThat(declared).as("defaults in %s.schema.json", control).isEqualTo(viewer);
  }
}
