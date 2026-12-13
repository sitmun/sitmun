package org.sitmun.infrastructure.persistence.liquibase;

import static org.sitmun.domain.DomainConstants.Tasks.PARAMETER_TYPE_REQUEST;
import static org.sitmun.domain.DomainConstants.Tasks.SCOPE_WEB_API_QUERY;
import static org.sitmun.domain.DomainConstants.Tasks.TASK_TYPE_ID_LOCATOR;

import java.io.StringReader;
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
import java.util.TreeSet;
import liquibase.change.custom.CustomTaskChange;
import liquibase.database.Database;
import liquibase.database.jvm.JdbcConnection;
import liquibase.exception.CustomChangeException;
import liquibase.exception.ValidationErrors;
import liquibase.resource.ResourceAccessor;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.infrastructure.util.UriTemplateExpander;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

/**
 * Writes the keys a task accepts from a client into its stored parameters, so the proxy checks them
 * against explicit declarations. Adds a {@code request} row to each locator for {@code text} and
 * for the {@code requestParam} of each territory filter, and a {@code template} row to each proxied
 * API task for each URL slot it does not declare. Rows already there are kept, so a second run
 * changes nothing. A task whose parameters are not a JSON object is left as it is.
 */
@Slf4j
public class TaskParameterDeclarations implements CustomTaskChange {

  private static final ObjectMapper JSON = new ObjectMapper();
  private static final String TEMPLATE = "template";

  private final List<String> changed = new ArrayList<>();

  @Override
  public void execute(Database database) throws CustomChangeException {
    Connection connection = ((JdbcConnection) database.getConnection()).getUnderlyingConnection();
    Map<Integer, String> updates = new LinkedHashMap<>();
    try (PreparedStatement select =
            connection.prepareStatement(
                "SELECT tas_id, tas_ttaskid, tas_params FROM stm_task"
                    + " WHERE tas_params IS NOT NULL ORDER BY tas_id");
        ResultSet rows = select.executeQuery()) {
      while (rows.next()) {
        int id = rows.getInt(1);
        Integer type = rows.getObject(2) == null ? null : rows.getInt(2);
        String declared = declare(type, rows.getString(3));
        if (declared != null) {
          updates.put(id, declared);
        }
      }
      try (PreparedStatement update =
          connection.prepareStatement("UPDATE stm_task SET tas_params = ? WHERE tas_id = ?")) {
        for (Map.Entry<Integer, String> entry : updates.entrySet()) {
          // A character stream binds a CLOB of any length on Oracle, and text on the others.
          update.setCharacterStream(
              1, new StringReader(entry.getValue()), entry.getValue().length());
          update.setInt(2, entry.getKey());
          update.executeUpdate();
          changed.add(String.valueOf(entry.getKey()));
        }
      }
    } catch (SQLException e) {
      throw new CustomChangeException("Cannot declare task parameters", e);
    }
    log.info("Declared client parameters on tasks {}", changed);
  }

  /** The task parameters with the missing declarations added, or null when nothing changes. */
  static String declare(Integer taskType, String stored) {
    Map<String, Object> properties;
    try {
      Object parsed = JSON.readValue(stored, Object.class);
      if (!(parsed instanceof Map<?, ?>)) {
        return null;
      }
      @SuppressWarnings("unchecked")
      Map<String, Object> map = (Map<String, Object>) parsed;
      properties = map;
    } catch (JacksonException e) {
      return null;
    }
    List<Object> parameters = parameters(properties);
    if (parameters == null) {
      return null;
    }
    Set<String> names = names(parameters);
    Set<String> missing = new LinkedHashSet<>();
    String rowType;
    if (Integer.valueOf(TASK_TYPE_ID_LOCATOR).equals(taskType)) {
      rowType = PARAMETER_TYPE_REQUEST;
      missing.add("text");
      missing.addAll(filterKeys(parameters));
    } else if (SCOPE_WEB_API_QUERY.equalsIgnoreCase(String.valueOf(properties.get("scope")))
        && properties.get("command") instanceof String command) {
      rowType = TEMPLATE;
      missing.addAll(slots(command));
    } else {
      return null;
    }
    missing.removeAll(names);
    if (missing.isEmpty()) {
      return null;
    }
    for (String name : missing) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("variable", name);
      row.put("type", rowType);
      parameters.add(row);
    }
    properties.put("parameters", parameters);
    return JSON.writeValueAsString(properties);
  }

  private static List<Object> parameters(Map<String, Object> properties) {
    Object raw = properties.get("parameters");
    if (raw == null) {
      return new ArrayList<>();
    }
    if (raw instanceof List<?> list) {
      return new ArrayList<>(list);
    }
    return null;
  }

  /** Names as the task parameter parser reads them: variable, then name, then label. */
  private static Set<String> names(List<Object> parameters) {
    Set<String> names = new LinkedHashSet<>();
    for (Object parameter : parameters) {
      if (parameter instanceof Map<?, ?> row) {
        for (String key : List.of("variable", "name", "label")) {
          Object value = row.get(key);
          if (value != null && !String.valueOf(value).isBlank()) {
            names.add(String.valueOf(value));
            break;
          }
        }
      }
    }
    return names;
  }

  /** The requestParam of each filter in a locator's municipalityCodeFilters row. */
  private static Set<String> filterKeys(List<Object> parameters) {
    Set<String> keys = new LinkedHashSet<>();
    for (Object parameter : parameters) {
      if (parameter instanceof Map<?, ?> row
          && "municipalityCodeFilters".equals(row.get("variable"))
          && row.get("value") instanceof String value) {
        try {
          Object filters = JSON.readValue(value, Object.class);
          if (filters instanceof List<?> list) {
            for (Object filter : list) {
              if (filter instanceof Map<?, ?> f
                  && f.get("requestParam") instanceof String key
                  && !key.isBlank()) {
                keys.add(key);
              }
            }
          }
        } catch (JacksonException e) {
          // A malformed filter list sends no filter key from the viewer either.
        }
      }
    }
    return keys;
  }

  /** URL template slots, leaving out the #{...} system variables the backend fills itself. */
  private static Set<String> slots(String command) {
    String template = command.replaceAll("#\\{[^}]*}", "");
    try {
      return new TreeSet<>(UriTemplateExpander.getVariableNames(template));
    } catch (RuntimeException e) {
      return Set.of();
    }
  }

  @Override
  public String getConfirmationMessage() {
    return "Declared client parameters on tasks " + changed;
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
