package org.sitmun.authorization.proxy.parameter;

import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import javax.xml.XMLConstants;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.Attr;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;

/**
 * Joins NARROW FILTER rows to a client's KVP FILTER with {@code And}, so the client's filter can
 * only narrow the rows' features. The rows' prefix bindings move onto the joined filter, since
 * their property names may be prefixed.
 */
final class FilterNarrowing {

  record Joined(String filter, String refusal) {
    static Joined refused(String reason) {
      return new Joined(null, reason);
    }
  }

  static final String LIST = "a FILTER list cannot be joined to the FILTER row";

  private FilterNarrowing() {}

  /** Whether a NARROW row value is one XML Filter element, not a list. */
  static boolean oneFilter(String value) {
    return value != null
        && !value.strip().startsWith("(")
        && ParameterValues.xml(value)
            .map(Document::getDocumentElement)
            .filter(e -> "Filter".equals(e.getLocalName()) && e.getNamespaceURI() != null)
            .filter(e -> children(e).size() == 1)
            .isPresent();
  }

  /** The rows joined to {@code client} (null or blank when the client sent none). */
  static Joined join(List<String> rows, String client) {
    boolean sent = client != null && !client.isBlank();
    if (rows.size() == 1 && !sent) {
      return new Joined(rows.get(0), null);
    }
    if (sent && client.strip().startsWith("(")) {
      return Joined.refused(LIST);
    }
    List<Element> rowFilters = new ArrayList<>();
    for (String row : rows) {
      Optional<Element> parsed =
          ParameterValues.xml(row)
              .map(Document::getDocumentElement)
              .filter(e -> "Filter".equals(e.getLocalName()) && e.getNamespaceURI() != null)
              .filter(e -> children(e).size() == 1);
      if (parsed.isEmpty()) {
        return Joined.refused("a NARROW FILTER row holds one XML Filter");
      }
      rowFilters.add(parsed.get());
    }
    String namespace = rowFilters.get(0).getNamespaceURI();
    if (rowFilters.stream().anyMatch(e -> !namespace.equals(e.getNamespaceURI()))) {
      return Joined.refused("the NARROW FILTER rows are written in different filter versions");
    }
    Document document;
    Element filter;
    List<Element> clientClauses;
    if (sent) {
      Optional<Document> parsed = ParameterValues.xml(client);
      if (parsed.isEmpty()) {
        return Joined.refused("FILTER is not well-formed XML");
      }
      document = parsed.get();
      filter = document.getDocumentElement();
      if (ParameterValues.holdsVariable(filter)) {
        return Joined.refused("system variables are refused in client values");
      }
      if (!"Filter".equals(filter.getLocalName()) || !namespace.equals(filter.getNamespaceURI())) {
        return Joined.refused("FILTER is not written in the FILTER row's version: " + namespace);
      }
      clientClauses = children(filter);
    } else {
      document = rowFilters.get(0).getOwnerDocument();
      filter = rowFilters.get(0);
      clientClauses = List.of();
    }
    List<Node> clauses = new ArrayList<>();
    for (Element row : rowFilters) {
      String clash = copyPrefixBindings(row, filter);
      if (clash != null) {
        return Joined.refused(clash);
      }
      clauses.add(
          row == filter ? children(row).get(0) : document.importNode(children(row).get(0), true));
    }
    if (clientClauses.size() == 1) {
      clauses.add(clientClauses.get(0));
    } else if (clientClauses.size() > 1) {
      Element or = element(document, namespace, filter.getPrefix(), "Or");
      clientClauses.forEach(or::appendChild);
      clauses.add(or);
    }
    while (filter.getFirstChild() != null) {
      filter.removeChild(filter.getFirstChild());
    }
    if (clauses.size() == 1) {
      filter.appendChild(clauses.get(0));
    } else {
      Element and = element(document, namespace, filter.getPrefix(), "And");
      clauses.forEach(and::appendChild);
      filter.appendChild(and);
    }
    return serialize(document)
        .map(xml -> new Joined(xml, null))
        .orElseGet(() -> Joined.refused("FILTER is not well-formed XML"));
  }

  /** Prefix bindings the row declares, put on the joined root; null when none clashes. */
  private static String copyPrefixBindings(Element from, Element to) {
    if (from == to) {
      return null;
    }
    NamedNodeMap attributes = from.getAttributes();
    for (int i = 0; i < attributes.getLength(); i++) {
      Attr attribute = (Attr) attributes.item(i);
      if (!XMLConstants.XMLNS_ATTRIBUTE_NS_URI.equals(attribute.getNamespaceURI())
          || XMLConstants.XMLNS_ATTRIBUTE.equals(attribute.getName())) {
        continue;
      }
      String bound = to.lookupNamespaceURI(attribute.getLocalName());
      if (bound != null && !bound.equals(attribute.getValue())) {
        return "FILTER binds the prefix "
            + attribute.getLocalName()
            + " to another namespace than the FILTER row";
      }
      to.setAttributeNS(
          XMLConstants.XMLNS_ATTRIBUTE_NS_URI, attribute.getName(), attribute.getValue());
    }
    return null;
  }

  private static Element element(
      Document document, String namespace, String prefix, String localName) {
    String qualified = prefix == null || prefix.isEmpty() ? localName : prefix + ":" + localName;
    return document.createElementNS(namespace, qualified);
  }

  private static List<Element> children(Element parent) {
    List<Element> children = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (node instanceof Element element) {
        children.add(element);
      }
    }
    return children;
  }

  private static Optional<String> serialize(Document document) {
    try {
      TransformerFactory factory = TransformerFactory.newInstance();
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
      var transformer = factory.newTransformer();
      transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
      StringWriter writer = new StringWriter();
      transformer.transform(new DOMSource(document), new StreamResult(writer));
      return Optional.of(writer.toString());
    } catch (Exception e) {
      return Optional.empty();
    }
  }
}
