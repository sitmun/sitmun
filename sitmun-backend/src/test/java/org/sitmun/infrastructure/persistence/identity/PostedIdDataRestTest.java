package org.sitmun.infrastructure.persistence.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("Client-chosen ids on create")
@WithMockUser(roles = "ADMIN")
class PostedIdDataRestTest {

  private static final String ROWS = "http://localhost/api/service-parameters";
  private static final String TREES = "http://localhost/api/trees";
  private static final int TREE_WITH_RADIO_FOLDER = 10001;
  private static final int UNUSED_ID = 987654;

  @Autowired private MockMvc mvc;
  @Autowired private JdbcTemplate jdbc;

  private final List<String> created = new ArrayList<>();

  @AfterEach
  void cleanup() throws Exception {
    for (String location : created) {
      mvc.perform(delete(location));
    }
  }

  @Test
  @DisplayName("POST with an id creates a new row and leaves the row with that id unchanged")
  void existingId() throws Exception {
    int original = create(ROWS, row("", "image/png", 10006));
    Map<String, Object> before = storedRow(original);

    int copy = create(ROWS, row("\"id\": %d,".formatted(original), "image/jpeg", 10005));

    assertThat(copy).isNotEqualTo(original);
    assertThat(storedRow(original)).isEqualTo(before);
    assertThat(storedRow(copy)).containsEntry("PSE_VALUE", "image/jpeg");
    assertThat(
            jdbc.queryForObject(
                "SELECT PSE_SERID FROM STM_PAR_SER WHERE PSE_ID = ?", Integer.class, copy))
        .isEqualTo(10005);
  }

  @Test
  @DisplayName("POST with an id creates a row with a generated id when no row has that id")
  void unusedId() throws Exception {
    int copy = create(ROWS, row("\"id\": %d,".formatted(UNUSED_ID), "image/png", 10006));

    assertThat(copy).isNotEqualTo(UNUSED_ID);
    assertThat(storedRow(copy)).containsEntry("PSE_VALUE", "image/png");
  }

  @Test
  @DisplayName(
      "The posted id is gone before the tree handler checks it as a change to the stored tree")
  void handlersSeeNoId() throws Exception {
    int copy =
        create(
            TREES,
            "{\"id\": %d, \"name\": \"Copy\", \"type\": \"touristic\"}"
                .formatted(TREE_WITH_RADIO_FOLDER));

    assertThat(copy).isNotEqualTo(TREE_WITH_RADIO_FOLDER);
  }

  @Test
  @DisplayName("PUT to an unused id is refused, as it cannot create a row under that id")
  void putToUnusedId() throws Exception {
    mvc.perform(put(ROWS + "/" + UNUSED_ID).content(row("", "image/png", 10006)))
        .andExpect(status().isMethodNotAllowed());
  }

  private static String row(String id, String value, int service) {
    return """
        {%s "name": "FORMAT", "type": "WMS", "value": "%s",
         "service": "http://localhost/api/services/%d"}"""
        .formatted(id, value, service);
  }

  private int create(String collection, String body) throws Exception {
    var response =
        mvc.perform(post(collection).content(body))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse();
    created.add(response.getHeader("Location"));
    return JsonPath.read(response.getContentAsString(), "$.id");
  }

  private Map<String, Object> storedRow(int id) {
    return jdbc.queryForMap("SELECT * FROM STM_PAR_SER WHERE PSE_ID = ?", id);
  }
}
