package org.sitmun.authorization.proxy.validator;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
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
 * A layer named without a prefix matches a prefixed feature type only through the one prefix its
 * service declares in NAMESPACES; any other prefix may name another workspace's type.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("Feature type prefixes")
class TypeNamePrefixTest {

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
            new TransactionFieldPolicy(
                mock(HttpClientFactory.class), mock(CartographyParameterRepository.class)));
    service =
        Service.builder()
            .id(153)
            .type("WFS")
            .blocked(false)
            .allowTransaction(true)
            .acceptPost(AcceptPost.AUTHENTICATED)
            .build();
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getId()).thenReturn(42);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(List.of("roads"));
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of(42));
  }

  private void declare(String value) {
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .name("NAMESPACES")
                .type("WFS")
                .use(Use.REQUEST)
                .rule(Control.FIXED)
                .value(value)
                .service(service)
                .build());
  }

  private boolean validate(Map<String, String> parameters, String body) {
    return validator.validate(
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WFS")
            .typeId(153)
            .parameters(parameters)
            .cartographyId(42)
            .requestBody(body)
            .build(),
        "testuser");
  }

  private static Map<String, String> getFeature(String typeNames) {
    return Map.of(
        "SERVICE", "WFS", "VERSION", "2.0.0", "REQUEST", "GetFeature", "TYPENAMES", typeNames);
  }

  private static String insert(String prefix, String uri) {
    return "<wfs:Transaction service=\"WFS\" version=\"2.0.0\""
        + " xmlns:wfs=\"http://www.opengis.net/wfs/2.0\" xmlns:"
        + prefix
        + "=\""
        + uri
        + "\"><wfs:Insert><"
        + prefix
        + ":roads><"
        + prefix
        + ":name>a</"
        + prefix
        + ":name></"
        + prefix
        + ":roads></wfs:Insert></wfs:Transaction>";
  }

  @Test
  @DisplayName("the service's one declared prefix matches the layer, in a read and a write")
  void declaredPrefix() {
    declare("xmlns(ms,http://example.com)");

    assertTrue(validate(getFeature("ms:roads"), null));
    assertTrue(validate(Map.of(), insert("ms", "http://example.com")));
  }

  @Test
  @DisplayName("a prefix the service does not declare names another type")
  void undeclaredPrefix() {
    declare("xmlns(ms,http://example.com)");
    String update =
        "<wfs:Transaction service=\"WFS\" version=\"1.1.0\" xmlns:wfs=\"http://www.opengis.net/wfs\""
            + " xmlns:ogc=\"http://www.opengis.net/ogc\">"
            + "<wfs:Update typeName=\"otherws:roads\"><wfs:Property><wfs:Name>name</wfs:Name>"
            + "<wfs:Value>x</wfs:Value></wfs:Property>"
            + "<ogc:Filter><ogc:FeatureId fid=\"roads.1\"/></ogc:Filter></wfs:Update>"
            + "</wfs:Transaction>";

    assertFalse(validate(Map.of(), update));
    assertFalse(validate(getFeature("otherws:roads"), null));
  }

  @Test
  @DisplayName("with several declared prefixes none matches a layer named without one")
  void severalPrefixes() {
    declare("xmlns(ws1,http://ws1),xmlns(ws2,http://ws2)");

    assertFalse(validate(Map.of(), insert("ws2", "http://ws2")));
    assertFalse(validate(getFeature("ws1:roads"), null));
  }

  @Test
  @DisplayName("with no declared prefix only the layer name as written matches")
  void noDeclaration() {
    assertFalse(validate(getFeature("ms:roads"), null));
    assertTrue(validate(getFeature("roads"), null));
  }
}
