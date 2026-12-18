package org.sitmun.domain.task.ui;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import com.networknt.schema.Error;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.sitmun.authorization.client.service.support.BasicParameterValueType;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Checks the {@code {name, type, value}} rows of a basic task against the options schema of its UI
 * control ({@code STM_TSK_UI.TUI_SCHEMA}).
 *
 * <p>Each declared option is a property of the schema. A row is accepted when its name is declared
 * once, its row type is listed in {@code x-sitmun-types}, its value meets the property's subschema
 * and, for a {@code sitmun} row, its {@code sitmunRef} is listed in {@code x-sitmun-refs}. A schema
 * that does not meet the SITMUN meta-schema accepts no row.
 */
@Slf4j
@Component
public class TaskUiOptionsChecker {

  /** Outcome for one stored row, in row order. */
  public record RowResult(
      int index,
      @Nullable String name,
      @Nullable Object value,
      @Nullable String reference,
      @Nullable LayerRule layerRule,
      @Nullable String problem) {

    public boolean accepted() {
      return problem == null;
    }
  }

  /**
   * Which layers an option's layer references may name ({@code x-sitmun-layer}): a saved reference
   * names a layer whose service type is one of {@code serviceTypes}; with {@code direct}, the
   * profile resolves only a layer whose service is neither proxied nor blocked; with {@code use}
   * {@code search}, the object holding the reference is a SITNA search type, which the profile
   * resolves only when the proxy would accept the requests SITNA sends for it.
   */
  public record LayerRule(List<String> serviceTypes, boolean direct, @Nullable String use) {

    public static final String USE_SEARCH = "search";

    public LayerRule {
      serviceTypes = List.copyOf(serviceTypes);
    }

    /** Whether a service of this type may back a reference. */
    public boolean accepts(@Nullable String serviceType) {
      return serviceTypes.stream().anyMatch(type -> type.equalsIgnoreCase(serviceType));
    }
  }

  private static final String META_SCHEMA = "/task-ui/sitmun-ui-schema.meta.json";
  private static final String TYPES = "x-sitmun-types";
  private static final String REFS = "x-sitmun-refs";
  private static final String LAYER = "x-sitmun-layer";
  private static final String SITMUN_REF = SitmunReferences.SITMUN_REF;

  /** {@code sitmunRef} of a service; the value's {@code id} is the service id. */
  public static final String REF_SERVICE = "service";

  /**
   * {@code sitmunRef} of a layer; the value's {@code id} is the layer id. A {@code name} beside it
   * is a label for the admin, not checked against the layer.
   */
  public static final String REF_LAYER = "layer";

  private final ObjectMapper mapper = new ObjectMapper();
  private final SchemaRegistry registry =
      SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12);
  private final Schema metaSchema;
  private final Map<JsonNode, Schema> compiled = new ConcurrentHashMap<>();
  private final Map<JsonNode, List<String>> metaChecked = new ConcurrentHashMap<>();

  public TaskUiOptionsChecker() {
    try (InputStream in = TaskUiOptionsChecker.class.getResourceAsStream(META_SCHEMA)) {
      if (in == null) {
        throw new IllegalStateException("Missing " + META_SCHEMA);
      }
      this.metaSchema = registry.getSchema(mapper.readTree(in));
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** Errors of {@code schema} against the SITMUN meta-schema; empty when it meets it. */
  public List<String> metaSchemaErrors(Map<String, Object> schema) {
    return metaChecked.computeIfAbsent(
        mapper.valueToTree(schema),
        node -> metaSchema.validate(node).stream().map(Error::getMessage).toList());
  }

  /** Checks {@code rows}; items that are not rows get a result with a problem. */
  public List<RowResult> check(Map<String, Object> schema, List<?> rows) {
    List<String> schemaErrors = metaSchemaErrors(schema);
    if (!schemaErrors.isEmpty()) {
      log.error("Options schema rejected by the SITMUN meta-schema: {}", schemaErrors);
    }
    Map<?, ?> properties = schema.get("properties") instanceof Map<?, ?> p ? p : Map.of();
    Set<String> seen = new HashSet<>();
    List<RowResult> results = new ArrayList<>(rows.size());
    for (int i = 0; i < rows.size(); i++) {
      results.add(checkRow(i, rows.get(i), schema, properties, seen, schemaErrors.isEmpty()));
    }
    return results;
  }

  private RowResult checkRow(
      int index,
      Object item,
      Map<String, Object> schema,
      Map<?, ?> properties,
      Set<String> seen,
      boolean schemaUsable) {
    if (!(item instanceof Map<?, ?> row)
        || !(row.get(PARAMETERS_NAME) instanceof String name)
        || !(row.get(PARAMETERS_TYPE) instanceof String type)) {
      return new RowResult(index, null, null, null, null, "is not a {name, type, value} row");
    }
    if (!schemaUsable) {
      return problem(index, name, "cannot be checked: the options schema is invalid");
    }
    if (!(properties.get(name) instanceof Map<?, ?> option)) {
      return problem(index, name, "is not an option this control declares");
    }
    if (!seen.add(name)) {
      return problem(index, name, "is stored more than once");
    }
    if (!(option.get(TYPES) instanceof List<?> types) || !types.contains(type)) {
      return problem(index, name, "cannot be of type " + type);
    }
    BasicParameterValueType valueType = BasicParameterValueType.from(type);
    Object raw = row.get(PARAMETERS_VALUE);
    if (valueType == null || (raw != null && !(raw instanceof String))) {
      return problem(index, name, "has a value of the wrong kind");
    }
    Object value = read(valueType, (String) raw);
    if (value == null && valueType != BasicParameterValueType.NULL) {
      return problem(index, name, "has a value that is not a valid " + type);
    }
    List<?> refs = option.get(REFS) instanceof List<?> l ? l : List.of();
    String reference = null;
    if (valueType == BasicParameterValueType.SITMUN) {
      Object ref = value instanceof Map<?, ?> m ? m.get(SITMUN_REF) : null;
      if (!refs.contains(ref)) {
        return problem(index, name, "refers to " + ref + ", which this option does not accept");
      }
      reference = (String) ref;
    }
    for (Map<?, ?> nested : SitmunReferences.find(value)) {
      if (!refs.contains(nested.get(SITMUN_REF))) {
        return problem(
            index,
            name,
            "refers to " + nested.get(SITMUN_REF) + ", which this option does not accept");
      }
    }
    List<Error> errors = optionSchema(schema, option).validate(mapper.valueToTree(value));
    if (!errors.isEmpty()) {
      return problem(index, name, "has an invalid value: " + errors.get(0).getMessage());
    }
    return new RowResult(index, name, value, reference, layerRule(option), null);
  }

  private static @Nullable LayerRule layerRule(Map<?, ?> option) {
    if (!(option.get(LAYER) instanceof Map<?, ?> rule)
        || !(rule.get("serviceTypes") instanceof List<?> types)) {
      return null;
    }
    return new LayerRule(
        types.stream().map(String::valueOf).toList(),
        Boolean.TRUE.equals(rule.get("direct")),
        rule.get("use") instanceof String use ? use : null);
  }

  /**
   * The row's value read by its row type, or null when it does not read as that type. Values other
   * than text are JSON, read whole, so {@code "yes"} is not a boolean and {@code "12kb"} not a
   * number; the admin reads them the same way ({@code convertRow} in task-ui-options.ts).
   */
  private @Nullable Object read(BasicParameterValueType type, @Nullable String raw) {
    if (type == BasicParameterValueType.NULL || raw == null) {
      return null;
    }
    if (type == BasicParameterValueType.STRING) {
      return raw;
    }
    Object value;
    try {
      value = mapper.readValue(raw, Object.class);
    } catch (JacksonException e) {
      return null;
    }
    boolean matches =
        switch (type) {
          case NUMBER -> value instanceof Number;
          case BOOLEAN -> value instanceof Boolean;
          case ARRAY -> value instanceof List;
          case OBJECT, SITMUN -> value instanceof Map;
          case STRING, NULL -> false;
        };
    return matches ? value : null;
  }

  /** The option's subschema, with the shared {@code $defs} so local references resolve. */
  private Schema optionSchema(Map<String, Object> schema, Map<?, ?> option) {
    Map<String, Object> subschema = new LinkedHashMap<>();
    option.forEach((k, v) -> subschema.put((String) k, v));
    if (schema.get("$defs") != null) {
      subschema.put("$defs", schema.get("$defs"));
    }
    JsonNode node = mapper.valueToTree(subschema);
    return compiled.computeIfAbsent(node, registry::getSchema);
  }

  private static RowResult problem(int index, String name, String problem) {
    return new RowResult(index, name, null, null, null, problem);
  }
}
