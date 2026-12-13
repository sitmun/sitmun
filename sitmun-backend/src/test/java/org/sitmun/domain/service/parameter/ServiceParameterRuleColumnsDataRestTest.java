package org.sitmun.domain.service.parameter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** The 1.3.1 use, rule and allowed columns through the admin API. */
@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("Service parameter rule columns")
class ServiceParameterRuleColumnsDataRestTest {

  private static final String ROWS = "http://localhost/api/service-parameters";
  private static final String SERVICE = "http://localhost/api/services/10006";

  @Autowired private MockMvc mvc;
  @Autowired private CartographyServiceParameterRepository layerRows;
  @Autowired private CartographyRepository layers;
  @Autowired private JdbcTemplate jdbc;
  @Autowired private ServiceRepository services;

  private String location;

  @AfterEach
  @WithMockUser(roles = "ADMIN")
  void cleanup() throws Exception {
    if (location != null) {
      mvc.perform(delete(location)).andExpect(status().isNoContent());
    }
  }

  @Test
  @DisplayName("A row created without use and rule is a REQUEST, FIXED row, as older admins expect")
  @WithMockUser(roles = "ADMIN")
  void defaultsForOlderClients() throws Exception {
    create(
        """
        {"name": "FORMAT", "type": "WMS", "value": "image/png", "service": "%s"}"""
            .formatted(SERVICE));
    mvc.perform(get(location))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.use", is("REQUEST")))
        .andExpect(jsonPath("$.rule", is("FIXED")));
  }

  @Test
  @DisplayName("Use, rule and the allowed constraint text are stored as sent")
  @WithMockUser(roles = "ADMIN")
  void storedAsSent() throws Exception {
    String allowed = "{\\\"type\\\": \\\"pattern\\\", \\\"value\\\": \\\"dpi:\\\\\\\\d{2,3}\\\"}";
    create(
        """
        {"name": "FORMAT_OPTIONS", "type": "GETMAP", "value": "dpi:96", "use": "BOTH",
         "rule": "DEFAULT", "allowed": "%s", "service": "%s"}"""
            .formatted(allowed, SERVICE));
    mvc.perform(get(location))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.use", is("BOTH")))
        .andExpect(jsonPath("$.rule", is("DEFAULT")))
        .andExpect(
            jsonPath("$.allowed", is("{\"type\": \"pattern\", \"value\": \"dpi:\\\\d{2,3}\"}")));
  }

  @Test
  @DisplayName("A PUT from an older admin, which sends no use and rule, keeps the stored ones")
  @WithMockUser(roles = "ADMIN")
  void olderClientPut() throws Exception {
    create(
        """
        {"name": "FORMAT_OPTIONS", "type": "GETMAP", "value": "dpi:96", "use": "BOTH",
         "rule": "DEFAULT", "service": "%s"}"""
            .formatted(SERVICE));
    mvc.perform(
            put(location)
                .content(
                    """
                    {"name": "FORMAT_OPTIONS", "type": "GETMAP", "value": "dpi:120",
                     "service": "%s"}"""
                        .formatted(SERVICE)))
        .andExpect(status().is2xxSuccessful());
    mvc.perform(get(location))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.value", is("dpi:120")))
        .andExpect(jsonPath("$.use", is("BOTH")))
        .andExpect(jsonPath("$.rule", is("DEFAULT")));
  }

  @Test
  @DisplayName("The admin API refuses a row the rules refuse")
  @WithMockUser(roles = "ADMIN")
  void refused() throws Exception {
    mvc.perform(
            post(ROWS)
                .content(
                    """
                    {"name": "DPI", "type": "GETMAP", "value": "96", "use": "REQUEST",
                     "rule": "CLIENT", "service": "%s"}"""
                        .formatted(SERVICE)))
        .andExpect(status().is4xxClientError())
        .andExpect(jsonPath("$.detail", org.hamcrest.Matchers.containsString("takes no value")));
  }

  @Test
  @Transactional
  @DisplayName("A layer row stores use, rule and allowed, and defaults to REQUEST, FIXED")
  void layerRow() {
    var layer = layers.findById(10003).orElseThrow();
    var defaulted =
        layerRows.save(
            CartographyServiceParameter.builder()
                .name("FORMAT")
                .type("WMS")
                .value("image/png")
                .cartography(layer)
                .build());
    var set =
        layerRows.save(
            CartographyServiceParameter.builder()
                .name("DPI")
                .type("GETMAP")
                .use(Use.REQUEST)
                .rule(Control.CLIENT)
                .allowed("{\"type\": \"range\", \"min\": 72, \"max\": 300}")
                .cartography(layer)
                .build());
    layerRows.flush();
    assertThat(layerRows.findById(defaulted.getId()).orElseThrow())
        .extracting(CartographyServiceParameter::getUse, CartographyServiceParameter::getRule)
        .containsExactly(Use.REQUEST, Control.FIXED);
    assertThat(layerRows.findById(set.getId()).orElseThrow())
        .extracting(CartographyServiceParameter::getRule, CartographyServiceParameter::getAllowed)
        .containsExactly(Control.CLIENT, "{\"type\": \"range\", \"min\": 72, \"max\": 300}");
  }

  @Test
  @DisplayName("A 3000-character value is stored and read back whole")
  @WithMockUser(roles = "ADMIN")
  void longValueKeptWhole() throws Exception {
    String value = "x".repeat(3000);
    create(
        """
        {"name": "FORMAT_OPTIONS", "type": "WMS", "value": "%s", "service": "%s"}"""
            .formatted(value, SERVICE));
    mvc.perform(get(location)).andExpect(status().isOk()).andExpect(jsonPath("$.value", is(value)));
  }

  @Test
  @DisplayName("A value over 4000 characters is refused, never stored cut short")
  @WithMockUser(roles = "ADMIN")
  void tooLongValueRefused() throws Exception {
    mvc.perform(
            post(ROWS)
                .content(
                    """
                    {"name": "FORMAT_OPTIONS", "type": "WMS", "value": "%s", "service": "%s"}"""
                        .formatted("x".repeat(4001), SERVICE)))
        .andExpect(status().isBadRequest())
        .andExpect(content().string(containsString("value")))
        .andExpect(content().string(containsString("4000")));
  }

  @Test
  @Transactional
  @DisplayName("A layer FILTER row longer than 250 characters is stored whole")
  void longLayerFilterKeptWhole() {
    String filter =
        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:Or>"
            + ("<fes:PropertyIsEqualTo><fes:ValueReference>sitmun:MUN_INE</fes:ValueReference>"
                    + "<fes:Literal>08019</fes:Literal></fes:PropertyIsEqualTo>")
                .repeat(3)
            + "</fes:Or></fes:Filter>";
    assertThat(filter).hasSizeGreaterThan(280);
    var row =
        layerRows.save(
            CartographyServiceParameter.builder()
                .name("FILTER")
                .type("WFS")
                .rule(Control.NARROW)
                .value(filter)
                .cartography(layers.findById(10003).orElseThrow())
                .build());
    layerRows.flush();
    assertThat(
            jdbc.queryForObject(
                "SELECT gs_value FROM stm_par_gs WHERE gs_id = ?", String.class, row.getId()))
        .isEqualTo(filter);
  }

  @Test
  @DisplayName(
      "Stray env0 and env1 rows save beside a FIXED ENV row; a second ENV in another case does not")
  @WithMockUser(roles = "ADMIN")
  void envRowsFromOlderInstalls() throws Exception {
    java.util.List<String> created = new java.util.ArrayList<>();
    Service proxied =
        services.save(
            Service.builder()
                .name("Proxied ENV")
                .type("WMS")
                .serviceURL("https://example.com/ows")
                .blocked(false)
                .isProxied(true)
                .build());
    String service = "http://localhost/api/services/" + proxied.getId();
    try {
      for (String[] row :
          new String[][] {
            {"ENV", "key:#{TERR_COD}"}, {"env0", "TERR_COD"}, {"env1", "#{TERR_COD}"}
          }) {
        created.add(
            mvc.perform(post(ROWS).content(envRow(row[0], row[1], service)))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getHeader("Location"));
      }
      mvc.perform(post(ROWS).content(envRow("env", "key:#{TERR_COD}", service)))
          .andExpect(status().isUnprocessableEntity())
          .andExpect(jsonPath("$.detail", is("ENV and env overlap on an operation")));
    } finally {
      for (String row : created) {
        mvc.perform(delete(row)).andExpect(status().isNoContent());
      }
      services.delete(proxied);
    }
  }

  private static String envRow(String name, String value, String service) {
    return """
        {"name": "%s", "type": "WMS", "value": "%s", "service": "%s"}"""
        .formatted(name, value, service);
  }

  private void create(String content) throws Exception {
    location =
        mvc.perform(post(ROWS).content(content))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse()
            .getHeader("Location");
  }
}
