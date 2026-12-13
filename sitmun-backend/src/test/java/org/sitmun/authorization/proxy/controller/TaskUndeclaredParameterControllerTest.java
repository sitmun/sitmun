package org.sitmun.authorization.proxy.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.sitmun.test.URIConstants.CONFIG_PROXY_URI;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.jayway.jsonpath.JsonPath;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

/**
 * A task refuses a client key it does not declare. A URL slot is declared like any other key, and a
 * locator declares the keys the viewer sends as request rows.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class TaskUndeclaredParameterControllerTest {

  private static final int APP = 10001;
  private static final int TERRITORY = 10001;
  private static final int DECLARED_TASK = 10035;
  private static final int SLOT_TASK = 99035;
  private static final int QUERY_TASK = 99036;
  private static final int LOCATOR = 99037;
  private static final int SQL_TASK = 99038;

  @Autowired private MockMvc mvc;
  @Autowired private JdbcTemplate jdbcTemplate;

  @Test
  @DisplayName("An API task refuses a key it does not declare")
  @WithMockUser(roles = "PROXY")
  void apiTaskRefusesUndeclaredKey() throws Exception {
    MvcResult result = request(DECLARED_TASK, "{\"codigo\": \"12\", \"owner\": \"2\"}");

    assertThat(result.getResponse().getStatus()).isEqualTo(400);
    assertThat(result.getResponse().getContentAsString()).contains("Undeclared parameter 'owner'");
  }

  @Test
  @DisplayName("An API task fills a declared slot from the client")
  @WithMockUser(roles = "PROXY")
  void apiTaskFillsDeclaredSlot() throws Exception {
    MvcResult result = request(DECLARED_TASK, "{\"codigo\": \"12\"}");

    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    assertThat(uri(result)).endsWith("/Stopcode/12");
  }

  @Test
  @DisplayName("A URL slot the task does not declare refuses the client key")
  @WithMockUser(roles = "PROXY")
  void undeclaredSlotRefused() throws Exception {
    task(
        SLOT_TASK,
        5,
        "{\"command\":\"https://api.example/search/{text}\",\"scope\":\"web-api-query\"}");

    assertThat(request(SLOT_TASK, "{\"text\": \"rambla\"}").getResponse().getStatus())
        .isEqualTo(400);
  }

  @Test
  @DisplayName("A locator sends the request keys it declares to a query task that does not")
  @WithMockUser(roles = "PROXY")
  void locatorRequestKeysReachQueryTask() throws Exception {
    locatorOverApiTask();

    MvcResult sent = request(LOCATOR, "{\"text\": \"rambla\"}");

    assertThat(sent.getResponse().getStatus()).isEqualTo(200);
    String body = sent.getResponse().getContentAsString();
    assertThat(uri(sent)).isEqualTo("https://api.example/geocode");
    Map<String, Object> upstream = JsonPath.read(body, "$.payload.parameters");
    assertThat(upstream).containsEntry("text", "rambla").doesNotContainKey("municipi");
  }

  @Test
  @DisplayName("A locator refuses a key it does not declare as a request row")
  @WithMockUser(roles = "PROXY")
  void locatorRefusesUndeclaredKey() throws Exception {
    locatorOverApiTask();

    MvcResult refused = request(LOCATOR, "{\"text\": \"rambla\", \"owner\": \"2\"}");

    assertThat(refused.getResponse().getStatus()).isEqualTo(400);
    assertThat(refused.getResponse().getContentAsString()).contains("Undeclared parameter 'owner'");
  }

  @Test
  @DisplayName("An API or SQL task refuses a request body, which it would never send")
  @WithMockUser(roles = "PROXY")
  void taskRefusesBody() throws Exception {
    task(
        SQL_TASK,
        5,
        "{\"scope\":\"sql-query\",\"command\":\"SELECT ${a} AS x\","
            + "\"parameters\":[{\"variable\":\"a\",\"type\":\"query\"}]}");
    jdbcTemplate.update("UPDATE stm_task SET tas_connid = 10001 WHERE tas_id = ?", SQL_TASK);

    for (MvcResult refused :
        new MvcResult[] {
          request("API", DECLARED_TASK, "{\"codigo\": \"12\"}", "<wfs:Transaction/>"),
          request("SQL", SQL_TASK, "{\"a\": \"5\"}", "<wfs:Transaction/>")
        }) {
      assertThat(refused.getResponse().getStatus()).isEqualTo(400);
      assertThat(refused.getResponse().getContentAsString())
          .contains("this task does not accept a request body");
    }
    assertThat(request("SQL", SQL_TASK, "{\"a\": \"5\"}", "  ").getResponse().getStatus())
        .isEqualTo(200);
  }

  private void locatorOverApiTask() {
    task(
        QUERY_TASK, 5, "{\"command\":\"https://api.example/geocode\",\"scope\":\"web-api-query\"}");
    task(
        LOCATOR,
        4,
        "{\"parameters\":[{\"variable\":\"resultsPath\",\"type\":\"I\",\"value\":\"/features\"},"
            + "{\"variable\":\"text\",\"type\":\"request\"},"
            + "{\"variable\":\"municipi\",\"type\":\"request\"}]}");
    jdbcTemplate.update(
        "INSERT INTO stm_taskrel (tar_id, tar_type, tar_taskid, tar_taskrelid) VALUES (?,"
            + " 'query-task', ?, ?)",
        LOCATOR,
        LOCATOR,
        QUERY_TASK);
  }

  private void task(int id, int type, String params) {
    jdbcTemplate.update(
        "INSERT INTO stm_task (tas_id, tas_name, tas_gtaskid, tas_ttaskid, tas_params) VALUES (?,"
            + " ?, 10005, ?, ?)",
        id,
        "Task " + id,
        type,
        params);
    jdbcTemplate.update("INSERT INTO stm_rol_tsk (rts_roleid, rts_taskid) VALUES (10001, ?)", id);
    jdbcTemplate.update(
        "INSERT INTO stm_avail_tsk (ats_id, ats_terid, ats_taskid) VALUES (?, ?, ?)",
        id,
        TERRITORY,
        id);
  }

  private static String uri(MvcResult result) throws Exception {
    return JsonPath.read(result.getResponse().getContentAsString(), "$.payload.uri");
  }

  private MvcResult request(int taskId, String parameters) throws Exception {
    return request("API", taskId, parameters, null);
  }

  private MvcResult request(String type, int taskId, String parameters, String body)
      throws Exception {
    String method = body == null ? "GET" : "POST";
    String requestBody = body == null ? "null" : "\"" + body + "\"";
    return mvc.perform(
            post(CONFIG_PROXY_URI)
                .contentType(APPLICATION_JSON)
                .content(
                    """
                    {"appId": %d, "terId": %d, "type": "%s", "typeId": %d, "method": "%s",
                     "parameters": %s, "requestBody": %s}
                    """
                        .formatted(APP, TERRITORY, type, taskId, method, parameters, requestBody)))
        .andReturn();
  }
}
