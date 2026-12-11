package org.sitmun.authorization.proxy.ogc;

import java.io.IOException;
import java.io.StringReader;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import okhttp3.Credentials;
import okhttp3.HttpUrl;
import okhttp3.Request;
import okhttp3.Response;
import org.sitmun.administration.service.extractor.HttpClientFactory;
import org.sitmun.authorization.proxy.service.RequestCoordinates;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.FeatureInfoFormatOptions;
import org.sitmun.domain.service.Service;
import org.sitmun.infrastructure.variables.SystemVariableResolver;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * The field settings of a layer's {@code INFO} rows applied to its WFS Transactions. A layer
 * without {@code INFO} rows has no field rules. The feature type's namespace and geometry
 * properties come from its DescribeFeatureType; when that cannot be read, Transactions on a layer
 * with rules are refused.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TransactionFieldPolicy {

  private static final String XSD = XMLConstants.W3C_XML_SCHEMA_NS_URI;
  private static final List<String> WFS_VERSIONS = List.of("2.0.0", "1.1.0", "1.0.0");

  private final HttpClientFactory httpClientFactory;
  private final SystemVariableResolver systemVariableResolver;
  private final CartographyParameterRepository cartographyParameterRepository;
  private final Map<String, FeatureType> featureTypes = new ConcurrentHashMap<>();

  record FeatureType(String namespace, Set<String> geometryNames) {}

  public boolean hasRules(Cartography cartography) {
    return !infoRows(cartography).isEmpty();
  }

  /**
   * The fields a read may return, in the layer's order: those with {@code show}, then the geometry.
   * Empty when the layer has no rules. With {@code schema}, the geometry names come also from
   * DescribeFeatureType, when it can be read.
   */
  public Optional<List<String>> readable(Cartography cartography, boolean schema) {
    List<CartographyParameter> rows = infoRows(cartography);
    if (rows.isEmpty()) {
      return Optional.empty();
    }
    Set<String> geometries =
        schema
            ? featureType(cartography).map(FeatureType::geometryNames).orElse(Set.of())
            : Set.of();
    Set<String> names = new LinkedHashSet<>();
    rows.stream()
        .filter(
            row ->
                (row.getOptions() != null && Boolean.TRUE.equals(row.getOptions().getShow()))
                    || field(row, geometries.contains(row.getName()), null).geometry())
        .map(CartographyParameter::getName)
        .forEach(names::add);
    geometries.stream().sorted().forEach(names::add);
    return Optional.of(List.copyOf(names));
  }

  /**
   * The body to send upstream, or empty when it breaks the field settings. With {@code coordinates}
   * null, defaults are not resolved: the result only says whether the body passes.
   */
  public Optional<String> apply(
      Cartography cartography, String body, RequestCoordinates coordinates) {
    List<CartographyParameter> rows = infoRows(cartography);
    if (rows.isEmpty()) {
      return Optional.ofNullable(body);
    }
    Optional<FeatureType> featureType = featureType(cartography);
    if (featureType.isEmpty()) {
      log.warn("Transaction refused: no feature type for cartography {}", cartography.getId());
      return Optional.empty();
    }
    Set<String> geometries = featureType.get().geometryNames();
    List<TransactionFields.Field> fields =
        rows.stream()
            .map(row -> field(row, geometries.contains(row.getName()), coordinates))
            .toList();
    List<String> listed = rows.stream().map(CartographyParameter::getName).toList();
    List<TransactionFields.Field> all =
        Stream.concat(
                fields.stream(),
                geometries.stream()
                    .filter(name -> !listed.contains(name))
                    .map(name -> new TransactionFields.Field(name, true, false, true, null, false)))
            .toList();
    return TransactionFields.apply(body, featureType.get().namespace(), all);
  }

  private TransactionFields.Field field(
      CartographyParameter row, boolean schemaGeometry, RequestCoordinates coordinates) {
    FeatureInfoFormatOptions options = row.getOptions();
    boolean geometry =
        schemaGeometry
            || "Geometry".equals(row.getFormat())
            || (options != null && options.getGeometryKind() != null);
    if (options == null) {
      return new TransactionFields.Field(row.getName(), false, false, geometry, null, false);
    }
    String defaultValue = options.getDefaultValue();
    if (defaultValue != null && coordinates != null) {
      defaultValue = systemVariableResolver.resolve(defaultValue, coordinates);
    }
    return new TransactionFields.Field(
        row.getName(),
        Boolean.TRUE.equals(options.getEdit()),
        Boolean.TRUE.equals(options.getRequired()),
        geometry,
        defaultValue,
        defaultValue != null && !FeatureInfoFormatOptions.SET_ON_CREATE.equals(options.getSetOn()));
  }

  private List<CartographyParameter> infoRows(Cartography cartography) {
    if (cartography.getId() == null) {
      return List.of();
    }
    return cartographyParameterRepository
        .findByCartography_IdAndType(cartography.getId(), "INFO")
        .stream()
        .sorted(
            Comparator.comparing(
                CartographyParameter::getOrder, Comparator.nullsLast(Comparator.naturalOrder())))
        .toList();
  }

  private Optional<FeatureType> featureType(Cartography cartography) {
    Service service = cartography.getService();
    String typeName =
        cartography.getLayers() == null
            ? null
            : cartography.getLayers().stream().filter(Objects::nonNull).findFirst().orElse(null);
    if (service == null || service.getServiceURL() == null || typeName == null) {
      return Optional.empty();
    }
    String key = service.getId() + "|" + service.getServiceURL() + "|" + typeName;
    FeatureType cached = featureTypes.get(key);
    if (cached != null) {
      return Optional.of(cached);
    }
    Optional<FeatureType> read = describe(service, typeName.trim());
    read.ifPresent(found -> featureTypes.put(key, found));
    return read;
  }

  /** Any WFS version gives the namespace and geometry names; the first schema read wins. */
  private Optional<FeatureType> describe(Service service, String typeName) {
    HttpUrl base = HttpUrl.parse(service.getServiceURL());
    if (base == null) {
      return Optional.empty();
    }
    for (String version : WFS_VERSIONS) {
      Optional<FeatureType> found = describe(service, base, version, typeName);
      if (found.isPresent()) {
        return found;
      }
    }
    return Optional.empty();
  }

  private Optional<FeatureType> describe(
      Service service, HttpUrl base, String version, String typeName) {
    HttpUrl url =
        base.newBuilder()
            .setQueryParameter("service", "WFS")
            .setQueryParameter("version", version)
            .setQueryParameter("request", "DescribeFeatureType")
            .setQueryParameter(version.startsWith("2.") ? "typeNames" : "typeName", typeName)
            .build();
    Request.Builder request = new Request.Builder().url(url);
    if (Boolean.TRUE.equals(service.getPasswordSet())) {
      request.header("Authorization", Credentials.basic(service.getUser(), service.getPassword()));
    }
    try (Response response = httpClientFactory.executeRequest(request.build())) {
      if (response.code() != 200 || response.body() == null) {
        return Optional.empty();
      }
      return parse(response.body().string(), localName(typeName));
    } catch (IOException e) {
      log.warn("DescribeFeatureType {} failed: {}", url, e.getMessage());
      return Optional.empty();
    }
  }

  static Optional<FeatureType> parse(String schema, String typeName) {
    try {
      DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
      factory.setNamespaceAware(true);
      factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      Document document =
          factory.newDocumentBuilder().parse(new InputSource(new StringReader(schema)));
      Element root = document.getDocumentElement();
      if (!XSD.equals(root.getNamespaceURI()) || !"schema".equals(root.getLocalName())) {
        return Optional.empty();
      }
      String namespace = root.getAttribute("targetNamespace");
      if (namespace.isBlank()) {
        return Optional.empty();
      }
      Set<String> geometries = new HashSet<>();
      NodeList elements = root.getElementsByTagNameNS(XSD, "element");
      for (int i = 0; i < elements.getLength(); i++) {
        Element element = (Element) elements.item(i);
        String type = element.getAttribute("type");
        int colon = type.indexOf(':');
        String uri = element.lookupNamespaceURI(colon < 0 ? null : type.substring(0, colon));
        if (uri != null
            && uri.startsWith("http://www.opengis.net/gml")
            && type.endsWith("PropertyType")
            && !typeName.equals(element.getAttribute("name"))) {
          geometries.add(element.getAttribute("name"));
        }
      }
      return Optional.of(new FeatureType(namespace, Set.copyOf(geometries)));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  private static String localName(String typeName) {
    return typeName.substring(typeName.indexOf(':') + 1);
  }
}
