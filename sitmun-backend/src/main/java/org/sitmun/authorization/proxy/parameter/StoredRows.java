package org.sitmun.authorization.proxy.parameter;

import java.util.EnumSet;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** How a 1.3.1 service or layer row, as stored, reads as a rule. */
public final class StoredRows {

  private static final Map<String, Set<RuleOperation>> PROTOCOL =
      Map.of(
          "WMS",
          EnumSet.of(
              RuleOperation.GET_CAPABILITIES,
              RuleOperation.GET_MAP,
              RuleOperation.GET_FEATURE_INFO,
              RuleOperation.GET_LEGEND_GRAPHIC,
              RuleOperation.DESCRIBE_LAYER),
          "WFS",
          EnumSet.of(
              RuleOperation.GET_CAPABILITIES,
              RuleOperation.GET_FEATURE,
              RuleOperation.GET_PROPERTY_VALUE,
              RuleOperation.DESCRIBE_FEATURE_TYPE,
              RuleOperation.TRANSACTION),
          "WMTS",
          EnumSet.of(RuleOperation.GET_CAPABILITIES, RuleOperation.GET_TILE));

  private static final Map<String, Map<String, Set<RuleOperation>>> BY_SERVICE_TYPE =
      Map.of(
          "WMS",
          Map.of(
              "WMS", PROTOCOL.get("WMS"),
              "GETMAP", EnumSet.of(RuleOperation.GET_MAP),
              "INFO", EnumSet.of(RuleOperation.GET_FEATURE_INFO)),
          "WFS",
          Map.of("WFS", PROTOCOL.get("WFS")),
          "WMTS",
          Map.of("WMTS", PROTOCOL.get("WMTS")));

  private StoredRows() {}

  public static Optional<ServiceType> serviceType(String type) {
    return switch (normalize(type)) {
      case "WMS" -> Optional.of(ServiceType.WMS_STORED);
      case "WFS" -> Optional.of(ServiceType.WFS_STORED);
      case "WMTS" -> Optional.of(ServiceType.WMTS_STORED);
      default -> Optional.empty();
    };
  }

  /**
   * Empty for a row its service type does not allow, for VARY, and for OLPARAM, which 1.3.1
   * rewrites to its service's protocol where the row is in use.
   */
  public static Set<RuleOperation> operations(String serviceType, String rowType) {
    Set<RuleOperation> operations =
        BY_SERVICE_TYPE.getOrDefault(normalize(serviceType), Map.of()).get(normalize(rowType));
    return operations == null ? EnumSet.noneOf(RuleOperation.class) : EnumSet.copyOf(operations);
  }

  /**
   * A stored row in force, or empty when 1.3.1 left it inactive. A FIXED row with no value is fixed
   * empty: Oracle stores an empty value as null. Throws on an ALLOWED it cannot read.
   */
  public static Optional<ParameterRule> stored(
      String name,
      String rowType,
      String serviceType,
      Use use,
      Control rule,
      String value,
      String allowed) {
    Set<RuleOperation> operations = operations(serviceType, rowType);
    if (use == null || rule == null || operations.isEmpty()) {
      return Optional.empty();
    }
    String read = rule == Control.FIXED && value == null ? "" : value;
    return Optional.of(
        new ParameterRule(name, rule, operations, read, ConstraintJson.read(allowed), use));
  }

  /** A row as the admin sent it, for validation. Throws on an ALLOWED it cannot read. */
  public static ParameterRule edited(
      String name,
      String rowType,
      String serviceType,
      Use use,
      Control rule,
      String value,
      String allowed) {
    return new ParameterRule(
        name, rule, operations(serviceType, rowType), value, ConstraintJson.read(allowed), use);
  }

  private static String normalize(String code) {
    return code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
  }
}
