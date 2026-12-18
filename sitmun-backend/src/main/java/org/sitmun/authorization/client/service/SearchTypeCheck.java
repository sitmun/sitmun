package org.sitmun.authorization.client.service;

import java.util.Map;
import java.util.Optional;

/**
 * Why a SITNA search type on a layer cannot search it for the profile's user, or empty when it can.
 * The profile leaves out a type with a reason, so the viewer never offers a search the proxy would
 * refuse.
 */
@FunctionalInterface
public interface SearchTypeCheck {

  /** Refuses every type: for a profile without a user, where no layer reference resolves anyway. */
  SearchTypeCheck REFUSE_ALL = (layerId, searchType) -> Optional.of("no profile to check against");

  Optional<String> refusal(int layerId, Map<?, ?> searchType);
}
