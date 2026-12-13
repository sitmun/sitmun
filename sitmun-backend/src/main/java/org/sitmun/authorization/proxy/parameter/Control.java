package org.sitmun.authorization.proxy.parameter;

/** Who decides the value that reaches upstream. */
public enum Control {
  /** The admin's value is always sent. A client value is replaced. */
  FIXED,
  /** The admin's value is sent unless the client sends an allowed value. */
  DEFAULT,
  /** Sent only when the client sends an allowed value. */
  CLIENT,
  /** Never sent. A client value is dropped and the request goes on. */
  DENY,
  /**
   * FILTER rows only: the admin's filter is joined to the client's FILTER, or to a request body's
   * filters, with And; sent alone when the client sends none.
   */
  NARROW
}
