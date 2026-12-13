package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.EnumSet;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** How a 1.3.1 service or layer row reads as a rule. */
class StoredRowsTest {

  @Test
  @DisplayName("A 1.3.1 service type carries no version")
  void serviceTypes() {
    assertThat(StoredRows.serviceType("WMS")).contains(ServiceType.WMS_STORED);
    assertThat(StoredRows.serviceType(" wfs")).contains(ServiceType.WFS_STORED);
    assertThat(StoredRows.serviceType("WMTS")).contains(ServiceType.WMTS_STORED);
    assertThat(StoredRows.serviceType("TC")).isEmpty();
    assertThat(StoredRows.serviceType(null)).isEmpty();
  }

  @Test
  @DisplayName("The type says which operations a row applies to")
  void operations() {
    assertThat(StoredRows.operations("WMS", "WMS"))
        .isEqualTo(
            EnumSet.of(
                RuleOperation.GET_CAPABILITIES,
                RuleOperation.GET_MAP,
                RuleOperation.GET_FEATURE_INFO,
                RuleOperation.GET_LEGEND_GRAPHIC,
                RuleOperation.DESCRIBE_LAYER));
    assertThat(StoredRows.operations("WMS", "getmap")).isEqualTo(EnumSet.of(RuleOperation.GET_MAP));
    assertThat(StoredRows.operations("WMS", "INFO"))
        .isEqualTo(EnumSet.of(RuleOperation.GET_FEATURE_INFO));
    assertThat(StoredRows.operations("WFS", "WFS"))
        .isEqualTo(
            EnumSet.of(
                RuleOperation.GET_CAPABILITIES,
                RuleOperation.GET_FEATURE,
                RuleOperation.GET_PROPERTY_VALUE,
                RuleOperation.DESCRIBE_FEATURE_TYPE,
                RuleOperation.TRANSACTION));
    assertThat(StoredRows.operations("WMTS", "WMTS"))
        .isEqualTo(EnumSet.of(RuleOperation.GET_CAPABILITIES, RuleOperation.GET_TILE));
  }

  @Test
  @DisplayName("A row its service type does not allow, VARY or OLPARAM, applies to nothing")
  void notAllowed() {
    assertThat(StoredRows.operations("WFS", "OLPARAM")).isEmpty();
    assertThat(StoredRows.operations("WFS", "WMS")).isEmpty();
    assertThat(StoredRows.operations("WMS", "WMTS")).isEmpty();
    assertThat(StoredRows.operations("WMS", "VARY")).isEmpty();
    assertThat(StoredRows.operations("TC", "WMS")).isEmpty();
  }

  @Test
  @DisplayName("A stored row with no use or rule is inactive")
  void inactive() {
    assertThat(StoredRows.stored("FORMAT", "WMS", "WMS", null, Control.FIXED, "x", null)).isEmpty();
    assertThat(StoredRows.stored("FORMAT", "WMS", "WMS", Use.REQUEST, null, "x", null)).isEmpty();
    assertThat(StoredRows.stored("FORMAT", "WMS", "WFS", Use.REQUEST, Control.FIXED, "x", null))
        .isEmpty();
  }

  @Test
  @DisplayName("A stored FIXED row with no value is fixed empty, as Oracle stores an empty value")
  void storedEmptyFixed() {
    assertThat(
            StoredRows.stored("TRANSPARENT", "WMS", "WMS", Use.REQUEST, Control.FIXED, null, null))
        .get()
        .extracting(ParameterRule::value)
        .isEqualTo("");
  }

  @Test
  @DisplayName("An edited row keeps its value as sent and reads its constraint")
  void edited() {
    ParameterRule rule =
        StoredRows.edited(
            "DPI",
            "GETMAP",
            "WMS",
            Use.REQUEST,
            Control.CLIENT,
            null,
            "{\"type\": \"range\", \"min\": 72, \"max\": 300}");
    assertThat(rule.value()).isNull();
    assertThat(rule.constraint()).isEqualTo(new Constraint.IntegerRange(72, 300));
    assertThat(rule.operations()).isEqualTo(EnumSet.of(RuleOperation.GET_MAP));
  }
}
