package org.sitmun.authentication.controller;

import com.unboundid.ldap.listener.InMemoryDirectoryServer;
import com.unboundid.ldap.listener.InMemoryDirectoryServerConfig;
import com.unboundid.ldap.listener.InMemoryListenerConfig;
import com.unboundid.ldap.sdk.LDAPException;

/** In-memory LDAP server with the test directory, on a free port so suites can run in parallel. */
final class LocalLdapServer {

  private final InMemoryDirectoryServer server;

  private LocalLdapServer(InMemoryDirectoryServer server) {
    this.server = server;
  }

  static LocalLdapServer start() {
    try {
      InMemoryDirectoryServerConfig config =
          new InMemoryDirectoryServerConfig("dc=diputaciolleida,dc=es");
      config.setListenerConfigs(InMemoryListenerConfig.createLDAPConfig("LDAP", 0));
      InMemoryDirectoryServer server = new InMemoryDirectoryServer(config);
      server.applyChangesFromLDIF("src/test/resources/ldap/test-schema.ldif");
      server.importFromLDIF(false, "src/test/resources/ldap/test-server.ldif");
      server.startListening();
      return new LocalLdapServer(server);
    } catch (LDAPException e) {
      throw new IllegalStateException(e);
    }
  }

  String url() {
    return "ldap://localhost:" + server.getListenPort();
  }

  void stop() {
    server.shutDown(true);
  }
}
