package org.sitmun.authorization.client.service;

import java.util.Collection;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.service.Service;

/**
 * What a task option may refer to in a profile. A service reference resolves only for a service the
 * viewer reaches at its own address: a proxied service is left out, because the proxy answers only
 * for the layers the user reaches, not for a whole service offered to browse; a blocked service is
 * left out too. A layer reference resolves only for a layer the profile publishes, which the user's
 * roles reach in the territory; {@code directLayerIds} narrows these to layers whose service is
 * direct, for options that call the layer's service from the browser. {@code searchCheck} says
 * whether a search type may search its layer for the profile's user.
 */
public record ProfileReferences(
    Set<Integer> directServiceIds,
    Set<Integer> layerIds,
    Set<Integer> directLayerIds,
    SearchTypeCheck searchCheck) {

  public static final ProfileReferences NONE =
      new ProfileReferences(Set.of(), Set.of(), Set.of(), SearchTypeCheck.REFUSE_ALL);

  public ProfileReferences {
    directServiceIds = Set.copyOf(directServiceIds);
    layerIds = Set.copyOf(layerIds);
    directLayerIds = Set.copyOf(directLayerIds);
  }

  /** The references a profile with these services and layers resolves. */
  public static ProfileReferences of(
      Collection<Service> services, Collection<Cartography> layers, SearchTypeCheck searchCheck) {
    Set<Integer> directServiceIds =
        services == null
            ? Set.of()
            : services.stream()
                .filter(Objects::nonNull)
                .filter(ProfileReferences::isDirect)
                .map(Service::getId)
                .collect(Collectors.toSet());
    Set<Integer> layerIds =
        layers == null
            ? Set.of()
            : layers.stream()
                .filter(Objects::nonNull)
                .map(Cartography::getId)
                .collect(Collectors.toSet());
    Set<Integer> directLayerIds =
        layers == null
            ? Set.of()
            : layers.stream()
                .filter(Objects::nonNull)
                .filter(layer -> layer.getService() != null && isDirect(layer.getService()))
                .map(Cartography::getId)
                .collect(Collectors.toSet());
    return new ProfileReferences(directServiceIds, layerIds, directLayerIds, searchCheck);
  }

  /** Whether the viewer may be sent the service's own address: neither proxied nor blocked. */
  public static boolean isDirect(Service service) {
    return !Boolean.TRUE.equals(service.getIsProxied())
        && !Boolean.TRUE.equals(service.getBlocked());
  }
}
