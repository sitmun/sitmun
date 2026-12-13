package org.sitmun.authorization.proxy.parameter;

import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * What the admin API accepts: one row, the rows of one level, and layer rows against the service's.
 */
final class RuleValidation {

  private RuleValidation() {}

  /** On a 1.3.1 type, which carries no version, a VERSION row is an ordinary row. */
  static String validate(ParameterRule rule, ServiceType type) {
    try {
      return validateRow(rule, type);
    } catch (StackOverflowError e) {
      return rule.name() + ": the value cannot be checked against the constraint";
    }
  }

  static String validateRow(ParameterRule rule, ServiceType type) {
    String name = rule.key().canonical();
    boolean task = rule.operations().equals(EnumSet.of(RuleOperation.TASK));
    boolean ogc = !task;
    Set<String> versionKeys =
        ogc && PlatformRefuseList.versioned(type) ? PlatformBaseline.VERSION_KEYS : Set.of();
    if ((task ? CanonicalKey.task(rule.name()) : CanonicalKey.parse(rule.name())).isEmpty()
        && !rule.namePattern()) {
      return rule.name() + " is not a valid key name";
    }
    if (ogc
        && !rule.namePattern()
        && !PlatformRefuseList.KNOWN.contains(CanonicalKey.admin(rule.name()).canonical())
        && !name.equals(CanonicalKey.admin(rule.name()).canonical())) {
      return rule.name() + " reads upstream as " + name + ": spell it " + name;
    }
    // WMTS names its keys apart from WMS (OGC 07-057r7, Table 30): each service takes its own.
    boolean wmts = type != null && "WMTS".equals(type.protocol());
    if (ogc && !rule.namePattern()) {
      String lax = CanonicalKey.lax(name);
      Optional<String> wmtsName =
          PlatformBaseline.WMTS_KEYS.stream()
              .filter(key -> CanonicalKey.lax(key).equals(lax))
              .findFirst();
      if (wmts && wmtsName.isPresent() && !wmtsName.get().equals(name)) {
        return rule.name() + " is not a WMTS key: spell it " + wmtsName.get();
      }
      String known = PlatformRefuseList.LAX_KNOWN.getOrDefault(lax, name);
      if (!wmts && PlatformBaseline.WMTS_KEYS.contains(name) && !known.equals(name)) {
        return rule.name() + " reads upstream as " + known + ": spell it " + known;
      }
    }
    boolean narrowPairs = rule.control() == Control.NARROW && VendorPairs.KEYS.contains(name);
    if (rule.control() == Control.NARROW && !name.equals("FILTER") && !narrowPairs) {
      return rule.name() + ": NARROW applies to FILTER, ENV and VIEWPARAMS rows only";
    }
    // Only WFS reads join a NARROW FILTER row; on WMS it would filter nothing (decision 54).
    if (rule.control() == Control.NARROW
        && name.equals("FILTER")
        && type != null
        && !"WFS".equals(type.protocol())) {
      return rule.name()
          + ": NARROW applies to WFS FILTER rows; on "
          + type.protocol()
          + " use a FIXED FILTER or CQL_FILTER row";
    }
    if (PlatformBaseline.PLATFORM.contains(name) && !task) {
      return rule.name() + " is set by the platform from the operation or the layer grant";
    }
    if (ogc
        && PlatformRefuseList.isProtected(name)
        && (rule.control() == Control.CLIENT || rule.control() == Control.DEFAULT)) {
      return rule.name() + " cannot be opened to clients";
    }
    if (ogc && PlatformRefuseList.isProtected(name) && rule.use() == Use.UI) {
      return rule.name() + " is protected: fix it with use REQUEST or BOTH";
    }
    if ((rule.control() == Control.FIXED
            || rule.control() == Control.DENY
            || rule.control() == Control.NARROW && !narrowPairs)
        && !(rule.constraint() instanceof Constraint.Any)
        && !rule.namePattern()) {
      return rule.name() + ": a " + rule.control() + " row takes no client values allowed";
    }
    if (rule.control() == Control.CLIENT && rule.use() == Use.REQUEST && rule.value() != null) {
      return rule.name() + ": a CLIENT request row takes no value";
    }
    if (rule.required() && rule.control() != Control.CLIENT) {
      return rule.name() + ": only a CLIENT row can be required";
    }
    if (ogc && name.equals("FORMAT_OPTIONS") && PlatformRefuseList.callback(rule.value())) {
      return rule.name() + ": callback is refused by the platform";
    }
    if (ogc
        && PlatformRefuseList.vendorRefused(name, rule.operations())
        && PlatformRefuseList.opensTooMuch(name, rule.constraint())
        && (rule.control() == Control.CLIENT || rule.control() == Control.DEFAULT)) {
      return rule.name()
          + (name.equals("CQL_FILTER")
              ? " opens to clients only with a list of filters, none of them a tautology"
              : " is a vendor key: open it only with a list, pattern or range"
                  + " that does not admit any value");
    }
    if (rule.constraint() instanceof Constraint.Matches m
        && !rule.namePattern()
        && m.pattern().matcher("").matches()) {
      return rule.name() + ": a pattern must not admit the empty value";
    }
    if (rule.constraint() instanceof Constraint.OneOf o && o.values().isEmpty()) {
      return rule.name() + ": a list needs one value at least";
    }
    if (rule.constraint() instanceof Constraint.IntegerRange range && range.min() > range.max()) {
      return rule.name() + ": a range needs min <= max";
    }
    if ((rule.control() == Control.FIXED
            || rule.control() == Control.DEFAULT
            || rule.control() == Control.NARROW)
        && rule.value() == null) {
      return rule.name() + " needs a value";
    }
    if (narrowPairs && rule.constraint() instanceof Constraint.IntegerRange) {
      return rule.name() + ": a NARROW row lists the keys clients may add, by name or key:value";
    }
    if (narrowPairs && !VendorPairs.oneSet(name, rule.value())) {
      return rule.name()
          + ": a NARROW VIEWPARAMS row holds one set of key:value pairs; escape ',' as '\\,'";
    }
    if (narrowPairs && VendorPairs.pairs(rule.value()).isEmpty()) {
      return rule.name() + ": a NARROW row holds key:value pairs separated by ';', each key once";
    }
    if (rule.control() == Control.NARROW
        && !narrowPairs
        && !FilterNarrowing.oneFilter(rule.value())) {
      return rule.name() + ": a NARROW row holds one XML Filter";
    }
    if (rule.control() == Control.NARROW && rule.use() == Use.UI) {
      return rule.name() + ": a NARROW row acts on the request; use REQUEST or BOTH";
    }
    if (rule.control() == Control.DEFAULT && !rule.constraint().admits(rule.value())) {
      return rule.name() + ": the default must satisfy the constraint";
    }
    if (rule.control() == Control.DENY && (rule.value() != null || rule.use() != Use.REQUEST)) {
      return rule.name() + " is denied: it takes no value and acts on the request only";
    }
    if (rule.control() == Control.NARROW
        && !narrowPairs
        && FilterList.misplaced(rule.value()) != null) {
      return rule.name() + ": " + FilterList.misplaced(rule.value());
    }
    if (rule.control() != Control.FIXED
        && rule.control() != Control.NARROW
        && rule.value() != null
        && rule.value().contains("#{")) {
      return rule.name() + ": system variables are allowed only in FIXED values";
    }
    if (versionKeys.contains(name)) {
      return rule.name() + " comes from the service type: change the type instead";
    }
    if (rule.unreadable()) {
      return rule.name() + ": a name pattern takes no inline flags; names always ignore case";
    }
    if (ogc && PlatformRefuseList.NO_ROW.contains(name)) {
      return rule.name() + " takes no row: what it opens is not under the layer grant";
    }
    if (ogc
        && Stream.of(
                PlatformRefuseList.PROTECTED,
                PlatformBaseline.PLATFORM,
                PlatformBaseline.STYLE_KEYS,
                versionKeys)
            .flatMap(Set::stream)
            .anyMatch(rule::matchesName)) {
      return rule.name() + " would silently drop a protected key";
    }
    if (task && rule.use() == Use.UI) {
      return rule.name() + ": a task parameter is bound to the task; use REQUEST or BOTH";
    }
    if (rule.operations().contains(RuleOperation.TASK)
        && rule.shown()
        && rule.control() != Control.DEFAULT
        && rule.control() != Control.CLIENT) {
      return rule.name() + ": a task shows only parameters the client sets";
    }
    if (rule.operations().isEmpty()) {
      return rule.name() + " applies to no operation";
    }
    return null;
  }

  /**
   * Two request rules on one service, layer or task may share a name when their operations are
   * disjoint, or when one covers strictly more operations (a protocol row and an operation row, as
   * 1.3.0 allows). Two UI rules clash only with each other.
   */
  static String validate(List<ParameterRule> level) {
    for (int i = 0; i < level.size(); i++) {
      for (int j = i + 1; j < level.size(); j++) {
        ParameterRule a = level.get(i);
        ParameterRule b = level.get(j);
        if (exclusiveFilters(a, b) != null) {
          return exclusiveFilters(a, b);
        }
        if (narrowMix(a, b)) {
          return NARROW_MIX;
        }
        boolean overlap = a.operations().stream().anyMatch(b.operations()::contains);
        boolean nested =
            !a.operations().equals(b.operations())
                && (a.operations().containsAll(b.operations())
                    || b.operations().containsAll(a.operations()));
        boolean task =
            a.operations().equals(EnumSet.of(RuleOperation.TASK))
                || b.operations().equals(EnumSet.of(RuleOperation.TASK));
        boolean same =
            task
                ? a.key().equals(b.key())
                : CanonicalKey.lax(a.key().canonical())
                    .equals(CanonicalKey.lax(b.key().canonical()));
        if (same && a.actsOnRequest() == b.actsOnRequest() && overlap && !nested) {
          return a.name() + " and " + b.name() + " overlap on an operation";
        }
        ParameterRule wide = a.operations().size() > b.operations().size() ? a : b;
        ParameterRule narrow = wide == a ? b : a;
        if (same
            && a.actsOnRequest()
            && b.actsOnRequest()
            && nested
            && wide.control() == Control.FIXED
            && narrow.control() != Control.FIXED) {
          return narrow.name() + " cannot loosen a value fixed for all its operations";
        }
      }
    }
    return null;
  }

  /**
   * A layer row that the service fixes may only fix it again, and a service NARROW ENV or
   * VIEWPARAMS row takes no layer row of its key.
   */
  static String validate(List<ParameterRule> service, List<ParameterRule> layer) {
    for (ParameterRule fixed : service) {
      for (ParameterRule row : layer) {
        if (exclusiveFilters(fixed, row) != null) {
          return exclusiveFilters(fixed, row);
        }
        if (narrowMix(fixed, row)) {
          return NARROW_MIX;
        }
        if (fixed.control() == Control.FIXED
            && fixed.actsOnRequest()
            && row.actsOnRequest()
            && CanonicalKey.lax(row.key().canonical())
                .equals(CanonicalKey.lax(fixed.key().canonical()))
            && row.control() != Control.FIXED
            && fixed.operations().stream().anyMatch(row.operations()::contains)) {
          return row.name() + " cannot loosen a value the service fixes";
        }
        // A layer row replaces the service row of its key, which would drop the service's pairs.
        if (fixed.control() == Control.NARROW
            && VendorPairs.KEYS.contains(fixed.key().canonical())
            && fixed.actsOnRequest()
            && row.actsOnRequest()
            && CanonicalKey.lax(row.key().canonical())
                .equals(CanonicalKey.lax(fixed.key().canonical()))
            && fixed.operations().stream().anyMatch(row.operations()::contains)) {
          return row.name() + " cannot replace the pairs a NARROW service row sends";
        }
      }
    }
    return null;
  }

  static final String NARROW_MIX =
      "a NARROW FILTER row cannot share a request with a FILTER row of another rule";

  /** A NARROW FILTER row joins only other NARROW rows: a FIXED one is never joined. */
  private static boolean narrowMix(ParameterRule a, ParameterRule b) {
    String filter = CanonicalKey.lax("FILTER");
    return CanonicalKey.lax(a.key().canonical()).equals(filter)
        && CanonicalKey.lax(b.key().canonical()).equals(filter)
        && a.actsOnRequest()
        && b.actsOnRequest()
        && (a.control() == Control.NARROW) != (b.control() == Control.NARROW)
        && a.operations().stream().anyMatch(b.operations()::contains);
  }

  static final String EXCLUSIVE_FILTERS =
      "CQL_FILTER and FILTER cannot both filter one request: keep the FILTER row";

  /**
   * Whether two rows would send CQL_FILTER and FILTER on one request. GeoServer 2.27.2 answers 500
   * to that (run in Docker), and a body takes only the FILTER row.
   */
  /**
   * Why two rows' filter keys cannot reach one request: GeoServer refuses any two of FILTER,
   * CQL_FILTER, FEATUREID and RESOURCEID together, on WMS and WFS; null when they can.
   */
  private static String exclusiveFilters(ParameterRule a, ParameterRule b) {
    String x = CanonicalKey.lax(a.key().canonical());
    String y = CanonicalKey.lax(b.key().canonical());
    Set<String> keys =
        PlatformRefuseList.FILTER_KEYS.stream().map(CanonicalKey::lax).collect(Collectors.toSet());
    if (x.equals(y)
        || !keys.contains(x)
        || !keys.contains(y)
        || !a.actsOnRequest()
        || !b.actsOnRequest()
        || a.operations().stream().noneMatch(b.operations()::contains)) {
      return null;
    }
    return Set.of(x, y).equals(Set.of(CanonicalKey.lax("CQL_FILTER"), CanonicalKey.lax("FILTER")))
        ? EXCLUSIVE_FILTERS
        : a.name() + " and " + b.name() + " cannot both filter one request";
  }
}
