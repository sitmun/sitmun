package org.sitmun.authorization.proxy.ogc;

import java.io.StringReader;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.xml.sax.InputSource;

/**
 * Applies a layer's field settings to a WFS Transaction body. Every name in the body must resolve
 * to the feature type's namespace and a field the layer lists (an allow-list); a name that is not a
 * plain {@code prefix:local} path is refused; an Update property may also be a bare name of the
 * feature type. Values of fields without {@code edit} or with a default are dropped. Insert:
 * required fields need a value and defaults are written. Update: a required field may not be
 * emptied, {@code createAndUpdate} defaults are written, and an Update left with no property is
 * refused. An Update or Delete picks its features by id only: a filter on a field's value would
 * tell the caller about fields it may not read. Anything else is refused.
 */
public final class TransactionFields {

  /** One field of the layer; {@code defaultValue} is already resolved. */
  public record Field(
      String name,
      boolean edit,
      boolean required,
      boolean geometry,
      String defaultValue,
      boolean defaultOnUpdate) {

    boolean filledByProxy() {
      return defaultValue != null;
    }
  }

  private static final Set<String> WFS_NAMESPACES =
      Set.of("http://www.opengis.net/wfs", "http://www.opengis.net/wfs/2.0");

  private static final Set<String> ID_FILTERS = Set.of("ResourceId", "FeatureId", "GmlObjectId");

  private static final Pattern PLAIN_NAME =
      Pattern.compile("^(?:([A-Za-z_][\\w.-]*):)?([A-Za-z_][\\w.-]*)$");

  private TransactionFields() {}

  /**
   * Returns the body to send upstream, or empty when the Transaction breaks the field settings.
   * Fields are in the layer's order.
   */
  public static Optional<String> apply(String body, String namespace, List<Field> fields) {
    if (body == null || namespace == null || namespace.isBlank()) {
      return Optional.empty();
    }
    Map<String, Field> byName = new LinkedHashMap<>();
    fields.forEach(field -> byName.put(field.name(), field));
    try {
      Document document = parse(body);
      Element root = document.getDocumentElement();
      if (!isWfs(root, "Transaction")) {
        return Optional.empty();
      }
      for (Element action : children(root)) {
        boolean valid =
            switch (wfsName(action)) {
              case "Insert" -> insert(action, namespace, byName);
              case "Update" -> update(action, namespace, byName);
              case "Delete" -> byId(action);
              default -> false;
            };
        if (!valid) {
          return Optional.empty();
        }
      }
      return Optional.of(write(document));
    } catch (Exception e) {
      return Optional.empty();
    }
  }

  private static boolean insert(Element insert, String namespace, Map<String, Field> fields) {
    for (Element feature : children(insert)) {
      if (!namespace.equals(feature.getNamespaceURI())) {
        return false;
      }
      Map<String, Element> present = new LinkedHashMap<>();
      for (Element property : children(feature)) {
        Field field = fields.get(property.getLocalName());
        if (field == null || !namespace.equals(property.getNamespaceURI())) {
          return false;
        }
        if (field.geometry()) {
          continue;
        }
        if (field.filledByProxy() || !field.edit()) {
          feature.removeChild(property);
          continue;
        }
        present.put(field.name(), property);
      }
      for (Field field : fields.values()) {
        if (field.required()
            && !field.filledByProxy()
            && !field.geometry()
            && (!present.containsKey(field.name()) || isEmpty(present.get(field.name())))) {
          return false;
        }
      }
      addDefaults(feature, namespace, fields);
    }
    return true;
  }

  private static boolean update(Element update, String namespace, Map<String, Field> fields) {
    Optional<String> typeName = resolve(update, update.getAttribute("typeName"), namespace);
    if (typeName.isEmpty() || !byId(update)) {
      return false;
    }
    List<String> changed = new ArrayList<>();
    boolean kept = false;
    for (Element child : children(update)) {
      if ("Filter".equals(child.getLocalName())) {
        continue;
      }
      if (!"Property".equals(wfsName(child))) {
        return false;
      }
      Element reference = firstWfsChild(child, "ValueReference", "Name");
      Optional<String> name =
          reference == null
              ? Optional.empty()
              : resolveProperty(reference, reference.getTextContent().trim(), namespace);
      Field field = name.map(fields::get).orElse(null);
      if (field == null) {
        return false;
      }
      if (field.geometry()) {
        kept = true;
        continue;
      }
      if (!field.edit() || field.filledByProxy()) {
        update.removeChild(child);
        continue;
      }
      Element value = firstWfsChild(child, "Value");
      if (field.required() && (value == null || isEmpty(value))) {
        return false;
      }
      changed.add(field.name());
      kept = true;
    }
    if (!kept) {
      return false;
    }
    for (Field field : fields.values()) {
      if (field.filledByProxy() && field.defaultOnUpdate() && !changed.contains(field.name())) {
        update.insertBefore(property(update, namespace, field), firstFilter(update));
      }
    }
    return true;
  }

  /**
   * A property of the Update's feature type: a bare name is one of its properties, as GeoServer and
   * OpenLayers read it; a prefixed name must resolve to the feature type's namespace.
   */
  private static Optional<String> resolveProperty(
      Element scope, String qualified, String namespace) {
    Matcher matcher = PLAIN_NAME.matcher(qualified == null ? "" : qualified);
    if (!matcher.matches()) {
      return Optional.empty();
    }
    return matcher.group(1) == null
        ? Optional.of(matcher.group(2))
        : resolve(scope, qualified, namespace);
  }

  /** {@code prefix:local} resolved in scope; the namespace must be the feature type's. */
  private static Optional<String> resolve(Element scope, String qualified, String namespace) {
    Matcher matcher = PLAIN_NAME.matcher(qualified == null ? "" : qualified);
    if (!matcher.matches()) {
      return Optional.empty();
    }
    String uri = scope.lookupNamespaceURI(matcher.group(1));
    return namespace.equals(uri) ? Optional.of(matcher.group(2)) : Optional.empty();
  }

  private static void addDefaults(Element feature, String namespace, Map<String, Field> fields) {
    List<Field> ordered = new ArrayList<>(fields.values());
    for (Field field : ordered) {
      if (!field.filledByProxy()) {
        continue;
      }
      Element element =
          feature.getOwnerDocument().createElementNS(namespace, qualify(feature, field.name()));
      element.setTextContent(field.defaultValue());
      feature.insertBefore(element, nextSibling(feature, ordered, field));
    }
  }

  /** The first present property listed after {@code field}, so defaults keep the layer order. */
  private static Node nextSibling(Element feature, List<Field> ordered, Field field) {
    List<String> later =
        ordered.subList(ordered.indexOf(field) + 1, ordered.size()).stream()
            .map(Field::name)
            .toList();
    return children(feature).stream()
        .filter(child -> later.contains(child.getLocalName()))
        .findFirst()
        .orElse(null);
  }

  private static Element property(Element update, String namespace, Field field) {
    Document document = update.getOwnerDocument();
    String wfs = update.getNamespaceURI();
    String prefix = update.getPrefix();
    boolean v2 = "http://www.opengis.net/wfs/2.0".equals(wfs);
    Element property = document.createElementNS(wfs, qualifyWith(prefix, "Property"));
    Element name =
        document.createElementNS(wfs, qualifyWith(prefix, v2 ? "ValueReference" : "Name"));
    String fieldPrefix = update.lookupPrefix(namespace);
    if (fieldPrefix == null) {
      fieldPrefix = "sitmunfld";
      property.setAttributeNS(
          XMLConstants.XMLNS_ATTRIBUTE_NS_URI, "xmlns:" + fieldPrefix, namespace);
    }
    name.setTextContent(fieldPrefix + ":" + field.name());
    Element value = document.createElementNS(wfs, qualifyWith(prefix, "Value"));
    value.setTextContent(field.defaultValue());
    property.appendChild(name);
    property.appendChild(value);
    return property;
  }

  /** One filter that names features by id and nothing else. */
  private static boolean byId(Element action) {
    List<Element> filters =
        children(action).stream().filter(child -> "Filter".equals(child.getLocalName())).toList();
    if (filters.size() != 1) {
      return false;
    }
    List<Element> ids = children(filters.get(0));
    return !ids.isEmpty() && ids.stream().allMatch(id -> ID_FILTERS.contains(id.getLocalName()));
  }

  private static Node firstFilter(Element update) {
    return children(update).stream()
        .filter(child -> "Filter".equals(child.getLocalName()))
        .findFirst()
        .orElse(null);
  }

  private static String qualify(Element feature, String local) {
    return qualifyWith(feature.getPrefix(), local);
  }

  private static String qualifyWith(String prefix, String local) {
    return prefix == null || prefix.isEmpty() ? local : prefix + ":" + local;
  }

  private static Element firstWfsChild(Element parent, String... names) {
    for (Element child : children(parent)) {
      for (String name : names) {
        if (name.equals(wfsName(child))) {
          return child;
        }
      }
    }
    return null;
  }

  private static boolean isEmpty(Element element) {
    return children(element).isEmpty() && element.getTextContent().trim().isEmpty();
  }

  private static boolean isWfs(Element element, String local) {
    return local.equals(wfsName(element));
  }

  private static String wfsName(Element element) {
    return WFS_NAMESPACES.contains(element.getNamespaceURI()) ? element.getLocalName() : "";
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
    var transformer = factory.newTransformer();
    transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "no");
    StringWriter writer = new StringWriter();
    transformer.transform(new DOMSource(document), new StreamResult(writer));
    return writer.toString();
  }
}
