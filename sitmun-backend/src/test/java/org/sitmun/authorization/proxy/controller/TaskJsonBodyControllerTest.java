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
import tools.jackson.databind.ObjectMapper;

/**
 * An API task that declares body parameters is sent upstream as a JSON POST built from those
 * parameters only, as sitmun-touristic expects ({@code request.service.ts} sends a JSON object of
 * its required body parameters).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class TaskJsonBodyControllerTest {

  private static final int APP = 10001;
  private static final int TERRITORY = 10001;
  private static final int BODY_TASK = 99041;
  private static final int QUERY_ONLY_TASK = 99042;
  private static final ObjectMapper JSON = new ObjectMapper();

  @Autowired private MockMvc mvc;
  @Autowired private JdbcTemplate jdbcTemplate;

  @Test
  @DisplayName("A client body fills the declared body keys and goes upstream as a JSON POST")
  @WithMockUser(roles = "PROXY")
  void bodyKeysBecomeJsonPost() throws Exception {
    bodyTask();

    MvcResult result = request(BODY_TASK, Map.of("lang", "ca"), "{\"text\":\"rambla\"}");

    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    String response = result.getResponse().getContentAsString();
    assertThat((String) JsonPath.read(response, "$.payload.method")).isEqualTo("POST");
    assertThat((String) JsonPath.read(response, "$.payload.contentType"))
        .isEqualTo("application/json");
    assertThat(JSON.readTree((String) JsonPath.read(response, "$.payload.body")))
        .isEqualTo(JSON.readTree("{\"text\":\"rambla\",\"source\":\"sitmun\"}"));
    Map<String, String> query = JsonPath.read(response, "$.payload.parameters");
    assertThat(query).containsEntry("lang", "ca").doesNotContainKeys("text", "source");
  }

  @Test
  @DisplayName("A task's provided body value wins over the client's, as a query key's does")
  @WithMockUser(roles = "PROXY")
  void providedBodyValueWins() throws Exception {
    bodyTask();

    MvcResult result = request(BODY_TASK, Map.of(), "{\"text\":\"a\",\"source\":\"other\"}");

    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    assertThat(
            JSON.readTree(
                (String)
                    JsonPath.read(result.getResponse().getContentAsString(), "$.payload.body")))
        .isEqualTo(JSON.readTree("{\"text\":\"a\",\"source\":\"sitmun\"}"));
  }

  @Test
  @DisplayName("A body key the task does not declare is refused")
  @WithMockUser(roles = "PROXY")
  void undeclaredBodyKey() throws Exception {
    bodyTask();

    MvcResult result = request(BODY_TASK, Map.of(), "{\"text\":\"a\",\"owner\":\"2\"}");

    assertThat(result.getResponse().getStatus()).isEqualTo(400);
    assertThat(result.getResponse().getContentAsString()).contains("Undeclared parameter 'owner'");
  }

  @Test
  @DisplayName("A query key sent in the body, or a body key sent in the query, is refused")
  @WithMockUser(roles = "PROXY")
  void keysStayWhereDeclared() throws Exception {
    bodyTask();

    MvcResult queryInBody = request(BODY_TASK, Map.of(), "{\"lang\":\"ca\"}");
    MvcResult bodyInQuery = request(BODY_TASK, Map.of("text", "a"), "{}");

    assertThat(queryInBody.getResponse().getStatus()).isEqualTo(400);
    assertThat(queryInBody.getResponse().getContentAsString())
        .contains("'lang' is not a body parameter");
    assertThat(bodyInQuery.getResponse().getStatus()).isEqualTo(400);
    assertThat(bodyInQuery.getResponse().getContentAsString())
        .contains("'text' is a body parameter");
  }

  @Test
  @DisplayName("A body that is not a JSON object of strings is refused")
  @WithMockUser(roles = "PROXY")
  void bodyMustBeObjectOfStrings() throws Exception {
    bodyTask();

    for (String body : new String[] {"<wfs:Transaction/>", "[\"a\"]", "{\"text\":{\"a\":1}}"}) {
      MvcResult result = request(BODY_TASK, Map.of(), body);
      assertThat(result.getResponse().getStatus()).isEqualTo(400);
      assertThat(result.getResponse().getContentAsString())
          .contains("the request body must be a JSON object of text values");
    }
  }

  @Test
  @DisplayName("Without a client body, the declared body keys still go upstream as a JSON POST")
  @WithMockUser(roles = "PROXY")
  void noClientBodyStillPosts() throws Exception {
    bodyTask();

    MvcResult result = request(BODY_TASK, Map.of(), null);

    assertThat(result.getResponse().getStatus()).isEqualTo(200);
    String response = result.getResponse().getContentAsString();
    assertThat((String) JsonPath.read(response, "$.payload.method")).isEqualTo("POST");
    assertThat(JSON.readTree((String) JsonPath.read(response, "$.payload.body")))
        .isEqualTo(JSON.readTree("{\"source\":\"sitmun\"}"));
  }

  @Test
  @DisplayName("An API task with no body parameters still refuses a body and stays a GET")
  @WithMockUser(roles = "PROXY")
  void queryOnlyTaskRefusesBody() throws Exception {
    task(
        QUERY_ONLY_TASK,
        "{\"command\":\"https://api.example/search\",\"scope\":\"web-api-query\","
            + "\"parameters\":[{\"variable\":\"text\",\"type\":\"query\"}]}");

    MvcResult refused = request(QUERY_ONLY_TASK, Map.of(), "{\"text\":\"a\"}");
    MvcResult get = request(QUERY_ONLY_TASK, Map.of("text", "a"), null);

    assertThat(refused.getResponse().getStatus()).isEqualTo(400);
    assertThat(refused.getResponse().getContentAsString())
        .contains("this task does not accept a request body");
    assertThat(get.getResponse().getStatus()).isEqualTo(200);
    assertThat((String) JsonPath.read(get.getResponse().getContentAsString(), "$.payload.method"))
        .isEqualTo("GET");
  }

  private void bodyTask() {
    task(
        BODY_TASK,
        "{\"command\":\"https://api.example/search\",\"scope\":\"web-api-query\","
            + "\"parameters\":["
            + "{\"variable\":\"lang\",\"type\":\"query\"},"
            + "{\"variable\":\"text\",\"type\":\"body\",\"required\":true},"
            + "{\"variable\":\"source\",\"type\":\"body\",\"value\":\"sitmun\",\"provided\":true}"
            + "]}");
  }

  private void task(int id, String params) {
    jdbcTemplate.update(
        "INSERT INTO stm_task (tas_id, tas_name, tas_gtaskid, tas_ttaskid, tas_params) VALUES (?,"
            + " ?, 10005, 5, ?)",
        id,
        "Task " + id,
        params);
    jdbcTemplate.update("INSERT INTO stm_rol_tsk (rts_roleid, rts_taskid) VALUES (10001, ?)", id);
    jdbcTemplate.update(
        "INSERT INTO stm_avail_tsk (ats_id, ats_terid, ats_taskid) VALUES (?, ?, ?)",
        id,
        TERRITORY,
        id);
  }

  private MvcResult request(int taskId, Map<String, String> parameters, String body)
      throws Exception {
    return mvc.perform(
            post(CONFIG_PROXY_URI)
                .contentType(APPLICATION_JSON)
                .content(
                    """
                    {"appId": %d, "terId": %d, "type": "API", "typeId": %d, "method": "%s",
                     "parameters": %s, "requestBody": %s}
                    """
                        .formatted(
                            APP,
                            TERRITORY,
                            taskId,
                            body == null ? "GET" : "POST",
                            JSON.writeValueAsString(parameters),
                            JSON.writeValueAsString(body))))
        .andReturn();
  }
}
