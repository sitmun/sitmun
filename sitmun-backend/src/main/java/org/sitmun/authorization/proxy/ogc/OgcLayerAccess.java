package org.sitmun.authorization.proxy.ogc;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.View;

/** Decides whether an OGC request may use the cartographies the caller can reach. */
public final class OgcLayerAccess {

  private OgcLayerAccess() {}

  /**
   * A map or legend of a layer with field rules goes through its own path, where its styles hold.
   */
  private static final Set<Operation> FIELD_RULE_IMAGES =
      Set.of(Operation.GET_MAP, Operation.GET_LEGEND_GRAPHIC);

  public static boolean allowService(View view, List<CartographyGrant> grants) {
    if (view.rejected() || view.operation() == Operation.TRANSACTION || namesNoType(view)) {
      return false;
    }
    Set<CartographyGrant> involved = new LinkedHashSet<>();
    if (!view.layers().isEmpty()) {
      if (allowsSubset(view.operation())) {
        if (!cover(view.layers(), grants, involved)) {
          return false;
        }
      } else {
        CartographyGrant match = exact(view.layers(), grants);
        if (match == null) {
          return false;
        }
        involved.add(match);
      }
    }
    if (!view.queryLayers().isEmpty()) {
      if (!view.layers().isEmpty() && !view.layers().containsAll(view.queryLayers())) {
        return false;
      }
      if (!cover(view.queryLayers(), grants, involved)) {
        return false;
      }
    }
    if (!view.legendLayers().isEmpty() && !cover(view.legendLayers(), grants, involved)) {
      return false;
    }
    if (!view.typeNames().isEmpty() && !coverTypeNames(view.typeNames(), grants, involved)) {
      return false;
    }
    if (failClosed(view) && involved.stream().anyMatch(CartographyGrant::hasParameters)) {
      return false;
    }
    if (FIELD_RULE_IMAGES.contains(view.operation())
        && involved.stream().anyMatch(CartographyGrant::hasFieldRules)) {
      return false;
    }
    if (involved.stream().anyMatch(grant -> view.filterEscapes(grant.publishedFilterKeys()))) {
      return false;
    }
    return !exposesFields(view.operation())
        || involved.stream().noneMatch(CartographyGrant::hasFieldRules);
  }

  /** Operations that name fields: those returning their values and DescribeFeatureType. */
  public static boolean exposesFields(Operation operation) {
    return readsFields(operation) || operation == Operation.DESCRIBE_FEATURE_TYPE;
  }

  /** Operations that return field values; see {@link FieldReads}. */
  public static boolean readsFields(Operation operation) {
    return operation == Operation.GET_FEATURE_INFO
        || operation == Operation.GET_FEATURE
        || operation == Operation.GET_PROPERTY_VALUE
        || operation == Operation.OTHER;
  }

  /**
   * Whether a request on a layer's own path stays within that layer. A GetMap may name only some of
   * its names: the viewer leaves out those the service does not publish.
   */
  public static boolean allowCartography(View view, CartographyGrant grant) {
    if (view.rejected() || namesNoType(view)) {
      return false;
    }
    if (view.filterEscapes(grant.publishedFilterKeys())) {
      return false;
    }
    Set<String> owned = grant.layers();
    if (!view.layers().isEmpty()) {
      if (!owned.containsAll(view.layers())) {
        return false;
      }
      if (view.operation() != Operation.GET_MAP
          && !allowsSubset(view.operation())
          && !owned.equals(view.layers())) {
        return false;
      }
    }
    if (!view.queryLayers().isEmpty()) {
      if (!owned.containsAll(view.queryLayers())) {
        return false;
      }
      if (!view.layers().isEmpty() && !view.layers().containsAll(view.queryLayers())) {
        return false;
      }
    }
    if (!view.legendLayers().isEmpty() && !owned.containsAll(view.legendLayers())) {
      return false;
    }
    if (view.operation() == Operation.TRANSACTION) {
      return grant.writable()
          && !view.typeNames().isEmpty()
          && grant.typeNames().containsAll(view.typeNames());
    }
    return view.typeNames().isEmpty() || grant.typeNames().containsAll(view.typeNames());
  }

  /**
   * GetFeature, GetPropertyValue and DescribeFeatureType reach every type of the service when they
   * name none.
   */
  private static boolean namesNoType(View view) {
    return (view.operation() == Operation.GET_FEATURE
            || view.operation() == Operation.GET_PROPERTY_VALUE
            || view.operation() == Operation.DESCRIBE_FEATURE_TYPE)
        && view.typeNames().isEmpty();
  }

  private static boolean allowsSubset(Operation operation) {
    return operation == Operation.GET_FEATURE_INFO || operation == Operation.DESCRIBE_LAYER;
  }

  private static boolean failClosed(View view) {
    return switch (view.operation()) {
      case GET_MAP, GET_FEATURE_INFO, GET_FEATURE, GET_PROPERTY_VALUE, DESCRIBE_LAYER -> true;
      case OTHER -> !view.layers().isEmpty();
      default -> false;
    };
  }

  private static boolean cover(
      Set<String> names, List<CartographyGrant> grants, Set<CartographyGrant> involved) {
    for (String name : names) {
      List<CartographyGrant> owners =
          grants.stream().filter(grant -> grant.layers().contains(name)).toList();
      if (owners.isEmpty()) {
        return false;
      }
      involved.addAll(owners);
    }
    return true;
  }

  private static boolean coverTypeNames(
      Set<String> names, List<CartographyGrant> grants, Set<CartographyGrant> involved) {
    for (String name : names) {
      List<CartographyGrant> owners =
          grants.stream().filter(grant -> grant.typeNames().contains(name)).toList();
      if (owners.isEmpty()) {
        return false;
      }
      involved.addAll(owners);
    }
    return true;
  }

  private static CartographyGrant exact(Set<String> names, List<CartographyGrant> grants) {
    for (CartographyGrant grant : grants) {
      if (grant.layers().equals(names)) {
        return grant;
      }
    }
    return null;
  }
}
