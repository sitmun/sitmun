package org.sitmun.domain.service.parameter;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** A NARROW FILTER row names only list variables the configuration declares (decision 51). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@WithMockUser(roles = "ADMIN")
@DisplayName("NARROW FILTER rows with a list variable")
class NarrowListRowDataRestTest {

  private static final String ROWS = "http://localhost/api/service-parameters";
  private static final String TERM =
      "<fes:Filter xmlns:fes=\\\"http://www.opengis.net/fes/2.0\\\"><fes:PropertyIsEqualTo>"
          + "<fes:ValueReference>MUN_INE</fes:ValueReference><fes:Literal>#{%s}</fes:Literal>"
          + "</fes:PropertyIsEqualTo></fes:Filter>";

  @Autowired private MockMvc mvc;
  @Autowired private ServiceRepository services;

  private String row(String variable) {
    Service service =
        services.saveAndFlush(
            Service.builder()
                .name("NARROW list")
                .type("WFS")
                .serviceURL("https://example.com/wfs")
                .blocked(false)
                .isProxied(true)
                .build());
    return """
        {"name": "FILTER", "type": "WFS", "rule": "NARROW", "use": "REQUEST", "value": "%s",
         "service": "http://localhost/api/services/%d"}"""
        .formatted(TERM.formatted(variable), service.getId());
  }

  @Test
  @DisplayName("A declared list variable saves")
  void declaredSaves() throws Exception {
    mvc.perform(post(ROWS).content(row("MUN_INES"))).andExpect(status().isCreated());
  }

  @Test
  @DisplayName("A variable not declared as a list: 422 naming it")
  void undeclaredRefused() throws Exception {
    mvc.perform(post(ROWS).content(row("TERR_COD")))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.detail", containsString("TERR_COD")))
        .andExpect(jsonPath("$.detail", containsString("sitmun.variables.lists")));
  }
}
