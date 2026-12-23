package org.sitmun.authentication.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
@AdditiveActiveProfiles(value = Profiles.LDAP)
@DisplayName("Login with a directory that names people by their full name, as Active Directory")
class AuthenticationControllerLdapSearchTest {

  private static final LocalLdapServer LDAP = LocalLdapServer.start();

  @Autowired private MockMvc mvc;

  @DynamicPropertySource
  static void search(DynamicPropertyRegistry registry) {
    registry.add("sitmun.authentication.ldap.url", LDAP::url);
    registry.add("sitmun.authentication.ldap.user-dn-pattern", () -> "");
    registry.add("sitmun.authentication.ldap.user-search-base", () -> "ou=Personas");
    registry.add("sitmun.authentication.ldap.user-search-filter", () -> "(sAMAccountName={0})");
  }

  @AfterAll
  static void stopLdapServer() {
    LDAP.stop();
  }

  @ParameterizedTest(name = "{0} / {1}: {2}")
  @CsvSource({
    "internal, password12, 200",
    "internal, wrong, 401",
    "user12, password12, 401",
    "*, password12, 401"
  })
  @DisplayName("The user is found by the login name and the directory checks the password")
  void login(String username, String password, int expected) throws Exception {
    UserPasswordAuthenticationRequest login = new UserPasswordAuthenticationRequest();
    login.setUsername(username);
    login.setPassword(password);

    mvc.perform(
            post("/api/authenticate")
                .contentType(MediaType.APPLICATION_JSON)
                .content(TestUtils.asJsonString(login)))
        .andExpect(status().is(expected));
  }
}
