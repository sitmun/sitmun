package org.sitmun.authorization.proxy.parameter;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

/**
 * A WMS filter value read as a list, one filter per layer in LAYERS: CQL separated by ';', XML in
 * the {@code (f1)(f2)} form. GeoServer refuses a GetMap or GetFeatureInfo whose filter count is not
 * its layer count.
 */
public final class FilterLists {

  public record PerLayer(String value, String refusal) {}

  private static final Pattern XML_BREAK = Pattern.compile("(?<=Filter>)\\s*\\)\\s*\\(\\s*(?=<)");

  private FilterLists() {}

  /** Whether {@code name} is CQL_FILTER or FILTER, in any case and with or without '_'. */
  public static boolean filterKey(String name) {
    return name != null
        && (CanonicalKey.lax(name).equals(CanonicalKey.lax("CQL_FILTER"))
            || CanonicalKey.lax(name).equals(CanonicalKey.lax("FILTER")));
  }

  /** The filters in {@code value}, for the key {@code CQL_FILTER} or {@code FILTER}. */
  public static List<String> items(String key, String value) {
    if (value == null || value.isBlank()) {
      return List.of();
    }
    if (CanonicalKey.lax(key).equals(CanonicalKey.lax("CQL_FILTER"))) {
      return cql(value);
    }
    String xml = value.strip();
    if (!xml.startsWith("(") || !xml.endsWith(")")) {
      return List.of(xml);
    }
    return List.of(XML_BREAK.split(xml.substring(1, xml.length() - 1).strip()));
  }

  /** The value written once per layer, or as stored when its count is the layer count. */
  public static PerLayer perLayer(String key, String value, int layers) {
    List<String> items = items(key, value);
    if (layers <= 1 || items.isEmpty() || items.size() == layers) {
      return new PerLayer(value, null);
    }
    if (items.size() > 1) {
      return new PerLayer(
          null, key + " holds " + items.size() + " filters for " + layers + " layers in LAYERS");
    }
    List<String> copies = Collections.nCopies(layers, items.get(0));
    return new PerLayer(
        CanonicalKey.lax(key).equals(CanonicalKey.lax("CQL_FILTER"))
            ? String.join(";", copies)
            : "(" + String.join(")(", copies) + ")",
        null);
  }

  private static List<String> cql(String value) {
    List<String> items = new ArrayList<>();
    char quote = 0;
    int start = 0;
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      if (quote != 0) {
        if (c == quote) {
          quote = 0;
        }
      } else if (c == '\'' || c == '"') {
        quote = c;
      } else if (c == ';') {
        items.add(value.substring(start, i).strip());
        start = i + 1;
      }
    }
    items.add(value.substring(start).strip());
    return items;
  }
}
