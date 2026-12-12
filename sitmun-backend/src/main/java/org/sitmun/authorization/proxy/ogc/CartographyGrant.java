package org.sitmun.authorization.proxy.ogc;

import java.util.Set;

/**
 * One cartography the caller may use on the requested service; {@code writable} when a role of the
 * caller reaches it through a read/write permission; {@code hasFieldRules} when it has {@code INFO}
 * rows, which only its own path applies to reads.
 */
public record CartographyGrant(
    Integer id,
    Set<String> layers,
    boolean hasParameters,
    boolean writable,
    boolean hasFieldRules) {}
