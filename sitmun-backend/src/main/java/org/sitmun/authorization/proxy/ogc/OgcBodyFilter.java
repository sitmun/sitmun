package org.sitmun.authorization.proxy.ogc;

import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import javax.xml.XMLConstants;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.sitmun.authorization.proxy.parameter.ParameterValues;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/**
 * Writes a layer's NARROW {@code FILTER} rows into a WFS body. GeoServer reads only the body of an
 * XML POST and drops the filter the platform adds to the URL, so the body has to carry it. Every
 * query of a GetFeature or GetPropertyValue, and every Update and Delete of a Transaction, gets the
 * row filters, joined with the client's own Filter by {@code And}. A new feature cannot be checked
 * against a filter, so Insert and Replace are refused. So is any other element under the root, or
 * one outside the root's namespace: GeoServer reads elements by name, and one left unnarrowed
 * reaches it without the row (an unqualified Query returned every feature). A Query or Delete with
 * a second Filter is refused too: GeoServer 2.0 reads the last one.
 */
public final class OgcBodyFilter {

  public record Result(String body, String refusal) {
    public static Result refused(String reason) {
      return new Result(null, reason);
    }
  }

  static final String WFS_2 = "http://www.opengis.net/wfs/2.0";
  static final String FES_2 = "http://www.opengis.net/fes/2.0";
  static final String OGC = "http://www.opengis.net/ogc";

  static final String WRONG_VERSION =
      "the FILTER row is not written for this request's WFS version";
  static final String NEW_FEATURES =
      "a Transaction cannot insert or replace features on a filtered layer";
  static final String UNNARROWED =
      "on a filtered layer the request body holds only Query, Update and Delete elements"
          + " in its WFS namespace";
  static final String SECOND_FILTER = "a query or action in the request body holds one Filter";

  private static final Set<String> NARROWED = Set.of("Query", "Update", "Delete");
  private static final Set<String> REFUSED = Set.of("Insert", "Replace", "Native");

  private OgcBodyFilter() {}

  /** The body with every filter in {@code filters} applied, or the reason it cannot carry them. */
  public static Result narrow(String body, List<String> filters) {
    Optional<Document> parsed = ParameterValues.xml(body);
    if (parsed.isEmpty()) {
      return Result.refused("the request body is not XML");
    }
    Document document = parsed.get();
    Element root = document.getDocumentElement();
    if (ParameterValues.holdsVariable(root)) {
      return Result.refused("system variables are refused in the request body");
    }
    // WFS 1.0.0 reads Filter 1.0, which GeoServer 2.27.2 read wrongly for a negated row under KVP
    // (decision 58). With no version GeoServer read the body as 1.1.0.
    if (root.getAttribute("version").strip().startsWith("1.0")) {
      return Result.refused("a FILTER row is refused with WFS 1.0.0");
    }
    String filterNamespace = WFS_2.equals(root.getNamespaceURI()) ? FES_2 : OGC;

    List<Element> predicates = new ArrayList<>();
    String prefix = null;
    for (String filter : filters) {
      Optional<Element> row =
          ParameterValues.xml(filter)
              .map(Document::getDocumentElement)
              .filter(e -> "Filter".equals(e.getLocalName()))
              .filter(e -> filterNamespace.equals(e.getNamespaceURI()));
      if (row.isEmpty()) {
        return Result.refused(WRONG_VERSION);
      }
      List<Element> children = children(row.get());
      if (children.size() != 1) {
        return Result.refused("a FILTER row holds one filter");
      }
      predicates.add((Element) document.importNode(children.get(0), true));
      prefix = prefix != null ? prefix : row.get().getPrefix();
    }

    List<Element> targets = new ArrayList<>();
    for (Element child : children(root)) {
      boolean own = Objects.equals(root.getNamespaceURI(), child.getNamespaceURI());
      if (own && REFUSED.contains(child.getLocalName())) {
        return Result.refused(NEW_FEATURES);
      }
      if (!own || !NARROWED.contains(child.getLocalName())) {
        return Result.refused(UNNARROWED);
      }
      targets.add(child);
    }
    for (Element target : targets) {
      String refusal = narrow(document, target, predicates, filterNamespace, prefix);
      if (refusal != null) {
        return Result.refused(refusal);
      }
    }
    return serialize(document)
        .map(xml -> new Result(xml, null))
        .orElseGet(() -> Result.refused("the request body is not XML"));
  }

  private static String narrow(
      Document document,
      Element target,
      List<Element> predicates,
      String filterNamespace,
      String prefix) {
    List<Element> owned =
        children(target).stream().filter(e -> "Filter".equals(e.getLocalName())).toList();
    if (owned.size() > 1) {
      return SECOND_FILTER;
    }
    Element own = owned.isEmpty() ? null : owned.get(0);
    List<Node> clauses = new ArrayList<>();
    if (own != null) {
      if (!filterNamespace.equals(own.getNamespaceURI())) {
        return "the request body's Filter does not match its WFS version";
      }
      List<Element> clientClauses = children(own);
      if (clientClauses.size() == 1) {
        clauses.add(clientClauses.get(0));
      } else if (!clientClauses.isEmpty()) {
        Element or = element(document, filterNamespace, prefix, "Or");
        clientClauses.forEach(or::appendChild);
        clauses.add(or);
      }
      while (own.getFirstChild() != null) {
        own.removeChild(own.getFirstChild());
      }
    }
    predicates.forEach(p -> clauses.add(p.cloneNode(true)));
    Element filter = own != null ? own : element(document, filterNamespace, prefix, "Filter");
    if (clauses.size() == 1) {
      filter.appendChild(clauses.get(0));
    } else {
      Element and = element(document, filterNamespace, prefix, "And");
      clauses.forEach(and::appendChild);
      filter.appendChild(and);
    }
    if (own == null) {
      Element sortBy =
          children(target).stream()
              .filter(e -> "SortBy".equals(e.getLocalName()))
              .findFirst()
              .orElse(null);
      target.insertBefore(filter, sortBy);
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
