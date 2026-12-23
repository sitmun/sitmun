package org.sitmun.authentication.controller;

import com.unboundid.ldap.listener.InMemoryDirectoryServer;
import com.unboundid.ldap.listener.InMemoryDirectoryServerConfig;
import com.unboundid.ldap.listener.InMemoryListenerConfig;
import com.unboundid.ldap.listener.interceptor.InMemoryInterceptedCompareRequest;
import com.unboundid.ldap.listener.interceptor.InMemoryInterceptedSearchEntry;
import com.unboundid.ldap.listener.interceptor.InMemoryOperationInterceptor;
import com.unboundid.ldap.sdk.Entry;
import com.unboundid.ldap.sdk.LDAPException;
import com.unboundid.ldap.sdk.ResultCode;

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
      config.addInMemoryOperationInterceptor(new HiddenPasswords());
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

  /** Directories do not give stored passwords out: they check the one they are sent. */
  private static final class HiddenPasswords extends InMemoryOperationInterceptor {
    @Override
    public void processSearchEntry(InMemoryInterceptedSearchEntry entry) {
      Entry visible = entry.getSearchEntry().duplicate();
      visible.removeAttribute("userPassword");
      entry.setSearchEntry(visible);
    }

    @Override
    public void processCompareRequest(InMemoryInterceptedCompareRequest request)
        throws LDAPException {
      throw new LDAPException(ResultCode.INSUFFICIENT_ACCESS_RIGHTS);
    }
  }
}
