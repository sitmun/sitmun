package org.sitmun.authorization.proxy.parameter;

import java.util.Set;
import java.util.regex.Pattern;

/** The client values a row admits. */
public sealed interface Constraint {
  Constraint ANY = new Any();

  boolean admits(String value);

  record Any() implements Constraint {
    @Override
    public boolean admits(String value) {
      return true;
    }
  }

  record OneOf(Set<String> values) implements Constraint {
    @Override
    public boolean admits(String value) {
      return values.contains(value);
    }
  }

  record Matches(Pattern pattern) implements Constraint {
    @Override
    public boolean admits(String value) {
      return pattern.matcher(value).matches();
    }
  }

  /** Admits what both admit: a failed row merged with the row in force keeps both limits. */
  record Both(Constraint first, Constraint second) implements Constraint {
    @Override
    public boolean admits(String value) {
      return first.admits(value) && second.admits(value);
    }
  }

  /** ASCII decimal integers only: "+5" and full-width digits would reach upstream as written. */
  record IntegerRange(long min, long max) implements Constraint {
    @Override
    public boolean admits(String value) {
      if (!value.matches("-?[0-9]{1,18}")) {
        return false;
      }
      long n = Long.parseLong(value);
      return n >= min && n <= max;
    }
  }
}
