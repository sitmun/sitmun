package org.sitmun.authorization.client.mapper;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashSet;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.client.dto.ProfileDto;
import org.sitmun.authorization.client.service.Profile;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.style.CartographyStyle;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.territory.Territory;

@DisplayName("ProfileMapper layer style")
class ProfileMapperStyleTest {

  private final ProfileMapper mapper =
      new ProfileMapper() {
        @Override
        public ProfileDto map(Profile profile, Application application, Territory territory) {
          return null;
        }
      };

  @Test
  @DisplayName("A WMS layer publishes the name of its default style")
  void wmsLayerPublishesDefaultStyle() {
    Cartography cartography =
        cartography("WMS", style(1, "other", false), style(2, "default", true));

    assertThat(mapper.map(cartography).getStyle()).isEqualTo("default");
  }

  @Test
  @DisplayName("A WMS layer with no default style publishes none")
  void wmsLayerWithoutDefaultStylePublishesNone() {
    Cartography cartography = cartography("WMS", style(1, "other", false));

    assertThat(mapper.map(cartography).getStyle()).isNull();
  }

  @Test
  @DisplayName("WMTS and WFS layers publish no style")
  void nonWmsLayersPublishNoStyle() {
    assertThat(mapper.map(cartography("WMTS", style(1, "default", true))).getStyle()).isNull();
    assertThat(mapper.map(cartography("WFS", style(1, "default", true))).getStyle()).isNull();
  }

  private static CartographyStyle style(int id, String name, boolean defaultStyle) {
    return CartographyStyle.builder().id(id).name(name).defaultStyle(defaultStyle).build();
  }

  private static Cartography cartography(String type, CartographyStyle... styles) {
    Service service =
        Service.builder()
            .id(8)
            .blocked(false)
            .type(type)
            .name("Service")
            .serviceURL("https://example.com/ows")
            .build();
    return Cartography.builder()
        .id(5)
        .name("Layer")
        .layers(List.of("1", "2"))
        .service(service)
        .styles(new HashSet<>(List.of(styles)))
        .build();
  }
}
