package org.sitmun.infrastructure.persistence.liquibase;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import liquibase.Contexts;
import liquibase.Liquibase;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.CompositeResourceAccessor;
import liquibase.resource.DirectoryResourceAccessor;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** The upgrade notes' query for 1.2 FILTRO layers, run on the upgraded schema. */
class FiltroLayersQueryTest {

  private static final Path PROJECT_ROOT = Path.of(".").toAbsolutePath().normalize();

  @Test
  @DisplayName("The upgrade notes' query lists each FILTRO layer with its selection service")
  void listsFiltroLayersWithTheirSelectionService() throws Exception {
    var h2 = new JdbcDataSource();
    h2.setURL("jdbc:h2:mem:filtro-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
    h2.setUser("sa");
    try (var connection = h2.getConnection()) {
      var resources =
          new CompositeResourceAccessor(
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/test/resources")),
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/main/resources")));
      try (var liquibase =
          new Liquibase(
              "db/changelog-test/db.changelog-master.yaml",
              resources,
              DatabaseFactory.getInstance()
                  .findCorrectDatabaseImplementation(new JdbcConnection(connection)))) {
        liquibase.update(new Contexts());
      }
    }
    try (var connection = h2.getConnection()) {
      try (var statement = connection.createStatement()) {
        statement.execute(
            "INSERT INTO stm_service (ser_id, ser_name, ser_url, ser_protocol, ser_blocked,"
                + " ser_proxied) VALUES (81000, 'filtro wms', 'https://example.com/wms', 'WMS',"
                + " false, true), (81500, 'filtro wfs', 'https://example.com/wfs', 'WFS', false,"
                + " false)");
        statement.execute(
            "INSERT INTO stm_geoinfo (geo_id, geo_name, geo_layers, geo_queryabl, geo_queryact,"
                + " geo_blocked, geo_serid, geo_serselid) VALUES"
                + " (81001, 'selected', 'a', false, false, false, 81000, 81500),"
                + " (81002, 'not selected', 'a', false, false, false, 81000, NULL),"
                + " (81003, 'no filtro', 'a', false, false, false, 81000, 81500)");
        statement.execute(
            "INSERT INTO stm_par_gi (pgi_id, pgi_giid, pgi_name, pgi_value, pgi_type) VALUES"
                + " (81101, 81001, 'FILTRO', 'sitmun:MUN_INE', 'FILTRO'),"
                + " (81102, 81001, 'FILTRO', 'sitmun:MUN_INE', 'FILTRO'),"
                + " (81103, 81002, 'FILTRO', 'MUN_INE', 'FILTRO')");
      }

      String notes = Files.readString(PROJECT_ROOT.resolve("../docs/upgrade/1.3.0-to-1.3.1.md"));
      String section = notes.substring(notes.indexOf("## 1.2 FILTRO rows"));
      int start = section.indexOf("```sql") + "```sql".length();
      String query = section.substring(start, section.indexOf("```", start)).strip();
      List<String> listed = new ArrayList<>();
      try (var statement = connection.createStatement();
          var result = statement.executeQuery(query.replaceAll(";$", ""))) {
        while (result.next()) {
          listed.add(
              result.getInt("layer")
                  + " "
                  + result.getString("selection_service")
                  + " "
                  + result.getString("selection_type"));
        }
      }
      assertThat(listed).containsExactly("81001 81500 WFS", "81002 null null");
    }
  }
}
