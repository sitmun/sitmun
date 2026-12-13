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

/** Hostile requests the OGC request policy already refuses. */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ProxyRequestPolicySafePathsTest {

  @Mock private ServiceRepository serviceRepository;
  @Mock private UserRepository userRepository;
  @Mock private ApplicationRepository applicationRepository;
  @Mock private TerritoryRepository territoryRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private CartographyServiceParameterRepository cartographyServiceParameterRepository;
  @Mock private RoleRepository roleRepository;

  private ServiceResourceAccessValidator validator;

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
    Service service =
        Service.builder()
            .id(153)
            .type("WMS")
            .blocked(false)
            .acceptPost(AcceptPost.EVERYONE)
            .build();
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getId()).thenReturn(42);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(List.of("id1", "ns:roads"));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));
  }

  @Test
  @DisplayName("The baseline GetMap is allowed, so each refusal below is the probe's doing")
  void baselineAllowed() {
    assertTrue(allows("WMS", getMap(), null));
  }

  @Test
  @DisplayName("Vendor parameters the layer does not set are refused")
  void vendorParametersRefused() {
    for (String name :
        List.of(
            "CQL_FILTER",
            "VIEWPARAMS",
            "ENV",
            "FEATUREID",
            "FILTER",
            "map",
            "SLD",
            "SLD_BODY",
            "NAMESPACES",
            "amp;SLD",
            "LAYERS[]",
            "")) {
      Map<String, String> query = getMap();
      query.put(name, "x");
      assertFalse(allows("WMS", query, null), name);
    }
  }

  @Test
  @DisplayName("An empty value still counts as the parameter")
  void emptyValueRefused() {
    Map<String, String> query = getMap();
    query.put("SLD_BODY", "");
    assertFalse(allows("WMS", query, null));
  }

  @Test
  @DisplayName("A padded or NUL-suffixed REQUEST key does not name an operation")
  void paddedRequestKeyRefused() {
    assertFalse(allows("WMS", query("REQUEST\u0000", "GetMap", "LAYERS", "id1,ns:roads"), null));
    Map<String, String> padded = getMap();
    padded.put("REQUEST ", "Transaction");
    assertFalse(allows("WMS", padded, null));
  }

  @Test
  @DisplayName("Malformed, multi-root, DTD and unknown-root XML bodies are refused")
  void hostileBodiesRefused() {
    String wfs = "xmlns:wfs=\"http://www.opengis.net/wfs/2.0\"";
    for (String body :
        List.of(
            "<wfs:GetFeature "
                + wfs
                + "><wfs:Query typeNames=\"ns:roads\"/></wfs:GetFeature><wfs:Transaction "
                + wfs
                + "/>",
            "<!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><wfs:GetFeature "
                + wfs
                + ">&e;</wfs:GetFeature>",
            "<wfs:LockFeature " + wfs + "/>",
            "<wfs:GetPropertyValue "
                + wfs
                + " valueReference=\"a\"><wfs:Query typeNames=\"ns:roads\"/></wfs:GetPropertyValue>",
            "REQUEST=Transaction&TYPENAME=ns:roads")) {
      assertFalse(allows("WFS", Map.of(), body), body);
    }
  }

  @Test
  @DisplayName("A query REQUEST that disagrees with the body root is refused")
  void queryBodyMismatchRefused() {
    String body =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs/2.0\"><wfs:Delete typeName=\"ns:roads\"/></wfs:Transaction>";
    assertFalse(allows("WFS", query("REQUEST", "GetFeature"), body));
  }

  @Test
  @DisplayName("A published layer value replaces a client value whatever its case")
  void publishedValueReplacesClientValue() {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WMS")
                    .build()));
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .cartographyId(42)
            .parameters(query("REQUEST", "GetMap", "LAYERS", "id1,ns:roads", "cql_filter", "1=1"))
            .build();

    assertTrue(validator.validate(request, "testuser"));
    // Two layers in LAYERS: the row's one filter is written once per layer (decision 53).
    assertEquals("muni=1;muni=1", request.getUpstreamParameters().get("CQL_FILTER"));
    assertFalse(request.getUpstreamParameters().containsValue("1=1"));
  }

  private boolean allows(String type, Map<String, String> parameters, String body) {
    return validator.validate(
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type(type)
            .typeId(153)
            .parameters(parameters)
            .cartographyId(42)
            .requestBody(body)
            .build(),
        "testuser");
  }

  private static Map<String, String> getMap() {
    return query("REQUEST", "GetMap", "LAYERS", "id1,ns:roads");
  }

  private static Map<String, String> query(String... keysAndValues) {
    Map<String, String> parameters = new LinkedHashMap<>();
    for (int i = 0; i < keysAndValues.length; i += 2) {
      parameters.put(keysAndValues[i], keysAndValues[i + 1]);
    }
    return parameters;
  }
}
