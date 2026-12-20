package org.sitmun.authorization.client.service;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import lombok.RequiredArgsConstructor;
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.validator.ServiceResourceAccessValidator;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.springframework.stereotype.Component;

/**
 * Checks a search type on a layer of a proxied service by asking the proxy's own validator about
 * the requests SITNA sends for it, all by GET: the DescribeFeatureType while typing, the typing
 * GetFeature with a filter on the queried fields, and the GetFeature that reads a picked result. A
 * type on a direct service needs no check: the browser calls the service itself.
 */
@Component
@RequiredArgsConstructor
public class SearchTypeProxyCheck {

  /**
   * The WFS version checked when the service declares none, as SITNA asks capabilities for first.
   */
  public static final String DEFAULT_VERSION = "2.0.0";

  private static final String WFS = "WFS";
  private static final String VERSION = "VERSION";
  private static final String SAMPLE_TEXT = "sitmun";

  private final ServiceResourceAccessValidator validator;

  /** The check for the profile's user, on the layers the profile publishes. */
  public SearchTypeCheck forProfile(ProfileContext context, Collection<Cartography> layers) {
    if (context == null || context.getUsername() == null || layers == null) {
      return SearchTypeCheck.REFUSE_ALL;
    }
    return (layerId, searchType) ->
        layers.stream()
            .filter(layer -> Objects.equals(layer.getId(), layerId))
            .findFirst()
            .map(
                layer ->
                    finding(
                            layer,
                            searchType,
                            context.getAppId(),
                            context.getTerritoryId(),
                            dto -> validator.validate(dto, context.getUsername()))
                        .map(Finding::text))
            .orElse(Optional.of("layer " + layerId + " is not in the profile"));
  }

  /**
   * Why the proxy would refuse a search type on a layer for the given roles in a territory, or
   * empty when it would answer every request the type sends: the admin's check of a type.
   */
  public Optional<Finding> check(
      Cartography layer, Map<?, ?> searchType, int territoryId, List<Role> roles, String asked) {
    return finding(layer, searchType, 0, territoryId, dto -> validator.validate(dto, asked, roles));
  }

  /** A request of a search type the proxy turns down, with the validator's code and reason. */
  public record Finding(String request, String code, String message) {
    String text() {
      return request + " is refused" + (message == null ? "" : ": " + message);
    }
  }

  private Optional<Finding> finding(
      Cartography layer,
      Map<?, ?> type,
      int appId,
      int territoryId,
      Predicate<ConfigProxyRequestDto> validate) {
    Service service = layer.getService();
    if (service == null || !Boolean.TRUE.equals(service.getIsProxied())) {
      return Optional.empty();
    }
    List<String> typeNames = layer.getLayers() == null ? List.of() : layer.getLayers();
    if (typeNames.isEmpty()) {
      return Optional.of(
          new Finding(
              "DescribeFeatureType",
              "no-feature-type",
              "layer " + layer.getId() + " names no feature type"));
    }
    String version = version(service);
    String typeName = String.join(",", typeNames);
    List<String> queried = queriedFields(type);
    List<String> shown = names(type.get("outputProperties"));
    List<String> keys = names(type.get("dataIdProperty"));

    Map<String, String> describe = base("DescribeFeatureType", version, typeName);
    Map<String, String> typing = base("GetFeature", version, typeName);
    typing.put("MAXFEATURES", "500");
    typing.put("OUTPUTFORMAT", outputFormat(type));
    Set<String> projected = new LinkedHashSet<>(shown);
    projected.addAll(keys);
    if (!projected.isEmpty()) {
      typing.put("PROPERTYNAME", String.join(",", projected));
    }
    if (!queried.isEmpty()) {
      typing.put("FILTER", Filters.like(version, queried, SAMPLE_TEXT));
    }
    Map<String, String> pick = base("GetFeature", version, typeName);
    pick.put("OUTPUTFORMAT", outputFormat(type));
    if (!keys.isEmpty()) {
      pick.put("FILTER", Filters.equalTo(version, keys, SAMPLE_TEXT));
    }

    for (Request request :
        List.of(
            new Request("DescribeFeatureType", "GET", false, describe),
            new Request("the typing GetFeature", "GET", false, typing),
            new Request("the GetFeature of a picked result", "GET", false, pick))) {
      ConfigProxyRequestDto dto =
          ConfigProxyRequestDto.builder()
              .appId(appId)
              .terId(territoryId)
              .type(WFS)
              .typeId(service.getId())
              .cartographyId(layer.getId())
              .method(request.method())
              .form(request.form())
              .build();
      dto.replaceParameters(request.parameters());
      if (!validate.test(dto)) {
        ConfigProxyRequestDto.Denial denial = dto.getDenial();
        return Optional.of(
            denial == null
                ? new Finding(request.name(), "refused", null)
                : new Finding(request.name(), denial.code(), denial.message()));
      }
      if (dto.getRepeatedKey() != null) {
        return Optional.of(
            new Finding(
                request.name(), "repeated-key", "the request repeats " + dto.getRepeatedKey()));
      }
    }
    return Optional.empty();
  }

  /** The service's {@code VERSION} row, as the viewer reads it, or {@link #DEFAULT_VERSION}. */
  public static String version(Service service) {
    if (service.getParameters() != null) {
      for (ServiceParameter row : service.getParameters()) {
        if (VERSION.equalsIgnoreCase(row.getName())
            && row.getValue() != null
            && !row.getValue().isBlank()) {
          return row.getValue().trim();
        }
      }
    }
    return DEFAULT_VERSION;
  }

  private static Map<String, String> base(String request, String version, String typeName) {
    Map<String, String> query = new LinkedHashMap<>();
    query.put("SERVICE", WFS);
    query.put("REQUEST", request);
    query.put(VERSION, version);
    query.put(version.startsWith("2.") ? "TYPENAMES" : "TYPENAME", typeName);
    return query;
  }

  private static String outputFormat(Map<?, ?> type) {
    return type.get("outputFormat") instanceof String format && !format.isBlank() ? format : "JSON";
  }

  private static List<String> queriedFields(Map<?, ?> type) {
    List<String> fields = new ArrayList<>();
    if (type.get("queryProperties") instanceof Map<?, ?> query) {
      for (String word : List.of("firstQueryWord", "secondQueryWord", "thirdQueryWord")) {
        names(query.get(word)).stream().filter(name -> !fields.contains(name)).forEach(fields::add);
      }
    }
    return fields;
  }

  private static List<String> names(Object value) {
    if (value instanceof String name) {
      return List.of(name);
    }
    if (value instanceof List<?> list) {
      return list.stream().filter(String.class::isInstance).map(String.class::cast).toList();
    }
    return List.of();
  }

  private record Request(
      String name, String method, boolean form, Map<String, String> parameters) {}

  /** The filters SITNA writes: FES 2.0 for WFS 2.x, Filter 1.1 otherwise. */
  static final class Filters {

    private Filters() {}

    static String like(String version, List<String> fields, String text) {
      return filter(
          version,
          fields.stream()
              .map(
                  field ->
                      "<%1$s:PropertyIsLike wildCard=\"*\" singleChar=\".\" escapeChar=\"!\" matchCase=\"false\"><%1$s:%2$s>%3$s</%1$s:%2$s><%1$s:Literal>*%4$s*</%1$s:Literal></%1$s:PropertyIsLike>"
                          .formatted(prefix(version), property(version), field, text))
              .toList());
    }

    static String equalTo(String version, List<String> fields, String text) {
      return filter(
          version,
          fields.stream()
              .map(
                  field ->
                      "<%1$s:PropertyIsEqualTo><%1$s:%2$s>%3$s</%1$s:%2$s><%1$s:Literal>%4$s</%1$s:Literal></%1$s:PropertyIsEqualTo>"
                          .formatted(prefix(version), property(version), field, text))
              .toList());
    }

    private static String filter(String version, List<String> clauses) {
      String prefix = prefix(version);
      String namespace =
          version.startsWith("2.")
              ? "http://www.opengis.net/fes/2.0"
              : "http://www.opengis.net/ogc";
      String body =
          clauses.size() == 1
              ? clauses.get(0)
              : "<%1$s:Or>%2$s</%1$s:Or>".formatted(prefix, String.join("", clauses));
      return "<%1$s:Filter xmlns:%1$s=\"%2$s\">%3$s</%1$s:Filter>"
          .formatted(prefix, namespace, body);
    }

    private static String prefix(String version) {
      return version.startsWith("2.") ? "fes" : "ogc";
    }

    private static String property(String version) {
      return version.startsWith("2.") ? "ValueReference" : "PropertyName";
    }
  }
}
