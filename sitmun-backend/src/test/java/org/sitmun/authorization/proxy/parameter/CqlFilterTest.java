package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.w3c.dom.Document;
import org.w3c.dom.Element;

/** A client CQL_FILTER in the safe subset becomes an XML filter; anything else is refused. */
class CqlFilterTest {

  private static final String FES = "http://www.opengis.net/fes/2.0";
  private static final String OGC = "http://www.opengis.net/ogc";

  private static Element root(String cql, String namespace) {
    CqlFilter.Translated translated = CqlFilter.translate(cql, namespace);
    assertThat(translated.refusal()).as(cql).isNull();
    Document document = ParameterValues.xml(translated.filter()).orElseThrow();
    Element filter = document.getDocumentElement();
    assertThat(filter.getNamespaceURI()).isEqualTo(namespace);
    assertThat(filter.getLocalName()).isEqualTo("Filter");
    return childElements(filter).get(0);
  }

  private static List<Element> childElements(Element element) {
    List<Element> children = new java.util.ArrayList<>();
    for (var node = element.getFirstChild(); node != null; node = node.getNextSibling()) {
      if (node instanceof Element child) {
        children.add(child);
      }
    }
    return children;
  }

  private static List<String> children(Element element) {
    return childElements(element).stream().map(ParameterValues::localName).toList();
  }

  private static String text(Element element, String localName) {
    return ParameterValues.elements(element)
        .filter(e -> ParameterValues.localName(e).equals(localName))
        .findFirst()
        .orElseThrow()
        .getTextContent();
  }

  private static String refusal(String cql) {
    String refusal = CqlFilter.translate(cql, FES).refusal();
    assertThat(refusal).as(cql).isNotNull();
    return refusal;
  }

  @Test
  @DisplayName("SITNA's municipality limit becomes an Or of two comparisons")
  void sitnaMunicipalities() {
    Element or = root("CMUNICIPIO=31001 OR CMUNICIPIO=31002", FES);
    assertThat(ParameterValues.localName(or)).isEqualTo("Or");
    assertThat(children(or)).containsExactly("PropertyIsEqualTo", "PropertyIsEqualTo");
    Element first = childElements(or).get(0);
    assertThat(text(first, "ValueReference")).isEqualTo("CMUNICIPIO");
    assertThat(text(first, "Literal")).isEqualTo("31001");
  }

  @Test
  @DisplayName("Filter 1.1 names the property with PropertyName")
  void filter11() {
    Element equal = root("sitmun:MUN_INE = '08019'", OGC);
    assertThat(ParameterValues.localName(equal)).isEqualTo("PropertyIsEqualTo");
    assertThat(text(equal, "PropertyName")).isEqualTo("sitmun:MUN_INE");
    assertThat(text(equal, "Literal")).isEqualTo("08019");
  }

  @Test
  @DisplayName("Each comparison operator maps to its FES element")
  void comparisons() {
    assertThat(ParameterValues.localName(root("a <> 1", FES))).isEqualTo("PropertyIsNotEqualTo");
    assertThat(ParameterValues.localName(root("a < 1", FES))).isEqualTo("PropertyIsLessThan");
    assertThat(ParameterValues.localName(root("a > 1", FES))).isEqualTo("PropertyIsGreaterThan");
    assertThat(ParameterValues.localName(root("a <= 1", FES)))
        .isEqualTo("PropertyIsLessThanOrEqualTo");
    assertThat(ParameterValues.localName(root("a >= -1.5", FES)))
        .isEqualTo("PropertyIsGreaterThanOrEqualTo");
  }

  @Test
  @DisplayName("AND binds tighter than OR, and NOT and parentheses nest")
  void precedence() {
    Element or = root("a = 1 OR b = 2 AND NOT (c = 3 OR c = 4)", FES);
    assertThat(children(or)).containsExactly("PropertyIsEqualTo", "And");
    Element and = childElements(or).get(1);
    assertThat(children(and)).containsExactly("PropertyIsEqualTo", "Not");
  }

  @Test
  @DisplayName("LIKE keeps CQL's wildcards; NOT LIKE wraps it in Not")
  void like() {
    Element like = root("name LIKE 'New%'", FES);
    assertThat(ParameterValues.localName(like)).isEqualTo("PropertyIsLike");
    assertThat(like.getAttribute("wildCard")).isEqualTo("%");
    assertThat(like.getAttribute("singleChar")).isEqualTo("_");
    assertThat(text(like, "Literal")).isEqualTo("New%");
    assertThat(children(root("name NOT LIKE 'New%'", FES))).containsExactly("PropertyIsLike");
  }

  @Test
  @DisplayName("IN is an Or of equalities, or one equality alone")
  void in() {
    assertThat(children(root("code IN ('1', '2', 3)", FES)))
        .containsExactly("PropertyIsEqualTo", "PropertyIsEqualTo", "PropertyIsEqualTo");
    assertThat(ParameterValues.localName(root("code IN ('1')", FES)))
        .isEqualTo("PropertyIsEqualTo");
    assertThat(ParameterValues.localName(root("code NOT IN ('1')", FES))).isEqualTo("Not");
  }

  @Test
  @DisplayName("BETWEEN and IS [NOT] NULL")
  void betweenAndNull() {
    Element between = root("pop BETWEEN 10 AND 20", FES);
    assertThat(children(between))
        .containsExactly("ValueReference", "LowerBoundary", "UpperBoundary");
    assertThat(ParameterValues.localName(root("a IS NULL", FES))).isEqualTo("PropertyIsNull");
    assertThat(ParameterValues.localName(root("a IS NOT NULL", FES))).isEqualTo("Not");
  }

  @Test
  @DisplayName("BBOX and INTERSECTS become spatial operators with GML")
  void spatial() {
    Element bbox = root("BBOX(the_geom, 1, 2, 3, 4, 'EPSG:25831')", FES);
    assertThat(ParameterValues.localName(bbox)).isEqualTo("BBOX");
    assertThat(children(bbox)).containsExactly("ValueReference", "Envelope");
    Element envelope = childElements(bbox).get(1);
    assertThat(envelope.getAttribute("srsName")).isEqualTo("EPSG:25831");
    assertThat(text(envelope, "lowerCorner")).isEqualTo("1 2");
    assertThat(text(envelope, "upperCorner")).isEqualTo("3 4");

    Element point = root("INTERSECTS(the_geom, POINT (1 2))", FES);
    assertThat(children(point)).containsExactly("ValueReference", "Point");
    Element polygon = root("INTERSECTS(the_geom, POLYGON ((0 0, 1 0, 1 1, 0 0)))", FES);
    assertThat(children(polygon)).containsExactly("ValueReference", "Polygon");
  }

  @Test
  @DisplayName("Quotes in a literal are unescaped and XML in it stays text")
  void literalText() {
    Element equal = root("name = 'O''Brien <x/> &amp;'", FES);
    assertThat(text(equal, "Literal")).isEqualTo("O'Brien <x/> &amp;");
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "querySingle('roads', 'geom', 'id=1') = 1",
        "strToUpperCase(name) = 'A'",
        "a = strToUpperCase(name)",
        "env('x') = 1",
        "a = a",
        "a = b",
        "1 = 1",
        "'x' = 'x'",
        "INCLUDE",
        "EXCLUDE",
        "IN ('f.1')",
        "EXISTS(a)",
        "a = 1 + 1",
        "a AFTER 2020-01-01T00:00:00Z",
        "a/b = 1",
        "a = 1;",
        "a = 1 OR",
        "(a = 1",
        "a = 'x",
        "",
        "   ",
        "a =",
        "DWITHIN(the_geom, POINT (1 2), 10, meters)",
        "INTERSECTS(the_geom, querySingle('x','y','z'))",
        "INTERSECTS(the_geom, GEOMETRYCOLLECTION (POINT (1 2)))"
      })
  @DisplayName("Anything outside the subset is refused")
  void refused(String cql) {
    refusal(cql);
  }

  @Test
  @DisplayName("Size, depth, list and vertex limits refuse")
  void limits() {
    refusal("a = '" + "x".repeat(CqlFilter.MAX_LENGTH) + "'");
    refusal("(".repeat(CqlFilter.MAX_DEPTH + 1) + "a = 1" + ")".repeat(CqlFilter.MAX_DEPTH + 1));
    refusal(
        "a IN ("
            + String.join(", ", java.util.Collections.nCopies(CqlFilter.MAX_LIST + 1, "1"))
            + ")");
    refusal(
        "INTERSECTS(g, LINESTRING ("
            + String.join(", ", java.util.Collections.nCopies(CqlFilter.MAX_VERTICES + 1, "1 2"))
            + "))");
  }

  @Test
  @DisplayName("Keywords are case-insensitive, and a keyword is no property name")
  void keywords() {
    assertThat(ParameterValues.localName(root("a = 1 or b = 2", FES))).isEqualTo("Or");
    refusal("AND = 1");
    refusal("not = 1");
  }
}
