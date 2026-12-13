package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/** A declared list term in a NARROW FILTER row, expanded per item. */
class FilterListTest {

  private static final String FES = "http://www.opengis.net/fes/2.0";
  private static final String TERM =
      "<fes:PropertyIsEqualTo><fes:ValueReference>sitmun:MUN_INE</fes:ValueReference>"
          + "<fes:Literal>#{MUN_INES}</fes:Literal></fes:PropertyIsEqualTo>";
  private static final String ROW =
      "<fes:Filter xmlns:fes=\""
          + FES
          + "\" xmlns:sitmun=\"http://sitmun.org\">"
          + TERM
          + "</fes:Filter>";
  private static final Map<String, String> LISTS = Map.of("MUN_INES", ",");

  private static Function<String, String> values(String value) {
    return name -> value;
  }

  private static Element root(String xml) {
    return ParameterValues.xml(xml).map(Document::getDocumentElement).orElseThrow();
  }

  private static List<Element> children(Node parent) {
    java.util.ArrayList<Element> out = new java.util.ArrayList<>();
    for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
      if (n instanceof Element e) out.add(e);
    }
    return out;
  }

  private static String expanded(String row, String value) {
    FilterList.Expanded result = FilterList.expand(row, LISTS, values(value));
    assertThat(result.refusal()).isNull();
    return result.xml();
  }

  @Test
  @DisplayName("Declared: the whole Literal of a PropertyIsEqualTo, in FES 2.0 and Filter 1.1")
  void declared() {
    assertThat(FilterList.misplaced(ROW)).isNull();
    assertThat(FilterList.variables(ROW)).containsExactly("MUN_INES");
    String ogc =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>MUN_INE</ogc:PropertyName><ogc:Literal>#{MUN_INES}</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";
    assertThat(FilterList.misplaced(ogc)).isNull();
    assertThat(FilterList.variables(ogc)).containsExactly("MUN_INES");
  }

  @Test
  @DisplayName(
      "Misplaced: in a LIKE, inside a longer literal, in an attribute, or an unbound prefix")
  void misplaced() {
    assertThat(FilterList.misplaced(ROW.replace("PropertyIsEqualTo", "PropertyIsLike")))
        .isNotNull();
    assertThat(FilterList.misplaced(ROW.replace(">#{MUN_INES}<", ">08#{MUN_INES}<"))).isNotNull();
    assertThat(
            FilterList.misplaced(
                ROW.replace(
                    "<fes:PropertyIsEqualTo>", "<fes:PropertyIsEqualTo matchCase=\"#{X}\">")))
        .isNotNull();
    assertThat(FilterList.misplaced(ROW.replace(" xmlns:sitmun=\"http://sitmun.org\"", "")))
        .contains("sitmun");
    assertThat(
            FilterList.misplaced(ROW.replace("<fes:ValueReference>", "<fes:ValueReference>#{X}")))
        .isNotNull();
  }

  @Test
  @DisplayName("One item: the term stays one PropertyIsEqualTo, the prefix kept")
  void one() {
    Element filter = root(expanded(ROW, "08019"));
    Element equal = children(filter).get(0);
    assertThat(equal.getLocalName()).isEqualTo("PropertyIsEqualTo");
    assertThat(children(equal).get(0).getTextContent()).isEqualTo("sitmun:MUN_INE");
    assertThat(children(equal).get(1).getTextContent()).isEqualTo("08019");
    assertThat(filter.lookupNamespaceURI("sitmun")).isEqualTo("http://sitmun.org");
  }

  @Test
  @DisplayName("Several items: an Or of equalities; blanks dropped and values trimmed")
  void several() {
    Element or = children(root(expanded(ROW, "08019, 08020,,  ,08021"))).get(0);
    assertThat(or.getLocalName()).isEqualTo("Or");
    assertThat(children(or))
        .extracting(e -> children(e).get(1).getTextContent())
        .containsExactly("08019", "08020", "08021");
  }

  @Test
  @DisplayName("An empty list matches nothing: the clause stays, as p IS NULL AND NOT p IS NULL")
  void empty() {
    for (String value : new String[] {"", " , ", null}) {
      Element and = children(root(expanded(ROW, value))).get(0);
      assertThat(and.getLocalName()).isEqualTo("And");
      assertThat(children(and))
          .extracting(Element::getLocalName)
          .containsExactly("PropertyIsNull", "Not");
    }
  }

  @Test
  @DisplayName("An XML special character in a value is written as text, never as markup")
  void escaped() {
    String xml = expanded(ROW, "a<b&c\"</fes:Literal>");
    assertThat(children(children(root(xml)).get(0)).get(1).getTextContent())
        .isEqualTo("a<b&c\"</fes:Literal>");
  }

  @Test
  @DisplayName("The term is expanded where it stands: inside an And joined to a client filter")
  void joined() {
    String joined =
        "<fes:Filter xmlns:fes=\""
            + FES
            + "\" xmlns:sitmun=\"http://sitmun.org\"><fes:And>"
            + TERM
            + "<fes:PropertyIsLike wildCard=\"*\" singleChar=\".\" escapeChar=\"!\">"
            + "<fes:ValueReference>name</fes:ValueReference><fes:Literal>N*</fes:Literal>"
            + "</fes:PropertyIsLike></fes:And></fes:Filter>";
    Element and = children(root(expanded(joined, "1,2"))).get(0);
    assertThat(children(and))
        .extracting(Element::getLocalName)
        .containsExactly("Or", "PropertyIsLike");
  }

  @Test
  @DisplayName("A term inside a WFS body is expanded, the rest of the body kept")
  void body() {
    String body =
        "<wfs:GetFeature xmlns:wfs=\"http://www.opengis.net/wfs/2.0\" service=\"WFS\""
            + " version=\"2.0.0\"><wfs:Query typeNames=\"t\">"
            + ROW
            + "</wfs:Query></wfs:GetFeature>";
    String xml = expanded(body, "1,2");
    assertThat(xml).contains("wfs:Query").doesNotContain("#{");
    Element filter = children(children(root(xml)).get(0)).get(0);
    assertThat(children(filter).get(0).getLocalName()).isEqualTo("Or");
  }

  @Test
  @DisplayName("Refused: a variable not declared as a list, and a list over the item limit")
  void refused() {
    assertThat(FilterList.expand(ROW, Map.of(), values("1")).refusal()).contains("MUN_INES");
    String many = String.join(",", java.util.Collections.nCopies(FilterList.MAX_ITEMS + 1, "1"));
    assertThat(FilterList.expand(ROW, LISTS, values(many)).refusal())
        .contains(String.valueOf(FilterList.MAX_ITEMS));
    assertThat(FilterList.expand(ROW, Map.of("MUN_INES", ";"), values("1;2")).xml())
        .contains("<fes:Or>");
  }

  @Test
  @DisplayName("Text with no declared term passes unchanged")
  void untouched() {
    String plain =
        "<fes:Filter xmlns:fes=\""
            + FES
            + "\"><fes:PropertyIsEqualTo>"
            + "<fes:ValueReference>a</fes:ValueReference><fes:Literal>1</fes:Literal>"
            + "</fes:PropertyIsEqualTo></fes:Filter>";
    assertThat(FilterList.expand(plain, LISTS, values("x")).xml()).isEqualTo(plain);
  }
}
