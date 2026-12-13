package org.sitmun.authorization.proxy.parameter;

import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** The standard OGC keys per operation and the keys only the platform sets. */
final class PlatformBaseline {

  private PlatformBaseline() {}

  /** Set by the platform from the service type, never by a rule. */
  static final Set<String> VERSION_KEYS = Set.of("VERSION", "WMTVER");

  /** SITNA hardcodes the version on these; the platform replaces it instead of refusing. */
  static final Set<RuleOperation> NEGOTIATED =
      EnumSet.of(
          RuleOperation.GET_CAPABILITIES,
          RuleOperation.GET_LEGEND_GRAPHIC,
          RuleOperation.DESCRIBE_LAYER);

  /**
   * Standard OGC keys only, per operation, each with its default constraint. A vendor key is in no
   * list, so it is refused until an admin rule authorizes it.
   */
  static final Map<RuleOperation, Map<String, Constraint>> BASELINE =
      Map.of(
          RuleOperation.GET_MAP,
              any(
                  "LAYERS",
                  "STYLES",
                  "CRS",
                  "SRS",
                  "BBOX",
                  "WIDTH",
                  "HEIGHT",
                  "FORMAT",
                  "TRANSPARENT",
                  "BGCOLOR",
                  "TIME",
                  "ELEVATION",
                  "EXCEPTIONS"),
          RuleOperation.GET_FEATURE_INFO,
              any(
                  "LAYERS",
                  "QUERY_LAYERS",
                  "STYLES",
                  "CRS",
                  "SRS",
                  "BBOX",
                  "WIDTH",
                  "HEIGHT",
                  "I",
                  "J",
                  "X",
                  "Y",
                  "INFO_FORMAT",
                  "FEATURE_COUNT",
                  "FORMAT",
                  "EXCEPTIONS"),
          RuleOperation.GET_FEATURE,
              any(
                  "TYPENAMES",
                  "TYPENAME",
                  "SRSNAME",
                  "BBOX",
                  "COUNT",
                  "MAXFEATURES",
                  "STARTINDEX",
                  "RESULTTYPE",
                  "PROPERTYNAME",
                  "SORTBY",
                  "FILTER",
                  "OUTPUTFORMAT",
                  "EXCEPTIONS"),
          RuleOperation.GET_PROPERTY_VALUE,
              any(
                  "VALUEREFERENCE",
                  "TYPENAMES",
                  "TYPENAME",
                  "SRSNAME",
                  "BBOX",
                  "COUNT",
                  "STARTINDEX",
                  "RESULTTYPE",
                  "SORTBY",
                  "FILTER",
                  "OUTPUTFORMAT",
                  "EXCEPTIONS"));

  /** Group 3: standard keys pass as sent; an admin limits one with a rule (decision 4). */
  static Map<String, Constraint> any(String... names) {
    Map<String, Constraint> keys = new LinkedHashMap<>();
    for (String name : names) {
      keys.put(name, Constraint.ANY);
    }
    return keys;
  }

  /**
   * Set by the layer's style settings. A row may still name them: it overrides those settings, and
   * the admin warns about it. A name pattern never covers them.
   */
  static final Set<String> STYLE_KEYS = Set.of("STYLES", "STYLE");

  /** Checked against the layer grant on every operation and version, never by a rule. */
  static final Set<String> LAYER_KEYS =
      Set.of("LAYERS", "QUERY_LAYERS", "LAYER", "TYPENAME", "TYPENAMES");

  /** Set by the platform from the operation or the layer grant. No service row may name them. */
  static final Set<String> PLATFORM =
      Stream.concat(Stream.of("SERVICE", "REQUEST"), LAYER_KEYS.stream())
          .collect(Collectors.toUnmodifiableSet());

  /** The layer keys each operation must name: a request that names none is refused (F3). */
  static final Map<RuleOperation, Set<String>> NAMES_A_LAYER =
      Map.of(
          RuleOperation.GET_MAP, Set.of("LAYERS"),
          RuleOperation.GET_FEATURE_INFO, Set.of("QUERY_LAYERS"),
          RuleOperation.GET_LEGEND_GRAPHIC, Set.of("LAYER"),
          RuleOperation.DESCRIBE_LAYER, Set.of("LAYERS"),
          RuleOperation.GET_TILE, Set.of("LAYER"),
          RuleOperation.GET_FEATURE, Set.of("TYPENAME", "TYPENAMES", "RESOURCEID", "FEATUREID"),
          RuleOperation.GET_PROPERTY_VALUE,
              Set.of("TYPENAME", "TYPENAMES", "RESOURCEID", "FEATUREID"),
          RuleOperation.DESCRIBE_FEATURE_TYPE, Set.of("TYPENAME", "TYPENAMES"));

  /**
   * WMTS 1.0.0 KVP keys. GeoWebCache reads them as named, so on a WMTS service INFOFORMAT is its
   * own key, not the WMS INFO_FORMAT under another spelling.
   */
  static final Set<String> WMTS_KEYS =
      Set.of(
          "LAYER",
          "STYLE",
          "FORMAT",
          "TILEMATRIXSET",
          "TILEMATRIX",
          "TILEROW",
          "TILECOL",
          "I",
          "J",
          "INFOFORMAT");

  /** The layer keys a request must name: WMTS GetFeatureInfo names its layer with LAYER. */
  static Set<String> namesALayer(ServiceType type, RuleOperation operation) {
    if (type != null
        && "WMTS".equals(type.protocol())
        && operation == RuleOperation.GET_FEATURE_INFO) {
      return Set.of("LAYER");
    }
    return NAMES_A_LAYER.getOrDefault(operation, Set.of());
  }

  /**
   * Keys an upstream server reads into one parameter whatever the version: MapServer's WFS reader
   * sets the feature limit from MAXFEATURES and COUNT ({@code mapwfs.cpp} 8.2), GeoServer's GetMap
   * reader sets the SRS from CRS after SRS ({@code GetMapKvpRequestReader} 2.26.x); read in source,
   * not run.
   */
  static final Map<String, String> ALIASES =
      Map.of("COUNT", "MAXFEATURES", "MAXFEATURES", "COUNT", "SRS", "CRS", "CRS", "SRS");
}
