package org.sitmun.authorization.proxy.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.sitmun.infrastructure.security.core.SecurityConstants.PUBLIC_PRINCIPAL;
import static org.sitmun.test.URIConstants.CONFIG_PROXY_URI;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.jayway.jsonpath.JsonPath;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

/** Proxy configuration requests that the backend answers although its policy should refuse them. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProxyRequestPolicyAuditControllerTest {

  private static final int APP = 10001;
  private static final int TERRITORY = 10001;

  @Autowired private MockMvc mvc;
  @Autowired private RoleRepository roleRepository;
  @Autowired private TaskRepository taskRepository;
  @Autowired private ServiceRepository serviceRepository;
  @Autowired private JdbcTemplate jdbcTemplate;

  @Test
  @DisplayName("F1: type URL with a reachable task id does not return the service with that id")
  @WithMockUser(roles = "PROXY")
  void urlTypeDoesNotReachService() throws Exception {
    Integer id = reachableTaskIds().stream().sorted().findFirst().orElseThrow();
    assertThat(serviceRepository.existsById(id)).isFalse();
    jdbcTemplate.update(
        "INSERT INTO stm_service (ser_id, ser_name, ser_url, ser_protocol, ser_blocked)"
            + " VALUES (?, 'Blocked WMS sharing a task id', 'https://secret.example/wms', 'WMS', ?)",
        id,
        true);
    MvcResult result =
        mvc.perform(
                post(CONFIG_PROXY_URI)
                    .contentType(APPLICATION_JSON)
                    .content(
                        """
                        {"appId": %d, "terId": %d, "type": "URL", "typeId": %d, "method": "GET",
                         "parameters": {"REQUEST": "GetMap", "LAYERS": "anything",
                                        "SLD_BODY": "<StyledLayerDescriptor/>"}}
                        """
                            .formatted(APP, TERRITORY, id)))
            .andReturn();
    String body = result.getResponse().getContentAsString();
    assertThat(result.getResponse().getStatus())
        .as("type URL, id %d answered with %s", id, body)
        .isEqualTo(403);
  }

  @Test
  @DisplayName("F9: a template value cannot add a dot segment to an API task URL")
  @WithMockUser(roles = "PROXY")
  void apiTemplateValueCannotAddDotSegment() throws Exception {
    assertThat(reachableTaskIds()).contains(10035);

    MvcResult result =
        mvc.perform(
                post(CONFIG_PROXY_URI)
                    .contentType(APPLICATION_JSON)
                    .content(
                        """
                        {"appId": %d, "terId": %d, "type": "API", "typeId": 10035, "method": "GET",
                         "parameters": {"codigo": ".."}}
                        """
                            .formatted(APP, TERRITORY)))
            .andReturn();
    int status = result.getResponse().getStatus();
    String body = result.getResponse().getContentAsString();
    if (status == 200) {
      String uri = JsonPath.read(body, "$.payload.uri");
      assertThat(uri).as("upstream URI").doesNotEndWith("/..").doesNotContain("/../");
    } else {
      assertThat(status).isEqualTo(400);
    }
  }

  private Set<Integer> reachableTaskIds() {
    var roles =
        roleRepository.findRolesByApplicationAndUserAndTerritory(PUBLIC_PRINCIPAL, APP, TERRITORY);
    return taskRepository.findByRolesAndTerritory(roles, TERRITORY).stream()
        .map(Task::getId)
        .collect(Collectors.toSet());
  }
}
