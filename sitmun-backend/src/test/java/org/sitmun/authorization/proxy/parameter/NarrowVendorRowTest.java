package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.sitmun.authorization.proxy.parameter.ParameterResolver.Outcome;

/**
 * A NARROW ENV or VIEWPARAMS row sends its pairs as stored and takes client pairs only for keys its
 * allowed list names.
 */
class NarrowVendorRowTest {

  private static final Set<RuleOperation> WMS_OPERATIONS =
      EnumSet.of(RuleOperation.GET_MAP, RuleOperation.GET_FEATURE_INFO);

  private static ParameterRule narrow(String name, String value, Constraint allowed) {
    return new ParameterRule(name, Control.NARROW, WMS_OPERATIONS, value, allowed, Use.REQUEST);
  }

  private static Outcome resolve(ParameterRule row, String... pairs) {
    List<QueryPair> client = new ArrayList<>(List.of(new QueryPair("LAYERS", "a")));
    for (int i = 0; i < pairs.length; i += 2) {
      client.add(new QueryPair(pairs[i], pairs[i + 1]));
    }
    return ParameterResolver.resolve(
        ServiceType.WMS_STORED,
        RuleOperation.GET_MAP,
        client,
        Set.of("a"),
        List.of(row),
        List.of());
  }

  private static Map<String, String> forwarded(Outcome outcome) {
    assertThat(outcome).isInstanceOf(Outcome.Forward.class);
    return ((Outcome.Forward) outcome).upstream();
  }

  private static String refusal(Outcome outcome) {
    assertThat(outcome).isInstanceOf(Outcome.Refuse.class);
    return ((Outcome.Refuse) outcome).reason();
  }

  @ParameterizedTest
  @ValueSource(strings = {"ENV", "VIEWPARAMS"})
  @DisplayName("Save: NARROW is accepted on ENV and VIEWPARAMS, with or without an allowed list")
  void saves(String name) {
    assertThat(
            RuleValidation.validate(
                narrow(name, "muni:#{TERR_COD}", Constraint.ANY), ServiceType.WMS_STORED))
        .isNull();
    assertThat(
            RuleValidation.validate(
                narrow(name, "muni:1", new Constraint.OneOf(Set.of("color"))),
                ServiceType.WMS_STORED))
        .isNull();
  }

  @Test
  @DisplayName("Save: NARROW on another key, or a value that is not key:value pairs, is refused")
  void refusedOnSave() {
    assertThat(
            RuleValidation.validate(
                narrow("FORMAT_OPTIONS", "dpi:90", Constraint.ANY), ServiceType.WMS_STORED))
        .contains("NARROW");
    assertThat(
            RuleValidation.validate(narrow("ENV", "muni", Constraint.ANY), ServiceType.WMS_STORED))
        .contains("key:value");
    assertThat(RuleValidation.validate(narrow("ENV", "", Constraint.ANY), ServiceType.WMS_STORED))
        .isNotNull();
  }

  @Test
  @DisplayName("No client ENV: the row's pairs go as stored")
  void rowAlone() {
    assertThat(forwarded(resolve(narrow("ENV", "muni:1", Constraint.ANY))))
        .containsEntry("ENV", "muni:1");
  }

  @Test
  @DisplayName("No allowed list: a client ENV beside the row is refused")
  void noListRefusesClient() {
    assertThat(refusal(resolve(narrow("ENV", "muni:1", Constraint.ANY), "env", "color:red")))
        .contains("color");
  }

  @Test
  @DisplayName("A client pair for a key the row sets is refused, whatever its case")
  void rowKeyRefused() {
    ParameterRule row = narrow("ENV", "muni:1", new Constraint.OneOf(Set.of("color", "muni")));
    assertThat(refusal(resolve(row, "ENV", "Muni:2"))).contains("Muni");
  }

  @Test
  @DisplayName("Allowed keys are merged after the row's pairs; an unlisted key is refused")
  void allowedKeysMerged() {
    ParameterRule row = narrow("ENV", "muni:1", new Constraint.OneOf(Set.of("color", "size")));
    assertThat(forwarded(resolve(row, "env", "color:red;size:2")))
        .containsEntry("ENV", "muni:1;color:red;size:2")
        .doesNotContainKey("env");
    assertThat(refusal(resolve(row, "ENV", "color:red;all:true"))).contains("all");
  }

  @Test
  @DisplayName("An allowed list of key:value pairs admits only those values")
  void allowedPairs() {
    ParameterRule row = narrow("VIEWPARAMS", "muni:1", new Constraint.OneOf(Set.of("color:red")));
    assertThat(forwarded(resolve(row, "VIEWPARAMS", "color:red")))
        .containsEntry("VIEWPARAMS", "muni:1;color:red");
    assertThat(resolve(row, "VIEWPARAMS", "color:blue")).isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName(
      "Malformed or repeated client pairs are refused; escaped separators stay in the value")
  void clientPairs() {
    ParameterRule row = narrow("ENV", "muni:1", new Constraint.OneOf(Set.of("label")));
    assertThat(resolve(row, "ENV", "label")).isInstanceOf(Outcome.Refuse.class);
    assertThat(resolve(row, "ENV", ":x")).isInstanceOf(Outcome.Refuse.class);
    assertThat(resolve(row, "ENV", "label:a;label:b")).isInstanceOf(Outcome.Refuse.class);
    assertThat(forwarded(resolve(row, "ENV", "label:a\\;b\\:c")))
        .containsEntry("ENV", "muni:1;label:a\\;b\\:c");
  }

  @Test
  @DisplayName(
      "VIEWPARAMS: a client value with a second set (unescaped ',') is refused, so no layer"
          + " escapes the row")
  void viewParamsOneSet() {
    // GeoServer 2.27.2: on LAYERS=sv,sv, "state:Texas;color:red,state:Ohio" gave the second
    // layer state:Ohio.
    ParameterRule row =
        narrow("VIEWPARAMS", "state:Texas", new Constraint.OneOf(Set.of("color", "state")));
    Outcome twoLayers =
        ParameterResolver.resolve(
            ServiceType.WMS_STORED,
            RuleOperation.GET_MAP,
            List.of(
                new QueryPair("LAYERS", "a,b"),
                new QueryPair("VIEWPARAMS", "color:red,state:Ohio")),
            Set.of("a", "b"),
            List.of(narrow("VIEWPARAMS", "state:Texas", new Constraint.OneOf(Set.of("color")))),
            List.of());
    assertThat(refusal(twoLayers)).contains("one set");
    assertThat(refusal(resolve(row, "VIEWPARAMS", "color:red,"))).contains("one set");
    assertThat(forwarded(resolve(row, "VIEWPARAMS", "color:red\\,blue")))
        .containsEntry("VIEWPARAMS", "state:Texas;color:red\\,blue");
  }

  @Test
  @DisplayName("Save: a NARROW VIEWPARAMS row holds one set; ENV takes ',' in a value")
  void viewParamsRowOneSet() {
    assertThat(
            RuleValidation.validate(
                narrow("VIEWPARAMS", "state:1,state:2", Constraint.ANY), ServiceType.WMS_STORED))
        .contains("one set");
    assertThat(
            RuleValidation.validate(
                narrow("VIEWPARAMS", "codes:1\\,2", Constraint.ANY), ServiceType.WMS_STORED))
        .isNull();
    assertThat(
            RuleValidation.validate(
                narrow("ENV", "codes:1,2", Constraint.ANY), ServiceType.WMS_STORED))
        .isNull();
    ParameterRule env = narrow("ENV", "muni:1", new Constraint.OneOf(Set.of("color")));
    assertThat(forwarded(resolve(env, "ENV", "color:red,blue")))
        .containsEntry("ENV", "muni:1;color:red,blue");
  }

  @Test
  @DisplayName(
      "A resolved variable stays inside its pair: ';', ':', ',' and '\\' are escaped as GeoServer"
          + " reads them")
  void escapedVariableValue() {
    // GeoServer 2.27.2 unescaped "08001\,08002" in VIEWPARAMS to 08001,08002 (decision 57).
    assertThat(VendorPairs.escape("Foo;muni:99")).isEqualTo("Foo\\;muni\\:99");
    assertThat(VendorPairs.escape("08001,08002")).isEqualTo("08001\\,08002");
    assertThat(VendorPairs.escape("ends\\")).isEqualTo("ends\\\\");
    assertThat(VendorPairs.pairs("name:" + VendorPairs.escape("Foo;muni:99,x\\")).orElseThrow())
        .hasSize(1);
    assertThat(VendorPairs.holdsPairs("env")).isTrue();
    assertThat(VendorPairs.holdsPairs("CQL_FILTER")).isFalse();
  }

  @Test
  @DisplayName("A value ending in an unpaired '\\' is refused on save and from a client")
  void danglingBackslash() {
    assertThat(
            RuleValidation.validate(
                narrow("ENV", "k:v\\", new Constraint.OneOf(Set.of("a"))), ServiceType.WMS_STORED))
        .isNotNull();
    assertThat(
            RuleValidation.validate(
                narrow("ENV", "k:v\\\\", new Constraint.OneOf(Set.of("a"))),
                ServiceType.WMS_STORED))
        .isNull();
    ParameterRule row = narrow("ENV", "k:v", new Constraint.OneOf(Set.of("a")));
    assertThat(resolve(row, "ENV", "a:1\\")).isInstanceOf(Outcome.Refuse.class);
  }

  @Test
  @DisplayName("A layer row of the key of a service NARROW ENV or VIEWPARAMS row is refused")
  void layerCannotReplaceServicePairs() {
    for (String key : List.of("ENV", "VIEWPARAMS")) {
      ParameterRule service = narrow(key, "muni:1", Constraint.ANY);
      for (ParameterRule layer :
          List.of(
              narrow(key.toLowerCase(java.util.Locale.ROOT), "color:x", Constraint.ANY),
              new ParameterRule(
                  key, Control.DENY, WMS_OPERATIONS, null, Constraint.ANY, Use.REQUEST),
              new ParameterRule(
                  key, Control.DEFAULT, WMS_OPERATIONS, "color:x", Constraint.ANY, Use.REQUEST))) {
        assertThat(RuleValidation.validate(List.of(service), List.of(layer)))
            .isEqualTo(layer.name() + " cannot replace the pairs a NARROW service row sends");
        Outcome outcome =
            ParameterResolver.resolve(
                ServiceType.WMS_STORED,
                RuleOperation.GET_MAP,
                List.of(new QueryPair("LAYERS", "a")),
                Set.of("a"),
                List.of(service),
                List.of(layer));
        assertThat(forwarded(outcome)).containsEntry(key, "muni:1").doesNotContainValue("color:x");
      }
    }
  }

  @Test
  @DisplayName("A NARROW ENV row is not stopped on GetMap: the backstop covers NARROW FILTER only")
  void noBackstopForEnv() {
    assertThat(forwarded(resolve(narrow("ENV", "muni:1", Constraint.ANY)))).containsKey("ENV");
  }

  @Test
  @DisplayName(
      "A NARROW row that no longer validates fails closed as FIXED: its value is still sent")
  void failedNarrowSendsValue() {
    ParameterRule broken = narrow("ENV", "muni", Constraint.ANY);
    assertThat(RulePrecedence.standing(broken, ServiceType.WMS_STORED, RuleOperation.GET_MAP))
        .hasValueSatisfying(
            rule -> {
              assertThat(rule.control()).isEqualTo(Control.FIXED);
              assertThat(rule.value()).isEqualTo("muni");
            });
  }
}
