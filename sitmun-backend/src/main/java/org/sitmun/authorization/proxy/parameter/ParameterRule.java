package org.sitmun.authorization.proxy.parameter;

import java.util.EnumSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** One row an admin edits, on a service, a layer or a task. */
public record ParameterRule(
    String name,
    Control control,
    Set<RuleOperation> operations,
    String value,
    Constraint constraint,
    Use use,
    boolean required) {

  private static final Pattern FLAG_GROUP =
      Pattern.compile("\\(\\?(?:[idmsuxcU]+(?:-[idmsuxcU]*)?|-[idmsuxcU]+)[:)]");

  public ParameterRule(
      String name,
      Control control,
      Set<RuleOperation> operations,
      String value,
      Constraint constraint,
      Use use) {
    this(name, control, operations, value, constraint, use, false);
  }

  /**
   * Whether a regex holds an inline flag group such as (?-i) or (?x), wherever it stands: inside a
   * class or a quote too, since no hand scanner reads every escape as Java does. (?:...) is not
   * one. A literal "(?i)" is written \\(\\?i\\). Never rewritten: dropping a flag changes the rest.
   */
  static boolean inlineFlags(String regex) {
    return FLAG_GROUP.matcher(regex).find();
  }

  /**
   * An OGC row's key is the known key its name reads as under GeoServer's lax reading, so every
   * guard sees FI_LTER as FILTER; the admin API refuses that spelling ({@link RuleValidation}).
   */
  public CanonicalKey key() {
    CanonicalKey key = CanonicalKey.admin(name);
    // A WMTS key keeps its own name: INFOFORMAT is not INFO_FORMAT (OGC 07-057r7, Table 30). Off
    // WMTS the admin API refuses that spelling ({@link RuleValidation}).
    return operations.equals(EnumSet.of(RuleOperation.TASK))
            || PlatformBaseline.WMTS_KEYS.contains(key.canonical())
        ? key
        : new CanonicalKey(
            PlatformRefuseList.LAX_KNOWN.getOrDefault(
                CanonicalKey.lax(key.canonical()), key.canonical()));
  }

  /** The name an admin value goes upstream under; padding never reaches upstream. */
  public String spelling() {
    return CanonicalKey.unpadded(name);
  }

  /**
   * Matched like a client key: whole name, case ignored, in validation and at resolution. The name
   * is tried as given, upper and lower case. A pattern with inline flags is refused on save and
   * refuses the request at resolution ({@link #unreadable}).
   */
  public boolean matchesName(String name) {
    if (!namePattern()) {
      return false;
    }
    Pattern pattern =
        Pattern.compile(
            ((Constraint.Matches) constraint).pattern().pattern(), Pattern.CASE_INSENSITIVE);
    return Stream.of(name, name.toUpperCase(Locale.ROOT), name.toLowerCase(Locale.ROOT))
        .anyMatch(spelling -> pattern.matcher(spelling).matches());
  }

  /** UI and BOTH rows reach the viewer profile; a REQUEST row stays on the server. */
  public boolean shown() {
    return use != Use.REQUEST;
  }

  /** UI rows have no effect on the request. */
  public boolean actsOnRequest() {
    return use != Use.UI;
  }

  /** A DENY rule with a MATCHES constraint drops every name the pattern matches. */
  public boolean namePattern() {
    return control == Control.DENY && constraint instanceof Constraint.Matches;
  }

  public boolean appliesTo(RuleOperation operation) {
    return operations.contains(operation);
  }

  /** A stored name pattern the admin API would refuse for its inline flags. */
  public boolean unreadable() {
    return namePattern() && inlineFlags(((Constraint.Matches) constraint).pattern().pattern());
  }
}
