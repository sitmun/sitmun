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
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.AcceptPost;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

/** GetPropertyValue is a WFS read with GetFeature's rules. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class GetPropertyValueTest {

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
    service =
        Service.builder()
            .id(153)
            .type("WFS")
            .blocked(false)
            .acceptPost(AcceptPost.EVERYONE)
            .build();
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("public", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(mock(User.class)));
    when(userRepository.findByUsername("public")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
  }

  private static final String BODY =
      """
      <wfs:GetPropertyValue service="WFS" version="2.0.0" valueReference="name"
          xmlns:wfs="http://www.opengis.net/wfs/2.0">
        <wfs:Query typeNames="%s"/>
      </wfs:GetPropertyValue>
      """;

  @Test
  @DisplayName("A KVP GetPropertyValue on a granted type passes with its VALUEREFERENCE")
  void kvpPasses() {
    grant(42, "roads");
    ConfigProxyRequestDto request =
        request(
            "WFS",
            query(
                "SERVICE",
                "WFS",
                "VERSION",
                "2.0.0",
                "REQUEST",
                "GetPropertyValue",
                "TYPENAMES",
                "roads",
                "VALUEREFERENCE",
                "name"),
            42,
            null);

    assertTrue(validator.validate(request, "public"));
    assertEquals("name", request.getUpstreamParameters().get("VALUEREFERENCE"));
  }

  @Test
  @DisplayName("A KVP GetPropertyValue that names no type is refused")
  void kvpNoType() {
    grant(42, "roads");

    assertFalse(
        validator.validate(
            request(
                "WFS",
                query("SERVICE", "WFS", "REQUEST", "GetPropertyValue", "VALUEREFERENCE", "name"),
                42,
                null),
            "public"));
  }

  @Test
  @DisplayName("A GetPropertyValue body on a granted type passes, an ungranted one is refused")
  void bodyFollowsTheGrant() {
    grant(42, "roads");

    assertTrue(validator.validate(request("WFS", Map.of(), 42, BODY.formatted("roads")), "public"));
    assertFalse(
        validator.validate(request("WFS", Map.of(), 42, BODY.formatted("rivers")), "public"));
  }

  @Test
  @DisplayName("A GetPropertyValue body follows Accept POST")
  void bodyFollowsAcceptPost() {
    service.setAcceptPost(AcceptPost.AUTHENTICATED);
    grant(42, "roads");

    assertFalse(
        validator.validate(request("WFS", Map.of(), 42, BODY.formatted("roads")), "public"));
  }

  @Test
  @DisplayName("A layer's FIXED filter goes upstream on GetPropertyValue as it does on GetFeature")
  void fixedFilterApplies() {
    grant(42, "roads");
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));
    ConfigProxyRequestDto request =
        request(
            "WFS",
            query(
                "SERVICE",
                "WFS",
                "VERSION",
                "2.0.0",
                "REQUEST",
                "GetPropertyValue",
                "TYPENAMES",
                "roads",
                "VALUEREFERENCE",
                "name"),
            42,
            null);

    assertTrue(validator.validate(request, "public"));
    assertEquals("muni=1", request.getUpstreamParameters().get("CQL_FILTER"));
  }

  @Test
  @DisplayName(
      "A GetPropertyValue body with its own Filter beside a layer's FIXED filter is refused")
  void bodyBesideFixedFilter() {
    grant(42, "roads");
    when(cartographyServiceParameterRepository.existsByCartography_Id(42)).thenReturn(true);
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));

    String filtered =
        """
        <wfs:GetPropertyValue service="WFS" version="2.0.0" valueReference="name"
            xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="roads"><fes:Filter/></wfs:Query>
        </wfs:GetPropertyValue>
        """;

    assertFalse(validator.validate(request("WFS", Map.of(), 42, filtered), "public"));
  }

  private void grant(int id, String... layers) {
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getId()).thenReturn(id);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(List.of(layers));
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));
  }

  private static Map<String, String> query(String... keysAndValues) {
    Map<String, String> parameters = new LinkedHashMap<>();
    for (int i = 0; i < keysAndValues.length; i += 2) {
      parameters.put(keysAndValues[i], keysAndValues[i + 1]);
    }
    return parameters;
  }

  private static ConfigProxyRequestDto request(
      String type, Map<String, String> parameters, Integer cartographyId, String body) {
    return ConfigProxyRequestDto.builder()
        .appId(1)
        .terId(1)
        .type(type)
        .typeId(153)
        .parameters(parameters)
        .cartographyId(cartographyId)
        .requestBody(body)
        .build();
  }
}
