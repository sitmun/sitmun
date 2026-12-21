package org.sitmun.authentication.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authentication.dto.UserPasswordAuthenticationRequest;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.sitmun.test.TestUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest(
    properties = {
      "sitmun.authentication.login-rate-limit.max-failures-per-username=3",
      "sitmun.authentication.login-rate-limit.max-failures-per-client=5",
      "sitmun.authentication.login-rate-limit.window=15m"
    })
@AutoConfigureMockMvc
@DisplayName("Login attempt limits")
class AuthenticationControllerRateLimitTest {

  @Autowired private MockMvc mvc;

  @Test
  @DisplayName(
      "After the failures allowed for a username, its next login gets 429 on every endpoint")
  void usernameLimit() throws Exception {
    String ip = uniqueIp();
    for (int i = 0; i < 3; i++) {
      login("/api/authenticate", "admin", "wrong-" + i, ip).andExpect(status().isUnauthorized());
    }

    login("/api/authenticate/admin", "admin", "admin", uniqueIp())
        .andExpect(status().isTooManyRequests())
        .andExpect(header().exists("Retry-After"))
        .andExpect(jsonPath("$.type").value(ProblemTypes.TOO_MANY_REQUESTS));
    login("/api/authenticate/mobile", "admin", "admin", uniqueIp())
        .andExpect(status().isTooManyRequests());
  }

  @Test
  @DisplayName("A username at its limit does not block another user from the same client")
  void otherUserUnaffected() throws Exception {
    String ip = uniqueIp();
    String target = "ghost-" + UUID.randomUUID();
    for (int i = 0; i < 3; i++) {
      login("/api/authenticate", target, "wrong", ip).andExpect(status().isUnauthorized());
    }
    login("/api/authenticate", target, "wrong", ip).andExpect(status().isTooManyRequests());

    login("/api/authenticate", "public", "wrong", ip).andExpect(status().isUnauthorized());
  }

  @Test
  @DisplayName("After the failures allowed for a client address, its next login gets 429")
  void clientLimit() throws Exception {
    String ip = uniqueIp();
    for (int i = 0; i < 5; i++) {
      login("/api/authenticate", "ghost-" + UUID.randomUUID(), "wrong", ip)
          .andExpect(status().isUnauthorized());
    }

    login("/api/authenticate", "ghost-" + UUID.randomUUID(), "wrong", ip)
        .andExpect(status().isTooManyRequests())
        .andExpect(header().exists("Retry-After"));
    login("/api/authenticate", "ghost-" + UUID.randomUUID(), "wrong", uniqueIp())
        .andExpect(status().isUnauthorized());
  }

  @Test
  @DisplayName("A successful login does not count as a failure")
  void successesNotCounted() throws Exception {
    String ip = uniqueIp();
    for (int i = 0; i < 6; i++) {
      login("/api/authenticate/admin", "admin", "admin", ip).andExpect(status().isOk());
    }
  }

  private ResultActions login(String path, String username, String password, String ip)
      throws Exception {
    UserPasswordAuthenticationRequest body = new UserPasswordAuthenticationRequest();
    body.setUsername(username);
    body.setPassword(password);
    return mvc.perform(
        post(path)
            .header("X-Forwarded-For", ip)
            .contentType(MediaType.APPLICATION_JSON)
            .content(TestUtils.asJsonString(body)));
  }

  private static String uniqueIp() {
    int n = UUID.randomUUID().hashCode() & 0xffff;
    return "198.51." + (n >> 8) + "." + (n & 0xff);
  }
}
