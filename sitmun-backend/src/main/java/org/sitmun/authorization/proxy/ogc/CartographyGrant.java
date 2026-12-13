package org.sitmun.authorization.proxy.ogc;

import java.util.Set;

/**
 * One cartography the caller may use on the requested service; {@code typeNames} are the WFS
 * feature types its layers name: each layer as written, and a layer named without a prefix also
 * with the one prefix the service declares in NAMESPACES; {@code writable} when a role of the
 * caller reaches it through a read/write permission; {@code hasFieldRules} when it has {@code INFO}
 * rows, which only its own path applies to reads.
 */
public record CartographyGrant(
    Integer id,
    Set<String> layers,
    Set<String> typeNames,
    boolean hasParameters,
    Set<String> publishedFilterKeys,
    boolean writable,
    boolean hasFieldRules) {}
