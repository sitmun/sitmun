package org.sitmun.authorization.proxy.parameter;

import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * A list variable in a NARROW FILTER row. The row declares it as the whole Literal of a {@code
 * PropertyIsEqualTo}; the proxy writes that term once per item, joined with {@code Or}, and an
 * empty list as a clause no feature matches. Which variables are lists, and what separates their
 * items, is configuration ({@code sitmun.variables.lists}).
 */
public final class FilterList {

  public static final int MAX_ITEMS = 500;

  public record Expanded(String xml, String refusal) {}

  private static final Set<String> FILTER_NAMESPACES =
      Set.of(CqlFilter.FES_2, "http://www.opengis.net/ogc");
  private static final Pattern VARIABLE = Pattern.compile("#\\{([A-Z0-9_]+)}");

  private FilterList() {}

  /** The variables the value's declared list terms name, in document order. */
  public static List<String> variables(String value) {
    if (value == null || !value.contains("#{")) {
      return List.of();
    }
    return ParameterValues.xml(value).map(FilterList::terms).orElse(List.of()).stream()
        .map(FilterList::variable)
        .toList();
  }

  /**
   * Why a variable in this NARROW value stands outside a declared list term, or a term's prefixed
   * property has no binding; null when the value is fine.
   */
  public static String misplaced(String value) {
    if (value == null || !value.contains("#{")) {
      return null;
    }
    Optional<Document> parsed = ParameterValues.xml(value);
    if (parsed.isEmpty()) {
      return "a system variable stands only in a well-formed XML filter";
    }
    Document document = parsed.get();
    for (Element term : terms(document)) {
      Element property = children(term).get(0);
      String name = property.getTextContent().strip();
      int colon = name.indexOf(':');
      if (colon > 0 && property.lookupNamespaceURI(name.substring(0, colon)) == null) {
        return "the prefix "
            + name.substring(0, colon)
            + " of "
            + name
            + " is not bound in the filter";
      }
      children(term).get(1).setTextContent("");
    }
    return serialize(document).filter(xml -> !xml.contains("#{")).isPresent()
        ? null
        : "a system variable stands only as the whole Literal of a PropertyIsEqualTo";
  }

  /**
   * The value with each declared list term written per item. {@code values} gives a variable's
   * resolved text. A value with no term, or that is not XML, is returned as it is.
   */
  public static Expanded expand(
      String value, Map<String, String> lists, Function<String, String> values) {
    if (value == null || !value.contains("#{")) {
      return new Expanded(value, null);
    }
    Optional<Document> parsed = ParameterValues.xml(value);
    List<Element> terms = parsed.map(FilterList::terms).orElse(List.of());
    if (terms.isEmpty()) {
      return new Expanded(value, null);
    }
    for (Element term : terms) {
      String name = variable(term);
      String separator = lists.get(name);
      if (separator == null || separator.isEmpty()) {
        return new Expanded(
            null, "#{" + name + "} is not declared as a list variable (sitmun.variables.lists)");
      }
      String resolved = values.apply(name);
      List<String> items =
          resolved == null
              ? List.of()
              : Arrays.stream(resolved.split(Pattern.quote(separator)))
                  .map(String::strip)
                  .filter(item -> !item.isEmpty())
                  .toList();
      if (items.size() > MAX_ITEMS) {
        return new Expanded(
            null,
            "#{"
                + name
                + "} holds "
                + items.size()
                + " values; a list filter takes at most "
                + MAX_ITEMS);
      }
      term.getParentNode().replaceChild(written(term, items), term);
    }
    return serialize(parsed.get())
        .map(xml -> new Expanded(xml, null))
        .orElseGet(() -> new Expanded(null, "FILTER is not well-formed XML"));
  }

  private static Node written(Element term, List<String> items) {
    if (items.isEmpty()) {
      Element property = children(term).get(0);
      Element isNull = element(term, "PropertyIsNull");
      isNull.appendChild(property.cloneNode(true));
      Element not = element(term, "Not");
      not.appendChild(isNull.cloneNode(true));
      Element and = element(term, "And");
      and.appendChild(isNull);
      and.appendChild(not);
      return and;
    }
    List<Element> equalities = new ArrayList<>();
    for (String item : items) {
      Element equality = (Element) term.cloneNode(true);
      children(equality).get(1).setTextContent(item);
      equalities.add(equality);
    }
    if (equalities.size() == 1) {
      return equalities.get(0);
    }
    Element or = element(term, "Or");
    equalities.forEach(or::appendChild);
    return or;
  }

  private static Element element(Element like, String localName) {
    String prefix = like.getPrefix();
    return like.getOwnerDocument()
        .createElementNS(
            like.getNamespaceURI(), prefix == null ? localName : prefix + ":" + localName);
  }

  private static List<Element> terms(Document document) {
    List<Element> terms = new ArrayList<>();
    NodeList all = document.getElementsByTagNameNS("*", "PropertyIsEqualTo");
    for (int i = 0; i < all.getLength(); i++) {
      Element candidate = (Element) all.item(i);
      if (FILTER_NAMESPACES.contains(candidate.getNamespaceURI()) && variable(candidate) != null) {
        terms.add(candidate);
      }
    }
    return terms;
  }

  /** The variable a declared term names, or null when the element is not one. */
  private static String variable(Element equality) {
    List<Element> parts = children(equality);
    if (parts.size() != 2
        || !Set.of("ValueReference", "PropertyName").contains(parts.get(0).getLocalName())
        || !"Literal".equals(parts.get(1).getLocalName())
        || !children(parts.get(1)).isEmpty()) {
      return null;
    }
    Matcher matcher = VARIABLE.matcher(parts.get(1).getTextContent());
    return matcher.matches() ? matcher.group(1) : null;
  }

  private static List<Element> children(Node parent) {
    List<Element> elements = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (node instanceof Element element) {
        elements.add(element);
      }
    }
    return elements;
  }

  private static Optional<String> serialize(Document document) {
    try {
      var factory = TransformerFactory.newInstance();
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
      factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
      var transformer = factory.newTransformer();
      transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
      StringWriter out = new StringWriter();
      transformer.transform(new DOMSource(document), new StreamResult(out));
      return Optional.of(out.toString());
    } catch (Exception e) {
      return Optional.empty();
    }
  }
}
