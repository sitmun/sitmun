package org.sitmun.authorization.client.service;

import java.util.Collection;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.sitmun.domain.service.Service;

/**
 * What a task option may refer to in a profile. A service reference resolves only for a service the
 * viewer reaches at its own address: a proxied service is left out, because the proxy answers only
 * for the layers the user reaches, not for a whole service offered to browse; a blocked service is
 * left out too.
 */
public record ProfileReferences(Set<Integer> directServiceIds) {

  public static final ProfileReferences NONE = new ProfileReferences(Set.of());

  public ProfileReferences {
    directServiceIds = Set.copyOf(directServiceIds);
  }

  /** The references a profile with these services resolves. */
  public static ProfileReferences of(Collection<Service> services) {
    Set<Integer> directServiceIds =
        services == null
            ? Set.of()
            : services.stream()
                .filter(Objects::nonNull)
                .filter(ProfileReferences::isDirect)
                .map(Service::getId)
                .collect(Collectors.toSet());
    return new ProfileReferences(directServiceIds);
  }

  /** Whether the viewer may be sent the service's own address: neither proxied nor blocked. */
  public static boolean isDirect(Service service) {
    return !Boolean.TRUE.equals(service.getIsProxied())
        && !Boolean.TRUE.equals(service.getBlocked());
  }
}
