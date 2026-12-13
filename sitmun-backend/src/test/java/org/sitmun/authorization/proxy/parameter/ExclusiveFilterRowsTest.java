package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** GeoServer answers 500 to a KVP request that carries both CQL_FILTER and FILTER. */
class ExclusiveFilterRowsTest {

  private static final String REFUSAL =
      "CQL_FILTER and FILTER cannot both filter one request: keep the FILTER row";

  @Test
  @DisplayName("Rows of one layer or service cannot hold both CQL_FILTER and FILTER")
  void sameLevel() {
    assertThat(
            ParameterResolver.validate(
                List.of(row("CQL_FILTER", Use.REQUEST), row("FILTER", Use.REQUEST))))
        .contains(REFUSAL);
  }

  @Test
  @DisplayName("A layer row cannot add FILTER under a service CQL_FILTER, nor the other way")
  void serviceAndLayer() {
    assertThat(
            ParameterResolver.validate(
                List.of(row("cql_filter", Use.REQUEST)), List.of(row("FILTER", Use.BOTH))))
        .contains(REFUSAL);
    assertThat(
            ParameterResolver.validate(
                List.of(row("FILTER", Use.REQUEST)), List.of(row("CQL_FILTER", Use.REQUEST))))
        .contains(REFUSAL);
  }

  @Test
  @DisplayName("A UI row, or rows on disjoint operations, do not reach one request together")
  void notTogether() {
    assertThat(
            ParameterResolver.validate(
                List.of(row("CQL_FILTER", Use.REQUEST), row("FILTER", Use.UI))))
        .isEmpty();
    assertThat(
            ParameterResolver.validate(
                List.of(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "muni=1",
                        Constraint.ANY,
                        Use.REQUEST),
                    new ParameterRule(
                        "FILTER",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_FEATURE),
                        "<Filter/>",
                        Constraint.ANY,
                        Use.REQUEST))))
        .isEmpty();
  }

  @org.junit.jupiter.params.ParameterizedTest(name = "{0} beside {1}")
  @org.junit.jupiter.params.provider.CsvSource({
    "FEATUREID, FILTER",
    "FEATUREID, CQL_FILTER",
    "RESOURCEID, FILTER",
    "RESOURCEID, CQL_FILTER",
    "FEATUREID, RESOURCEID",
    "featureId, cql_filter",
  })
  @DisplayName("An id row beside another filter row, at one level or service and layer: refused")
  void idRows(String a, String b) {
    assertThat(ParameterResolver.validate(List.of(row(a, Use.REQUEST), row(b, Use.REQUEST))))
        .hasValueSatisfying(
            reason -> assertThat(reason).contains("cannot both filter one request"));
    assertThat(ParameterResolver.validate(List.of(row(a, Use.REQUEST)), List.of(row(b, Use.BOTH))))
        .isPresent();
  }

  private static ParameterRule row(String name, Use use) {
    return new ParameterRule(
        name,
        Control.FIXED,
        EnumSet.of(RuleOperation.GET_FEATURE, RuleOperation.GET_PROPERTY_VALUE),
        "x",
        Constraint.ANY,
        use);
  }
}
