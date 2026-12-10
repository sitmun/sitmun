package org.sitmun.authorization.client.service;

import java.util.Collection;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.service.Service;

/**
 * What a task option may refer to in a profile. A layer reference resolves when the profile
 * publishes the layer. A service reference resolves only for a service the viewer reaches at its
 * own address: a proxied service is left out, because the proxy answers only for the layers the
 * user reaches, not for a whole service offered to browse; a blocked service is left out too.
 */
public record ProfileReferences(Set<Integer> layerIds, Set<Integer> directServiceIds) {

  public static final ProfileReferences NONE = new ProfileReferences(Set.of(), Set.of());

  public ProfileReferences {
    layerIds = Set.copyOf(layerIds);
    directServiceIds = Set.copyOf(directServiceIds);
  }

  /** The references a profile with these layers and services resolves. */
  public static ProfileReferences of(Collection<Cartography> layers, Collection<Service> services) {
    Set<Integer> layerIds =
        layers == null
            ? Set.of()
            : layers.stream()
                .filter(Objects::nonNull)
                .map(Cartography::getId)
                .collect(Collectors.toSet());
    Set<Integer> directServiceIds =
        services == null
            ? Set.of()
            : services.stream()
                .filter(Objects::nonNull)
                .filter(ProfileReferences::isDirect)
                .map(Service::getId)
                .collect(Collectors.toSet());
    return new ProfileReferences(layerIds, directServiceIds);
  }

  /** Whether the viewer may be sent the service's own address: neither proxied nor blocked. */
  public static boolean isDirect(Service service) {
    return !Boolean.TRUE.equals(service.getIsProxied())
        && !Boolean.TRUE.equals(service.getBlocked());
  }
}
