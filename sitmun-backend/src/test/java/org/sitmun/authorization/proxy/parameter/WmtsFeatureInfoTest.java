package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/** WMTS GetFeatureInfo names its layer with LAYER and its format with INFOFORMAT. */
class WmtsFeatureInfoTest {

  private static List<QueryPair> request(String layer, boolean withLayer) {
    List<QueryPair> client = new ArrayList<>();
    if (withLayer) {
      client.add(new QueryPair("LAYER", layer));
    }
    client.addAll(
        List.of(
            new QueryPair("STYLE", "default"),
            new QueryPair("FORMAT", "image/png"),
            new QueryPair("TILEMATRIXSET", "EPSG:3857"),
            new QueryPair("TILEMATRIX", "EPSG:3857:10"),
            new QueryPair("TILEROW", "380"),
            new QueryPair("TILECOL", "520"),
            new QueryPair("I", "12"),
            new QueryPair("J", "34"),
            new QueryPair("INFOFORMAT", "application/json")));
    return client;
  }

  private static Outcome resolve(ServiceType type, List<QueryPair> client) {
    return ParameterResolver.resolve(
        type, RuleOperation.GET_FEATURE_INFO, client, Set.of("a"), List.of(), List.of());
  }

  @Test
  @DisplayName("A WMTS GetFeatureInfo on a granted layer is forwarded with its WMTS keys")
  void forwarded() {
    for (ServiceType type : List.of(ServiceType.WMTS, ServiceType.WMTS_STORED)) {
      assertThat(resolve(type, request("a", true)))
          .isInstanceOfSatisfying(
              Outcome.Forward.class,
              forward ->
                  assertThat(forward.upstream())
                      .containsEntry("LAYER", "a")
                      .containsEntry("INFOFORMAT", "application/json")
                      .containsEntry("TILEMATRIX", "EPSG:3857:10")
                      .doesNotContainKey("QUERY_LAYERS"));
    }
  }

  @Test
  @DisplayName("A WMTS GetFeatureInfo on a layer outside the grant, or with no LAYER, is refused")
  void refused() {
    assertThat(resolve(ServiceType.WMTS, request("b", true)))
        .isEqualTo(new Outcome.Refuse("LAYER names a layer outside the grant"));
    assertThat(resolve(ServiceType.WMTS, request("a", false)))
        .isEqualTo(new Outcome.Refuse("GetFeatureInfo must name a layer"));
  }

  @Test
  @DisplayName("On WMS, INFOFORMAT still reads upstream as INFO_FORMAT")
  void wmsAliasStillRefused() {
    List<QueryPair> client =
        List.of(
            new QueryPair("LAYERS", "a"),
            new QueryPair("QUERY_LAYERS", "a"),
            new QueryPair("INFOFORMAT", "application/json"));
    assertThat(resolve(ServiceType.WMS, client))
        .isEqualTo(new Outcome.Refuse("INFOFORMAT reads upstream as INFO_FORMAT"));
  }
}
