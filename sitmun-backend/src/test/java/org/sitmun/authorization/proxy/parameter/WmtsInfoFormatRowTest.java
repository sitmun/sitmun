package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/** WMTS 1.0.0 names the GetFeatureInfo format InfoFormat (OGC 07-057r7, Table 30). */
class WmtsInfoFormatRowTest {

  private static ParameterRule row(String name, Control control, String value) {
    return new ParameterRule(
        name,
        control,
        EnumSet.of(RuleOperation.GET_FEATURE_INFO),
        value,
        Constraint.ANY,
        Use.REQUEST);
  }

  @Test
  @DisplayName("On WMTS an INFOFORMAT row is saved and INFO_FORMAT is refused; on WMS the reverse")
  void spellingFollowsTheService() {
    for (ServiceType type : List.of(ServiceType.WMTS, ServiceType.WMTS_STORED)) {
      assertThat(ParameterResolver.validate(row("INFOFORMAT", Control.FIXED, "text/html"), type))
          .isEmpty();
      assertThat(ParameterResolver.validate(row("InfoFormat", Control.FIXED, "text/html"), type))
          .isEmpty();
      assertThat(ParameterResolver.validate(row("INFO_FORMAT", Control.FIXED, "text/html"), type))
          .isEqualTo(Optional.of("INFO_FORMAT is not a WMTS key: spell it INFOFORMAT"));
    }
    assertThat(
            ParameterResolver.validate(
                row("INFOFORMAT", Control.FIXED, "text/html"), ServiceType.WMS))
        .isEqualTo(Optional.of("INFOFORMAT reads upstream as INFO_FORMAT: spell it INFO_FORMAT"));
    assertThat(
            ParameterResolver.validate(
                row("INFO_FORMAT", Control.FIXED, "text/html"), ServiceType.WMS))
        .isEmpty();
  }

  @Test
  @DisplayName("A FIXED INFOFORMAT row on WMTS sets the format a WMTS GetFeatureInfo sends")
  void fixedRowApplies() {
    List<QueryPair> client =
        List.of(new QueryPair("LAYER", "a"), new QueryPair("INFOFORMAT", "application/json"));
    Outcome outcome =
        ParameterResolver.resolve(
            ServiceType.WMTS,
            RuleOperation.GET_FEATURE_INFO,
            client,
            Set.of("a"),
            List.of(row("INFOFORMAT", Control.FIXED, "text/html")),
            List.of());
    assertThat(outcome)
        .isInstanceOfSatisfying(
            Outcome.Forward.class,
            forward ->
                assertThat(forward.upstream())
                    .containsEntry("INFOFORMAT", "text/html")
                    .doesNotContainValue("application/json"));
  }
}
