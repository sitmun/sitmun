package org.sitmun.authorization.proxy.parameter;

import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/** A parameter name in the one spelling rows and client keys are compared under. */
public record CanonicalKey(String canonical) {

  /**
   * The characters OGC and vendor key names use; a request key or OGC row name outside it is
   * refused.
   */
  static final Pattern OGC_NAME = Pattern.compile("[A-Za-z0-9_.:-]+");

  /** An OGC key: letters, digits and {@code _ . : -} only, never trimmed or normalized. */
  public static Optional<CanonicalKey> parse(String raw) {
    if (raw == null || !OGC_NAME.matcher(raw).matches()) {
      return Optional.empty();
    }
    return Optional.of(new CanonicalKey(raw.toUpperCase(Locale.ROOT)));
  }

  /**
   * A task key: no refuse list stands behind it, so only control characters are refused. A key that
   * names no declared parameter is refused anyway.
   */
  public static Optional<CanonicalKey> task(String raw) {
    if (raw == null || raw.isEmpty() || raw.chars().anyMatch(Character::isISOControl)) {
      return Optional.empty();
    }
    return Optional.of(new CanonicalKey(fold(raw)));
  }

  public static Optional<CanonicalKey> parse(String raw, RuleOperation operation) {
    return operation == RuleOperation.TASK ? task(raw) : parse(raw);
  }

  /** A stored row name. Old rows such as "INFO (GFI)" are kept and applied as 1.3.0 does. */
  public static CanonicalKey admin(String name) {
    return new CanonicalKey(fold(unpadded(name)));
  }

  /**
   * Case folded one letter at a time, so a name never folds into another spelling: "ß" stays itself
   * rather than becoming "SS", and a non-ASCII letter whose upper case is ASCII ("ı", "ſ") is kept
   * as written, so "municipı" is not "MUNICIPI".
   */
  static String fold(String raw) {
    return raw.codePoints()
        .map(
            c -> {
              int upper = Character.toUpperCase(c);
              return c > 127 && upper < 128 ? c : upper;
            })
        .collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append)
        .toString();
  }

  /**
   * Admin names lose padding, a no-break space included, and every invisible control or format
   * character (zero-width space, BOM, soft hyphen), as a pasted name would.
   */
  static String unpadded(String name) {
    return name.replaceAll("[\\p{Cc}\\p{Cf}]", "").replaceAll("^[\\s\\p{Z}]+|[\\s\\p{Z}]+$", "");
  }

  /**
   * A key as GeoServer's WMS reader matches it: case and every underscore ignored ({@code
   * ClassProperties.lax}), so SLDBODY and S_LD set what SLD_BODY and SLD set.
   */
  static String lax(String name) {
    return name.replace("_", "").toUpperCase(Locale.ROOT);
  }
}
