package org.sitmun.authorization.client.controller;

import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.sitmun.test.URIConstants.CONFIG_CLIENT_PROFILE_URI;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.infrastructure.persistence.type.i18n.LanguageRepository;
import org.sitmun.infrastructure.persistence.type.i18n.Translation;
import org.sitmun.infrastructure.persistence.type.i18n.TranslationRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("Client profile task title")
class TaskTitleProfileTest {

  // Seeded basic task on sitna.attribution, in the profile of application 10001.
  private static final int TASK_ID = 1;
  private static final String TASK = "$.tasks[?(@.id=='task/" + TASK_ID + "')]";

  @Autowired private MockMvc mvc;
  @Autowired private TaskRepository taskRepository;
  @Autowired private LanguageRepository languageRepository;
  @Autowired private TranslationRepository translationRepository;

  @Test
  @DisplayName("GET: a task sends its title, translated by lang")
  void titleIsTranslated() throws Exception {
    var task = taskRepository.findById(TASK_ID).orElseThrow();
    String original = task.getTitle();
    task.setTitle("Attribution");
    taskRepository.saveAndFlush(task);
    var translation =
        translationRepository.saveAndFlush(
            Translation.builder()
                .element(TASK_ID)
                .column("Task.title")
                .language(languageRepository.findByShortname("es").orElseThrow())
                .translation("Atribución")
                .build());
    try {
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "en"))
          .andExpect(status().isOk())
          .andExpect(jsonPath(TASK + ".title", hasItem("Attribution")));
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "es"))
          .andExpect(status().isOk())
          .andExpect(jsonPath(TASK + ".title", hasItem("Atribución")));
    } finally {
      translationRepository.delete(translation);
      task = taskRepository.findById(TASK_ID).orElseThrow();
      task.setTitle(original);
      taskRepository.saveAndFlush(task);
    }
  }

  @Test
  @DisplayName("GET: a blank title is left out")
  void blankTitleIsOmitted() throws Exception {
    var task = taskRepository.findById(TASK_ID).orElseThrow();
    String original = task.getTitle();
    task.setTitle(" ");
    taskRepository.saveAndFlush(task);
    try {
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001))
          .andExpect(status().isOk())
          .andExpect(jsonPath(TASK + ".title", hasSize(0)));
    } finally {
      task = taskRepository.findById(TASK_ID).orElseThrow();
      task.setTitle(original);
      taskRepository.saveAndFlush(task);
    }
  }
}
