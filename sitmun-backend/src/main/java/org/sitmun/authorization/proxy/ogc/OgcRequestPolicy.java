package org.sitmun.authorization.proxy.ogc;

import java.util.EnumSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.View;

/**
 * Allows only the OGC operations SITMUN clients send for each service type. Which keys a request
 * may carry is decided by the parameter rules and the platform refuse list ({@code
 * ParameterResolver}), after the layer checks.
 */
public final class OgcRequestPolicy {

  private static final Map<String, Set<Operation>> OPERATIONS =
      Map.of(
          "WMS",
          EnumSet.of(
              Operation.GET_CAPABILITIES,
              Operation.GET_MAP,
              Operation.GET_FEATURE_INFO,
              Operation.GET_LEGEND_GRAPHIC,
              Operation.DESCRIBE_LAYER),
          "WMTS",
          EnumSet.of(Operation.GET_CAPABILITIES, Operation.GET_TILE, Operation.GET_FEATURE_INFO),
          "WFS",
          EnumSet.of(
              Operation.GET_CAPABILITIES,
              Operation.DESCRIBE_FEATURE_TYPE,
              Operation.GET_FEATURE,
              Operation.GET_PROPERTY_VALUE,
              Operation.TRANSACTION));

  private OgcRequestPolicy() {}

  public static boolean allows(String serviceType, View view) {
    if (view.rejected() || serviceType == null) {
      return false;
    }
    Set<Operation> operations = OPERATIONS.get(serviceType.trim().toUpperCase(Locale.ROOT));
    return operations != null && operations.contains(view.operation());
  }
}
