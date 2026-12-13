package org.sitmun.authorization.proxy.ogc;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.StringReader;
import java.util.List;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.w3c.dom.Document;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/** A layer's FES filter written into a WFS body, so a POST keeps the filter (decision 41). */
class OgcBodyFilterTest {

  private static final String WFS2 = "xmlns:wfs=\"http://www.opengis.net/wfs/2.0\"";
  private static final String FES2 = "xmlns:fes=\"http://www.opengis.net/fes/2.0\"";

  private static final String MUNI =
      "<fes:Filter "
          + FES2
          + "><fes:PropertyIsEqualTo><fes:ValueReference>muni</fes:ValueReference>"
          + "<fes:Literal>1</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";

  private static final String ZONE =
      "<fes:Filter "
          + FES2
          + "><fes:PropertyIsEqualTo><fes:ValueReference>zone</fes:ValueReference>"
          + "<fes:Literal>A</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";

  @Test
  @DisplayName("A query with no filter gets the layer filter")
  void queryWithoutFilter() {
    OgcBodyFilter.Result result =
        OgcBodyFilter.narrow(
            "<wfs:GetFeature version=\"2.0.0\" "
                + WFS2
                + "><wfs:Query typeNames=\"roads\"/></wfs:GetFeature>",
            List.of(MUNI));

    assertThat(result.refusal()).isNull();
    assertThat(
            count(
                result.body(),
                "//*[local-name()='Query']/*[local-name()='Filter']"
                    + "/*[local-name()='PropertyIsEqualTo']/*[local-name()='ValueReference'][.='muni']"))
        .isEqualTo(1);
  }

  @Test
  @DisplayName("A query's own filter is joined to the layer filter with And")
  void queryWithClientFilter() {
    String body =
        "<wfs:GetFeature version=\"2.0.0\" "
            + WFS2
            + " "
            + FES2
            + "><wfs:Query typeNames=\"roads\">"
            + "<fes:Filter><fes:PropertyIsLike wildCard=\"*\" singleChar=\".\" escapeChar=\"!\">"
            + "<fes:ValueReference>name</fes:ValueReference><fes:Literal>a*</fes:Literal>"
            + "</fes:PropertyIsLike></fes:Filter></wfs:Query></wfs:GetFeature>";

    String narrowed = OgcBodyFilter.narrow(body, List.of(MUNI)).body();

    assertThat(count(narrowed, "//*[local-name()='Query']/*[local-name()='Filter']")).isEqualTo(1);
    assertThat(
            count(
                narrowed,
                "//*[local-name()='Filter']/*[local-name()='And']"
                    + "/*[local-name()='PropertyIsLike']"))
        .isEqualTo(1);
    assertThat(
            count(
                narrowed,
                "//*[local-name()='Filter']/*[local-name()='And']"
                    + "/*[local-name()='PropertyIsEqualTo']"))
        .isEqualTo(1);
  }

  @Test
  @DisplayName("The filter goes before SortBy, where the schema puts it")
  void filterBeforeSortBy() {
    String body =
        "<wfs:GetFeature version=\"2.0.0\" "
            + WFS2
            + " "
            + FES2
            + "><wfs:Query typeNames=\"roads\">"
            + "<fes:SortBy><fes:SortProperty><fes:ValueReference>name</fes:ValueReference>"
            + "</fes:SortProperty></fes:SortBy></wfs:Query></wfs:GetFeature>";

    String narrowed = OgcBodyFilter.narrow(body, List.of(MUNI)).body();

    assertThat(
            count(
                narrowed, "//*[local-name()='Filter']/following-sibling::*[local-name()='SortBy']"))
        .isEqualTo(1);
  }

  @Test
  @DisplayName("Service and layer filters are both applied")
  void twoFilters() {
    String narrowed =
        OgcBodyFilter.narrow(
                "<wfs:GetFeature version=\"2.0.0\" "
                    + WFS2
                    + "><wfs:Query typeNames=\"roads\"/></wfs:GetFeature>",
                List.of(MUNI, ZONE))
            .body();

    assertThat(count(narrowed, "//*[local-name()='Filter']/*[local-name()='And']/*")).isEqualTo(2);
  }

  @Test
  @DisplayName("Every query of a GetPropertyValue is narrowed")
  void getPropertyValue() {
    String narrowed =
        OgcBodyFilter.narrow(
                "<wfs:GetPropertyValue version=\"2.0.0\" valueReference=\"name\" "
                    + WFS2
                    + "><wfs:Query typeNames=\"roads\"/></wfs:GetPropertyValue>",
                List.of(MUNI))
            .body();

    assertThat(count(narrowed, "//*[local-name()='Query']/*[local-name()='Filter']")).isEqualTo(1);
  }

  @Test
  @DisplayName("Update and Delete are narrowed, so a write outside the filter changes nothing")
  void updateAndDelete() {
    String body =
        "<wfs:Transaction version=\"2.0.0\" service=\"WFS\" "
            + WFS2
            + " "
            + FES2
            + ">"
            + "<wfs:Update typeName=\"roads\"><wfs:Property><wfs:ValueReference>name</wfs:ValueReference>"
            + "<wfs:Value>b</wfs:Value></wfs:Property><fes:Filter><fes:ResourceId rid=\"roads.1\"/>"
            + "</fes:Filter></wfs:Update>"
            + "<wfs:Delete typeName=\"roads\"/></wfs:Transaction>";

    String narrowed = OgcBodyFilter.narrow(body, List.of(MUNI)).body();

    assertThat(
            count(
                narrowed,
                "//*[local-name()='Update']/*[local-name()='Filter']/*[local-name()='And']"
                    + "/*[local-name()='ResourceId']"))
        .isEqualTo(1);
    assertThat(
            count(
                narrowed,
                "//*[local-name()='Delete']/*[local-name()='Filter']"
                    + "/*[local-name()='PropertyIsEqualTo']"))
        .isEqualTo(1);
  }

  @Test
  @DisplayName("Insert and Replace are refused: a new feature cannot be checked against the filter")
  void insertAndReplaceRefused() {
    for (String action : List.of("Insert", "Replace")) {
      String body =
          "<wfs:Transaction version=\"2.0.0\" service=\"WFS\" "
              + WFS2
              + "><wfs:"
              + action
              + "><roads><name>a</name></roads></wfs:"
              + action
              + "></wfs:Transaction>";

      assertThat(OgcBodyFilter.narrow(body, List.of(MUNI)).refusal())
          .isEqualTo("a Transaction cannot insert or replace features on a filtered layer");
    }
  }

  @Test
  @DisplayName("A Filter 1.1 row is not written into a WFS 2.0 body")
  void versionMismatchRefused() {
    String ogc =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";

    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:GetFeature version=\"2.0.0\" "
                        + WFS2
                        + "><wfs:Query typeNames=\"roads\"/></wfs:GetFeature>",
                    List.of(ogc))
                .refusal())
        .isEqualTo("the FILTER row is not written for this request's WFS version");
  }

  @Test
  @DisplayName("A Filter 1.1 row is written into a WFS 1.1.0 body")
  void wfs11() {
    String ogc =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";

    String narrowed =
        OgcBodyFilter.narrow(
                "<wfs:GetFeature version=\"1.1.0\" xmlns:wfs=\"http://www.opengis.net/wfs\">"
                    + "<wfs:Query typeName=\"roads\"/></wfs:GetFeature>",
                List.of(ogc))
            .body();

    assertThat(
            count(
                narrowed,
                "//*[local-name()='Query']/*[local-name()='Filter']"
                    + "/*[local-name()='PropertyIsEqualTo']"))
        .isEqualTo(1);
  }

  @Test
  @DisplayName("A FILTER row in list form is refused: it names no single filter for a body")
  void listFormRefused() {
    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:GetFeature version=\"2.0.0\" "
                        + WFS2
                        + "><wfs:Query typeNames=\"roads\"/></wfs:GetFeature>",
                    List.of("(" + MUNI + ")(" + ZONE + ")"))
                .refusal())
        .isEqualTo("the FILTER row is not written for this request's WFS version");
  }

  private static int count(String xml, String xpath) {
    try {
      var factory = DocumentBuilderFactory.newInstance();
      factory.setNamespaceAware(true);
      Document document =
          factory.newDocumentBuilder().parse(new InputSource(new StringReader(xml)));
      return ((NodeList)
              XPathFactory.newInstance()
                  .newXPath()
                  .evaluate(xpath, document, XPathConstants.NODESET))
          .getLength();
    } catch (Exception e) {
      throw new AssertionError(xml, e);
    }
  }

  @Test
  @DisplayName(
      "A body element outside the root's WFS namespace, or one that cannot be narrowed, is"
          + " refused, so it never reaches the server without the layer filter")
  void foreignOrUnnarrowedElement() {
    String wfs11 = "xmlns:wfs=\"http://www.opengis.net/wfs\"";
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";
    // GeoServer 2.27.2 answered an unqualified Query inside a 1.1.0 root with every feature.
    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:GetFeature version=\"1.1.0\" "
                        + wfs11
                        + "><Query typeName=\"roads\"/></wfs:GetFeature>",
                    List.of(ogcRow))
                .refusal())
        .isEqualTo(OgcBodyFilter.UNNARROWED);
    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:GetFeature version=\"1.1.0\" "
                        + wfs11
                        + "><wfs2:Query xmlns:wfs2=\"http://www.opengis.net/wfs/2.0\""
                        + " typeNames=\"roads\"/></wfs:GetFeature>",
                    List.of(ogcRow))
                .refusal())
        .isEqualTo(OgcBodyFilter.UNNARROWED);
    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:Transaction version=\"1.1.0\" service=\"WFS\" "
                        + wfs11
                        + "><Insert><roads><muni>2</muni></roads></Insert></wfs:Transaction>",
                    List.of(ogcRow))
                .refusal())
        .isEqualTo(OgcBodyFilter.UNNARROWED);
    assertThat(
            OgcBodyFilter.narrow(
                    "<wfs:GetFeature version=\"2.0.0\" "
                        + WFS2
                        + "><wfs:StoredQuery id=\"urn:ogc:def:query:OGC-WFS::GetFeatureById\"/>"
                        + "</wfs:GetFeature>",
                    List.of(MUNI))
                .refusal())
        .isEqualTo(OgcBodyFilter.UNNARROWED);
  }

  @Test
  @DisplayName("A query or delete with a second Filter is refused: GeoServer 2.0 reads the last")
  void secondFilter() {
    String twoFilters =
        "<wfs:GetFeature version=\"2.0.0\" "
            + WFS2
            + " "
            + FES2
            + "><wfs:Query typeNames=\"roads\">"
            + ZONE.replace(" " + FES2, "")
            + ZONE.replace(" " + FES2, "")
            + "</wfs:Query></wfs:GetFeature>";
    assertThat(OgcBodyFilter.narrow(twoFilters, List.of(MUNI)).refusal())
        .isEqualTo(OgcBodyFilter.SECOND_FILTER);
    String delete =
        "<wfs:Transaction version=\"2.0.0\" service=\"WFS\" "
            + WFS2
            + " "
            + FES2
            + "><wfs:Delete typeName=\"roads\">"
            + ZONE.replace(" " + FES2, "")
            + ZONE.replace(" " + FES2, "")
            + "</wfs:Delete></wfs:Transaction>";
    assertThat(OgcBodyFilter.narrow(delete, List.of(MUNI)).refusal())
        .isEqualTo(OgcBodyFilter.SECOND_FILTER);
  }

  @Test
  @DisplayName("A body that spells #{ with a character reference is refused before it is narrowed")
  void bodyVariableBehindCharacterReference() {
    String body =
        "<wfs:GetFeature version=\"2.0.0\" "
            + WFS2
            + " "
            + FES2
            + "><wfs:Query typeNames=\"roads\"><fes:Filter><fes:PropertyIsEqualTo>"
            + "<fes:ValueReference>owner</fes:ValueReference><fes:Literal>&#35;{MUN_INES}"
            + "</fes:Literal></fes:PropertyIsEqualTo></fes:Filter></wfs:Query></wfs:GetFeature>";
    assertThat(OgcBodyFilter.narrow(body, List.of(MUNI)).refusal())
        .isEqualTo("system variables are refused in the request body");
  }

  @Test
  @DisplayName("A WFS 1.0.0 body beside a filter row is refused: 1.0.0 reads Filter 1.0")
  void wfs100Body() {
    // GeoServer 2.27.2 read a negated matchCase="false" row through Filter 1.0 under KVP
    // VERSION=1.0.0 and returned the feature it excludes; a 1.0.0 body failed to parse.
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";
    String wfs1 = "xmlns:wfs=\"http://www.opengis.net/wfs\"";
    for (String root :
        List.of(
            "<wfs:GetFeature version=\"1.0.0\" "
                + wfs1
                + "><wfs:Query typeName=\"roads\"/></wfs:GetFeature>",
            "<wfs:Transaction version=\"1.0.0\" service=\"WFS\" "
                + wfs1
                + "><wfs:Delete typeName=\"roads\"/></wfs:Transaction>")) {
      assertThat(OgcBodyFilter.narrow(root, List.of(ogcRow)).refusal())
          .isEqualTo("a FILTER row is refused with WFS 1.0.0");
    }
    for (String version : List.of(" version=\"1.1.0\"", "")) {
      assertThat(
              OgcBodyFilter.narrow(
                      "<wfs:GetFeature"
                          + version
                          + " "
                          + wfs1
                          + "><wfs:Query typeName=\"roads\"/></wfs:GetFeature>",
                      List.of(ogcRow))
                  .refusal())
          .isNull();
    }
  }
}
