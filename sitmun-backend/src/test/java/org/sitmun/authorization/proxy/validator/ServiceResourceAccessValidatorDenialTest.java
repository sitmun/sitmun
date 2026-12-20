package org.sitmun.authorization.proxy.validator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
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
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.User;
import org.sitmun.domain.user.UserRepository;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("Every request the proxy validator turns down says why")
class ServiceResourceAccessValidatorDenialTest {

  @Mock private ServiceRepository serviceRepository;
  @Mock private UserRepository userRepository;
  @Mock private ApplicationRepository applicationRepository;
  @Mock private TerritoryRepository territoryRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private CartographyServiceParameterRepository cartographyServiceParameterRepository;
  @Mock private CartographyParameterRepository cartographyParameterRepository;
  @Mock private RoleRepository roleRepository;
  @Mock private HttpClientFactory http;

  private ServiceResourceAccessValidator validator;
  private Service service;
  private Cartography layer;
  private final Role role = mock(Role.class);

  @BeforeEach
  void setUp() throws IOException {
    when(http.executeRequest(any())).thenThrow(new IOException("no upstream in this test"));
    validator =
        new ServiceResourceAccessValidator(
            serviceRepository,
            userRepository,
            applicationRepository,
            territoryRepository,
            cartographyRepository,
            cartographyServiceParameterRepository,
            roleRepository,
            new TransactionFieldPolicy(http, cartographyParameterRepository));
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
        .thenReturn(List.of(role));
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

  private static ConfigProxyRequestDto getFeature(Map<String, String> extra) {
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WFS")
            .typeId(153)
            .cartographyId(42)
            .method("GET")
            .build();
    Map<String, String> parameters =
        new java.util.LinkedHashMap<>(
            Map.of(
                "SERVICE",
                "WFS",
                "REQUEST",
                "GetFeature",
                "VERSION",
                "2.0.0",
                "TYPENAMES",
                "app:places"));
    parameters.putAll(extra);
    request.replaceParameters(parameters);
    return request;
  }

  private ConfigProxyRequestDto denied(ConfigProxyRequestDto request) {
    assertThat(validator.validate(request, "u")).isFalse();
    return request;
  }

  @Test
  @DisplayName("A request the validator accepts carries no denial")
  void accepted() {
    ConfigProxyRequestDto request = getFeature(Map.of());

    assertThat(validator.validate(request, "u")).isTrue();
    assertThat(request.getDenial()).isNull();
  }

  @Test
  @DisplayName("A blocked service")
  void blockedService() {
    service.setBlocked(true);

    assertThat(denied(getFeature(Map.of())).getDenial().code()).isEqualTo("service-blocked");
  }

  @Test
  @DisplayName("A request naming another service type")
  void serviceType() {
    service.setType("WMS");

    assertThat(denied(getFeature(Map.of())).getDenial().code()).isEqualTo("service-type");
  }

  @Test
  @DisplayName("A user with no role of the application in the territory")
  void noRole() {
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("u", 1, 1)).thenReturn(List.of());

    assertThat(denied(getFeature(Map.of())).getDenial().code()).isEqualTo("no-role");
  }

  @Test
  @DisplayName("Roles that reach no layer of the service in the territory")
  void noLayerGrant() {
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1))).thenReturn(List.of());

    assertThat(denied(getFeature(Map.of())).getDenial().code()).isEqualTo("no-layer-grant");
  }

  @Test
  @DisplayName("A client FILTER beside a CQL_FILTER service row names the row")
  void filterRowEscape() {
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .id(2)
                .name("CQL_FILTER")
                .value("place='a'")
                .type("WFS")
                .build());

    ConfigProxyRequestDto request =
        denied(
            getFeature(
                Map.of("FILTER", "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"/>")));
    assertThat(request.getDenial().code()).isEqualTo("filter-row-escape");
    assertThat(request.getDenial().message()).contains("CQL_FILTER");
  }

  @Test
  @DisplayName("A feature type outside the layer")
  void typeName() {
    ConfigProxyRequestDto request = getFeature(Map.of("TYPENAMES", "app:other"));

    assertThat(denied(request).getDenial().code()).isEqualTo("type-name");
  }

  @Test
  @DisplayName("A refusal answered as 400 is a denial with code refused and the same message")
  void refusal() {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("FILTER")
                    .value(
                        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
                            + "<fes:ValueReference>place</fes:ValueReference><fes:Literal>a</fes:Literal>"
                            + "</fes:PropertyIsEqualTo></fes:Filter>")
                    .type("WFS")
                    .rule(Control.FIXED)
                    .build()));
    when(cartographyServiceParameterRepository.existsByCartography_Id(42)).thenReturn(true);

    ConfigProxyRequestDto request =
        denied(
            getFeature(
                Map.of(
                    "FILTER",
                    "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsLike"
                        + " wildCard=\"*\" singleChar=\".\" escapeChar=\"!\"><fes:ValueReference>place"
                        + "</fes:ValueReference><fes:Literal>*a*</fes:Literal></fes:PropertyIsLike>"
                        + "</fes:Filter>")));
    assertThat(request.getRefusal()).isNotNull();
    assertThat(request.getDenial().code()).isEqualTo("refused");
    assertThat(request.getDenial().message()).isEqualTo(request.getRefusal());
  }

  @Test
  @DisplayName("Validating for given roles skips the user and checks the roles' grant")
  void givenRoles() {
    ConfigProxyRequestDto request = getFeature(Map.of());

    assertThat(validator.validate(request, "admin", List.of(role))).isTrue();
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1))).thenReturn(List.of());
    ConfigProxyRequestDto other = getFeature(Map.of());
    assertThat(validator.validate(other, "admin", List.of(role))).isFalse();
    assertThat(other.getDenial().code()).isEqualTo("no-layer-grant");
  }
}
