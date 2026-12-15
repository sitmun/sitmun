package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.InstanceOfAssertFactories.MAP;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.task.type.TaskTypeRepository;
import org.sitmun.test.BaseTest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@DisplayName("UI control options schema over Data REST")
@Transactional
class TaskUiSchemaDataRestTest extends BaseTest {

  private static final int PRINT_MAP_UI = 20;
  private static final int DATA_LOADER_UI = 5;
  private static final int THREED_UI = 27;
  private static final int PRINT_MAP_TASK = 20;
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Autowired TaskUIRepository taskUIRepository;
  @Autowired TaskRepository taskRepository;
  @Autowired TaskTypeRepository taskTypeRepository;

  private static Map<String, Object> printMapSchema() throws IOException {
    return schema("sitna.printMap");
  }

  private static Map<String, Object> schema(String control) throws IOException {
    try (InputStream in =
        TaskUiSchemaDataRestTest.class.getResourceAsStream(
            "/task-ui/" + control + ".schema.json")) {
      return MAPPER.readValue(in, new TypeReference<>() {});
    }
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("Liquibase stores the shipped printMap schema and the API returns it")
  void returnsShippedSchema() throws Exception {
    String body =
        mvc.perform(get("/api/task-uis/{id}", PRINT_MAP_UI))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();

    Map<String, Object> ui = MAPPER.readValue(body, new TypeReference<>() {});
    assertThat(ui.get("schema")).isEqualTo(printMapSchema());
  }

  @ParameterizedTest(name = "{1}")
  @CsvSource({
    DATA_LOADER_UI + ",sitna.dataLoader,2",
    THREED_UI + ",sitna.threed,3",
    "14,sitna.measure,2",
    "7,sitna.drawMeasureModify,2",
    "28,sitna.WFSEdit,2",
    "8,sitna.featureInfo,2",
    "15,sitna.multiFeatureInfo,2",
    "29,sitna.WFSQuery,2"
  })
  @DisplayName("A database with a control's first shipped schema ends with its latest version")
  void firstShippedSchemaIsUpgraded(int id, String control, int version) throws Exception {
    Map<String, Object> stored = taskUIRepository.findById(id).orElseThrow().getSchema();

    assertThat(stored).isEqualTo(schema(control));
    assertThat(stored.get("x-sitmun")).asInstanceOf(MAP).containsEntry("version", version);
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("org.sitmun.domain.task.ui.ShippedTaskUiSchemas#all")
  @DisplayName("Liquibase stores each control's shipped schema")
  void storesEveryShippedSchema(String control) throws Exception {
    TaskUI ui =
        taskUIRepository.findAll().stream()
            .filter(candidate -> control.equals(candidate.getName()))
            .findFirst()
            .orElseThrow();

    assertThat(ui.getSchema()).isEqualTo(schema(control));
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("Writes through the API leave the schema unchanged")
  void schemaIsReadOnly() throws Exception {
    mvc.perform(
            put("/api/task-uis/{id}", PRINT_MAP_UI)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"sitna.printMap\",\"tooltip\":\"Print Map\",\"order\":0}"))
        .andExpect(status().is2xxSuccessful());
    mvc.perform(
            patch("/api/task-uis/{id}", DATA_LOADER_UI)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"schema\":{\"type\":\"object\"}}"))
        .andExpect(status().is2xxSuccessful());

    taskUIRepository.flush();
    assertThat(taskUIRepository.findById(PRINT_MAP_UI).orElseThrow().getSchema())
        .isEqualTo(printMapSchema());
    assertThat(taskUIRepository.findById(DATA_LOADER_UI).orElseThrow().getSchema())
        .isEqualTo(schema("sitna.dataLoader"));
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("Saving an undeclared row on a printMap task returns 400")
  void rejectsUndeclaredRowOnSave() throws Exception {
    mvc.perform(
            patch("/api/tasks/{id}", PRINT_MAP_TASK)
                .contentType("application/merge-patch+json")
                .content(
                    "{\"properties\":{\"parameters\":[{\"name\":\"orientationDefault\","
                        + "\"type\":\"string\",\"value\":\"landscape\"}]}}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].field").value("properties"))
        .andExpect(
            jsonPath("$.errors[0].message")
                .value(org.hamcrest.Matchers.containsString("[orientationDefault]")));
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("Linking a task to printMap checks its rows against the schema")
  void rejectsLinkWhenRowsAreUndeclared() throws Exception {
    Map<String, Object> row = new HashMap<>();
    row.put("name", "orientationDefault");
    row.put("type", "string");
    row.put("value", "landscape");
    Map<String, Object> properties = new HashMap<>();
    properties.put("parameters", List.of(row));
    Task task =
        taskRepository.save(
            Task.builder()
                .name("Print link check")
                .type(taskTypeRepository.findById(1).orElseThrow())
                .ui(taskUIRepository.findById(DATA_LOADER_UI).orElseThrow())
                .properties(properties)
                .build());

    mvc.perform(
            put("/api/tasks/{id}/ui", task.getId())
                .contentType("text/uri-list")
                .content("http://localhost/api/task-uis/" + PRINT_MAP_UI))
        .andExpect(status().isBadRequest());
  }
}
