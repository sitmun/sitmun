package org.sitmun.authorization.client.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.service.Service;

class ProfileReferencesTest {

  @Test
  @DisplayName("A service reference resolves only for a service neither proxied nor blocked")
  void proxiedServicesAreNotReferable() {
    Service direct = Service.builder().id(1).isProxied(false).build();
    Service unset = Service.builder().id(2).build();
    Service proxied = Service.builder().id(3).isProxied(true).build();
    Service blocked = Service.builder().id(4).blocked(true).build();

    ProfileReferences references =
        ProfileReferences.of(
            List.of(direct, unset, proxied, blocked), List.of(), SearchTypeCheck.REFUSE_ALL);

    assertThat(references.directServiceIds()).containsExactlyInAnyOrder(1, 2);
  }

  @Test
  @DisplayName("A layer reference resolves for the layers the profile publishes")
  void publishedLayersAreReferable() {
    ProfileReferences references =
        ProfileReferences.of(
            List.of(),
            List.of(Cartography.builder().id(5).build(), Cartography.builder().id(6).build()),
            SearchTypeCheck.REFUSE_ALL);

    assertThat(references.layerIds()).containsExactlyInAnyOrder(5, 6);
    assertThat(ProfileReferences.of(null, null, SearchTypeCheck.REFUSE_ALL).layerIds()).isEmpty();
  }

  @Test
  @DisplayName("A direct layer is one whose service is neither proxied nor blocked")
  void directLayersAreOnDirectServices() {
    Service direct = Service.builder().id(1).isProxied(false).build();
    Service proxied = Service.builder().id(2).isProxied(true).build();
    Service blocked = Service.builder().id(3).blocked(true).build();

    ProfileReferences references =
        ProfileReferences.of(
            List.of(),
            List.of(
                Cartography.builder().id(5).service(direct).build(),
                Cartography.builder().id(6).service(proxied).build(),
                Cartography.builder().id(7).service(blocked).build()),
            SearchTypeCheck.REFUSE_ALL);

    assertThat(references.layerIds()).containsExactlyInAnyOrder(5, 6, 7);
    assertThat(references.directLayerIds()).containsExactly(5);
  }
}
