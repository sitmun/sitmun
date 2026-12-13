package org.sitmun.authorization.proxy.parameter;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Reads the ALLOWED column. Fails closed: anything it cannot read throws, never reads as any value.
 */
public final class ConstraintJson {

  private static final JsonMapper MAPPER =
      JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();

  private static final Map<String, Set<String>> KEYS =
      Map.of(
          "pattern", Set.of("type", "value"),
          "enum", Set.of("type", "values"),
          "range", Set.of("type", "min", "max"));

  private ConstraintJson() {}

  public static Constraint read(String json) {
    if (json == null || json.isBlank()) {
      return Constraint.ANY;
    }
    JsonNode node;
    try {
      node = MAPPER.readTree(json);
    } catch (JacksonException e) {
      throw new IllegalArgumentException("not JSON", e);
    }
    if (!node.isObject() || !node.path("type").isString()) {
      throw new IllegalArgumentException("a constraint is an object with a type");
    }
    String type = node.get("type").asString();
    onlyKeys(node, KEYS.get(type));
    return switch (type) {
      case "pattern" -> new Constraint.Matches(Pattern.compile(string(node, "value")));
      case "enum" -> oneOf(node.path("values"));
      case "range" -> new Constraint.IntegerRange(integer(node, "min"), integer(node, "max"));
      default -> throw new IllegalArgumentException("unknown constraint type " + type);
    };
  }

  private static Constraint oneOf(JsonNode values) {
    if (!values.isArray()) {
      throw new IllegalArgumentException("enum values must be a list");
    }
    Set<String> admitted = new HashSet<>();
    for (JsonNode entry : values) {
      if (!entry.isObject()) {
        throw new IllegalArgumentException("an enum value is an object");
      }
      onlyKeys(entry, Set.of("value", "label"));
      if (entry.has("label") && !entry.get("label").isString()) {
        throw new IllegalArgumentException("an enum label is text");
      }
      admitted.add(string(entry, "value"));
    }
    return new Constraint.OneOf(Set.copyOf(admitted));
  }

  private static void onlyKeys(JsonNode node, Set<String> keys) {
    if (keys == null) {
      throw new IllegalArgumentException("unknown constraint type");
    }
    for (String name : node.propertyNames()) {
      if (!keys.contains(name)) {
        throw new IllegalArgumentException("unknown key " + name);
      }
    }
  }

  private static String string(JsonNode node, String key) {
    JsonNode value = node.get(key);
    if (value == null || !value.isString()) {
      throw new IllegalArgumentException(key + " must be text");
    }
    return value.asString();
  }

  private static long integer(JsonNode node, String key) {
    JsonNode value = node.get(key);
    if (value == null || !value.isIntegralNumber() || !value.canConvertToLong()) {
      throw new IllegalArgumentException(key + " must be an integer");
    }
    return value.asLong();
  }
}
