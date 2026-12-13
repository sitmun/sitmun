package org.sitmun.authorization.proxy.parameter;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * A NARROW ENV or VIEWPARAMS row. Its value is {@code key:value} pairs separated by ';', with '\'
 * escaping a separator, as GeoServer reads them. The row's pairs are sent as stored; the client
 * adds pairs only for keys the row does not set and its allowed list admits, by key name or as
 * {@code key:value}. With no list the client adds none.
 *
 * <p>GeoServer splits VIEWPARAMS on an unescaped ',' into one set per layer, so a second set would
 * reach a layer without the row's pairs (decision 56). A VIEWPARAMS value holds one set.
 */
public final class VendorPairs {

  static final Set<String> KEYS = Set.of("ENV", "VIEWPARAMS");

  record Pair(String key, String text) {}

  record Merged(String value, String refusal) {}

  private VendorPairs() {}

  /** Whether {@code key}, in any case, holds key:value pairs upstream. */
  public static boolean holdsPairs(String key) {
    return key != null && KEYS.contains(key.toUpperCase(Locale.ROOT));
  }

  /**
   * A system variable's value made into plain text inside one pair. GeoServer 2.27.2 unescapes
   * {@code \;}, {@code \:} and {@code \,}, so the value arrives as resolved; unescaped, a ';' would
   * add a pair and a ',' a VIEWPARAMS set. A '\' is doubled so it cannot escape the next separator
   * (decision 57).
   */
  public static String escape(String value) {
    return value == null ? null : value.replaceAll("([\\\\;:,])", "\\\\$1");
  }

  /** The pairs in {@code value}, or empty when one is not {@code key:value} or a key repeats. */
  static Optional<List<Pair>> pairs(String value) {
    if (value == null || value.isBlank() || dangling(value)) {
      return Optional.empty();
    }
    List<Pair> pairs = new ArrayList<>();
    Set<String> keys = new HashSet<>();
    for (String text : split(value, ';')) {
      List<String> parts = split(text, ':');
      String key = parts.get(0).strip();
      if (parts.size() < 2 || key.isEmpty() || !keys.add(key.toLowerCase(Locale.ROOT))) {
        return Optional.empty();
      }
      pairs.add(new Pair(key, text));
    }
    return Optional.of(pairs);
  }

  /** False for a VIEWPARAMS value with more than one set of pairs. */
  static boolean oneSet(String key, String value) {
    return !"VIEWPARAMS".equals(key) || value == null || split(value, ',').size() == 1;
  }

  static Merged merge(String key, String row, String client, Constraint allowed) {
    if (client == null || client.isBlank()) {
      return new Merged(row, null);
    }
    if (!oneSet(key, client)) {
      return new Merged(
          null, "send one set of key:value pairs beside a NARROW row; escape ',' as '\\,'");
    }
    Optional<List<Pair>> sent = pairs(client);
    if (sent.isEmpty()) {
      return new Merged(null, "send key:value pairs separated by ';', each key once");
    }
    Set<String> fixed = new HashSet<>();
    pairs(row).orElse(List.of()).forEach(p -> fixed.add(p.key().toLowerCase(Locale.ROOT)));
    List<String> merged = new ArrayList<>(List.of(row));
    for (Pair pair : sent.get()) {
      if (fixed.contains(pair.key().toLowerCase(Locale.ROOT))) {
        return new Merged(null, pair.key() + " is set by the row");
      }
      if (allowed instanceof Constraint.Any
          || !(allowed.admits(pair.key()) || allowed.admits(pair.text().strip()))) {
        return new Merged(null, pair.key() + " is not among the keys clients may add");
      }
      merged.add(pair.text());
    }
    return new Merged(String.join(";", merged), null);
  }

  /** A value ending in an unpaired '\' would escape the separator written after it. */
  private static boolean dangling(String value) {
    int trailing = 0;
    for (int i = value.length() - 1; i >= 0 && value.charAt(i) == '\\'; i--) {
      trailing++;
    }
    return trailing % 2 == 1;
  }

  /** Splits on {@code separator} where no '\' escapes it; escapes stay in the parts. */
  private static List<String> split(String value, char separator) {
    List<String> parts = new ArrayList<>();
    int start = 0;
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      if (c == '\\') {
        i++;
      } else if (c == separator) {
        parts.add(value.substring(start, i));
        start = i + 1;
      }
    }
    parts.add(value.substring(start));
    return parts;
  }
}
