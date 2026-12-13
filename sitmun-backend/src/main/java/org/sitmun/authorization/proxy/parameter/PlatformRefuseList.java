package org.sitmun.authorization.proxy.parameter;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Keys and values the platform refuses whatever a row says: group 1, group 2a, and the
 * FORMAT_OPTIONS callback.
 */
final class PlatformRefuseList {

  private PlatformRefuseList() {}

  /** Type-qualified feature ids: the type before the last "." must be granted. */
  static final Set<String> ID_KEYS = Set.of("RESOURCEID", "FEATUREID");

  /** A client filter of another kind beside a fixed one is refused (F11). */
  static final Set<String> FILTER_KEYS = Set.of("CQL_FILTER", "FILTER", "FEATUREID", "RESOURCEID");

  /** Probes a group 2a pattern must not all admit, or it is "any value" in disguise. */
  static final List<String> ANY_PROBES =
      List.of("x", "1=1", "a b", "' OR '1'='1", "zzzzzzzzzzzzzzzzzzzzzzzz;q:1", "owner<>'me'");

  /** Any space, control or format character may sit before the colon, as an ASCII space may. */
  static final Pattern CALLBACK = Pattern.compile("(?iu)callback[\\s\\p{Z}\\p{Cc}\\p{Cf}]*:");

  static final Set<String> PROTECTED =
      Set.of(
          "SLD",
          "SLD_BODY",
          "STYLE_URL",
          "STYLE_BODY",
          "REMOTE_OWS_TYPE",
          "REMOTE_OWS_URL",
          "NAMESPACES",
          "RESOLVE",
          "RESOLVEDEPTH",
          "RESOLVETIMEOUT",
          "TRAVERSEXLINKDEPTH",
          "TRAVERSEXLINKEXPIRY",
          "STOREDQUERY_ID",
          "STOREDQUERYID",
          "NAMESPACE",
          "CONTEXT",
          "MODE");

  /**
   * Group 1 keys no row may name, FIXED included: a stored query's own parameters (ID) are not
   * under the grant, and MapServer's MODE leaves OGC dispatch for CGI modes that read layer* and
   * qlayer.
   */
  static final Set<String> NO_ROW = Set.of("STOREDQUERY_ID", "STOREDQUERYID", "MODE");

  /**
   * Group 2a: vendor keys the platform refuses unless an admin rule names them. FILTER is standard
   * on GetFeature, where the baseline names it, and a vendor key on GetMap and GetFeatureInfo.
   */
  static final Set<String> REFUSED_VENDOR =
      Set.of("CQL_FILTER", "FILTER", "FEATUREID", "VIEWPARAMS", "ENV", "MAP");

  /** Every OGC key the platform names, by its lax form; the exact spelling of a known key wins. */
  static final Set<String> KNOWN =
      Stream.of(
              PROTECTED,
              REFUSED_VENDOR,
              FILTER_KEYS,
              PlatformBaseline.PLATFORM,
              PlatformBaseline.STYLE_KEYS,
              PlatformBaseline.VERSION_KEYS,
              NO_ROW,
              Set.of("FORMAT_OPTIONS"),
              PlatformBaseline.BASELINE.values().stream()
                  .flatMap(m -> m.keySet().stream())
                  .collect(Collectors.toSet()))
          .flatMap(Set::stream)
          .collect(Collectors.toUnmodifiableSet());

  static final Map<String, String> LAX_KNOWN =
      KNOWN.stream()
          .sorted()
          .collect(Collectors.toUnmodifiableMap(CanonicalKey::lax, k -> k, (a, b) -> a));

  /**
   * Group 1, with MapServer 7.x's map_ and map. keys: msCGILoadMap rewrites the mapfile from them
   * (map.layer[name]=STATUS DEFAULT draws a layer outside the grant) before OGC dispatch.
   * MAP_RESOLUTION is GeoServer's DPI key; on MapServer 7.x it sets only the map resolution.
   */
  static boolean isProtected(String name) {
    return PROTECTED.contains(name)
        || ((name.startsWith("MAP_") || name.startsWith("MAP.")) && !name.equals("MAP_RESOLUTION"));
  }

  /** The known key a client key reads as upstream under another spelling, if any. */
  static Optional<String> readsAs(String name, Set<CanonicalKey> rows) {
    // Every key the platform names, a baseline key of another version included, and the rows.
    return Stream.of(KNOWN, rows.stream().map(CanonicalKey::canonical).collect(Collectors.toSet()))
        .flatMap(Set::stream)
        .filter(
            known -> !known.equals(name) && CanonicalKey.lax(known).equals(CanonicalKey.lax(name)))
        .findFirst();
  }

  /** Group 2a on these operations. FILTER is standard on GetFeature and a vendor key elsewhere. */
  static boolean vendorRefused(String name, Set<RuleOperation> operations) {
    return REFUSED_VENDOR.contains(name)
        && (!name.equals("FILTER")
            // GetLegendGraphic with countMatched hands its KVP to GeoServer's GetMap reader.
            || operations.stream()
                .anyMatch(
                    operation ->
                        operation == RuleOperation.GET_MAP
                            || operation == RuleOperation.GET_FEATURE_INFO
                            || operation == RuleOperation.GET_LEGEND_GRAPHIC));
  }

  /**
   * An admin row that limits a filter: fixed, or opened only to a list with no tautology. A pattern
   * or range never limits a filter: none can be shown to exclude an appended " OR 1=1".
   */
  static boolean limits(ParameterRule rule) {
    return rule != null
        && (rule.control() == Control.FIXED
            || ((rule.control() == Control.CLIENT || rule.control() == Control.DEFAULT)
                && listed(rule.constraint())));
  }

  /** A list with no tautology, alone or as one side of a merged constraint. */
  static boolean listed(Constraint constraint) {
    return constraint instanceof Constraint.OneOf && !anyValue(constraint)
        || constraint instanceof Constraint.Both b && (listed(b.first()) || listed(b.second()));
  }

  static boolean versioned(ServiceType type) {
    return type != null && type.version() != null;
  }

  static boolean callback(String value) {
    return value != null && CALLBACK.matcher(value).find();
  }

  /** Only a FIXED or DEFAULT value goes upstream, so only it can carry a callback there. */
  static boolean sendsCallback(ParameterRule rule) {
    return rule.key().canonical().equals("FORMAT_OPTIONS")
        && callback(rule.value())
        && (rule.control() == Control.FIXED || rule.control() == Control.DEFAULT);
  }

  /** Keys no row may act on: set by the platform or the service type. */
  static boolean inactive(String name, ServiceType type) {
    return PlatformBaseline.PLATFORM.contains(name)
        || NO_ROW.contains(name)
        || (PlatformBaseline.VERSION_KEYS.contains(name) && versioned(type));
  }

  /**
   * A group 2a constraint that admits any value. CQL_FILTER opens with a list only: no pattern can
   * be shown to exclude an appended " OR 1=1".
   */
  static boolean opensTooMuch(String name, Constraint constraint) {
    return anyValue(constraint)
        || (name.equals("CQL_FILTER") && !(constraint instanceof Constraint.OneOf));
  }

  /** "Any value" in disguise: no constraint, a tautology filter, or a pattern every probe meets. */
  static boolean anyValue(Constraint constraint) {
    if (constraint instanceof Constraint.Both b) {
      return anyValue(b.first()) && anyValue(b.second());
    }
    return constraint instanceof Constraint.Any
        || (constraint instanceof Constraint.OneOf o
            && o.values().stream().anyMatch(ParameterValues::tautology))
        || Stream.concat(
                ParameterValues.TAUTOLOGIES.stream(),
                ParameterValues.TAUTOLOGIES.stream().map(t -> t.toLowerCase(Locale.ROOT)))
            .anyMatch(constraint::admits)
        || (constraint instanceof Constraint.Matches m
            && ANY_PROBES.stream().allMatch(probe -> m.pattern().matcher(probe).matches()));
  }
}
