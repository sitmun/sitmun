package org.sitmun.authorization.proxy.validator;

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

/**
 * Requests that reach the upstream service although the OGC request policy should refuse them. Each
 * test states the behaviour the policy requires, so each fails until the gap is closed.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ProxyRequestPolicyAuditTest {

  private static final String WFS = "http://www.opengis.net/wfs/2.0";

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
            .type("WMS")
            .blocked(false)
            .acceptPost(AcceptPost.EVERYONE)
            .build();
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("testuser", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(userRepository.findByUsername("testuser")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
  }

  @Test
  @DisplayName("F2: a WMS GetMap POST body carrying an SLD for another layer is refused")
  void wmsGetMapXmlBodyWithSldRefused() {
    grant(42, "id1");
    String body =
        """
        <GetMap xmlns="http://www.opengis.net/sld" version="1.1.0">
          <StyledLayerDescriptor version="1.0.0">
            <NamedLayer><Name>secret</Name></NamedLayer>
          </StyledLayerDescriptor>
          <Output><Format>image/png</Format><Size><Width>256</Width><Height>256</Height></Size></Output>
        </GetMap>
        """;

    assertFalse(
        validator.validate(
            request("WMS", query("REQUEST", "GetMap", "LAYERS", "id1"), null, body), "testuser"));
  }

  @Test
  @DisplayName("F3: a WFS GetFeature body that names no type (stored query by id) is refused")
  void wfsStoredQueryWithoutTypeNamesRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="%s">
          <wfs:StoredQuery id="urn:ogc:def:query:OGC-WFS::GetFeatureById">
            <wfs:Parameter name="ID">secret.1</wfs:Parameter>
          </wfs:StoredQuery>
        </wfs:GetFeature>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), null, body), "testuser"));
    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F4: a Transaction that inserts a second feature of a foreign type is refused")
  void transactionInsertSecondFeatureRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="%s" xmlns:ns="http://example.com">
          <wfs:Insert>
            <ns:roads><ns:name>a</ns:name></ns:roads>
            <ns:secret><ns:name>b</ns:name></ns:secret>
          </wfs:Insert>
        </wfs:Transaction>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F4: a Transaction whose Replace targets a foreign type is refused")
  void transactionReplaceForeignTypeRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="%s" xmlns:ns="http://example.com"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Update typeName="ns:roads"/>
          <wfs:Replace>
            <ns:secret><ns:name>b</ns:name></ns:secret>
            <fes:Filter><fes:ResourceId rid="secret.1"/></fes:Filter>
          </wfs:Replace>
        </wfs:Transaction>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F5: the request type must match the service type")
  void requestTypeMustMatchServiceType() {
    grant(42, "id1");

    assertFalse(
        validator.validate(
            request(
                "WFS",
                query("SERVICE", "WFS", "REQUEST", "GetFeature", "TYPENAMES", "id1"),
                null,
                null),
            "testuser"));
  }

  @Test
  @DisplayName("F5: the SERVICE value must match the service type")
  void serviceValueMustMatchServiceType() {
    grant(42, "id1");

    assertFalse(
        validator.validate(
            request("WMS", query("SERVICE", "WPS", "REQUEST", "GetCapabilities"), null, null),
            "testuser"));
  }

  @Test
  @DisplayName("F6: a key with trailing whitespace cannot carry a type name past the layer check")
  void paddedTypeNameKeyRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");

    assertFalse(
        validator.validate(
            request("WFS", query("REQUEST", "GetFeature", "TYPENAMES ", "ns:secret"), null, null),
            "testuser"));
  }

  @Test
  @DisplayName("F6: a LAYER key with a trailing tab cannot carry a layer past the layer check")
  void paddedLegendLayerKeyRefused() {
    grant(42, "id1");

    assertFalse(
        validator.validate(
            request("WMS", query("REQUEST", "GetLegendGraphic", "LAYER\t", "secret"), null, null),
            "testuser"));
  }

  @Test
  @DisplayName(
      "F7: a parameter the service fixes for GetMap is not open to the client on GetFeatureInfo")
  void operationScopedParameterNotOpenOnOtherOperations() {
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .id(1)
                .name("VIEWPARAMS")
                .value("owner:1")
                .type("GETMAP")
                .service(service)
                .build());
    grant(42, "id1");
    Map<String, String> client =
        query(
            "REQUEST", "GetFeatureInfo",
            "LAYERS", "id1",
            "QUERY_LAYERS", "id1",
            "VIEWPARAMS", "owner:2");

    ConfigProxyRequestDto request = request("WMS", client, null, null);
    boolean allowed = validator.validate(request, "testuser");

    assertFalse(
        allowed && request.getUpstreamParameters().containsValue("owner:2"),
        "client VIEWPARAMS reaches upstream unchecked on GetFeatureInfo");
  }

  @Test
  @DisplayName("F8: a body that rebinds the layer prefix to another namespace is refused")
  void reboundPrefixRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="%s" xmlns:ns="http://other.example">
          <wfs:Query typeNames="ns:roads"/>
        </wfs:GetFeature>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F8: a body may bind the layer prefix to the namespace the service declares")
  void declaredPrefixAllowed() {
    service.setType("WFS");
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .id(3)
                .name("NAMESPACES")
                .value("xmlns(ns,http://roads.example)")
                .type("WFS")
                .service(service)
                .build());
    grant(42, "ns:roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="%s" xmlns:ns="%s">
          <wfs:Query typeNames="ns:roads"/>
        </wfs:GetFeature>
        """;

    assertTrue(
        validator.validate(
            request("WFS", Map.of(), 42, body.formatted(WFS, "http://roads.example")), "testuser"));
    assertFalse(
        validator.validate(
            request("WFS", Map.of(), 42, body.formatted(WFS, "http://other.example")), "testuser"));
  }

  @Test
  @DisplayName("F8: a body that leaves the layer prefix unbound needs no declaration")
  void unboundPrefixAllowed() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <GetFeature service="WFS" version="2.0.0" xmlns="%s">
          <Query typeNames="ns:roads"/>
        </GetFeature>
        """
            .formatted(WFS);

    assertTrue(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F6: a padded key cannot carry a second value next to a fixed parameter")
  void paddedKeyBesideFixedValueRefused() {
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .id(2)
                .name("CQL_FILTER")
                .value("muni=1")
                .type("WMS")
                .service(service)
                .build());
    grant(42, "id1");
    Map<String, String> client =
        query("REQUEST", "GetMap", "LAYERS", "id1", " CQL_FILTER", "muni=2");

    ConfigProxyRequestDto request = request("WMS", client, null, null);
    boolean allowed = validator.validate(request, "testuser");

    assertFalse(
        allowed && request.getUpstreamParameters().containsValue("muni=2"),
        "client filter reaches upstream beside the fixed one: " + request.getUpstreamParameters());
  }

  @Test
  @DisplayName("F3: a WFS KVP GetFeature that names no type is refused")
  void wfsKvpGetFeatureWithoutTypeNamesRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String filter = "<fes:Filter><fes:ResourceId rid=\"secret.1\"/></fes:Filter>";

    assertFalse(
        validator.validate(
            request("WFS", query("REQUEST", "GetFeature", "FILTER", filter), null, null),
            "testuser"));
  }

  @Test
  @DisplayName("F3: a WFS DescribeFeatureType that names no type is refused")
  void wfsDescribeFeatureTypeWithoutTypeNamesRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");

    assertFalse(
        validator.validate(
            request("WFS", query("REQUEST", "DescribeFeatureType"), null, null), "testuser"));
  }

  @Test
  @DisplayName("F7: a layer filter fixed for GetMap is not open to the client on GetFeatureInfo")
  void layerOperationScopedFilterNotOpenOnOtherOperations() {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("GETMAP")
                    .build()));
    grant(42, "id1");
    Map<String, String> client =
        query(
            "REQUEST",
            "GetFeatureInfo",
            "LAYERS",
            "id1",
            "QUERY_LAYERS",
            "id1",
            "CQL_FILTER",
            "1=1");

    ConfigProxyRequestDto request = request("WMS", client, 42, null);
    boolean allowed = validator.validate(request, "testuser");

    assertFalse(
        allowed && request.getUpstreamParameters().containsValue("1=1"),
        "client CQL_FILTER reaches upstream on GetFeatureInfo");
  }

  @Test
  @DisplayName("F11: a request on a layer that publishes a filter cannot add its own FILTER")
  void clientFilterBesidePublishedFilterRefused() {
    service.setType("WFS");
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));
    grant(42, "ns:roads");

    assertFalse(
        validator.validate(
            request(
                "WFS",
                query(
                    "REQUEST", "GetFeature",
                    "TYPENAMES", "ns:roads",
                    "FILTER",
                        "<fes:Filter><fes:PropertyIsEqualTo><fes:ValueReference>muni</fes:ValueReference><fes:Literal>2</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>"),
                42,
                null),
            "testuser"));
  }

  @Test
  @DisplayName("F12: an unknown query REQUEST beside an XML body is refused")
  void unknownQueryRequestBesideBodyRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:Transaction service="WFS" version="2.0.0" xmlns:wfs="%s">
          <wfs:Delete typeName="ns:roads"/>
        </wfs:Transaction>
        """
            .formatted(WFS);

    assertFalse(
        validator.validate(request("WFS", query("REQUEST", "GetFeatureX"), 42, body), "testuser"));
  }

  @Test
  @DisplayName(
      "F3: a DescribeFeatureType body naming a foreign type in a TypeName element is refused")
  void describeFeatureTypeBodyTypeNameElementRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <wfs:DescribeFeatureType service="WFS" version="2.0.0" xmlns:wfs="%s" xmlns:ns="http://example.com">
          <wfs:TypeName>ns:secret</wfs:TypeName>
        </wfs:DescribeFeatureType>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName("F11: a GetFeature body on a layer that publishes a filter cannot carry its own")
  void bodyFilterBesidePublishedFilterRefused() {
    service.setType("WFS");
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));
    grant(42, "ns:roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="%s"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="ns:roads">
            <fes:Filter><fes:PropertyIsEqualTo><fes:ValueReference>muni</fes:ValueReference>
              <fes:Literal>2</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>
          </wfs:Query>
        </wfs:GetFeature>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
  }

  @Test
  @DisplayName(
      "F13: an OLPARAM row does not open its name, least of all SLD_BODY, to client values")
  void olparamRowDoesNotOpenName() {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("SLD_BODY")
                    .value("x")
                    .type("OLPARAM")
                    .use(Use.UI)
                    .build()));
    grant(42, "id1");
    ConfigProxyRequestDto request =
        request(
            "WMS",
            query(
                "REQUEST", "GetMap",
                "LAYERS", "id1",
                "SLD_BODY", "<StyledLayerDescriptor>secret</StyledLayerDescriptor>"),
            42,
            null);

    boolean allowed = validator.validate(request, "testuser");

    assertFalse(
        allowed
            && request.getUpstreamParameters().values().stream()
                .anyMatch(value -> value.contains("secret")),
        "client SLD_BODY reaches upstream: " + request.getUpstreamParameters());
  }

  @Test
  @DisplayName("F14: a body with any DOCTYPE is refused")
  void doctypeRefused() {
    service.setType("WFS");
    grant(42, "ns:roads");
    String body =
        """
        <!DOCTYPE wfs:GetFeature SYSTEM "http://attacker.example/x.dtd">
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="%s">
          <wfs:Query typeNames="ns:roads"/>
        </wfs:GetFeature>
        """
            .formatted(WFS);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "testuser"));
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
