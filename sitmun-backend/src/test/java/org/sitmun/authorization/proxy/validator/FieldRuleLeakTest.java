package org.sitmun.authorization.proxy.validator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import okhttp3.MediaType;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.sitmun.administration.service.extractor.HttpClientFactory;
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.ogc.FieldReads;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.cartography.parameter.FeatureInfoFormatOptions;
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
 * A layer with {@code INFO} rows shows {@code name} and hides {@code secret}: no read on its path
 * may name, filter, sort or draw by {@code secret}, and no answer may carry it.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("Field rules on the layer path")
class FieldRuleLeakTest {

  private static final String XSD =
      "<xsd:schema xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\""
          + " xmlns:gml=\"http://www.opengis.net/gml/3.2\" xmlns:app=\"urn:app\""
          + " targetNamespace=\"urn:app\"><xsd:complexType name=\"roadsType\"><xsd:sequence>"
          + "<xsd:element name=\"name\" type=\"xsd:string\"/>"
          + "<xsd:element name=\"secret\" type=\"xsd:string\"/>"
          + "<xsd:element name=\"geom\" type=\"gml:PointPropertyType\"/>"
          + "</xsd:sequence></xsd:complexType></xsd:schema>";
  private static final String FES = "http://www.opengis.net/fes/2.0";
  private static final String WFS2 =
      "xmlns:wfs=\"http://www.opengis.net/wfs/2.0\" xmlns:fes=\"" + FES + "\"";
  private static final String[] GET_FEATURE = {
    "SERVICE", "WFS", "VERSION", "2.0.0", "REQUEST", "GetFeature", "TYPENAMES", "roads"
  };
  private static final String[] GET_FEATURE_INFO = {
    "SERVICE", "WMS", "REQUEST", "GetFeatureInfo", "LAYERS", "roads", "QUERY_LAYERS", "roads",
    "INFO_FORMAT", "application/json", "I", "1", "J", "1", "FEATURE_COUNT", "1"
  };
  private static final String[] GET_MAP = {
    "SERVICE",
    "WMS",
    "REQUEST",
    "GetMap",
    "LAYERS",
    "roads",
    "STYLES",
    "",
    "BBOX",
    "0,0,1,1",
    "WIDTH",
    "256",
    "HEIGHT",
    "256",
    "CRS",
    "EPSG:4326"
  };
  private static final String PROPERTY_FUNCTION =
      "<fes:Filter xmlns:fes=\""
          + FES
          + "\"><fes:PropertyIsEqualTo><fes:Function name=\"property\">"
          + "<fes:Literal>secret</fes:Literal></fes:Function><fes:Literal>x</fes:Literal>"
          + "</fes:PropertyIsEqualTo></fes:Filter>";
  private static final String UPDATE_BY_ID =
      "<wfs:Transaction service=\"WFS\" version=\"2.0.0\" xmlns:app=\"urn:app\" "
          + WFS2
          + "><wfs:Update typeName=\"app:roads\"><wfs:Property>"
          + "<wfs:ValueReference>name</wfs:ValueReference><wfs:Value>b</wfs:Value></wfs:Property>"
          + "<fes:Filter><fes:ResourceId rid=\"roads.1\"/></fes:Filter></wfs:Update>"
          + "</wfs:Transaction>";

  @Mock private ServiceRepository serviceRepository;
  @Mock private UserRepository userRepository;
  @Mock private ApplicationRepository applicationRepository;
  @Mock private TerritoryRepository territoryRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private CartographyServiceParameterRepository cartographyServiceParameterRepository;
  @Mock private RoleRepository roleRepository;
  @Mock private HttpClientFactory http;
  @Mock private CartographyParameterRepository cartographyParameterRepository;

  private ServiceResourceAccessValidator validator;
  private Service service;
  private ConfigProxyRequestDto last;

  private void setUp(String type) throws IOException {
    when(http.executeRequest(any()))
        .thenAnswer(
            call ->
                new Response.Builder()
                    .request(call.getArgument(0))
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(ResponseBody.create(XSD, MediaType.get("text/xml")))
                    .build());
    when(cartographyRepository.findReadWriteIdsByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(Set.of(42));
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
            .type(type)
            .serviceURL("http://up/ows")
            .blocked(false)
            .acceptPost(AcceptPost.EVERYONE)
            .allowTransaction(true)
            .parameters(new HashSet<>())
            .build();
    when(serviceRepository.findById(153)).thenReturn(Optional.of(service));
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("u", 1, 1))
        .thenReturn(List.of(mock(Role.class)));
    when(userRepository.findByUsername("u")).thenReturn(Optional.of(mock(User.class)));
    when(applicationRepository.existsById(1)).thenReturn(true);
    when(territoryRepository.existsByIdAndBlockedFalse(1)).thenReturn(true);
    infoRows(row(7, "name", true, false), row(8, "secret", false, false));
  }

  private void infoRows(CartographyParameter... rows) {
    Cartography cartography = mock(Cartography.class);
    lenient().when(cartography.getId()).thenReturn(42);
    lenient().when(cartography.getService()).thenReturn(service);
    lenient().when(cartography.getLayers()).thenReturn(List.of("roads"));
    lenient().when(cartography.getParameters()).thenReturn(Set.of(rows));
    lenient().when(cartography.getStyles()).thenReturn(Set.of());
    when(cartographyParameterRepository.findByCartography_IdAndType(42, "INFO"))
        .thenReturn(List.of(rows));
    when(cartographyRepository.findByRolesAndTerritory(anyList(), eq(1)))
        .thenReturn(List.of(cartography));
  }

  private static CartographyParameter row(int id, String name, boolean show, boolean edit) {
    FeatureInfoFormatOptions options = new FeatureInfoFormatOptions();
    options.setShow(show);
    options.setEdit(edit);
    return CartographyParameter.builder().id(id).name(name).type("INFO").options(options).build();
  }

  private boolean validate(String type, Map<String, String> parameters, String body) {
    last =
        ConfigProxyRequestDto.builder()
            .appId(1)
            .terId(1)
            .type(type)
            .typeId(153)
            .parameters(parameters)
            .cartographyId(42)
            .requestBody(body)
            .build();
    return validator.validate(last, "u");
  }

  private static Map<String, String> query(String[] base, String... more) {
    Map<String, String> parameters = new LinkedHashMap<>();
    for (int i = 0; i < base.length; i += 2) {
      parameters.put(base[i], base[i + 1]);
    }
    for (int i = 0; i < more.length; i += 2) {
      parameters.put(more[i], more[i + 1]);
    }
    return parameters;
  }

  private static String getFeatureBody(String version, String namespaces, String query) {
    return "<wfs:GetFeature service=\"WFS\" version=\""
        + version
        + "\" "
        + namespaces
        + ">"
        + query
        + "</wfs:GetFeature>";
  }

  /** The body the backend sends upstream for a POST GetFeature on this layer. */
  private String projected() {
    return FieldReads.project(last.getRequestBody(), List.of("name", "geom"));
  }

  private void narrowRow(String field) {
    when(cartographyServiceParameterRepository.findByCartography_Id(42))
        .thenReturn(
            List.of(
                CartographyServiceParameter.builder()
                    .id(1)
                    .name("FILTER")
                    .value(
                        "<fes:Filter xmlns:fes=\""
                            + FES
                            + "\"><fes:PropertyIsEqualTo><fes:ValueReference>"
                            + field
                            + "</fes:ValueReference><fes:Literal>1</fes:Literal>"
                            + "</fes:PropertyIsEqualTo></fes:Filter>")
                    .type("WFS")
                    .rule(Control.NARROW)
                    .build()));
    when(cartographyServiceParameterRepository.existsByCartography_Id(42)).thenReturn(true);
  }

  @Test
  @DisplayName("a GetPropertyValue may not name a hidden field through a prefixed attribute")
  void prefixedValueReference() throws IOException {
    setUp("WFS");
    String body =
        "<wfs:GetPropertyValue service=\"WFS\" version=\"2.0.0\" wfs:valueReference=\"secret\" "
            + WFS2
            + "><wfs:Query typeNames=\"roads\"/></wfs:GetPropertyValue>";

    assertThat(validate("WFS", Map.of(), body)).isFalse();
  }

  @Test
  @DisplayName("a filter may not read a hidden field through the property function")
  void propertyFunction() throws IOException {
    setUp("WFS");

    assertThat(validate("WFS", query(GET_FEATURE, "FILTER", PROPERTY_FUNCTION), null)).isFalse();
    assertThat(
            validate(
                "WFS",
                Map.of(),
                getFeatureBody(
                    "2.0.0",
                    WFS2,
                    "<wfs:Query typeNames=\"roads\">" + PROPERTY_FUNCTION + "</wfs:Query>")))
        .isFalse();
  }

  @Test
  @DisplayName("a map or a feature information request may not sort by a hidden field")
  void wmsSortBy() throws IOException {
    setUp("WMS");

    assertThat(validate("WMS", query(GET_FEATURE_INFO, "SORTBY", "secret D"), null)).isFalse();
    assertThat(validate("WMS", query(GET_MAP, "FORMAT", "image/png", "SORTBY", "secret D"), null))
        .isFalse();
    assertThat(validate("WMS", query(GET_MAP, "FORMAT", "image/png", "SORTBY", "name D"), null))
        .isTrue();
  }

  @Test
  @DisplayName("a map comes only as an image, which carries no field values")
  void getMapFormats() throws IOException {
    setUp("WMS");

    for (String format :
        List.of(
            "application/vnd.google-earth.kml+xml",
            "application/json;type=utfgrid",
            "application/json;type=geojson",
            "application/vnd.mapbox-vector-tile",
            "application/rss+xml",
            "image/svg+xml")) {
      assertThat(validate("WMS", query(GET_MAP, "FORMAT", format), null)).as(format).isFalse();
    }
    assertThat(validate("WMS", query(GET_MAP, "FORMAT", "image/png"), null)).isTrue();
    assertThat(validate("WMS", query(GET_MAP, "FORMAT", "image/png; mode=8bit"), null)).isTrue();
  }

  @Test
  @DisplayName("every POST GetFeature query gets a projection its WFS version reads")
  void bodyProjection() throws IOException {
    setUp("WFS");
    String wfs11 =
        "xmlns:wfs=\"http://www.opengis.net/wfs\" xmlns:ogc=\"http://www.opengis.net/ogc\"";

    assertThat(
            validate(
                "WFS",
                Map.of(),
                getFeatureBody(
                    "2.0.0",
                    WFS2 + " xmlns:x=\"urn:x\"",
                    "<wfs:Query typeNames=\"roads\"><x:PropertyName>name</x:PropertyName>"
                        + "</wfs:Query>")))
        .isTrue();
    assertThat(projected()).contains("<wfs:PropertyName>name</wfs:PropertyName>");

    assertThat(
            validate(
                "WFS",
                Map.of(),
                getFeatureBody(
                    "1.1.0",
                    wfs11,
                    "<wfs:Query typeName=\"roads\"><ogc:PropertyName>name</ogc:PropertyName>"
                        + "</wfs:Query>")))
        .isTrue();
    assertThat(projected()).contains("<wfs:PropertyName>name</wfs:PropertyName>");

    assertThat(
            validate(
                "WFS", Map.of(), getFeatureBody("1.0.0", WFS2, "<wfs:Query typeNames=\"roads\"/>")))
        .isTrue();
    assertThat(projected()).contains("<wfs:PropertyName>name</wfs:PropertyName>");

    assertThat(
            validate(
                "WFS",
                Map.of(),
                getFeatureBody(
                    "1.1.0",
                    wfs11,
                    "<wfs:Query typeName=\"roads\"><wfs:XlinkPropertyName traverseXlinkDepth=\"1\">"
                        + "secret</wfs:XlinkPropertyName></wfs:Query>")))
        .isFalse();
  }

  @Test
  @DisplayName("a layer filter beside field rules still lets a POST read and an edit by id pass")
  void narrowRowAndFieldRules() throws IOException {
    setUp("WFS");
    infoRows(row(7, "name", true, true), row(8, "secret", false, false));
    service
        .getParameters()
        .add(
            ServiceParameter.builder()
                .name("NAMESPACES")
                .type("WFS")
                .use(Use.REQUEST)
                .rule(Control.FIXED)
                .value("xmlns(app,urn:app)")
                .service(service)
                .build());
    String read = getFeatureBody("2.0.0", WFS2, "<wfs:Query typeNames=\"roads\"/>");

    narrowRow("secret");
    assertThat(validate("WFS", Map.of(), read)).isTrue();
    assertThat(validate("WFS", Map.of(), UPDATE_BY_ID)).isTrue();
    assertThat(last.getRequestBody()).contains("<fes:ValueReference>secret</fes:ValueReference>");

    narrowRow("name");
    assertThat(validate("WFS", Map.of(), UPDATE_BY_ID)).isTrue();
    assertThat(last.getRequestBody()).contains("<fes:ResourceId rid=\"roads.1\"/>");
  }

  @Test
  @DisplayName("a feature information request takes only the layer's own styles")
  void featureInfoStyle() throws IOException {
    setUp("WMS");

    assertThat(validate("WMS", query(GET_FEATURE_INFO, "STYLES", "by_secret"), null)).isFalse();
  }

  @Test
  @DisplayName("a read of a layer whose fields are all hidden is refused")
  void noReadableField() throws IOException {
    setUp("WFS");
    doThrow(new IOException("upstream down")).when(http).executeRequest(any());
    infoRows(row(7, "name", false, false), row(8, "secret", false, false));

    assertThat(validate("WFS", query(GET_FEATURE), null)).isFalse();
    assertThat(
            validate(
                "WFS", Map.of(), getFeatureBody("2.0.0", WFS2, "<wfs:Query typeNames=\"roads\"/>")))
        .isFalse();
  }

  @Test
  @DisplayName("a body may not spell #{…} as a character reference")
  void variableAsCharacterReference() throws IOException {
    setUp("WFS");
    String body =
        getFeatureBody(
            "2.0.0",
            WFS2,
            "<wfs:Query typeNames=\"roads\"><fes:Filter><fes:PropertyIsEqualTo>"
                + "<fes:ValueReference>name</fes:ValueReference>"
                + "<fes:Literal>&#35;{MUN_INES}</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>"
                + "</wfs:Query>");

    assertThat(validate("WFS", Map.of(), body)).isFalse();
    assertThat(last.getRefusal()).contains("#{");
  }
}
