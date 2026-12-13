package org.sitmun.authorization.client.mapper;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashSet;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.client.dto.CartographyDto;
import org.sitmun.authorization.client.dto.ProfileDto;
import org.sitmun.authorization.client.dto.ServiceDto;
import org.sitmun.authorization.client.service.Profile;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.territory.Territory;

@DisplayName("ProfileMapper parameter scope")
class ProfileMapperParameterScopeTest {

  private final ProfileMapper mapper =
      new ProfileMapper() {
        @Override
        public ProfileDto map(Profile profile, Application application, Territory territory) {
          return null;
        }
      };

  @Test
  @DisplayName("A WMTS service publishes matrixSet and format and omits INFO and GETMAP")
  void wmtsServicePublishesTileSettingsOnly() {
    Service service =
        Service.builder()
            .id(8)
            .blocked(false)
            .type("WMTS")
            .name("Tiles")
            .serviceURL("https://example.com/wmts")
            .parameters(
                new HashSet<>(
                    List.of(
                        ServiceParameter.builder()
                            .id(1)
                            .name("matrixSet")
                            .value("EPSG:25831")
                            .type("WMTS")
                            .build(),
                        ServiceParameter.builder()
                            .id(2)
                            .name("format")
                            .value("image/png")
                            .type("WMTS")
                            .build(),
                        ServiceParameter.builder()
                            .id(3)
                            .name("INFO_FORMAT")
                            .value("text/plain")
                            .type("INFO")
                            .build(),
                        ServiceParameter.builder()
                            .id(4)
                            .name("FORMAT")
                            .value("image/jpeg")
                            .type("GETMAP")
                            .build())))
            .build();

    ServiceDto dto = mapper.map(service);

    assertThat(dto.getParameters())
        .containsEntry("matrixSet", "EPSG:25831")
        .containsEntry("format", "image/png");
    assertThat(dto.getParameters()).doesNotContainKey("INFO_FORMAT").doesNotContainKey("FORMAT");
  }

  @Test
  @DisplayName("A proxied layer publishes none of its service parameters")
  void proxiedLayerPublishesNoServiceParameters() {
    Service service =
        Service.builder().id(2).blocked(false).type("WMS").isProxied(true).name("Roads").build();
    Cartography cartography =
        Cartography.builder()
            .id(9)
            .name("Roads")
            .layers(List.of("roads"))
            .service(service)
            .serviceParameters(
                new HashSet<>(
                    List.of(
                        CartographyServiceParameter.builder()
                            .id(1)
                            .name("CQL_FILTER")
                            .value("IN(1)")
                            .type("WMS")
                            .build(),
                        CartographyServiceParameter.builder()
                            .id(2)
                            .name("INFO_FORMAT")
                            .value("application/json")
                            .type("INFO")
                            .build())))
            .build();

    CartographyDto dto = mapper.map(cartography);

    assertThat(dto.getParameters()).isNull();
  }

  @Test
  @DisplayName(
      "A proxied WMS service publishes only its BOTH projection; a direct one publishes every protocol parameter")
  void proxiedServicePublishesNoProtocolParameters() {
    ServiceDto proxied = mapper.map(wmsService(true));
    ServiceDto direct = mapper.map(wmsService(false));

    assertThat(proxied.getParameters())
        .containsEntry("SRS", "EPSG:25831")
        .doesNotContainKey("CQL_FILTER");
    assertThat(direct.getParameters())
        .containsEntry("CQL_FILTER", "muni=1")
        .containsEntry("SRS", "EPSG:25831");
  }

  @Test
  @DisplayName(
      "UI and BOTH rows reach the profile; REQUEST and inactive rows on a proxied service do not")
  void useDecidesWhatIsPublished() {
    Service service = wmsService(true);
    service
        .getParameters()
        .addAll(
            List.of(
                ServiceParameter.builder()
                    .id(5)
                    .name("opacity")
                    .value("0.5")
                    .type("WMS")
                    .use(Use.UI)
                    .build(),
                ServiceParameter.builder()
                    .id(6)
                    .name("TRANSPARENT")
                    .value("TRUE")
                    .type("WMS")
                    .use(Use.BOTH)
                    .build(),
                ServiceParameter.builder()
                    .id(7)
                    .name("legacy")
                    .value("x")
                    .type("WMS")
                    .use(null)
                    .rule(null)
                    .build()));

    assertThat(mapper.map(service).getParameters())
        .containsEntry("opacity", "0.5")
        .containsEntry("TRANSPARENT", "TRUE")
        .doesNotContainKey("legacy")
        .doesNotContainKey("CQL_FILTER");
  }

  @Test
  @DisplayName("Two rows of one name and a null value do not break the profile")
  void duplicateNamesAndNullValues() {
    Service service = wmsService(false);
    service
        .getParameters()
        .addAll(
            List.of(
                ServiceParameter.builder()
                    .id(9)
                    .name("CQL_FILTER")
                    .value("muni=2")
                    .type("WMS")
                    .build(),
                ServiceParameter.builder()
                    .id(10)
                    .name("DPI")
                    .type("WMS")
                    .use(Use.UI)
                    .rule(Control.CLIENT)
                    .build()));

    assertThat(mapper.map(service).getParameters())
        .containsEntry("CQL_FILTER", "muni=1")
        .containsEntry("DPI", "");
  }

  @Test
  @DisplayName("A request row on a proxied WMTS service stays off the profile")
  void proxiedWmtsRequestRowIsNotPublished() {
    Service service =
        Service.builder()
            .id(4)
            .blocked(false)
            .type("WMTS")
            .isProxied(true)
            .name("Tiles")
            .serviceURL("https://example.com/wmts")
            .parameters(
                new HashSet<>(
                    List.of(
                        ServiceParameter.builder()
                            .id(1)
                            .name("apikey")
                            .value("upstream-secret")
                            .type("WMTS")
                            .use(Use.REQUEST)
                            .build(),
                        ServiceParameter.builder()
                            .id(2)
                            .name("matrixSet")
                            .value("EPSG:25831")
                            .type("WMTS")
                            .use(Use.UI)
                            .build())))
            .build();

    assertThat(mapper.map(service).getParameters())
        .containsEntry("matrixSet", "EPSG:25831")
        .doesNotContainKey("apikey");
  }

  private static Service wmsService(boolean proxied) {
    return Service.builder()
        .id(3)
        .blocked(false)
        .type("WMS")
        .isProxied(proxied)
        .name("Roads")
        .serviceURL("https://example.com/wms")
        .parameters(
            new HashSet<>(
                List.of(
                    ServiceParameter.builder()
                        .id(1)
                        .name("CQL_FILTER")
                        .value("muni=1")
                        .type("WMS")
                        .build(),
                    ServiceParameter.builder()
                        .id(2)
                        .name("SRS")
                        .value("EPSG:25831")
                        .type("WMS")
                        .use(Use.BOTH)
                        .build())))
        .build();
  }
}
