package org.sitmun.infrastructure.security.storage;

import org.sitmun.infrastructure.config.Profiles;
import org.sitmun.infrastructure.security.core.LdapUserAuthoritiesPopulator;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.authentication.builders.AuthenticationManagerBuilder;
import org.springframework.security.config.annotation.authentication.configurers.ldap.LdapAuthenticationProviderConfigurer;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

@Profile(Profiles.LDAP)
@Component
@Order(1)
public class LdapPasswordStorage implements PasswordStorage {

  private final LdapUserAuthoritiesPopulator ldapUserAuthoritiesPopulator;

  @Value("${sitmun.authentication.ldap.url}")
  private String host;

  @Value("${sitmun.authentication.ldap.base-dn}")
  private String baseDN;

  @Value("${sitmun.authentication.ldap.user-dn-pattern:}")
  private String userDNPattern;

  @Value("${sitmun.authentication.ldap.user-search-base:}")
  private String userSearchBase;

  @Value("${sitmun.authentication.ldap.user-search-filter:}")
  private String userSearchFilter;

  @Value("${sitmun.authentication.ldap.username:}")
  private String userLdap;

  @Value("${sitmun.authentication.ldap.password:}")
  private String passwordLdap;

  public LdapPasswordStorage(LdapUserAuthoritiesPopulator ldapUserAuthoritiesPopulator) {
    this.ldapUserAuthoritiesPopulator = ldapUserAuthoritiesPopulator;
  }

  /**
   * Adds the directory to the places that check a password. The user's entry is named by the DN
   * pattern, or found with the search filter when the directory names people by something other
   * than their login, as Active Directory does. The directory checks the password with a bind, so
   * it needs to give no stored password out.
   */
  @Override
  public void addPasswordStorage(AuthenticationManagerBuilder authenticationManagerBuilder)
      throws Exception {
    String url =
        StringUtils.hasText(host) && StringUtils.hasText(baseDN) ? host + "/" + baseDN : null;
    LdapAuthenticationProviderConfigurer<AuthenticationManagerBuilder> ldap =
        authenticationManagerBuilder
            .ldapAuthentication()
            .ldapAuthoritiesPopulator(ldapUserAuthoritiesPopulator);
    if (StringUtils.hasText(userDNPattern)) {
      ldap.userDnPatterns(userDNPattern);
    }
    if (StringUtils.hasText(userSearchFilter)) {
      ldap.userSearchBase(userSearchBase).userSearchFilter(userSearchFilter);
    }
    ldap.contextSource()
        .url(url)
        .managerDn(StringUtils.hasText(userLdap) ? userLdap : null)
        .managerPassword(StringUtils.hasText(passwordLdap) ? passwordLdap : null);
  }
}
