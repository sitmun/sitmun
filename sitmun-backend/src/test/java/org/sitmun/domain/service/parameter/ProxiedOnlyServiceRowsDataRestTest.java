package org.sitmun.domain.service.parameter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** Rows that only the proxy resolves need a proxied service. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@WithMockUser(roles = "ADMIN")
@DisplayName("Service rows that need a proxied service")
class ProxiedOnlyServiceRowsDataRestTest {

  private static final String ROWS = "http://localhost/api/service-parameters";
  private static final String SERVICES = "http://localhost/api/services";

  @Autowired private MockMvc mvc;
  @Autowired private ServiceRepository services;
  @Autowired private JdbcTemplate jdbc;

  @ParameterizedTest(name = "{0} {1}={2}")
  @CsvSource({
    "WMS, ENV, key:1",
    "WMS, env, key:1",
    "WMS, CQL_FILTER, a=1",
    "WMS, VIEWPARAMS, a:1",
    "WMS, SLD_BODY, <x/>",
    "WFS, FILTER, <Filter/>",
    "WFS, FEATUREID, a.1",
    "WMS, MAP, /maps/a.map",
    "WMS, FORMAT_OPTIONS, key:#{TERR_COD}",
  })
  @DisplayName("A filter or vendor row, or a #{…} value, on a service that is not proxied: 422")
  void refused(String type, String name, String value) throws Exception {
    Service service = service(type, false, "https://example.com/ows");
    mvc.perform(post(ROWS).content(row(service, type, name, value)))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.detail", containsString("proxied service")))
        .andExpect(jsonPath("$.detail", containsString(name)))
        .andExpect(jsonPath("$.properties.businessRule").value(true));
  }

  @ParameterizedTest(name = "{0} {1}={2}")
  @CsvSource({
    "WMS, TRANSPARENT, true",
    "WMS, FORMAT, image/png",
    "INFO, INFO_FORMAT, text/html",
    "WMTS, matrixSet, EPSG:25831",
  })
  @DisplayName("Any other row on a service that is not proxied still saves")
  void kept(String type, String name, String value) throws Exception {
    Service service = service(type.equals("INFO") ? "WMS" : type, false, "https://example.com/ows");
    mvc.perform(post(ROWS).content(row(service, type, name, value)))
        .andExpect(status().isCreated());
  }

  @Test
  @DisplayName("The same filter row on a proxied service saves")
  void proxiedKept() throws Exception {
    Service service = service("WMS", true, "https://example.com/ows");
    mvc.perform(post(ROWS).content(row(service, "WMS", "ENV", "key:#{TERR_COD}")))
        .andExpect(status().isCreated());
  }

  @Test
  @DisplayName("A #{…} in a service URL is refused by the URL check, proxied or not")
  void urlVariableRefused() throws Exception {
    for (boolean proxied : new boolean[] {true, false}) {
      mvc.perform(
              post(SERVICES)
                  .content(
                      """
                      {"name": "T", "type": "WMS", "isProxied": %s,
                       "serviceURL": "https://example.com/ows?map=#{TERR_COD}"}"""
                          .formatted(proxied)))
          .andExpect(status().isBadRequest());
    }
  }

  @Test
  @DisplayName("Turning proxy off while a filter row exists: 422 naming the row")
  void switchOffRefused() throws Exception {
    Service service = service("WMS", true, "https://example.com/ows");
    mvc.perform(post(ROWS).content(row(service, "WMS", "ENV", "key:#{TERR_COD}")))
        .andExpect(status().isCreated());
    mvc.perform(patch(SERVICES + "/" + service.getId()).content("{\"isProxied\": false}"))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.detail", containsString("ENV")));
  }

  @Test
  @DisplayName("Turning proxy off with only plain rows still saves")
  void switchOffKept() throws Exception {
    Service service = service("WMS", true, "https://example.com/ows");
    mvc.perform(post(ROWS).content(row(service, "WMS", "TRANSPARENT", "true")))
        .andExpect(status().isCreated());
    mvc.perform(patch(SERVICES + "/" + service.getId()).content("{\"isProxied\": false}"))
        .andExpect(status().is2xxSuccessful());
  }

  @Test
  @DisplayName("The upgrade-notes query lists a filter row stored earlier on a service not proxied")
  void upgradeQuery() {
    Service service = service("WMS", false, "https://example.com/ows");
    jdbc.update(
        "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_name, pse_type, pse_value) VALUES (?, ?, ?, ?, ?)",
        99101,
        service.getId(),
        "Env",
        "WMS",
        "key:1");
    jdbc.update(
        "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_name, pse_type, pse_value) VALUES (?, ?, ?, ?, ?)",
        99102,
        service.getId(),
        "FORMAT_OPTIONS",
        "WMS",
        "dpi:#{TERR_COD}");
    jdbc.update(
        "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_name, pse_type, pse_value) VALUES (?, ?, ?, ?, ?)",
        99103,
        service.getId(),
        "TRANSPARENT",
        "WMS",
        "true");
    // The query as the upgrade notes give it, with the Oracle form they name for Oracle.
    boolean oracle =
        Boolean.TRUE.equals(
            jdbc.execute(
                (ConnectionCallback<Boolean>)
                    connection ->
                        connection.getMetaData().getDatabaseProductName().startsWith("Oracle")));
    String notProxied = oracle ? "s.ser_proxied = 0" : "s.ser_proxied = false";
    assertThat(
            jdbc
                .queryForList(
                    """
                SELECT p.pse_serid AS service, p.pse_name AS name, p.pse_type AS type
                FROM stm_par_ser p JOIN stm_service s ON s.ser_id = p.pse_serid
                WHERE %s
                  AND (REPLACE(UPPER(p.pse_name), '_', '') IN
                         ('FILTER', 'CQLFILTER', 'FEATUREID', 'RESOURCEID', 'ENV', 'VIEWPARAMS', 'MAP', 'SLD', 'SLDBODY')
                       OR p.pse_value LIKE '%%#{%%')
                """
                        .formatted(notProxied))
                .stream()
                .filter(row -> ((Number) row.get("SERVICE")).intValue() == service.getId())
                .map(row -> row.get("NAME")))
        .containsExactlyInAnyOrder("Env", "FORMAT_OPTIONS");
  }

  private Service service(String type, boolean proxied, String url) {
    return services.saveAndFlush(
        Service.builder()
            .name("Proxied-only " + type)
            .type(type)
            .serviceURL(url)
            .blocked(false)
            .isProxied(proxied)
            .build());
  }

  private static String row(Service service, String type, String name, String value) {
    return """
        {"name": "%s", "type": "%s", "value": "%s", "service": "%s/%d"}"""
        .formatted(name, type, value, SERVICES, service.getId());
  }
}
