package org.sitmun.proxy.middleware.protocols.wms;

import java.io.StringReader;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.proxy.middleware.decorator.Context;
import org.sitmun.proxy.middleware.decorator.ResponseDecorator;
import org.sitmun.proxy.middleware.service.RequestExecutorResponseImpl;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Strips a GetFeatureInfo response of a layer with field rules down to the fields the backend sent
 * in {@link WmsPayloadDto#getFields()} and the geometry. GeoJSON and GML feature collections are
 * stripped and an exception report passes; any other body is refused with 502, since its fields
 * cannot be told apart.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FeatureInfoFieldsResponseDecorator implements ResponseDecorator {

  private static final Set<String> MEMBERS = Set.of("featureMember", "featureMembers", "member");
  private static final Set<String> EXCEPTIONS = Set.of("ServiceExceptionReport", "ExceptionReport");
  private static final String GML = "http://www.opengis.net/gml";

  private final ObjectMapper objectMapper;

  @Override
  public boolean accept(Object target, Context context) {
    return context instanceof WmsPayloadDto payload && payload.getFields() != null;
  }

  @Override
  @SuppressWarnings("unchecked")
  public void addBehavior(Object response, Context context) {
    if (!(response instanceof RequestExecutorResponseImpl<?> result)
        || !(context instanceof WmsPayloadDto payload)) {
      return;
    }
    Set<String> fields = Set.copyOf(payload.getFields());
    Optional<String> stripped =
        result.getBody() instanceof byte[] bytes
            ? strip(new String(bytes, StandardCharsets.UTF_8), fields)
            : Optional.empty();
    RequestExecutorResponseImpl<byte[]> bytesResult = (RequestExecutorResponseImpl<byte[]>) result;
    if (stripped.isPresent()) {
      bytesResult.setBody(stripped.get().getBytes(StandardCharsets.UTF_8));
      return;
    }
    log.warn("GetFeatureInfo refused: the response cannot be stripped to the layer fields");
    bytesResult.setStatusCode(502);
    bytesResult.setContentType("text/plain");
    bytesResult.setBody(new byte[0]);
  }

  Optional<String> strip(String body, Set<String> fields) {
    String trimmed = body.stripLeading();
    if (trimmed.startsWith("{")) {
      return json(trimmed, fields);
    }
    if (trimmed.startsWith("<")) {
      return xml(trimmed, fields);
    }
    return Optional.empty();
  }

  private Optional<String> json(String body, Set<String> fields) {
    try {
      JsonNode root = objectMapper.readTree(body);
      List<JsonNode> features = new ArrayList<>();
      if (root.has("features") && root.get("features").isArray()) {
        root.get("features").forEach(features::add);
      } else if ("Feature".equals(root.path("type").asString())) {
        features.add(root);
      } else {
        return Optional.empty();
      }
      for (JsonNode feature : features) {
        if (feature.get("properties") instanceof ObjectNode properties) {
          properties.retain(fields);
        }
      }
      return Optional.of(objectMapper.writeValueAsString(root));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  private static Optional<String> xml(String body, Set<String> fields) {
    try {
      Document document = parse(body);
      Element root = document.getDocumentElement();
      if (EXCEPTIONS.contains(root.getLocalName())) {
        return Optional.of(body);
      }
      if (!"FeatureCollection".equals(root.getLocalName())) {
        return Optional.empty();
      }
      NodeList all = root.getElementsByTagNameNS("*", "*");
      List<Element> features = new ArrayList<>();
      for (int i = 0; i < all.getLength(); i++) {
        Element element = (Element) all.item(i);
        if (MEMBERS.contains(element.getLocalName())) {
          features.addAll(children(element));
        }
      }
      for (Element feature : features) {
        for (Element property : children(feature)) {
          if (!fields.contains(property.getLocalName()) && !gml(property)) {
            feature.removeChild(property);
          }
        }
      }
      return Optional.of(write(document));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  /** A GML property (bounds, geometry) or one holding a GML geometry. */
  private static boolean gml(Element property) {
    if (inGml(property)) {
      return true;
    }
    return children(property).stream().anyMatch(FeatureInfoFieldsResponseDecorator::inGml);
  }

  private static boolean inGml(Element element) {
    String namespace = element.getNamespaceURI();
    return namespace != null && namespace.startsWith(GML);
  }

  private static List<Element> children(Element parent) {
    List<Element> result = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (node instanceof Element element) {
        result.add(element);
      }
    }
    return result;
  }

  private static Document parse(String body) throws Exception {
    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
    factory.setNamespaceAware(true);
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    factory.setXIncludeAware(false);
    factory.setExpandEntityReferences(false);
    return factory.newDocumentBuilder().parse(new InputSource(new StringReader(body)));
  }

  private static String write(Document document) throws Exception {
    TransformerFactory factory = TransformerFactory.newInstance();
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
    StringWriter writer = new StringWriter();
    factory.newTransformer().transform(new DOMSource(document), new StreamResult(writer));
    return writer.toString();
  }
}
