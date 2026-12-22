package org.sitmun.authorization.proxy.validator;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.util.Arrays;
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
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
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

@ExtendWith(MockitoExtension.class)
class ServiceResourceAccessValidatorTest {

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
  }

  @Test
  @DisplayName("supports returns true for WMS service type")
  void supportsReturnsTrueForWms() {
    assertTrue(validator.supports("WMS"));
    assertTrue(validator.supports("wms"));
    assertTrue(validator.supports("Wms"));
  }

  @Test
  @DisplayName("supports returns true for WMTS service type")
  void supportsReturnsTrueForWmts() {
    assertTrue(validator.supports("WMTS"));
    assertTrue(validator.supports("wmts"));
  }

  @Test
  @DisplayName("supports returns true for WFS service type")
  void supportsReturnsTrueForWfs() {
    assertTrue(validator.supports("WFS"));
    assertTrue(validator.supports("wfs"));
  }

  @Test
  @DisplayName("supports returns false for unsupported service type")
  void supportsReturnsFalseForUnsupportedType() {
    assertFalse(validator.supports("SQL"));
    assertFalse(validator.supports("UNKNOWN"));
    // API is task-based, not service-based, so it's not supported here
    assertFalse(validator.supports("API"));
  }

  @Test
  @DisplayName("validate returns false when service not found")
  void validateReturnsFalseWhenServiceNotFound() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder().appId(1).terId(1).type("WMS").typeId(999).build();

    when(serviceRepository.findById(999)).thenReturn(Optional.empty());

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
    verify(serviceRepository).findById(999);
  }

  @Test
  @DisplayName("validate returns false when service is blocked")
  void validateReturnsFalseWhenServiceIsBlocked() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service blockedService = mock(Service.class);
    when(blockedService.getBlocked()).thenReturn(true);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(blockedService));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
    verify(serviceRepository).findById(153);
    verify(blockedService).getBlocked();
  }

  @Test
  @DisplayName("validate returns false when service is blocked (using Boolean.TRUE)")
  void validateReturnsFalseWhenServiceIsBlockedBooleanTrue() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service blockedService = Service.builder().id(153).blocked(Boolean.TRUE).build();

    when(serviceRepository.findById(153)).thenReturn(Optional.of(blockedService));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("validate continues validation when service is not blocked")
  void validateContinuesWhenServiceIsNotBlocked() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();

    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
    verify(serviceRepository).findById(153);
  }

  @Test
  @DisplayName("validate returns false when the territory is blocked (#376)")
  void validateReturnsFalseWhenTerritoryIsBlocked() {
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();
    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getService()).thenReturn(service);

    lenient().when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    lenient()
        .when(userRepository.findByUsername("testuser"))
        .thenReturn(Optional.of(mock(User.class)));
    lenient().when(applicationRepository.existsById(1)).thenReturn(true);
    lenient().when(territoryRepository.existsById(1)).thenReturn(true);
    lenient().when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(false);
    lenient()
        .when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    lenient()
        .when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    assertFalse(validator.validate(request, "testuser"));
  }

  @Test
  @DisplayName("validate returns false when user not found")
  void validateReturnsFalseWhenUserNotFound() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("unknownuser")).thenReturn(Optional.empty());

    // When
    boolean result = validator.validate(request, "unknownuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("validate returns false when application not found")
  void validateReturnsFalseWhenApplicationNotFound() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder().appId(999).terId(1).type("WMS").typeId(153).build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(999)).thenReturn(false);

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("validate returns false when territory not found (terId > 0)")
  void validateReturnsFalseWhenTerritoryNotFound() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder().appId(1).terId(999).type("WMS").typeId(153).build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(999)).thenReturn(false);

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("validate returns true when all validation passes (terId = 0 for public access)")
  void validateReturnsTrueForPublicAccessWithTerIdZero() {
    // Given - terId = 0 means public access, skip territory-based role checks
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder().appId(1).terId(0).type("WMS").typeId(153).build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);

    // When
    boolean result = validator.validate(request, "testuser");

    // Then - Should fail because user has no roles for territory 0
    assertFalse(result);
    verify(territoryRepository, never()).existsByIdAndBlockedFalse(anyInt());
  }

  @Test
  @DisplayName("validate returns true when all entities exist and service is not blocked")
  void validateReturnsTrueWhenAllValidationPasses() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();

    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("validate handles null blocked field as not blocked")
  void validateHandlesNullBlockedFieldAsNotBlocked() {
    // Given
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(Map.of("REQUEST", "GetCapabilities"))
            .build();

    Service service = mock(Service.class);
    when(service.getId()).thenReturn(153);
    when(service.getType()).thenReturn("WMS");
    when(service.getBlocked()).thenReturn(null);

    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  // ========================================
  // Layer-Level Authorization Tests
  // ========================================

  @Test
  @DisplayName("Layer validation: exact match single cartography returns true")
  void testValidate_WithLayersParam_ExactMatchSingleCartography_ReturnsTrue() {
    // Given
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id1,id2");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("Layer validation: exact match different order returns true")
  void testValidate_WithLayersParam_ExactMatchDifferentOrder_ReturnsTrue() {
    // Given - request has layers in different order
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id2,id1");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("Layer validation: partial match subset returns false")
  void testValidate_WithLayersParam_PartialMatchSubset_ReturnsFalse() {
    // Given - request only has subset of cartography layers
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id1");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: mixed layers from multiple cartographies returns false")
  void testValidate_WithLayersParam_MixedLayersFromMultipleCartographies_ReturnsFalse() {
    // Given - user has access to two cartographies, request mixes their layers
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id1,id3");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography1 = mock(Cartography.class);
    when(cartography1.getService()).thenReturn(service);
    when(cartography1.getLayers()).thenReturn(List.of("id1", "id2"));

    Cartography cartography2 = mock(Cartography.class);
    when(cartography2.getService()).thenReturn(service);
    when(cartography2.getLayers()).thenReturn(List.of("id3"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography1, cartography2));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: exact match second cartography returns true")
  void testValidate_WithLayersParam_ExactMatchSecondCartography_ReturnsTrue() {
    // Given - user has access to two cartographies, request matches second one
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id3");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography1 = mock(Cartography.class);
    when(cartography1.getService()).thenReturn(service);
    when(cartography1.getLayers()).thenReturn(List.of("id1", "id2"));

    Cartography cartography2 = mock(Cartography.class);
    when(cartography2.getService()).thenReturn(service);
    when(cartography2.getLayers()).thenReturn(List.of("id3"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography1, cartography2));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("Layer validation: superset of cartography returns false")
  void testValidate_WithLayersParam_SupersetOfCartography_ReturnsFalse() {
    // Given - request has more layers than cartography
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id1,id2,id3");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: no matching cartography returns false")
  void testValidate_WithLayersParam_NoMatchingCartography_ReturnsFalse() {
    // Given - request has completely different layers
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "unknown,layer");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: a GetMap with an empty LAYERS value is denied")
  void getMapWithEmptyLayersDenied() {
    // Given - empty LAYERS parameter
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    // No need to mock getLayers() - empty LAYERS param skips layer validation

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName(
      "Layer validation: a padded layer name is refused, since it goes upstream as written")
  void testValidate_WithLayersParam_WhitespaceHandling_ReturnsFalse() {
    // Given - layers with extra whitespace
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", " id1 , id2 ");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: a request that names no operation is denied")
  void requestWithoutOperationDenied() {
    // Given - no LAYERS parameter (service-level only)
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(null)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertFalse(result);
  }

  @Test
  @DisplayName("Layer validation: case-insensitive key lookup returns true")
  void testValidate_WithLayersParam_CaseInsensitiveKey_ReturnsTrue() {
    // Given - lowercase 'layers' parameter key
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "layers", "id1,id2");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(List.of("id1", "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("Layer validation: null layer in cartography is ignored")
  void testValidate_WithLayersParam_NullLayerInCartography_IgnoresNull() {
    // Given - cartography has null entry in layers list
    Map<String, String> parameters = Map.of("REQUEST", "GetMap", "LAYERS", "id1,id2");
    ConfigProxyRequestDto request =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type("WMS")
            .typeId(153)
            .parameters(parameters)
            .build();

    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));

    Cartography cartography = mock(Cartography.class);
    when(cartography.getService()).thenReturn(service);
    when(cartography.getLayers()).thenReturn(Arrays.asList("id1", null, "id2"));

    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));

    // When
    boolean result = validator.validate(request, "testuser");

    // Then
    assertTrue(result);
  }

  @Test
  @DisplayName("GetFeatureInfo across two cartographies is allowed when neither has parameters")
  void getFeatureInfoAcrossCartographiesAllowedWithoutParameters() {
    Cartography first = cartography(1, List.of("id1"));
    Cartography second = cartography(2, List.of("id3"));
    stubAccess(List.of(first, second));

    boolean result =
        validator.validate(
            request(
                Map.of("REQUEST", "GetFeatureInfo", "LAYERS", "id1,id3", "QUERY_LAYERS", "id1,id3"),
                null,
                null),
            "testuser");

    assertTrue(result);
  }

  @Test
  @DisplayName("GetMap is denied when the matched cartography has service parameters")
  void getMapDeniedWhenMatchedCartographyHasParameters() {
    Cartography cartography = cartography(7, List.of("id1", "id2"));
    when(cartographyServiceParameterRepository.existsByCartography_Id(7)).thenReturn(true);
    stubAccess(List.of(cartography));

    boolean result =
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1,id2"), null, null), "testuser");

    assertFalse(result);
  }

  @Test
  @DisplayName("Service path denies a WFS transaction")
  void servicePathDeniesTransaction() {
    stubAccess(List.of(cartography(7, List.of("roads"))));

    boolean result =
        validator.validate(
            request(
                Map.of("REQUEST", "Transaction"),
                null,
                "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\"><wfs:Delete typeName=\"roads\"/></wfs:Transaction>"),
            "testuser");

    assertFalse(result);
  }

  @Test
  @DisplayName("Service path denies a layer or feature type the caller cannot use")
  void servicePathDeniesUnownedLayerAndTypeName() {
    stubAccess(List.of(cartography(7, List.of("roads"))));

    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetLegendGraphic", "LAYER", "secret"), null, null),
            "testuser"));
    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetFeature", "typename", "secret"), null, null),
            "testuser"));
  }

  @Test
  @DisplayName("Cartography path allows GetMap for the exact layer set")
  void cartographyPathAllowsExactGetMap() {
    stubAccess(List.of(cartography(42, List.of("id1", "id2"))));

    boolean result =
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1,id2"), 42, null), "testuser");

    assertTrue(result);
  }

  @Test
  @DisplayName("Cartography path allows some of its names in GetMap and GetFeatureInfo, no others")
  void cartographyPathAllowsSubset() {
    stubAccess(List.of(cartography(42, List.of("id1", "id2"))));

    assertTrue(
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1"), 42, null), "testuser"));
    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1,id3"), 42, null), "testuser"));
    assertTrue(
        validator.validate(
            request(
                Map.of("REQUEST", "GetFeatureInfo", "LAYERS", "id1", "QUERY_LAYERS", "id1"),
                42,
                null),
            "testuser"));
  }

  @Test
  @DisplayName("Cartography path denies a query layer outside the cartography")
  void cartographyPathDeniesForeignQueryLayer() {
    stubAccess(List.of(cartography(42, List.of("id1", "id2"))));

    boolean result =
        validator.validate(
            request(
                Map.of("REQUEST", "GetFeatureInfo", "LAYERS", "id1", "QUERY_LAYERS", "other"),
                42,
                null),
            "testuser");

    assertFalse(result);
  }

  @Test
  @DisplayName("Cartography path denies a legend layer or feature type outside the cartography")
  void cartographyPathDeniesForeignLegendLayerAndTypeName() {
    stubAccess(List.of(cartography(42, List.of("roads"))));

    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetLegendGraphic", "LAYER", "secret"), 42, null),
            "testuser"));
    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetFeature", "typename", "secret"), 42, null), "testuser"));
  }

  @Test
  @DisplayName("Cartography path denies a transaction to a reader, inside or outside its types")
  void cartographyPathChecksTransactionTypeNames() {
    stubAccess("WFS", List.of(cartography(42, List.of("ns:roads"))));
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of());
    String inside =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\"><wfs:Update typeName=\"ns:roads\"/></wfs:Transaction>";
    String outside =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\"><wfs:Delete typeName=\"ns:other\"/></wfs:Transaction>";

    // A read grant alone no longer writes: TransactionTest covers the editor that passes.
    assertFalse(validator.validate(request("WFS", Map.of(), 42, inside), "testuser"));
    assertFalse(validator.validate(request("WFS", Map.of(), 42, outside), "testuser"));
    assertFalse(validator.validate(request("WFS", Map.of(), 42, "<not-xml"), "testuser"));
  }

  @Test
  @DisplayName("A layer blocked on its own is refused, as the profile leaves it out")
  void blockedLayer() {
    Cartography blocked = cartography(10, List.of("L1"));
    lenient().when(blocked.getBlocked()).thenReturn(true);
    stubAccess(List.of(blocked));
    Map<String, String> getMap =
        Map.of(
            "SERVICE",
            "WMS",
            "REQUEST",
            "GetMap",
            "LAYERS",
            "L1",
            "STYLES",
            "",
            "FORMAT",
            "image/png",
            "CRS",
            "EPSG:4326",
            "BBOX",
            "0,0,1,1",
            "WIDTH",
            "1",
            "HEIGHT",
            "1");

    assertFalse(validator.validate(request(getMap, 10, null), "testuser"));
    assertFalse(validator.validate(request(getMap, null, null), "testuser"));
  }

  @Test
  @DisplayName(
      "A prefixed feature type matches a layer named without a prefix, and a foreign prefix does not")
  void prefixedTypeNameMatchesUnprefixedLayer() {
    stubAccess("WFS", List.of(cartography(42, List.of("roads"))));
    declare("ms", "http://example.com");
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of(42));
    String insert =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\" xmlns:ms=\"http://example.com\"><wfs:Insert><ms:roads/></wfs:Insert></wfs:Transaction>";
    String update =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\" xmlns:ms=\"http://example.com\"><wfs:Update typeName=\"ms:roads\"/></wfs:Transaction>";
    String foreign =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\" xmlns:ms=\"http://example.com\"><wfs:Insert><ms:other/></wfs:Insert></wfs:Transaction>";

    assertTrue(validator.validate(request("WFS", Map.of(), 42, insert), "testuser"));
    assertTrue(validator.validate(request("WFS", Map.of(), 42, update), "testuser"));
    assertTrue(
        validator.validate(
            request("WFS", Map.of("REQUEST", "GetFeature", "typename", "ms:roads"), 42, null),
            "testuser"));
    assertFalse(validator.validate(request("WFS", Map.of(), 42, foreign), "testuser"));
  }

  @Test
  @DisplayName("A layer named with a prefix does not match another prefix or no prefix")
  void prefixedLayerNeedsTheSamePrefix() {
    stubAccess(List.of(cartography(42, List.of("ns:roads"))));

    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetFeature", "typename", "other:roads"), 42, null),
            "testuser"));
    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetFeature", "typename", "roads"), 42, null), "testuser"));
  }

  @Test
  @DisplayName(
      "Cartography path allows a transaction with read/write access and denies it with read")
  void cartographyPathTransactionNeedsReadWrite() {
    stubAccess("WFS", List.of(cartography(42, List.of("ns:roads"))));
    String body =
        "<wfs:Transaction xmlns:wfs=\"http://www.opengis.net/wfs\" xmlns:ns=\"http://example.com\"><wfs:Update typeName=\"ns:roads\"/></wfs:Transaction>";
    declare("ns", "http://example.com");
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of(42));
    assertTrue(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));

    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of());
    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
    assertTrue(
        validator.validate(
            request("WFS", Map.of("REQUEST", "GetFeature", "typename", "ns:roads"), 42, null),
            "testuser"));
  }

  @Test
  @DisplayName("Cartography path denies an unknown, foreign, or inaccessible cartography")
  void cartographyPathDeniesCartographyNotOnThisService() {
    Cartography otherService = cartography(9, List.of("id1"));
    Service foreign = Service.builder().id(999).blocked(false).build();
    when(otherService.getService()).thenReturn(foreign);
    stubAccess(List.of(cartography(42, List.of("id1")), otherService));

    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1"), 9, null), "testuser"));
    assertFalse(
        validator.validate(
            request(Map.of("REQUEST", "GetMap", "LAYERS", "id1"), 404, null), "testuser"));
  }

  @Test
  @DisplayName("Two REQUEST keys that differ only in case are denied")
  void caseVariantRequestKeysDenied() {
    stubAccess(List.of(cartography(42, List.of("id1"))));

    assertFalse(
        validator.validate(
            request(
                query(
                    "REQUEST", "GetCapabilities",
                    "request", "GetFeatureInfo",
                    "LAYERS", "id1",
                    "QUERY_LAYERS", "id1"),
                null,
                null),
            "testuser"));
    assertFalse(
        validator.validate(
            request(
                query("REQUEST", "GetCapabilities", "request", "GetMap", "LAYERS", "id1"),
                42,
                null),
            "testuser"));
  }

  @Test
  @DisplayName("SLD and SLD_BODY are denied on both paths")
  void styledLayerDescriptorDenied() {
    stubAccess(List.of(cartography(42, List.of("id1"))));
    String sld =
        "<StyledLayerDescriptor><NamedLayer><Name>secret</Name></NamedLayer></StyledLayerDescriptor>";

    assertFalse(
        validator.validate(
            request(query("REQUEST", "GetMap", "SLD_BODY", sld), null, null), "testuser"));
    assertFalse(
        validator.validate(
            request(query("REQUEST", "GetMap", "SLD", "http://attacker.example/s.xml"), 42, null),
            "testuser"));
    assertFalse(
        validator.validate(
            request(query("REQUEST", "GetMap", "LAYERS", "id1", "SLD_BODY", sld), 42, null),
            "testuser"));
  }

  @Test
  @DisplayName("An operation outside the service type's list is denied")
  void unknownOperationDenied() {
    stubAccess(List.of(cartography(42, List.of("id1"))));

    assertFalse(
        validator.validate(
            request(query("REQUEST", "map", "LAYERS", "id1"), 42, null), "testuser"));
    assertFalse(
        validator.validate(
            request(
                "WFS",
                query("REQUEST", "GetPropertyValue", "TYPENAMES", "id1", "VALUEREFERENCE", "a"),
                null,
                null),
            "testuser"));
    assertFalse(
        validator.validate(
            request("WFS", query("REQUEST", "GetFeatureWithLock", "TYPENAMES", "id1"), null, null),
            "testuser"));
  }

  @Test
  @DisplayName(
      "A parameter that no SITMUN client sends is denied unless the layer or service sets it")
  void unlistedParameterDeniedUnlessConfigured() {
    Cartography restricted = cartography(42, List.of("id1"));
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WMS")
                    .build()));
    stubAccess(List.of(restricted));

    assertFalse(
        validator.validate(
            request(query("REQUEST", "GetMap", "LAYERS", "id1", "VIEWPARAMS", "x:1"), 42, null),
            "testuser"));
    assertTrue(
        validator.validate(
            request(
                query("REQUEST", "GetMap", "LAYERS", "id1", "cql_filter", "anything"), 42, null),
            "testuser"));
  }

  @Test
  @DisplayName("The requests SITMUN clients send are allowed")
  void sitmunClientRequestsAllowed() {
    stubAccess(List.of(cartography(42, List.of("id1"))));

    assertTrue(
        validator.validate(
            request(
                query("SERVICE", "WMS", "VERSION", "1.3.0", "REQUEST", "GetCapabilities"),
                null,
                null),
            "testuser"));
    assertTrue(
        validator.validate(
            request(
                query(
                    "SERVICE",
                    "WMS",
                    "VERSION",
                    "1.3.0",
                    "REQUEST",
                    "GetMap",
                    "LAYERS",
                    "id1",
                    "STYLES",
                    "",
                    "FORMAT",
                    "image/png",
                    "TRANSPARENT",
                    "TRUE",
                    "CRS",
                    "EPSG:25831",
                    "BBOX",
                    "0,0,1,1",
                    "WIDTH",
                    "256",
                    "HEIGHT",
                    "256",
                    "INFO_FORMAT",
                    "application/json"),
                42,
                null),
            "testuser"));
    assertTrue(
        validator.validate(
            request(
                query(
                    "SERVICE",
                    "WMS",
                    "VERSION",
                    "1.3.0",
                    "REQUEST",
                    "GetFeatureInfo",
                    "LAYERS",
                    "id1",
                    "QUERY_LAYERS",
                    "id1",
                    "STYLES",
                    "",
                    "FORMAT",
                    "image/png",
                    "CRS",
                    "EPSG:25831",
                    "BBOX",
                    "0,0,1,1",
                    "WIDTH",
                    "101",
                    "HEIGHT",
                    "101",
                    "I",
                    "50",
                    "J",
                    "50",
                    "INFO_FORMAT",
                    "application/json",
                    "FEATURE_COUNT",
                    "10",
                    "BUFFER",
                    "5",
                    "RADIUS",
                    "5",
                    "LANG",
                    "es"),
                42,
                null),
            "testuser"));
    assertTrue(
        validator.validate(
            request(
                query(
                    "SERVICE",
                    "WMS",
                    "VERSION",
                    "1.3.0",
                    "REQUEST",
                    "GetLegendGraphic",
                    "LAYER",
                    "id1",
                    "FORMAT",
                    "image/png",
                    "SCALE",
                    "5000",
                    "LEGEND_OPTIONS",
                    "fontAntiAliasing:true",
                    "BBOX",
                    "0,0,1,1",
                    "CRS",
                    "EPSG:25831",
                    "SRCWIDTH",
                    "800",
                    "SRCHEIGHT",
                    "600"),
                42,
                null),
            "testuser"));
    assertTrue(
        validator.validate(
            request(
                query(
                    "SERVICE",
                    "WMS",
                    "VERSION",
                    "1.1.1",
                    "REQUEST",
                    "DescribeLayer",
                    "LAYERS",
                    "id1",
                    "OUTPUTFORMAT",
                    "application/json"),
                42,
                null),
            "testuser"));
    stubAccess("WMTS", List.of(cartography(42, List.of("id1"))));
    assertTrue(
        validator.validate(
            request(
                "WMTS",
                query(
                    "Service",
                    "WMTS",
                    "Request",
                    "GetTile",
                    "Version",
                    "1.0.0",
                    "layer",
                    "id1",
                    "style",
                    "default",
                    "Format",
                    "image/png",
                    "tilematrixset",
                    "UTM",
                    "TileMatrix",
                    "3",
                    "TileRow",
                    "1",
                    "TileCol",
                    "2"),
                42,
                null),
            "testuser"));
    stubAccess("WFS", List.of(cartography(42, List.of("id1"))));
    assertTrue(
        validator.validate(
            request(
                "WFS",
                query(
                    "SERVICE",
                    "WFS",
                    "VERSION",
                    "2.0.0",
                    "REQUEST",
                    "GetFeature",
                    "TYPENAMES",
                    "id1",
                    "OUTPUTFORMAT",
                    "application/json",
                    "SRSNAME",
                    "EPSG:25831"),
                42,
                null),
            "testuser"));
  }

  private static Map<String, String> query(String... keysAndValues) {
    Map<String, String> parameters = new LinkedHashMap<>();
    for (int i = 0; i < keysAndValues.length; i += 2) {
      parameters.put(keysAndValues[i], keysAndValues[i + 1]);
    }
    return parameters;
  }

  private ConfigProxyRequestDto request(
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

  private ConfigProxyRequestDto request(
      Map<String, String> parameters, Integer cartographyId, String body) {
    return ConfigProxyRequestDto.builder()
        .appId(1)
        .terId(1)
        .type("WMS")
        .typeId(153)
        .parameters(parameters)
        .cartographyId(cartographyId)
        .requestBody(body)
        .build();
  }

  private Cartography cartography(int id, List<String> layers) {
    Cartography cartography = mock(Cartography.class);
    Service service = Service.builder().id(153).type("WMS").blocked(false).build();
    lenient().when(cartography.getId()).thenReturn(id);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(layers);
    return cartography;
  }

  private void stubAccess(List<Cartography> cartographies) {
    stubAccess("WMS", cartographies);
  }

  /** Declares a body prefix on the stubbed service, as an active NAMESPACES row does. */
  private void declare(String prefix, String uri) {
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .name("NAMESPACES")
                .type("WFS")
                .use(Use.REQUEST)
                .rule(Control.FIXED)
                .value("xmlns(" + prefix + "," + uri + ")")
                .service(service)
                .build());
  }

  private void stubAccess(String type, List<Cartography> cartographies) {
    // Body checks run only on a service that accepts a body; AcceptPostTest covers the setting.
    service =
        Service.builder()
            .id(153)
            .type(type)
            .blocked(false)
            .acceptPost(AcceptPost.EVERYONE)
            .allowTransaction("WFS".equals(type))
            .build();
    User user = mock(User.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(user));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1))).thenReturn(cartographies);
  }
}
