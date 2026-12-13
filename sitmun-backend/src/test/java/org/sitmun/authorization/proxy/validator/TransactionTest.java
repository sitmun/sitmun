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
import org.sitmun.authorization.proxy.parameter.Control;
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
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

/**
 * A WFS Transaction is a write: the service must allow it, the user must hold a token and a
 * read/write permission on the layer, and no layer filter may be FIXED.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TransactionTest {

  private static final String INSERT =
      """
      <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
        <wfs:Insert><roads><name>a</name></roads></wfs:Insert>
      </wfs:Transaction>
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
    service =
        Service.builder()
            .id(153)
            .type("WFS")
            .blocked(false)
            .allowTransaction(true)
            .acceptPost(AcceptPost.AUTHENTICATED)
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

  @Test
  @DisplayName("An editor's Transaction on the layer route passes, whatever Accept POST says")
  void editorPasses() {
    service.setAcceptPost(AcceptPost.OFF);
    grant(42, "roads");
    readWrite(42);

    assertTrue(validator.validate(request("WFS", Map.of(), 42, INSERT), "testuser"));
  }

  @Test
  @DisplayName("A service that does not allow Transaction refuses it and says why")
  void switchOff() {
    service.setAllowTransaction(false);
    grant(42, "roads");
    readWrite(42);
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, INSERT);

    assertFalse(validator.validate(request, "testuser"));
    assertEquals("this service does not allow a Transaction", request.getRefusal());
  }

  @Test
  @DisplayName("A public user never sends a Transaction")
  void publicRefused() {
    grant(42, "roads");
    readWrite(42);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, INSERT), "public"));
  }

  @Test
  @DisplayName("The service route refuses a Transaction")
  void serviceRouteRefused() {
    grant(42, "roads");
    readWrite(42);

    assertFalse(validator.validate(request("WFS", Map.of(), null, INSERT), "testuser"));
  }

  @Test
  @DisplayName("A read grant without read/write access on the layer refuses a Transaction")
  void readGrantOnlyRefused() {
    grant(42, "roads");
    readWrite(43);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, INSERT), "testuser"));
  }

  @Test
  @DisplayName("A FIXED filter on the layer refuses a Transaction, an Insert included")
  void fixedLayerFilterRefused() {
    grant(42, "roads");
    readWrite(42);
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));

    assertFalse(validator.validate(request("WFS", Map.of(), 42, INSERT), "testuser"));
  }

  @Test
  @DisplayName("A FIXED filter on the service refuses a Transaction")
  void fixedServiceFilterRefused() {
    grant(42, "roads");
    readWrite(42);
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .id(2)
                .name("CQL_FILTER")
                .value("muni=1")
                .type("WFS")
                .service(service)
                .build());

    assertFalse(validator.validate(request("WFS", Map.of(), 42, INSERT), "testuser"));
  }

  @Test
  @DisplayName("Allow Transaction does not open reads sent as a body")
  void readsStillFollowAcceptPost() {
    service.setAcceptPost(AcceptPost.OFF);
    grant(42, "roads");
    String getFeature =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
          <wfs:Query typeNames="roads"/>
        </wfs:GetFeature>
        """;

    assertFalse(validator.validate(request("WFS", Map.of(), 42, getFeature), "testuser"));
  }

  @Test
  @DisplayName("An Update beside a NARROW FILTER row passes, narrowed to the filter")
  void updateNarrowed() {
    grant(42, "roads");
    readWrite(42);
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("FILTER")
                    .value(
                        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\">"
                            + "<fes:PropertyIsEqualTo><fes:ValueReference>muni</fes:ValueReference>"
                            + "<fes:Literal>1</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>")
                    .type("WFS")
                    .rule(Control.NARROW)
                    .build()));
    String update =
        """
        <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Update typeName="roads"><wfs:Property><wfs:ValueReference>name</wfs:ValueReference>
            <wfs:Value>b</wfs:Value></wfs:Property>
            <fes:Filter><fes:ResourceId rid="roads.1"/></fes:Filter></wfs:Update>
        </wfs:Transaction>
        """;
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, update);

    assertTrue(validator.validate(request, "testuser"), String.valueOf(request.getRefusal()));
    assertTrue(request.getRequestBody().contains("muni"), request.getRequestBody());
  }

  private void readWrite(int cartographyId) {
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of(cartographyId));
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
