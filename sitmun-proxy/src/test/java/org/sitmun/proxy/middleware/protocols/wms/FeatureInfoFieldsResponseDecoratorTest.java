package org.sitmun.proxy.middleware.protocols.wms;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.proxy.middleware.service.RequestExecutorResponseImpl;
import tools.jackson.databind.json.JsonMapper;

@DisplayName("GetFeatureInfo field stripping")
class FeatureInfoFieldsResponseDecoratorTest {

  private final FeatureInfoFieldsResponseDecorator decorator =
      new FeatureInfoFieldsResponseDecorator(JsonMapper.builder().build());

  private static WmsPayloadDto payload(List<String> fields) {
    WmsPayloadDto payload = WmsPayloadDto.builder().uri("http://upstream/wms").build();
    payload.setFields(fields);
    return payload;
  }

  private RequestExecutorResponseImpl<byte[]> decorate(String body, String contentType) {
    RequestExecutorResponseImpl<byte[]> response =
        new RequestExecutorResponseImpl<>(
            "http://proxy", 200, contentType, body.getBytes(StandardCharsets.UTF_8));
    WmsPayloadDto payload = payload(List.of("code"));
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
  }

  @Test
  @DisplayName("GeoJSON keeps the listed properties and the geometry")
  void json() {
    var response =
        decorate(
            "{\"type\":\"FeatureCollection\",\"features\":[{\"type\":\"Feature\","
                + "\"geometry\":{\"type\":\"Point\",\"coordinates\":[1,2]},"
                + "\"properties\":{\"code\":\"A\",\"secret\":\"s\"}}]}",
            "application/json");
    assertThat(response.getStatusCode()).isEqualTo(200);
    assertThat(text(response)).contains("\"code\":\"A\"", "coordinates").doesNotContain("secret");
  }

  @Test
  @DisplayName("GML keeps the listed properties and the geometry")
  void gml() {
    var response =
        decorate(
            "<wfs:FeatureCollection xmlns:wfs=\"http://www.opengis.net/wfs\""
                + " xmlns:gml=\"http://www.opengis.net/gml\" xmlns:app=\"urn:app\">"
                + "<gml:featureMember><app:point fid=\"point.1\">"
                + "<app:geom><gml:Point><gml:coordinates>1,2</gml:coordinates></gml:Point></app:geom>"
                + "<app:code>A</app:code><app:secret>s</app:secret>"
                + "</app:point></gml:featureMember></wfs:FeatureCollection>",
            "application/vnd.ogc.gml");
    assertThat(response.getStatusCode()).isEqualTo(200);
    assertThat(text(response))
        .contains("<app:code>A</app:code>", "gml:Point")
        .doesNotContain("s</");
  }

  @Test
  @DisplayName("an exception report passes; HTML or an unknown document is refused")
  void others() {
    String report =
        "<ServiceExceptionReport><ServiceException>x</ServiceException></ServiceExceptionReport>";
    assertThat(text(decorate(report, "text/xml"))).isEqualTo(report);
    var html = decorate("<html><body>secret</body></html>", "text/html");
    assertThat(html.getStatusCode()).isEqualTo(502);
    assertThat(html.getBody()).isEmpty();
    assertThat(decorate("code=A secret=s", "text/plain").getStatusCode()).isEqualTo(502);
    assertThat(decorate("{\"secret\":\"s\"}", "application/json").getStatusCode()).isEqualTo(502);
  }
}
