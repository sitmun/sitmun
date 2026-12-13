package org.sitmun.authorization.proxy.parameter;

import java.io.StringWriter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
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

/**
 * A client CQL_FILTER read in a safe subset and written as an XML filter, so upstream never parses
 * client CQL. Predicates compare one property with literals; no function, property-to-property or
 * literal-to-literal comparison, ID filter, temporal operator, arithmetic or property path is
 * accepted.
 */
final class CqlFilter {

  static final int MAX_LENGTH = 8192;
  static final int MAX_DEPTH = 16;
  static final int MAX_LIST = 256;
  static final int MAX_VERTICES = 1000;

  static final String FES_2 = "http://www.opengis.net/fes/2.0";
  private static final String GML_32 = "http://www.opengis.net/gml/3.2";
  private static final String GML_31 = "http://www.opengis.net/gml";

  private static final Set<String> RESERVED =
      Set.of(
          "AND",
          "OR",
          "NOT",
          "LIKE",
          "ILIKE",
          "IN",
          "BETWEEN",
          "IS",
          "NULL",
          "INCLUDE",
          "EXCLUDE",
          "EXISTS",
          "DOES-NOT-EXIST",
          "TRUE",
          "FALSE",
          "BBOX",
          "INTERSECTS",
          "BEFORE",
          "AFTER",
          "DURING",
          "ID");

  private static final Pattern TOKEN =
      Pattern.compile(
          "\\s*(?:(?<string>'(?:[^']|'')*')"
              + "|(?<number>-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)"
              + "|(?<name>[A-Za-z_][A-Za-z0-9_]*(?::[A-Za-z_][A-Za-z0-9_]*)?)"
              + "|(?<symbol><>|<=|>=|[=<>(),]))");

  private static final Pattern SRS = Pattern.compile("[A-Za-z0-9:._/#-]+");
  private static final Pattern NUMBER = Pattern.compile("-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?");

  record Translated(String filter, String refusal) {}

  private record Token(String kind, String text) {}

  private static final class Refused extends RuntimeException {
    Refused(String reason) {
      super(reason, null, false, false);
    }
  }

  private CqlFilter() {}

  /** The CQL written as a Filter in {@code namespace} (FES 2.0 or Filter 1.1), or why not. */
  static Translated translate(String cql, String namespace) {
    try {
      if (cql == null || cql.isBlank()) {
        throw new Refused("it is empty");
      }
      if (cql.length() > MAX_LENGTH) {
        throw new Refused("it is longer than " + MAX_LENGTH + " characters");
      }
      return new Translated(new Parser(tokens(cql), namespace).filter(), null);
    } catch (Refused e) {
      return new Translated(null, "CQL_FILTER is outside the supported subset: " + e.getMessage());
    }
  }

  /**
   * A WFS KVP {@code BBOX} ({@code minx,miny,maxx,maxy[,crs]}) as a Filter in {@code namespace}
   * with one BBOX on the default geometry. The numbers and CRS are copied as sent, so GeoServer
   * reads the axis order as it reads the KVP key.
   */
  static Translated bbox(String kvp, String namespace) {
    String[] parts = kvp == null ? new String[0] : kvp.split(",", -1);
    double[] corners = new double[4];
    try {
      if (parts.length != 4 && parts.length != 5) {
        throw new NumberFormatException();
      }
      for (int i = 0; i < 4; i++) {
        corners[i] = Double.parseDouble(parts[i].strip());
        if (!Double.isFinite(corners[i]) || !NUMBER.matcher(parts[i].strip()).matches()) {
          throw new NumberFormatException();
        }
      }
    } catch (NumberFormatException e) {
      return new Translated(null, "BBOX is not minx,miny,maxx,maxy[,crs]");
    }
    String srs = parts.length == 5 ? parts[4].strip() : null;
    if (srs != null && !SRS.matcher(srs).matches()) {
      return new Translated(null, "BBOX is not minx,miny,maxx,maxy[,crs]");
    }
    return new Translated(new Parser(List.of(), namespace).box(corners, srs), null);
  }

  private static List<Token> tokens(String cql) {
    List<Token> tokens = new ArrayList<>();
    Matcher matcher = TOKEN.matcher(cql);
    int at = 0;
    while (at < cql.length()) {
      if (cql.substring(at).isBlank()) {
        break;
      }
      if (!matcher.find(at) || matcher.start() != at) {
        throw new Refused("unexpected text at " + at);
      }
      for (String kind : List.of("string", "number", "name", "symbol")) {
        if (matcher.group(kind) != null) {
          tokens.add(new Token(kind, matcher.group(kind)));
        }
      }
      at = matcher.end();
    }
    return tokens;
  }

  private static final class Parser {
    private final List<Token> tokens;
    private final String ns;
    private final String prefix;
    private final String gml;
    private final Document document;
    private int at;
    private int depth;
    private int ids;
    private boolean usesGml;

    Parser(List<Token> tokens, String namespace) {
      this.tokens = tokens;
      this.ns = namespace;
      this.prefix = FES_2.equals(namespace) ? "fes" : "ogc";
      this.gml = FES_2.equals(namespace) ? GML_32 : GML_31;
      try {
        this.document = DocumentBuilderFactory.newInstance().newDocumentBuilder().newDocument();
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    }

    String filter() {
      Element clause = expression();
      if (at < tokens.size()) {
        throw new Refused("unexpected " + tokens.get(at).text());
      }
      return written(clause);
    }

    String box(double[] corners, String srs) {
      Element bbox = element("BBOX");
      bbox.appendChild(envelope(corners, srs));
      return written(bbox);
    }

    private Element envelope(double[] corners, String srs) {
      Element envelope = gml("Envelope");
      if (srs != null) {
        envelope.setAttribute("srsName", srs);
      }
      envelope.appendChild(gmlText("lowerCorner", format(corners[0]) + " " + format(corners[1])));
      envelope.appendChild(gmlText("upperCorner", format(corners[2]) + " " + format(corners[3])));
      return envelope;
    }

    private String written(Element clause) {
      Element filter = element("Filter");
      filter.setAttributeNS(XMLConstants.XMLNS_ATTRIBUTE_NS_URI, "xmlns:" + prefix, ns);
      filter.appendChild(clause);
      if (usesGml) {
        filter.setAttributeNS(XMLConstants.XMLNS_ATTRIBUTE_NS_URI, "xmlns:gml", gml);
      }
      document.appendChild(filter);
      try {
        var transformer = TransformerFactory.newInstance().newTransformer();
        transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
        StringWriter out = new StringWriter();
        transformer.transform(new DOMSource(document), new StreamResult(out));
        return out.toString();
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    }

    private Element expression() {
      return chain("OR", "Or", this::term);
    }

    private Element term() {
      return chain("AND", "And", this::factor);
    }

    private Element chain(
        String keyword, String name, java.util.function.Supplier<Element> operand) {
      List<Element> operands = new ArrayList<>(List.of(operand.get()));
      while (keyword(keyword)) {
        at++;
        operands.add(operand.get());
      }
      return operands.size() == 1 ? operands.get(0) : group(name, operands);
    }

    private Element factor() {
      if (++depth > MAX_DEPTH) {
        throw new Refused("it nests deeper than " + MAX_DEPTH);
      }
      try {
        if (keyword("NOT")) {
          at++;
          return not(factor());
        }
        if (symbol("(")) {
          at++;
          Element inner = expression();
          expect(")");
          return inner;
        }
        return predicate();
      } finally {
        depth--;
      }
    }

    private Element predicate() {
      Token first = next("a property name");
      if (!first.kind().equals("name")) {
        throw new Refused("a predicate starts with a property name, not " + first.text());
      }
      String upper = first.text().toUpperCase(Locale.ROOT);
      if (symbol("(")) {
        if (upper.equals("BBOX")) {
          return bbox();
        }
        if (upper.equals("INTERSECTS")) {
          return intersects();
        }
        throw new Refused("function calls are refused: " + first.text());
      }
      String property = property(first);
      Token operator = next("an operator");
      if (operator.kind().equals("symbol")) {
        String element =
            switch (operator.text()) {
              case "=" -> "PropertyIsEqualTo";
              case "<>" -> "PropertyIsNotEqualTo";
              case "<" -> "PropertyIsLessThan";
              case ">" -> "PropertyIsGreaterThan";
              case "<=" -> "PropertyIsLessThanOrEqualTo";
              case ">=" -> "PropertyIsGreaterThanOrEqualTo";
              default -> throw new Refused("unexpected " + operator.text());
            };
        return comparison(element, property, literal());
      }
      String word = operator.text().toUpperCase(Locale.ROOT);
      boolean negated = word.equals("NOT");
      if (negated) {
        word = next("LIKE or IN").text().toUpperCase(Locale.ROOT);
      }
      Element predicate =
          switch (word) {
            case "LIKE" -> like(property);
            case "IN" -> in(property);
            case "BETWEEN" -> negated ? refuseNot(word) : between(property);
            case "IS" -> negated ? refuseNot(word) : isNull(property);
            default -> throw new Refused("unexpected " + operator.text());
          };
      return negated ? not(predicate) : predicate;
    }

    private Element refuseNot(String word) {
      throw new Refused("NOT " + word + " is not supported");
    }

    private String property(Token token) {
      if (!token.kind().equals("name")
          || RESERVED.contains(token.text().toUpperCase(Locale.ROOT))) {
        throw new Refused(token.text() + " is not a property name");
      }
      return token.text();
    }

    private Element like(String property) {
      Token pattern = next("a quoted pattern");
      if (!pattern.kind().equals("string")) {
        throw new Refused("LIKE takes a quoted pattern");
      }
      Element like = element("PropertyIsLike");
      like.setAttribute("wildCard", "%");
      like.setAttribute("singleChar", "_");
      like.setAttribute("escapeChar", "\\");
      like.appendChild(reference(property));
      like.appendChild(literalElement(unquote(pattern.text())));
      return like;
    }

    private Element in(String property) {
      expect("(");
      List<Element> equalities = new ArrayList<>();
      do {
        if (equalities.size() == MAX_LIST) {
          throw new Refused("IN lists more than " + MAX_LIST + " values");
        }
        equalities.add(comparison("PropertyIsEqualTo", property, literal()));
      } while (accept(","));
      expect(")");
      return equalities.size() == 1 ? equalities.get(0) : group("Or", equalities);
    }

    private Element between(String property) {
      String lower = literal();
      if (!keyword("AND")) {
        throw new Refused("BETWEEN takes AND");
      }
      at++;
      String upper = literal();
      Element between = element("PropertyIsBetween");
      between.appendChild(reference(property));
      between.appendChild(boundary("LowerBoundary", lower));
      between.appendChild(boundary("UpperBoundary", upper));
      return between;
    }

    private Element isNull(String property) {
      boolean not = keyword("NOT");
      if (not) {
        at++;
      }
      if (!keyword("NULL")) {
        throw new Refused("IS takes NULL or NOT NULL");
      }
      at++;
      Element isNull = element("PropertyIsNull");
      isNull.appendChild(reference(property));
      return not ? not(isNull) : isNull;
    }

    private Element bbox() {
      expect("(");
      String property = property(next("a property name"));
      double[] corners = new double[4];
      for (int i = 0; i < 4; i++) {
        expect(",");
        corners[i] = number();
      }
      String srs = null;
      if (accept(",")) {
        Token token = next("a quoted SRS");
        srs = token.kind().equals("string") ? unquote(token.text()) : null;
        if (srs == null || !SRS.matcher(srs).matches()) {
          throw new Refused("BBOX takes a quoted SRS name");
        }
      }
      expect(")");
      Element bbox = element("BBOX");
      bbox.appendChild(reference(property));
      bbox.appendChild(envelope(corners, srs));
      return bbox;
    }

    private Element intersects() {
      expect("(");
      String property = property(next("a property name"));
      expect(",");
      Token type = next("a WKT geometry");
      Element geometry =
          switch (type.kind().equals("name") ? type.text().toUpperCase(Locale.ROOT) : "") {
            case "POINT" -> {
              expect("(");
              Element point = identified(gml("Point"));
              point.appendChild(gmlText("pos", positions(1)));
              expect(")");
              yield point;
            }
            case "LINESTRING" -> {
              expect("(");
              Element line = identified(gml("LineString"));
              line.appendChild(gmlText("posList", positions(2)));
              expect(")");
              yield line;
            }
            case "POLYGON" -> polygon();
            default -> throw new Refused("INTERSECTS takes a POINT, LINESTRING or POLYGON");
          };
      expect(")");
      Element intersects = element("Intersects");
      intersects.appendChild(reference(property));
      intersects.appendChild(geometry);
      return intersects;
    }

    private Element polygon() {
      expect("(");
      Element polygon = identified(gml("Polygon"));
      boolean exterior = true;
      do {
        expect("(");
        Element ring = gml(exterior ? "exterior" : "interior");
        Element linear = gml("LinearRing");
        linear.appendChild(gmlText("posList", positions(4)));
        ring.appendChild(linear);
        polygon.appendChild(ring);
        expect(")");
        exterior = false;
      } while (accept(","));
      expect(")");
      return polygon;
    }

    private String positions(int minimum) {
      List<String> vertices = new ArrayList<>();
      do {
        if (vertices.size() == MAX_VERTICES) {
          throw new Refused("a geometry has more than " + MAX_VERTICES + " vertices");
        }
        vertices.add(format(number()) + " " + format(number()));
      } while (accept(","));
      if (vertices.size() < minimum) {
        throw new Refused("a geometry has too few vertices");
      }
      return String.join(" ", vertices);
    }

    private double number() {
      Token token = next("a number");
      if (!token.kind().equals("number")) {
        throw new Refused("expected a number, not " + token.text());
      }
      return Double.parseDouble(token.text());
    }

    private static String format(double value) {
      return value == Math.rint(value) && Math.abs(value) < 1e15
          ? Long.toString((long) value)
          : Double.toString(value);
    }

    private String literal() {
      Token token = next("a literal");
      return switch (token.kind()) {
        case "string" -> unquote(token.text());
        case "number" -> token.text();
        default ->
            throw new Refused("a property is compared only with a literal, not " + token.text());
      };
    }

    private static String unquote(String quoted) {
      return quoted.substring(1, quoted.length() - 1).replace("''", "'");
    }

    private Element comparison(String name, String property, String literal) {
      Element comparison = element(name);
      comparison.appendChild(reference(property));
      comparison.appendChild(literalElement(literal));
      return comparison;
    }

    private Element boundary(String name, String literal) {
      Element boundary = element(name);
      boundary.appendChild(literalElement(literal));
      return boundary;
    }

    private Element reference(String property) {
      Element reference = element(FES_2.equals(ns) ? "ValueReference" : "PropertyName");
      reference.setTextContent(property);
      return reference;
    }

    private Element literalElement(String text) {
      Element literal = element("Literal");
      literal.setTextContent(text);
      return literal;
    }

    private Element not(Element operand) {
      return group("Not", List.of(operand));
    }

    private Element group(String name, List<Element> operands) {
      Element group = element(name);
      operands.forEach(group::appendChild);
      return group;
    }

    private Element element(String localName) {
      return document.createElementNS(ns, prefix + ":" + localName);
    }

    private Element gml(String localName) {
      usesGml = true;
      return document.createElementNS(gml, "gml:" + localName);
    }

    private Element gmlText(String localName, String text) {
      Element element = gml(localName);
      element.setTextContent(text);
      return element;
    }

    private Element identified(Element geometry) {
      if (GML_32.equals(gml)) {
        geometry.setAttributeNS(gml, "gml:id", "cql" + ++ids);
      }
      return geometry;
    }

    private Token next(String what) {
      if (at >= tokens.size()) {
        throw new Refused("it ends where " + what + " was expected");
      }
      return tokens.get(at++);
    }

    private void expect(String symbol) {
      Token token = next(symbol);
      if (!token.kind().equals("symbol") || !token.text().equals(symbol)) {
        throw new Refused("expected " + symbol + ", not " + token.text());
      }
    }

    private boolean accept(String symbol) {
      if (symbol(symbol)) {
        at++;
        return true;
      }
      return false;
    }

    private boolean symbol(String symbol) {
      return at < tokens.size()
          && tokens.get(at).kind().equals("symbol")
          && tokens.get(at).text().equals(symbol);
    }

    private boolean keyword(String keyword) {
      return at < tokens.size()
          && tokens.get(at).kind().equals("name")
          && tokens.get(at).text().equalsIgnoreCase(keyword);
    }
  }
}
