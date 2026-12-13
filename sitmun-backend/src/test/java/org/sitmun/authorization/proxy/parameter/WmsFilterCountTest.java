package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/**
 * GeoServer reads one WMS filter per layer in LAYERS, or refuses the request; a single filter row
 * is written once per layer.
 */
class WmsFilterCountTest {

  private static final String F =
      "<Filter><PropertyIsEqualTo><PropertyName>a</PropertyName><Literal>1</Literal>"
          + "</PropertyIsEqualTo></Filter>";

  private static ParameterRule row(String name, String value) {
    return new ParameterRule(
        name,
        Control.FIXED,
        EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO),
        value,
        Constraint.ANY,
        Use.REQUEST);
  }

  private static Outcome resolve(RuleOperation operation, String layers, List<ParameterRule> rows) {
    List<QueryPair> client = new ArrayList<>(List.of(new QueryPair("LAYERS", layers)));
    if (operation == RuleOperation.GET_FEATURE_INFO) {
      client.add(new QueryPair("QUERY_LAYERS", layers.split(",")[0]));
    }
    return ParameterResolver.resolve(
        ServiceType.WMS_STORED, operation, client, Set.of(layers.split(",")), rows, List.of());
  }

  private static String upstream(Outcome outcome, String key) {
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    return ((Outcome.Forward) outcome).upstream().get(key);
  }

  @Test
  @DisplayName("Lists: CQL splits on ';' outside quotes; XML in its (…)(…) form")
  void items() {
    assertThat(FilterLists.items("CQL_FILTER", "a='x;y';b=1")).containsExactly("a='x;y'", "b=1");
    assertThat(FilterLists.items("CQL_FILTER", "a='it''s;'")).containsExactly("a='it''s;'");
    assertThat(FilterLists.items("CQL_FILTER", "\"a;b\"=1")).containsExactly("\"a;b\"=1");
    assertThat(FilterLists.items("FILTER", F)).containsExactly(F);
    assertThat(FilterLists.items("FILTER", "(" + F + ")( " + F + " )")).hasSize(2);
    assertThat(FilterLists.items("FILTER", "(" + F.replace(">1<", ">)(<") + ")")).hasSize(1);
  }

  @Test
  @DisplayName(
      "One CQL_FILTER row and two layers: written once per layer, on GetMap and GetFeatureInfo")
  void cqlRepeated() {
    for (RuleOperation op : List.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO)) {
      assertThat(upstream(resolve(op, "a,b", List.of(row("CQL_FILTER", "x=1"))), "CQL_FILTER"))
          .isEqualTo("x=1;x=1");
    }
  }

  @Test
  @DisplayName("One FILTER row and three layers: written as an XML list of three")
  void xmlRepeated() {
    assertThat(
            upstream(resolve(RuleOperation.GET_MAP, "a,b,c", List.of(row("FILTER", F))), "FILTER"))
        .isEqualTo("(" + F + ")(" + F + ")(" + F + ")");
  }

  @Test
  @DisplayName("A list that matches the layers, or one layer, goes as stored")
  void matching() {
    assertThat(
            upstream(
                resolve(RuleOperation.GET_MAP, "a,b", List.of(row("CQL_FILTER", "x=1;x=2"))),
                "CQL_FILTER"))
        .isEqualTo("x=1;x=2");
    assertThat(
            upstream(
                resolve(RuleOperation.GET_MAP, "a", List.of(row("CQL_FILTER", "x=1"))),
                "CQL_FILTER"))
        .isEqualTo("x=1");
  }

  @Test
  @DisplayName("A list of another length: 400 naming both counts")
  void mismatch() {
    Outcome outcome =
        resolve(RuleOperation.GET_MAP, "a,b,c", List.of(row("CQL_FILTER", "x=1;x=2")));
    assertThat(outcome).isInstanceOf(Outcome.Refuse.class);
    assertThat(((Outcome.Refuse) outcome).reason()).contains("2").contains("3");
  }
}
