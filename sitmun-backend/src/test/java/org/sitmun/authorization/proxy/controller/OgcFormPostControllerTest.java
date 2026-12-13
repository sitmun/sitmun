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

/** A client form POST is checked as KVP and sent upstream as the service declares. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class OgcFormPostControllerTest {

  private static final int SERVICE = 10001;

  @Autowired private MockMvc mvc;
  @Autowired private JdbcTemplate jdbcTemplate;

  private MvcResult form(String parameters) throws Exception {
    return mvc.perform(
            post(CONFIG_PROXY_URI)
                .contentType(APPLICATION_JSON)
                .content(
                    """
                    {"appId": 10001, "terId": 10001, "type": "WMTS", "typeId": %d,
                     "method": "POST", "form": true, "parameters": %s}
                    """
                        .formatted(SERVICE, parameters)))
        .andReturn();
  }

  @Test
  @DisplayName("A form request goes upstream as a form POST rebuilt from the checked keys")
  @WithMockUser(roles = "PROXY")
  void rebuiltFormPost() throws Exception {
    MvcResult result = form("{\"REQUEST\": [\"GetCapabilities\"]}");

    String body = result.getResponse().getContentAsString();
    assertThat(result.getResponse().getStatus()).as(body).isEqualTo(200);
    assertThat((String) JsonPath.read(body, "$.payload.method")).isEqualTo("POST");
    assertThat((String) JsonPath.read(body, "$.payload.contentType"))
        .isEqualTo("application/x-www-form-urlencoded");
    assertThat((String) JsonPath.read(body, "$.payload.body")).contains("REQUEST=GetCapabilities");
    assertThat((Map<?, ?>) JsonPath.read(body, "$.payload.parameters")).isEmpty();
  }

  @Test
  @DisplayName("With Form POST upstream off, the same request goes upstream as a GET")
  @WithMockUser(roles = "PROXY")
  void getWhenTurnedOff() throws Exception {
    jdbcTemplate.update(
        "UPDATE stm_service SET ser_form_post = ? WHERE ser_id = ?", false, SERVICE);

    MvcResult result = form("{\"REQUEST\": [\"GetCapabilities\"]}");

    String body = result.getResponse().getContentAsString();
    assertThat(result.getResponse().getStatus()).as(body).isEqualTo(200);
    assertThat((String) JsonPath.read(body, "$.payload.method")).isEqualTo("GET");
    assertThat((String) JsonPath.read(body, "$.payload.parameters.REQUEST"))
        .isEqualTo("GetCapabilities");
    assertThat((Object) JsonPath.read(body, "$.payload.body")).isNull();
  }

  @Test
  @DisplayName("A form key a GET may not send is refused the same way")
  @WithMockUser(roles = "PROXY")
  void formKeyCheckedAsKvp() throws Exception {
    MvcResult result =
        form("{\"REQUEST\": [\"GetCapabilities\"], \"SLD_BODY\": [\"<StyledLayerDescriptor/>\"]}");

    assertThat(result.getResponse().getStatus()).isIn(400, 403);
  }
}
