package org.sitmun.authorization.proxy.validator;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.LinkedHashMap;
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
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.cartography.style.CartographyStyle;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

/**
 * A layer with field rules (INFO rows) takes no client filter or vendor parameter on a map, and
 * only its own styles: a style or a filter that reads a hidden field shows its values on the image.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class FieldRuleRequestTest {

  @Mock private ServiceRepository serviceRepository;
  @Mock private UserRepository userRepository;
  @Mock private ApplicationRepository applicationRepository;
  @Mock private TerritoryRepository territoryRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private CartographyServiceParameterRepository cartographyServiceParameterRepository;
  @Mock private RoleRepository roleRepository;

  private ServiceResourceAccessValidator validator;
  private Service service;

  @BeforeEach
  void setUp() {
    validator =
        new ServiceResourceAccessValidator(
            serviceRepository,
            userRepository,
            applicationRepository,
            territoryRepository,
            cartographyRepository,
            cartographyServiceParameterRepository,
            roleRepository,
            new org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy(
                org.mockito.Mockito.mock(
                    org.sitmun.administration.service.extractor.HttpClientFactory.class),
                org.mockito.Mockito.mock(
                    org.sitmun.domain.cartography.parameter.CartographyParameterRepository.class)));
    service = Service.builder().id(153).type("WMS").blocked(false).build();
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("public", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(userRepository.findByUsername("public")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
  }

  @Test
  @DisplayName("On a layer with field rules, GetMap STYLES names only a style set up on the layer")
  void styleOutsideTheLayer() {
    grant(true, "plain");
    ConfigProxyRequestDto request = request(query("STYLES", "by_owner"), 42);

    assertFalse(validator.validate(request, "public"));
    assertEquals(
        "STYLES names a style not set up on the layer; a layer with field rules takes only its own",
        request.getRefusal());
    assertTrue(validator.validate(request(query("STYLES", "plain"), 42), "public"));
    assertTrue(validator.validate(request(query("STYLES", ""), 42), "public"));
  }

  @Test
  @DisplayName("Without field rules, GetMap STYLES may name any server style, as before")
  void anyStyleWithoutRules() {
    grant(false, "plain");

    assertTrue(validator.validate(request(query("STYLES", "by_owner"), 42), "public"));
  }

  @Test
  @DisplayName("GetLegendGraphic STYLE follows the same rule")
  void legendStyle() {
    grant(true, "plain");
    Map<String, String> legend =
        new LinkedHashMap<>(
            Map.of("REQUEST", "GetLegendGraphic", "LAYER", "roads", "STYLE", "by_owner"));
    ConfigProxyRequestDto request = request(legend, 42);

    assertFalse(validator.validate(request, "public"));
    assertEquals(
        "STYLE names a style not set up on the layer; a layer with field rules takes only its own",
        request.getRefusal());
  }

  @Test
  @DisplayName("On a layer with field rules, a client ENV or CQL_FILTER is refused by name")
  void vendorKeys() {
    grant(true, "plain");
    for (String key : List.of("ENV", "CQL_FILTER", "cql_filter", "VIEWPARAMS", "FILTER")) {
      ConfigProxyRequestDto request = request(query(key, "a:1"), 42);

      assertFalse(validator.validate(request, "public"), key);
      assertEquals(key + " is refused on a layer with field rules", request.getRefusal());
    }
  }

  @Test
  @DisplayName("Through the service path, GetMap of a layer with field rules is refused")
  void servicePath() {
    grant(true, "plain");

    assertFalse(validator.validate(request(query(), null), "public"));
  }

  @Test
  @DisplayName("Through the service path, GetMap of a layer without field rules passes")
  void servicePathWithoutRules() {
    grant(false, "plain");

    assertTrue(validator.validate(request(query(), null), "public"));
  }

  private void grant(boolean fieldRules, String... styles) {
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getId()).thenReturn(42);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(List.of("roads"));
    lenient()
        .when(cartography.getParameters())
        .thenReturn(
            fieldRules
                ? Set.of(CartographyParameter.builder().id(7).name("name").type("INFO").build())
                : Set.of(CartographyParameter.builder().id(8).name("name").type("FILTER").build()));
    lenient()
        .when(cartography.getStyles())
        .thenReturn(
            Set.of(
                java.util.Arrays.stream(styles)
                    .map(name -> CartographyStyle.builder().name(name).build())
                    .toArray(CartographyStyle[]::new)));
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));
  }

  private static Map<String, String> query(String... keysAndValues) {
    Map<String, String> parameters = new LinkedHashMap<>();
    parameters.put("REQUEST", "GetMap");
    parameters.put("LAYERS", "roads");
    for (int i = 0; i < keysAndValues.length; i += 2) {
      parameters.put(keysAndValues[i], keysAndValues[i + 1]);
    }
    return parameters;
  }

  private static ConfigProxyRequestDto request(
      Map<String, String> parameters, Integer cartographyId) {
    return ConfigProxyRequestDto.builder()
        .appId(1)
        .terId(1)
        .type("WMS")
        .typeId(153)
        .parameters(parameters)
        .cartographyId(cartographyId)
        .build();
  }
}
