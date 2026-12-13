package org.sitmun.authorization.client.controller;

import static org.hamcrest.Matchers.hasItem;
import static org.sitmun.test.URIConstants.CONFIG_CLIENT_PROFILE_URI;
import static org.sitmun.test.URIConstants.CONFIG_CLIENT_TERRITORY_APPLICATIONS_URI;
import static org.sitmun.test.URIConstants.CONFIG_PROXY_URI;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.application.ApplicationRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * An application in maintenance mode is still listed, so clients can show its maintenance message,
 * but it cannot be opened: no profile, short URL or proxy request.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@DisplayName("Client Configuration — application in maintenance")
class ClientConfigurationMaintenanceApplicationTest {

  private static final int APP_ID = 10001;
  private static final int TERRITORY_ID = 10001;
  private static final String SHORT_URL_URI = "http://localhost/api/config/client/short-url";

  @Autowired private MockMvc mvc;
  @Autowired private ApplicationRepository applicationRepository;

  private void setUnavailable(boolean unavailable) {
    Application application = applicationRepository.findById(APP_ID).orElseThrow();
    application.setIsUnavailable(unavailable);
    applicationRepository.saveAndFlush(application);
  }

  @Test
  @DisplayName("it is still listed, marked unavailable")
  void listed() throws Exception {
    setUnavailable(true);
    mvc.perform(get(CONFIG_CLIENT_TERRITORY_APPLICATIONS_URI, TERRITORY_ID).with(user("internal")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.content[?(@.id == " + APP_ID + ")].isUnavailable", hasItem(true)));
  }

  @Test
  @DisplayName("its profile is forbidden until maintenance ends")
  void profile() throws Exception {
    setUnavailable(true);
    mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, APP_ID, TERRITORY_ID))
        .andExpect(status().isForbidden());
    mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, APP_ID, TERRITORY_ID).with(user("internal")))
        .andExpect(status().isForbidden());
    setUnavailable(false);
    mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, APP_ID, TERRITORY_ID)).andExpect(status().isOk());
  }

  @Test
  @DisplayName("a short URL for its map is forbidden")
  void shortUrl() throws Exception {
    String body =
        "{\"url\":\"http://localhost/viewer/public/map/" + APP_ID + "/" + TERRITORY_ID + "\"}";
    setUnavailable(true);
    mvc.perform(post(SHORT_URL_URI).contentType(APPLICATION_JSON).content(body))
        .andExpect(status().isForbidden());
  }

  @Test
  @WithMockUser(roles = "PROXY")
  @DisplayName("the proxy denies its tasks and services")
  void proxy() throws Exception {
    String task =
        """
        {"appId": %d, "terId": %d, "type": "SQL", "typeId": 10023, "method": "GET"}
        """
            .formatted(APP_ID, TERRITORY_ID);
    mvc.perform(post(CONFIG_PROXY_URI).contentType(APPLICATION_JSON).content(task))
        .andExpect(status().isOk());
    setUnavailable(true);
    mvc.perform(post(CONFIG_PROXY_URI).contentType(APPLICATION_JSON).content(task))
        .andExpect(status().isForbidden());
  }
}
