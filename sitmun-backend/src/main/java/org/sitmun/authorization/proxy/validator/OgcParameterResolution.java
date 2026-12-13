package org.sitmun.authorization.proxy.validator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.ParameterResolver;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;
import org.sitmun.authorization.proxy.parameter.ParameterRule;
import org.sitmun.authorization.proxy.parameter.QueryPair;
import org.sitmun.authorization.proxy.parameter.RuleOperation;
import org.sitmun.authorization.proxy.parameter.ServiceType;
import org.sitmun.authorization.proxy.parameter.StoredRows;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ServiceParameter;

/**
 * Runs the stored rows of a service, and of the requested layer, through {@link ParameterResolver}.
 * The upstream query of an OGC request is built only from its answer.
 */
public final class OgcParameterResolution {

  private static final Set<String> BODY_LAYER_KEYS = Set.of("TYPENAME", "TYPENAMES");

  private OgcParameterResolution() {}

  public static Outcome resolve(
      Service service,
      List<CartographyServiceParameter> layerRows,
      Map<String, String> query,
      OgcRequestNames.View view,
      boolean body,
      Set<String> granted) {
    Optional<ServiceType> type = StoredRows.serviceType(service.getType());
    if (type.isEmpty() || view.operation() == Operation.OTHER) {
      return new Outcome.Refuse("the request is not an operation of a " + service.getType());
    }
    RuleOperation operation = RuleOperation.valueOf(view.operation().name());
    List<ParameterRule> serviceRules = new ArrayList<>();
    for (ServiceParameter row :
        service.getParameters() == null ? Set.<ServiceParameter>of() : service.getParameters()) {
      Optional<String> refusal =
          add(
              serviceRules,
              operation,
              row.getName(),
              row.getType(),
              service.getType(),
              row.getUse(),
              row.getRule(),
              row.getValue(),
              row.getAllowed());
      if (refusal.isPresent()) {
        return new Outcome.Refuse(refusal.get());
      }
    }
    List<ParameterRule> layerRules = new ArrayList<>();
    for (CartographyServiceParameter row : layerRows) {
      Optional<String> refusal =
          add(
              layerRules,
              operation,
              row.getName(),
              row.getType(),
              service.getType(),
              row.getUse(),
              row.getRule(),
              row.getValue(),
              row.getAllowed());
      if (refusal.isPresent()) {
        return new Outcome.Refuse(refusal.get());
      }
    }
    List<QueryPair> client = new ArrayList<>();
    if (query != null) {
      query.forEach((key, value) -> client.add(new QueryPair(key, value)));
    }
    if (!body) {
      return ParameterResolver.resolve(
          type.get(), operation, client, granted, serviceRules, layerRules);
    }
    return bodyRequest(type.get(), operation, client, view, granted, serviceRules, layerRules);
  }

  /**
   * A body names its types in XML, which the layer check reads. The resolver, which reads only the
   * query, is shown those types so its layer check passes on them; upstream gets the keys the
   * client sent and the rows' values, not a SERVICE, REQUEST or type key the body already carries.
   */
  private static Outcome bodyRequest(
      ServiceType type,
      RuleOperation operation,
      List<QueryPair> client,
      OgcRequestNames.View view,
      Set<String> granted,
      List<ParameterRule> serviceRules,
      List<ParameterRule> layerRules) {
    List<QueryPair> shown = new ArrayList<>(client);
    boolean namesType =
        client.stream()
            .anyMatch(pair -> BODY_LAYER_KEYS.contains(pair.key().toUpperCase(Locale.ROOT)));
    if (!namesType && !view.typeNames().isEmpty()) {
      shown.add(new QueryPair("TYPENAMES", String.join(",", view.typeNames())));
    }
    Outcome outcome =
        ParameterResolver.resolve(type, operation, shown, granted, serviceRules, layerRules);
    if (!(outcome instanceof Outcome.Forward forward)) {
      return outcome;
    }
    Set<String> sent =
        new java.util.HashSet<>(
            client.stream().map(pair -> pair.key().toUpperCase(Locale.ROOT)).toList());
    Set<String> fromRows = new java.util.HashSet<>();
    for (ParameterRule rule : serviceRules) {
      fromRows.add(rule.key().canonical());
    }
    for (ParameterRule rule : layerRules) {
      fromRows.add(rule.key().canonical());
    }
    Map<String, String> upstream = new LinkedHashMap<>();
    forward
        .upstream()
        .forEach(
            (key, value) -> {
              String upper = key.toUpperCase(Locale.ROOT);
              if (sent.contains(upper) || fromRows.contains(upper)) {
                upstream.put(key, value);
              }
            });
    return new Outcome.Forward(upstream);
  }

  /** Adds an active row that applies to the operation; a constraint it cannot read refuses. */
  private static Optional<String> add(
      List<ParameterRule> rules,
      RuleOperation operation,
      String name,
      String rowType,
      String serviceType,
      Use use,
      Control control,
      String value,
      String allowed) {
    try {
      StoredRows.stored(name, rowType, serviceType, use, control, value, allowed)
          .ifPresent(rules::add);
      return Optional.empty();
    } catch (IllegalArgumentException unreadable) {
      return StoredRows.operations(serviceType, rowType).contains(operation)
          ? Optional.of(name + ": the client values allowed cannot be read")
          : Optional.empty();
    }
  }
}
