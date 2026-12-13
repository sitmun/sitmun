package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/**
 * A FIXED ENV service row that limits a WMS service to the user's territory, as installs upgraded
 * from SITMUN 2 hold it: the row's value replaces any client ENV, on every WMS operation.
 */
class FixedEnvRowTest {

  private static final Set<RuleOperation> WMS_OPERATIONS =
      EnumSet.of(
          RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO, RuleOperation.GET_LEGEND_GRAPHIC);

  private static final String TEMPLATE = "key:#{TERR_COD}";

  private static ParameterRule fixed(String name, String value) {
    return new ParameterRule(
        name, Control.FIXED, WMS_OPERATIONS, value, Constraint.ANY, Use.REQUEST);
  }

  private static Map<String, String> upstream(
      RuleOperation operation, List<ParameterRule> service, String... pairs) {
    List<QueryPair> client =
        new ArrayList<>(
            switch (operation) {
              case GET_FEATURE_INFO ->
                  List.of(new QueryPair("LAYERS", "a"), new QueryPair("QUERY_LAYERS", "a"));
              case GET_LEGEND_GRAPHIC -> List.of(new QueryPair("LAYER", "a"));
              default -> List.of(new QueryPair("LAYERS", "a"));
            });
    for (int i = 0; i < pairs.length; i += 2) {
      client.add(new QueryPair(pairs[i], pairs[i + 1]));
    }
    Outcome outcome =
        ParameterResolver.resolve(
            ServiceType.WMS_STORED, operation, client, Set.of("a"), service, List.of());
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    return ((Outcome.Forward) outcome).upstream();
  }

  private static List<String> envValues(Map<String, String> upstream) {
    return upstream.entrySet().stream()
        .filter(e -> e.getKey().equalsIgnoreCase("ENV"))
        .map(Map.Entry::getValue)
        .toList();
  }

  @Test
  @DisplayName("A client ENV is replaced by the row's value, not merged with it")
  void clientEnvReplaced() {
    for (RuleOperation operation : WMS_OPERATIONS) {
      assertThat(
              envValues(upstream(operation, List.of(fixed("ENV", TEMPLATE)), "ENV", "key:99999")))
          .as(operation.name())
          .containsExactly(TEMPLATE);
    }
  }

  @Test
  @DisplayName("Without a client ENV, the row is sent")
  void rowSentAlone() {
    assertThat(envValues(upstream(RuleOperation.GET_MAP, List.of(fixed("ENV", TEMPLATE)))))
        .containsExactly(TEMPLATE);
  }

  @Test
  @DisplayName("env and ENV rows on one service reach the request once, and stray rows pass")
  void caseDuplicatesAndStrayRows() {
    Map<String, String> sent =
        upstream(
            RuleOperation.GET_MAP,
            List.of(
                fixed("env", TEMPLATE),
                fixed("ENV", TEMPLATE),
                fixed("env0", "TERR_COD"),
                fixed("env1", "#{TERR_COD}")),
            "env",
            "key:99999");
    assertThat(envValues(sent)).containsExactly(TEMPLATE);
    assertThat(sent).containsEntry("env0", "TERR_COD").containsEntry("env1", "#{TERR_COD}");
  }

  /** GeoServer applies env on WFS GetFeature and on GeoWebCache WMTS too. */
  @org.junit.jupiter.params.ParameterizedTest(name = "{0} {1} {2}")
  @org.junit.jupiter.params.provider.CsvSource({
    "WFS_STORED, GET_FEATURE, env",
    "WFS_STORED, GET_FEATURE, ENV",
    "WMTS_STORED, GET_TILE, env",
    "WMTS_STORED, GET_TILE, Env",
    "WMS_STORED, GET_FEATURE_INFO, env",
  })
  @DisplayName("A client ENV with no row is refused on WFS, WMTS and WMS")
  void clientEnvRefusedWithoutRow(ServiceType type, RuleOperation operation, String name) {
    List<QueryPair> client =
        new ArrayList<>(
            switch (operation) {
              case GET_FEATURE -> List.of(new QueryPair("TYPENAMES", "a"));
              case GET_TILE -> List.of(new QueryPair("LAYER", "a"));
              default -> List.of(new QueryPair("LAYERS", "a"), new QueryPair("QUERY_LAYERS", "a"));
            });
    client.add(new QueryPair(name, "color:00FF00"));
    assertThat(
            ParameterResolver.resolve(type, operation, client, Set.of("a"), List.of(), List.of()))
        .isInstanceOf(Outcome.Refuse.class);
  }
}
