package org.sitmun.infrastructure.persistence.liquibase;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import liquibase.change.custom.CustomTaskChange;
import liquibase.database.Database;
import liquibase.database.jvm.JdbcConnection;
import liquibase.exception.CustomChangeException;
import liquibase.exception.ValidationErrors;
import liquibase.resource.ResourceAccessor;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.authorization.proxy.parameter.FilterLists;

/**
 * Writes a FIXED WMS {@code FILTER} layer row for each layer that filtered by municipality in 1.2
 * with {@code FILTRO} rows, so the proxy limits its GetMap and GetFeatureInfo to the user's
 * territories. The row is an OGC filter that keeps the feature when a {@code FILTRO} column equals
 * {@code #{MUN_INES}}, which the proxy writes once per territory code. Only layers whose service is
 * a proxied WMS are converted, and only when they have no {@code FILTER} or {@code CQL_FILTER} row;
 * the others are logged and left as they are, as are the {@code FILTRO} rows. A second run changes
 * nothing.
 */
@Slf4j
public class FiltroMunicipalityFilters implements CustomTaskChange {

  static final String NOT_PROXIED = "service not proxied";
  static final String NOT_WMS = "service is not a WMS";
  static final String HAS_FILTER = "layer already has a FILTER or CQL_FILTER row";

  /** A layer with FILTRO rows, as the conversion reads it. */
  record Layer(
      int id, String protocol, boolean proxied, List<String> columns, boolean hasFilterRow) {}

  /** The FIXED WMS FILTER value for a layer, or why the layer is left as it is. */
  record Conversion(String value, String skipped) {}

  private final List<Integer> converted = new ArrayList<>();

  /** The filter a layer gets, or the reason it gets none. */
  static Conversion convert(Layer layer) {
    if (!"WMS".equalsIgnoreCase(layer.protocol())) {
      return new Conversion(null, NOT_WMS);
    }
    if (!layer.proxied()) {
      return new Conversion(null, NOT_PROXIED);
    }
    if (layer.hasFilterRow()) {
      return new Conversion(null, HAS_FILTER);
    }
    Set<String> columns = new LinkedHashSet<>();
    layer.columns().stream().map(String::strip).filter(c -> !c.isEmpty()).forEach(columns::add);
    StringBuilder terms = new StringBuilder();
    for (String column : columns) {
      terms
          .append("<ogc:PropertyIsEqualTo><ogc:PropertyName>")
          .append(escape(column))
          .append(
              "</ogc:PropertyName><ogc:Literal>#{MUN_INES}</ogc:Literal></ogc:PropertyIsEqualTo>");
    }
    String body = columns.size() > 1 ? "<ogc:Or>" + terms + "</ogc:Or>" : terms.toString();
    return new Conversion(
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\">" + body + "</ogc:Filter>", null);
  }

  private static String escape(String text) {
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
  }

  @Override
  public void execute(Database database) throws CustomChangeException {
    Connection connection = ((JdbcConnection) database.getConnection()).getUnderlyingConnection();
    try {
      Map<Integer, Conversion> conversions = new LinkedHashMap<>();
      for (Layer layer : layers(connection)) {
        Conversion conversion = convert(layer);
        conversions.put(layer.id(), conversion);
        if (conversion.skipped() != null) {
          log.warn("FILTRO on layer {} not converted: {}", layer.id(), conversion.skipped());
        }
      }
      int next = nextId(connection);
      try (PreparedStatement insert =
          connection.prepareStatement(
              "INSERT INTO stm_par_gs (gs_id, gs_geoid, gs_name, gs_value, gs_type, gs_use,"
                  + " gs_rule) VALUES (?, ?, 'FILTER', ?, 'WMS', 'REQUEST', 'FIXED')")) {
        for (Map.Entry<Integer, Conversion> entry : conversions.entrySet()) {
          if (entry.getValue().value() == null) {
            continue;
          }
          insert.setInt(1, next++);
          insert.setInt(2, entry.getKey());
          insert.setString(3, entry.getValue().value());
          insert.executeUpdate();
          converted.add(entry.getKey());
        }
      }
      if (!converted.isEmpty()) {
        try (PreparedStatement sequence =
            connection.prepareStatement(
                "UPDATE stm_sequence SET seq_count = ? WHERE seq_name = 'GS_ID'")) {
          sequence.setInt(1, next);
          sequence.executeUpdate();
        }
      }
    } catch (SQLException e) {
      throw new CustomChangeException("Cannot convert FILTRO rows", e);
    }
    log.info("FILTRO rows converted to WMS FILTER rows on layers {}", converted);
  }

  /** The layers with FILTRO rows, with their FILTRO columns in row order. */
  private static List<Layer> layers(Connection connection) throws SQLException {
    Set<Integer> filtered = filteredLayers(connection);
    Map<Integer, Layer> layers = new LinkedHashMap<>();
    try (PreparedStatement select =
            connection.prepareStatement(
                "SELECT g.geo_id, s.ser_protocol, s.ser_proxied, p.pgi_value"
                    + " FROM stm_par_gi p JOIN stm_geoinfo g ON g.geo_id = p.pgi_giid"
                    + " LEFT JOIN stm_service s ON s.ser_id = g.geo_serid"
                    + " WHERE p.pgi_type = 'FILTRO'"
                    + " ORDER BY g.geo_id, p.pgi_order, p.pgi_id");
        ResultSet rows = select.executeQuery()) {
      while (rows.next()) {
        int id = rows.getInt(1);
        String protocol = rows.getString(2);
        boolean proxied = rows.getBoolean(3);
        layers
            .computeIfAbsent(
                id,
                key -> new Layer(key, protocol, proxied, new ArrayList<>(), filtered.contains(key)))
            .columns()
            .add(rows.getString(4));
      }
    }
    return new ArrayList<>(layers.values());
  }

  /** The layers that already carry a FILTER or CQL_FILTER row. */
  private static Set<Integer> filteredLayers(Connection connection) throws SQLException {
    Set<Integer> layers = new LinkedHashSet<>();
    try (PreparedStatement select =
            connection.prepareStatement("SELECT gs_geoid, gs_name FROM stm_par_gs");
        ResultSet rows = select.executeQuery()) {
      while (rows.next()) {
        if (FilterLists.filterKey(rows.getString(2))) {
          layers.add(rows.getInt(1));
        }
      }
    }
    return layers;
  }

  /** The next free layer row id: past both the stored rows and the sequence. */
  private static int nextId(Connection connection) throws SQLException {
    return Math.max(
        single(connection, "SELECT COALESCE(MAX(gs_id), 0) + 1 FROM stm_par_gs"),
        single(
            connection,
            "SELECT COALESCE(MAX(seq_count), 0) FROM stm_sequence WHERE seq_name = 'GS_ID'"));
  }

  private static int single(Connection connection, String sql) throws SQLException {
    try (PreparedStatement select = connection.prepareStatement(sql);
        ResultSet row = select.executeQuery()) {
      return row.next() ? row.getInt(1) : 0;
    }
  }

  @Override
  public String getConfirmationMessage() {
    return "FILTRO rows converted to WMS FILTER rows on layers " + converted;
  }

  @Override
  public void setUp() {}

  @Override
  public void setFileOpener(ResourceAccessor resourceAccessor) {}

  @Override
  public ValidationErrors validate(Database database) {
    return new ValidationErrors();
  }
}
