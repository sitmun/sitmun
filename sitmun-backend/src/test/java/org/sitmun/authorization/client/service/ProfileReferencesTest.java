package org.sitmun.authorization.client.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.service.Service;

class ProfileReferencesTest {

  @Test
  @DisplayName("A service reference resolves only for a service neither proxied nor blocked")
  void proxiedServicesAreNotReferable() {
    Service direct = Service.builder().id(1).isProxied(false).build();
    Service unset = Service.builder().id(2).build();
    Service proxied = Service.builder().id(3).isProxied(true).build();
    Service blocked = Service.builder().id(4).blocked(true).build();

    ProfileReferences references = ProfileReferences.of(List.of(direct, unset, proxied, blocked));

    assertThat(references.directServiceIds()).containsExactlyInAnyOrder(1, 2);
  }
}
