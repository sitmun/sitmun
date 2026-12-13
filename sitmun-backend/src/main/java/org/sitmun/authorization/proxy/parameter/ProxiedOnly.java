package org.sitmun.authorization.proxy.parameter;

import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Service rows only the proxy resolves or guards. On a service that is not proxied the viewer calls
 * upstream itself, so a #{…} would go out unresolved and a filter or vendor row would not be
 * applied.
 */
public final class ProxiedOnly {

  public static final String ROW =
      "%s needs a proxied service. Turn proxy on for the service, or remove the parameter.";
  public static final String SWITCH_OFF =
      "These parameters need a proxied service: %s. Remove them before turning proxy off.";

  /** Filter and vendor keys, matched as GeoServer reads keys: case and underscores ignored. */
  private static final Set<String> KEYS =
      Stream.of(
              "FILTER",
              "CQL_FILTER",
              "FEATUREID",
              "RESOURCEID",
              "ENV",
              "VIEWPARAMS",
              "MAP",
              "SLD",
              "SLD_BODY")
          .map(CanonicalKey::lax)
          .collect(Collectors.toUnmodifiableSet());

  private ProxiedOnly() {}

  public static boolean row(String name, String value) {
    return (name != null && KEYS.contains(CanonicalKey.lax(name)))
        || (value != null && value.contains("#{"));
  }
}
