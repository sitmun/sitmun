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
 * A request must not escape a layer's filter: GeoServer 2.27.2 drops a URL CQL_FILTER on an XML
 * POST, and its querylayer functions read another layer from inside a filter (run in Docker).
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class FilterEscapeTest {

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

  private static final String GET_FEATURE =
      """
      <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0">
        <wfs:Query typeNames="roads"/>
      </wfs:GetFeature>
      """;

  private static final String GET_PROPERTY_VALUE =
      """
      <wfs:GetPropertyValue service="WFS" version="2.0.0" valueReference="name"
          xmlns:wfs="http://www.opengis.net/wfs/2.0">
        <wfs:Query typeNames="roads"/>
      </wfs:GetPropertyValue>
      """;

  @Test
  @DisplayName(
      "A GetFeature body on a layer with a filter row is refused: the server drops the URL filter")
  void getFeatureBodyBesideLayerFilter() {
    grant(42, "roads");
    layerFilter(42);
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertFalse(validator.validate(request, "public"));
    assertEquals(
        "a request body needs the layer filter as a NARROW FILTER row", request.getRefusal());
  }

  @Test
  @DisplayName("A GetPropertyValue body on a layer with a filter row is refused")
  void getPropertyValueBodyBesideLayerFilter() {
    grant(42, "roads");
    layerFilter(42);

    assertFalse(validator.validate(request("WFS", Map.of(), 42, GET_PROPERTY_VALUE), "public"));
  }

  @Test
  @DisplayName("A GetFeature body on a service with a filter row is refused")
  void getFeatureBodyBesideServiceFilter() {
    grant(42, "roads");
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

    assertFalse(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "public"));
  }

  @Test
  @DisplayName("A GetFeature body on a layer without filter rows still passes")
  void getFeatureBodyWithoutFilterRows() {
    grant(42, "roads");

    assertTrue(validator.validate(request("WFS", Map.of(), 42, GET_FEATURE), "public"));
  }

  @Test
  @DisplayName("The same GetFeature as KVP on a filtered layer passes with the filter upstream")
  void kvpBesideLayerFilter() {
    grant(42, "roads");
    layerFilter(42);
    ConfigProxyRequestDto request =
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
                "roads"),
            42,
            null);

    assertTrue(validator.validate(request, "public"));
    assertEquals("muni=1", request.getUpstreamParameters().get("CQL_FILTER"));
  }

  @Test
  @DisplayName("A body filter calling querySingle is refused: it reads another layer")
  void bodyQuerySingle() {
    grant(42, "roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="roads"><fes:Filter><fes:PropertyIsEqualTo>
            <fes:Function name="querySingle"><fes:Literal>secret</fes:Literal>
              <fes:Literal>name</fes:Literal><fes:Literal>INCLUDE</fes:Literal></fes:Function>
            <fes:Literal>x</fes:Literal>
          </fes:PropertyIsEqualTo></fes:Filter></wfs:Query>
        </wfs:GetFeature>
        """;

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "public"));
  }

  @Test
  @DisplayName("queryCollection written with a character reference is refused too")
  void bodyQueryCollectionEncoded() {
    grant(42, "roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="roads"><fes:Filter><fes:PropertyIsEqualTo>
            <fes:Function name="&#81;ueryCollection"><fes:Literal>secret</fes:Literal></fes:Function>
            <fes:Literal>x</fes:Literal>
          </fes:PropertyIsEqualTo></fes:Filter></wfs:Query>
        </wfs:GetFeature>
        """;

    assertFalse(validator.validate(request("WFS", Map.of(), 42, body), "public"));
  }

  @Test
  @DisplayName("Another filter function in a body still passes")
  void bodyOtherFunction() {
    grant(42, "roads");
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="roads"><fes:Filter><fes:PropertyIsEqualTo>
            <fes:Function name="strToUpperCase"><fes:ValueReference>name</fes:ValueReference></fes:Function>
            <fes:Literal>X</fes:Literal>
          </fes:PropertyIsEqualTo></fes:Filter></wfs:Query>
        </wfs:GetFeature>
        """;

    assertTrue(validator.validate(request("WFS", Map.of(), 42, body), "public"));
  }

  @Test
  @DisplayName("A KVP FILTER calling querySingle is refused")
  void kvpQuerySingle() {
    grant(42, "roads");
    String filter =
        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
            + "<fes:Function name=\"QUERYSINGLE\"><fes:Literal>secret</fes:Literal></fes:Function>"
            + "<fes:Literal>x</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";

    assertFalse(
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
                    "roads",
                    "FILTER",
                    filter),
                42,
                null),
            "public"));
  }

  @Test
  @DisplayName("A KVP FILTER calling another function still passes")
  void kvpOtherFunction() {
    grant(42, "roads");
    String filter =
        "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
            + "<fes:Function name=\"strToUpperCase\"><fes:ValueReference>name</fes:ValueReference>"
            + "</fes:Function><fes:Literal>X</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>";
    ConfigProxyRequestDto request =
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
                "roads",
                "FILTER",
                filter),
            42,
            null);

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
  }

  private static final String FES_MUNI =
      "<fes:Filter xmlns:fes=\"http://www.opengis.net/fes/2.0\"><fes:PropertyIsEqualTo>"
          + "<fes:ValueReference>muni</fes:ValueReference><fes:Literal>1</fes:Literal>"
          + "</fes:PropertyIsEqualTo></fes:Filter>";

  @Test
  @DisplayName(
      "A GetFeature body on a layer with a NARROW FILTER row goes upstream with that filter")
  void getFeatureBodyGetsTheLayerFilter() {
    grant(42, "roads");
    layerRows(42, row("FILTER", FES_MUNI, "WFS", Control.NARROW));
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    assertTrue(request.getRequestBody().contains("muni"), request.getRequestBody());
  }

  @Test
  @DisplayName("A body with its own Filter beside a NARROW FILTER row passes, joined with And")
  void clientFilterJoinedWithLayerFilter() {
    grant(42, "roads");
    layerRows(42, row("FILTER", FES_MUNI, "WFS", Control.NARROW));
    String body =
        """
        <wfs:GetFeature service="WFS" version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0"
            xmlns:fes="http://www.opengis.net/fes/2.0">
          <wfs:Query typeNames="roads"><fes:Filter><fes:PropertyIsLike wildCard="*" singleChar="."
              escapeChar="!"><fes:ValueReference>name</fes:ValueReference><fes:Literal>a*</fes:Literal>
          </fes:PropertyIsLike></fes:Filter></wfs:Query>
        </wfs:GetFeature>
        """;
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, body);

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    assertTrue(request.getRequestBody().contains("And"), request.getRequestBody());
  }

  private ConfigProxyRequestDto cqlGetFeature(String cql) {
    return request(
        "WFS",
        query(
            "SERVICE",
            "WFS",
            "VERSION",
            "2.0.0",
            "REQUEST",
            "GetFeature",
            "TYPENAMES",
            "roads",
            "CQL_FILTER",
            cql),
        42,
        null);
  }

  @Test
  @DisplayName("A client CQL_FILTER on a layer without filter rows goes upstream as an FES FILTER")
  void clientCqlTranslated() {
    grant(42, "roads");
    ConfigProxyRequestDto request = cqlGetFeature("CMUNICIPIO=31001 OR CMUNICIPIO=31002");

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    assertFalse(request.getUpstreamParameters().containsKey("CQL_FILTER"));
    assertTrue(request.getUpstreamParameters().get("FILTER").contains("fes:Or"));
  }

  @Test
  @DisplayName("A client CQL_FILTER beside a NARROW FILTER row is joined to it with And")
  void clientCqlJoinedWithNarrowRow() {
    grant(42, "roads");
    layerRows(42, row("FILTER", FES_MUNI, "WFS", Control.NARROW));
    ConfigProxyRequestDto request = cqlGetFeature("name LIKE 'a%'");

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    String filter = request.getUpstreamParameters().get("FILTER");
    assertTrue(
        filter.contains("And>") && filter.contains("muni") && filter.contains("PropertyIsLike"),
        filter);
  }

  @Test
  @DisplayName("A client CQL_FILTER calling a function is refused")
  void clientCqlFunctionRefused() {
    grant(42, "roads");
    assertFalse(validator.validate(cqlGetFeature("querySingle('a','b','c') = 1"), "public"));
  }

  @Test
  @DisplayName("Beside a FIXED CQL_FILTER row the client's CQL_FILTER is replaced, as before")
  void clientCqlBesideFixedCqlRow() {
    grant(42, "roads");
    layerFilter(42);
    ConfigProxyRequestDto request = cqlGetFeature("muni=2");

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    assertEquals("muni=1", request.getUpstreamParameters().get("CQL_FILTER"));
    assertFalse(request.getUpstreamParameters().containsKey("FILTER"));
  }

  @Test
  @DisplayName("A WMS filter row on the layer does not apply to a WFS body")
  void wmsRowIgnored() {
    grant(42, "roads");
    layerRows(42, row("CQL_FILTER", "muni=1", "WMS", Control.FIXED));
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertTrue(validator.validate(request, "public"), String.valueOf(request.getRefusal()));
    assertEquals(GET_FEATURE, request.getRequestBody());
  }

  @Test
  @DisplayName("A body beside a filter row the client may choose is refused")
  void clientRowRefused() {
    grant(42, "roads");
    layerRows(42, row("FILTER", FES_MUNI, "WFS", Control.CLIENT));
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertFalse(validator.validate(request, "public"));
    assertEquals(
        "a request body needs the layer filter as a NARROW FILTER row", request.getRefusal());
  }

  @Test
  @DisplayName("A body beside a FIXED FILTER row is refused: FIXED is never joined")
  void fixedFilterRowRefusesBody() {
    grant(42, "roads");
    layerRows(42, row("FILTER", FES_MUNI, "WFS", Control.FIXED));
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertFalse(validator.validate(request, "public"));
    assertEquals("a request body is refused beside a FIXED FILTER row", request.getRefusal());
  }

  @Test
  @DisplayName("A body beside a NARROW FILTER row and another filter row is refused")
  void narrowBesideOtherRowRefusesBody() {
    grant(42, "roads");
    layerRows(
        42,
        row("FILTER", FES_MUNI, "WFS", Control.NARROW),
        row("FEATUREID", "roads.1", "WFS", Control.FIXED));
    ConfigProxyRequestDto request = request("WFS", Map.of(), 42, GET_FEATURE);

    assertFalse(validator.validate(request, "public"));
    assertEquals(
        "a request body cannot keep a filter row that is not NARROW", request.getRefusal());
  }

  private static CartographyServiceParameter row(
      String name, String value, String type, Control rule) {
    return CartographyServiceParameter.builder()
        .id(name.hashCode())
        .name(name)
        .value(value)
        .type(type)
        .rule(rule)
        .build();
  }

  private void layerRows(int cartographyId, CartographyServiceParameter... rows) {
    when(cartographyServiceParameterRepository.existsByCartography_Id(cartographyId))
        .thenReturn(true);
    when(cartographyServiceParameterRepository.findByCartography_Id(cartographyId))
        .thenReturn(List.of(rows));
  }

  private void layerFilter(int cartographyId) {
    when(cartographyServiceParameterRepository.existsByCartography_Id(cartographyId))
        .thenReturn(true);
    when(cartographyServiceParameterRepository.findByCartography_Id(cartographyId))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("CQL_FILTER")
                    .value("muni=1")
                    .type("WFS")
                    .build()));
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
