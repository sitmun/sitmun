package org.sitmun.authorization.proxy.parameter;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.BiFunction;
import java.util.function.BooleanSupplier;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/** Each check of the parameter rules, one dynamic test each. */
class ParameterResolverTest {

  /** The layer every check asks for, as the grant of the layer it requests. */
  private static final Set<String> GRANT = Set.of("a");

  private final List<DynamicTest> checks = new ArrayList<>();

  private void check(String label, BooleanSupplier ok) {
    checks.add(dynamicTest(label, () -> assertTrue(ok.getAsBoolean(), label)));
  }

  private static ServiceType defaultFor(RuleOperation operation) {
    return switch (operation) {
      case GET_FEATURE, DESCRIBE_FEATURE_TYPE, TRANSACTION -> ServiceType.WFS;
      case GET_TILE -> ServiceType.WMTS;
      case TASK -> null;
      default -> ServiceType.WMS;
    };
  }

  private static Outcome apply(
      RuleOperation operation,
      List<QueryPair> client,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    return apply(defaultFor(operation), operation, client, GRANT, service, layer);
  }

  private static Outcome apply(
      ServiceType type,
      RuleOperation operation,
      List<QueryPair> client,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    return apply(type, operation, client, GRANT, service, layer);
  }

  private static Outcome apply(
      ServiceType type,
      RuleOperation operation,
      List<QueryPair> client,
      Set<String> granted,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    return ParameterResolver.resolve(type, operation, client, granted, service, layer);
  }

  /** The admin API of 1.4.0, where every type carries a version. */
  private static String validate(ParameterRule rule) {
    return validate(rule, ServiceType.WMS);
  }

  private static String validate(ParameterRule rule, ServiceType type) {
    return ParameterResolver.validate(rule, type).orElse(null);
  }

  private static String validate(List<ParameterRule> level) {
    return ParameterResolver.validate(level).orElse(null);
  }

  private static String validate(List<ParameterRule> service, List<ParameterRule> layer) {
    return ParameterResolver.validate(service, layer).orElse(null);
  }

  private static final ParameterRule filter = rule("CQL_FILTER", Control.FIXED, "muni=1");

  private static final ParameterRule opacity =
      new ParameterRule(
          "opacity",
          Control.FIXED,
          EnumSet.allOf(RuleOperation.class),
          "0.5",
          new Constraint.Any(),
          Use.UI);

  private static final ParameterRule underscored =
      new ParameterRule(
          "underscore keys",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("_.*", Pattern.CASE_INSENSITIVE)),
          Use.REQUEST);

  private static final ParameterRule viewParams =
      new ParameterRule(
          "VIEWPARAMS",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_MAP),
          null,
          new Constraint.Matches(Pattern.compile("year:(19|20)\\d\\d")),
          Use.REQUEST);

  private static final ParameterRule dpi =
      new ParameterRule(
          "DPI",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "96",
          new Constraint.IntegerRange(72, 300),
          Use.REQUEST);

  private static final ParameterRule getMapOnly =
      rule("VIEWPARAMS", Control.FIXED, "owner:1", RuleOperation.GET_MAP);

  private static final ParameterRule dpiDefault =
      new ParameterRule(
          "FORMAT_OPTIONS",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "dpi:96",
          new Constraint.Matches(Pattern.compile("dpi:\\d{2,3}", Pattern.CASE_INSENSITIVE)),
          Use.REQUEST);

  private static final ParameterRule dropSrs =
      new ParameterRule(
          "old CRS key",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("SRS")),
          Use.REQUEST);

  private static final ParameterRule municipi =
      new ParameterRule(
          "municipi",
          Control.CLIENT,
          EnumSet.of(RuleOperation.TASK),
          null,
          new Constraint.Matches(Pattern.compile("\\d{5}")),
          Use.BOTH);

  private static final ParameterRule owner =
      new ParameterRule(
          "owner",
          Control.FIXED,
          EnumSet.of(RuleOperation.TASK),
          "#{USER_ID}",
          new Constraint.Any(),
          Use.REQUEST);

  private static final ParameterRule wmsFormat =
      rule(
          "FORMAT",
          Control.FIXED,
          "wms-value",
          RuleOperation.GET_MAP,
          RuleOperation.GET_FEATURE_INFO,
          RuleOperation.GET_CAPABILITIES);

  private static final ParameterRule infoFormat =
      rule("FORMAT", Control.FIXED, "info-value", RuleOperation.GET_FEATURE_INFO);

  private static final Outcome spelled =
      apply(
          RuleOperation.GET_TILE,
          query("Layer", "a", "TileMatrix", "7", "dc", "2"),
          List.of(),
          List.of());

  private static final ParameterRule legacy =
      rule("INFO (GFI)", Control.FIXED, "v", RuleOperation.GET_FEATURE_INFO);

  // Second adversarial review of 4db4478b0: one check per verified finding.
  private static final ParameterRule lowerSld =
      new ParameterRule(
          "sld drop",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("sld.*")),
          Use.REQUEST);

  private static final ParameterRule wmsPng =
      rule(
          "FORMAT",
          Control.FIXED,
          "image/png",
          RuleOperation.GET_MAP,
          RuleOperation.GET_FEATURE_INFO,
          RuleOperation.GET_CAPABILITIES);

  private static final ParameterRule getMapClient =
      rule("FORMAT", Control.CLIENT, null, RuleOperation.GET_MAP);

  private static final ParameterRule version111 = rule("VERSION", Control.FIXED, "1.1.1");

  private static final Set<String> grant = Set.of("a", "b");

  private static final ParameterRule width =
      new ParameterRule(
          "WIDTH",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_MAP),
          null,
          new Constraint.IntegerRange(1, 4096),
          Use.REQUEST);

  private static final ParameterRule callbackDefault =
      new ParameterRule(
          "FORMAT_OPTIONS",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "callback:alert",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule requiredMuni =
      new ParameterRule(
          "municipi",
          Control.CLIENT,
          EnumSet.of(RuleOperation.TASK),
          null,
          Constraint.ANY,
          Use.BOTH,
          true);

  // Fourth adversarial review of 413339183: one check per verified finding.
  private static final ParameterRule storedPattern =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE),
          "muni=1",
          new Constraint.Matches(Pattern.compile("muni=\\d")),
          Use.REQUEST);

  private static final ParameterRule featureIds =
      new ParameterRule(
          "FEATUREID",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_FEATURE),
          null,
          new Constraint.Matches(Pattern.compile("[A-Za-z_]+\\.\\d+")),
          Use.REQUEST);

  private static final ParameterRule fixedMuni =
      new ParameterRule(
          "CQL_FILTER",
          Control.FIXED,
          EnumSet.allOf(RuleOperation.class),
          "muni=1",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule storedLoose =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "1=1",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule storedRequired =
      new ParameterRule(
          "CQL_FILTER",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_FEATURE),
          null,
          new Constraint.Matches(Pattern.compile("muni=\\d")),
          Use.REQUEST,
          true);

  private static final ParameterRule nonCapturing =
      new ParameterRule(
          "x",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("_(?:olSalt|dc)")),
          Use.REQUEST);

  private static final String fesTrue =
      "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo><fes:Literal>1</fes:Literal>"
          + "<fes:Literal>1</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";

  private static final String fesReal =
      "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo><fes:ValueReference>muni"
          + "</fes:ValueReference><fes:Literal>1</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";

  private static final ParameterRule fesList =
      new ParameterRule(
          "FILTER",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_FEATURE),
          null,
          new Constraint.OneOf(Set.of(fesReal, fesTrue)),
          Use.REQUEST);

  private static final ParameterRule storedAny =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          EnumSet.allOf(RuleOperation.class),
          "muni=1",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule validList =
      new ParameterRule(
          "CQL_FILTER",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_MAP),
          null,
          new Constraint.OneOf(Set.of("muni=2")),
          Use.REQUEST);

  private static final ParameterRule storedQuery =
      rule(
          "STOREDQUERY_ID",
          Control.FIXED,
          "urn:ogc:def:query:OGC-WFS::GetFeatureById",
          RuleOperation.GET_FEATURE);

  private static final ParameterRule badDefault =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "1=1",
          new Constraint.OneOf(Set.of("m=1")),
          Use.REQUEST);

  private static final ParameterRule stylePattern =
      new ParameterRule(
          "x",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("styles?")),
          Use.REQUEST);

  private static final ParameterRule wideList =
      new ParameterRule(
          "CQL_FILTER",
          Control.CLIENT,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.OneOf(Set.of("muni=1", "muni=2")),
          Use.REQUEST);

  private static final ParameterRule narrowStored =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "muni=1",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule brokenClient =
      new ParameterRule(
          "TIME",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_MAP),
          "2020",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule timeDefault =
      new ParameterRule(
          "TIME",
          Control.DEFAULT,
          EnumSet.of(RuleOperation.GET_MAP),
          "1",
          new Constraint.OneOf(Set.of("1", "2")),
          Use.REQUEST);

  private static final ParameterRule brokenDeny =
      new ParameterRule(
          "TIME", Control.DENY, EnumSet.of(RuleOperation.GET_MAP), null, Constraint.ANY, Use.BOTH);

  private static final ParameterRule fixedNoValue =
      rule("CQL_FILTER", Control.FIXED, null, RuleOperation.GET_MAP);

  private static final ParameterRule timeDeny =
      rule("TIME", Control.DENY, null, RuleOperation.GET_MAP);

  private static final ParameterRule timeClient =
      rule("TIME", Control.CLIENT, null, RuleOperation.GET_MAP);

  private static final List<List<ParameterRule>> ties =
      List.of(
          List.of(
              new ParameterRule(
                  "ENV",
                  Control.DEFAULT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  "t:08",
                  new Constraint.OneOf(Set.of("t:08", "t:17")),
                  Use.REQUEST),
              new ParameterRule(
                  "ENV",
                  Control.DEFAULT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  "t:08",
                  Constraint.ANY,
                  Use.REQUEST)),
          List.of(
              new ParameterRule(
                  "VIEWPARAMS",
                  Control.CLIENT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  null,
                  new Constraint.Matches(Pattern.compile("year:\\d{4}")),
                  Use.REQUEST),
              new ParameterRule(
                  "VIEWPARAMS",
                  Control.CLIENT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  null,
                  Constraint.ANY,
                  Use.REQUEST)),
          List.of(
              new ParameterRule(
                  "TIME",
                  Control.CLIENT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  null,
                  new Constraint.OneOf(Set.of("2024")),
                  Use.REQUEST,
                  true),
              new ParameterRule(
                  "TIME",
                  Control.CLIENT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  null,
                  Constraint.ANY,
                  Use.REQUEST)));

  private static final ParameterRule cqlList =
      new ParameterRule(
          "CQL_FILTER",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_FEATURE),
          null,
          new Constraint.OneOf(Set.of("muni=1", "muni=2")),
          Use.REQUEST);

  private static final ParameterRule badCqlDeny =
      new ParameterRule(
          "CQL_FILTER",
          Control.DENY,
          EnumSet.of(RuleOperation.GET_FEATURE),
          "x",
          Constraint.ANY,
          Use.REQUEST);

  private static final String geometry =
      "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\" "
          + "xmlns:gml=\"http://www.opengis.net/gml/3.2\"><fes:Intersects><fes:ValueReference>geom"
          + "</fes:ValueReference><gml:Point gml:id=\"P1\"><gml:pos>1 2</gml:pos></gml:Point>"
          + "</fes:Intersects></fes:Filter>";

  private static final String ownerFilter =
      "<Filter><PropertyIsEqualTo><PropertyName>owner</PropertyName>"
          + "<Literal>2</Literal></PropertyIsEqualTo></Filter>";

  private static final Outcome defaultUnderClosed =
      apply(
          RuleOperation.GET_MAP,
          query("LAYERS", "a", "CQL_FILTER", "muni=2"),
          List.of(
              new ParameterRule(
                  "CQL_FILTER",
                  Control.DEFAULT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  "muni=1",
                  new Constraint.OneOf(Set.of("muni=1", "muni=2")),
                  Use.REQUEST)),
          List.of(
              new ParameterRule(
                  "CQL_FILTER",
                  Control.CLIENT,
                  EnumSet.of(RuleOperation.GET_MAP),
                  "x",
                  new Constraint.OneOf(Set.of("muni=2")),
                  Use.REQUEST)));

  private static final EnumSet<RuleOperation> map = EnumSet.of(RuleOperation.GET_MAP);

  private static final BiFunction<List<ParameterRule>, List<ParameterRule>, Boolean> sameBothWays =
      (service, layer) -> {
        List<QueryPair> sent = query("LAYERS", "a");
        List<ParameterRule> s2 = new ArrayList<>(service);
        Collections.reverse(s2);
        List<ParameterRule> l2 = new ArrayList<>(layer);
        Collections.reverse(l2);
        return apply(RuleOperation.GET_MAP, sent, service, layer)
            .equals(apply(RuleOperation.GET_MAP, sent, s2, l2));
      };

  private static final ParameterRule serviceFixed =
      new ParameterRule("CQL_FILTER", Control.FIXED, map, "muni=9", Constraint.ANY, Use.REQUEST);

  private static final List<ParameterRule> failedPair =
      List.of(
          new ParameterRule(
              "CQL_FILTER", Control.DEFAULT, map, "muni=1", Constraint.ANY, Use.REQUEST),
          new ParameterRule(
              "CQL_FILTER",
              Control.CLIENT,
              map,
              null,
              new Constraint.OneOf(Set.of("muni=2")),
              Use.REQUEST));

  private static final List<ParameterRule> fixedAndDefault =
      List.of(
          new ParameterRule("X", Control.FIXED, map, "b", Constraint.ANY, Use.REQUEST),
          new ParameterRule("X", Control.DEFAULT, map, "a", Constraint.ANY, Use.REQUEST));

  private static final EnumSet<RuleOperation> task = EnumSet.of(RuleOperation.TASK);

  private static final ParameterRule saltPattern =
      new ParameterRule(
          "_ol.*",
          Control.DENY,
          map,
          null,
          new Constraint.Matches(Pattern.compile("_ol.*")),
          Use.REQUEST);

  private static final ParameterRule badSalt =
      new ParameterRule("_olSalt", Control.CLIENT, map, "x", Constraint.ANY, Use.REQUEST);

  private static final ParameterRule filterRow =
      new ParameterRule(
          "FILTER",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_FEATURE),
          null,
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule underscore =
      new ParameterRule(
          "_.*",
          Control.DENY,
          map,
          null,
          new Constraint.Matches(Pattern.compile("_.*")),
          Use.REQUEST);

  private static final List<ParameterRule> valuelessAndDefault =
      List.of(
          new ParameterRule("CQL_FILTER", Control.FIXED, map, null, Constraint.ANY, Use.REQUEST),
          new ParameterRule(
              "CQL_FILTER",
              Control.DEFAULT,
              map,
              "muni=2",
              new Constraint.OneOf(Set.of("muni=2")),
              Use.REQUEST));

  private static final ParameterRule strasse =
      new ParameterRule("straße", Control.CLIENT, task, null, Constraint.ANY, Use.REQUEST);

  private static final ParameterRule wfsFixed =
      new ParameterRule(
          "CQL_FILTER",
          Control.FIXED,
          EnumSet.of(RuleOperation.GET_FEATURE),
          "muni=9",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule yearPattern =
      new ParameterRule(
          "VIEWPARAMS",
          Control.CLIENT,
          map,
          null,
          new Constraint.Matches(Pattern.compile("year:\\d{4}")),
          Use.REQUEST);

  private static final ParameterRule yearPatternAgain =
      new ParameterRule(
          "VIEWPARAMS",
          Control.CLIENT,
          map,
          null,
          new Constraint.Matches(Pattern.compile("year:\\d{4}")),
          Use.REQUEST);

  private static final ParameterRule requiredList =
      new ParameterRule(
          "CQL_FILTER",
          Control.CLIENT,
          map,
          null,
          new Constraint.OneOf(Set.of("muni=1", "muni=2")),
          Use.REQUEST,
          true);

  private static final ParameterRule tautologyDefault =
      new ParameterRule("CQL_FILTER", Control.DEFAULT, map, "1=1", Constraint.ANY, Use.REQUEST);

  private static final List<ParameterRule> commaLists =
      List.of(
          new ParameterRule(
              "ENV", Control.CLIENT, map, null, new Constraint.OneOf(Set.of("a, b")), Use.REQUEST),
          new ParameterRule(
              "ENV",
              Control.CLIENT,
              map,
              null,
              new Constraint.OneOf(Set.of("a", "b")),
              Use.REQUEST));

  private static final ParameterRule uiPattern =
      new ParameterRule(
          "_ol.*",
          Control.DENY,
          EnumSet.allOf(RuleOperation.class),
          null,
          new Constraint.Matches(Pattern.compile("_ol.*")),
          Use.UI);

  private static final EnumSet<RuleOperation> wms =
      EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO);

  private static final ParameterRule valuelessWide =
      new ParameterRule("TIME", Control.FIXED, wms, null, Constraint.ANY, Use.REQUEST);

  private static final ParameterRule timeList =
      new ParameterRule(
          "TIME", Control.CLIENT, wms, null, new Constraint.OneOf(Set.of("2024")), Use.REQUEST);

  private static final List<ParameterRule> valuelessBesideDefault =
      List.of(
          timeList,
          new ParameterRule("TIME", Control.FIXED, map, null, Constraint.ANY, Use.REQUEST),
          new ParameterRule("TIME", Control.DEFAULT, map, "1999", Constraint.ANY, Use.REQUEST));

  private static final Constraint justA = new Constraint.OneOf(Set.of("a"));

  private static final ParameterRule envDefault =
      new ParameterRule(
          "ENV",
          Control.DEFAULT,
          map,
          "t:08",
          new Constraint.OneOf(Set.of("t:08", "t:17")),
          Use.REQUEST);

  private static final ParameterRule layerDefault =
      new ParameterRule(
          "TIME",
          Control.DEFAULT,
          map,
          "2024",
          new Constraint.OneOf(Set.of("2023", "2024")),
          Use.REQUEST);

  private static final ParameterRule layerClient =
      new ParameterRule(
          "TIME", Control.CLIENT, map, null, new Constraint.OneOf(Set.of("2023")), Use.REQUEST);

  private static final ParameterRule default2020 =
      new ParameterRule("TIME", Control.DEFAULT, map, "2020", Constraint.ANY, Use.REQUEST);

  private static final ParameterRule failedRequired =
      new ParameterRule("TIME", Control.CLIENT, map, "x", Constraint.ANY, Use.REQUEST, true);

  private static final ParameterRule valuelessAll =
      new ParameterRule("TIME", Control.FIXED, wms, null, Constraint.ANY, Use.REQUEST);

  private static final List<ParameterRule> defaultAndList =
      List.of(
          new ParameterRule("TIME", Control.DEFAULT, map, "dpi:300", Constraint.ANY, Use.REQUEST),
          new ParameterRule(
              "TIME", Control.CLIENT, map, null, new Constraint.OneOf(Set.of("a")), Use.REQUEST));

  private static final ParameterRule envList =
      new ParameterRule(
          "ENV", Control.CLIENT, wms, null, new Constraint.OneOf(Set.of("c1", "c2")), Use.REQUEST);

  private static final ParameterRule refusedEnvDefault =
      new ParameterRule("ENV", Control.DEFAULT, map, "a1", Constraint.ANY, Use.REQUEST);

  private static final ParameterRule wideMuni =
      new ParameterRule("CQL_FILTER", Control.FIXED, wms, "muni=1", Constraint.ANY, Use.REQUEST);

  private static final ParameterRule muniList =
      new ParameterRule(
          "CQL_FILTER",
          Control.DEFAULT,
          map,
          "muni=1",
          new Constraint.OneOf(Set.of("muni=1", "muni=2")),
          Use.REQUEST);

  private static final ParameterRule refusedDeny =
      new ParameterRule("CQL_FILTER", Control.DENY, map, "x", Constraint.ANY, Use.REQUEST);

  private static final List<ParameterRule> denyAndRequired =
      List.of(
          new ParameterRule(
              "CQL_FILTER",
              Control.DENY,
              EnumSet.of(RuleOperation.GET_CAPABILITIES, RuleOperation.GET_MAP),
              null,
              Constraint.ANY,
              Use.REQUEST),
          new ParameterRule(
              "CQL_FILTER",
              Control.CLIENT,
              map,
              null,
              new Constraint.OneOf(Set.of("a=1")),
              Use.REQUEST,
              true),
          new ParameterRule(
              "CQL_FILTER", Control.DEFAULT, map, "a=1", Constraint.ANY, Use.REQUEST));

  private static final Set<RuleOperation> wfsGet = EnumSet.of(RuleOperation.GET_FEATURE);

  private static final List<ParameterRule> laxPair =
      List.of(
          new ParameterRule("MUNI_CODE", Control.FIXED, map, "1", Constraint.ANY, Use.REQUEST),
          new ParameterRule("MUNICODE", Control.FIXED, map, "2", Constraint.ANY, Use.REQUEST));

  private static final Set<RuleOperation> wfsAll = EnumSet.of(RuleOperation.GET_FEATURE);

  private static final ParameterRule countRange =
      new ParameterRule(
          "COUNT",
          Control.CLIENT,
          wfsAll,
          null,
          new Constraint.IntegerRange(1, 10000),
          Use.REQUEST);

  private static final Set<RuleOperation> mapAndInfo =
      EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO);

  private static final ParameterRule fixedOpt =
      new ParameterRule(
          "x_opt",
          Control.CLIENT,
          EnumSet.of(RuleOperation.GET_MAP),
          null,
          new Constraint.OneOf(Set.of("1", "2")),
          Use.REQUEST);

  private static final ParameterRule failedDeny =
      new ParameterRule(
          "x_opt",
          Control.DENY,
          EnumSet.of(RuleOperation.GET_MAP),
          "v",
          Constraint.ANY,
          Use.REQUEST);

  private static final ParameterRule cqlDeny =
      new ParameterRule("CQL_FILTER", Control.DENY, map, null, Constraint.ANY, Use.REQUEST);

  private static final List<ParameterRule> listAndRefusedDefault =
      List.of(
          new ParameterRule(
              "CQL_FILTER",
              Control.CLIENT,
              map,
              null,
              new Constraint.OneOf(Set.of("<Filter><ResourceId rid=\"a.7\"/></Filter>")),
              Use.REQUEST),
          new ParameterRule(
              "CQL_FILTER",
              Control.DEFAULT,
              map,
              "<Filter><ResourceId rid=\"a.1\"/></Filter>",
              Constraint.ANY,
              Use.REQUEST));

  private static ParameterRule rule(
      String name, Control control, String value, RuleOperation... operations) {
    return new ParameterRule(
        name,
        control,
        operations.length == 0
            ? EnumSet.allOf(RuleOperation.class)
            : EnumSet.of(operations[0], operations),
        value,
        new Constraint.Any(),
        Use.REQUEST);
  }

  private static List<QueryPair> query(String... pairs) {
    List<QueryPair> query = new ArrayList<>();
    for (int i = 0; i < pairs.length; i += 2) {
      query.add(new QueryPair(pairs[i], pairs[i + 1]));
    }
    return query;
  }

  /** A case-insensitive view of the upstream map, for checks that read one key. */
  private static Map<String, String> forwarded(Outcome outcome) {
    if (!(outcome instanceof Outcome.Forward f)) {
      return Map.of();
    }
    Map<String, String> view = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
    view.putAll(f.upstream());
    return view;
  }

  /** The checks labelled "fixed". */
  @TestFactory
  List<DynamicTest> fixedChecks() {
    check(
        "fixed: a different client value is replaced by the admin value",
        () ->
            Map.of(
                    "SERVICE",
                    "WMS",
                    "REQUEST",
                    "GetMap",
                    "VERSION",
                    "1.3.0",
                    "LAYERS",
                    "a",
                    "CQL_FILTER",
                    "muni=1")
                .equals(
                    forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "cql_filter", "1=1"),
                            List.of(),
                            List.of(filter)))));
    check(
        "fixed: a viewer FORMAT is replaced by a migrated fixed FORMAT, not refused",
        () ->
            "image/png8"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "FORMAT", "image/png"),
                                List.of(rule("FORMAT", Control.FIXED, "image/png8")),
                                List.of()))
                        .get("FORMAT")));
    check(
        "fixed: an empty admin value is sent as an empty value",
        () ->
            ""
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(rule("EXCEPTIONS", Control.FIXED, "")),
                                List.of()))
                        .get("EXCEPTIONS")));
    return checks;
  }

  /** The checks labelled "admin-only". */
  @TestFactory
  List<DynamicTest> adminOnlyChecks() {
    check(
        "admin-only: a FIXED value reaches upstream although the client never sends it",
        () ->
            "muni=1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(),
                                List.of(filter)))
                        .get("CQL_FILTER")));
    return checks;
  }

  /** The checks labelled "use". */
  @TestFactory
  List<DynamicTest> useChecks() {
    check(
        "use: a UI row is not sent upstream",
        () ->
            !forwarded(
                    apply(RuleOperation.GET_MAP, query("LAYERS", "a"), List.of(opacity), List.of()))
                .containsKey("OPACITY"));
    check(
        "use: a UI row does not touch a client value, which passes as a key no rule names",
        () ->
            "1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "opacity", "1"),
                                List.of(opacity),
                                List.of()))
                        .get("OPACITY")));
    check(
        "use: a UI row named CQL_FILTER does not open it",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "CQL_FILTER", "a=1"),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.FIXED,
                            EnumSet.allOf(RuleOperation.class),
                            "a=1",
                            new Constraint.Any(),
                            Use.UI)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "use: UI and BOTH rows are shown to the viewer, a REQUEST row is not",
        () ->
            opacity.shown()
                && rule("SRS", Control.FIXED, "EPSG:25831").shown() == false
                && new ParameterRule(
                        "SRS",
                        Control.FIXED,
                        EnumSet.allOf(RuleOperation.class),
                        "EPSG:25831",
                        new Constraint.Any(),
                        Use.BOTH)
                    .shown());
    check(
        "use: a BOTH row is sent upstream and shown",
        () ->
            "EPSG:25831"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "SRS",
                                        Control.FIXED,
                                        EnumSet.allOf(RuleOperation.class),
                                        "EPSG:25831",
                                        new Constraint.Any(),
                                        Use.BOTH)),
                                List.of()))
                        .get("SRS")));
    check(
        "use: DENY on a UI row is refused by the admin API",
        () ->
            validate(
                    new ParameterRule(
                        "TIME",
                        Control.DENY,
                        EnumSet.allOf(RuleOperation.class),
                        null,
                        new Constraint.Any(),
                        Use.UI))
                != null);
    return checks;
  }

  /** The checks labelled "client". */
  @TestFactory
  List<DynamicTest> clientChecks() {
    check(
        "client: a CLIENT value cannot hold a system variable",
        () ->
            validate(
                    new ParameterRule(
                        "muni",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "#{TERR_COD}",
                        new Constraint.OneOf(Set.of("1")),
                        Use.BOTH))
                != null);
    check(
        "client: a refused vendor key as CLIENT still needs a constraint other than ANY",
        () ->
            validate(
                    new ParameterRule(
                        "ENV",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        Constraint.ANY,
                        Use.REQUEST))
                != null);
    check(
        "client: an approved name as CLIENT may take ANY",
        () ->
            validate(
                    new ParameterRule(
                        "opacity",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        Constraint.ANY,
                        Use.REQUEST))
                == null);
    return checks;
  }

  /** The checks labelled "deny". */
  @TestFactory
  List<DynamicTest> denyChecks() {
    check(
        "deny: a baseline key denied on a layer is dropped from the upstream request",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "2024"),
                        List.of(),
                        List.of(rule("TIME", Control.DENY, null))))
                .containsKey("TIME"));
    check(
        "deny: a client value for a denied key is dropped and the request goes on",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_olSalt", "0.3"),
                        List.of(),
                        List.of(rule("_OLSALT", Control.DENY, null))))
                .containsKey("_OLSALT"));
    check(
        "deny: a denied key sent twice in different case is still refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "_olSalt", "1", "_OLSALT", "2"),
                    List.of(),
                    List.of(rule("_olSalt", Control.DENY, null)))
                instanceof Outcome.Refuse);
    check(
        "deny: a vendor key can be denied without a constraint",
        () -> validate(rule("_olSalt", Control.DENY, null)) == null);
    check(
        "deny: SLD_BODY can be denied, since nothing reaches upstream",
        () -> validate(rule("SLD_BODY", Control.DENY, null)) == null);
    check(
        "deny: a denied rule takes no value",
        () -> validate(rule("TIME", Control.DENY, "2024")) != null);
    return checks;
  }

  /** The checks labelled "deny pattern". */
  @TestFactory
  List<DynamicTest> denyPatternChecks() {
    check(
        "deny pattern: every key the pattern matches is dropped",
        () ->
            forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_olSalt", "1", "_dc", "2"),
                        List.of(underscored),
                        List.of()))
                .keySet()
                .equals(Set.of("SERVICE", "REQUEST", "VERSION", "LAYERS")));
    check(
        "deny pattern: a key it does not match passes as sent",
        () ->
            "2"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "dc", "2"),
                                List.of(underscored),
                                List.of()))
                        .get("DC")));
    check(
        "deny pattern: a key with its own rule keeps that rule, not the pattern",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "_x", "2"),
                    List.of(underscored),
                    List.of(
                        new ParameterRule(
                            "_X",
                            Control.CLIENT,
                            EnumSet.allOf(RuleOperation.class),
                            null,
                            new Constraint.OneOf(Set.of("1")),
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "deny pattern: a pattern that matches a protected key is refused",
        () ->
            validate(
                    new ParameterRule(
                        "all",
                        Control.DENY,
                        EnumSet.allOf(RuleOperation.class),
                        null,
                        new Constraint.Matches(Pattern.compile(".*", Pattern.CASE_INSENSITIVE)),
                        Use.REQUEST))
                != null);
    check(
        "deny pattern: a lower-case pattern still drops _olSalt",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_olSalt", "0.3"),
                        List.of(
                            new ParameterRule(
                                "cache busters",
                                Control.DENY,
                                EnumSet.allOf(RuleOperation.class),
                                null,
                                new Constraint.Matches(Pattern.compile("_ol.*")),
                                Use.REQUEST)),
                        List.of()))
                .containsKey("_olSalt"));
    return checks;
  }

  /** The checks labelled "group 2a". */
  @TestFactory
  List<DynamicTest> group2aChecks() {
    check(
        "group 2a: CQL_FILTER as DEFAULT with a list is accepted, with a pattern refused",
        () ->
            validate(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "a=1",
                            new Constraint.OneOf(Set.of("a=1", "a=2")),
                            Use.REQUEST))
                    == null
                && validate(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "a=1",
                            new Constraint.Matches(
                                Pattern.compile("a=\\d", Pattern.CASE_INSENSITIVE)),
                            Use.REQUEST))
                    != null);
    check(
        "group 2a: ENV as DEFAULT without a constraint is refused",
        () ->
            validate(
                    new ParameterRule(
                        "ENV",
                        Control.DEFAULT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "t:08",
                        new Constraint.Any(),
                        Use.REQUEST))
                != null);
    check(
        "group 2a: ENV as DEFAULT sends the default and refuses a value outside the list",
        () ->
            "t:08"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(
                                        new ParameterRule(
                                            "ENV",
                                            Control.DEFAULT,
                                            EnumSet.of(RuleOperation.GET_MAP),
                                            "t:08",
                                            new Constraint.OneOf(Set.of("t:08", "t:17")),
                                            Use.REQUEST)),
                                    List.of()))
                            .get("ENV"))
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", "t:99"),
                        List.of(
                            new ParameterRule(
                                "ENV",
                                Control.DEFAULT,
                                EnumSet.of(RuleOperation.GET_MAP),
                                "t:08",
                                new Constraint.OneOf(Set.of("t:08", "t:17")),
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "group 2a: VIEWPARAMS as CLIENT with a pattern is accepted; CQL_FILTER needs a list",
        () ->
            validate(
                        new ParameterRule(
                            "VIEWPARAMS",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.Matches(Pattern.compile("year:\\d{4}")),
                            Use.REQUEST))
                    == null
                && validate(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.Matches(
                                Pattern.compile("a=\\d", Pattern.CASE_INSENSITIVE)),
                            Use.REQUEST))
                    != null);
    check(
        "group 2a: CQL_FILTER fixed is accepted",
        () ->
            validate(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "a=1",
                        new Constraint.Any(),
                        Use.REQUEST))
                == null);
    return checks;
  }

  /** The checks labelled "protected". */
  @TestFactory
  List<DynamicTest> protectedChecks() {
    check(
        "protected: SLD may be fixed with use REQUEST",
        () ->
            validate(
                    new ParameterRule(
                        "SLD",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "http://styles.internal/a.sld",
                        new Constraint.Any(),
                        Use.REQUEST))
                == null);
    check(
        "protected: a fixed SLD with use BOTH is accepted",
        () ->
            validate(
                    new ParameterRule(
                        "SLD",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "http://styles.internal/a.sld",
                        new Constraint.Any(),
                        Use.BOTH))
                == null);
    return checks;
  }

  /** The checks labelled "authorize". */
  @TestFactory
  List<DynamicTest> authorizeChecks() {
    check(
        "authorize: a vendor key opened with a pattern admits a matching value",
        () ->
            forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "VIEWPARAMS", "year:2024"),
                        List.of(viewParams),
                        List.of()))
                != null);
    check(
        "authorize: the same key refuses a value outside the pattern",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "VIEWPARAMS", "year:2024;owner:2"),
                    List.of(viewParams),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "default". */
  @TestFactory
  List<DynamicTest> defaultChecks() {
    check(
        "default: the admin default is sent when the client is silent",
        () ->
            "96"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(dpi),
                                List.of()))
                        .get("DPI")));
    check(
        "default: an allowed client value replaces the default",
        () ->
            "150"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "DPI", "150"),
                                List.of(dpi),
                                List.of()))
                        .get("DPI")));
    check(
        "default: a value outside the range refuses the request",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "DPI", "9000"),
                    List.of(dpi),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "F7". */
  @TestFactory
  List<DynamicTest> f7Checks() {
    check(
        "F7: a key fixed for GetMap stays closed on GetFeatureInfo",
        () ->
            apply(
                    RuleOperation.GET_FEATURE_INFO,
                    query("LAYERS", "a", "QUERY_LAYERS", "a", "VIEWPARAMS", "owner:2"),
                    List.of(getMapOnly),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "F6". */
  @TestFactory
  List<DynamicTest> f6Checks() {
    check(
        "F6: a padded key refuses the request",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "LAYERS ", "secret"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "F6: a padded refused key cannot slip past the refuse list",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "SLD_BODY ", "x"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "layer and service". */
  @TestFactory
  List<DynamicTest> layerAndServiceChecks() {
    check(
        "layer and service: a layer row cannot loosen a value the service fixes",
        () ->
            "2024"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "TIME", "2023"),
                                    List.of(rule("TIME", Control.FIXED, "2024")),
                                    List.of(rule("TIME", Control.DEFAULT, "2024"))))
                            .get("TIME"))
                && validate(
                        List.of(rule("TIME", Control.FIXED, "2024")),
                        List.of(rule("TIME", Control.DEFAULT, "2024")))
                    != null);
    check(
        "layer and service: a layer CLIENT row cannot widen a fixed CQL_FILTER",
        () ->
            "muni=1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                                List.of(filter),
                                List.of(
                                    new ParameterRule(
                                        "CQL_FILTER",
                                        Control.CLIENT,
                                        EnumSet.allOf(RuleOperation.class),
                                        null,
                                        new Constraint.Matches(Pattern.compile("muni=\\d")),
                                        Use.REQUEST))))
                        .get("CQL_FILTER")));
    check(
        "layer and service: a layer may fix another value, as in 1.3.0",
        () ->
            "2023"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(rule("TIME", Control.FIXED, "2024")),
                                List.of(rule("TIME", Control.FIXED, "2023"))))
                        .get("TIME")));
    return checks;
  }

  /** The checks labelled "guard". */
  @TestFactory
  List<DynamicTest> guardChecks() {
    check(
        "guard: SLD_BODY cannot be opened to clients",
        () -> validate(rule("SLD_BODY", Control.CLIENT, null)) != null);
    check(
        "guard: SLD can still be fixed by the admin",
        () -> validate(rule("SLD", Control.FIXED, "https://styles.example/a.sld")) == null);
    check("guard: FIXED needs a value", () -> validate(rule("ENV", Control.FIXED, null)) != null);
    check(
        "guard: STYLES can be fixed by the admin, overriding the layer's style settings",
        () -> validate(rule("STYLES", Control.FIXED, "default")) == null);
    return checks;
  }

  /** The checks labelled "refuse list". */
  @TestFactory
  List<DynamicTest> refuseListChecks() {
    for (String vendor :
        List.of("CQL_FILTER", "FEATUREID", "VIEWPARAMS", "ENV", "MAP", "SLD_BODY", "RESOLVE")) {
      check(
          "refuse list: " + vendor + " is refused with no admin rule",
          () ->
              apply(RuleOperation.GET_MAP, query("LAYERS", "a", vendor, "x"), List.of(), List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "refuse list: ENV with no rule is refused",
        () ->
            apply(RuleOperation.GET_MAP, query("LAYERS", "a", "ENV", "x"), List.of(), List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "implicit approval". */
  @TestFactory
  List<DynamicTest> implicitApprovalChecks() {
    for (String vendor :
        List.of("DPI", "MAP_RESOLUTION", "LEGEND_OPTIONS", "BUFFER", "_dc", "SOME_NEW_KEY")) {
      check(
          "implicit approval: " + vendor + " passes as sent with no admin rule",
          () ->
              "7"
                  .equals(
                      forwarded(
                              apply(
                                  RuleOperation.GET_MAP,
                                  query("LAYERS", "a", vendor, "7"),
                                  List.of(),
                                  List.of()))
                          .get(vendor.toUpperCase(Locale.ROOT))));
    }
    return checks;
  }

  /** The checks labelled "columns". */
  @TestFactory
  List<DynamicTest> columnsChecks() {
    check(
        "columns: a safe key passes untouched while other keys have rows",
        () ->
            "7"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "DPI", "7"),
                                List.of(dpiDefault, rule("_olSalt", Control.DENY, null)),
                                List.of()))
                        .get("DPI")));
    check(
        "columns: DEFAULT with a pattern sends the default when the client is silent",
        () ->
            "dpi:96"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(dpiDefault),
                                List.of()))
                        .get("FORMAT_OPTIONS")));
    check(
        "columns: DEFAULT with a pattern passes a matching client value",
        () ->
            "dpi:180"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:180"),
                                List.of(dpiDefault),
                                List.of()))
                        .get("FORMAT_OPTIONS")));
    check(
        "columns: DEFAULT with a pattern refuses a value outside it",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:2000"),
                    List.of(dpiDefault),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "group 2b". */
  @TestFactory
  List<DynamicTest> group2bChecks() {
    check(
        "group 2b: FORMAT_OPTIONS passes without callback",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:180"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "group 2b: FORMAT_OPTIONS with callback is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "format_options", "CALLBACK:alert"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "group 2". */
  @TestFactory
  List<DynamicTest> group2Checks() {
    check(
        "group 2: a vendor key cannot be opened to any value",
        () -> validate(rule("VIEWPARAMS", Control.CLIENT, null)) != null);
    check(
        "group 2: MapServer MAP can be pinned by the admin",
        () -> validate(rule("MAP", Control.FIXED, "/maps/public.map")) == null);
    return checks;
  }

  /** The checks labelled "group 1". */
  @TestFactory
  List<DynamicTest> group1Checks() {
    check(
        "group 1: RESOLVE cannot be opened to clients",
        () -> validate(rule("RESOLVE", Control.CLIENT, null)) != null);
    return checks;
  }

  /** The checks labelled "group 3". */
  @TestFactory
  List<DynamicTest> group3Checks() {
    check(
        "group 3: WIDTH passes as sent with no admin rule",
        () ->
            "20000"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "WIDTH", "20000"),
                                List.of(),
                                List.of()))
                        .get("WIDTH")));
    check(
        "group 3: an admin range on WIDTH refuses a value outside it",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "WIDTH", "20000"),
                    List.of(
                        new ParameterRule(
                            "WIDTH",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.IntegerRange(1, 4096),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "group 3: FORMAT image/png passes with no admin rule",
        () ->
            forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query(
                            "LAYERS", "a", "FORMAT", "image/png", "WIDTH", "256", "HEIGHT", "256"),
                        List.of(),
                        List.of()))
                != null);
    check(
        "group 3: INFO_FORMAT text/html passes with no admin rule (decision 4)",
        () ->
            apply(
                    RuleOperation.GET_FEATURE_INFO,
                    query("LAYERS", "a", "QUERY_LAYERS", "a", "INFO_FORMAT", "text/html"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "group 3: an admin can widen INFO_FORMAT on one service",
        () ->
            forwarded(
                    apply(
                        RuleOperation.GET_FEATURE_INFO,
                        query("LAYERS", "a", "QUERY_LAYERS", "a", "INFO_FORMAT", "text/html"),
                        List.of(
                            new ParameterRule(
                                "INFO_FORMAT",
                                Control.CLIENT,
                                EnumSet.of(RuleOperation.GET_FEATURE_INFO),
                                null,
                                new Constraint.OneOf(Set.of("text/html", "text/xml")),
                                Use.REQUEST)),
                        List.of()))
                != null);
    for (String[] pair :
        List.of(
            new String[] {"FORMAT", "image/png8"},
            new String[] {"TRANSPARENT", "True"},
            new String[] {"FEATURE_COUNT", "100000"})) {
      check(
          "group 3: " + pair[0] + "=" + pair[1] + " passes with no admin rule",
          () ->
              apply(
                      RuleOperation.GET_FEATURE_INFO,
                      query("QUERY_LAYERS", "a", pair[0], pair[1]),
                      List.of(),
                      List.of())
                  instanceof Outcome.Forward);
    }
    check(
        "group 3: WFS COUNT and OUTPUTFORMAT pass with no admin rule",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "COUNT", "1000000", "OUTPUTFORMAT", "shape-zip"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    return checks;
  }

  /** The checks labelled "VERSION". */
  @TestFactory
  List<DynamicTest> versionChecks() {
    check(
        "VERSION: the platform sets the type's version when the client sends none",
        () ->
            "1.3.0"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP, query("LAYERS", "a"), List.of(), List.of()))
                        .get("VERSION")));
    check(
        "VERSION: the same version from the client is accepted",
        () ->
            "1.1.1"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS_1_1_1,
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "version", "1.1.1"),
                                List.of(),
                                List.of()))
                        .get("VERSION")));
    check(
        "VERSION: a client asking for another version than the type's is refused",
        () ->
            apply(
                    ServiceType.WMS,
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "VERSION", "1.1.1"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "VERSION: GetCapabilities at 1.3.0 reaches a WMS 1.1.1 service as 1.1.1",
        () ->
            "1.1.1"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS_1_1_1,
                                RuleOperation.GET_CAPABILITIES,
                                query("VERSION", "1.3.0"),
                                List.of(),
                                List.of()))
                        .get("VERSION")));
    check(
        "VERSION: DescribeLayer is always sent as 1.1.1",
        () ->
            "1.1.1"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS,
                                RuleOperation.DESCRIBE_LAYER,
                                query("LAYERS", "a", "VERSION", "1.1.1"),
                                List.of(),
                                List.of()))
                        .get("VERSION")));
    check(
        "VERSION: an admin rule on VERSION is refused; the type carries it",
        () -> validate(rule("VERSION", Control.FIXED, "1.1.1")) != null);
    return checks;
  }

  /** The checks labelled "type". */
  @TestFactory
  List<DynamicTest> typeChecks() {
    check(
        "type: SRS is not a WMS 1.3.0 key, so a DENY pattern drops it there, not on 1.1.1",
        () ->
            !forwarded(
                        apply(
                            ServiceType.WMS,
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "SRS", "x"),
                            List.of(dropSrs),
                            List.of()))
                    .containsKey("SRS")
                && "x"
                    .equals(
                        forwarded(
                                apply(
                                    ServiceType.WMS_1_1_1,
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "SRS", "x"),
                                    List.of(dropSrs),
                                    List.of()))
                            .get("SRS")));
    check(
        "type: a task gets no VERSION",
        () ->
            !forwarded(apply(RuleOperation.TASK, query(), List.of(), List.of()))
                .containsKey("VERSION"));
    return checks;
  }

  /** The checks labelled "task". */
  @TestFactory
  List<DynamicTest> taskChecks() {
    check(
        "task: an undeclared client parameter refuses the request",
        () ->
            apply(
                    RuleOperation.TASK,
                    query("municipi", "08019", "year", "2024"),
                    List.of(),
                    List.of(municipi, owner))
                instanceof Outcome.Refuse);
    check(
        "task: a client value for a FIXED name is replaced by the admin value",
        () ->
            "#{USER_ID}"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.TASK,
                                query("municipi", "08019", "owner", "2"),
                                List.of(),
                                List.of(municipi, owner)))
                        .get("OWNER")));
    check(
        "task: a declared parameter outside its pattern is refused",
        () ->
            apply(
                    RuleOperation.TASK,
                    query("municipi", "../x"),
                    List.of(),
                    List.of(municipi, owner))
                instanceof Outcome.Refuse);
    check(
        "task: a declared name matches whatever its case and binds under the declared name",
        () ->
            apply(
                        RuleOperation.TASK,
                        query("MUNICIPI", "08019"),
                        List.of(),
                        List.of(municipi, owner))
                    instanceof Outcome.Forward f
                && "08019".equals(f.upstream().get("municipi")));
    check(
        "task: one name sent twice in different case is refused",
        () ->
            apply(
                    RuleOperation.TASK,
                    query("municipi", "08019", "Municipi", "08020"),
                    List.of(),
                    List.of(municipi, owner))
                instanceof Outcome.Refuse);
    check(
        "task: a FIXED parameter cannot be shown in the viewer",
        () ->
            validate(
                    new ParameterRule(
                        "owner",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.TASK),
                        "#{USER_ID}",
                        new Constraint.Any(),
                        Use.BOTH))
                != null);
    return checks;
  }

  /** The checks labelled "twice". */
  @TestFactory
  List<DynamicTest> twiceChecks() {
    check(
        "twice: two rules with one name, any case, on the same operations are refused",
        () ->
            validate(
                    List.of(
                        rule("FORMAT", Control.FIXED, "image/png", RuleOperation.GET_FEATURE_INFO),
                        rule(
                            "format", Control.FIXED, "image/jpeg", RuleOperation.GET_FEATURE_INFO)))
                != null);
    check(
        "twice: a protocol row and an operation row may share a name, as in 1.3.0",
        () -> validate(List.of(wmsFormat, infoFormat)) == null);
    check(
        "twice: the operation row wins on its operation, whatever the row order",
        () ->
            "info-value"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_FEATURE_INFO,
                                    query("QUERY_LAYERS", "a"),
                                    List.of(wmsFormat, infoFormat),
                                    List.of()))
                            .get("FORMAT"))
                && "info-value"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_FEATURE_INFO,
                                    query("QUERY_LAYERS", "a"),
                                    List.of(infoFormat, wmsFormat),
                                    List.of()))
                            .get("FORMAT"))
                && "wms-value"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(infoFormat, wmsFormat),
                                    List.of()))
                            .get("FORMAT")));
    check(
        "twice: the same name on disjoint operations is two rules",
        () ->
            validate(
                    List.of(
                        rule("FORMAT", Control.FIXED, "image/png", RuleOperation.GET_MAP),
                        rule(
                            "FORMAT", Control.FIXED, "image/jpeg", RuleOperation.GET_FEATURE_INFO)))
                == null);
    check(
        "twice: a client key sent twice in different case is refused",
        () ->
            apply(RuleOperation.GET_MAP, query("LAYERS", "a", "Layers", "b"), List.of(), List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "callback". */
  @TestFactory
  List<DynamicTest> callbackChecks() {
    for (String control : List.of("CLIENT", "DEFAULT")) {
      ParameterRule open =
          new ParameterRule(
              "FORMAT_OPTIONS",
              Control.valueOf(control),
              EnumSet.of(RuleOperation.GET_MAP),
              control.equals("DEFAULT") ? "dpi:96" : null,
              Constraint.ANY,
              Use.REQUEST);
      check(
          "callback: refused under a " + control + " row with no constraint",
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:96;callback:x"),
                      List.of(open),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "callback: refused with a space before the colon",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_OPTIONS", "callback :x"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "key". */
  @TestFactory
  List<DynamicTest> keyChecks() {
    for (String key :
        List.of(
            "SLD\u00a0",
            "\u00a0SLD",
            "SLD\u0085",
            "SLD\u200b",
            "SLD\u00ad",
            "SLD\ufeff",
            "CQL_FILTER\t")) {
      check(
          "key: "
              + key.codePoints()
                  .mapToObj(c -> c < 0x7f ? Character.toString(c) : String.format("\\u%04x", c))
                  .reduce("", String::concat)
              + " is refused, not approved",
          () ->
              apply(RuleOperation.GET_MAP, query("LAYERS", "a", key, "x"), List.of(), List.of())
                  instanceof Outcome.Refuse);
    }
    return checks;
  }

  /**
   * The checks labelled "open rows that the admin API refuses do not open anything at resolution".
   */
  @TestFactory
  List<DynamicTest> openRowsThatTheAdminAPIRefusesDoNotOpenAnythingAtResolutionChecks() {
    check(
        "open rows that the admin API refuses do not open anything at resolution",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "SLD_BODY", "<x/>"),
                        List.of(rule("SLD_BODY", Control.CLIENT, null)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "VIEWPARAMS", "owner:2"),
                        List.of(
                            new ParameterRule(
                                "VIEWPARAMS",
                                Control.CLIENT,
                                EnumSet.of(RuleOperation.GET_MAP),
                                null,
                                new Constraint.Matches(Pattern.compile(".+")),
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "constraint". */
  @TestFactory
  List<DynamicTest> constraintChecks() {
    for (String pattern : List.of(".*", ".+", "(?s).+", "[\\s\\S]*", "[\\s\\S]+", "\\S+.*|.*")) {
      check(
          "constraint: group 2a pattern " + pattern + " is refused as any value",
          () ->
              validate(
                      new ParameterRule(
                          "VIEWPARAMS",
                          Control.CLIENT,
                          EnumSet.of(RuleOperation.GET_MAP),
                          null,
                          new Constraint.Matches(Pattern.compile(pattern)),
                          Use.REQUEST))
                  != null);
    }
    check(
        "constraint: a pattern that admits the empty value is refused on any key",
        () ->
            validate(
                    new ParameterRule(
                        "DPI",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.Matches(Pattern.compile("\\d*")),
                        Use.REQUEST))
                != null);
    check(
        "constraint: a DEFAULT outside its own list is refused",
        () ->
            validate(
                    new ParameterRule(
                        "ENV",
                        Control.DEFAULT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "t:99",
                        new Constraint.OneOf(Set.of("t:08", "t:17")),
                        Use.REQUEST))
                != null);
    check(
        "constraint: an empty list is refused",
        () ->
            validate(
                    new ParameterRule(
                        "ENV",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.OneOf(Set.of()),
                        Use.REQUEST))
                != null);
    check(
        "constraint: a range with min above max is refused",
        () ->
            validate(
                    new ParameterRule(
                        "DPI",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.IntegerRange(5, 1),
                        Use.REQUEST))
                != null);
    check(
        "constraint: a list compares values exactly, so T:08 is not t:08",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "ENV", "T:08"),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.OneOf(Set.of("t:08")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "repeat". */
  @TestFactory
  List<DynamicTest> repeatChecks() {
    check(
        "repeat: a fixed key sent twice in different case is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "cql_filter", "1", "CQL_FILTER", "2"),
                    List.of(filter),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "repeat: SERVICE sent twice in different case is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "SERVICE", "WMS", "service", "WFS"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "platform". */
  @TestFactory
  List<DynamicTest> platformChecks() {
    check(
        "platform: REQUEST must name the operation",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "REQUEST", "Transaction"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "platform: SERVICE and REQUEST are set upstream from the operation",
        () ->
            "GetMap"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "request", "getmap"),
                                List.of(),
                                List.of()))
                        .get("REQUEST")));
    check(
        "platform: no row may name REQUEST or LAYERS, and one that exists does nothing",
        () ->
            validate(rule("REQUEST", Control.FIXED, "GetFeatureInfo")) != null
                && validate(rule("LAYERS", Control.FIXED, "other")) != null
                && "a"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(rule("LAYERS", Control.FIXED, "other")),
                                    List.of()))
                            .get("LAYERS")));
    return checks;
  }

  /** The checks labelled "spelling". */
  @TestFactory
  List<DynamicTest> spellingChecks() {
    check(
        "spelling: client keys reach upstream as the client spelled them",
        () ->
            spelled instanceof Outcome.Forward f
                && f.upstream().containsKey("TileMatrix")
                && f.upstream().containsKey("dc"));
    return checks;
  }

  /** The checks labelled "legacy". */
  @TestFactory
  List<DynamicTest> legacyChecks() {
    check(
        "legacy: a stored row whose name is not an OGC name refuses its operation, not a crash",
        () ->
            apply(
                    RuleOperation.GET_FEATURE_INFO,
                    query("QUERY_LAYERS", "a"),
                    List.of(legacy),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "legacy: the same row migrated to use UI has no request effect",
        () ->
            apply(
                        RuleOperation.GET_FEATURE_INFO,
                        query("QUERY_LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "INFO (GFI)",
                                Control.FIXED,
                                EnumSet.of(RuleOperation.GET_FEATURE_INFO),
                                "v",
                                Constraint.ANY,
                                Use.UI)),
                        List.of())
                    instanceof Outcome.Forward f
                && !f.upstream().containsKey("INFO (GFI)"));
    check(
        "legacy: the admin API refuses a new row with such a name", () -> validate(legacy) != null);
    return checks;
  }

  /** The checks labelled "review 1". */
  @TestFactory
  List<DynamicTest> review1Checks() {
    check(
        "review 1: a lower-case DENY pattern that matches SLD_BODY is refused by the admin API",
        () -> validate(lowerSld) != null);
    check(
        "review 1: a stored pattern row that matches SLD_BODY leaves it refused, not dropped",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "SLD_BODY", "<x/>"),
                        List.of(lowerSld),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "SLD", "http://x/a.sld"),
                        List.of(
                            new ParameterRule(
                                "all",
                                Control.DENY,
                                EnumSet.allOf(RuleOperation.class),
                                null,
                                new Constraint.Matches(Pattern.compile(".*")),
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "review 1: a lower-case pattern that matches LAYER is refused, and LAYER still passes",
        () ->
            validate(
                        new ParameterRule(
                            "layer",
                            Control.DENY,
                            EnumSet.allOf(RuleOperation.class),
                            null,
                            new Constraint.Matches(Pattern.compile("layer")),
                            Use.REQUEST))
                    != null
                && "a"
                    .equals(
                        forwarded(
                                apply(
                                    ServiceType.WMTS,
                                    RuleOperation.GET_TILE,
                                    query("LAYER", "a"),
                                    List.of(
                                        new ParameterRule(
                                            "layer",
                                            Control.DENY,
                                            EnumSet.allOf(RuleOperation.class),
                                            null,
                                            new Constraint.Matches(Pattern.compile("layer")),
                                            Use.REQUEST)),
                                    List.of()))
                            .get("LAYER")));
    return checks;
  }

  /** The checks labelled "review 2". */
  @TestFactory
  List<DynamicTest> review2Checks() {
    check(
        "review 2: a client value holding a system variable is refused, with or without a row",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "#{USER_ID}"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", "terr:#{TERR_ID}"),
                        List.of(
                            new ParameterRule(
                                "ENV",
                                Control.CLIENT,
                                EnumSet.of(RuleOperation.GET_MAP),
                                null,
                                new Constraint.Matches(Pattern.compile("terr:.{1,12}")),
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.TASK,
                        query("municipi", "#{USER_ID}"),
                        List.of(),
                        List.of(municipi))
                    instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "review 3". */
  @TestFactory
  List<DynamicTest> review3Checks() {
    for (RuleOperation operation : List.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE)) {
      check(
          "review 3: FILTER beside a fixed CQL_FILTER is refused on " + operation,
          () ->
              apply(
                      operation,
                      query(
                          operation == RuleOperation.GET_MAP ? "LAYERS" : "TYPENAMES",
                          "a",
                          "FILTER",
                          "<Filter/>"),
                      List.of(),
                      List.of(filter))
                  instanceof Outcome.Refuse);
    }
    check(
        "review 3: RESOURCEID beside a service-fixed CQL_FILTER is refused",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "RESOURCEID", "a.1"),
                    List.of(filter),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "review 3: FILTER with no fixed filter passes as a baseline key",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "FILTER", "<Filter/>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    return checks;
  }

  /** The checks labelled "review 4". */
  @TestFactory
  List<DynamicTest> review4Checks() {
    check(
        "review 4: an operation row cannot loosen a protocol FIXED row on the same level",
        () ->
            "image/png"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "FORMAT", "image/jpeg"),
                                    List.of(wmsPng, getMapClient),
                                    List.of()))
                            .get("FORMAT"))
                && validate(List.of(wmsPng, getMapClient)) != null);
    check(
        "review 4: an operation FIXED row still replaces a protocol FIXED row",
        () ->
            validate(
                    List.of(
                        wmsPng, rule("FORMAT", Control.FIXED, "image/png8", RuleOperation.GET_MAP)))
                == null);
    check(
        "review 4: a layer FIXED row replaces the service rows in force on the operation",
        () ->
            "t:17"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    rule(
                                        "ENV",
                                        Control.FIXED,
                                        "t:08",
                                        RuleOperation.GET_MAP,
                                        RuleOperation.GET_FEATURE_INFO),
                                    rule("ENV", Control.FIXED, "t:12", RuleOperation.GET_MAP)),
                                List.of(rule("ENV", Control.FIXED, "t:17", RuleOperation.GET_MAP))))
                        .get("ENV")));
    return checks;
  }

  /** The checks labelled "review 5". */
  @TestFactory
  List<DynamicTest> review5Checks() {
    check(
        "review 5: FIXED and DENY rows take no client values allowed",
        () ->
            validate(
                        new ParameterRule(
                            "TIME",
                            Control.FIXED,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "2024",
                            new Constraint.OneOf(Set.of("2024")),
                            Use.REQUEST))
                    != null
                && validate(
                        new ParameterRule(
                            "TIME",
                            Control.DENY,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.OneOf(Set.of("2024")),
                            Use.REQUEST))
                    != null);
    check(
        "review 5: a CLIENT request row takes no value; a CLIENT BOTH row may",
        () ->
            validate(
                        new ParameterRule(
                            "DPI",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "96",
                            Constraint.ANY,
                            Use.REQUEST))
                    != null
                && validate(
                        new ParameterRule(
                            "DPI",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "96",
                            Constraint.ANY,
                            Use.BOTH))
                    == null);
    check(
        "review 5: a protected key fixed with use UI is refused",
        () ->
            validate(
                    new ParameterRule(
                        "SLD",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "http://x/a.sld",
                        Constraint.ANY,
                        Use.UI))
                != null);
    check(
        "F8: a WFS service may declare its type namespaces in a FIXED NAMESPACES row",
        () ->
            validate(
                    new ParameterRule(
                        "NAMESPACES",
                        Control.FIXED,
                        EnumSet.of(RuleOperation.GET_FEATURE),
                        "xmlns(ns,http://roads.example)",
                        Constraint.ANY,
                        Use.REQUEST))
                == null);
    return checks;
  }

  /** The checks labelled "review 6". */
  @TestFactory
  List<DynamicTest> review6Checks() {
    check(
        "review 6: on a 1.3.1 WMS type a FIXED VERSION row applies, as in 1.3.0",
        () ->
            "1.1.1"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS_STORED,
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "VERSION", "1.3.0"),
                                List.of(version111),
                                List.of()))
                        .get("VERSION")));
    check(
        "review 6: on a 1.3.1 WMS type a client VERSION passes when no row names it",
        () ->
            "1.1.1"
                    .equals(
                        forwarded(
                                apply(
                                    ServiceType.WMS_STORED,
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "VERSION", "1.1.1"),
                                    List.of(),
                                    List.of()))
                            .get("VERSION"))
                && !forwarded(
                        apply(
                            ServiceType.WMS_STORED,
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(),
                            List.of()))
                    .containsKey("VERSION"));
    return checks;
  }

  /** The checks labelled "review 7". */
  @TestFactory
  List<DynamicTest> review7Checks() {
    check(
        "review 7: a silent CLIENT task parameter binds an empty value",
        () ->
            apply(RuleOperation.TASK, query(), List.of(), List.of(municipi))
                    instanceof Outcome.Forward f
                && "".equals(f.upstream().get("municipi")));
    check(
        "review 7: a required CLIENT task parameter with no value refuses the request",
        () ->
            apply(
                    RuleOperation.TASK,
                    query(),
                    List.of(),
                    List.of(
                        new ParameterRule(
                            "municipi",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.TASK),
                            null,
                            municipi.constraint(),
                            Use.BOTH,
                            true)))
                instanceof Outcome.Refuse);
    check(
        "review 7: only a CLIENT row can be required",
        () ->
            validate(
                    new ParameterRule(
                        "TIME",
                        Control.DEFAULT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "2024",
                        Constraint.ANY,
                        Use.REQUEST,
                        true))
                != null);
    for (String name : List.of("layer", "request", "service", "version", "typename", "style")) {
      ParameterRule declared =
          new ParameterRule(
              name, Control.CLIENT, EnumSet.of(RuleOperation.TASK), null, Constraint.ANY, Use.BOTH);
      check(
          "review 7: a task may declare " + name,
          () ->
              validate(declared) == null
                  && apply(RuleOperation.TASK, query(name, "x"), List.of(), List.of(declared))
                      instanceof Outcome.Forward f
                  && "x".equals(f.upstream().get(name)));
    }
    return checks;
  }

  /** The checks labelled "review 8". */
  @TestFactory
  List<DynamicTest> review8Checks() {
    for (String[] ask :
        List.of(
            new String[] {"GET_MAP", "LAYERS", "a,secret"},
            new String[] {"GET_FEATURE_INFO", "QUERY_LAYERS", "secret"},
            new String[] {"GET_LEGEND_GRAPHIC", "LAYER", "secret"},
            new String[] {"GET_FEATURE", "TYPENAME", "secret"})) {
      RuleOperation operation = RuleOperation.valueOf(ask[0]);
      check(
          "review 8: " + ask[1] + "=" + ask[2] + " outside the grant is refused",
          () ->
              apply(
                      defaultFor(operation),
                      operation,
                      query(ask[1], ask[2]),
                      grant,
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "review 8: granted layer names pass as sent",
        () ->
            "a,b"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS,
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a,b"),
                                grant,
                                List.of(),
                                List.of()))
                        .get("LAYERS")));
    return checks;
  }

  /** The checks labelled "review 9". */
  @TestFactory
  List<DynamicTest> review9Checks() {
    check(
        "review 9: an exact-case repeat is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "ENV", "t:08", "ENV", "t:17"),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.OneOf(Set.of("t:08", "t:17")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "review 10". */
  @TestFactory
  List<DynamicTest> review10Checks() {
    for (String value : List.of("１００", "+0100", "٥٠", " 100")) {
      check(
          "review 10: a range refuses "
              + value
                  .codePoints()
                  .mapToObj(c -> c < 0x7f ? Character.toString(c) : String.format("\\u%04x", c))
                  .reduce("", String::concat),
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", "WIDTH", value),
                      List.of(width),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    return checks;
  }

  /** The checks labelled "review 11". */
  @TestFactory
  List<DynamicTest> review11Checks() {
    check(
        "review 11: an admin value holding callback: is refused and never sent",
        () ->
            validate(callbackDefault) != null
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(callbackDefault),
                            List.of()))
                    .containsKey("FORMAT_OPTIONS")
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(rule("FORMAT_OPTIONS", Control.FIXED, "callback:alert")),
                            List.of()))
                    .containsKey("FORMAT_OPTIONS"));
    return checks;
  }

  /** The checks labelled "review 12". */
  @TestFactory
  List<DynamicTest> review12Checks() {
    check(
        "review 12: a key with no value is read as an empty value, not a crash",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", null, "FORMAT_OPTIONS", null, "SERVICE", null),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "FORMAT_OPTIONS", null),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    return checks;
  }

  /** The checks labelled "review 13". */
  @TestFactory
  List<DynamicTest> review13Checks() {
    for (String pattern : List.of("(?s).{1,5}", ".{1,8}", "INCLUDE|muni=\\d")) {
      check(
          "review 13: group 2a pattern " + pattern + " admits a tautology and is refused",
          () ->
              validate(
                      new ParameterRule(
                          "CQL_FILTER",
                          Control.CLIENT,
                          EnumSet.of(RuleOperation.GET_MAP),
                          null,
                          new Constraint.Matches(Pattern.compile(pattern)),
                          Use.REQUEST))
                  != null);
    }
    check(
        "review 13: a group 2a list holding a tautology is refused",
        () ->
            validate(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.OneOf(Set.of("muni=1", "1=1")),
                        Use.REQUEST))
                != null);
    return checks;
  }

  /** The checks labelled "review". */
  @TestFactory
  List<DynamicTest> reviewChecks() {
    check(
        "review: a stored row named with padding refuses its operation, never trimmed",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(rule("Request ", Control.FIXED, "GetFeatureInfo")),
                    List.of())
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "round 3". */
  @TestFactory
  List<DynamicTest> round3Checks() {
    // Third adversarial review of d2a8f27d6: one check per verified finding.
    for (String[] ask :
        List.of(
            new String[] {"GET_FEATURE", "RESOURCEID", "secret.1"},
            new String[] {"GET_FEATURE", "FILTER", "<fes:ResourceId rid=\"secret.1\"/>"},
            new String[] {"DESCRIBE_FEATURE_TYPE", "OUTPUTFORMAT", "application/gml+xml"},
            new String[] {"GET_MAP", "WIDTH", "1"})) {
      RuleOperation operation = RuleOperation.valueOf(ask[0]);
      check(
          "round 3, 1: " + operation + " naming no granted layer is refused (" + ask[1] + ")",
          () ->
              apply(operation, query(ask[1], ask[2]), List.of(), List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 3, 1: RESOURCEID of a type outside the grant is refused beside a granted type",
        () ->
            apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "RESOURCEID", "a.1,secret.1"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("RESOURCEID", "a.1,a.2"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    for (String name :
        List.of(
            "env",
            "map",
            "sld",
            "resolve",
            "cql_filter",
            "resourceid",
            "format_options",
            "població",
            "codi municipi")) {
      ParameterRule declared =
          new ParameterRule(
              name, Control.CLIENT, EnumSet.of(RuleOperation.TASK), null, Constraint.ANY, Use.BOTH);
      check(
          "round 3, 2: a task may declare and bind " + name,
          () ->
              validate(declared) == null
                  && apply(
                          RuleOperation.TASK,
                          query(name, "callback:x"),
                          List.of(),
                          List.of(declared, owner))
                      instanceof Outcome.Forward f
                  && "callback:x".equals(f.upstream().get(name)));
    }
    check(
        "round 3, 2: a silent DEFAULT task parameter named env binds its default",
        () ->
            apply(
                        RuleOperation.TASK,
                        query(),
                        List.of(),
                        List.of(
                            new ParameterRule(
                                "env",
                                Control.DEFAULT,
                                EnumSet.of(RuleOperation.TASK),
                                "pre",
                                Constraint.ANY,
                                Use.BOTH)))
                    instanceof Outcome.Forward f
                && "pre".equals(f.upstream().get("env")));
    check(
        "round 3, 2: a task key with a control character is still refused",
        () ->
            apply(RuleOperation.TASK, query("municipi\u0000", "1"), List.of(), List.of(municipi))
                instanceof Outcome.Refuse);
    check(
        "round 3, 3: on a 1.3.1 type the admin API accepts a VERSION row; on 1.4.0 it refuses",
        () -> validate(version111, ServiceType.WMS_STORED) == null && validate(version111) != null);
    for (String value :
        List.of(
            "include",
            "Include",
            "1 = 1",
            "2=2",
            "muni=muni",
            "'a'='a'",
            "1<>2",
            "muni=1 OR 1=1",
            "(1=1)",
            "true")) {
      check(
          "round 3, 4: a CQL_FILTER list holding [" + value + "] is refused",
          () ->
              validate(
                      new ParameterRule(
                          "CQL_FILTER",
                          Control.CLIENT,
                          EnumSet.of(RuleOperation.GET_MAP),
                          null,
                          new Constraint.OneOf(Set.of("muni=1", value)),
                          Use.REQUEST))
                  != null);
    }
    for (String pattern :
        List.of("muni=.*", "muni=\\d+( (AND|OR) \\w+=\\w+)*", "include|owner=\\d")) {
      check(
          "round 3, 4: a CQL_FILTER pattern " + pattern + " is refused",
          () ->
              validate(
                      new ParameterRule(
                          "CQL_FILTER",
                          Control.CLIENT,
                          EnumSet.of(RuleOperation.GET_MAP),
                          null,
                          new Constraint.Matches(Pattern.compile(pattern)),
                          Use.REQUEST))
                  != null);
    }
    check(
        "round 3, 4: a stored CQL_FILTER pattern row opens nothing at resolution",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "CQL_FILTER", "muni=1 OR 1=1"),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.Matches(Pattern.compile("muni=.*")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 3, 4: a CQL_FILTER list of plain filters is accepted",
        () ->
            validate(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.OneOf(Set.of("muni=1", "muni=2 OR muni=3")),
                        Use.REQUEST))
                == null);
    check(
        "round 3, 5: a required parameter sent empty, or with no value, is refused",
        () ->
            apply(RuleOperation.TASK, query("municipi", ""), List.of(), List.of(requiredMuni))
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.TASK,
                        query("municipi", null),
                        List.of(),
                        List.of(requiredMuni))
                    instanceof Outcome.Refuse);
    for (String pattern : List.of("(?-i)_ol.*", "(?-i)_OL.*", "(?-i)_olSalt")) {
      check(
          "round 3, 6: a stored " + pattern + " never lets _olSalt through: the request is refused",
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", "_olSalt", "0.3"),
                      List.of(
                          new ParameterRule(
                              "cache busters",
                              Control.DENY,
                              EnumSet.allOf(RuleOperation.class),
                              null,
                              new Constraint.Matches(Pattern.compile(pattern)),
                              Use.REQUEST)),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 3, 6: an inline (?-i) pattern matching sld_body is refused by the admin API",
        () ->
            validate(
                    new ParameterRule(
                        "x",
                        Control.DENY,
                        EnumSet.allOf(RuleOperation.class),
                        null,
                        new Constraint.Matches(Pattern.compile("(?-i)sld.*")),
                        Use.REQUEST))
                != null);
    for (Control control : List.of(Control.CLIENT, Control.DEFAULT)) {
      ParameterRule limited =
          new ParameterRule(
              "CQL_FILTER",
              control,
              EnumSet.of(RuleOperation.GET_FEATURE),
              control == Control.DEFAULT ? "muni=1" : null,
              new Constraint.OneOf(Set.of("muni=1", "muni=2")),
              Use.REQUEST);
      check(
          "round 3, 7: FILTER beside a " + control + " CQL_FILTER with a list is refused",
          () ->
              apply(
                          RuleOperation.GET_FEATURE,
                          query("TYPENAMES", "a", "FILTER", "<Filter>other</Filter>"),
                          List.of(limited),
                          List.of())
                      instanceof Outcome.Refuse
                  && apply(
                          RuleOperation.GET_FEATURE,
                          query("TYPENAMES", "a", "CQL_FILTER", "muni=2"),
                          List.of(limited),
                          List.of())
                      instanceof Outcome.Forward);
    }
    return checks;
  }

  /** The checks labelled "stored types". */
  @TestFactory
  List<DynamicTest> storedTypesChecks() {
    check(
        "stored types: a VERSION row on a 1.3.1 WFS or WMTS service is an ordinary row",
        () ->
            validate(
                        new ParameterRule(
                            "VERSION",
                            Control.FIXED,
                            EnumSet.of(RuleOperation.GET_FEATURE),
                            "1.1.0",
                            Constraint.ANY,
                            Use.REQUEST),
                        ServiceType.WFS_STORED)
                    == null
                && validate(
                        new ParameterRule(
                            "VERSION",
                            Control.FIXED,
                            EnumSet.of(RuleOperation.GET_TILE),
                            "1.0.0",
                            Constraint.ANY,
                            Use.REQUEST),
                        ServiceType.WMTS_STORED)
                    == null);
    check(
        "stored types: a 1.3.1 WFS or WMTS service forwards the client's VERSION, as 1.3.0 does",
        () ->
            Stream.of("TYPENAME", "TYPENAMES")
                    .allMatch(
                        typeKey ->
                            "1.1.0"
                                .equals(
                                    forwarded(
                                            apply(
                                                ServiceType.WFS_STORED,
                                                RuleOperation.GET_FEATURE,
                                                query(
                                                    typeKey,
                                                    "a",
                                                    "VERSION",
                                                    "1.1.0",
                                                    "MAXFEATURES",
                                                    "5"),
                                                List.of(),
                                                List.of()))
                                        .get("VERSION")))
                && "1.0.0"
                    .equals(
                        forwarded(
                                apply(
                                    ServiceType.WMTS_STORED,
                                    RuleOperation.GET_TILE,
                                    query("LAYER", "a", "VERSION", "1.0.0"),
                                    List.of(),
                                    List.of()))
                            .get("VERSION")));
    check(
        "stored types: on a 1.3.1 WFS service both type keys must name granted layers",
        () ->
            apply(
                        ServiceType.WFS_STORED,
                        RuleOperation.GET_FEATURE,
                        query("TYPENAME", "a", "TYPENAMES", "secret"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        ServiceType.WFS_STORED,
                        RuleOperation.DESCRIBE_FEATURE_TYPE,
                        query("TYPENAMES", "a", "TYPENAME", "secret"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "round 4". */
  @TestFactory
  List<DynamicTest> round4Checks() {
    check(
        "round 4, 1: a stored DEFAULT CQL_FILTER the admin API now refuses still sends its value",
        () ->
            "muni=1"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(storedPattern),
                                    List.of()))
                            .get("CQL_FILTER"))
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                        List.of(storedPattern),
                        List.of())
                    instanceof Outcome.Forward f
                && "muni=1".equals(f.upstream().get("CQL_FILTER")));
    check(
        "round 4, 1: ... and F11 still refuses a FILTER beside it",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "FILTER", "<Filter>all</Filter>"),
                    List.of(storedPattern),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 4, 1: a stored DEFAULT ENV with no constraint sends its value",
        () ->
            "terr:08"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "ENV",
                                        Control.DEFAULT,
                                        EnumSet.of(RuleOperation.GET_MAP),
                                        "terr:08",
                                        Constraint.ANY,
                                        Use.REQUEST)),
                                List.of()))
                        .get("ENV")));
    for (String pattern : List.of("(?-i)_olSalt", "(?-i)_Ol.*", "(?-i:_oL)salt")) {
      ParameterRule mixed =
          new ParameterRule(
              "cache busters",
              Control.DENY,
              EnumSet.allOf(RuleOperation.class),
              null,
              new Constraint.Matches(Pattern.compile(pattern)),
              Use.REQUEST);
      check(
          "round 4, 2: " + pattern + " is refused by the admin API and lets no spelling through",
          () ->
              validate(mixed) != null
                  && Stream.of("_olSalt", "_olsalt", "_OLSALT", "_oLsALT")
                      .allMatch(
                          spelling ->
                              apply(
                                      RuleOperation.GET_MAP,
                                      query("LAYERS", "a", spelling, "1"),
                                      List.of(mixed),
                                      List.of())
                                  instanceof Outcome.Refuse));
    }
    check(
        "round 4, 2: a mixed-case pattern matching SLD_BODY is refused by the admin API",
        () ->
            validate(
                    new ParameterRule(
                        "x",
                        Control.DENY,
                        EnumSet.allOf(RuleOperation.class),
                        null,
                        new Constraint.Matches(Pattern.compile("(?-i)Sld_Body")),
                        Use.REQUEST))
                != null);
    for (Constraint loose :
        List.of(
            new Constraint.Matches(Pattern.compile("(?s).+")),
            new Constraint.OneOf(Set.of("<Filter/>", "1=1")))) {
      check(
          "round 4, 3: a FILTER row admitting any value does not lift F11 (" + loose + ")",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query("TYPENAMES", "a", "FILTER", "<Filter>other</Filter>"),
                      List.of(filter),
                      List.of(
                          new ParameterRule(
                              "FILTER",
                              Control.CLIENT,
                              EnumSet.of(RuleOperation.GET_FEATURE),
                              null,
                              loose,
                              Use.REQUEST)))
                  instanceof Outcome.Refuse);
    }
    check(
        "round 4, 4: a DENY row that drops the only key naming a layer refuses the request",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("RESOURCEID", "a.1"),
                    List.of(rule("RESOURCEID", Control.DENY, null)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 4, 5: a FEATUREID type outside the grant is refused; a granted one passes",
        () ->
            apply(
                        ServiceType.WFS_1_0_0,
                        RuleOperation.GET_FEATURE,
                        query("TYPENAME", "a", "FEATUREID", "secret.7"),
                        List.of(featureIds),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        ServiceType.WFS_1_0_0,
                        RuleOperation.GET_FEATURE,
                        query("FEATUREID", "a.7"),
                        List.of(featureIds),
                        List.of())
                    instanceof Outcome.Forward);
    check(
        "round 4, 6: a task row with use UI is refused by the admin API",
        () ->
            validate(
                    new ParameterRule(
                        "municipi",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.TASK),
                        null,
                        Constraint.ANY,
                        Use.UI,
                        true))
                != null);
    for (String value :
        List.of("INCLUDE;INCLUDE", "own=1;INCLUDE", "own=1;", "1=1 AND 2=2", "x=1 or(1=1)")) {
      check(
          "round 4, 7: a CQL_FILTER list holding [" + value + "] is refused",
          () ->
              validate(
                      new ParameterRule(
                          "CQL_FILTER",
                          Control.CLIENT,
                          EnumSet.of(RuleOperation.GET_MAP),
                          null,
                          new Constraint.OneOf(Set.of("muni=1", value)),
                          Use.REQUEST))
                  != null);
    }
    check(
        "round 4, 7: a list of per-layer filters with real conditions is accepted",
        () ->
            validate(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.OneOf(Set.of("muni=1;muni=1", "muni=1 AND 1=1", "ORDRE=2")),
                        Use.REQUEST))
                == null);
    check(
        "round 4, 8: a required parameter sent blank is refused",
        () ->
            apply(RuleOperation.TASK, query("municipi", " "), List.of(), List.of(requiredMuni))
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "round 5". */
  @TestFactory
  List<DynamicTest> round5Checks() {
    check(
        "round 5, 1: a stored DEFAULT the admin API refuses cannot replace a service FIXED value",
        () ->
            "muni=1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(fixedMuni),
                                List.of(storedLoose)))
                        .get("CQL_FILTER")));
    check(
        "round 5, 1: nor a FIXED value for all operations on the same level",
        () ->
            "muni=1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(fixedMuni, storedLoose),
                                List.of()))
                        .get("CQL_FILTER")));
    check(
        "round 5, 1: nor a fixed SLD",
        () ->
            "http://styles.internal/a.sld"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(rule("SLD", Control.FIXED, "http://styles.internal/a.sld")),
                                List.of(
                                    new ParameterRule(
                                        "SLD",
                                        Control.DEFAULT,
                                        EnumSet.of(RuleOperation.GET_MAP),
                                        "http://evil.example/x.sld",
                                        Constraint.ANY,
                                        Use.REQUEST))))
                        .get("SLD")));
    check(
        "round 5, 2: a stored required CLIENT row the admin API refuses still requires, admits"
            + " nothing, and limits other filters",
        () ->
            validate(storedRequired) != null
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a"),
                        List.of(storedRequired),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "CQL_FILTER", "muni=1"),
                        List.of(storedRequired),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "FILTER", "<Filter>all</Filter>"),
                        List.of(storedRequired),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "ENV",
                                Control.CLIENT,
                                EnumSet.of(RuleOperation.GET_MAP),
                                null,
                                Constraint.ANY,
                                Use.REQUEST,
                                true)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 5, 3: (?: sets no flag: accepted, and it drops _OLSALT",
        () ->
            validate(nonCapturing) == null
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "_OLSALT", "1"),
                            List.of(nonCapturing),
                            List.of()))
                    .containsKey("_OLSALT"));
    check(
        "round 5, 3: a stored (?x) pattern refuses the request rather than change meaning",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "_olSalt", "1"),
                    List.of(
                        new ParameterRule(
                            "x",
                            Control.DENY,
                            EnumSet.allOf(RuleOperation.class),
                            null,
                            new Constraint.Matches(Pattern.compile("(?x) _ol .*")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 5, 3: a task name pattern takes no inline flags either",
        () ->
            validate(
                    new ParameterRule(
                        "x",
                        Control.DENY,
                        EnumSet.of(RuleOperation.TASK),
                        null,
                        new Constraint.Matches(Pattern.compile("(?-i)debug")),
                        Use.REQUEST))
                != null);
    check(
        "round 5, 4: a DENY row drops a feature id outside the grant",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "RESOURCEID", "b.1"),
                        List.of(rule("RESOURCEID", Control.DENY, null, RuleOperation.GET_FEATURE)),
                        List.of()))
                .containsKey("RESOURCEID"));
    check(
        "round 5, 4: a FIXED row replaces a feature id outside the grant",
        () ->
            "a.1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_FEATURE,
                                query("TYPENAMES", "a", "FEATUREID", "b.1"),
                                List.of(
                                    rule(
                                        "FEATUREID",
                                        Control.FIXED,
                                        "a.1",
                                        RuleOperation.GET_FEATURE)),
                                List.of()))
                        .get("FEATUREID")));
    check(
        "round 5, 4: an admin feature id outside the grant, or empty, is refused",
        () ->
            apply(
                        RuleOperation.GET_FEATURE,
                        query(),
                        List.of(
                            new ParameterRule(
                                "FEATUREID",
                                Control.DEFAULT,
                                EnumSet.of(RuleOperation.GET_FEATURE),
                                "secret.7",
                                new Constraint.OneOf(Set.of("secret.7", "a.1")),
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query(),
                        List.of(rule("RESOURCEID", Control.FIXED, "", RuleOperation.GET_FEATURE)),
                        List.of())
                    instanceof Outcome.Refuse);
    for (String invisible : List.of("\u00A0", "\u2007", "\u200B", "\uFEFF", "\u0085")) {
      check(
          "round 5, 5: a required value of U+"
              + Integer.toHexString(invisible.charAt(0))
              + " is refused",
          () ->
              apply(
                      RuleOperation.TASK,
                      query("municipi", invisible),
                      List.of(),
                      List.of(requiredMuni))
                  instanceof Outcome.Refuse);
    }
    check(
        "round 5, 5: a CQL_FILTER list with a segment blank to the eye is refused",
        () ->
            validate(
                    new ParameterRule(
                        "CQL_FILTER",
                        Control.CLIENT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        null,
                        new Constraint.OneOf(Set.of("muni=1;\u00A0")),
                        Use.REQUEST))
                != null);
    check(
        "round 5, 6: a FILTER list holding a data-blind FES comparison does not limit",
        () ->
            !PlatformRefuseList.limits(fesList)
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "FILTER", fesTrue),
                        List.of(
                            rule("CQL_FILTER", Control.FIXED, "muni=1", RuleOperation.GET_FEATURE),
                            fesList),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 5, 6: a FILTER list of FES comparisons on a property limits",
        () ->
            PlatformRefuseList.limits(
                new ParameterRule(
                    "FILTER",
                    Control.CLIENT,
                    EnumSet.of(RuleOperation.GET_FEATURE),
                    null,
                    new Constraint.OneOf(Set.of(fesReal)),
                    Use.REQUEST)));
    return checks;
  }

  /** The checks labelled "round 5, 3 (round 6)". */
  @TestFactory
  List<DynamicTest> round53Round6Checks() {
    for (String pattern : List.of("[\\(?i)]x", "_[(?i)]+", "[(?i)]", "\\Q(?i)\\E_.*")) {
      ParameterRule literal =
          new ParameterRule(
              "x",
              Control.DENY,
              EnumSet.allOf(RuleOperation.class),
              null,
              new Constraint.Matches(Pattern.compile(pattern)),
              Use.REQUEST);
      check(
          "round 5, 3 (round 6): " + pattern + " is refused, and refusing never throws",
          () ->
              validate(literal) != null
                  && apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a", "DPI", "90"),
                          List.of(literal),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    return checks;
  }

  /** The checks labelled "round 6". */
  @TestFactory
  List<DynamicTest> round6Checks() {
    for (String pattern :
        List.of("(\\c[)?(?-i)_ol[A-Z]alt", "\\c\\(?-i)zz|_Dc", "(\\c[)?(?x)_ol S alt")) {
      ParameterRule hidden =
          new ParameterRule(
              "x",
              Control.DENY,
              EnumSet.allOf(RuleOperation.class),
              null,
              new Constraint.Matches(Pattern.compile(pattern)),
              Use.REQUEST);
      check(
          "round 6, 1: a flag after \\c in " + pattern + " is refused on save and at resolution",
          () ->
              validate(hidden) != null
                  && apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a", "_OLSALT", "1"),
                          List.of(hidden),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    check(
        "a stored STYLES row overrides the client's STYLES, and a STYLE DENY drops it",
        () ->
            "secret_style"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "STYLES", "default"),
                                    List.of(rule("STYLES", Control.FIXED, "secret_style")),
                                    List.of()))
                            .get("STYLES"))
                && apply(
                        RuleOperation.GET_LEGEND_GRAPHIC,
                        query("LAYER", "a", "STYLE", "x"),
                        List.of(rule("STYLE", Control.DENY, null)),
                        List.of())
                    instanceof Outcome.Forward f
                && !f.upstream().containsKey("STYLE"));
    for (String invisible :
        List.of("\u3164", "\u2800", "\u115F", "\uFFA0", "\u034F", "\uFE0F", "\u3164\u034F ")) {
      check(
          "round 6, 3: a required value of U+"
              + Integer.toHexString(invisible.charAt(0))
              + " is refused",
          () ->
              apply(
                      RuleOperation.TASK,
                      query("municipi", invisible),
                      List.of(),
                      List.of(requiredMuni))
                  instanceof Outcome.Refuse);
    }
    check(
        "round 6, 3: a value with one visible character is not blank",
        () ->
            !ParameterValues.blank("\u3164x")
                && !ParameterValues.blank("-")
                && !ParameterValues.blank("\u00E9"));
    check(
        "round 6, 4: a valid layer row replaces a failed-closed service row",
        () ->
            "muni=2"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                                List.of(storedAny),
                                List.of(validList)))
                        .get("CQL_FILTER")));
    check(
        "round 6, 4: a valid operation row replaces a failed-closed protocol row",
        () ->
            "muni=2"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                                List.of(storedAny, validList),
                                List.of()))
                        .get("CQL_FILTER")));
    check(
        "round 6, 4: a failed-closed layer row replaces no service row",
        () ->
            "muni=1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "CQL_FILTER",
                                        Control.DEFAULT,
                                        EnumSet.of(RuleOperation.GET_MAP),
                                        "muni=1",
                                        new Constraint.OneOf(Set.of("muni=1", "muni=2")),
                                        Use.REQUEST)),
                                List.of(
                                    new ParameterRule(
                                        "CQL_FILTER",
                                        Control.CLIENT,
                                        EnumSet.of(RuleOperation.GET_MAP),
                                        null,
                                        Constraint.ANY,
                                        Use.REQUEST))))
                        .get("CQL_FILTER")));
    check(
        "round 6, 5: a value pattern that overflows refuses the request",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "ENV", ";".repeat(7000)),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.Matches(Pattern.compile("(terr:\\d+|color:\\w+|;)+")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 6, 6: a FILTER naming a feature id outside the grant is refused",
        () ->
            apply(
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a",
                            "FILTER",
                            "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:ResourceId rid=\"secret.1\"/></fes:Filter>"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a",
                            "FILTER",
                            "<Filter><FeatureId fid='secret.1'/></Filter>"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a",
                            "FILTER",
                            "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:ResourceId rid=\"a.1\"/></fes:Filter>"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    for (ParameterRule pattern :
        List.of(
            new ParameterRule(
                "FILTER",
                Control.CLIENT,
                EnumSet.of(RuleOperation.GET_FEATURE),
                null,
                new Constraint.Matches(Pattern.compile("<.*")),
                Use.REQUEST),
            new ParameterRule(
                "RESOURCEID",
                Control.CLIENT,
                EnumSet.of(RuleOperation.GET_FEATURE),
                null,
                new Constraint.Matches(Pattern.compile("a\\..*")),
                Use.REQUEST))) {
      check(
          "round 6, 7: a " + pattern.name() + " pattern does not limit beside a fixed filter",
          () ->
              !PlatformRefuseList.limits(pattern)
                  && apply(
                          RuleOperation.GET_FEATURE,
                          query(
                              "TYPENAMES",
                              "a",
                              pattern.name(),
                              pattern.name().equals("FILTER") ? fesTrue : "a.1"),
                          List.of(
                              rule(
                                  "CQL_FILTER", Control.FIXED, "muni=1", RuleOperation.GET_FEATURE),
                              pattern),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    for (String hidden :
        List.of(
            "<Filter><PropertyIsEqualTo><!-- <ValueReference>x</ValueReference> --><Literal>1</Literal>"
                + "<Literal>1</Literal></PropertyIsEqualTo></Filter>",
            "<Filter><PropertyIsEqualTo><![CDATA[<ValueReference>]]><Literal>1</Literal>"
                + "<Literal>1</Literal></PropertyIsEqualTo></Filter>",
            "<Filter><PropertyIsEqualTo><ValueReference>a</ValueReference>"
                + "<ValueReference>a</ValueReference></PropertyIsEqualTo></Filter>")) {
      check(
          "round 6, 8: a data-blind FES comparison is a tautology: " + hidden.substring(26, 50),
          () -> ParameterValues.tautology(hidden));
    }
    check(
        "round 6, 8: an FES comparison of a property with a literal is not a tautology",
        () -> !ParameterValues.tautology(fesReal));
    return checks;
  }

  /** The checks labelled "round 7". */
  @TestFactory
  List<DynamicTest> round7Checks() {
    for (String hiddenId :
        List.of(
            "<Filter xmlns:g=\"http://www.opengis.net/gml\"><GmlObjectId g:id=\"secret.1\"/></Filter>",
            "<Filter><ResourceId rid=\"a.x&#46;1\"/></Filter>",
            "<Filter><ResourceId rid=\"a.1\"",
            "<!DOCTYPE x><Filter/>")) {
      check(
          "round 7, 1: FILTER "
              + hiddenId.substring(0, Math.min(30, hiddenId.length()))
              + "... is refused",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query("TYPENAMES", "a", "FILTER", hiddenId),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 7, 1: an id-looking text inside a Literal is not a feature id",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query(
                        "TYPENAMES",
                        "a",
                        "FILTER",
                        "<Filter><PropertyIsEqualTo>"
                            + "<PropertyName>n</PropertyName><Literal>fid='x'</Literal></PropertyIsEqualTo></Filter>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    for (String hidden :
        List.of(
            "<Filter><PropertyIsEqualTo><?x <ValueReference>muni</ValueReference>?><Literal>1</Literal>"
                + "<Literal>1</Literal></PropertyIsEqualTo></Filter>",
            "<Filter><PropertyIsEqualTo><ValueReference><![CDATA[muni]]></ValueReference>"
                + "<ValueReference>muni</ValueReference></PropertyIsEqualTo></Filter>",
            "<Filter><PropertyIsEqualTo><ValueReference>m</ValueReference>")) {
      check(
          "round 7, 2: an XML-hidden or broken FES value is a tautology: "
              + hidden.substring(26, 46),
          () -> ParameterValues.tautology(hidden));
    }
    check(
        "round 7, 3: a STOREDQUERY_ID row is refused and a stored one sends nothing",
        () ->
            validate(storedQuery) != null
                && !forwarded(
                        apply(
                            RuleOperation.GET_FEATURE,
                            query("TYPENAMES", "a", "ID", "secret.1"),
                            List.of(storedQuery),
                            List.of()))
                    .containsKey("STOREDQUERY_ID"));
    check(
        "round 7, 4: a stray callback value never lifts a DENY or a list on FORMAT_OPTIONS",
        () ->
            !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:300"),
                            List.of(
                                new ParameterRule(
                                    "FORMAT_OPTIONS",
                                    Control.DENY,
                                    EnumSet.of(RuleOperation.GET_MAP),
                                    "callback:x",
                                    Constraint.ANY,
                                    Use.REQUEST)),
                            List.of()))
                    .containsKey("FORMAT_OPTIONS")
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:9999"),
                        List.of(
                            new ParameterRule(
                                "FORMAT_OPTIONS",
                                Control.CLIENT,
                                EnumSet.of(RuleOperation.GET_MAP),
                                "callback:x",
                                new Constraint.OneOf(Set.of("dpi:90")),
                                Use.BOTH)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 7, 5: a stored DEFAULT outside its own list is never sent",
        () ->
            validate(badDefault) != null
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(badDefault),
                            List.of()))
                    .containsKey("CQL_FILTER"));
    check(
        "round 7, 6: a DENY row with a leftover pattern still denies its own name",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "2020"),
                        List.of(
                            new ParameterRule(
                                "TIME",
                                Control.DENY,
                                EnumSet.of(RuleOperation.GET_MAP),
                                null,
                                new Constraint.Matches(Pattern.compile("zz")),
                                Use.REQUEST)),
                        List.of()))
                .containsKey("TIME"));
    check(
        "round 7, 7: a blank task DEFAULT binds an empty string",
        () ->
            ""
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.TASK,
                                query(),
                                List.of(),
                                List.of(
                                    new ParameterRule(
                                        "municipi",
                                        Control.DEFAULT,
                                        EnumSet.of(RuleOperation.TASK),
                                        "  ",
                                        Constraint.ANY,
                                        Use.REQUEST))))
                        .get("municipi")));
    check(
        "round 7, 8: a name pattern never covers STYLE or STYLES",
        () ->
            validate(stylePattern) != null
                && "s"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_LEGEND_GRAPHIC,
                                    query("LAYER", "a", "STYLE", "s"),
                                    List.of(stylePattern),
                                    List.of()))
                            .get("STYLE")));
    check(
        "round 7, 9: a default the constraint cannot be evaluated on is refused, not thrown",
        () ->
            validate(
                    new ParameterRule(
                        "ENV",
                        Control.DEFAULT,
                        EnumSet.of(RuleOperation.GET_MAP),
                        "ab".repeat(10000),
                        new Constraint.Matches(Pattern.compile("(a|b)+")),
                        Use.REQUEST))
                != null);
    check(
        "round 7, 10: a failed-closed narrow DEFAULT still sends its value over a wide list",
        () ->
            "muni=1"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(wideList, narrowStored),
                                    List.of()))
                            .get("CQL_FILTER"))
                && "muni=1"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(wideList),
                                    List.of(narrowStored)))
                            .get("CQL_FILTER")));
    check(
        "round 7, 10: a failed-closed required row keeps required over a wide list",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.allOf(RuleOperation.class),
                            null,
                            new Constraint.OneOf(Set.of("a")),
                            Use.REQUEST),
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            Constraint.ANY,
                            Use.REQUEST,
                            true)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 7, 10: a failed-closed row never drops a wider row's required",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.allOf(RuleOperation.class),
                            null,
                            new Constraint.OneOf(Set.of("a")),
                            Use.REQUEST,
                            true),
                        new ParameterRule(
                            "ENV",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    for (ParameterRule stored :
        List.of(
            new ParameterRule(
                "ENV",
                Control.DEFAULT,
                EnumSet.of(RuleOperation.GET_MAP),
                null,
                new Constraint.OneOf(Set.of("a")),
                Use.REQUEST),
            new ParameterRule(
                "ENV",
                Control.CLIENT,
                EnumSet.of(RuleOperation.GET_MAP),
                "x",
                new Constraint.OneOf(Set.of("a")),
                Use.REQUEST),
            new ParameterRule(
                "ENV",
                Control.DEFAULT,
                EnumSet.of(RuleOperation.GET_MAP),
                "zzz",
                new Constraint.OneOf(Set.of("a")),
                Use.REQUEST))) {
      check(
          "round 7, 11: a refused stored ENV row opens nothing ("
              + stored.control()
              + ", "
              + stored.value()
              + ")",
          () ->
              validate(stored) != null
                  && apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a", "ENV", "a"),
                          List.of(stored),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    return checks;
  }

  /** The checks labelled "round 8". */
  @TestFactory
  List<DynamicTest> round8Checks() {
    for (String alias : List.of("STYLE_URL", "STYLE_BODY")) {
      check(
          "round 8, 1: GeoServer's " + alias + ", an alias of SLD or SLD_BODY, is refused",
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", alias, "http://evil/s.sld"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 8, 2: a refused CLIENT row does not open a key a valid DENY drops",
        () ->
            validate(brokenClient) != null
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "TIME", "2099"),
                            List.of(rule("TIME", Control.DENY, null, RuleOperation.GET_MAP)),
                            List.of(brokenClient)))
                    .containsKey("TIME"));
    check(
        "round 8, 2: a refused CLIENT row does not loosen a valid range",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "DPI", "9999"),
                    List.of(
                        new ParameterRule(
                            "DPI",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.IntegerRange(72, 300),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "DPI",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "96",
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 8, 2: a refused DENY over a DEFAULT drops the client value and keeps the default",
        () ->
            validate(brokenDeny) != null
                && "1"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "TIME", "2"),
                                    List.of(timeDefault),
                                    List.of(brokenDeny)))
                            .get("TIME")));
    check(
        "round 8, 3: a FIXED filter with no value refuses every request",
        () ->
            validate(fixedNoValue) != null
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                        List.of(fixedNoValue),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(fixedNoValue),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                        List.of(fixedNoValue),
                        List.of(validList))
                    instanceof Outcome.Refuse);
    check(
        "round 8, 4: a task default outside its own constraint is not bound",
        () ->
            !"XX"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.TASK,
                                query(),
                                List.of(),
                                List.of(
                                    new ParameterRule(
                                        "municipi",
                                        Control.DEFAULT,
                                        EnumSet.of(RuleOperation.TASK),
                                        "XX",
                                        new Constraint.Matches(Pattern.compile("\\d{5}")),
                                        Use.REQUEST))))
                        .get("municipi")));
    return checks;
  }

  /** The checks labelled "round 8, 5 (round 9)". */
  @TestFactory
  List<DynamicTest> round85Round9Checks() {
    check(
        "round 8, 5 (round 9): overlapping rows as wide admit no client value, in any order",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "2024"),
                        List.of(timeDeny, timeClient),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "2024"),
                        List.of(timeClient, timeDeny),
                        List.of())
                    instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "round 9". */
  @TestFactory
  List<DynamicTest> round9Checks() {
    for (List<ParameterRule> tie : ties) {
      String name = tie.get(0).name();
      List<QueryPair> sent = query("LAYERS", "a", name, name.equals("ENV") ? "t:17" : "year:2024");
      Outcome forward = apply(RuleOperation.GET_MAP, sent, tie, List.of());
      List<ParameterRule> back = List.of(tie.get(1), tie.get(0));
      Outcome backward = apply(RuleOperation.GET_MAP, sent, back, List.of());
      Outcome silent = apply(RuleOperation.GET_MAP, query("LAYERS", "a"), back, List.of());
      check(
          "round 9, 1: two " + name + " rows as wide give one strict answer in any order",
          () ->
              forward.equals(backward)
                  && !(forward instanceof Outcome.Forward f && f.upstream().containsValue("t:17")
                      || forward instanceof Outcome.Forward g
                          && g.upstream().containsValue("year:2024"))
                  && (!name.equals("TIME") || silent instanceof Outcome.Refuse));
    }
    for (String key : List.of("MODE", "CONTEXT", "NAMESPACE", "STOREDQUERYID")) {
      check(
          "round 9, 2: " + key + " is refused by the platform",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query("TYPENAMES", "a", key, "x"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    for (String key : List.of("MODE", "STOREDQUERYID")) {
      check(
          "round 9, 2: " + key + " takes no row, FIXED included",
          () ->
              validate(rule(key, Control.FIXED, "map")) != null
                  && !forwarded(
                          apply(
                              RuleOperation.GET_MAP,
                              query("LAYERS", "a"),
                              List.of(rule(key, Control.FIXED, "map")),
                              List.of()))
                      .containsKey(key));
    }
    check(
        "round 9, 3: a failed DENY over a filter list keeps the F11 limit",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "FILTER", "<Filter/>"),
                    List.of(cqlList),
                    List.of(badCqlDeny))
                instanceof Outcome.Refuse);
    check(
        "round 9, 4: a failed required row keeps required over a CLIENT list",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "opacity",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            new Constraint.OneOf(Set.of("1", "2")),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "opacity",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "3",
                            new Constraint.Matches(Pattern.compile("\\d")),
                            Use.REQUEST,
                            true)))
                instanceof Outcome.Refuse);
    check(
        "round 9, 5: a geometry's gml:id or an xmlns:id declaration is not a feature id",
        () ->
            apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "FILTER", geometry),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward
                && apply(
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a",
                            "FILTER",
                            "<Filter xmlns:gml=\"http://www.opengis.net/gml\"><GmlObjectId xmlns:id=\"secret\" "
                                + "gml:id=\"a.1\"/></Filter>"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward
                && apply(
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a",
                            "FILTER",
                            "<Filter xmlns:gml=\"http://www.opengis.net/gml/3.2\"><ResourceId rid=\"a.1\" "
                                + "gml:id=\"secret.2\"/></Filter>"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    check(
        "round 9, 4: a failed required row over a DENY refuses a request without it",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "opacity",
                            Control.DENY,
                            EnumSet.of(RuleOperation.GET_MAP),
                            null,
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "opacity",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_MAP),
                            "3",
                            new Constraint.Matches(Pattern.compile("\\\\d")),
                            Use.REQUEST,
                            true)))
                instanceof Outcome.Refuse);
    check(
        "round 9, 5: the (f1)(f2) list form is read filter by filter",
        () ->
            apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a,b",
                            "FILTER",
                            "(<Filter><ResourceId rid=\"a.1\"/></Filter>)(<Filter><ResourceId rid=\"b.2\"/>"
                                + "</Filter>)"),
                        Set.of("a", "b"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward
                && apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAMES",
                            "a,b",
                            "FILTER",
                            "(<Filter><ResourceId rid=\"a.1\"/></Filter>)(<Filter><ResourceId rid=\"secret.2\"/>"
                                + "</Filter>)"),
                        Set.of("a", "b"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 9, 5: a feature id matches a granted name without its workspace prefix",
        () ->
            apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "ws:roads", "RESOURCEID", "roads.12"),
                        Set.of("ws:roads"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward
                && apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "ws:roads", "RESOURCEID", "secret.12"),
                        Set.of("ws:roads"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse);
    for (String key : List.of("TRAVERSEXLINKDEPTH", "TRAVERSEXLINKEXPIRY")) {
      check(
          "round 9, 6: " + key + " is refused by the platform",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query("TYPENAMES", "a", key, "*"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 9, 7: FILTER is a vendor key on GetMap and GetFeatureInfo, standard on GetFeature",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "FILTER", ownerFilter),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE_INFO,
                        query("LAYERS", "a", "QUERY_LAYERS", "a", "FILTER", ownerFilter),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "FILTER", ownerFilter),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    check(
        "round 9, 8: a failed row admitting nothing over a DEFAULT sends the default as fixed",
        () -> forwarded(defaultUnderClosed).getOrDefault("CQL_FILTER", "").equals("muni=1"));
    return checks;
  }

  /** The checks labelled "round 10". */
  @TestFactory
  List<DynamicTest> round10Checks() {
    check(
        "round 10, 1: an overlap that fails closed never replaces a service FIXED, in any order",
        () ->
            sameBothWays.apply(List.of(serviceFixed), failedPair)
                && "muni=9"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(serviceFixed),
                                    failedPair))
                            .get("CQL_FILTER")));
    check(
        "round 10, 2: equal standings resolve the same in any order",
        () ->
            sameBothWays.apply(
                    List.of(
                        new ParameterRule(
                            "TIME", Control.DEFAULT, map, "2020", Constraint.ANY, Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "TIME", Control.DENY, map, null, Constraint.ANY, Use.REQUEST),
                        new ParameterRule(
                            "TIME", Control.DENY, map, "junk", Constraint.ANY, Use.REQUEST)))
                && sameBothWays.apply(
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.FIXED,
                            map,
                            "muni=2",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.FIXED,
                            map,
                            "muni=1",
                            Constraint.ANY,
                            Use.REQUEST),
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            map,
                            "muni=1",
                            new Constraint.Matches(Pattern.compile("muni=\\d")),
                            Use.REQUEST))));
    check(
        "round 10, 2: a failed row standing like a valid one still keeps the admin default",
        () ->
            "2020"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "TIME",
                                        Control.DEFAULT,
                                        map,
                                        "2020",
                                        Constraint.ANY,
                                        Use.REQUEST)),
                                List.of(
                                    new ParameterRule(
                                        "TIME",
                                        Control.DENY,
                                        map,
                                        null,
                                        Constraint.ANY,
                                        Use.REQUEST),
                                    new ParameterRule(
                                        "TIME",
                                        Control.DENY,
                                        map,
                                        "zzzzz",
                                        Constraint.ANY,
                                        Use.REQUEST))))
                        .get("TIME")));
    check(
        "round 10, 3: in an overlap a stored FIXED value wins over a default, in any order",
        () ->
            sameBothWays.apply(fixedAndDefault, List.of())
                && "b"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    fixedAndDefault,
                                    List.of()))
                            .get("X")));
    check(
        "round 10, 4: overlapping rows that differ in case send one spelling in any order",
        () ->
            sameBothWays.apply(
                List.of(),
                List.of(
                    new ParameterRule(
                        "cql_filter", Control.FIXED, map, "muni=1", Constraint.ANY, Use.REQUEST),
                    new ParameterRule(
                        "CQL_FILTER", Control.FIXED, map, "muni=1", Constraint.ANY, Use.REQUEST))));
    check(
        "round 10, 5: a task row stored with use UI fails closed instead of vanishing",
        () ->
            apply(
                        RuleOperation.TASK,
                        List.of(),
                        List.of(
                            new ParameterRule(
                                "municipi",
                                Control.CLIENT,
                                task,
                                null,
                                Constraint.ANY,
                                Use.UI,
                                true)),
                        List.of())
                    instanceof Outcome.Refuse
                && "#{USER_ID}"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.TASK,
                                    List.of(),
                                    List.of(
                                        new ParameterRule(
                                            "user",
                                            Control.FIXED,
                                            task,
                                            "#{USER_ID}",
                                            Constraint.ANY,
                                            Use.UI)),
                                    List.of()))
                            .get("user")));
    check(
        "round 10, 6: callback is refused in any Unicode case (Kelvin sign)",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_OPTIONS", "callbac\u212A:x"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 10, 7: a failed row cannot open a key a DENY name pattern drops",
        () ->
            !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "_olSalt", "5"),
                            List.of(saltPattern),
                            List.of(badSalt)))
                    .containsKey("_olSalt")
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "_olSalt", "5"),
                            List.of(saltPattern, badSalt),
                            List.of()))
                    .containsKey("_olSalt"));
    check(
        "round 10, 8: a failed required row over a DEFAULT keeps required",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "TIME", ""),
                    List.of(
                        new ParameterRule(
                            "TIME", Control.DEFAULT, map, "2020", Constraint.ANY, Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "TIME", Control.CLIENT, map, "x", Constraint.ANY, Use.REQUEST, true)))
                instanceof Outcome.Refuse);
    check(
        "round 10, 9: a FILTER row on GetFeature is a standard row, on GetMap a vendor one",
        () ->
            validate(filterRow) == null
                && apply(
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a", "FILTER", ownerFilter),
                        List.of(filterRow),
                        List.of())
                    instanceof Outcome.Forward
                && validate(
                        new ParameterRule(
                            "FILTER", Control.CLIENT, map, null, Constraint.ANY, Use.REQUEST))
                    != null);
    for (String key : List.of("map.layer[secret]", "map_layer[secret]_status", "map.web")) {
      check(
          "round 10, 10: MapServer 7.x " + key + " is refused by the platform",
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", key, "STATUS DEFAULT"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    return checks;
  }

  /** The checks labelled "round 11". */
  @TestFactory
  List<DynamicTest> round11Checks() {
    check(
        "round 11, 1: a padded failed row cannot open a key a DENY name pattern drops",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_dc", "x"),
                        List.of(underscore),
                        List.of(
                            new ParameterRule(
                                " _dc", Control.CLIENT, map, null, Constraint.ANY, Use.REQUEST))))
                .containsKey("_dc"));
    check(
        "round 11, 1: a failed row cannot step round an unreadable name pattern",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "_dc", "x"),
                    List.of(
                        new ParameterRule(
                            "(?i)zzz",
                            Control.DENY,
                            map,
                            null,
                            new Constraint.Matches(Pattern.compile("(?i)zzz")),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "_dc", Control.CLIENT, map, "v", Constraint.ANY, Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 11, 1: a failed row cannot open a key a failed DENY name pattern drops",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_dc", "x"),
                        List.of(
                            new ParameterRule(
                                "_.*",
                                Control.DENY,
                                map,
                                "v",
                                new Constraint.Matches(Pattern.compile("_.*")),
                                Use.REQUEST)),
                        List.of(
                            new ParameterRule(
                                "_dc", Control.CLIENT, map, "v", Constraint.ANY, Use.REQUEST))))
                .containsKey("_dc"));
    check(
        "round 11, 2: two layer rows cannot loosen a service FIXED; a valueless FIXED refuses all",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(serviceFixed),
                    valuelessAndDefault)
                instanceof Outcome.Refuse);
    check(
        "round 11, 3: a DENY stored with use UI still drops the key",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "x"),
                        List.of(
                            new ParameterRule(
                                "TIME", Control.DENY, map, null, Constraint.ANY, Use.UI)),
                        List.of()))
                .containsKey("TIME"));
    check(
        "round 11, 4: a required DENY name pattern drops the key in any order",
        () ->
            sameBothWays.apply(
                    List.of(),
                    List.of(
                        new ParameterRule(
                            "_o.*",
                            Control.DENY,
                            map,
                            null,
                            new Constraint.Matches(Pattern.compile("_o.*")),
                            Use.REQUEST),
                        new ParameterRule(
                            "_ol.*",
                            Control.DENY,
                            map,
                            null,
                            new Constraint.Matches(Pattern.compile("_ol.*")),
                            Use.REQUEST,
                            true)))
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "_olSalt", ""),
                        List.of(),
                        List.of(
                            new ParameterRule(
                                "_ol.*",
                                Control.DENY,
                                map,
                                null,
                                new Constraint.Matches(Pattern.compile("_ol.*")),
                                Use.REQUEST,
                                true)))
                    instanceof Outcome.Forward);
    check(
        "round 11, 5: a task name never folds into another spelling",
        () ->
            apply(RuleOperation.TASK, query("strasse", "x"), List.of(strasse), List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.TASK,
                        query("municipi", "x"),
                        List.of(
                            new ParameterRule(
                                "municipı",
                                Control.CLIENT,
                                task,
                                null,
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(RuleOperation.TASK, query("STRAßE", "x"), List.of(strasse), List.of())
                    instanceof Outcome.Forward);
    check(
        "round 11, 6: a failed filter row cannot lift the F11 refusal",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "RESOURCEID", "a.1"),
                    List.of(wfsFixed),
                    List.of(
                        new ParameterRule(
                            "RESOURCEID",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.GET_FEATURE),
                            "x",
                            new Constraint.OneOf(Set.of("a.1")),
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 11, 7: an overlap sends a FIXED value under its own spelling",
        () ->
            forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(
                                new ParameterRule(
                                    "time",
                                    Control.FIXED,
                                    map,
                                    "2024",
                                    Constraint.ANY,
                                    Use.REQUEST),
                                new ParameterRule(
                                    "TIME", Control.DENY, map, null, Constraint.ANY, Use.REQUEST)),
                            List.of()))
                    .entrySet()
                    .stream()
                    .anyMatch(e -> e.getValue().equals("2024"))
                && apply(
                        RuleOperation.TASK,
                        List.of(),
                        List.of(
                            new ParameterRule(
                                "municipi",
                                Control.FIXED,
                                task,
                                "08001",
                                Constraint.ANY,
                                Use.REQUEST),
                            new ParameterRule(
                                "Municipi", Control.DENY, task, null, Constraint.ANY, Use.REQUEST)),
                        List.of())
                    .equals(new Outcome.Forward(Map.of("municipi", "08001"))));
    check(
        "round 11, 8: the same pattern row stored twice counts once",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "VIEWPARAMS", "year:2024"),
                    List.of(yearPattern, yearPatternAgain),
                    List.of())
                instanceof Outcome.Forward);
    return checks;
  }

  /** The checks labelled "round 12". */
  @TestFactory
  List<DynamicTest> round12Checks() {
    check(
        "round 12, 1: a refused default sent as fixed cannot replace a list that refuses it",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(requiredList),
                        List.of(tautologyDefault))
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "CQL_FILTER", "muni=3"),
                        List.of(requiredList),
                        List.of(tautologyDefault))
                    instanceof Outcome.Refuse);
    check(
        "round 12, 2: lists that differ only by a comma in a value are different rows",
        () ->
            !RulePrecedence.sortKey(commaLists.get(0))
                    .equals(RulePrecedence.sortKey(commaLists.get(1)))
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", "a"),
                        commaLists,
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 12, 3: a DENY name pattern stored with use UI drops, a failed row beside it too",
        () ->
            !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "_olSalt", "1"),
                            List.of(uiPattern),
                            List.of()))
                    .containsKey("_olSalt")
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "_olSalt", "1"),
                            List.of(uiPattern),
                            List.of(
                                new ParameterRule(
                                    "_olSalt",
                                    Control.CLIENT,
                                    map,
                                    "v",
                                    Constraint.ANY,
                                    Use.REQUEST))))
                    .containsKey("_olSalt"));
    check(
        "round 12, 4: a FIXED operation row with no value refuses past a wider refused default",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.DEFAULT,
                            EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO),
                            "terr:9",
                            Constraint.ANY,
                            Use.REQUEST),
                        new ParameterRule(
                            "ENV", Control.FIXED, map, null, Constraint.ANY, Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 12, 5: a failed DENY drops a key whose row in force is a list, off the filter keys",
        () ->
            !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "TIME", "2020"),
                            List.of(
                                new ParameterRule(
                                    "TIME",
                                    Control.CLIENT,
                                    wms,
                                    null,
                                    new Constraint.OneOf(Set.of("2020", "2021")),
                                    Use.REQUEST)),
                            List.of(
                                new ParameterRule(
                                    "TIME", Control.DENY, map, "x", Constraint.ANY, Use.REQUEST))))
                    .containsKey("TIME")
                && !forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:180"),
                            List.of(
                                new ParameterRule(
                                    "FORMAT_OPTIONS",
                                    Control.CLIENT,
                                    wms,
                                    null,
                                    new Constraint.OneOf(Set.of("dpi:96", "dpi:180")),
                                    Use.REQUEST),
                                new ParameterRule(
                                    "FORMAT_OPTIONS",
                                    Control.FIXED,
                                    map,
                                    "callback:x",
                                    Constraint.ANY,
                                    Use.REQUEST)),
                            List.of()))
                    .containsKey("FORMAT_OPTIONS"));
    return checks;
  }

  /** The checks labelled "round 13". */
  @TestFactory
  List<DynamicTest> round13Checks() {
    check(
        "round 13, 1: a sibling DEFAULT cannot take the FIXED place from a valueless FIXED",
        () ->
            !"1999"
                .equals(
                    Objects.requireNonNullElse(
                            forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "TIME", "1999"),
                                    List.of(
                                        valuelessWide,
                                        new ParameterRule(
                                            "TIME",
                                            Control.DEFAULT,
                                            wms,
                                            "2020",
                                            new Constraint.OneOf(Set.of("2020")),
                                            Use.REQUEST)),
                                    List.of(
                                        new ParameterRule(
                                            "TIME",
                                            Control.CLIENT,
                                            map,
                                            null,
                                            new Constraint.OneOf(Set.of("1999", "2020")),
                                            Use.REQUEST)))),
                            Map.of())
                        .get("TIME")));
    check(
        "round 13, 2: a valueless FIXED replaces a FIXED in force and refuses every request",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(serviceFixed),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER", Control.FIXED, map, null, Constraint.ANY, Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 13, 3: with no TYPENAMES a feature id must name a granted layer as written",
        () ->
            apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query("RESOURCEID", "a.1"),
                        Set.of("ws1:a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query("RESOURCEID", "ws1:a.1"),
                        Set.of("ws1:a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    check(
        "round 13, 4: a FILTER that calls querySingle or queryCollection is refused",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query(
                        "TYPENAMES",
                        "a",
                        "FILTER",
                        "<Filter><PropertyIsLike><Function name=\"querySingle\"><Literal>secret</Literal>"
                            + "<Literal>owner</Literal><Literal>INCLUDE</Literal></Function><Literal>A*</Literal>"
                            + "</PropertyIsLike></Filter>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 13, 5: a stored non-ASCII name never folds upstream into a platform key",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "LAYER\u017F",
                                Control.FIXED,
                                map,
                                "secret",
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of()))
                .containsValue("secret"));
    check(
        "round 13, 6: a FILTER row on a WFS protocol row is a standard row",
        () ->
            validate(
                    new ParameterRule(
                        "FILTER",
                        Control.CLIENT,
                        EnumSet.of(
                            RuleOperation.GET_CAPABILITIES,
                            RuleOperation.GET_FEATURE,
                            RuleOperation.DESCRIBE_FEATURE_TYPE),
                        null,
                        Constraint.ANY,
                        Use.REQUEST))
                == null);
    return checks;
  }

  /** The checks labelled "round 14". */
  @TestFactory
  List<DynamicTest> round14Checks() {
    check(
        "round 14, 1: a valueless FIXED beside a DEFAULT refuses every request",
        () ->
            apply(RuleOperation.GET_MAP, query("LAYERS", "a"), valuelessBesideDefault, List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            valuelessBesideDefault.get(2),
                            valuelessBesideDefault.get(1),
                            valuelessBesideDefault.get(0)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 14, 1: a layer row cannot loosen past a valueless FIXED beside a DEFAULT",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "TIME", "1066"),
                    valuelessBesideDefault,
                    List.of(
                        new ParameterRule(
                            "TIME", Control.CLIENT, map, null, Constraint.ANY, Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 14, 1: a FIXED callback over a required list keeps the FIXED place",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:2000"),
                    List.of(
                        new ParameterRule(
                            "FORMAT_OPTIONS",
                            Control.CLIENT,
                            wms,
                            null,
                            new Constraint.OneOf(Set.of("dpi:96")),
                            Use.REQUEST,
                            true),
                        new ParameterRule(
                            "FORMAT_OPTIONS",
                            Control.FIXED,
                            map,
                            "callback:x",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "FORMAT_OPTIONS",
                            Control.CLIENT,
                            map,
                            null,
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    for (String attribute : List.of("fes:name", "x:name", "NAME", "other")) {
      check(
          "round 14, 2: a layer function named by " + attribute + " is refused",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query(
                          "TYPENAMES",
                          "a",
                          "FILTER",
                          "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\" xmlns:x=\"urn:x\">"
                              + "<fes:PropertyIsEqualTo><fes:ValueReference>n</fes:ValueReference>"
                              + "<fes:Function "
                              + attribute
                              + "=\"querySingle\"><fes:Literal>s</fes:Literal>"
                              + "</fes:Function></fes:PropertyIsEqualTo></fes:Filter>"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 14, 4: a refused DENY over a required list admits no value",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "DPI", "a"),
                    List.of(
                        new ParameterRule(
                            "DPI", Control.CLIENT, map, null, justA, Use.REQUEST, true)),
                    List.of(
                        new ParameterRule(
                            "DPI", Control.DENY, map, "x", Constraint.ANY, Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 14, 4: a refused CLIENT narrowing a CLIENT keeps both lists",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "DPI", "b"),
                        List.of(
                            new ParameterRule(
                                "DPI",
                                Control.CLIENT,
                                map,
                                null,
                                new Constraint.OneOf(Set.of("a", "b")),
                                Use.REQUEST)),
                        List.of(
                            new ParameterRule("DPI", Control.CLIENT, map, "x", justA, Use.REQUEST)))
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "DPI", "a"),
                        List.of(
                            new ParameterRule(
                                "DPI",
                                Control.CLIENT,
                                map,
                                null,
                                new Constraint.OneOf(Set.of("a", "b")),
                                Use.REQUEST)),
                        List.of(
                            new ParameterRule("DPI", Control.CLIENT, map, "x", justA, Use.REQUEST)))
                    instanceof Outcome.Forward);
    check(
        "round 14, 4: a refused CLIENT over a DEFAULT keeps its own list and required",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "DPI", "200"),
                    List.of(
                        new ParameterRule(
                            "DPI", Control.DEFAULT, map, "96", Constraint.ANY, Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "DPI", Control.CLIENT, map, "x", justA, Use.REQUEST, true)))
                instanceof Outcome.Refuse);
    for (ParameterRule deny :
        List.of(
            new ParameterRule("ENV", Control.DENY, map, null, Constraint.ANY, Use.REQUEST),
            new ParameterRule(
                "ENV",
                Control.DENY,
                map,
                null,
                new Constraint.Matches(Pattern.compile("ENV")),
                Use.REQUEST))) {
      check(
          "round 14, 5: a valid default beside a "
              + (deny.namePattern() ? "pattern " : "")
              + "DENY is still sent",
          () ->
              "t:08"
                  .equals(
                      forwarded(
                              apply(
                                  ServiceType.WMS_STORED,
                                  RuleOperation.GET_MAP,
                                  query("LAYERS", "a", "ENV", "t:17"),
                                  List.of(envDefault, deny),
                                  List.of()))
                          .get("ENV")));
    }
    check(
        "round 14, 5: a valid layer default overlapping a CLIENT replaces a service DENY",
        () ->
            Stream.of(List.of(layerDefault, layerClient), List.of(layerClient, layerDefault))
                .allMatch(
                    rows ->
                        "2024"
                            .equals(
                                forwarded(
                                        apply(
                                            RuleOperation.GET_MAP,
                                            query("LAYERS", "a", "TIME", "2023"),
                                            List.of(
                                                new ParameterRule(
                                                    "TIME",
                                                    Control.DENY,
                                                    map,
                                                    null,
                                                    Constraint.ANY,
                                                    Use.REQUEST)),
                                            rows))
                                    .get("TIME"))));
    check(
        "round 14, 6: an overlap under a list sends the default and no client value",
        () ->
            Stream.of(query("LAYERS", "a", "TIME", "a"), query("LAYERS", "a"))
                .allMatch(
                    q ->
                        "b"
                            .equals(
                                forwarded(
                                        apply(
                                            RuleOperation.GET_MAP,
                                            q,
                                            List.of(
                                                new ParameterRule(
                                                    "TIME",
                                                    Control.CLIENT,
                                                    wms,
                                                    null,
                                                    new Constraint.OneOf(Set.of("a", "c")),
                                                    Use.REQUEST)),
                                            List.of(
                                                new ParameterRule(
                                                    "TIME",
                                                    Control.DEFAULT,
                                                    map,
                                                    "b",
                                                    new Constraint.OneOf(Set.of("b")),
                                                    Use.REQUEST),
                                                new ParameterRule(
                                                    "TIME",
                                                    Control.CLIENT,
                                                    map,
                                                    null,
                                                    new Constraint.OneOf(Set.of("b")),
                                                    Use.REQUEST))))
                                    .get("TIME"))));
    check(
        "round 14, 7: a service FIXED callback keeps a blocked layer row's required",
        () ->
            apply(
                    ServiceType.WMS_STORED,
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "FORMAT_OPTIONS",
                            Control.FIXED,
                            wms,
                            "callback:x",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "FORMAT_OPTIONS",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("dpi:96")),
                            Use.REQUEST,
                            true)))
                instanceof Outcome.Refuse);
    check(
        "round 14, 8: a default beside a callback FIXED cannot replace a FIXED in force",
        () ->
            "dpi:72"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "FORMAT_OPTIONS",
                                        Control.FIXED,
                                        wms,
                                        "dpi:72",
                                        Constraint.ANY,
                                        Use.REQUEST)),
                                List.of(
                                    new ParameterRule(
                                        "FORMAT_OPTIONS",
                                        Control.FIXED,
                                        map,
                                        "callback:x",
                                        Constraint.ANY,
                                        Use.REQUEST),
                                    new ParameterRule(
                                        "FORMAT_OPTIONS",
                                        Control.DEFAULT,
                                        map,
                                        "dpi:300",
                                        Constraint.ANY,
                                        Use.REQUEST))))
                        .get("FORMAT_OPTIONS")));
    check(
        "round 14, 8: a failed DENY drops a non-filter key under a list",
        () ->
            !forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "TIME", "a"),
                        List.of(
                            new ParameterRule(
                                "TIME", Control.CLIENT, map, null, justA, Use.REQUEST)),
                        List.of(
                            new ParameterRule(
                                "TIME", Control.DENY, map, "x", Constraint.ANY, Use.REQUEST))))
                .containsKey("TIME"));
    check(
        "round 14, 8: a callback FIXED beside a default keeps the FIXED place from a layer",
        () ->
            !"dpi:2000"
                .equals(
                    Objects.requireNonNullElse(
                            forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:2000"),
                                    List.of(
                                        new ParameterRule(
                                            "FORMAT_OPTIONS",
                                            Control.FIXED,
                                            map,
                                            "callback:x",
                                            Constraint.ANY,
                                            Use.REQUEST),
                                        new ParameterRule(
                                            "FORMAT_OPTIONS",
                                            Control.DEFAULT,
                                            map,
                                            "dpi:300",
                                            Constraint.ANY,
                                            Use.REQUEST)),
                                    List.of(
                                        new ParameterRule(
                                            "FORMAT_OPTIONS",
                                            Control.CLIENT,
                                            map,
                                            null,
                                            Constraint.ANY,
                                            Use.REQUEST)))),
                            Map.<String, String>of())
                        .get("FORMAT_OPTIONS")));
    check(
        "round 14, 3: a refused task FIXED format_options keeps its callback value bound",
        () ->
            "callback:x"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS,
                                RuleOperation.TASK,
                                List.of(),
                                Set.of(),
                                List.of(
                                    new ParameterRule(
                                        "format_options",
                                        Control.FIXED,
                                        EnumSet.of(RuleOperation.TASK),
                                        "callback:x",
                                        Constraint.ANY,
                                        Use.BOTH)),
                                List.of()))
                        .get("format_options")));
    return checks;
  }

  /** The checks labelled "round 15". */
  @TestFactory
  List<DynamicTest> round15Checks() {
    check(
        "round 15, 1: a failed required row over a DEFAULT refuses a request without the key",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(default2020),
                        List.of(failedRequired))
                    instanceof Outcome.Refuse
                && "2020"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "TIME", "2020"),
                                    List.of(default2020),
                                    List.of(failedRequired)))
                            .get("TIME")));
    check(
        "round 15, 1: an overlap that sends a value keeps required",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(default2020, failedRequired),
                        List.of())
                    instanceof Outcome.Refuse
                && "2020"
                    .equals(
                        forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "TIME", "1999"),
                                    List.of(default2020, failedRequired),
                                    List.of()))
                            .get("TIME")));
    check(
        "round 15, 2: a name padded with a no-break space refuses its operation",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "DPI", "1"),
                        List.of(
                            new ParameterRule(
                                "DPI\u00A0",
                                Control.FIXED,
                                map,
                                "96",
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "DPI", "1"),
                        List.of(
                            new ParameterRule(
                                "\u2007DPI\u00A0",
                                Control.DENY,
                                map,
                                null,
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 15, 1: a refused default sent as FIXED over a required list keeps required",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("m=1")),
                            Use.REQUEST,
                            true)),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            map,
                            "m=1",
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 15, 3: an overlap of non-FIXED rows cannot take the place of a failed FIXED",
        () ->
            Stream.of(defaultAndList, List.of(defaultAndList.get(1), defaultAndList.get(0)))
                .allMatch(
                    rows ->
                        apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(valuelessAll),
                                rows)
                            instanceof Outcome.Refuse));
    check(
        "round 15, 4: a refused default cannot wipe a valid DENY beside it",
        () ->
            !Objects.requireNonNullElse(
                    forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a", "ENV", "t:17"),
                            List.of(
                                new ParameterRule(
                                    "ENV",
                                    Control.CLIENT,
                                    wms,
                                    null,
                                    new Constraint.OneOf(Set.of("t:08", "t:17")),
                                    Use.REQUEST),
                                new ParameterRule(
                                    "ENV", Control.DENY, map, null, Constraint.ANY, Use.REQUEST),
                                new ParameterRule(
                                    "ENV",
                                    Control.DEFAULT,
                                    map,
                                    "x:1",
                                    Constraint.ANY,
                                    Use.REQUEST)),
                            List.of())),
                    Map.<String, String>of())
                .containsKey("ENV"));
    check(
        "round 15, 4: a refused default cannot wipe a valid layer list beside it",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "CQL_FILTER", "muni=1"),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("muni=1")),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("muni=2")),
                            Use.REQUEST),
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            map,
                            "muni=2",
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 15, 5: a refused default whose value cannot stand still admits no client value",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", "c1"),
                        List.of(envList, refusedEnvDefault),
                        List.of())
                    instanceof Outcome.Refuse
                && !Objects.requireNonNullElse(
                        forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(envList, refusedEnvDefault),
                                List.of())),
                        Map.<String, String>of())
                    .containsKey("ENV"));
    check(
        "round 15, 5: a refused DENY beside a refused default still keeps a client value out",
        () ->
            !"<Filter/>"
                .equals(
                    Objects.requireNonNullElse(
                            forwarded(
                                apply(
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a", "VIEWPARAMS", "<Filter/>"),
                                    List.of(
                                        new ParameterRule(
                                            "VIEWPARAMS",
                                            Control.CLIENT,
                                            wms,
                                            null,
                                            new Constraint.Matches(Pattern.compile("<Filter.*")),
                                            Use.REQUEST,
                                            true),
                                        new ParameterRule(
                                            "VIEWPARAMS",
                                            Control.DENY,
                                            map,
                                            "a1",
                                            Constraint.ANY,
                                            Use.REQUEST),
                                        new ParameterRule(
                                            "VIEWPARAMS",
                                            Control.DEFAULT,
                                            map,
                                            "a1",
                                            Constraint.ANY,
                                            Use.REQUEST)),
                                    List.of())),
                            Map.<String, String>of())
                        .get("VIEWPARAMS")));
    check(
        "round 15, 6: in an overlap a usable row's default wins over a refused one",
        () ->
            "z"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "ENV",
                                        Control.CLIENT,
                                        wms,
                                        null,
                                        new Constraint.OneOf(Set.of("z", "y")),
                                        Use.REQUEST),
                                    new ParameterRule(
                                        "ENV",
                                        Control.DEFAULT,
                                        map,
                                        "z",
                                        new Constraint.OneOf(Set.of("z")),
                                        Use.REQUEST),
                                    new ParameterRule(
                                        "ENV",
                                        Control.DEFAULT,
                                        map,
                                        "a",
                                        Constraint.ANY,
                                        Use.REQUEST)),
                                List.of()))
                        .get("ENV")));
    for (String function : List.of("querySingleFunction", "queryCollectionFunction")) {
      check(
          "round 15, 7: " + function + " reaches the layer function and is refused",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query(
                          "TYPENAMES",
                          "a",
                          "FILTER",
                          "<Filter><PropertyIsEqualTo><PropertyName>n</PropertyName><Function name=\""
                              + function
                              + "\"><Literal>s</Literal></Function></PropertyIsEqualTo></Filter>"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 15, 8: a FeatureId naming its id in another attribute is still checked",
        () ->
            apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAME",
                            "a",
                            "FILTER",
                            "<Filter xmlns=\"http://www.opengis.net/ogc\"><FeatureId x=\"secret.1\"/></Filter>"),
                        Set.of("a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query(
                            "TYPENAME",
                            "a",
                            "FILTER",
                            "<Filter xmlns=\"http://www.opengis.net/ogc\"><FeatureId x=\"a.1\"/></Filter>"),
                        Set.of("a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    check(
        "round 15, 4: a refused default beside a required layer list keeps required",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("c=1")),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("a=1")),
                            Use.REQUEST,
                            true),
                        new ParameterRule(
                            "CQL_FILTER",
                            Control.DEFAULT,
                            map,
                            "a=1",
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    return checks;
  }

  /** The checks labelled "round 16". */
  @TestFactory
  List<DynamicTest> round16Checks() {
    for (ParameterRule blocked :
        List.of(
            new ParameterRule(
                "CQL_FILTER",
                Control.CLIENT,
                map,
                null,
                new Constraint.OneOf(Set.of("muni=2")),
                Use.REQUEST,
                true),
            new ParameterRule(
                "CQL_FILTER",
                Control.CLIENT,
                map,
                null,
                new Constraint.Matches(Pattern.compile("muni=.")),
                Use.REQUEST,
                true))) {
      check(
          "round 16, 1: a required row a FIXED blocks still makes the client send the key ("
              + validate(blocked)
              + ")",
          () ->
              apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a"),
                          List.of(wideMuni),
                          List.of(blocked))
                      instanceof Outcome.Refuse
                  && "muni=1"
                      .equals(
                          forwarded(
                                  apply(
                                      RuleOperation.GET_MAP,
                                      query("LAYERS", "a", "CQL_FILTER", "muni=2"),
                                      List.of(wideMuni),
                                      List.of(blocked)))
                              .get("CQL_FILTER"))
                  && apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a"),
                          List.of(wideMuni, blocked),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    check(
        "round 16, 2: a refused FIXED or refuse-list DEFAULT stored required keeps required",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "TIME",
                                Control.FIXED,
                                map,
                                "2020",
                                Constraint.ANY,
                                Use.REQUEST,
                                true)),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "ENV",
                                Control.DEFAULT,
                                map,
                                "k:1",
                                new Constraint.OneOf(Set.of("k:1")),
                                Use.REQUEST,
                                true)),
                        List.of())
                    instanceof Outcome.Refuse);
    check(
        "round 16, 3: a valueless FIXED over a FIXED in force refuses a request sending the key",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "CQL_FILTER", "muni=9"),
                    List.of(serviceFixed),
                    List.of(
                        new ParameterRule(
                            "CQL_FILTER", Control.FIXED, map, null, Constraint.ANY, Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 16, 3: a refused required default under a DENY in force refuses without the key",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "ENV", Control.DENY, map, null, Constraint.ANY, Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "ENV",
                            Control.DEFAULT,
                            map,
                            "k:1",
                            new Constraint.OneOf(Set.of("k:1")),
                            Use.REQUEST,
                            true)))
                instanceof Outcome.Refuse);
    for (ParameterRule refusedDefault :
        List.of(
            new ParameterRule(
                "CQL_FILTER",
                Control.DEFAULT,
                wms,
                "muni=9",
                new Constraint.Matches(Pattern.compile("muni=\\d")),
                Use.REQUEST),
            new ParameterRule(
                "CQL_FILTER", Control.DEFAULT, wms, "", Constraint.ANY, Use.REQUEST))) {
      check(
          "round 16, 4: a valid layer default in an overlap replaces a refused service default ["
              + refusedDefault.value()
              + "]",
          () ->
              "muni=1"
                  .equals(
                      forwarded(
                              apply(
                                  RuleOperation.GET_MAP,
                                  query("LAYERS", "a"),
                                  List.of(refusedDefault),
                                  List.of(muniList, refusedDeny)))
                          .get("CQL_FILTER")));
    }
    check(
        "round 16, 5: FILTER on GetLegendGraphic is a vendor key",
        () ->
            apply(
                    RuleOperation.GET_LEGEND_GRAPHIC,
                    query(
                        "LAYER", "a", "LEGEND_OPTIONS", "countMatched:true", "FILTER", "<Filter/>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 16, 6: a FILTER calling Vocab, which reads a file, is refused",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query(
                        "TYPENAMES",
                        "a",
                        "FILTER",
                        "<Filter><PropertyIsLike><Function name=\"Vocab\"><Literal>p</Literal>"
                            + "<Literal>/etc/x.properties</Literal></Function><Literal>a*</Literal>"
                            + "</PropertyIsLike></Filter>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 16, 7: a refused default in an overlap cannot drop a required row beside it",
        () ->
            Stream.of(
                    denyAndRequired,
                    List.of(denyAndRequired.get(2), denyAndRequired.get(1), denyAndRequired.get(0)))
                .allMatch(
                    rows ->
                        apply(RuleOperation.GET_MAP, query("LAYERS", "a"), rows, List.of())
                            instanceof Outcome.Refuse));
    return checks;
  }

  /** The checks labelled "round 17". */
  @TestFactory
  List<DynamicTest> round17Checks() {
    for (String invisible : List.of("\u200B", "\uFEFF", "\u00AD", "\u0085")) {
      String code = String.format("U+%04X", (int) invisible.charAt(0));
      check(
          "round 17, 1: an admin name holding " + code + " refuses its operation",
          () ->
              Stream.of(
                      new ParameterRule(
                          "_olSalt" + invisible,
                          Control.DENY,
                          map,
                          null,
                          Constraint.ANY,
                          Use.REQUEST),
                      new ParameterRule(
                          "D" + invisible + "PI",
                          Control.FIXED,
                          map,
                          "96",
                          Constraint.ANY,
                          Use.REQUEST),
                      new ParameterRule(
                          "DPI" + invisible,
                          Control.CLIENT,
                          map,
                          null,
                          Constraint.ANY,
                          Use.REQUEST,
                          true))
                  .allMatch(
                      row ->
                          apply(
                                  RuleOperation.GET_MAP,
                                  query("LAYERS", "a", "_olSalt", "0.3"),
                                  List.of(row),
                                  List.of())
                              instanceof Outcome.Refuse));
    }
    for (String separator : List.of("\u00A0", "\u2007", "\u001F", "\u0085", "\u200B")) {
      check(
          "round 17, 2: callback with "
              + String.format("U+%04X", (int) separator.charAt(0))
              + " before the colon is refused",
          () ->
              apply(
                      RuleOperation.GET_MAP,
                      query("LAYERS", "a", "FORMAT_OPTIONS", "dpi:96;callback" + separator + ":x"),
                      List.of(
                          new ParameterRule(
                              "FORMAT_OPTIONS",
                              Control.CLIENT,
                              map,
                              null,
                              Constraint.ANY,
                              Use.REQUEST)),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    for (String spelling : List.of("SLDBODY", "SLD__BODY", "S_LD", "REMOTEOWSURL", "STYLEBODY")) {
      check(
          "round 17, 3: " + spelling + ", which GeoServer reads as a group 1 key, is refused",
          () ->
              apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a", spelling, "x"),
                          List.of(),
                          List.of())
                      instanceof Outcome.Refuse
                  && apply(
                          RuleOperation.GET_MAP,
                          query("LAYERS", "a", spelling, "x"),
                          List.of(
                              new ParameterRule(
                                  "SLD_BODY",
                                  Control.DENY,
                                  map,
                                  null,
                                  Constraint.ANY,
                                  Use.REQUEST)),
                          List.of())
                      instanceof Outcome.Refuse);
    }
    check(
        "round 17, 3: an admin row spelled SLDBODY is a group 1 row",
        () ->
            validate(
                    new ParameterRule(
                        "SLDBODY", Control.CLIENT, map, null, Constraint.ANY, Use.REQUEST))
                != null);
    check(
        "round 17, 3: QUERYLAYERS, read upstream as QUERY_LAYERS, is refused",
        () ->
            apply(
                    RuleOperation.GET_FEATURE_INFO,
                    query("QUERY_LAYERS", "a", "QUERYLAYERS", "secret"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 17, 3: FORMAT_ beside a FORMAT list is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_", "application/pdf"),
                    List.of(
                        new ParameterRule(
                            "FORMAT",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("image/png")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 17, 4: DescribeFeatureType on WFS 1.0.0 must name a layer with TYPENAME",
        () ->
            apply(
                        ServiceType.WFS_1_0_0,
                        RuleOperation.DESCRIBE_FEATURE_TYPE,
                        query("TYPENAMES", "a"),
                        Set.of("a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Refuse
                && apply(
                        ServiceType.WFS_1_0_0,
                        RuleOperation.DESCRIBE_FEATURE_TYPE,
                        query("TYPENAME", "a"),
                        Set.of("a"),
                        List.of(),
                        List.of())
                    instanceof Outcome.Forward);
    for (String function : List.of("VocabFunctionX", "vocabFunction1", "gs:GetCoveragesValue")) {
      check(
          "round 17, 5: a FILTER calling " + function + " is refused",
          () ->
              apply(
                      RuleOperation.GET_FEATURE,
                      query(
                          "TYPENAMES",
                          "a",
                          "FILTER",
                          "<Filter><PropertyIsLike><Function name=\""
                              + function
                              + "\"><Literal>p</Literal>"
                              + "</Function><Literal>a*</Literal></PropertyIsLike></Filter>"),
                      List.of(),
                      List.of())
                  instanceof Outcome.Refuse);
    }
    check(
        "round 17, 5: an ordinary function with a namespace declaration still forwards",
        () ->
            apply(
                    RuleOperation.GET_FEATURE,
                    query(
                        "TYPENAMES",
                        "a",
                        "FILTER",
                        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
                            + "<fes:Function xmlns:fes=\"http://www.opengis.net/fes/2.0\" name=\"strToUpperCase\">"
                            + "<fes:ValueReference>n</fes:ValueReference></fes:Function><fes:Literal>A</fes:Literal>"
                            + "</fes:PropertyIsEqualTo></fes:Filter>"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "round 17, 6: a refused filter default over a DENY keeps the F11 limit of its overlap",
        () ->
            apply(
                    ServiceType.WMS,
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "RESOURCEID", "a.7,a.8"),
                    List.of(cqlDeny),
                    listAndRefusedDefault)
                instanceof Outcome.Refuse);
    check(
        "round 17, 6: a refused non-filter default over a DENY still drops the key",
        () ->
            apply(
                        ServiceType.WMS,
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "ENV", "k:v"),
                        List.of(
                            new ParameterRule(
                                "ENV", Control.DENY, map, null, Constraint.ANY, Use.REQUEST)),
                        List.of(
                            new ParameterRule(
                                "ENV", Control.DEFAULT, map, "k:w", Constraint.ANY, Use.REQUEST)))
                    instanceof Outcome.Forward f
                && !f.upstream().containsKey("ENV"));
    check(
        "round 17, 3: a client key that reads as a row key under another spelling is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "MYKEY", "b"),
                    List.of(
                        new ParameterRule("MY_KEY", Control.CLIENT, map, null, justA, Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 17, 3: FORMAT_ reads as the baseline FORMAT with no row",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMAT_", "application/pdf"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 17, 3: QUERYLAYERS is refused on GetMap too",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "QUERYLAYERS", "secret"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 17, 3: an admin row spelled CQLFILTER is a vendor row",
        () ->
            validate(
                    new ParameterRule(
                        "CQLFILTER", Control.CLIENT, map, null, Constraint.ANY, Use.REQUEST))
                != null);
    return checks;
  }

  /** The checks labelled "round 18". */
  @TestFactory
  List<DynamicTest> round18Checks() {
    check(
        "round 18, 1: an admin row spelled as a known key under the lax reading is refused",
        () ->
            Stream.of("REQ_UEST", "STY_LE", "VER_SION", "FORMATOPTIONS", "FI_LTER", "RESOURCE_ID")
                .allMatch(
                    name ->
                        validate(
                                new ParameterRule(
                                    name, Control.FIXED, map, "x", Constraint.ANY, Use.REQUEST))
                            != null));
    check(
        "round 18, 1: a lax-spelled platform row sends nothing upstream",
        () ->
            Stream.of("REQ_UEST", "VER_SION")
                .allMatch(
                    name ->
                        apply(
                                    ServiceType.WMS,
                                    RuleOperation.GET_MAP,
                                    query("LAYERS", "a"),
                                    List.of(
                                        new ParameterRule(
                                            name,
                                            Control.FIXED,
                                            map,
                                            "X",
                                            Constraint.ANY,
                                            Use.REQUEST)),
                                    List.of())
                                instanceof Outcome.Forward f
                            && !f.upstream().containsKey(name)));
    check(
        "a lax-spelled STYLE row stands as STYLE: an override of the layer's style settings",
        () ->
            apply(
                        ServiceType.WMS,
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "STYLE", "client"),
                        List.of(
                            new ParameterRule(
                                "STY_LE", Control.FIXED, map, "X", Constraint.ANY, Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Forward f
                && "X".equals(f.upstream().get("STY_LE"))
                && !f.upstream().containsKey("STYLE"));
    check(
        "round 18, 1: a STORED_QUERY_ID row takes no row",
        () ->
            apply(
                        ServiceType.WFS,
                        RuleOperation.GET_FEATURE,
                        query("TYPENAMES", "a"),
                        List.of(
                            new ParameterRule(
                                "STORED_QUERY_ID",
                                Control.FIXED,
                                wfsGet,
                                "GetFeatureById",
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Forward f
                && !f.upstream().containsKey("STORED_QUERY_ID"));
    check(
        "round 18, 1: a FORMATOPTIONS row sending callback: drops",
        () ->
            apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a"),
                        List.of(
                            new ParameterRule(
                                "FORMATOPTIONS",
                                Control.FIXED,
                                map,
                                "callback:f",
                                Constraint.ANY,
                                Use.REQUEST)),
                        List.of())
                    instanceof Outcome.Forward f
                && !f.upstream().containsKey("FORMATOPTIONS"));
    check(
        "round 18, 1: an FI_LTER row calling querySingle is refused",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a"),
                    List.of(
                        new ParameterRule(
                            "FI_LTER",
                            Control.FIXED,
                            map,
                            "<Filter><PropertyIsEqualTo><PropertyName>p</PropertyName>"
                                + "<Function name=\"querySingle\"><Literal>s</Literal></Function>"
                                + "</PropertyIsEqualTo></Filter>",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 18, 1: a RESOURCE_ID row is checked against the grant",
        () ->
            apply(
                    ServiceType.WFS,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a"),
                    List.of(
                        new ParameterRule(
                            "RESOURCE_ID",
                            Control.FIXED,
                            wfsGet,
                            "secret.1",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 18, 1: rows that read alike are refused as an overlap",
        () -> validate(laxPair) != null);
    check(
        "round 18, 1: rows that read alike send one value upstream, in any order",
        () ->
            Stream.of(laxPair, List.of(laxPair.get(1), laxPair.get(0)))
                .allMatch(
                    rows ->
                        apply(RuleOperation.GET_MAP, query("LAYERS", "a"), rows, List.of())
                                instanceof Outcome.Forward f
                            && f.upstream().keySet().stream()
                                    .filter(k -> CanonicalKey.lax(k).equals("MUNICODE"))
                                    .count()
                                == 1));
    check(
        "round 18, 1: a layer row that reads like a service FIXED cannot loosen it",
        () ->
            validate(
                    List.of(laxPair.get(0)),
                    List.of(
                        new ParameterRule(
                            "MUNICODE", Control.CLIENT, map, null, justA, Use.REQUEST)))
                != null);
    check(
        "round 18, 1: a lax-spelled layer row replaces the service row it reads as",
        () ->
            forwarded(
                        apply(
                            RuleOperation.GET_MAP,
                            query("LAYERS", "a"),
                            List.of(laxPair.get(0)),
                            List.of(
                                new ParameterRule(
                                    "MUNICODE",
                                    Control.FIXED,
                                    map,
                                    "3",
                                    Constraint.ANY,
                                    Use.REQUEST))))
                    .values()
                    .stream()
                    .filter("1"::equals)
                    .count()
                == 0);
    check(
        "round 18, 1: task rows keep their names as declared",
        () ->
            "w"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS,
                                RuleOperation.TASK,
                                query("formatoptions", "w"),
                                Set.of(),
                                List.of(
                                    new ParameterRule(
                                        "formatoptions",
                                        Control.CLIENT,
                                        EnumSet.of(RuleOperation.TASK),
                                        null,
                                        Constraint.ANY,
                                        Use.BOTH)),
                                List.of()))
                        .get("formatoptions")));
    check(
        "round 18, 2: MAXFEATURES cannot lift a COUNT limit, alone or after COUNT",
        () ->
            Stream.of(
                    query("TYPENAMES", "a", "MAXFEATURES", "99999999"),
                    query("TYPENAMES", "a", "COUNT", "5", "MAXFEATURES", "99999999"))
                .allMatch(
                    q ->
                        apply(
                                ServiceType.WFS,
                                RuleOperation.GET_FEATURE,
                                q,
                                List.of(countRange),
                                List.of())
                            instanceof Outcome.Refuse));
    check(
        "round 18, 2: COUNT cannot lift a MAXFEATURES limit on WFS 1.0.0",
        () ->
            apply(
                    ServiceType.WFS_1_0_0,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAME", "a", "MAXFEATURES", "5", "COUNT", "99999999"),
                    List.of(
                        new ParameterRule(
                            "MAXFEATURES",
                            Control.CLIENT,
                            wfsAll,
                            null,
                            new Constraint.IntegerRange(1, 10000),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 18, 2: CRS cannot replace a fixed SRS on WMS 1.1.1",
        () ->
            apply(
                    ServiceType.WMS_1_1_1,
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "CRS", "EPSG:4326"),
                    List.of(
                        new ParameterRule(
                            "SRS", Control.FIXED, map, "EPSG:25831", Constraint.ANY, Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 18, 2: MAXFEATURES cannot pass a COUNT DENY",
        () ->
            apply(
                    ServiceType.WFS,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "MAXFEATURES", "9"),
                    List.of(
                        new ParameterRule(
                            "COUNT", Control.DENY, wfsAll, null, Constraint.ANY, Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 18, 2: with no row on either, MAXFEATURES on WFS 2.0.0 still forwards",
        () ->
            apply(
                    ServiceType.WFS,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "MAXFEATURES", "9"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "round 18, 2: an alias with its own row is governed by that row",
        () ->
            apply(
                    ServiceType.WFS,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a", "MAXFEATURES", "9"),
                    List.of(
                        countRange,
                        new ParameterRule(
                            "MAXFEATURES",
                            Control.CLIENT,
                            wfsAll,
                            null,
                            new Constraint.IntegerRange(1, 10),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "round 18, 3: a stored name with a Kelvin sign refuses its operation",
        () ->
            apply(
                    ServiceType.WFS,
                    RuleOperation.GET_FEATURE,
                    query("TYPENAMES", "a"),
                    List.of(
                        new ParameterRule(
                            "TRAVERSEXLIN\u212ADEPTH",
                            Control.FIXED,
                            wfsAll,
                            "9",
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    for (Control control : List.of(Control.FIXED, Control.DEFAULT)) {
      check(
          "round 18, 4: a blank task "
              + control
              + " binds "
              + (control == Control.FIXED ? "as stored" : "an empty string"),
          () ->
              (control == Control.FIXED ? "  " : "")
                  .equals(
                      forwarded(
                              apply(
                                  ServiceType.WMS,
                                  RuleOperation.TASK,
                                  List.of(),
                                  Set.of(),
                                  List.of(
                                      new ParameterRule(
                                          "i",
                                          control,
                                          EnumSet.of(RuleOperation.TASK),
                                          "  ",
                                          Constraint.ANY,
                                          Use.BOTH)),
                                  List.of()))
                          .get("i")));
    }
    return checks;
  }

  /** The checks labelled "round 19". */
  @TestFactory
  List<DynamicTest> round19Checks() {
    check(
        "round 19, 1: a non-ASCII row beside an ASCII row that reads alike refuses",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "MUNICODE", "1"),
                    List.of(
                        new ParameterRule(
                            "MUNICODE",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("1")),
                            Use.REQUEST)),
                    List.of(
                        new ParameterRule(
                            "MUN\u0131CODE",
                            Control.CLIENT,
                            map,
                            null,
                            Constraint.ANY,
                            Use.REQUEST)))
                instanceof Outcome.Refuse);
    check(
        "round 19, 1: a row on another operation does not respell a FIXED row",
        () ->
            "1"
                .equals(
                    forwarded(
                            apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a"),
                                List.of(
                                    new ParameterRule(
                                        "A_B",
                                        Control.FIXED,
                                        map,
                                        "1",
                                        Constraint.ANY,
                                        Use.REQUEST),
                                    new ParameterRule(
                                        "AB",
                                        Control.FIXED,
                                        EnumSet.of(RuleOperation.GET_FEATURE_INFO),
                                        "2",
                                        Constraint.ANY,
                                        Use.REQUEST)),
                                List.of()))
                        .get("A_B")));
    check(
        "round 19, 2: a lax spelling of another version's key is refused",
        () ->
            apply(
                    ServiceType.WMS,
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "S_RS", "EPSG:4326"),
                    List.of(
                        new ParameterRule(
                            "CRS",
                            Control.CLIENT,
                            map,
                            null,
                            new Constraint.OneOf(Set.of("EPSG:25831")),
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 19, 3: a client FORMATOPTIONS cannot carry callback: past the guard",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "FORMATOPTIONS", "callback:f"),
                    List.of(),
                    List.of())
                instanceof Outcome.Refuse);
    check(
        "round 19, 4: a name with an invisible character beside a valid row refuses",
        () ->
            (apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "foo_bar", "secret"),
                    List.of(
                        new ParameterRule(
                            "foo_bar", Control.DENY, mapAndInfo, null, Constraint.ANY, Use.REQUEST),
                        new ParameterRule(
                            "foo\u200B__bar",
                            Control.CLIENT,
                            map,
                            null,
                            Constraint.ANY,
                            Use.REQUEST)),
                    List.of())
                instanceof Outcome.Refuse));
    check(
        "round 19, 5: task parameters that differ by an underscore are two parameters",
        () ->
            validate(
                    List.of(
                        new ParameterRule(
                            "muni_cipi",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.TASK),
                            null,
                            Constraint.ANY,
                            Use.BOTH),
                        new ParameterRule(
                            "municipi",
                            Control.CLIENT,
                            EnumSet.of(RuleOperation.TASK),
                            null,
                            Constraint.ANY,
                            Use.BOTH)))
                == null);
    return checks;
  }

  /** The checks labelled "ogc name". */
  @TestFactory
  List<DynamicTest> ogcNameChecks() {
    check(
        "ogc name: a client key outside the OGC name characters is refused",
        () ->
            Stream.of("map.layer[b]", "a b", "k\u00e9y", "x=y", "\u200BLAYERS")
                .allMatch(
                    k ->
                        apply(
                                RuleOperation.GET_MAP,
                                query("LAYERS", "a", k, "1"),
                                List.of(),
                                List.of())
                            instanceof Outcome.Refuse));
    check(
        "ogc name: vendor keys with dots, colons and hyphens pass",
        () ->
            apply(
                    RuleOperation.GET_MAP,
                    query("LAYERS", "a", "_dc", "1", "my.key", "2", "ns:k", "3", "a-b", "4"),
                    List.of(),
                    List.of())
                instanceof Outcome.Forward);
    check(
        "ogc name: a task row loses padding and invisible characters, and goes up under its clean name",
        () ->
            "w"
                .equals(
                    forwarded(
                            apply(
                                ServiceType.WMS,
                                RuleOperation.TASK,
                                query("formatoptions", "w"),
                                Set.of(),
                                List.of(
                                    new ParameterRule(
                                        "\u00A0formatoptions\u200B",
                                        Control.CLIENT,
                                        EnumSet.of(RuleOperation.TASK),
                                        null,
                                        Constraint.ANY,
                                        Use.BOTH)),
                                List.of()))
                        .get("formatoptions")));
    check(
        "ogc name: a failed DENY over a listed key that is not a filter drops the client value",
        () ->
            forwarded(
                    apply(
                        RuleOperation.GET_MAP,
                        query("LAYERS", "a", "x_opt", "2"),
                        List.of(fixedOpt),
                        List.of(failedDeny)))
                .equals(
                    forwarded(
                        apply(RuleOperation.GET_MAP, query("LAYERS", "a"), List.of(), List.of()))));
    return checks;
  }
}
