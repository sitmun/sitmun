package org.sitmun.authorization.proxy.ogc;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.ogc.TransactionFields.Field;

@DisplayName("Transaction field settings")
class TransactionFieldsTest {

  private static final String NS = "http://e2e.sitmun/wfs";
  private static final String WFS =
      "xmlns:wfs=\"http://www.opengis.net/wfs/2.0\" xmlns:fes=\"http://www.opengis.net/fes/2.0\"";
  private static final List<Field> FIELDS =
      List.of(
          new Field("code", true, false),
          new Field("place", false, false),
          new Field("owner", false, false),
          new Field("geom", false, true));

  private static String insert(String feature) {
    return "<wfs:Transaction service=\"WFS\" version=\"2.0.0\" "
        + WFS
        + " xmlns:app=\""
        + NS
        + "\"><wfs:Insert>"
        + feature
        + "</wfs:Insert></wfs:Transaction>";
  }

  private static String update(String reference, String value) {
    return "<wfs:Transaction service=\"WFS\" version=\"2.0.0\" "
        + WFS
        + " xmlns:app=\""
        + NS
        + "\"><wfs:Update typeName=\"app:point\"><wfs:Property><wfs:ValueReference>"
        + reference
        + "</wfs:ValueReference><wfs:Value>"
        + value
        + "</wfs:Value></wfs:Property><fes:Filter><fes:ResourceId rid=\"point.1\"/></fes:Filter>"
        + "</wfs:Update></wfs:Transaction>";
  }

  /**
   * A WFS 1.1 Update as OpenLayers writes it: unprefixed property names, WFS as default namespace.
   */
  private static String openLayersUpdate(String properties) {
    return "<Transaction xmlns=\"http://www.opengis.net/wfs\" service=\"WFS\" version=\"1.1.0\">"
        + "<Update typeName=\"feature:point\" xmlns:feature=\""
        + NS
        + "\"><Property>"
        + properties
        + "<Value>B</Value></Property><Filter xmlns=\"http://www.opengis.net/ogc\">"
        + "<FeatureId fid=\"point.1\"/></Filter></Update></Transaction>";
  }

  @Test
  @DisplayName("an insert keeps editable values and the geometry and loses the others")
  void insertDropsLockedValues() {
    String body =
        TransactionFields.apply(
                insert(
                    "<app:point><app:code>A</app:code><app:place>x</app:place>"
                        + "<app:owner>me</app:owner><app:geom><gml:Point"
                        + " xmlns:gml=\"http://www.opengis.net/gml/3.2\"/></app:geom></app:point>"),
                NS,
                FIELDS)
            .orElseThrow();
    assertThat(body)
        .contains("<app:code>A</app:code><app:geom>")
        .doesNotContain("app:place")
        .doesNotContain("app:owner")
        .doesNotContain(">me<");
  }

  @Test
  @DisplayName("no field is required: an insert without an editable value passes")
  void insertWithoutValues() {
    String body =
        TransactionFields.apply(insert("<app:point><app:place/></app:point>"), NS, FIELDS)
            .orElseThrow();
    assertThat(body).doesNotContain("app:place").doesNotContain("app:code");
  }

  @Test
  @DisplayName("an insert is refused when it names an unknown field or another namespace")
  void insertRefusals() {
    assertThat(
            TransactionFields.apply(
                insert("<app:point><app:code>A</app:code><app:other>x</app:other></app:point>"),
                NS,
                FIELDS))
        .isEmpty();
    assertThat(TransactionFields.apply(insert("<app:point><code>A</code></app:point>"), NS, FIELDS))
        .isEmpty();
    assertThat(
            TransactionFields.apply(
                insert("<point xmlns=\"urn:other\"><code>A</code></point>"), NS, FIELDS))
        .isEmpty();
  }

  @Test
  @DisplayName("an update of an editable field passes unchanged, emptied or not")
  void updatePasses() {
    String body = TransactionFields.apply(update("app:code", "B"), NS, FIELDS).orElseThrow();
    assertThat(body)
        .contains("<wfs:ValueReference>app:code</wfs:ValueReference><wfs:Value>B</wfs:Value>")
        .doesNotContain("app:owner")
        .doesNotContain("app:place");
    assertThat(TransactionFields.apply(update("app:code", ""), NS, FIELDS)).isPresent();
  }

  @Test
  @DisplayName("an update names properties without a prefix, as OpenLayers writes them")
  void updateWithUnprefixedNames() {
    String body =
        TransactionFields.apply(openLayersUpdate("<Name>code</Name>"), NS, FIELDS).orElseThrow();
    assertThat(body).contains("<Name>code</Name><Value>B</Value>").doesNotContain("<Name>feature:");
  }

  @Test
  @DisplayName("an update loses read-only and hidden properties and keeps the others")
  void updateDropsLockedProperties() {
    String body =
        TransactionFields.apply(
                openLayersUpdate(
                    "<Name>geom</Name><Value>G</Value></Property><Property><Name>code</Name><Value>B</Value>"
                        + "</Property><Property><Name>place</Name><Value>x</Value></Property>"
                        + "<Property><Name>owner</Name>"),
                NS,
                FIELDS)
            .orElseThrow();
    assertThat(body)
        .contains("<Name>geom</Name>")
        .contains("<Name>code</Name>")
        .doesNotContain("<Name>place</Name>")
        .doesNotContain("<Name>owner</Name>");
  }

  @Test
  @DisplayName("an update is refused for a read-only, hidden or unresolved field")
  void updateRefusals() {
    assertThat(TransactionFields.apply(update("app:place", "x"), NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(update("app:owner", "x"), NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(update("app:code/app:part", "x"), NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(update("other:code", "x"), NS, FIELDS)).isEmpty();
  }

  @Test
  @DisplayName("a delete passes; a document type declaration or an unknown namespace is refused")
  void deleteAndHostileBodies() {
    String delete =
        "<wfs:Transaction service=\"WFS\" version=\"2.0.0\" "
            + WFS
            + "><wfs:Delete typeName=\"point\"><fes:Filter><fes:ResourceId rid=\"point.1\"/>"
            + "</fes:Filter></wfs:Delete></wfs:Transaction>";
    assertThat(TransactionFields.apply(delete, NS, FIELDS)).isPresent();
    assertThat(
            TransactionFields.apply(
                "<!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]>" + delete, NS, FIELDS))
        .isEmpty();
    assertThat(
            TransactionFields.apply(
                insert("<app:point><app:code>A</app:code></app:point>"), null, FIELDS))
        .isEmpty();
  }

  @Test
  @DisplayName("an update or delete must pick its features by id")
  void filtersById() {
    String byValue =
        "<fes:Filter><fes:PropertyIsEqualTo><fes:ValueReference>place</fes:ValueReference>"
            + "<fes:Literal>x</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";
    String delete =
        "<wfs:Transaction service=\"WFS\" version=\"2.0.0\" "
            + WFS
            + "><wfs:Delete typeName=\"point\">"
            + byValue
            + "</wfs:Delete></wfs:Transaction>";
    assertThat(TransactionFields.apply(delete, NS, FIELDS)).isEmpty();
    assertThat(
            TransactionFields.apply(
                update("app:code", "x")
                    .replace("<fes:ResourceId rid=\"point.1\"/>", "")
                    .replace("<fes:Filter></fes:Filter>", byValue),
                NS,
                FIELDS))
        .isEmpty();
    assertThat(
            TransactionFields.apply(
                update("app:code", "x")
                    .replace("<fes:Filter><fes:ResourceId rid=\"point.1\"/></fes:Filter>", ""),
                NS,
                FIELDS))
        .isEmpty();
  }

  @Test
  @DisplayName("an update property that names a second field is refused")
  void secondReference() {
    String twoNames =
        update("code", "x")
            .replace(
                "<wfs:ValueReference>code</wfs:ValueReference>",
                "<wfs:ValueReference>code</wfs:ValueReference><wfs:ValueReference>owner</wfs:ValueReference>");
    String nameThenReference =
        openLayersUpdate("<Name>code</Name><ValueReference>owner</ValueReference>");
    String twoOpenLayersNames = openLayersUpdate("<Name>code</Name><Name>owner</Name>");

    assertThat(TransactionFields.apply(twoNames, NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(nameThenReference, NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(twoOpenLayersNames, NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(openLayersUpdate("<Name>code</Name>"), NS, FIELDS))
        .isPresent();
  }
}
