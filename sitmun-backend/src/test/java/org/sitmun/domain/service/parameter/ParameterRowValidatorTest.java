package org.sitmun.domain.service.parameter;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;

/** The admin API checks of a 1.3.1 row. */
@DisplayName("Parameter row validation")
class ParameterRowValidatorTest {

  private final ServiceParameterRepository serviceRows = mock(ServiceParameterRepository.class);
  private final CartographyServiceParameterRepository layerRows =
      mock(CartographyServiceParameterRepository.class);
  private final CartographyParameterRepository layerSettings =
      mock(CartographyParameterRepository.class);
  private final ParameterRowValidator validator =
      new ParameterRowValidator(
          serviceRows,
          layerRows,
          layerSettings,
          new org.sitmun.infrastructure.config.SystemVariableProperties());

  private Service service;
  private Cartography layer;

  @BeforeEach
  void setup() {
    service = Service.builder().id(1).blocked(false).type("WMS").isProxied(true).build();
    layer = Cartography.builder().id(10).service(service).build();
    when(serviceRows.findByService_Id(1)).thenReturn(List.of());
    when(layerRows.findByCartography_Id(10)).thenReturn(List.of());
    when(layerRows.findByCartography_Service_Id(1)).thenReturn(List.of());
  }

  @Test
  @DisplayName("Accepts a fixed GETMAP row and a 1.3.1 VERSION row")
  void accepts() {
    assertThatCode(() -> validator.check(row(null, "FORMAT", "GETMAP", Control.FIXED, "image/png")))
        .doesNotThrowAnyException();
    assertThatCode(() -> validator.check(row(null, "VERSION", "WMS", Control.FIXED, "1.1.1")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A FIXED row needs a value; an empty value is one")
  void fixedNeedsAValue() {
    assertRefused(row(null, "TRANSPARENT", "WMS", Control.FIXED, null), "needs a value");
    assertThatCode(() -> validator.check(row(null, "TRANSPARENT", "WMS", Control.FIXED, "")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("Value and constraint agree with the rule")
  void ruleAgreement() {
    assertRefused(row(null, "DPI", "GETMAP", Control.CLIENT, "96"), "takes no value");
    ServiceParameter badDefault = row(null, "DPI", "GETMAP", Control.DEFAULT, "600");
    badDefault.setAllowed("{\"type\": \"range\", \"min\": 72, \"max\": 300}");
    assertRefused(badDefault, "must satisfy the constraint");
  }

  @Test
  @DisplayName("A constraint it cannot read is refused")
  void unreadableConstraint() {
    ServiceParameter row = row(null, "DPI", "GETMAP", Control.CLIENT, null);
    row.setAllowed("{\"type\": \"glob\", \"value\": \"*\"}");
    assertRefused(row, "cannot be read");
  }

  @Test
  @DisplayName("A name that is not an OGC name is refused")
  void ogcName() {
    assertRefused(row(null, "INFO (GFI)", "INFO", Control.FIXED, "x"), "not a valid key name");
  }

  @Test
  @DisplayName("A row needs a use and a rule")
  void useAndRule() {
    ServiceParameter noUse = row(null, "FORMAT", "WMS", Control.FIXED, "image/png");
    noUse.setUse(null);
    assertRefused(noUse, "use and a rule");
    assertRefused(row(null, "FORMAT", "WMS", null, "image/png"), "use and a rule");
  }

  @Test
  @DisplayName("Two rows of one name on the same operations overlap; nested rows may share a name")
  void overlap() {
    when(serviceRows.findByService_Id(1))
        .thenReturn(List.of(row(2, "FORMAT", "WMS", Control.FIXED, "image/png")));
    assertRefused(row(null, "format", "WMS", Control.FIXED, "image/jpeg"), "overlap");
    assertRefused(row(null, "FORMAT", "GETMAP", Control.CLIENT, null), "cannot loosen");
    assertThatCode(
            () -> validator.check(row(null, "FORMAT", "GETMAP", Control.FIXED, "image/jpeg")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A saved row is not compared with its own stored copy")
  void savedRow() {
    when(serviceRows.findByService_Id(1))
        .thenReturn(List.of(row(2, "FORMAT", "WMS", Control.FIXED, "image/png")));
    assertThatCode(() -> validator.check(row(2, "FORMAT", "WMS", Control.FIXED, "image/jpeg")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A conflict between two other stored rows does not block an unrelated row")
  void unrelatedConflict() {
    when(serviceRows.findByService_Id(1))
        .thenReturn(
            List.of(
                row(3, "ENV", "WMS", Control.FIXED, "a"),
                row(4, "env", "WMS", Control.FIXED, "b")));
    assertThatCode(() -> validator.check(row(null, "FORMAT", "WMS", Control.FIXED, "image/png")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("Inactive stored rows take part in no check")
  void inactiveSiblings() {
    ServiceParameter inactive = row(5, "FORMAT", "WMS", Control.FIXED, "image/png");
    inactive.setUse(null);
    inactive.setRule(null);
    when(serviceRows.findByService_Id(1)).thenReturn(List.of(inactive));
    assertThatCode(() -> validator.check(row(null, "FORMAT", "WMS", Control.DEFAULT, "image/jpeg")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A layer row cannot loosen a value the service fixes")
  void layerAgainstService() {
    when(serviceRows.findByService_Id(1))
        .thenReturn(List.of(row(2, "FORMAT", "WMS", Control.FIXED, "image/png")));
    assertRefused(layerRow(null, "FORMAT", "GETMAP", Control.CLIENT, null), "service fixes");
    assertThatCode(
            () -> validator.check(layerRow(null, "FORMAT", "GETMAP", Control.FIXED, "image/jpeg")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A service row cannot fix a value a layer of the service opens")
  void serviceAgainstLayers() {
    when(layerRows.findByCartography_Service_Id(1))
        .thenReturn(List.of(layerRow(20, "FORMAT", "GETMAP", Control.CLIENT, null)));
    assertRefused(row(null, "FORMAT", "WMS", Control.FIXED, "image/png"), "service fixes");
  }

  @Test
  @DisplayName("Layer rows overlap on their own layer")
  void layerOverlap() {
    when(layerRows.findByCartography_Id(10))
        .thenReturn(List.of(layerRow(20, "STYLES_X", "WMS", Control.FIXED, "a")));
    assertRefused(layerRow(null, "styles_x", "WMS", Control.FIXED, "b"), "overlap");
  }

  @Test
  @DisplayName("A layer filter list must have one filter per layer, or a single filter")
  void filterListMatchesLayers() {
    layer.setLayers(List.of("a", "b", "c"));
    assertRefused(
        layerRow(null, "CQL_FILTER", "GETMAP", Control.FIXED, "x=1;x=2"), "2 filters for 3 layers");
    assertThatCode(
            () -> validator.check(layerRow(null, "CQL_FILTER", "GETMAP", Control.FIXED, "x=1")))
        .doesNotThrowAnyException();
    assertThatCode(
            () ->
                validator.check(
                    layerRow(null, "CQL_FILTER", "GETMAP", Control.FIXED, "x=1;x=2;x=3")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("On a layer with field rules, a layer row cannot let a client ENV through")
  void layerRowBesideFieldRules() {
    when(layerSettings.findByCartography_IdAndType(10, "INFO")).thenReturn(List.of(info()));
    assertRefused(layerRow(null, "ENV", "WMS", Control.NARROW, "owner:me"), "field rules");
    assertThatCode(() -> validator.check(layerRow(null, "ENV", "WMS", Control.FIXED, "owner:me")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("On WFS, a NARROW FILTER layer row stays beside field rules; ENV does not")
  void wfsFilterBesideFieldRules() {
    service.setType("WFS");
    when(layerSettings.findByCartography_IdAndType(10, "INFO")).thenReturn(List.of(info()));
    String filter =
        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
            + "<fes:ValueReference>muni</fes:ValueReference><fes:Literal>1</fes:Literal>"
            + "</fes:PropertyIsEqualTo></fes:Filter>";
    assertThatCode(() -> validator.check(layerRow(null, "FILTER", "WFS", Control.NARROW, filter)))
        .doesNotThrowAnyException();
    assertRefused(layerRow(null, "VIEWPARAMS", "WFS", Control.NARROW, "owner:me"), "field rules");
  }

  @Test
  @DisplayName("Without field rules, a NARROW ENV layer row is accepted")
  void layerRowWithoutFieldRules() {
    assertThatCode(() -> validator.check(layerRow(null, "ENV", "WMS", Control.NARROW, "owner:me")))
        .doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A service row cannot let a client ENV through when a layer has field rules")
  void serviceRowBesideFieldRules() {
    layer.setName("parcels");
    when(layerSettings.findByCartography_Service_IdAndType(1, "INFO")).thenReturn(List.of(info()));
    assertRefused(row(null, "ENV", "WMS", Control.NARROW, "owner:me"), "parcels");
  }

  @Test
  @DisplayName("A field rule is refused while a row lets a client ENV through on the layer")
  void fieldRuleBesideOpeningRow() {
    when(layerRows.findByCartography_Id(10))
        .thenReturn(List.of(layerRow(20, "ENV", "WMS", Control.NARROW, "owner:me")));
    assertThatThrownBy(() -> validator.check(info()))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("ENV");
    CartographyParameter filter = info();
    filter.setType("FILTER");
    assertThatCode(() -> validator.check(filter)).doesNotThrowAnyException();
  }

  @Test
  @DisplayName("A field rule is refused while a service row lets a client ENV through")
  void fieldRuleBesideServiceRow() {
    when(serviceRows.findByService_Id(1))
        .thenReturn(List.of(row(2, "ENV", "WMS", Control.NARROW, "owner:me")));
    assertThatThrownBy(() -> validator.check(info()))
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining("ENV");
    when(serviceRows.findByService_Id(1))
        .thenReturn(List.of(row(2, "ENV", "WMS", Control.FIXED, "owner:me")));
    assertThatCode(() -> validator.check(info())).doesNotThrowAnyException();
  }

  private CartographyParameter info() {
    return CartographyParameter.builder()
        .id(30)
        .name("owner")
        .type("INFO")
        .cartography(layer)
        .build();
  }

  private void assertRefused(Object row, String reason) {
    assertThatThrownBy(
            () -> {
              if (row instanceof ServiceParameter serviceRow) {
                validator.check(serviceRow);
              } else {
                validator.check((CartographyServiceParameter) row);
              }
            })
        .isInstanceOf(BusinessRuleException.class)
        .hasMessageContaining(reason);
  }

  private ServiceParameter row(Integer id, String name, String type, Control rule, String value) {
    return ServiceParameter.builder()
        .id(id)
        .name(name)
        .type(type)
        .use(Use.REQUEST)
        .rule(rule)
        .value(value)
        .service(service)
        .build();
  }

  private CartographyServiceParameter layerRow(
      Integer id, String name, String type, Control rule, String value) {
    return CartographyServiceParameter.builder()
        .id(id)
        .name(name)
        .type(type)
        .use(Use.REQUEST)
        .rule(rule)
        .value(value)
        .cartography(layer)
        .build();
  }
}
