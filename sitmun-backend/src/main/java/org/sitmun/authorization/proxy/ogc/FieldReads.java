package org.sitmun.authorization.proxy.ogc;

import java.io.StringReader;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames.Operation;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * Reads on a layer with field rules return only the readable fields: those with {@code show} and
 * the geometry. A read may not name another field anywhere (projection, filter, sort, value
 * reference), since a filter or sort on a field tells its values. GetFeature without a projection
 * gets one; GetFeatureInfo must ask for a format the proxy strips (JSON or GML); GetPropertyValue
 * is the only other WFS operation allowed. {@code CQL_FILTER} cannot be checked and is refused.
 */
public final class FieldReads {

  private static final Pattern PLAIN_NAME =
      Pattern.compile("^(?:[A-Za-z_][\\w.-]*:)?([A-Za-z_][\\w.-]*)$");
  private static final Pattern SORT_ORDER = Pattern.compile("(?i)\\s+(ASC|DESC|A|D)$");
  private static final Set<String> REFERENCES =
      Set.of("PropertyName", "ValueReference", "XlinkPropertyName");
  private static final String WFS = "http://www.opengis.net/wfs";
  private static final String WFS_2 = "http://www.opengis.net/wfs/2.0";
  private static final String OGC = "http://www.opengis.net/ogc";

  private FieldReads() {}

  /** Whether the request names only readable fields and asks for a format the proxy can strip. */
  public static boolean allowed(
      Operation operation, Map<String, String> parameters, String body, Set<String> readable) {
    if (parameter(parameters, "CQL_FILTER") != null
        || !filterAllowed(parameter(parameters, "FILTER"), readable)) {
      return false;
    }
    return switch (operation) {
      case GET_FEATURE_INFO ->
          strippable(
                  Optional.ofNullable(parameter(parameters, "INFO_FORMAT"))
                      .orElse(parameter(parameters, "INFOFORMAT")))
              && names(parameter(parameters, "PROPERTYNAME"), readable)
              && names(parameter(parameters, "SORTBY"), readable);
      case GET_MAP ->
          image(parameter(parameters, "FORMAT"))
              && names(parameter(parameters, "SORTBY"), readable);
      case GET_FEATURE -> getFeature(parameters, readable) && bodyAllowed(body, readable);
      case GET_PROPERTY_VALUE ->
          names(parameter(parameters, "VALUEREFERENCE"), readable)
              && names(parameter(parameters, "SORTBY"), readable)
              && bodyAllowed(body, readable);
      case OTHER -> false;
      default -> true;
    };
  }

  /** WFS reads return the geometry, whose names come from DescribeFeatureType. */
  public static boolean needsSchema(Operation operation) {
    return operation == Operation.GET_FEATURE
        || operation == Operation.GET_PROPERTY_VALUE
        || operation == Operation.OTHER;
  }

  /** The {@code PROPERTYNAME} a GET GetFeature without one gets: the readable fields. */
  public static Optional<String> propertyName(
      Operation operation, Map<String, String> parameters, String body, List<String> readable) {
    if (operation != Operation.GET_FEATURE
        || (body != null && !body.isBlank())
        || parameter(parameters, "PROPERTYNAME") != null) {
      return Optional.empty();
    }
    return Optional.of(String.join(",", readable));
  }

  /** The GetFeature body with a projection on each query that has none. */
  public static String project(String body, List<String> readable) {
    if (body == null || body.isBlank()) {
      return body;
    }
    try {
      Document document = parse(body);
      Element root = document.getDocumentElement();
      if (!"GetFeature".equals(root.getLocalName())) {
        return body;
      }
      String namespace = projectionNamespace(root);
      for (Element query : elements(root, "Query")) {
        if (!childReferences(query, namespace).isEmpty()) {
          continue;
        }
        String prefix = document.getDocumentElement().lookupPrefix(namespace);
        Node first = query.getFirstChild();
        for (String name : readable) {
          Element property =
              document.createElementNS(
                  namespace, prefix == null ? "PropertyName" : prefix + ":PropertyName");
          property.setTextContent(name);
          query.insertBefore(property, first);
        }
      }
      return write(document);
    } catch (Exception e) {
      return body;
    }
  }

  private static boolean getFeature(Map<String, String> parameters, Set<String> readable) {
    String typeNames =
        Optional.ofNullable(parameter(parameters, "TYPENAMES"))
            .orElse(parameter(parameters, "TYPENAME"));
    String propertyName = parameter(parameters, "PROPERTYNAME");
    return (typeNames == null || !typeNames.contains(","))
        && (propertyName == null || !propertyName.contains("("))
        && names(propertyName, readable)
        && names(parameter(parameters, "SORTBY"), readable);
  }

  /** A comma-separated list of field names, each with an optional sort order. */
  private static boolean names(String list, Set<String> readable) {
    if (list == null) {
      return true;
    }
    return Arrays.stream(list.split(","))
        .map(item -> SORT_ORDER.matcher(item.trim()).replaceFirst(""))
        .allMatch(name -> readable(name, readable));
  }

  private static boolean readable(String name, Set<String> readable) {
    var matcher = PLAIN_NAME.matcher(name.trim());
    return matcher.matches() && readable.contains(matcher.group(1));
  }

  /**
   * The namespace a projection is read in: WFS 2.0 and 1.1 read their own {@code PropertyName}, WFS
   * 1.0 reads the OGC one. Taken from the root element, which the server parses by, not from its
   * {@code version} attribute.
   */
  private static String projectionNamespace(Element root) {
    if (WFS_2.equals(root.getNamespaceURI())) {
      return WFS_2;
    }
    return "1.0.0".equals(root.getAttribute("version")) ? OGC : WFS;
  }

  /** A map image carries no field values; KML, JSON, vector tiles, feeds and SVG may. */
  private static boolean image(String format) {
    if (format == null) {
      return true;
    }
    String lower = format.toLowerCase(Locale.ROOT).trim();
    return lower.startsWith("image/") && !lower.contains("svg");
  }

  private static boolean strippable(String format) {
    if (format == null) {
      return false;
    }
    String lower = format.toLowerCase(Locale.ROOT);
    return lower.contains("json") || lower.contains("gml");
  }

  private static boolean filterAllowed(String filter, Set<String> readable) {
    return filter == null || bodyAllowed(filter, readable);
  }

  /**
   * Every field reference in the body, element or {@code valueReference} attribute, is readable.
   */
  private static boolean bodyAllowed(String body, Set<String> readable) {
    if (body == null || body.isBlank()) {
      return true;
    }
    try {
      Element root = parse(body).getDocumentElement();
      NodeList descendants = root.getElementsByTagNameNS("*", "*");
      List<Element> all = new ArrayList<>(List.of(root));
      for (int i = 0; i < descendants.getLength(); i++) {
        all.add((Element) descendants.item(i));
      }
      for (Element element : all) {
        if (REFERENCES.contains(element.getLocalName())
            && !readable(element.getTextContent(), readable)) {
          return false;
        }
        if ("Function".equals(element.getLocalName())
            && "property".equalsIgnoreCase(element.getAttribute("name"))) {
          // GeoTools' property() reads the field its argument names.
          return false;
        }
        NamedNodeMap attributes = element.getAttributes();
        for (int i = 0; i < attributes.getLength(); i++) {
          Node attribute = attributes.item(i);
          String local =
              attribute.getLocalName() == null ? attribute.getNodeName() : attribute.getLocalName();
          if ("valueReference".equalsIgnoreCase(local)
              && !readable(attribute.getNodeValue(), readable)) {
            return false;
          }
        }
      }
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  private static List<Element> childReferences(Element query, String namespace) {
    return children(query).stream()
        .filter(
            child ->
                "PropertyName".equals(child.getLocalName())
                    && namespace.equals(child.getNamespaceURI()))
        .toList();
  }

  private static List<Element> elements(Element root, String local) {
    List<Element> result = new ArrayList<>();
    for (String namespace : List.of(WFS, WFS_2)) {
      NodeList found = root.getElementsByTagNameNS(namespace, local);
      for (int i = 0; i < found.getLength(); i++) {
        result.add((Element) found.item(i));
      }
    }
    return result;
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

  static String parameter(Map<String, String> parameters, String name) {
    if (parameters == null) {
      return null;
    }
    return parameters.entrySet().stream()
        .filter(entry -> entry.getKey() != null && name.equalsIgnoreCase(entry.getKey()))
        .map(Map.Entry::getValue)
        .findFirst()
        .orElse(null);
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
