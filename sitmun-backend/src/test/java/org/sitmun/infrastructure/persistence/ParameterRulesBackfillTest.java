package org.sitmun.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import liquibase.Contexts;
import liquibase.Liquibase;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.CompositeResourceAccessor;
import liquibase.resource.DirectoryResourceAccessor;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;

/**
 * The 1.3.1 backfill of the parameter rule columns, run on rows shaped as a 1.3.0 install leaves
 * them.
 */
class ParameterRulesBackfillTest {

  private static final Path PROJECT_ROOT = Path.of(".").toAbsolutePath().normalize();
  private static final String RELEASE = "releases/1.3.1.yaml";
  private static final String TOPIC = "parameter-rules";

  /** The backfill of each tree, by changeset id. The shipped one is the one the test runs. */
  private static final Map<Path, String> TREES =
      Map.of(
          PROJECT_ROOT.resolve("src/main/resources/db/changelog"),
          "1.3.1-parameter-rules-backfill",
          PROJECT_ROOT.resolve("src/test/resources/db/changelog-test"),
          "1.3.1-parameter-rules-fixtures-backfill",
          PROJECT_ROOT.resolve("../profiles/showcase/liquibase"),
          "1.3.1-showcase-parameter-rules-backfill",
          PROJECT_ROOT.resolve("../profiles/development/backend/liquibase"),
          "1.3.1-dev-parameter-rules-backfill");

  private static final String BACKFILL =
      sql(
          PROJECT_ROOT.resolve("src/main/resources/db/changelog"),
          "1.3.1-" + TOPIC + "-backfill-postgresql");

  /** The OLPARAM type rewrite of each tree, by changeset id. */
  private static final Map<Path, String> OLPARAM_TREES =
      Map.of(
          PROJECT_ROOT.resolve("src/main/resources/db/changelog"),
          "1.3.1-parameter-rules-olparam-type",
          PROJECT_ROOT.resolve("src/test/resources/db/changelog-test"),
          "1.3.1-parameter-rules-fixtures-olparam-type",
          PROJECT_ROOT.resolve("../profiles/showcase/liquibase"),
          "1.3.1-showcase-parameter-rules-olparam-type",
          PROJECT_ROOT.resolve("../profiles/development/backend/liquibase"),
          "1.3.1-dev-parameter-rules-olparam-type");

  private static final String OLPARAM_TYPE =
      sql(
          PROJECT_ROOT.resolve("src/main/resources/db/changelog"),
          "1.3.1-parameter-rules-olparam-type");

  private static DataSource dataSource;

  @BeforeAll
  static void migrate() throws Exception {
    var h2 = new JdbcDataSource();
    h2.setURL("jdbc:h2:mem:parameter-rules-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
    h2.setUser("sa");
    dataSource = h2;
    try (var connection = dataSource.getConnection()) {
      var database =
          DatabaseFactory.getInstance()
              .findCorrectDatabaseImplementation(new JdbcConnection(connection));
      var resources =
          new CompositeResourceAccessor(
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/test/resources")),
              new DirectoryResourceAccessor(PROJECT_ROOT.resolve("src/main/resources")));
      try (var liquibase =
          new Liquibase("db/changelog-test/db.changelog-master.yaml", resources, database)) {
        liquibase.update(new Contexts());
      }
    }
    try (var connection = dataSource.getConnection()) {
      legacyRows(connection);
      backfill(connection);
    }
  }

  @Test
  @DisplayName("Fixture rows loaded after the release changelog are backfilled too")
  void fixtureRowsAreBackfilled() throws SQLException {
    assertThat(serviceRow(10001)).isEqualTo("UI FIXED");
    assertThat(serviceRow(10003)).isEqualTo("REQUEST FIXED");
  }

  @Test
  @DisplayName("Service rows follow the 1.3.1 backfill table")
  void serviceRows() throws SQLException {
    Map<Integer, String> expected = new LinkedHashMap<>();
    expected.put(91001, "BOTH FIXED"); // WMS SRS on a proxied WMS service
    expected.put(91002, "BOTH FIXED"); // WMS crs, any case
    expected.put(91003, "REQUEST FIXED"); // WMS ENV
    expected.put(91004, "REQUEST FIXED"); // GETMAP SRS: an operation row is never BOTH
    expected.put(91005, "REQUEST FIXED"); // INFO
    expected.put(91006, "UI FIXED"); // OLPARAM
    expected.put(91007, "null null"); // VARY
    expected.put(91008, "null null"); // a WFS row on a WMS service
    expected.put(91009, "UI FIXED"); // INFO (GFI): not an OGC name
    expected.put(91010, "UI FIXED"); // a padded name is not an OGC name either
    expected.put(91011, "REQUEST FIXED"); // STYLES: an override of the layer's style settings
    expected.put(92001, "REQUEST FIXED"); // WMS SRS on a direct WMS service
    expected.put(92002, "REQUEST FIXED"); // a type stored in lower case, as 1.3.0 reads it
    expected.put(92003, "BOTH CLIENT"); // a row a 1.3.1 admin already set
    expected.put(93001, "BOTH FIXED"); // WFS SRS on a proxied WFS service
    expected.put(93002, "null null"); // a WMS row on a WFS service
    expected.put(93003, "UI FIXED"); // OLPARAM on WFS
    expected.put(94001, "UI FIXED"); // WMTS
    expected.put(94002, "UI FIXED"); // OLPARAM on WMTS
    expected.put(94003, "null null"); // a WMS row on a WMTS service
    expected.put(95001, "null null"); // any row on a TC service
    expected.put(95002, "null null");
    for (var entry : expected.entrySet()) {
      assertThat(row("stm_par_ser", "pse", entry.getKey()))
          .as("row %d", entry.getKey())
          .isEqualTo(entry.getValue());
    }
  }

  @Test
  @DisplayName("Layer rows follow the 1.3.1 backfill table, and are never BOTH")
  void layerRows() throws SQLException {
    Map<Integer, String> expected = new LinkedHashMap<>();
    expected.put(96001, "REQUEST FIXED"); // WMS SRS on a layer of a proxied WMS service
    expected.put(96002, "REQUEST FIXED"); // GETMAP
    expected.put(96003, "UI FIXED"); // OLPARAM
    expected.put(96004, "null null"); // a WFS row on a WMS layer
    expected.put(96005, "UI FIXED"); // not an OGC name
    expected.put(96006, "UI FIXED"); // WMTS on a WMTS layer
    for (var entry : expected.entrySet()) {
      assertThat(row("stm_par_gs", "gs", entry.getKey()))
          .as("row %d", entry.getKey())
          .isEqualTo(entry.getValue());
    }
  }

  @Test
  @DisplayName("A second run changes nothing, and no existing value or type changes")
  void backfillIsIdempotentAndKeepsValues() throws SQLException {
    try (var connection = dataSource.getConnection()) {
      String before = snapshot(connection);
      backfill(connection);
      assertThat(snapshot(connection)).isEqualTo(before);
      assertThat(
              text(
                  connection,
                  "SELECT pse_type || '/' || pse_value FROM stm_par_ser" + " WHERE pse_id = 91006"))
          .isEqualTo("OLPARAM/true");
    }
  }

  @Test
  @DisplayName("PSE_VALUE takes no value, and both tables carry the ALLOWED text column")
  void columns() {
    assertThatCode(
            () -> {
              try (var connection = dataSource.getConnection();
                  var statement = connection.createStatement()) {
                statement.execute(
                    "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_name, pse_type,"
                        + " pse_use, pse_rule, pse_allowed) VALUES (99999, 91000, 'X', 'WMS', 'REQUEST',"
                        + " 'CLIENT', '{\"type\": \"enum\", \"values\": [{\"value\": \"a\"}]}')");
                statement.execute("SELECT gs_allowed FROM stm_par_gs");
                statement.execute("DELETE FROM stm_par_ser WHERE pse_id = 99999");
              }
            })
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName(
      "Every tree runs the shipped backfill, and Oracle differs only in its boolean literal")
  void everyTreeRunsTheShippedBackfill() {
    TREES.forEach(
        (tree, id) -> {
          assertThat(sql(tree, id + "-postgresql")).as("%s postgresql", tree).isEqualTo(BACKFILL);
          assertThat(sql(tree, id + "-oracle").replace("ser_proxied = 1", "ser_proxied = TRUE"))
              .as("%s oracle", tree)
              .isEqualTo(BACKFILL);
        });
  }

  @Test
  @DisplayName(
      "An OLPARAM UI row takes its service's protocol as type; an inactive one keeps OLPARAM")
  void olparamRowsTakeTheServiceType() throws SQLException {
    try (var connection = dataSource.getConnection()) {
      connection.setAutoCommit(false);
      try {
        run(connection, OLPARAM_TYPE);
        String once = snapshot(connection);
        run(connection, OLPARAM_TYPE);
        assertThat(snapshot(connection)).isEqualTo(once);
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("stm_par_ser pse 91006", "WMS UI");
        expected.put("stm_par_ser pse 93003", "WFS UI");
        expected.put("stm_par_ser pse 94002", "WMTS UI");
        expected.put("stm_par_ser pse 95002", "OLPARAM null");
        expected.put("stm_par_gs gs 96003", "WMS UI");
        for (var entry : expected.entrySet()) {
          String[] key = entry.getKey().split(" ");
          assertThat(
                  text(
                      connection,
                      String.format(
                          "SELECT %1$s_type || ' ' || COALESCE(%1$s_use, 'null') FROM %2$s"
                              + " WHERE %1$s_id = %3$s",
                          key[1], key[0], key[2])))
              .as(entry.getKey())
              .isEqualTo(entry.getValue());
        }
      } finally {
        connection.rollback();
        connection.setAutoCommit(true);
      }
    }
  }

  @Test
  @DisplayName(
      "The upgrade report lists inactive rows, rows moved to the viewer and style overrides")
  void upgradeReportListsTheRowsTheUpgradeMoved() throws Exception {
    String report =
        Files.readString(
            PROJECT_ROOT.resolve("../docs/upgrade/1.3.0-to-1.3.1-parameter-report.sql"));
    try (var connection = dataSource.getConnection()) {
      connection.setAutoCommit(false);
      try {
        run(connection, OLPARAM_TYPE);
        Map<String, String> listed = new LinkedHashMap<>();
        try (var statement = connection.createStatement();
            var result = statement.executeQuery(report)) {
          while (result.next()) {
            if (result.getInt("row_id") >= 91000) {
              listed.put(
                  result.getString("row_kind") + " " + result.getInt("row_id"),
                  result.getString("reason"));
            }
          }
        }
        String inactive = "inactive: type not used by this service type";
        String olparam = "viewer option: was OLPARAM";
        String notOgc = "viewer option: name is not an OGC name";
        String override = "override: replaces the layer's style settings";
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("layer 96002", override);
        expected.put("layer 96003", olparam);
        expected.put("layer 96004", inactive);
        expected.put("layer 96005", notOgc);
        expected.put("service 91006", olparam);
        expected.put("service 91007", inactive);
        expected.put("service 91008", inactive);
        expected.put("service 91009", notOgc);
        expected.put("service 91010", notOgc);
        expected.put("service 91011", override);
        expected.put("service 93002", inactive);
        expected.put("service 93003", olparam);
        expected.put("service 94003", inactive);
        expected.put("service 95001", inactive);
        expected.put("service 95002", inactive);
        assertThat(listed).containsExactlyInAnyOrderEntriesOf(expected);
      } finally {
        connection.rollback();
        connection.setAutoCommit(true);
      }
    }
  }

  @Test
  @DisplayName("Every tree runs the shipped OLPARAM rewrite, and the code lists drop OLPARAM")
  void everyTreeRunsTheShippedOlparamRewrite() throws SQLException {
    OLPARAM_TREES.forEach(
        (tree, id) -> assertThat(sql(tree, id)).as("%s", tree).isEqualTo(OLPARAM_TYPE));
    try (var connection = dataSource.getConnection()) {
      assertThat(
              text(
                  connection,
                  "SELECT CAST(COUNT(*) AS VARCHAR(10)) FROM stm_codelist WHERE cod_value = 'OLPARAM'"))
          .isEqualTo("0");
    }
  }

  private static void legacyRows(Connection connection) throws SQLException {
    try (var statement = connection.createStatement()) {
      service(statement, 91000, "WMS", true);
      service(statement, 92000, "WMS", false);
      service(statement, 93000, "WFS", true);
      service(statement, 94000, "WMTS", false);
      service(statement, 95000, "TC", false);
      Object[][] rows = {
        {91001, 91000, "WMS", "SRS"},
        {91002, 91000, "WMS", "crs"},
        {91003, 91000, "WMS", "ENV"},
        {91004, 91000, "GETMAP", "SRS"},
        {91005, 91000, "INFO", "INFO_FORMAT"},
        {91006, 91000, "OLPARAM", "singleTile"},
        {91007, 91000, "VARY", "TIME"},
        {91008, 91000, "WFS", "OUTPUTFORMAT"},
        {91009, 91000, "INFO", "INFO (GFI)"},
        {91010, 91000, "WMS", "ENV "},
        {91011, 91000, "WMS", "STYLES"},
        {92001, 92000, "WMS", "SRS"},
        {92002, 92000, "wms", "FORMAT"},
        {93001, 93000, "WFS", "SRS"},
        {93002, 93000, "WMS", "STYLES"},
        {93003, 93000, "OLPARAM", "gn_roads"},
        {94001, 94000, "WMTS", "matrixSet"},
        {94002, 94000, "OLPARAM", "opacity"},
        {94003, 94000, "WMS", "FORMAT"},
        {95001, 95000, "WMS", "FORMAT"},
        {95002, 95000, "OLPARAM", "opacity"}
      };
      for (Object[] row : rows) {
        statement.execute(
            String.format(
                "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_type,"
                    + " pse_name, pse_value) VALUES (%d, %d, '%s', '%s', 'true')",
                row));
      }
      statement.execute(
          "INSERT INTO stm_par_ser (pse_id, pse_serid, pse_type, pse_name, pse_value,"
              + " pse_use, pse_rule) VALUES (92003, 92000, 'WMS', 'DPI', '96', 'BOTH', 'CLIENT')");
      layer(statement, 96000, 91000);
      layer(statement, 96100, 94000);
      Object[][] layerRows = {
        {96001, 96000, "WMS", "SRS"}, {96002, 96000, "GETMAP", "STYLES"},
        {96003, 96000, "OLPARAM", "opacity"}, {96004, 96000, "WFS", "OUTPUTFORMAT"},
        {96005, 96000, "WMS", "map.layer[a]"}, {96006, 96100, "WMTS", "format"}
      };
      for (Object[] row : layerRows) {
        statement.execute(
            String.format(
                "INSERT INTO stm_par_gs (gs_id, gs_geoid, gs_type, gs_name,"
                    + " gs_value) VALUES (%d, %d, '%s', '%s', 'v')",
                row));
      }
    }
  }

  private static void service(
      java.sql.Statement statement, int id, String protocol, boolean proxied) throws SQLException {
    statement.execute(
        String.format(
            "INSERT INTO stm_service (ser_id, ser_name, ser_url,"
                + " ser_protocol, ser_blocked, ser_proxied) VALUES (%d, 'backfill %d',"
                + " 'https://example.com/%d', '%s', false, %s)",
            id, id, id, protocol, proxied));
  }

  private static void layer(java.sql.Statement statement, int id, int serviceId)
      throws SQLException {
    statement.execute(
        String.format(
            "INSERT INTO stm_geoinfo (geo_id, geo_name, geo_layers,"
                + " geo_queryabl, geo_queryact, geo_blocked, geo_serid) VALUES (%d, 'backfill %d', 'a',"
                + " false, false, false, %d)",
            id, id, serviceId));
  }

  private static void backfill(Connection connection) throws SQLException {
    run(connection, BACKFILL);
  }

  private static void run(Connection connection, String script) throws SQLException {
    try (var statement = connection.createStatement()) {
      for (String sql : script.split(";")) {
        if (!sql.isBlank()) {
          statement.execute(sql);
        }
      }
    }
  }

  /** The inline SQL of one changeset of a tree's 1.3.1 changelog. */
  @SuppressWarnings("unchecked")
  private static String sql(Path tree, String id) {
    try {
      List<Map<String, Object>> entries =
          (List<Map<String, Object>>)
              new Yaml()
                  .<Map<String, Object>>load(Files.readString(tree.resolve(RELEASE)))
                  .get("databaseChangeLog");
      return entries.stream()
          .map(entry -> (Map<String, Object>) entry.get("changeSet"))
          .filter(changeSet -> changeSet != null && id.equals(changeSet.get("id")))
          .map(changeSet -> (List<Map<String, Map<String, Object>>>) changeSet.get("changes"))
          .map(changes -> (String) changes.get(0).get("sql").get("sql"))
          .findFirst()
          .orElseThrow(() -> new AssertionError(tree + " has no changeset " + id));
    } catch (java.io.IOException exception) {
      throw new java.io.UncheckedIOException(exception);
    }
  }

  private static String serviceRow(int id) throws SQLException {
    return row("stm_par_ser", "pse", id);
  }

  private static String row(String table, String prefix, int id) throws SQLException {
    try (var connection = dataSource.getConnection()) {
      return text(
          connection,
          String.format(
              "SELECT COALESCE(%1$s_use, 'null') || ' ' ||"
                  + " COALESCE(%1$s_rule, 'null') FROM %2$s WHERE %1$s_id = %3$d",
              prefix, table, id));
    }
  }

  private static String snapshot(Connection connection) throws SQLException {
    return text(
            connection,
            "SELECT LISTAGG(pse_id || pse_type || pse_name || COALESCE(pse_value,"
                + " '-') || COALESCE(pse_use, '-') || COALESCE(pse_rule, '-'), ',') WITHIN GROUP (ORDER BY"
                + " pse_id) FROM stm_par_ser")
        + text(
            connection,
            "SELECT LISTAGG(gs_id || gs_type || gs_name || COALESCE(gs_use, '-')"
                + " || COALESCE(gs_rule, '-'), ',') WITHIN GROUP (ORDER BY gs_id) FROM stm_par_gs");
  }

  private static String text(Connection connection, String sql) throws SQLException {
    try (var statement = connection.createStatement();
        var result = statement.executeQuery(sql)) {
      assertThat(result.next()).as(sql).isTrue();
      return result.getString(1);
    }
  }
}
