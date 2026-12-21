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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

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

  @Test
  @DisplayName("X-Forwarded-For names the client address, not the connection's")
  void xForwardedForIsTheClient() throws Exception {
    String socket = uniqueIp();
    String client = uniqueIp();
    spendClientLimit(socket, "X-Forwarded-For", client);

    failedLogin(socket, "X-Forwarded-For", client).andExpect(status().isTooManyRequests());
    failedLogin(socket, "X-Forwarded-For", uniqueIp()).andExpect(status().isUnauthorized());
  }

  @Test
  @DisplayName("The first address in X-Forwarded-For is the client")
  void firstXForwardedForAddressIsTheClient() throws Exception {
    String socket = uniqueIp();
    String client = uniqueIp();
    spendClientLimit(socket, "X-Forwarded-For", client + ", " + uniqueIp());

    failedLogin(socket, "X-Forwarded-For", client).andExpect(status().isTooManyRequests());
  }

  @Test
  @DisplayName("Forwarded names the client address, not the connection's")
  void forwardedIsTheClient() throws Exception {
    String socket = uniqueIp();
    String client = uniqueIp();
    spendClientLimit(socket, "Forwarded", "for=" + client + ";proto=https");

    failedLogin(socket, "Forwarded", "for=" + client).andExpect(status().isTooManyRequests());
    failedLogin(socket, "Forwarded", "for=" + uniqueIp()).andExpect(status().isUnauthorized());
  }

  @Test
  @DisplayName("Without forwarding headers the connection's address is the client")
  void connectionAddressIsTheClientWithoutHeaders() throws Exception {
    String client = uniqueIp();
    spendClientLimit(client, null, null);

    failedLogin(client, null, null).andExpect(status().isTooManyRequests());
    failedLogin(uniqueIp(), null, null).andExpect(status().isUnauthorized());
  }

  /** Sends the five failures the client limit allows, each for a new username. */
  private void spendClientLimit(String socket, String header, String value) throws Exception {
    for (int i = 0; i < 5; i++) {
      failedLogin(socket, header, value).andExpect(status().isUnauthorized());
    }
  }

  /**
   * Sends a wrong password for a new username over a connection from {@code socket}, with {@code
   * header} set to {@code value} when {@code header} is not null.
   */
  private ResultActions failedLogin(String socket, String header, String value) throws Exception {
    UserPasswordAuthenticationRequest body = new UserPasswordAuthenticationRequest();
    body.setUsername("ghost-" + UUID.randomUUID());
    body.setPassword("wrong");
    MockHttpServletRequestBuilder request =
        post("/api/authenticate")
            .with(
                r -> {
                  r.setRemoteAddr(socket);
                  return r;
                })
            .contentType(MediaType.APPLICATION_JSON)
            .content(TestUtils.asJsonString(body));
    return mvc.perform(header == null ? request : request.header(header, value));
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
