package org.sitmun.administration.controller;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.test.BaseTest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;

@DisplayName("POST /api/search-types/check")
class SearchTypeCheckControllerTest extends BaseTest {

  @Autowired private TaskRepository taskRepository;

  private static final String LAYER_TYPE =
      "{\"layer\":{\"sitmunRef\":\"layer\",\"id\":%d},\"queryProperties\":{\"firstQueryWord\":[\"nom\"]}}";

  @Test
  @DisplayName("401 without a session")
  void anonymous() throws Exception {
    mvc.perform(
            post("/api/search-types/check")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"types\":{}}"))
        .andExpect(status().isUnauthorized());
  }

  @Test
  @WithMockUser(roles = "USER")
  @DisplayName("403 for a user who is not an admin")
  void notAdmin() throws Exception {
    mvc.perform(
            post("/api/search-types/check")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"types\":{}}"))
        .andExpect(status().isForbidden());
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("A type of a task not saved yet is not checked")
  void noTask() throws Exception {
    mvc.perform(
            post("/api/search-types/check")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"types\":{\"placeName\":" + LAYER_TYPE.formatted(1) + "}}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.types.placeName.state").value("not-checked"))
        .andExpect(jsonPath("$.types.placeName.reasons[0].code").value("no-task"));
  }

  @Test
  @WithMockUser(roles = "ADMIN")
  @DisplayName("Unsaved settings naming a layer that does not exist are not checked")
  void missingLayer() throws Exception {
    int taskId = taskRepository.findAll().get(0).getId();

    mvc.perform(
            post("/api/search-types/check")
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"taskId\":"
                        + taskId
                        + ",\"types\":{\"custom-0\":"
                        + LAYER_TYPE.formatted(999_999)
                        + "}}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.types.custom-0.state").value("not-checked"))
        .andExpect(jsonPath("$.types.custom-0.reasons[0].code").value("layer-missing"))
        .andExpect(jsonPath("$.roles").isArray())
        .andExpect(jsonPath("$.territories").isArray());
  }
}
