package org.sitmun.authorization.proxy.parameter;

import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Which row is in force for each key: service then layer, wider rows first, and how a row the admin
 * API would refuse fails closed.
 */
final class RulePrecedence {

  private RulePrecedence() {}

  /** Whether a row may stand at resolution as written: the admin API would accept it. */
  static boolean usable(ParameterRule rule, ServiceType type, RuleOperation operation) {
    String name = rule.key().canonical();
    if (operation == RuleOperation.TASK) {
      return RuleValidation.validate(rule, type) == null;
    }
    if (PlatformRefuseList.inactive(name, type)
        || PlatformRefuseList.sendsCallback(rule)
        || RuleValidation.validate(rule, type) != null) {
      return false;
    }
    boolean opens = rule.control() == Control.CLIENT || rule.control() == Control.DEFAULT;
    if (opens && PlatformRefuseList.isProtected(name)) {
      return false;
    }
    return !(opens
        && PlatformRefuseList.vendorRefused(name, EnumSet.of(operation))
        && PlatformRefuseList.opensTooMuch(name, rule.constraint()));
  }

  /**
   * How a row stands at resolution. A usable row stands as it is. A row the admin API would refuse
   * fails closed by its control: DENY still drops; FIXED still sends its value (a callback or no
   * value turns it into DENY); DEFAULT on a refuse-list key sends a value its constraint admits as
   * if fixed. Any other DEFAULT or CLIENT keeps its constraint and loses its value, and on a
   * refuse-list key admits no value at all, keeping {@code required}. Inactive keys stand for
   * nothing. {@link #effective} decides what a failed-closed row may replace.
   */
  static Optional<ParameterRule> standing(
      ParameterRule rule, ServiceType type, RuleOperation operation) {
    if (usable(rule, type, operation)) {
      return Optional.of(rule);
    }
    String name = rule.key().canonical();
    boolean task = operation == RuleOperation.TASK;
    if (!task && PlatformRefuseList.inactive(name, type)) {
      return Optional.empty();
    }
    // Filter keys too: a failed row must not lift the F11 refusal beside a limited filter.
    boolean refuseList =
        !task
            && (PlatformRefuseList.isProtected(name)
                || PlatformRefuseList.vendorRefused(name, EnumSet.of(operation))
                || PlatformRefuseList.FILTER_KEYS.contains(name));
    ParameterRule deny =
        new ParameterRule(
            rule.name(), Control.DENY, rule.operations(), null, Constraint.ANY, Use.REQUEST);
    ParameterRule closed =
        new ParameterRule(
            rule.name(),
            Control.CLIENT,
            rule.operations(),
            null,
            refuseList ? new Constraint.OneOf(Set.of()) : rule.constraint(),
            Use.REQUEST,
            rule.required());
    return Optional.of(
        switch (rule.control()) {
          case DENY -> deny;
          // A NARROW row's value is a limit: one that no longer validates is still sent.
          case FIXED, NARROW ->
              !task && PlatformRefuseList.sendsCallback(rule)
                  ? deny
                  : rule.value() == null
                      ? new ParameterRule(
                          rule.name(),
                          Control.CLIENT,
                          rule.operations(),
                          null,
                          new Constraint.OneOf(Set.of()),
                          Use.REQUEST,
                          true)
                      : new ParameterRule(
                          rule.name(),
                          Control.FIXED,
                          rule.operations(),
                          rule.value(),
                          Constraint.ANY,
                          Use.REQUEST,
                          rule.required());
          case DEFAULT ->
              !task && PlatformRefuseList.sendsCallback(rule)
                  ? deny
                  : refuseList && rule.value() != null && rule.constraint().admits(rule.value())
                      ? new ParameterRule(
                          rule.name(),
                          Control.FIXED,
                          rule.operations(),
                          rule.value(),
                          Constraint.ANY,
                          Use.REQUEST,
                          rule.required())
                      : closed;
          case CLIENT -> closed;
        });
  }

  static ParameterRule withRequired(ParameterRule rule, boolean required) {
    return new ParameterRule(
        rule.name(),
        rule.control(),
        rule.operations(),
        rule.value(),
        rule.constraint(),
        rule.use(),
        required);
  }

  static boolean admitsNothing(ParameterRule rule) {
    return admitsNothing(rule.constraint());
  }

  static boolean admitsNothing(Constraint constraint) {
    return constraint instanceof Constraint.OneOf o && o.values().isEmpty()
        || constraint instanceof Constraint.Both b
            && (admitsNothing(b.first()) || admitsNothing(b.second()));
  }

  /** The constraint admitting what both admit; two lists become their intersection. */
  static Constraint both(Constraint first, Constraint second) {
    if (first instanceof Constraint.Any) {
      return second;
    }
    if (second instanceof Constraint.Any) {
      return first;
    }
    if (first instanceof Constraint.OneOf a && second instanceof Constraint.OneOf b) {
      return new Constraint.OneOf(
          a.values().stream().filter(b.values()::contains).collect(Collectors.toUnmodifiableSet()));
    }
    return new Constraint.Both(first, second);
  }

  /**
   * What stands when a failed-closed row meets the row in force: only something stricter on both
   * counts, so no client value the row in force refuses gets through and no admin value it sends is
   * lost. A fixed value, or a row that refuses every request, replaces any row but FIXED (a FIXED
   * row's own fallback replaces FIXED too, as FIXED does). DENY over a DEFAULT becomes FIXED at the
   * default; over CLIENT or DENY it drops, unless that loses required. A CLIENT row replaces DENY
   * only if it admits nothing, and CLIENT only if it admits nothing or the current row admits
   * anything. Otherwise the row in force stands.
   */
  static Optional<ParameterRule> merge(
      ParameterRule original, ParameterRule failed, ParameterRule current) {
    boolean required = failed.required() || current.required();
    Optional<ParameterRule> merged =
        mergeControls(original, failed, current)
            .map(rule -> rule.control() == Control.DENY ? rule : withRequired(rule, required));
    // Where the row in force stands, a required failed row still makes the client send the key.
    return merged.isPresent() || !failed.required() || current.required()
        ? merged
        : Optional.of(
            current.control() == Control.DENY
                ? new ParameterRule(
                    current.name(),
                    Control.CLIENT,
                    current.operations(),
                    null,
                    new Constraint.OneOf(Set.of()),
                    Use.REQUEST,
                    true)
                : withRequired(current, true));
  }

  static Optional<ParameterRule> mergeControls(
      ParameterRule original, ParameterRule failed, ParameterRule current) {
    if (current.control() == Control.FIXED) {
      // A stored FIXED row holds its place; with no value it refuses every request.
      return original.control() == Control.FIXED
              && (failed.control() == Control.FIXED || (admitsNothing(failed) && failed.required()))
          ? Optional.of(failed)
          : Optional.empty();
    }
    // A default sent as fixed (refuse list) replaces the row in force only where that row would
    // admit the value, and never a DENY; over a DENY a filter key keeps the F11 limit it would set.
    if (failed.control() == Control.FIXED && original.control() != Control.FIXED) {
      if (current.control() == Control.DENY) {
        return PlatformRefuseList.FILTER_KEYS.contains(current.key().canonical())
            ? Optional.of(
                new ParameterRule(
                    current.name(),
                    Control.CLIENT,
                    failed.operations(),
                    null,
                    new Constraint.OneOf(Set.of()),
                    Use.REQUEST,
                    failed.required()))
            : Optional.empty();
      }
      if (current.constraint().admits(failed.value())) {
        return Optional.of(failed);
      }
      // Where its value cannot stand, its limit still does: the key admits no client value.
      failed =
          new ParameterRule(
              current.name(),
              Control.CLIENT,
              failed.operations(),
              null,
              new Constraint.OneOf(Set.of()),
              Use.REQUEST,
              failed.required());
    }
    if (failed.control() == Control.FIXED || (admitsNothing(failed) && failed.required())) {
      return Optional.of(failed);
    }
    boolean required = failed.required() || current.required();
    ParameterRule refusesAll =
        new ParameterRule(
            current.name(),
            Control.CLIENT,
            current.operations(),
            null,
            new Constraint.OneOf(Set.of()),
            Use.REQUEST,
            true);
    if (failed.control() == Control.DENY) {
      // DENY sends no client value. Over a DEFAULT the default stays, as fixed; where dropping the
      // key would lose required or the F11 limit, the key admits no value instead.
      return current.control() == Control.DEFAULT
          ? Optional.of(
              new ParameterRule(
                  current.name(),
                  Control.FIXED,
                  current.operations(),
                  current.value(),
                  Constraint.ANY,
                  Use.REQUEST))
          : current.required()
                  || (PlatformRefuseList.FILTER_KEYS.contains(current.key().canonical())
                      && PlatformRefuseList.limits(current))
              ? Optional.of(withRequired(refusesAll, current.required()))
              : Optional.of(failed);
    }
    // A failed CLIENT keeps its own limit and the one of the row in force: both must admit a value.
    return switch (current.control()) {
      case DENY -> admitsNothing(failed) ? Optional.of(failed) : Optional.empty();
      case CLIENT ->
          Optional.of(
              new ParameterRule(
                  current.name(),
                  Control.CLIENT,
                  current.operations(),
                  null,
                  both(current.constraint(), failed.constraint()),
                  Use.REQUEST,
                  required));
      case DEFAULT ->
          admitsNothing(failed)
              ? Optional.of(
                  new ParameterRule(
                      current.name(),
                      Control.FIXED,
                      current.operations(),
                      current.value(),
                      Constraint.ANY,
                      Use.REQUEST))
              : Optional.of(
                  new ParameterRule(
                      current.name(),
                      Control.DEFAULT,
                      current.operations(),
                      current.value(),
                      both(current.constraint(), failed.constraint()),
                      Use.REQUEST,
                      required));
      default -> Optional.empty();
    };
  }

  /**
   * A total order on rows, so rows as wide resolve, and are spelled, the same in any load order.
   */
  static String sortKey(ParameterRule rule) {
    String constraint = constraintKey(rule.constraint());
    return Stream.of(
            rule.control().name(),
            String.valueOf(rule.value()),
            rule.name(),
            String.valueOf(rule.required()),
            rule.use().name(),
            new TreeSet<>(rule.operations()).toString(),
            constraint)
        .map(RulePrecedence::field)
        .collect(Collectors.joining());
  }

  static String constraintKey(Constraint constraint) {
    return constraint instanceof Constraint.OneOf oneOf
        ? "OneOf"
            + oneOf.values().stream()
                .sorted()
                .map(RulePrecedence::field)
                .collect(Collectors.joining())
        : constraint instanceof Constraint.Matches matches
            ? "Matches" + field(matches.pattern().pattern())
            : constraint instanceof Constraint.Both b
                ? "Both" + field(constraintKey(b.first())) + field(constraintKey(b.second()))
                : constraint.toString();
  }

  /** Length-prefixed, so no value can imitate a separator: {"a, b"} is not {"a", "b"}. */
  static String field(String text) {
    return text.length() + ":" + text;
  }

  /**
   * A row as it enters precedence: the stored row, how it stands, and whether it failed closed.
   * {@code trusted}: the value sent comes from a usable row, so it stands as that row would.
   */
  record Candidate(
      ParameterRule original,
      ParameterRule standing,
      boolean failedClosed,
      boolean holdsFixed,
      boolean trusted) {}

  /**
   * One candidate for rows as wide on one key. Identical standings collapse to one. Different ones
   * are an overlap the admin API refuses, so they stand as one failed-closed row: any fixed or
   * default value is sent as fixed (the smallest, for one answer in any order); otherwise no client
   * value is admitted, and the row is required if any of them is.
   */
  static Optional<Candidate> overlap(
      List<ParameterRule> rows, ServiceType type, RuleOperation operation) {
    List<Candidate> candidates =
        rows.stream()
            .sorted(Comparator.comparing(RulePrecedence::sortKey))
            .flatMap(
                row ->
                    standing(row, type, operation).stream()
                        .map(
                            rule ->
                                new Candidate(
                                    row,
                                    rule,
                                    !usable(row, type, operation),
                                    row.control() == Control.FIXED,
                                    false)))
            .toList();
    if (candidates.isEmpty()) {
      return Optional.empty();
    }
    ParameterRule first = candidates.get(0).standing();
    boolean failed = candidates.stream().anyMatch(Candidate::failedClosed);
    // Any stored FIXED row in the group keeps the FIXED place, whatever value is sent.
    boolean holdsFixed = candidates.stream().anyMatch(Candidate::holdsFixed);
    // Compared by sortKey: a Pattern has no equals, so the same pattern row twice is one row.
    if (candidates.stream().map(c -> sortKey(c.standing())).distinct().count() == 1) {
      return Optional.of(
          new Candidate(
              candidates.stream()
                  .map(Candidate::original)
                  .filter(row -> row.control() == Control.FIXED)
                  .findFirst()
                  .orElse(candidates.get(0).original()),
              first,
              failed,
              holdsFixed,
              false));
    }
    // A stored FIXED row with no value refuses every request, the strictest standing in the group.
    Optional<Candidate> refusesAll =
        candidates.stream()
            .filter(
                c ->
                    c.original().control() == Control.FIXED
                        && c.standing().required()
                        && admitsNothing(c.standing()))
            .findFirst();
    if (refusesAll.isPresent()) {
      return Optional.of(
          new Candidate(
              refusesAll.get().original(), refusesAll.get().standing(), true, true, false));
    }
    // The FIXED place goes to a stored FIXED row only if its own value is sent.
    Optional<ParameterRule> fixedSource =
        candidates.stream()
            .filter(
                c ->
                    c.original().control() == Control.FIXED
                        && c.standing().control() == Control.FIXED
                        && c.standing().value() != null)
            .min(Comparator.comparing(c -> c.standing().value()))
            .map(Candidate::original);
    ParameterRule original =
        fixedSource.orElse(
            candidates.stream()
                .map(Candidate::original)
                .filter(row -> row.control() != Control.FIXED)
                .findFirst()
                .orElse(candidates.get(0).original()));
    // A value stored as FIXED holds its place over a default, and is sent under its own spelling.
    Optional<Candidate> source =
        Stream.<Predicate<Candidate>>of(c -> c.original().control() == Control.FIXED, c -> true)
            .map(
                from ->
                    candidates.stream()
                        .filter(from)
                        .filter(
                            c ->
                                (c.standing().control() == Control.FIXED
                                        || c.standing().control() == Control.DEFAULT)
                                    && c.standing().value() != null)
                        .min(
                            Comparator.comparing(Candidate::failedClosed)
                                .thenComparing((Candidate c) -> c.standing().value())))
            .flatMap(Optional::stream)
            .findFirst();
    boolean required = candidates.stream().anyMatch(c -> c.standing().required());
    return Optional.of(
        new Candidate(
            original,
            source
                .map(
                    c ->
                        new ParameterRule(
                            c.standing().name(),
                            Control.FIXED,
                            first.operations(),
                            c.standing().value(),
                            Constraint.ANY,
                            Use.REQUEST,
                            required))
                .orElse(
                    new ParameterRule(
                        first.name(),
                        Control.CLIENT,
                        first.operations(),
                        null,
                        new Constraint.OneOf(Set.of()),
                        Use.REQUEST,
                        required)),
            true,
            holdsFixed,
            source.map(c -> !c.failedClosed()).orElse(false)));
  }

  static Map<CanonicalKey, ParameterRule> effective(
      ServiceType type,
      RuleOperation operation,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    Map<CanonicalKey, ParameterRule> rules = new LinkedHashMap<>();
    PlatformBaseline.BASELINE.getOrDefault(operation, Map.of()).entrySet().stream()
        .filter(entry -> type == null || !type.notInThisVersion().contains(entry.getKey()))
        .forEach(
            entry ->
                rules.put(
                    new CanonicalKey(entry.getKey()),
                    new ParameterRule(
                        entry.getKey(),
                        Control.CLIENT,
                        EnumSet.of(operation),
                        null,
                        entry.getValue(),
                        Use.REQUEST)));
    Set<CanonicalKey> fixed = new HashSet<>();
    // A service NARROW ENV or VIEWPARAMS row takes no layer row of its key: replacing it would
    // drop the service's pairs. The admin API refuses such a layer row; a stored one is skipped.
    Set<CanonicalKey> servicePairs = new HashSet<>();
    for (boolean serviceLevel : new boolean[] {true, false}) {
      List<ParameterRule> level = serviceLevel ? service : layer;
      // Wider rows first. Rows as wide on one key are an overlap the admin API refuses: they stand
      // as one failed-closed row (see overlap), so the result never depends on load order.
      level.stream()
          // A UI row has no request effect. A task row or a DENY stored with use UI, which the
          // admin API refuses, fails closed by its control instead of vanishing.
          .filter(
              rule ->
                  rule.appliesTo(operation)
                      && (rule.actsOnRequest()
                          || operation == RuleOperation.TASK
                          || rule.control() == Control.DENY))
          .collect(
              Collectors.groupingBy(
                  rule -> Map.entry(-rule.operations().size(), rule.key().canonical()),
                  () ->
                      new TreeMap<Map.Entry<Integer, String>, List<ParameterRule>>(
                          Map.Entry.<Integer, String>comparingByKey()
                              .thenComparing(Map.Entry.comparingByValue())),
                  Collectors.toList()))
          .entrySet()
          .stream()
          .sorted(Comparator.comparingInt(entry -> entry.getKey().getKey()))
          .map(entry -> overlap(entry.getValue(), type, operation))
          .flatMap(Optional::stream)
          .forEach(
              candidate -> {
                ParameterRule row = candidate.original();
                boolean failedClosed = candidate.failedClosed();
                Optional.of(candidate.standing())
                    .ifPresent(
                        standingRule -> {
                          // With no row in force, a usable DENY name pattern is what a failed row
                          // would loosen.
                          ParameterRule current =
                              rules.containsKey(standingRule.key()) || !failedClosed
                                  ? rules.get(standingRule.key())
                                  : Stream.concat(service.stream(), layer.stream())
                                      // A pattern stored with use UI is a refused DENY: it drops
                                      // too.
                                      .filter(
                                          other ->
                                              other.namePattern()
                                                  && other.appliesTo(operation)
                                                  && (other.unreadable()
                                                      || other.matchesName(
                                                          standingRule.key().canonical())))
                                      .findFirst()
                                      .map(
                                          other ->
                                              new ParameterRule(
                                                  standingRule.name(),
                                                  Control.DENY,
                                                  standingRule.operations(),
                                                  null,
                                                  Constraint.ANY,
                                                  Use.REQUEST))
                                      .orElse(null);
                          // Only FIXED replaces FIXED; a valueless FIXED stands as a row that
                          // refuses all.
                          boolean refusesAll =
                              row.control() == Control.FIXED
                                  && admitsNothing(standingRule)
                                  && standingRule.required();
                          if (!serviceLevel && servicePairs.contains(standingRule.key())) {
                            return;
                          }
                          if (serviceLevel
                              && row.control() == Control.NARROW
                              && VendorPairs.KEYS.contains(standingRule.key().canonical())) {
                            servicePairs.add(standingRule.key());
                          }
                          if (standingRule.control() != Control.FIXED
                              && !refusesAll
                              && fixed.contains(standingRule.key())) {
                            // A required row the FIXED place blocks still binds: over a FIXED in
                            // force the
                            // client sends the key; over a FIXED failed closed as DENY the key
                            // admits nothing.
                            if (standingRule.required()
                                && current != null
                                && current.control() == Control.FIXED) {
                              rules.put(standingRule.key(), withRequired(current, true));
                            } else if (standingRule.required() && current != null) {
                              rules.put(
                                  standingRule.key(),
                                  new ParameterRule(
                                      current.name(),
                                      Control.CLIENT,
                                      current.operations(),
                                      null,
                                      new Constraint.OneOf(Set.of()),
                                      Use.REQUEST,
                                      true));
                            }
                            return;
                          }
                          // A value from a usable row in an overlap stands as that row would: it
                          // replaces a
                          // DENY or a row in force like any valid row, as FIXED, so no client value
                          // gets in.
                          // Over a FIXED place it merges, so only a stored FIXED row takes the
                          // place.
                          Optional<ParameterRule> merged =
                              failedClosed
                                      && current != null
                                      && (!candidate.trusted()
                                          || fixed.contains(standingRule.key()))
                                  ? merge(row, standingRule, current)
                                  : Optional.of(standingRule);
                          // A FIXED row holds its place even when it fails closed, and even when it
                          // merges away.
                          if (row.control() == Control.FIXED || candidate.holdsFixed()) {
                            fixed.add(standingRule.key());
                          }
                          if (merged.isEmpty()) {
                            return;
                          }
                          ParameterRule rule = merged.get();
                          rules.put(rule.key(), rule);
                          if (rule.control() == Control.FIXED && !failedClosed) {
                            fixed.add(rule.key());
                          }
                        });
              });
    }
    return rules;
  }
}
