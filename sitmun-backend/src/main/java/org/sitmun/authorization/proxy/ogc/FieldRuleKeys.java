package org.sitmun.authorization.proxy.ogc;

import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation;
import org.sitmun.authorization.proxy.parameter.Control;

/**
 * What a layer with field rules (INFO rows) refuses: a client value for a key that filters or
 * parameterizes what the server draws or returns, and a WMS style not set up on the layer. Either
 * can show a hidden field's values in a map, a legend or a count. The proxy cannot read a style, so
 * a configured style that labels by a hidden field stays the admin's responsibility.
 */
public final class FieldRuleKeys {

  public static final String INFO = "INFO";

  private static final Set<String> ANY_SERVICE = Set.of("ENV", "VIEWPARAMS");

  /** On WFS a client filter is the query itself; the field rules check it field by field. */
  private static final Set<String> NOT_WFS = Set.of("CQLFILTER", "FILTER");

  private static final Set<String> STYLE_KEYS = Set.of("STYLES", "STYLE");

  /**
   * GetFeatureInfo answers the features the named style draws, so a style can filter by a field.
   */
  private static final Set<Operation> STYLED =
      Set.of(Operation.GET_MAP, Operation.GET_LEGEND_GRAPHIC, Operation.GET_FEATURE_INFO);

  private FieldRuleKeys() {}

  /** Whether a row with this name and control lets a client value through on a layer with rules. */
  public static boolean opensToClient(String name, String serviceType, Control control) {
    return (control == Control.CLIENT || control == Control.DEFAULT || control == Control.NARROW)
        && refused(name, serviceType);
  }

  /** The refusal for a client request on a layer with field rules, if any. */
  public static Optional<String> refusal(
      Map<String, String> parameters, String serviceType, Operation operation, Set<String> styles) {
    if (parameters == null) {
      return Optional.empty();
    }
    for (Map.Entry<String, String> entry : parameters.entrySet()) {
      String key = entry.getKey();
      if (refused(key, serviceType)) {
        return Optional.of(key + " is refused on a layer with field rules");
      }
      if ("WMS".equalsIgnoreCase(serviceType)
          && STYLED.contains(operation)
          && STYLE_KEYS.contains(lax(key))
          && entry.getValue() != null
          && Arrays.stream(entry.getValue().split(",", -1))
              .map(String::strip)
              .anyMatch(style -> !style.isEmpty() && !styles.contains(style))) {
        return Optional.of(
            key
                + " names a style not set up on the layer; a layer with field rules takes only its own");
      }
    }
    return Optional.empty();
  }

  private static boolean refused(String name, String serviceType) {
    if (name == null) {
      return false;
    }
    String key = lax(name);
    return ANY_SERVICE.contains(key)
        || (!"WFS".equalsIgnoreCase(serviceType) && NOT_WFS.contains(key));
  }

  /** Case and underscores ignored, as GeoServer's WMS reader matches a key. */
  private static String lax(String name) {
    return name.strip().replace("_", "").toUpperCase(Locale.ROOT);
  }
}
