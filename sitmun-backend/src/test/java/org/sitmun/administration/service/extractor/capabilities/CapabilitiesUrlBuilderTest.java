package org.sitmun.administration.service.extractor.capabilities;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("CapabilitiesUrlBuilder")
class CapabilitiesUrlBuilderTest {

  @Test
  @DisplayName("Adds request and service for a bare WMS URL")
  void addsGetCapabilitiesForBareWmsUrl() {
    String result = CapabilitiesUrlBuilder.build("https://example.com/wms", "WMS");

    assertThat(result).contains("request=GetCapabilities");
    assertThat(result).contains("service=WMS");
  }

  @Test
  @DisplayName("Keeps MapServer map= and does not add a second ?")
  void keepsMapServerQueryAndSingleQuestionMark() {
    String endpoint =
        "https://pcivil.icgc.cat/ogc/geoservei?map=/opt/idec/dades/pcivil/risc_quimic.map";

    String result = CapabilitiesUrlBuilder.build(endpoint, "WMS");

    assertThat(result.split("\\?", -1)).hasSize(2);
    assertThat(result).contains("map=/opt/idec/dades/pcivil/risc_quimic.map");
    assertThat(result).contains("request=GetCapabilities");
    assertThat(result).contains("service=WMS");
  }

  @Test
  @DisplayName("Leaves a URL that already has request=GetCapabilities unchanged")
  void leavesExistingGetCapabilitiesUnchanged() {
    String endpoint = "https://example.com/wms?request=GetCapabilities&service=WMS";

    assertThat(CapabilitiesUrlBuilder.build(endpoint, "WMS")).isEqualTo(endpoint);
  }

  @Test
  @DisplayName("Adds request and service=WFS for a bare WFS URL (#382)")
  void addsGetCapabilitiesForBareWfsUrl() {
    String result = CapabilitiesUrlBuilder.build("https://example.com/wfs", "WFS");

    assertThat(result).contains("request=GetCapabilities");
    assertThat(result).contains("service=WFS");
  }

  @Test
  @DisplayName("Adds request and service=WMTS for a bare WMTS URL (#553)")
  void addsGetCapabilitiesForBareWmtsUrl() {
    String result = CapabilitiesUrlBuilder.build("https://example.com/wmts", "WMTS");

    assertThat(result).contains("request=GetCapabilities");
    assertThat(result).contains("service=WMTS");
  }

  @Test
  @DisplayName("Builds the RESTful WMTS capabilities URL without query or fragment (#553)")
  void buildsRestfulWmtsCapabilitiesUrl() {
    assertThat(
            CapabilitiesUrlBuilder.restfulWmtsCapabilities(
                "https://example.com/wmts?service=WMTS&request=GetCapabilities#top"))
        .isEqualTo("https://example.com/wmts/1.0.0/WMTSCapabilities.xml");
  }

  @Test
  @DisplayName("Rejects types other than WMS, WFS and WMTS")
  void rejectsOtherTypes() {
    assertThatThrownBy(() -> CapabilitiesUrlBuilder.build("https://example.com/tc", "TC"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Unsupported service type for capabilities: TC");
  }

  @Test
  @DisplayName("Rejects blank url or type")
  void rejectsBlankUrlOrType() {
    assertThatThrownBy(() -> CapabilitiesUrlBuilder.build("  ", "WMS"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("url is required");
    assertThatThrownBy(() -> CapabilitiesUrlBuilder.build("https://example.com/wms", " "))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("type is required");
  }
}
