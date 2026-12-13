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
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.AcceptPost;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

/** The WFS service's Accept POST value decides who may send a body. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AcceptPostTest {

  private static final String GET_FEATURE =
      """
      <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
        <wfs:Query typeNames="ns:roads"/>
      </wfs:GetFeature>
      """;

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
    service = Service.builder().id(153).type("WFS").blocked(false).build();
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

  @Test
  @DisplayName("A new service accepts no body")
  void offByDefault() {
    assertEquals(AcceptPost.OFF, Service.builder().build().getAcceptPost());
  }

  @Test
  @DisplayName("OFF refuses a WFS body from every user and says why")
  void offRefusesEveryone() {
    grant(42, "ns:roads");
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertFalse(validator.validate(request, "testuser"));
    assertEquals("this service does not accept a request body", request.getRefusal());
    assertFalse(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "public"));
  }

  @Test
  @DisplayName("AUTHENTICATED takes a body from a user with a token, not from a public user")
  void authenticatedOnly() {
    service.setAcceptPost(AcceptPost.AUTHENTICATED);
    grant(42, "ns:roads");

    assertTrue(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "testuser"));
    assertFalse(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "public"));
  }

  @Test
  @DisplayName("EVERYONE takes a body from a public user too")
  void everyone() {
    service.setAcceptPost(AcceptPost.EVERYONE);
    grant(42, "ns:roads");

    assertTrue(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "public"));
  }

  @Test
  @DisplayName("A Transaction never comes from a public user, even under EVERYONE")
  void transactionNeverPublic() {
    service.setAcceptPost(AcceptPost.EVERYONE);
    grant(42, "ns:roads");
    String update =
        """
        <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
          <wfs:Update typeName="ns:roads"/>
        </wfs:Transaction>
        """;

    assertFalse(validator.validate(request("WFS", Map.of(), 42, update), "public"));
  }

  @Test
  @DisplayName("A GET request needs no Accept POST")
  void getUnaffected() {
    grant(42, "ns:roads");

    assertTrue(
        validator.validate(
            request("WFS", query("REQUEST", "GetFeature", "TYPENAMES", "ns:roads"), 42, null),
            "public"));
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
