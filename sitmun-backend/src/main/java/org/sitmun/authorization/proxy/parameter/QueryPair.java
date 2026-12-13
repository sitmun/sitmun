package org.sitmun.authorization.proxy.parameter;

/** One pair of a query as the proxy passes it: every pair, repeats included, in order. */
public record QueryPair(String key, String value) {}
