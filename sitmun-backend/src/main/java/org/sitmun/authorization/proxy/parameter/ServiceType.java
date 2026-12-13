package org.sitmun.authorization.proxy.parameter;

import java.util.Set;

/**
 * A service type names a protocol and a version (1.4.0). The {@code _STORED} types are the 1.3.1
 * types, which carry no version: VERSION is then an ordinary key, as in 1.3.0.
 */
public enum ServiceType {
  WMS("WMS", "1.3.0", Set.of("SRS", "X", "Y")),
  WMS_1_1_1("WMS", "1.1.1", Set.of("CRS", "I", "J")),
  WMS_STORED("WMS", null, Set.of()),
  WFS("WFS", "2.0.0", Set.of("TYPENAME", "MAXFEATURES")),
  WFS_1_0_0("WFS", "1.0.0", Set.of("TYPENAMES", "COUNT", "STARTINDEX")),
  WFS_STORED("WFS", null, Set.of()),
  WMTS("WMTS", "1.0.0", Set.of()),
  WMTS_STORED("WMTS", null, Set.of());

  private final String protocol;
  private final String version;
  private final Set<String> notInThisVersion;

  ServiceType(String protocol, String version, Set<String> notInThisVersion) {
    this.protocol = protocol;
    this.version = version;
    this.notInThisVersion = notInThisVersion;
  }

  public String protocol() {
    return protocol;
  }

  /** Null on a type that carries no version. */
  public String version() {
    return version;
  }

  /** Baseline keys of other versions of the protocol. */
  public Set<String> notInThisVersion() {
    return notInThisVersion;
  }
}
