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
import org.sitmun.domain.tree.node.TreeNode;

@DisplayName("ProfileMapper layer and tree node style")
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
  @DisplayName("A WMTS layer publishes the name of its default style")
  void wmtsLayerPublishesDefaultStyle() {
    Cartography cartography =
        cartography("WMTS", style(1, "other", false), style(2, "default", true));

    assertThat(mapper.map(cartography).getStyle()).isEqualTo("default");
  }

  @Test
  @DisplayName("A WFS layer publishes no style")
  void wfsLayerPublishesNoStyle() {
    assertThat(mapper.map(cartography("WFS", style(1, "default", true))).getStyle()).isNull();
  }

  @Test
  @DisplayName("A tree node on a WMS layer publishes its own style")
  void wmsNodePublishesItsStyle() {
    Cartography cartography = cartography("WMS", style(1, "alt", false), style(2, "default", true));

    assertThat(ProfileMapper.publishedStyle(node(cartography, "alt"))).isEqualTo("alt");
    assertThat(ProfileMapper.publishedStyle(node(cartography, " "))).isNull();
    assertThat(ProfileMapper.publishedStyle(node(cartography, null))).isNull();
  }

  @Test
  @DisplayName("A tree node on a WMTS layer publishes its own style")
  void wmtsNodePublishesItsStyle() {
    assertThat(
            ProfileMapper.publishedStyle(node(cartography("WMTS", style(1, "alt", false)), "alt")))
        .isEqualTo("alt");
  }

  @Test
  @DisplayName("A tree node on a WFS layer or with no layer publishes no style")
  void wfsNodePublishesNoStyle() {
    assertThat(
            ProfileMapper.publishedStyle(node(cartography("WFS", style(1, "alt", false)), "alt")))
        .isNull();
    assertThat(ProfileMapper.publishedStyle(node(null, "alt"))).isNull();
  }

  @Test
  @DisplayName("A tree node style its layer no longer has is not published")
  void nodeStyleMissingFromLayerIsNotPublished() {
    Cartography cartography = cartography("WMS", style(2, "default", true));

    assertThat(ProfileMapper.publishedStyle(node(cartography, "alt"))).isNull();
  }

  private static TreeNode node(Cartography cartography, String style) {
    return TreeNode.builder().id(3).name("Node").cartography(cartography).style(style).build();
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
