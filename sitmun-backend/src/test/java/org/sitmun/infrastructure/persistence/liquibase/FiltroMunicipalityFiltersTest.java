package org.sitmun.infrastructure.persistence.liquibase;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import liquibase.Contexts;
import liquibase.Liquibase;
import liquibase.database.Database;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.CompositeResourceAccessor;
import liquibase.resource.DirectoryResourceAccessor;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * The 1.3.1 conversion of 1.2 FILTRO layer rows, run on rows shaped as a 1.2 install leaves them.
 */
class FiltroMunicipalityFiltersTest {

  private static final Path PROJECT_ROOT = Path.of(".").toAbsolutePath().normalize();
  private static final String OGC = "xmlns:ogc=\"http://www.opengis.net/ogc\"";

  private static DataSource dataSource;

  @BeforeAll
  static void migrate() throws Exception {
    var h2 = new JdbcDataSource();
    h2.setURL("jdbc:h2:mem:filtro-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
    h2.setUser("sa");
    dataSource = h2;
    try (var connection = dataSource.getConnection()) {
      var resources =
          new CompositeResourceAccessor(
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/test/resources")),
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/main/resources")));
      try (var liquibase =
          new Liquibase(
              "db/changelog-test/db.changelog-master.yaml", resources, database(connection))) {
        liquibase.update(new Contexts());
      }
    }
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement()) {
      service(statement, 81000, "WMS", true);
      service(statement, 82000, "WMS", false);
      service(statement, 83000, "WFS", false);
      service(statement, 84000, "WFS", true);
      layer(statement, 81001, 81000, "a"); // one column, written three times
      filtro(statement, 81001, "sitmun:MUN_INE", "sitmun:MUN_INE", "sitmun:MUN_INE");
      layer(statement, 81002, 81000, "a"); // two columns
      filtro(statement, 81002, "COD_MUNI", "MUN_INE");
      layer(statement, 81003, 81000, "a,b"); // several WMS names
      filtro(statement, 81003, "MUNICIPI");
      layer(statement, 81004, 81000, "a"); // a filter row already there
      filtro(statement, 81004, "MUN_INE");
      statement.execute(
          "INSERT INTO stm_par_gs (gs_id, gs_geoid, gs_name, gs_value, gs_type, gs_use, gs_rule)"
              + " VALUES (81900, 81004, 'CQL_FILTER', 'MUN_INE = 1', 'WMS', 'REQUEST', 'FIXED')");
      layer(statement, 81005, 81000, "a"); // a column needing escape
      filtro(statement, 81005, "A&B");
      layer(statement, 82001, 82000, "a"); // service not proxied
      filtro(statement, 82001, "MUN_INE");
      layer(statement, 83001, 83000, "a"); // WFS, not proxied
      filtro(statement, 83001, "MUN_INE");
      layer(statement, 84001, 84000, "a"); // proxied WFS
      filtro(statement, 84001, "MUN_INE");
      layer(statement, 81006, 81000, "a"); // no FILTRO row
    }
    try (var connection = dataSource.getConnection()) {
      convert(connection);
    }
  }

  @Test
  @DisplayName("A layer on a proxied WMS gets one FIXED WMS FILTER row on its columns")
  void proxiedWmsLayersGetAFilterRow() throws SQLException {
    assertThat(filterRows(81001)).containsExactly("WMS REQUEST FIXED " + filter("sitmun:MUN_INE"));
    assertThat(filterRows(81002))
        .containsExactly(
            "WMS REQUEST FIXED "
                + "<ogc:Filter "
                + OGC
                + "><ogc:Or>"
                + term("COD_MUNI")
                + term("MUN_INE")
                + "</ogc:Or></ogc:Filter>");
    assertThat(filterRows(81003)).containsExactly("WMS REQUEST FIXED " + filter("MUNICIPI"));
    assertThat(filterRows(81005)).containsExactly("WMS REQUEST FIXED " + filter("A&amp;B"));
  }

  @Test
  @DisplayName("Layers off a proxied WMS, or with a filter row already, are left as they are")
  void otherLayersAreLeftAsTheyAre() throws SQLException {
    assertThat(filterRows(81004)).containsExactly("WMS REQUEST FIXED MUN_INE = 1");
    assertThat(filterRows(82001)).isEmpty();
    assertThat(filterRows(83001)).isEmpty();
    assertThat(filterRows(84001)).isEmpty();
    assertThat(filterRows(81006)).isEmpty();
    assertThat(count("SELECT COUNT(*) FROM stm_par_gi WHERE pgi_type = 'FILTRO'")).isEqualTo(11);
  }

  @Test
  @DisplayName("The sequence moves past the new rows, and a second run changes nothing")
  void sequenceAndSecondRun() throws Exception {
    int rows = count("SELECT COUNT(*) FROM stm_par_gs");
    assertThat(count("SELECT seq_count FROM stm_sequence WHERE seq_name = 'GS_ID'"))
        .isGreaterThan(count("SELECT MAX(gs_id) FROM stm_par_gs"));
    try (var connection = dataSource.getConnection()) {
      convert(connection);
    }
    assertThat(count("SELECT COUNT(*) FROM stm_par_gs")).isEqualTo(rows);
  }

  @Test
  @DisplayName("The upgrade notes' query lists the FILTRO layers that still have no filter row")
  void upgradeNotesListTheLayersLeftAsTheyWere() throws Exception {
    String notes = Files.readString(PROJECT_ROOT.resolve("../docs/upgrade/1.3.0-to-1.3.1.md"));
    String section = notes.substring(notes.indexOf("## 1.2 FILTRO rows"));
    int start = section.indexOf("```sql") + "```sql".length();
    String query = section.substring(start, section.indexOf("```", start)).strip();
    List<Integer> listed = new ArrayList<>();
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var result = statement.executeQuery(query.replaceAll(";$", ""))) {
      while (result.next()) {
        listed.add(result.getInt("layer"));
      }
    }
    assertThat(listed).containsExactly(82001, 83001, 84001);
  }

  @Test
  @DisplayName("The 1.3.1 changelog runs the conversion")
  void releaseRunsTheConversion() throws Exception {
    assertThat(
            Files.readString(
                PROJECT_ROOT.resolve("src/main/resources/db/changelog/releases/1.3.1.yaml")))
        .contains("class: " + FiltroMunicipalityFilters.class.getName());
  }

  private static String term(String column) {
    return "<ogc:PropertyIsEqualTo><ogc:PropertyName>"
        + column
        + "</ogc:PropertyName><ogc:Literal>#{MUN_INES}</ogc:Literal></ogc:PropertyIsEqualTo>";
  }

  private static String filter(String column) {
    return "<ogc:Filter " + OGC + ">" + term(column) + "</ogc:Filter>";
  }

  private static List<String> filterRows(int layer) throws SQLException {
    List<String> rows = new ArrayList<>();
    try (var connection = dataSource.getConnection();
        var statement =
            connection.prepareStatement(
                "SELECT gs_type, gs_use, gs_rule, gs_value FROM stm_par_gs"
                    + " WHERE gs_geoid = ? AND UPPER(gs_name) IN ('FILTER', 'CQL_FILTER')")) {
      statement.setInt(1, layer);
      try (var result = statement.executeQuery()) {
        while (result.next()) {
          rows.add(
              String.join(
                  " ",
                  result.getString(1),
                  result.getString(2),
                  result.getString(3),
                  result.getString(4)));
        }
      }
    }
    return rows;
  }

  private static int count(String sql) throws SQLException {
    try (var connection = dataSource.getConnection();
        var statement = connection.createStatement();
        var result = statement.executeQuery(sql)) {
      result.next();
      return result.getInt(1);
    }
  }

  /** Runs the conversion as its changeset does, in one committed transaction. */
  private static void convert(Connection connection) throws Exception {
    Database database = database(connection);
    new FiltroMunicipalityFilters().execute(database);
    database.commit();
  }

  private static Database database(Connection connection) throws Exception {
    return DatabaseFactory.getInstance()
        .findCorrectDatabaseImplementation(new JdbcConnection(connection));
  }

  private static void service(Statement statement, int id, String protocol, boolean proxied)
      throws SQLException {
    statement.execute(
        String.format(
            "INSERT INTO stm_service (ser_id, ser_name, ser_url, ser_protocol, ser_blocked,"
                + " ser_proxied) VALUES (%d, 'filtro %d', 'https://example.com/%d', '%s', false, %s)",
            id, id, id, protocol, proxied));
  }

  private static void layer(Statement statement, int id, int serviceId, String names)
      throws SQLException {
    statement.execute(
        String.format(
            "INSERT INTO stm_geoinfo (geo_id, geo_name, geo_layers, geo_queryabl, geo_queryact,"
                + " geo_blocked, geo_serid) VALUES (%d, 'filtro %d', '%s', false, false, false, %d)",
            id, id, names, serviceId));
  }

  private static int filtroRow = 81100;

  private static void filtro(Statement statement, int layer, String... columns)
      throws SQLException {
    for (String column : columns) {
      statement.execute(
          String.format(
              "INSERT INTO stm_par_gi (pgi_id, pgi_giid, pgi_name, pgi_value, pgi_type)"
                  + " VALUES (%d, %d, 'FILTRO', '%s', 'FILTRO')",
              filtroRow++, layer, column));
    }
  }
}
