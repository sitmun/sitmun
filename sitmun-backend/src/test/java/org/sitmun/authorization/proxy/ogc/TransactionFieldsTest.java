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
          new Field("code", true, true, false, null, false),
          new Field("place", false, false, false, null, false),
          new Field("owner", false, false, false, "alice", false),
          new Field("stamp", false, false, false, "2026-12-10T10:00:00", true),
          new Field("geom", false, false, true, null, false));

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
  @DisplayName("an insert gets the defaults in layer order and loses empty read-only fields")
  void insertWritesDefaults() {
    String body =
        TransactionFields.apply(
                insert(
                    "<app:point><app:code>A</app:code><app:place/><app:geom><gml:Point"
                        + " xmlns:gml=\"http://www.opengis.net/gml/3.2\"/></app:geom></app:point>"),
                NS,
                FIELDS)
            .orElseThrow();
    assertThat(body)
        .contains("<app:code>A</app:code><app:owner>alice</app:owner>")
        .contains("<app:stamp>2026-12-10T10:00:00</app:stamp><app:geom>")
        .doesNotContain("app:place");
  }

  @Test
  @DisplayName("an insert loses the values of read-only and proxy-filled fields")
  void insertDropsLockedValues() {
    String body =
        TransactionFields.apply(
                insert(
                    "<app:point><app:code>A</app:code><app:place>x</app:place>"
                        + "<app:owner>me</app:owner></app:point>"),
                NS,
                FIELDS)
            .orElseThrow();
    assertThat(body)
        .contains("<app:code>A</app:code><app:owner>alice</app:owner>")
        .doesNotContain("app:place")
        .doesNotContain(">me<");
  }

  @Test
  @DisplayName("an insert is refused when it misses a required field or names an unknown field")
  void insertRefusals() {
    assertThat(TransactionFields.apply(insert("<app:point><app:place/></app:point>"), NS, FIELDS))
        .isEmpty();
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
  @DisplayName("an update of an editable field passes and gets the create-and-update defaults")
  void updatePasses() {
    String body = TransactionFields.apply(update("app:code", "B"), NS, FIELDS).orElseThrow();
    assertThat(body).contains("app:code").contains("app:stamp").doesNotContain("app:owner");
    assertThat(body.indexOf("app:stamp")).isLessThan(body.indexOf("Filter"));
  }

  @Test
  @DisplayName("an update names properties without a prefix, as OpenLayers writes them")
  void updateWithUnprefixedNames() {
    String body =
        TransactionFields.apply(openLayersUpdate("<Name>code</Name>"), NS, FIELDS).orElseThrow();
    assertThat(body)
        .contains("<Name>code</Name><Value>B</Value>")
        .contains("<Name>feature:stamp</Name>");
    assertThat(body.indexOf("feature:stamp")).isLessThan(body.indexOf("<Filter"));
  }

  @Test
  @DisplayName("an update loses read-only and proxy-filled properties and keeps the others")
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
  @DisplayName("an update is refused for a read-only, defaulted, emptied or unresolved field")
  void updateRefusals() {
    assertThat(TransactionFields.apply(update("app:place", "x"), NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(update("app:owner", "x"), NS, FIELDS)).isEmpty();
    assertThat(TransactionFields.apply(update("app:code", ""), NS, FIELDS)).isEmpty();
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
}
