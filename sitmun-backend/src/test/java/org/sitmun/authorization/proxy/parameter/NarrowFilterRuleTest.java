package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/**
 * A NARROW FILTER row is joined to the client's KVP FILTER with And; a FIXED FILTER row is sent as
 * stored and refuses a client FILTER.
 */
class NarrowFilterRuleTest {

  private static final String FES = "http://www.opengis.net/fes/2.0";

  private static final String ROW =
      "<Filter xmlns=\""
          + FES
          + "\" xmlns:t=\"http://www.openplans.org/topp\"><PropertyIsEqualTo>"
          + "<ValueReference>t:muni</ValueReference><Literal>1</Literal></PropertyIsEqualTo></Filter>";

  private static final String CLIENT =
      "<fes:Filter xmlns:fes=\""
          + FES
          + "\"><fes:PropertyIsLike wildCard=\"*\" singleChar=\".\" escapeChar=\"!\">"
          + "<fes:ValueReference>name</fes:ValueReference><fes:Literal>N*</fes:Literal>"
          + "</fes:PropertyIsLike></fes:Filter>";

  private static final String OGC_CLIENT =
      "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
          + "<ogc:PropertyName>name</ogc:PropertyName><ogc:Literal>x</ogc:Literal>"
          + "</ogc:PropertyIsEqualTo></ogc:Filter>";

  private static final Set<RuleOperation> WFS_READS =
      EnumSet.of(RuleOperation.GET_FEATURE, RuleOperation.GET_PROPERTY_VALUE);

  private static ParameterRule filterRow(Control control, String value) {
    return new ParameterRule("FILTER", control, WFS_READS, value, Constraint.ANY, Use.REQUEST);
  }

  private static Outcome resolve(
      RuleOperation operation, List<ParameterRule> layer, String... pairs) {
    List<QueryPair> client = new java.util.ArrayList<>(List.of(new QueryPair("TYPENAMES", "a")));
    for (int i = 0; i < pairs.length; i += 2) {
      client.add(new QueryPair(pairs[i], pairs[i + 1]));
    }
    return ParameterResolver.resolve(
        ServiceType.WFS_STORED, operation, client, Set.of("a"), List.of(), layer);
  }

  private static String upstreamFilter(Outcome outcome) {
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    Map<String, String> upstream = ((Outcome.Forward) outcome).upstream();
    return upstream.get("FILTER");
  }

  @Test
  @DisplayName("NARROW: the client FILTER goes upstream joined to the row with And")
  void narrowJoins() {
    String sent =
        upstreamFilter(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "FILTER",
                CLIENT));

    assertThat(sent).contains("And>").contains("t:muni").contains("PropertyIsLike");
    assertThat(sent).contains("xmlns:t=\"http://www.openplans.org/topp\"");
    assertThat(ParameterValues.filters(sent)).hasValueSatisfying(l -> assertThat(l).hasSize(1));
  }

  @Test
  @DisplayName("NARROW: GetPropertyValue is joined the same way")
  void narrowGetPropertyValue() {
    assertThat(
            upstreamFilter(
                resolve(
                    RuleOperation.GET_PROPERTY_VALUE,
                    List.of(filterRow(Control.NARROW, ROW)),
                    "FILTER",
                    CLIENT)))
        .contains("And>")
        .contains("PropertyIsLike");
  }

  @Test
  @DisplayName("NARROW: with no client FILTER the row goes alone")
  void narrowAlone() {
    assertThat(
            upstreamFilter(
                resolve(RuleOperation.GET_FEATURE, List.of(filterRow(Control.NARROW, ROW)))))
        .isEqualTo(ROW);
  }

  @Test
  @DisplayName("NARROW: a service row and a layer row are both joined")
  void narrowServiceAndLayer() {
    String other = ROW.replace("<Literal>1</Literal>", "<Literal>2</Literal>");
    Outcome outcome =
        ParameterResolver.resolve(
            ServiceType.WFS_STORED,
            RuleOperation.GET_FEATURE,
            List.of(new QueryPair("TYPENAMES", "a"), new QueryPair("FILTER", CLIENT)),
            Set.of("a"),
            List.of(filterRow(Control.NARROW, other)),
            List.of(filterRow(Control.NARROW, ROW)));

    assertThat(upstreamFilter(outcome))
        .contains("<Literal>1</Literal>")
        .contains("<Literal>2</Literal>")
        .contains("PropertyIsLike");
  }

  @Test
  @DisplayName("NARROW: a client filter of the other filter version is refused")
  void narrowOtherVersion() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "FILTER",
                OGC_CLIENT))
        .isEqualTo(new Outcome.Refuse("FILTER is not written in the FILTER row's version: " + FES));
  }

  @Test
  @DisplayName("NARROW: a client filter list is refused")
  void narrowList() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "FILTER",
                "(" + CLIENT + ")(" + CLIENT + ")"))
        .isEqualTo(new Outcome.Refuse("a FILTER list cannot be joined to the FILTER row"));
  }

  @Test
  @DisplayName("NARROW: a client filter calling a layer function is still refused")
  void narrowLayerFunction() {
    String query =
        "<Filter xmlns=\""
            + FES
            + "\"><PropertyIsEqualTo><Function name=\"querySingle\"><Literal>x</Literal>"
            + "</Function><Literal>1</Literal></PropertyIsEqualTo></Filter>";

    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "FILTER",
                query))
        .isEqualTo(new Outcome.Refuse("FILTER calls a function that reads outside the grant"));
  }

  @Test
  @DisplayName("NARROW: another client filter key beside the row is refused")
  void narrowOtherFilterKey() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "CQL_FILTER",
                "1=1"))
        .isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName("NARROW: a stored row that no longer validates closes its key")
  void invalidNarrowFailsClosed() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, "muni=1")),
                "FILTER",
                CLIENT))
        .isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName("FIXED: a client FILTER beside a FIXED FILTER row is refused")
  void fixedRefusesClientFilter() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.FIXED, ROW)),
                "FILTER",
                CLIENT))
        .isEqualTo(new Outcome.Refuse("a client FILTER is refused beside a FIXED FILTER row"));
  }

  @Test
  @DisplayName("FIXED: with no client FILTER the row goes as stored")
  void fixedAlone() {
    assertThat(
            upstreamFilter(
                resolve(RuleOperation.GET_FEATURE, List.of(filterRow(Control.FIXED, ROW)))))
        .isEqualTo(ROW);
  }

  @Test
  @DisplayName("Admin: NARROW applies to FILTER, ENV and VIEWPARAMS rows only")
  void narrowOnlyOnFilter() {
    ParameterRule cql =
        new ParameterRule(
            "CQL_FILTER", Control.NARROW, WFS_READS, "muni=1", Constraint.ANY, Use.REQUEST);

    assertThat(RuleValidation.validate(cql, ServiceType.WFS_STORED))
        .isEqualTo("CQL_FILTER: NARROW applies to FILTER, ENV and VIEWPARAMS rows only");
  }

  @Test
  @DisplayName("Admin: a NARROW row holds one XML Filter")
  void narrowNeedsOneFilter() {
    assertThat(RuleValidation.validate(filterRow(Control.NARROW, null), ServiceType.WFS_STORED))
        .isEqualTo("FILTER needs a value");
    assertThat(RuleValidation.validate(filterRow(Control.NARROW, "muni=1"), ServiceType.WFS_STORED))
        .isEqualTo("FILTER: a NARROW row holds one XML Filter");
    assertThat(
            RuleValidation.validate(
                filterRow(Control.NARROW, "(" + ROW + ")(" + ROW + ")"), ServiceType.WFS_STORED))
        .isEqualTo("FILTER: a NARROW row holds one XML Filter");
    assertThat(RuleValidation.validate(filterRow(Control.NARROW, ROW), ServiceType.WFS_STORED))
        .isNull();
  }

  @Test
  @DisplayName("Admin: a NARROW row acts on the request")
  void narrowNotUi() {
    ParameterRule ui =
        new ParameterRule("FILTER", Control.NARROW, WFS_READS, ROW, Constraint.ANY, Use.UI);

    assertThat(RuleValidation.validate(ui, ServiceType.WFS_STORED))
        .isEqualTo("FILTER: a NARROW row acts on the request; use REQUEST or BOTH");
  }

  @Test
  @DisplayName("Admin: a NARROW FILTER row beside a FILTER row of another rule is refused")
  void narrowBesideOtherFilterRule() {
    String mixed = "a NARROW FILTER row cannot share a request with a FILTER row of another rule";

    assertThat(
            RuleValidation.validate(
                List.of(filterRow(Control.NARROW, ROW)), List.of(filterRow(Control.FIXED, ROW))))
        .isEqualTo(mixed);
    assertThat(
            RuleValidation.validate(
                List.of(filterRow(Control.NARROW, ROW)), List.of(filterRow(Control.NARROW, ROW))))
        .isNull();
  }

  @Test
  @DisplayName("CQL: a client CQL_FILTER goes upstream as an FES FILTER, never as CQL")
  void cqlTranslated() {
    Outcome outcome =
        resolve(
            RuleOperation.GET_FEATURE,
            List.of(),
            "CQL_FILTER",
            "CMUNICIPIO=31001 OR CMUNICIPIO=31002");
    String sent = upstreamFilter(outcome);
    assertThat(((Outcome.Forward) outcome).upstream()).doesNotContainKey("CQL_FILTER");
    assertThat(sent).contains("fes:Or").contains("CMUNICIPIO").contains("31002");
  }

  @Test
  @DisplayName("CQL: a translated client CQL_FILTER is joined to a NARROW row with And")
  void cqlJoinedToNarrow() {
    String sent =
        upstreamFilter(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "CQL_FILTER",
                "name LIKE 'N%'"));
    assertThat(sent).contains("And>").contains("t:muni").contains("PropertyIsLike");
  }

  @Test
  @DisplayName("CQL: a function, a self comparison and FILTER beside CQL_FILTER are refused")
  void cqlRefused() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE, List.of(), "CQL_FILTER", "querySingle('a','b','c') = 1"))
        .isInstanceOf(Outcome.Refuse.class);
    assertThat(resolve(RuleOperation.GET_FEATURE, List.of(), "CQL_FILTER", "a = a"))
        .isInstanceOf(Outcome.Refuse.class);
    assertThat(
            resolve(RuleOperation.GET_FEATURE, List.of(), "CQL_FILTER", "a = 1", "FILTER", CLIENT))
        .isEqualTo(new Outcome.Refuse("send FILTER or CQL_FILTER, not both"));
  }

  @Test
  @DisplayName(
      "CQL: beside a FIXED FILTER row, a client CQL_FILTER is refused like a client FILTER")
  void cqlBesideFixedFilter() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.FIXED, ROW)),
                "CQL_FILTER",
                "a = 1"))
        .isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName("CQL: a FIXED CQL_FILTER row still replaces the client's CQL_FILTER")
  void fixedCqlRowReplaces() {
    Outcome outcome =
        resolve(
            RuleOperation.GET_FEATURE,
            List.of(
                new ParameterRule(
                    "CQL_FILTER",
                    Control.FIXED,
                    WFS_READS,
                    "muni = 1",
                    Constraint.ANY,
                    Use.REQUEST)),
            "CQL_FILTER",
            "muni = 2");
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    assertThat(((Outcome.Forward) outcome).upstream())
        .containsEntry("CQL_FILTER", "muni = 1")
        .doesNotContainKey("FILTER");
  }

  @Test
  @DisplayName("CQL: WFS 1.1.0 gets Filter 1.1, and WFS 1.0.0 is refused")
  void cqlVersions() {
    assertThat(
            upstreamFilter(
                resolve(
                    RuleOperation.GET_FEATURE,
                    List.of(),
                    "VERSION",
                    "1.1.0",
                    "CQL_FILTER",
                    "a = 1")))
        .contains("http://www.opengis.net/ogc")
        .contains("PropertyName");
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE, List.of(), "VERSION", "1.0.0", "CQL_FILTER", "a = 1"))
        .isEqualTo(new Outcome.Refuse("CQL_FILTER needs WFS 1.1.0 or 2.0"));
  }

  @Test
  @DisplayName("CQL: a WFS 1.1.0 request beside an FES 2.0 NARROW row is refused, not sent mixed")
  void cqlVersionBesideNarrowRow() {
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "VERSION",
                "1.1.0",
                "CQL_FILTER",
                "a = 1"))
        .isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName(
      "A FES 2.0 FILTER row with a client VERSION that reads the ogc namespace is refused, NARROW"
          + " or FIXED; 2.0.0 passes")
  void rowWrittenForAnotherVersion() {
    // GeoServer 2.27.2, KVP GetFeature 1.1.0: a negated FES 2.0 row returned every feature.
    for (Control control : List.of(Control.NARROW, Control.FIXED)) {
      List<ParameterRule> rows = List.of(filterRow(control, ROW));
      assertThat(resolve(RuleOperation.GET_FEATURE, rows, "VERSION", "1.1.0"))
          .isEqualTo(
              new Outcome.Refuse("the FILTER row is not written for this request's WFS version"));
      assertThat(resolve(RuleOperation.GET_FEATURE, rows, "VERSION", "1.0.0"))
          .isEqualTo(new Outcome.Refuse("a FILTER row is refused with WFS 1.0.0"));
      assertThat(upstreamFilter(resolve(RuleOperation.GET_FEATURE, rows, "version", "2.0.0")))
          .contains("t:muni");
    }
  }

  @Test
  @DisplayName(
      "A client FILTER that spells #{ with a character reference is refused before the join"
          + " writes it out live")
  void variableBehindCharacterReference() {
    List<ParameterRule> rows = List.of(filterRow(Control.NARROW, ROW));
    for (String literal : List.of("#&#123;USER_ID}*", "&#35;{MUN_INES}", "&#x23;&#x7B;X}")) {
      assertThat(
              resolve(
                  RuleOperation.GET_FEATURE,
                  rows,
                  "FILTER",
                  CLIENT.replace(
                      "<fes:Literal>N*</fes:Literal>",
                      "<fes:Literal>" + literal + "</fes:Literal>")))
          .isEqualTo(new Outcome.Refuse("system variables are refused in client values"));
    }
    assertThat(
            resolve(
                RuleOperation.GET_FEATURE,
                rows,
                "FILTER",
                CLIENT.replace("escapeChar=\"!\"", "escapeChar=\"!\" matchCase=\"&#35;{X}\"")))
        .isEqualTo(new Outcome.Refuse("system variables are refused in client values"));
  }

  @Test
  @DisplayName(
      "With no client VERSION, a FILTER row sends the version its namespace is written for")
  void versionFollowsRowNamespace() {
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:Not><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Not></ogc:Filter>";
    for (Control control : List.of(Control.NARROW, Control.FIXED)) {
      Outcome ogc = resolve(RuleOperation.GET_FEATURE, List.of(filterRow(control, ogcRow)));
      assertThat(((Outcome.Forward) ogc).upstream()).containsEntry("VERSION", "1.1.0");
      Outcome fes = resolve(RuleOperation.GET_FEATURE, List.of(filterRow(control, ROW)));
      assertThat(((Outcome.Forward) fes).upstream()).containsEntry("VERSION", "2.0.0");
      Outcome named =
          resolve(
              RuleOperation.GET_FEATURE, List.of(filterRow(control, ogcRow)), "version", "1.1.0");
      assertThat(((Outcome.Forward) named).upstream())
          .containsEntry("version", "1.1.0")
          .doesNotContainKey("VERSION");
    }
  }

  @Test
  @DisplayName(
      "GetPropertyValue is WFS 2.0 only: beside an ogc FILTER row it is refused, with or without a"
          + " client VERSION")
  void propertyValueBesideOgcRow() {
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";
    for (Control control : List.of(Control.NARROW, Control.FIXED)) {
      List<ParameterRule> rows = List.of(filterRow(control, ogcRow));
      assertThat(resolve(RuleOperation.GET_PROPERTY_VALUE, rows, "VALUEREFERENCE", "muni"))
          .isEqualTo(
              new Outcome.Refuse(
                  "GetPropertyValue needs WFS 2.0; the FILTER row is written for 1.1.0"));
      assertThat(
              resolve(
                  RuleOperation.GET_PROPERTY_VALUE,
                  rows,
                  "VALUEREFERENCE",
                  "muni",
                  "VERSION",
                  "2.0.0"))
          .isEqualTo(
              new Outcome.Refuse("the FILTER row is not written for this request's WFS version"));
      assertThat(
              ((Outcome.Forward)
                      resolve(
                          RuleOperation.GET_PROPERTY_VALUE,
                          List.of(filterRow(control, ROW)),
                          "VALUEREFERENCE",
                          "muni"))
                  .upstream())
          .containsEntry("VERSION", "2.0.0");
    }
  }

  @Test
  @DisplayName("GetPropertyValue with a WFS 1.x VERSION is refused, with or without a FILTER row")
  void propertyValueNeedsWfs2() {
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo>"
            + "<ogc:PropertyName>muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal>"
            + "</ogc:PropertyIsEqualTo></ogc:Filter>";
    for (String version : List.of("1.1.0", "1.0.0")) {
      assertThat(
              resolve(
                  RuleOperation.GET_PROPERTY_VALUE,
                  List.of(),
                  "VALUEREFERENCE",
                  "muni",
                  "VERSION",
                  version))
          .isEqualTo(new Outcome.Refuse("GetPropertyValue needs WFS 2.0"));
      for (Control control : List.of(Control.NARROW, Control.FIXED, Control.DEFAULT)) {
        assertThat(
                resolve(
                    RuleOperation.GET_PROPERTY_VALUE,
                    List.of(filterRow(control, ogcRow)),
                    "VALUEREFERENCE",
                    "muni",
                    "VERSION",
                    version))
            .isEqualTo(new Outcome.Refuse("GetPropertyValue needs WFS 2.0"));
      }
    }
  }

  @Test
  @DisplayName("WFS 1.0.0 beside a FILTER row is refused: it reads Filter 1.0")
  void wfs100BesideFilterRow() {
    // GeoServer 2.27.2 with VERSION=1.0.0 ignored matchCase="false" in a negated row and
    // returned the excluded feature.
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:Not>"
            + "<ogc:PropertyIsEqualTo matchCase=\"false\"><ogc:PropertyName>muni</ogc:PropertyName>"
            + "<ogc:Literal>x</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Not></ogc:Filter>";
    for (Control control : List.of(Control.NARROW, Control.FIXED, Control.DEFAULT)) {
      assertThat(
              resolve(
                  RuleOperation.GET_FEATURE,
                  List.of(filterRow(control, ogcRow)),
                  "VERSION",
                  "1.0.0"))
          .isEqualTo(new Outcome.Refuse("a FILTER row is refused with WFS 1.0.0"));
      assertThat(
              resolve(
                  RuleOperation.GET_FEATURE,
                  List.of(filterRow(control, ogcRow)),
                  "VERSION",
                  "1.1.0"))
          .isInstanceOf(Outcome.Forward.class);
    }
    assertThat(resolve(RuleOperation.GET_FEATURE, List.of(), "VERSION", "1.0.0"))
        .isInstanceOf(Outcome.Forward.class);
  }

  private static final String LIST_ROW = ROW.replace(">1</Literal>", ">#{MUN_INES}</Literal>");

  @Test
  @DisplayName("Save: a NARROW row may hold a list variable as the whole Literal of an equality")
  void listTermSaves() {
    assertThat(RuleValidation.validate(filterRow(Control.NARROW, LIST_ROW), ServiceType.WFS_STORED))
        .isNull();
  }

  @Test
  @DisplayName("Save: a variable elsewhere in a NARROW row, or with an unbound prefix, is refused")
  void listTermMisplaced() {
    for (String value :
        List.of(
            ROW.replace(">1</Literal>", ">x#{MUN_INES}</Literal>"),
            LIST_ROW.replace("PropertyIsEqualTo", "PropertyIsLessThan"),
            LIST_ROW.replace(" xmlns:t=\"http://www.openplans.org/topp\"", ""))) {
      assertThat(RuleValidation.validate(filterRow(Control.NARROW, value), ServiceType.WFS_STORED))
          .as(value)
          .isNotNull();
    }
  }

  @Test
  @DisplayName(
      "Resolve: the list term travels joined to the client filter, for the proxy to expand")
  void listTermJoined() {
    Outcome outcome =
        resolve(
            RuleOperation.GET_FEATURE,
            List.of(filterRow(Control.NARROW, LIST_ROW)),
            "FILTER",
            CLIENT);
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    assertThat(((Outcome.Forward) outcome).upstream().get("FILTER"))
        .contains("<Literal>#{MUN_INES}</Literal>")
        .contains("And>");
  }

  private static final String OGC = "http://www.opengis.net/ogc";

  private static List<org.w3c.dom.Element> clauses(String filter) {
    org.w3c.dom.Element root = ParameterValues.xml(filter).orElseThrow().getDocumentElement();
    List<org.w3c.dom.Element> out = new java.util.ArrayList<>();
    for (org.w3c.dom.Node n = root.getFirstChild(); n != null; n = n.getNextSibling()) {
      if (n instanceof org.w3c.dom.Element e) out.add(e);
    }
    return out;
  }

  private static List<String> andParts(String filter) {
    org.w3c.dom.Element and = clauses(filter).get(0);
    assertThat(and.getLocalName()).isEqualTo("And");
    return java.util.stream.IntStream.range(0, and.getChildNodes().getLength())
        .mapToObj(and.getChildNodes()::item)
        .filter(org.w3c.dom.Element.class::isInstance)
        .map(org.w3c.dom.Node::getLocalName)
        .toList();
  }

  @Test
  @DisplayName(
      "BBOX beside a NARROW row: folded under the And, in the row's version, not sent as KVP")
  void bboxFoldedBesideNarrowRow() {
    Outcome outcome =
        resolve(
            RuleOperation.GET_FEATURE, List.of(filterRow(Control.NARROW, ROW)), "BBOX", "1,2,3,4");
    assertThat(((Outcome.Forward) outcome).upstream()).doesNotContainKey("BBOX");
    String filter = upstreamFilter(outcome);
    assertThat(andParts(filter)).containsExactly("PropertyIsEqualTo", "BBOX");
    assertThat(filter)
        .contains("http://www.opengis.net/gml/3.2")
        .contains("lowerCorner>1 2<")
        .contains("upperCorner>3 4<")
        .doesNotContain("srsName");
  }

  @Test
  @DisplayName("BBOX and a client FILTER beside a NARROW row: row, BBOX and client under one And")
  void bboxFoldedWithClientFilter() {
    String filter =
        upstreamFilter(
            resolve(
                RuleOperation.GET_PROPERTY_VALUE,
                List.of(filterRow(Control.NARROW, ROW)),
                "FILTER",
                CLIENT,
                "BBOX",
                "1,2,3,4"));
    assertThat(andParts(filter)).containsExactly("PropertyIsEqualTo", "BBOX", "PropertyIsLike");
  }

  @Test
  @DisplayName(
      "BBOX with a CRS beside a NARROW row: the CRS is the envelope's srsName; Filter 1.1 too")
  void bboxCrsAndFilter11() {
    String filter =
        upstreamFilter(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ROW)),
                "BBOX",
                "25.8,-106.6,36.5,-93.5,urn:ogc:def:crs:EPSG::4326"));
    assertThat(filter).contains("srsName=\"urn:ogc:def:crs:EPSG::4326\"").contains("25.8 -106.6");
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\""
            + OGC
            + "\"><ogc:PropertyIsEqualTo><ogc:PropertyName>muni"
            + "</ogc:PropertyName><ogc:Literal>1</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>";
    String ogc =
        upstreamFilter(
            resolve(
                RuleOperation.GET_FEATURE,
                List.of(filterRow(Control.NARROW, ogcRow)),
                "BBOX",
                "1,2,3,4,EPSG:4326"));
    assertThat(clauses(ogc).get(0).getNamespaceURI()).isEqualTo(OGC);
    assertThat(ogc).contains("http://www.opengis.net/gml\"").contains("srsName=\"EPSG:4326\"");
  }

  @Test
  @DisplayName("A malformed BBOX beside a NARROW row: 400")
  void malformedBbox() {
    for (String bbox :
        List.of("1,2,3", "1,2,3,x", "1,2,3,4,EPSG:4326,9", "1,2,3,4,<x>", "NaN,2,3,4")) {
      assertThat(
              resolve(
                  RuleOperation.GET_FEATURE, List.of(filterRow(Control.NARROW, ROW)), "BBOX", bbox))
          .as(bbox)
          .isInstanceOf(Outcome.Refuse.class);
    }
  }

  @Test
  @DisplayName(
      "BBOX beside a FIXED FILTER or CQL_FILTER row: 400 naming NARROW; FIXED stays as stored")
  void bboxBesideFixedRow() {
    Outcome fixedFilter =
        resolve(
            RuleOperation.GET_FEATURE, List.of(filterRow(Control.FIXED, ROW)), "BBOX", "1,2,3,4");
    assertThat(fixedFilter).isInstanceOf(Outcome.Refuse.class);
    assertThat(((Outcome.Refuse) fixedFilter).reason()).contains("NARROW");
    ParameterRule cql =
        new ParameterRule(
            "CQL_FILTER", Control.FIXED, WFS_READS, "muni=1", Constraint.ANY, Use.REQUEST);
    assertThat(resolve(RuleOperation.GET_FEATURE, List.of(cql), "BBOX", "1,2,3,4"))
        .isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName("BBOX with no filter row goes upstream as sent")
  void bboxWithoutFilterRow() {
    Outcome outcome = resolve(RuleOperation.GET_FEATURE, List.of(), "BBOX", "1,2,3,4");
    assertThat(((Outcome.Forward) outcome).upstream()).containsEntry("BBOX", "1,2,3,4");
  }

  @Test
  @DisplayName("BBOX beside a NARROW row on WFS 1.0.0: 400, Filter 1.0 has no Envelope")
  void bboxOnWfs10() {
    String ogcRow =
        "<ogc:Filter xmlns:ogc=\""
            + OGC
            + "\"><ogc:PropertyIsEqualTo><ogc:PropertyName>muni"
            + "</ogc:PropertyName><ogc:Literal>1</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>";
    Outcome outcome =
        resolve(
            RuleOperation.GET_FEATURE,
            List.of(filterRow(Control.NARROW, ogcRow)),
            "VERSION",
            "1.0.0",
            "BBOX",
            "1,2,3,4");
    assertThat(outcome).isInstanceOf(Outcome.Refuse.class);
    assertThat(((Outcome.Refuse) outcome).reason()).contains("1.1.0");
  }

  private static final String OGC_ROW =
      "<ogc:Filter xmlns:ogc=\"http://www.opengis.net/ogc\"><ogc:PropertyIsEqualTo><ogc:PropertyName>"
          + "muni</ogc:PropertyName><ogc:Literal>1</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>";

  private static ParameterRule wmsNarrow() {
    return new ParameterRule(
        "FILTER",
        Control.NARROW,
        EnumSet.of(
            RuleOperation.GET_CAPABILITIES,
            RuleOperation.GET_MAP,
            RuleOperation.GET_FEATURE_INFO,
            RuleOperation.GET_LEGEND_GRAPHIC,
            RuleOperation.DESCRIBE_LAYER),
        OGC_ROW,
        Constraint.ANY,
        Use.REQUEST);
  }

  @Test
  @DisplayName(
      "Save: a NARROW row on a WMS or WMTS service is refused; it is joined only on WFS reads")
  void narrowNeedsWfs() {
    for (ServiceType type : List.of(ServiceType.WMS_STORED, ServiceType.WMTS_STORED)) {
      assertThat(RuleValidation.validate(wmsNarrow(), type))
          .as(type.name())
          .contains("NARROW applies to WFS");
    }
    assertThat(RuleValidation.validate(filterRow(Control.NARROW, ROW), ServiceType.WFS_STORED))
        .isNull();
  }

  @Test
  @DisplayName("Resolve: a stored NARROW row on WMS refuses GetMap and GetFeatureInfo, never drops")
  void storedWmsNarrowFailsClosed() {
    for (RuleOperation op : List.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO)) {
      List<QueryPair> client = new java.util.ArrayList<>(List.of(new QueryPair("LAYERS", "a")));
      if (op == RuleOperation.GET_FEATURE_INFO) {
        client.add(new QueryPair("QUERY_LAYERS", "a"));
      }
      Outcome outcome =
          ParameterResolver.resolve(
              ServiceType.WMS_STORED, op, client, Set.of("a"), List.of(), List.of(wmsNarrow()));
      assertThat(outcome).as(op.name()).isInstanceOf(Outcome.Refuse.class);
    }
  }

  @Test
  @DisplayName("Resolve: a WFS NARROW row on GetCapabilities and DescribeFeatureType is not sent")
  void narrowSkipsMetadata() {
    ParameterRule row =
        new ParameterRule(
            "FILTER",
            Control.NARROW,
            EnumSet.of(
                RuleOperation.GET_CAPABILITIES,
                RuleOperation.DESCRIBE_FEATURE_TYPE,
                RuleOperation.GET_FEATURE),
            ROW,
            Constraint.ANY,
            Use.REQUEST);
    Outcome outcome = resolve(RuleOperation.DESCRIBE_FEATURE_TYPE, List.of(row));
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    assertThat(((Outcome.Forward) outcome).upstream()).doesNotContainKey("FILTER");
  }
}
