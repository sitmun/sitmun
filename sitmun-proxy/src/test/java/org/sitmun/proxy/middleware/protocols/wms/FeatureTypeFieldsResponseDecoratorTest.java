package org.sitmun.proxy.middleware.protocols.wms;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.proxy.middleware.service.RequestExecutorResponseImpl;

@DisplayName("DescribeFeatureType field trimming")
class FeatureTypeFieldsResponseDecoratorTest {

  private static final String SCHEMA =
      """
      <xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:app="http://e2e/app" targetNamespace="http://e2e/app">
        <xsd:element name="point" type="app:pointType" substitutionGroup="gml:AbstractFeature"/>
        <xsd:complexType name="pointType">
          <xsd:complexContent>
            <xsd:extension base="gml:AbstractFeatureType">
              <xsd:sequence>
                <xsd:element name="code" type="xsd:string"/>
                <xsd:element name="address">
                  <xsd:complexType><xsd:sequence><xsd:element name="street" type="xsd:string"/></xsd:sequence></xsd:complexType>
                </xsd:element>
                <xsd:element name="secret" type="xsd:string"/>
                <xsd:element name="geom" type="gml:GeometryPropertyType"/>
              </xsd:sequence>
            </xsd:extension>
          </xsd:complexContent>
        </xsd:complexType>
      </xsd:schema>
      """;

  private final FeatureTypeFieldsResponseDecorator decorator =
      new FeatureTypeFieldsResponseDecorator();

  private static WmsPayloadDto payload(List<String> fields) {
    WmsPayloadDto payload = WmsPayloadDto.builder().uri("http://upstream/wfs").build();
    payload.setSchemaFields(fields);
    return payload;
  }

  private RequestExecutorResponseImpl<byte[]> decorate(String body, List<String> fields) {
    RequestExecutorResponseImpl<byte[]> response =
        new RequestExecutorResponseImpl<>(
            "http://proxy", 200, "text/xml", body.getBytes(StandardCharsets.UTF_8));
    WmsPayloadDto payload = payload(fields);
    assertThat(decorator.accept(response, payload)).isTrue();
    decorator.addBehavior(response, payload);
    return response;
  }

  private static String text(RequestExecutorResponseImpl<byte[]> response) {
    return new String(response.getBody(), StandardCharsets.UTF_8);
  }

  @Test
  @DisplayName("a layer without field rules is left alone")
  void noRules() {
    assertThat(decorator.accept(null, payload(null))).isFalse();
    WmsPayloadDto fieldsOnly = payload(null);
    fieldsOnly.setFields(List.of("code"));
    assertThat(decorator.accept(null, fieldsOnly)).isFalse();
  }

  @Test
  @DisplayName("the schema keeps the listed properties, the geometry and the feature element")
  void trims() {
    RequestExecutorResponseImpl<byte[]> response = decorate(SCHEMA, List.of("app:code", "address"));
    assertThat(response.getStatusCode()).isEqualTo(200);
    assertThat(text(response))
        .contains("name=\"point\"", "name=\"code\"", "name=\"address\"", "name=\"street\"")
        .contains("name=\"geom\"")
        .doesNotContain("secret");
  }

  @Test
  @DisplayName("an unlisted property goes with its inner elements")
  void dropsInnerElements() {
    assertThat(text(decorate(SCHEMA, List.of("code")))).doesNotContain("address", "street");
  }

  @Test
  @DisplayName("an exception report passes; any other body is refused")
  void refusesOtherBodies() {
    String report = "<ows:ExceptionReport xmlns:ows=\"http://www.opengis.net/ows/1.1\"/>";
    assertThat(text(decorate(report, List.of("code")))).isEqualTo(report);
    RequestExecutorResponseImpl<byte[]> json =
        decorate("{\"featureTypes\":[{\"properties\":[{\"name\":\"secret\"}]}]}", List.of("code"));
    assertThat(json.getStatusCode()).isEqualTo(502);
    assertThat(json.getBody()).isEmpty();
  }
}
