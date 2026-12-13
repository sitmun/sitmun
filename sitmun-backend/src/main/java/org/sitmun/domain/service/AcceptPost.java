package org.sitmun.domain.service;

/**
 * Who may send a request body to a WFS operation other than GetCapabilities. WMS, WMTS and every
 * GetCapabilities never take a body, whatever the value.
 */
public enum AcceptPost {
  /** Nobody. */
  OFF,
  /** Users who sent a token. */
  AUTHENTICATED,
  /** Anyone, public users included. */
  EVERYONE
}
