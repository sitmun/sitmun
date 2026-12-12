package org.sitmun.proxy.middleware.protocols.wms;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import javax.xml.XMLConstants;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.proxy.middleware.decorator.Context;
import org.sitmun.proxy.middleware.decorator.ResponseDecorator;
import org.sitmun.proxy.middleware.service.RequestExecutorResponseImpl;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * Removes from a DescribeFeatureType response of a layer with field rules every property not in
 * {@link WmsPayloadDto#getSchemaFields()}, except GML geometry properties. An exception report
 * passes; a body that is not an XML Schema is refused with 502, since its properties cannot be told
 * apart.
 */
@Slf4j
@Component
public class FeatureTypeFieldsResponseDecorator implements ResponseDecorator {

  private static final String XSD = XMLConstants.W3C_XML_SCHEMA_NS_URI;
  private static final Set<String> EXCEPTIONS = Set.of("ServiceExceptionReport", "ExceptionReport");
  private static final String GML = "http://www.opengis.net/gml";

  @Override
  public boolean accept(Object target, Context context) {
    return context instanceof WmsPayloadDto payload && payload.getSchemaFields() != null;
  }

  @Override
  @SuppressWarnings("unchecked")
  public void addBehavior(Object response, Context context) {
    if (!(response instanceof RequestExecutorResponseImpl<?> result)
        || !(context instanceof WmsPayloadDto payload)) {
      return;
    }
    Set<String> fields =
        payload.getSchemaFields().stream()
            .map(name -> name.substring(name.indexOf(':') + 1))
            .collect(Collectors.toSet());
    Optional<String> trimmed =
        result.getBody() instanceof byte[] bytes
            ? trim(new String(bytes, StandardCharsets.UTF_8), fields)
            : Optional.empty();
    RequestExecutorResponseImpl<byte[]> bytesResult = (RequestExecutorResponseImpl<byte[]>) result;
    if (trimmed.isPresent()) {
      bytesResult.setBody(trimmed.get().getBytes(StandardCharsets.UTF_8));
      return;
    }
    log.warn("DescribeFeatureType refused: the response cannot be trimmed to the layer fields");
    bytesResult.setStatusCode(502);
    bytesResult.setContentType("text/plain");
    bytesResult.setBody(new byte[0]);
  }

  static Optional<String> trim(String body, Set<String> fields) {
    try {
      Document document = FeatureInfoFieldsResponseDecorator.parse(body.stripLeading());
      Element root = document.getDocumentElement();
      if (EXCEPTIONS.contains(root.getLocalName())) {
        return Optional.of(body);
      }
      if (!XSD.equals(root.getNamespaceURI()) || !"schema".equals(root.getLocalName())) {
        return Optional.empty();
      }
      NodeList elements = root.getElementsByTagNameNS(XSD, "element");
      List<Element> hidden = new ArrayList<>();
      for (int i = 0; i < elements.getLength(); i++) {
        Element element = (Element) elements.item(i);
        if (property(element, root)
            && !fields.contains(element.getAttribute("name"))
            && !geometry(element)) {
          hidden.add(element);
        }
      }
      hidden.forEach(element -> element.getParentNode().removeChild(element));
      return Optional.of(FeatureInfoFieldsResponseDecorator.write(document));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  /** A property of a feature type: inside a type, not a global element nor part of a property. */
  private static boolean property(Element element, Element root) {
    if (element.getParentNode() == root) {
      return false;
    }
    for (Node node = element.getParentNode(); node != root; node = node.getParentNode()) {
      if (node instanceof Element ancestor
          && XSD.equals(ancestor.getNamespaceURI())
          && "element".equals(ancestor.getLocalName())) {
        return false;
      }
    }
    return true;
  }

  private static boolean geometry(Element element) {
    return inGml(element, element.getAttribute("type"))
        || inGml(element, element.getAttribute("ref"));
  }

  private static boolean inGml(Element element, String qualified) {
    int colon = qualified.indexOf(':');
    if (colon < 0) {
      return false;
    }
    String namespace = element.lookupNamespaceURI(qualified.substring(0, colon));
    return namespace != null && namespace.startsWith(GML);
  }
}
