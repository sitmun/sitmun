package org.sitmun.authentication.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authentication.dto.UserPasswordAuthenticationRequest;
import org.sitmun.infrastructure.config.Profiles;
import org.sitmun.test.AdditiveActiveProfiles;
import org.sitmun.test.TestUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@AdditiveActiveProfiles(value = {Profiles.LDAP, Profiles.MAIL})
@DisplayName("Authentication Controller LDAP + Mail enabled tests")
class AuthenticationControllerLdapMailTest {

  private static final LocalLdapServer LDAP = LocalLdapServer.start();

  @Autowired private MockMvc mvc;

  @DynamicPropertySource
  static void ldapUrl(DynamicPropertyRegistry registry) {
    registry.add("sitmun.authentication.ldap.url", LDAP::url);
  }

  @AfterAll
  static void stopLdapServer() {
    LDAP.stop();
  }

  @Test
  @DisplayName("POST /api/authenticate with LDAP and Mail returns 200 and an access-token cookie")
  void postAuthenticateWithLdapAndMailReturnsAccessToken() throws Exception {
    UserPasswordAuthenticationRequest login = new UserPasswordAuthenticationRequest();
    login.setUsername("admin");
    login.setPassword("admin");

    mvc.perform(
            post("/api/authenticate")
                .contentType(MediaType.APPLICATION_JSON)
                .content(TestUtils.asJsonString(login)))
        .andExpect(status().isOk())
        .andExpect(cookie().exists(AuthenticationController.ACCESS_TOKEN_COOKIE_NAME));
  }
}
