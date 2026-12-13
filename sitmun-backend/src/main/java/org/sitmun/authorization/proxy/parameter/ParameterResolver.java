package org.sitmun.authorization.proxy.parameter;

import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Builds the upstream request from the rules in force, or refuses it with the reason. Pure: the
 * caller loads the rows and the layer grant.
 */
public final class ParameterResolver {

  public sealed interface Outcome {
    /** The parameters to send upstream, in order. */
    record Forward(Map<String, String> upstream) implements Outcome {}

    record Refuse(String reason) implements Outcome {}
  }

  private ParameterResolver() {}

  /** Why the admin API refuses a row on a service of this type; empty when it accepts it. */
  public static Optional<String> validate(ParameterRule rule, ServiceType type) {
    return Optional.ofNullable(RuleValidation.validate(rule, type));
  }

  /** Why the rows of one service, layer or task cannot stand together. */
  public static Optional<String> validate(List<ParameterRule> level) {
    return Optional.ofNullable(RuleValidation.validate(level));
  }

  /** Why a layer's rows cannot stand under the service's. */
  public static Optional<String> validate(List<ParameterRule> service, List<ParameterRule> layer) {
    return Optional.ofNullable(RuleValidation.validate(service, layer));
  }

  /** A row in force that leaves the key as open as no row: the baseline's any value. */
  private static boolean open(ParameterRule rule) {
    return rule == null
        || rule.control() == Control.CLIENT
            && rule.constraint() instanceof Constraint.Any
            && !rule.required();
  }

  private record Sent(String spelling, String value) {}

  /**
   * The upstream map is built from the rules. The client query is read, never copied. A value or
   * name the constraints cannot evaluate, as a regex that overflows, is refused.
   */
  /** The reads a NARROW FILTER row joins on the KVP path; bodies are joined in OgcBodyFilter. */
  private static final Set<RuleOperation> NARROWS_FILTER =
      EnumSet.of(RuleOperation.GET_FEATURE, RuleOperation.GET_PROPERTY_VALUE);

  /** Operations a NARROW row does not stop: joined here or in a body, or returning no features. */
  private static final Set<RuleOperation> NARROW_SKIPS =
      EnumSet.of(
          RuleOperation.GET_FEATURE,
          RuleOperation.GET_PROPERTY_VALUE,
          RuleOperation.TRANSACTION,
          RuleOperation.GET_CAPABILITIES,
          RuleOperation.DESCRIBE_FEATURE_TYPE,
          RuleOperation.TASK);

  public static Outcome resolve(
      ServiceType type,
      RuleOperation operation,
      List<QueryPair> client,
      Set<String> granted,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    if (operation != RuleOperation.TASK) {
      // Rows whose names read alike under the lax reading stand under one spelling, the first in
      // sorted order, so they overlap or replace each other as rows of one name do.
      Map<String, String> first = new HashMap<>();
      // Only rows that act on this operation and carry an OGC name join; any other name refuses
      // in resolve and is never renamed into a valid one.
      RuleOperation op = operation;
      Predicate<ParameterRule> joins =
          rule ->
              !rule.namePattern()
                  && rule.appliesTo(op)
                  && rule.actsOnRequest()
                  && CanonicalKey.OGC_NAME.matcher(rule.name()).matches();
      Stream.concat(service.stream(), layer.stream())
          .filter(joins)
          .map(rule -> rule.key().canonical())
          .sorted()
          .forEach(name -> first.putIfAbsent(CanonicalKey.lax(name), name));
      UnaryOperator<ParameterRule> one =
          rule ->
              !joins.test(rule)
                      || first
                          .get(CanonicalKey.lax(rule.key().canonical()))
                          .equals(rule.key().canonical())
                  ? rule
                  : new ParameterRule(
                      first.get(CanonicalKey.lax(rule.key().canonical())),
                      rule.control(),
                      rule.operations(),
                      rule.value(),
                      rule.constraint(),
                      rule.use(),
                      rule.required());
      service = service.stream().map(one).toList();
      layer = layer.stream().map(one).toList();
    }
    try {
      return evaluate(type, operation, client, granted, service, layer);
    } catch (StackOverflowError e) {
      return new Outcome.Refuse("the request could not be evaluated");
    }
  }

  private static Optional<QueryPair> clientKey(
      List<QueryPair> client, String name, RuleOperation operation) {
    return client.stream()
        .filter(
            pair ->
                CanonicalKey.parse(pair.key(), operation)
                    .map(key -> key.canonical().equals(name))
                    .orElse(false))
        .findFirst();
  }

  /**
   * The filter namespace a translated CQL_FILTER is written in: the one of the WFS version asked
   * for, else the NARROW rows' own, else FES 2.0; null for WFS 1.0.0. A NARROW row in another
   * version then refuses the join.
   */
  /** The WFS version upstream reads: the type's when it is pinned, else the client's. */
  private static String requestVersion(
      List<QueryPair> client, ServiceType type, RuleOperation operation) {
    if (PlatformRefuseList.versioned(type)) {
      return type.version();
    }
    return PlatformBaseline.VERSION_KEYS.stream()
        .map(name -> clientKey(client, name, operation))
        .flatMap(Optional::stream)
        .map(QueryPair::value)
        .findFirst()
        .orElse(type.version());
  }

  /** The filter namespace a WFS version reads, or null when no version is named. */
  private static String wfsFilterNamespace(String version) {
    if (version == null || version.isBlank()) {
      return null;
    }
    return version.strip().startsWith("2.") ? CqlFilter.FES_2 : "http://www.opengis.net/ogc";
  }

  private static String filterNamespace(
      List<QueryPair> client, ServiceType type, List<String> narrowing, RuleOperation operation) {
    String version =
        PlatformBaseline.VERSION_KEYS.stream()
            .map(name -> clientKey(client, name, operation))
            .flatMap(Optional::stream)
            .map(QueryPair::value)
            .findFirst()
            .orElse(type == null ? null : type.version());
    if (version == null && !narrowing.isEmpty()) {
      return ParameterValues.xml(narrowing.get(0))
          .map(document -> document.getDocumentElement().getNamespaceURI())
          .orElse(CqlFilter.FES_2);
    }
    if (version == null || version.startsWith("2.")) {
      return CqlFilter.FES_2;
    }
    return version.startsWith("1.1") ? "http://www.opengis.net/ogc" : null;
  }

  private static Outcome evaluate(
      ServiceType type,
      RuleOperation operation,
      List<QueryPair> client,
      Set<String> granted,
      List<ParameterRule> service,
      List<ParameterRule> layer) {
    // A stored OGC row whose name is not an OGC name is never trimmed or matched to another key:
    // the service refuses the operations it names until an admin fixes the row.
    if (operation != RuleOperation.TASK) {
      Optional<ParameterRule> unnamed =
          Stream.concat(service.stream(), layer.stream())
              .filter(
                  rule ->
                      rule.appliesTo(operation)
                          && !rule.namePattern()
                          && (rule.actsOnRequest() || rule.control() == Control.DENY)
                          && !CanonicalKey.OGC_NAME.matcher(rule.name()).matches())
              .findFirst();
      if (unnamed.isPresent()) {
        return new Outcome.Refuse("[" + unnamed.get().name() + "] is not an OGC name");
      }
    }
    Set<CanonicalKey> seen = new HashSet<>();
    for (QueryPair pair : client) {
      Optional<CanonicalKey> parsed = CanonicalKey.parse(pair.key(), operation);
      if (parsed.isEmpty()) {
        return new Outcome.Refuse("malformed key [" + pair.key() + "]");
      }
      if (!seen.add(parsed.get())) {
        return new Outcome.Refuse("repeated key " + parsed.get().canonical());
      }
      if (pair.value() != null && pair.value().contains("#{")) {
        return new Outcome.Refuse("system variables are refused in client values");
      }
    }
    // A NARROW row is joined only on WFS reads (KVP here, bodies in OgcBodyFilter). One stored on
    // another operation, as on a WMS service, refuses the request rather than vanish; metadata
    // requests return no features and pass without it.
    if (!NARROW_SKIPS.contains(operation)
        && Stream.concat(service.stream(), layer.stream())
            .anyMatch(
                rule ->
                    rule.control() == Control.NARROW
                        && rule.key().canonical().equals("FILTER")
                        && rule.appliesTo(operation)
                        && rule.actsOnRequest())) {
      return new Outcome.Refuse(
          "a NARROW FILTER row cannot limit "
              + operation.requestName()
              + ": set it to FIXED, or apply it to WFS reads only");
    }
    // A valid NARROW row never takes part in precedence: it is joined to the client FILTER below.
    // One that no longer validates stays in, and precedence closes its key.
    Predicate<ParameterRule> narrows =
        rule ->
            rule.control() == Control.NARROW
                && rule.key().canonical().equals("FILTER")
                && rule.appliesTo(operation)
                && rule.actsOnRequest()
                && RulePrecedence.usable(rule, type, operation);
    List<String> narrowing =
        Stream.concat(service.stream(), layer.stream())
            .filter(narrows)
            .map(ParameterRule::value)
            .toList();
    service = service.stream().filter(narrows.negate()).toList();
    layer = layer.stream().filter(narrows.negate()).toList();
    Map<CanonicalKey, ParameterRule> rules =
        RulePrecedence.effective(type, operation, service, layer);
    Set<CanonicalKey> limitedFilters =
        operation == RuleOperation.TASK
            ? Set.of()
            : PlatformRefuseList.FILTER_KEYS.stream()
                .map(CanonicalKey::new)
                .filter(
                    filter ->
                        PlatformRefuseList.limits(rules.get(filter))
                            || filter.canonical().equals("FILTER") && !narrowing.isEmpty())
                .collect(Collectors.toSet());
    // A client CQL_FILTER that no row governs is read in a safe subset and sent as an XML FILTER,
    // so upstream never parses client CQL.
    if (NARROWS_FILTER.contains(operation) && !rules.containsKey(new CanonicalKey("CQL_FILTER"))) {
      Optional<QueryPair> cql = clientKey(client, "CQL_FILTER", operation);
      if (cql.isPresent()) {
        if (clientKey(client, "FILTER", operation).isPresent()) {
          return new Outcome.Refuse("send FILTER or CQL_FILTER, not both");
        }
        String namespace = filterNamespace(client, type, narrowing, operation);
        if (namespace == null) {
          return new Outcome.Refuse("CQL_FILTER needs WFS 1.1.0 or 2.0");
        }
        CqlFilter.Translated translated = CqlFilter.translate(cql.get().value(), namespace);
        if (translated.refusal() != null) {
          return new Outcome.Refuse(translated.refusal());
        }
        QueryPair replaced = cql.get();
        client =
            client.stream()
                .map(pair -> pair == replaced ? new QueryPair("FILTER", translated.filter()) : pair)
                .toList();
      }
    }
    Map<CanonicalKey, Sent> sent = new LinkedHashMap<>();
    for (QueryPair pair : client) {
      CanonicalKey key = CanonicalKey.parse(pair.key(), operation).orElseThrow();
      String value = Objects.requireNonNullElse(pair.value(), "");
      Optional<String> readsAs =
          operation == RuleOperation.TASK
                  || type != null
                      && "WMTS".equals(type.protocol())
                      && PlatformBaseline.WMTS_KEYS.contains(key.canonical())
              ? Optional.empty()
              : PlatformRefuseList.readsAs(key.canonical(), rules.keySet());
      if (readsAs.isPresent()) {
        return new Outcome.Refuse(key.canonical() + " reads upstream as " + readsAs.get());
      }
      // A key with no row of its own cannot set, as an alias, what a row limits on the other.
      String alias =
          operation == RuleOperation.TASK ? null : PlatformBaseline.ALIASES.get(key.canonical());
      if (alias != null && !open(rules.get(new CanonicalKey(alias))) && open(rules.get(key))) {
        return new Outcome.Refuse(
            key.canonical() + " reads upstream as " + alias + ", which a rule limits");
      }
      if (operation != RuleOperation.TASK
          && PlatformBaseline.LAYER_KEYS.contains(key.canonical())) {
        if (!granted.containsAll(List.of(value.split(",", -1)))) {
          return new Outcome.Refuse(key.canonical() + " names a layer outside the grant");
        }
        sent.put(key, new Sent(pair.key(), value));
        continue;
      }
      if (key.canonical().equals("SERVICE") && type != null) {
        if (!value.equalsIgnoreCase(type.protocol())) {
          return new Outcome.Refuse("SERVICE must be " + type.protocol());
        }
        continue;
      }
      if (key.canonical().equals("REQUEST") && operation != RuleOperation.TASK) {
        if (!value.equalsIgnoreCase(operation.requestName())) {
          return new Outcome.Refuse("REQUEST must be " + operation.requestName());
        }
        continue;
      }
      if (PlatformRefuseList.versioned(type)
          && PlatformBaseline.VERSION_KEYS.contains(key.canonical())) {
        if (!PlatformBaseline.NEGOTIATED.contains(operation)
            && !value.equalsIgnoreCase(type.version())) {
          return new Outcome.Refuse(type + " is version " + type.version());
        }
        continue;
      }
      ParameterRule rule = rules.get(key);
      if (rule == null
          && (operation == RuleOperation.TASK
              || (!PlatformRefuseList.isProtected(key.canonical())
                  && !PlatformBaseline.STYLE_KEYS.contains(key.canonical())))) {
        List<ParameterRule> patterns =
            Stream.concat(service.stream(), layer.stream())
                .filter(candidate -> candidate.appliesTo(operation) && candidate.namePattern())
                .toList();
        if (patterns.stream().anyMatch(ParameterRule::unreadable)) {
          return new Outcome.Refuse("a stored name pattern cannot be read");
        }
        // Any matching pattern drops the key: as a DENY, never required, whichever loads first.
        rule =
            patterns.stream()
                .filter(candidate -> candidate.matchesName(pair.key()))
                .findFirst()
                .map(
                    candidate ->
                        new ParameterRule(
                            candidate.name(),
                            Control.DENY,
                            candidate.operations(),
                            null,
                            candidate.constraint(),
                            Use.REQUEST))
                .orElse(null);
      }
      if (PlatformRefuseList.FILTER_KEYS.contains(key.canonical())
          && limitedFilters.stream().anyMatch(filter -> !filter.equals(key))
          && !PlatformRefuseList.limits(rule)
          && (rule == null || rule.control() != Control.DENY)) {
        return new Outcome.Refuse(key.canonical() + " is refused beside a limited filter");
      }
      if (rule != null && rule.required() && ParameterValues.blank(value)) {
        return new Outcome.Refuse(key.canonical() + " is required");
      }
      if (rule == null) {
        if (operation == RuleOperation.TASK) {
          return new Outcome.Refuse(key.canonical() + " is not declared by the task");
        }
        if (PlatformRefuseList.isProtected(key.canonical())
            || PlatformRefuseList.vendorRefused(key.canonical(), EnumSet.of(operation))) {
          return new Outcome.Refuse(key.canonical() + " is refused by the platform");
        }
      } else if (rule.control() == Control.DENY) {
        continue;
      } else if (rule.control() == Control.FIXED) {
        // A FIXED filter is sent as stored and is never joined to one (decision 47).
        if (key.canonical().equals("FILTER") && !ParameterValues.blank(value)) {
          return new Outcome.Refuse("a client FILTER is refused beside a FIXED FILTER row");
        }
        continue;
      } else if (rule.control() == Control.NARROW) {
        // ENV or VIEWPARAMS: the row's pairs stay as stored; listed client keys join them.
        VendorPairs.Merged merged =
            VendorPairs.merge(key.canonical(), rule.value(), value, rule.constraint());
        if (merged.refusal() != null) {
          return new Outcome.Refuse(key.canonical() + ": " + merged.refusal());
        }
        sent.put(key, new Sent(rule.spelling(), merged.value()));
        continue;
      } else if (!rule.constraint().admits(value)) {
        return new Outcome.Refuse(key.canonical() + " value is not allowed");
      }
      if (operation != RuleOperation.TASK
          && key.canonical().equals("FORMAT_OPTIONS")
          && PlatformRefuseList.callback(value)) {
        return new Outcome.Refuse("FORMAT_OPTIONS callback is refused by the platform");
      }
      // A task binds under the declared name, so SQL ${municipi} placeholders keep working.
      sent.put(
          key,
          new Sent(
              operation == RuleOperation.TASK && rule != null && !rule.namePattern()
                  ? rule.spelling()
                  : pair.key(),
              value));
    }
    for (ParameterRule rule : rules.values()) {
      // Required means the client sends the key, whatever value goes upstream.
      if (rule.required() && rule.control() != Control.DENY && !seen.contains(rule.key())) {
        return new Outcome.Refuse(rule.key().canonical() + " is required");
      }
      if (rule.control() == Control.FIXED
          || ((rule.control() == Control.DEFAULT || rule.control() == Control.NARROW)
              && !sent.containsKey(rule.key()))) {
        String value = Objects.requireNonNullElse(rule.value(), "");
        // A blank task default binds "", as buildEffectiveParameters does; a FIXED value binds as
        // stored, as a locked parameter does there.
        sent.put(
            rule.key(),
            new Sent(
                rule.spelling(),
                operation == RuleOperation.TASK
                        && rule.control() == Control.DEFAULT
                        && ParameterValues.blank(value)
                    ? ""
                    : value));
      } else if (rule.control() == Control.CLIENT && !sent.containsKey(rule.key())) {
        if (rule.required()) {
          return new Outcome.Refuse(rule.key().canonical() + " is required");
        }
        if (operation == RuleOperation.TASK) {
          sent.put(rule.key(), new Sent(rule.spelling(), ""));
        }
      }
    }
    // GeoServer reads one WMS filter per layer in LAYERS, else refuses: a row's single filter is
    // written once per layer.
    if (operation == RuleOperation.GET_MAP || operation == RuleOperation.GET_FEATURE_INFO) {
      Sent layers = sent.get(new CanonicalKey("LAYERS"));
      int count = layers == null ? 0 : layers.value().split(",", -1).length;
      for (String filterKey : List.of("CQL_FILTER", "FILTER")) {
        CanonicalKey key = new CanonicalKey(filterKey);
        ParameterRule row = rules.get(key);
        Sent value = sent.get(key);
        if (row != null
            && (row.control() == Control.FIXED || row.control() == Control.DEFAULT)
            && value != null) {
          FilterLists.PerLayer perLayer = FilterLists.perLayer(filterKey, value.value(), count);
          if (perLayer.refusal() != null) {
            return new Outcome.Refuse(perLayer.refusal());
          }
          sent.put(key, new Sent(value.spelling(), perLayer.value()));
        }
      }
    }
    // GeoServer refuses a KVP BBOX beside FILTER or CQL_FILTER on WFS reads. Beside a NARROW row
    // the BBOX joins the And as a clause; a FIXED row is sent as stored.
    CanonicalKey bboxKey = new CanonicalKey("BBOX");
    Sent bbox = NARROWS_FILTER.contains(operation) ? sent.get(bboxKey) : null;
    if (bbox != null && narrowing.isEmpty()) {
      for (String filterKey : List.of("FILTER", "CQL_FILTER")) {
        ParameterRule row = rules.get(new CanonicalKey(filterKey));
        if (row != null && row.control() == Control.FIXED && !ParameterValues.blank(row.value())) {
          return new Outcome.Refuse(
              "BBOX is refused beside a FIXED "
                  + filterKey
                  + " row; a NARROW FILTER row takes it as a clause");
        }
      }
    }
    if (NARROWS_FILTER.contains(operation) && !narrowing.isEmpty()) {
      CanonicalKey filterKey = new CanonicalKey("FILTER");
      Sent clientFilter = sent.get(filterKey);
      List<String> rows = narrowing;
      if (bbox != null) {
        if (filterNamespace(client, type, narrowing, operation) == null) {
          return new Outcome.Refuse("BBOX beside a NARROW FILTER row needs WFS 1.1.0 or 2.0");
        }
        String namespace =
            ParameterValues.xml(narrowing.get(0))
                .map(document -> document.getDocumentElement().getNamespaceURI())
                .orElse(CqlFilter.FES_2);
        CqlFilter.Translated box = CqlFilter.bbox(bbox.value(), namespace);
        if (box.refusal() != null) {
          return new Outcome.Refuse(box.refusal());
        }
        rows = Stream.concat(narrowing.stream(), Stream.of(box.filter())).toList();
        sent.remove(bboxKey);
      }
      FilterNarrowing.Joined joined =
          FilterNarrowing.join(rows, clientFilter == null ? null : clientFilter.value());
      if (joined.refusal() != null) {
        return new Outcome.Refuse(joined.refusal());
      }
      sent.put(
          filterKey,
          new Sent(clientFilter == null ? "FILTER" : clientFilter.spelling(), joined.filter()));
    }
    // A FILTER row is written for one filter namespace. Sent with a WFS version that reads another,
    // GeoServer 1.x read a negated FES 2.0 row as no filter and returned every feature
    // (decision 58).
    ParameterRule filterRow = rules.get(new CanonicalKey("FILTER"));
    Sent upstreamFilter = sent.get(new CanonicalKey("FILTER"));
    String version =
        type != null && "WFS".equals(type.protocol())
            ? requestVersion(client, type, operation)
            : null;
    if (operation == RuleOperation.GET_PROPERTY_VALUE
        && version != null
        && version.strip().startsWith("1.")) {
      return new Outcome.Refuse("GetPropertyValue needs WFS 2.0");
    }
    if (type != null
        && "WFS".equals(type.protocol())
        && upstreamFilter != null
        && (!narrowing.isEmpty()
            || filterRow != null
                && (filterRow.control() == Control.FIXED
                    || filterRow.control() == Control.DEFAULT))) {
      // WFS 1.0.0 reads Filter 1.0: GeoServer 2.27.2 ignored matchCase="false" in a negated row and
      // returned the feature the row excludes (decision 58).
      if (version != null && version.strip().startsWith("1.0")) {
        return new Outcome.Refuse("a FILTER row is refused with WFS 1.0.0");
      }
      String expected = wfsFilterNamespace(version);
      String actual =
          ParameterValues.xml(upstreamFilter.value())
              .map(document -> document.getDocumentElement().getNamespaceURI())
              .orElse(null);
      if (expected != null && actual != null && !expected.equals(actual)) {
        return new Outcome.Refuse("the FILTER row is not written for this request's WFS version");
      }
      // With no version named, the server's default would decide how the row is read: name the
      // version the row is written for.
      if (expected == null
          && actual != null
          && operation == RuleOperation.GET_PROPERTY_VALUE
          && !CqlFilter.FES_2.equals(actual)) {
        return new Outcome.Refuse(
            "GetPropertyValue needs WFS 2.0; the FILTER row is written for 1.1.0");
      }
      if (expected == null && actual != null) {
        sent.put(
            new CanonicalKey("VERSION"),
            new Sent("VERSION", CqlFilter.FES_2.equals(actual) ? "2.0.0" : "1.1.0"));
      }
    }
    // Feature ids are type-qualified ("roads.12"): the type of every id sent upstream, from the
    // client or a row, must be granted. Checked after rules, so DENY drops and FIXED replaces.
    // With no TYPENAME(S), GeoServer infers the type from the id and looks an unqualified name up
    // in the default workspace first, so the id must then name a granted layer as written.
    boolean typed =
        sent.keySet().stream()
            .anyMatch(k -> k.canonical().equals("TYPENAMES") || k.canonical().equals("TYPENAME"));
    for (Map.Entry<CanonicalKey, Sent> entry : sent.entrySet()) {
      if (operation != RuleOperation.TASK
          && entry.getKey().canonical().equals("FILTER")
          && ParameterValues.filters(entry.getValue().value()).isEmpty()) {
        return new Outcome.Refuse("FILTER is not well-formed XML");
      }
      if (operation != RuleOperation.TASK
          && entry.getKey().canonical().equals("FILTER")
          && ParameterValues.layerFunction(entry.getValue().value())) {
        return new Outcome.Refuse("FILTER calls a function that reads outside the grant");
      }
      if (operation != RuleOperation.TASK
          && !ParameterValues.featureIds(entry.getKey().canonical(), entry.getValue().value())
              .map(id -> id.lastIndexOf('.') > 0 ? id.substring(0, id.lastIndexOf('.')) : "")
              .allMatch(idType -> ParameterValues.grantedType(idType, granted, typed))) {
        return new Outcome.Refuse(entry.getKey().canonical() + " names a layer outside the grant");
      }
    }
    // Checked on what goes upstream, so a DENY row cannot drop the only key that names a layer.
    // DescribeFeatureType reads only its version's key: GeoServer 1.x ignores TYPENAMES.
    Set<String> needed =
        PlatformBaseline.namesALayer(type, operation).stream()
            .filter(
                name ->
                    operation != RuleOperation.DESCRIBE_FEATURE_TYPE
                        || type == null
                        || !type.notInThisVersion().contains(name))
            .collect(Collectors.toSet());
    if (!needed.isEmpty()
        && sent.keySet().stream().map(CanonicalKey::canonical).noneMatch(needed::contains)) {
      return new Outcome.Refuse(operation.requestName() + " must name a layer");
    }
    Map<String, String> upstream = new LinkedHashMap<>();
    if (type != null) {
      upstream.put("SERVICE", type.protocol());
      upstream.put("REQUEST", operation.requestName());
      if (PlatformRefuseList.versioned(type)) {
        upstream.put(
            "VERSION", operation == RuleOperation.DESCRIBE_LAYER ? "1.1.1" : type.version());
      }
    }
    sent.values().forEach(it -> upstream.put(it.spelling(), it.value()));
    return new Outcome.Forward(upstream);
  }
}
