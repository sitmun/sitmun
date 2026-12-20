package org.sitmun.authorization.client.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.sitmun.administration.service.extractor.HttpClientFactory;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.validator.ServiceResourceAccessValidator;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.cartography.parameter.FeatureInfoFormatOptions;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("Search types on a proxied layer, checked against the proxy's rules")
class SearchTypeProxyCheckTest {

  private static final String FES = "http://www.opengis.net/fes/2.0";

  @Mock private ServiceRepository serviceRepository;
  @Mock private UserRepository userRepository;
  @Mock private ApplicationRepository applicationRepository;
  @Mock private TerritoryRepository territoryRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private CartographyServiceParameterRepository cartographyServiceParameterRepository;
  @Mock private CartographyParameterRepository cartographyParameterRepository;
  @Mock private RoleRepository roleRepository;
  @Mock private HttpClientFactory http;

  private SearchTypeProxyCheck check;
  private Service service;
  private Cartography layer;

  private final ProfileContext context =
      ProfileContext.builder().username("u").appId(1).territoryId(1).build();

  @BeforeEach
  void setUp() throws IOException {
    when(http.executeRequest(any())).thenThrow(new IOException("no upstream in this test"));
    check =
        new SearchTypeProxyCheck(
            new ServiceResourceAccessValidator(
                serviceRepository,
                userRepository,
                applicationRepository,
                territoryRepository,
                cartographyRepository,
                cartographyServiceParameterRepository,
                roleRepository,
                new TransactionFieldPolicy(http, cartographyParameterRepository)));
    service =
        Service.builder()
            .id(153)
            .type("WFS")
            .serviceURL("http://up/wfs")
            .isProxied(true)
            .blocked(false)
            .parameters(new HashSet<>())
            .build();
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("u", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(userRepository.findByUsername("u")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    layer = mock(Cartography.class);
    lenient().when(layer.getId()).thenReturn(42);
    lenient().when(layer.getService()).thenReturn(service);
    lenient().when(layer.getLayers()).thenReturn(List.of("app:places"));
    lenient().when(layer.getParameters()).thenReturn(Set.of());
    lenient().when(layer.getStyles()).thenReturn(Set.of());
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(layer));
  }

  private static Map<String, Object> searchType(String queried) {
    return Map.of(
        "queryProperties",
        Map.of("firstQueryWord", List.of(queried)),
        "outputProperties",
        List.of("place"),
        "dataIdProperty",
        List.of("code"));
  }

  private Optional<String> refusal(Map<String, Object> type) {
    return check.forProfile(context, List.of(layer)).refusal(42, type);
  }

  private void layerRow(String name, Control rule, String value) {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name(name)
                    .value(value)
                    .type("WFS")
                    .rule(rule)
                    .build()));
    when(cartographyServiceParameterRepository.existsByCartography_Id(42)).thenReturn(true);
  }

  private static String placeFilter() {
    return "<fes:Filter xmlns:fes=\""
        + FES
        + "\"><fes:PropertyIsEqualTo><fes:ValueReference>place</fes:ValueReference>"
        + "<fes:Literal>a</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";
  }

  @Test
  @DisplayName("A type on a proxied layer with no rows passes all three requests")
  void plainLayer() {
    assertThat(refusal(searchType("place"))).isEmpty();
  }

  @Test
  @DisplayName("A type on a direct layer is not checked: the browser calls the service")
  void directLayer() {
    service.setIsProxied(false);

    assertThat(refusal(searchType("place"))).isEmpty();
    verify(serviceRepository, never()).findById(any());
  }

  @Test
  @DisplayName("A FIXED FILTER row refuses the typed filter, so the type is left out")
  void fixedFilterRow() {
    layerRow("FILTER", Control.FIXED, placeFilter());

    assertThat(refusal(searchType("place")))
        .hasValueSatisfying(
            reason -> assertThat(reason).startsWith("the typing GetFeature is refused"));
  }

  @Test
  @DisplayName("A NARROW FILTER row in the type's filter version is joined, so the type passes")
  void narrowFilterRow() {
    layerRow("FILTER", Control.NARROW, placeFilter());

    assertThat(refusal(searchType("place"))).isEmpty();
  }

  @Test
  @DisplayName("A NARROW FILTER row in another filter version refuses the typed filter")
  void narrowFilterRowInAnotherVersion() {
    layerRow("FILTER", Control.NARROW, placeFilter());
    service
        .getParameters()
        .add(
            org.sitmun.domain.service.parameter.ServiceParameter.builder()
                .id(2)
                .name("VERSION")
                .value("1.1.0")
                .type("WFS")
                .build());

    assertThat(refusal(searchType("place"))).isPresent();
  }

  @Test
  @DisplayName("On a layer with field settings, a type that searches a hidden field is left out")
  void hiddenField() {
    CartographyParameter place = info(7, "place", true);
    CartographyParameter code = info(8, "code", true);
    CartographyParameter secret = info(9, "secret", false);
    when(layer.getParameters()).thenReturn(Set.of(place, code, secret));
    when(cartographyParameterRepository.findByCartography_IdAndType(42, "INFO"))
        .thenReturn(List.of(place, code, secret));

    assertThat(refusal(searchType("place"))).isEmpty();
    assertThat(refusal(searchType("secret"))).isPresent();
  }

  @Test
  @DisplayName("A layer the profile does not publish is refused")
  void unpublishedLayer() {
    assertThat(check.forProfile(context, List.of(layer)).refusal(43, searchType("place")))
        .isPresent();
  }

  @Test
  @DisplayName("Checked as given roles, a refused type names the request, a code and the reason")
  void checkAsRoles() {
    layerRow("FILTER", Control.FIXED, placeFilter());

    assertThat(check.check(layer, searchType("place"), 1, List.of(mock(Role.class)), "admin"))
        .hasValueSatisfying(
            finding -> {
              assertThat(finding.request()).isEqualTo("the typing GetFeature");
              assertThat(finding.code()).isEqualTo("refused");
              assertThat(finding.message()).contains("FIXED FILTER row");
            });
  }

  @Test
  @DisplayName("Checked as roles that reach no layer of the service, the finding says so")
  void checkAsRolesWithoutGrant() {
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1))).thenReturn(List.of());

    assertThat(check.check(layer, searchType("place"), 1, List.of(mock(Role.class)), "admin"))
        .hasValueSatisfying(finding -> assertThat(finding.code()).isEqualTo("no-layer-grant"));
  }

  private static CartographyParameter info(int id, String name, boolean show) {
    FeatureInfoFormatOptions options = new FeatureInfoFormatOptions();
    options.setShow(show);
    return CartographyParameter.builder().id(id).name(name).type("INFO").options(options).build();
  }
}
