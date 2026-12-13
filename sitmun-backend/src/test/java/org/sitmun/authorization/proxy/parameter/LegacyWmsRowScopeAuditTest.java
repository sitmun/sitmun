package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/**
 * SITMUN 2 sent a {@code WMS} service row on GetMap only ("WMS (getMap)" in its admin). The
 * required behaviour: a migrated GetMap row does not reach operations where the name means
 * something else.
 */
@Disabled(
    "1.4.0: in 1.3.1 a WMS row keeps its 1.3.0 meaning, every WMS operation; the 1.4.0 row"
        + " migration narrows it")
class LegacyWmsRowScopeAuditTest {

  private static final List<ParameterRule> ROWS =
      List.of(
          StoredRows.stored("FORMAT", "WMS", "WMS", Use.REQUEST, Control.FIXED, "image/png", null)
              .orElseThrow(),
          StoredRows.stored(
                  "STYLE", "WMS", "WMS", Use.REQUEST, Control.FIXED, "default,default", null)
              .orElseThrow());

  @ParameterizedTest
  @EnumSource(
      value = RuleOperation.class,
      names = {"GET_CAPABILITIES", "GET_LEGEND_GRAPHIC"})
  @DisplayName("A legacy WMS FORMAT or STYLE row stays off GetCapabilities and GetLegendGraphic")
  void legacyGetMapRowStaysOnGetMap(RuleOperation operation) {
    List<QueryPair> client =
        operation == RuleOperation.GET_LEGEND_GRAPHIC
            ? List.of(new QueryPair("LAYER", "a"))
            : List.of();
    ParameterResolver.Outcome outcome =
        ParameterResolver.resolve(
            ServiceType.WMS_STORED, operation, client, Set.of("a"), ROWS, List.of());
    assertThat(outcome).isInstanceOf(ParameterResolver.Outcome.Forward.class);
    assertThat(((ParameterResolver.Outcome.Forward) outcome).upstream())
        .doesNotContainKeys("FORMAT", "STYLE");
  }
}
