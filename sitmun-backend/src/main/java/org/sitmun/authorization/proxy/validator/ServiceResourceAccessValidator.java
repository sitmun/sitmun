package org.sitmun.authorization.proxy.validator;

import static org.sitmun.domain.DomainConstants.Services.*;

import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.ogc.CartographyGrant;
import org.sitmun.authorization.proxy.ogc.FieldReads;
import org.sitmun.authorization.proxy.ogc.FieldRuleKeys;
import org.sitmun.authorization.proxy.ogc.OgcBodyFilter;
import org.sitmun.authorization.proxy.ogc.OgcLayerAccess;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames;
import org.sitmun.authorization.proxy.ogc.OgcRequestPolicy;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.Control;
import org.sitmun.authorization.proxy.parameter.ParameterResolver;
import org.sitmun.authorization.proxy.parameter.ParameterValues;
import org.sitmun.authorization.proxy.parameter.RuleOperation;
import org.sitmun.authorization.proxy.parameter.StoredRows;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyBlockPolicy;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameter;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.cartography.style.CartographyStyle;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.AcceptPost;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.UserRepository;
import org.sitmun.infrastructure.security.core.SecurityConstants;
import org.springframework.stereotype.Component;

/**
 * Validates user access to services through the proxy middleware.
 *
 * <p>This validator enforces comprehensive authorization for service requests:
 *
 * <h3>Service-Level Authorization</h3>
 *
 * <ul>
 *   <li>Service must exist and not be blocked
 *   <li>User must hold a role of this application in the territory
 *   <li>User must have access to at least one cartography using this service
 *   <li>Roles are {@code RoleRepository.findRolesByApplicationAndUserAndTerritory}. Accessible
 *       cartographies are then {@code cartographyRepository.findByRolesAndTerritory}
 * </ul>
 *
 * <h3>Layer-Level Authorization</h3>
 *
 * <ul>
 *   <li>A request with {@code cartographyId} may name only that cartography's layers
 *   <li>A WFS Transaction on a cartography path needs a role that reaches the cartography through a
 *       read/write permission
 *   <li>On the service path, GetMap requires a full layer set. On a cartography path, and in
 *       GetFeatureInfo and DescribeLayer, a request may name a subset
 *   <li>On the service path, each name must belong to some accessible cartography. A transaction is
 *       denied. GetMap, GetFeatureInfo, GetFeature, and DescribeLayer are denied when a cartography
 *       involved has its own service parameters; reads of field values when it has field rules
 *   <li>On a cartography path with {@code INFO} rows, reads name only readable fields ({@link
 *       FieldReads}) and a Transaction keeps the field settings ({@link TransactionFieldPolicy})
 * </ul>
 *
 * <p>The authorization model follows this hierarchy:
 *
 * <pre>
 * Application.availableRoles
 *   → UserConfiguration (Territory + Role)
 *     → Role → CartographyPermission
 *       → Cartography (members)
 *         → Service + layers[]
 *         → CartographyAvailability (Territory)
 * </pre>
 *
 * @see org.sitmun.authorization.client.service.AuthorizationService
 * @see org.sitmun.domain.role.RoleRepository#findRolesByApplicationAndUserAndTerritory
 * @see org.sitmun.domain.cartography.CartographyRepository#findByRolesAndTerritory
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ServiceResourceAccessValidator implements ResourceAccessValidator {

  // Service-based proxy types (OGC services)
  // Note: API type for tasks is handled by TaskResourceAccessValidator
  private static final Set<String> SUPPORTED_TYPES = Set.of(TYPE_WMS, TYPE_WMTS, TYPE_WFS);

  private final ServiceRepository serviceRepository;
  private final UserRepository userRepository;
  private final ApplicationRepository applicationRepository;
  private final TerritoryRepository territoryRepository;
  private final CartographyRepository cartographyRepository;
  private final CartographyServiceParameterRepository cartographyServiceParameterRepository;
  private final RoleRepository roleRepository;
  private final TransactionFieldPolicy transactionFieldPolicy;

  @Override
  public boolean supports(String type) {
    return SUPPORTED_TYPES.stream().anyMatch(t -> t.equalsIgnoreCase(type));
  }

  @Override
  public boolean validate(ConfigProxyRequestDto request, String userName) {
    log.debug(
        "Validating Service access: user={}, appId={}, terId={}, type={}, serviceId={}",
        userName,
        request.getAppId(),
        request.getTerId(),
        request.getType(),
        request.getTypeId());

    var service = service(request, userName);
    if (service == null) {
      return false;
    }

    var userOpt = userRepository.findByUsername(userName);
    if (userOpt.isEmpty()) {
      log.warn("User not found: {}", userName);
      return deny(request, "no-user", "user " + userName + " does not exist");
    }

    var applicationExists = applicationRepository.existsById(request.getAppId());
    if (!applicationExists) {
      log.warn("Application not found: {}", request.getAppId());
      return deny(
          request, "no-application", "application " + request.getAppId() + " does not exist");
    }

    if (!territoryUsable(request)) {
      return false;
    }

    var userRoles =
        roleRepository.findRolesByApplicationAndUserAndTerritory(
            userName, request.getAppId(), request.getTerId());

    return validate(request, userName, service, userRoles);
  }

  /**
   * Validates the request as the given roles hold it in the request's territory, whoever holds
   * them: for an admin who asks what a role may do. The application is not read; only the user's
   * role lookup needs it.
   */
  public boolean validate(ConfigProxyRequestDto request, String userName, List<Role> roles) {
    var service = service(request, userName);
    if (service == null || !territoryUsable(request)) {
      return false;
    }
    return validate(request, userName, service, roles);
  }

  /** The request's service when it exists, is not blocked and has the type the request names. */
  private Service service(ConfigProxyRequestDto request, String userName) {
    var serviceOpt = serviceRepository.findById(request.getTypeId());
    if (serviceOpt.isEmpty()) {
      log.warn("Service not found: {}", request.getTypeId());
      deny(request, "no-service", "service " + request.getTypeId() + " does not exist");
      return null;
    }

    var service = serviceOpt.get();
    if (Boolean.TRUE.equals(service.getBlocked())) {
      log.warn(
          "Access denied: Service is blocked - serviceId={}, user={}",
          request.getTypeId(),
          userName);
      deny(request, "service-blocked", "the service is blocked");
      return null;
    }

    if (service.getType() == null || !service.getType().equalsIgnoreCase(request.getType())) {
      log.warn(
          "Access denied: service {} is {}, the request names {}",
          request.getTypeId(),
          service.getType(),
          request.getType());
      deny(
          request,
          "service-type",
          "the service is a " + service.getType() + ", not a " + request.getType());
      return null;
    }
    return service;
  }

  /** Whether the request's territory exists and is not blocked; 0 is public access. */
  private boolean territoryUsable(ConfigProxyRequestDto request) {
    if (request.getTerId() > 0
        && !territoryRepository.existsByIdAndBlockedFalse(request.getTerId())) {
      log.warn("Territory not found or blocked: {}", request.getTerId());
      return deny(
          request,
          "no-territory",
          "territory " + request.getTerId() + " does not exist or is blocked");
    }
    return true;
  }

  private static boolean deny(ConfigProxyRequestDto request, String code, String message) {
    request.setDenial(new ConfigProxyRequestDto.Denial(code, message));
    return false;
  }

  /** Sets a refusal, answered as a 400, and the same reason as the denial. */
  private static boolean refuse(ConfigProxyRequestDto request, String reason) {
    request.setRefusal(reason);
    return deny(request, "refused", reason);
  }

  private boolean validate(
      ConfigProxyRequestDto request, String userName, Service service, List<Role> userRoles) {
    if (userRoles.isEmpty()) {
      log.warn(
          "Access denied: User {} has no role of application {} in territory {} - serviceId={}",
          userName,
          request.getAppId(),
          request.getTerId(),
          request.getTypeId());
      return deny(request, "no-role", "no role of the application in this territory");
    }

    var accessibleCartographies =
        cartographyRepository.findByRolesAndTerritory(userRoles, request.getTerId());

    var serviceCartographies =
        accessibleCartographies.stream()
            .filter(CartographyBlockPolicy::isNotDirectlyBlocked)
            .filter(
                cartography ->
                    cartography.getService() != null
                        && cartography.getService().getId().equals(service.getId()))
            .toList();

    if (serviceCartographies.isEmpty()) {
      log.warn(
          "Access denied: User {} has no cartography permissions for service {} in territory {}",
          userName,
          request.getTypeId(),
          request.getTerId());
      return deny(
          request, "no-layer-grant", "no role reaches a layer of this service in this territory");
    }

    OgcRequestNames.View names =
        OgcRequestNames.parse(request.getParameters(), request.getRequestBody());
    boolean hasBody = request.getRequestBody() != null && !request.getRequestBody().isBlank();
    if (hasBody
        && (!"WFS".equalsIgnoreCase(service.getType())
            || names.operation() == OgcRequestNames.Operation.GET_CAPABILITIES)) {
      // No SITMUN client sends a WMS or WMTS body, and a WMS body can carry an SLD for layers the
      // user is not granted.
      log.warn(
          "Access denied: user {} service {} sent a body to a {} {}",
          userName,
          request.getTypeId(),
          service.getType(),
          names.operation());
      return deny(request, "body", "a request body is not accepted for this request");
    }
    if (names.operation() == OgcRequestNames.Operation.TRANSACTION
        && SecurityConstants.isPublicPrincipal(userName)) {
      // A Transaction is a write, so never from a public user.
      log.warn(
          "Access denied: public user sent a WFS Transaction to service {}", request.getTypeId());
      return deny(request, "public-write", "a public user cannot send a Transaction");
    }
    if (names.operation() == OgcRequestNames.Operation.TRANSACTION) {
      String refused = transactionRefusal(service, request);
      if (refused != null) {
        log.warn(
            "Access denied: user {} service {} cartography {} Transaction: {}",
            userName,
            request.getTypeId(),
            request.getCartographyId(),
            refused);
        if (!Boolean.TRUE.equals(service.getAllowTransaction())) {
          return refuse(request, refused);
        }
        return deny(request, "transaction", refused);
      }
    } else if (hasBody && !acceptsBody(service.getAcceptPost(), userName)) {
      // OFF refuses every body, AUTHENTICATED a public one.
      log.warn(
          "Access denied: user {} service {} sent a body; Accept POST is {}",
          userName,
          request.getTypeId(),
          service.getAcceptPost());
      return refuse(request, "this service does not accept a request body");
    }
    if (hasBody && ParameterValues.layerFunction(request.getRequestBody())) {
      log.warn(
          "Refused: user {} service {} body calls a function that reads outside the grant",
          userName,
          request.getTypeId());
      return refuse(request, "the request body calls a function that reads outside the grant");
    }
    if (hasBody
        && (request.getRequestBody().contains("#{")
            || ParameterValues.xml(request.getRequestBody())
                .map(document -> ParameterValues.holdsVariable(document.getDocumentElement()))
                .orElse(false))) {
      // Only the platform writes #{…}, so a list term in the body is the row's own (decision 51).
      // Read as parsed too: a rewritten body turns &#35;{…} into #{…}.
      log.warn("Refused: user {} service {} body holds #{{…}}", userName, request.getTypeId());
      return refuse(request, "the request body holds #{…}, which only the platform writes");
    }
    // Field rules read the client's own body; a layer filter written in below is the admin's.
    String clientBody = request.getRequestBody();
    List<String> bodyFilters = List.of();
    boolean bodyNarrowed = false;
    if (hasBody && BODY_FILTERED.contains(names.operation())) {
      // GeoServer 2.27.2 reads only the body of an XML POST and drops the URL filter the
      // platform adds (run in Docker), so the body has to carry the layer filter itself.
      List<FilterRow> rows =
          filterRows(
              service, request.getCartographyId(), RuleOperation.valueOf(names.operation().name()));
      if (!rows.isEmpty()) {
        String refused = bodyFilterRefusal(rows);
        bodyFilters =
            rows.stream().filter(row -> "FILTER".equals(row.name())).map(FilterRow::value).toList();
        OgcBodyFilter.Result narrowed =
            refused == null
                ? OgcBodyFilter.narrow(request.getRequestBody(), bodyFilters)
                : OgcBodyFilter.Result.refused(refused);
        if (narrowed.refusal() != null) {
          log.warn(
              "Refused: user {} service {} cartography {} body beside a filter row: {}",
              userName,
              request.getTypeId(),
              request.getCartographyId(),
              narrowed.refusal());
          return refuse(request, narrowed.refusal());
        }
        request.setRequestBody(narrowed.body());
        bodyNarrowed = true;
      }
    }
    OgcRequestNames.View checked = bodyNarrowed ? names.withBodyNarrowed() : names;
    if (!OgcRequestPolicy.allows(service.getType(), names)) {
      log.warn(
          "Access denied: user {} service {} cartography {} request outside the OGC policy",
          userName,
          request.getTypeId(),
          request.getCartographyId());
      return deny(request, "ogc-policy", "the request is outside the OGC request policy");
    }
    if (!names.namespacesDeclared(declaredNamespaces(service))) {
      log.warn(
          "Access denied: user {} service {} body binds a type prefix the service does not declare"
              + " in NAMESPACES",
          userName,
          request.getTypeId());
      return deny(request, "namespaces", "a type prefix is not declared in NAMESPACES");
    }
    Set<String> serviceFilterKeys =
        service.getParameters() == null
            ? Set.of()
            : OgcRequestNames.filterKeys(
                service.getParameters().stream().map(ServiceParameter::getName).toList());
    if (checked.filterEscapes(serviceFilterKeys)) {
      log.warn(
          "Access denied: user {} service {} client filter beside a published filter",
          userName,
          request.getTypeId());
      return deny(
          request,
          "filter-row-escape",
          "the service publishes a "
              + String.join(", ", serviceFilterKeys)
              + " row, so a client filter is refused");
    }
    Set<Integer> writable =
        names.operation() == OgcRequestNames.Operation.TRANSACTION
            ? cartographyRepository.findReadWriteIdsByRolesAndTerritory(
                userRoles, request.getTerId())
            : Set.of();
    boolean fieldRulesApply = request.getCartographyId() == null;
    Optional<String> typePrefix = typePrefix(service);
    List<CartographyGrant> grants =
        serviceCartographies.stream()
            .map(cartography -> grant(cartography, typePrefix, writable, fieldRulesApply))
            .toList();
    boolean typesAllowed =
        request.getCartographyId() == null
            ? OgcLayerAccess.allowService(checked, grants)
            : allowCartography(request.getCartographyId(), grants, checked);
    boolean fieldsAllowed =
        typesAllowed
            && (request.getCartographyId() == null
                || allowFields(request, clientBody, bodyFilters, names, serviceCartographies));
    if (!fieldsAllowed) {
      log.warn(
          "Access denied: user {} service {} cartography {} operation {}",
          userName,
          request.getTypeId(),
          request.getCartographyId(),
          names.operation());
      return typesAllowed
          ? deny(
              request,
              "field-settings",
              "the request reads a field the layer's field settings do not show")
          : deny(
              request,
              "type-name",
              "the request names a feature type or layer outside those the roles reach");
    }

    Optional<String> fieldRefusal =
        serviceCartographies.stream()
            .filter(cartography -> Objects.equals(cartography.getId(), request.getCartographyId()))
            .filter(ServiceResourceAccessValidator::hasFieldRules)
            .findFirst()
            .flatMap(
                cartography ->
                    FieldRuleKeys.refusal(
                        request.getParameters(),
                        service.getType(),
                        names.operation(),
                        styleNames(cartography)));
    if (fieldRefusal.isPresent()) {
      log.warn(
          "Refused: user {} service {} cartography {}: {}",
          userName,
          request.getTypeId(),
          request.getCartographyId(),
          fieldRefusal.get());
      return refuse(request, fieldRefusal.get());
    }

    Set<String> granted = new LinkedHashSet<>();
    grants.stream()
        .filter(
            grant ->
                request.getCartographyId() == null
                    || Objects.equals(grant.id(), request.getCartographyId()))
        .forEach(grant -> granted.addAll(grant.typeNames()));
    ParameterResolver.Outcome outcome =
        OgcParameterResolution.resolve(
            service,
            request.getCartographyId() == null
                ? List.of()
                : cartographyServiceParameterRepository.findByCartography_Id(
                    request.getCartographyId()),
            request.getParameters(),
            names,
            hasBody,
            granted);
    if (outcome instanceof ParameterResolver.Outcome.Refuse refuse) {
      log.warn(
          "Refused: user {} service {} cartography {}: {}",
          userName,
          request.getTypeId(),
          request.getCartographyId(),
          refuse.reason());
      return refuse(request, refuse.reason());
    }
    request.setUpstreamParameters(((ParameterResolver.Outcome.Forward) outcome).upstream());
    log.debug("Service access validation passed for user: {}", userName);
    return true;
  }

  private boolean allowCartography(
      Integer cartographyId, List<CartographyGrant> grants, OgcRequestNames.View names) {
    return grants.stream()
        .filter(grant -> Objects.equals(grant.id(), cartographyId))
        .findFirst()
        .map(grant -> OgcLayerAccess.allowCartography(names, grant))
        .orElse(false);
  }

  /**
   * A Transaction must keep the layer's field settings ({@link TransactionFieldPolicy}); a read may
   * name only readable fields ({@link FieldReads}).
   */
  /**
   * Whether the client's body and keys keep to the layer's field rules. A Transaction is rewritten
   * here: the values the rules drop are removed from the client's body, then the layer filter is
   * written in, since an edit by id may not carry a filter of its own.
   */
  private boolean allowFields(
      ConfigProxyRequestDto request,
      String clientBody,
      List<String> bodyFilters,
      OgcRequestNames.View names,
      List<Cartography> cartographies) {
    OgcRequestNames.Operation operation = names.operation();
    Optional<Cartography> layer =
        cartographies.stream()
            .filter(cartography -> Objects.equals(cartography.getId(), request.getCartographyId()))
            .findFirst();
    if (layer.isEmpty()) {
      return false;
    }
    if (operation == OgcRequestNames.Operation.TRANSACTION) {
      Optional<String> body =
          transactionFieldPolicy
              .apply(layer.get(), clientBody)
              .map(
                  kept ->
                      bodyFilters.isEmpty()
                          ? kept
                          : OgcBodyFilter.narrow(kept, bodyFilters).body());
      body.ifPresent(request::setRequestBody);
      return body.isPresent();
    }
    return transactionFieldPolicy
        .readable(layer.get(), FieldReads.needsSchema(operation))
        .map(
            readable ->
                !(readable.isEmpty() && OgcLayerAccess.readsFields(operation))
                    && FieldReads.allowed(
                        operation, request.getParameters(), clientBody, Set.copyOf(readable)))
        .orElse(true);
  }

  private CartographyGrant grant(
      Cartography cartography,
      Optional<String> typePrefix,
      Set<Integer> writable,
      boolean fieldRulesApply) {
    Set<String> layers = new LinkedHashSet<>();
    if (cartography.getLayers() != null) {
      cartography.getLayers().stream()
          .filter(Objects::nonNull)
          .map(String::trim)
          .filter(layer -> !layer.isEmpty())
          .forEach(layers::add);
    }
    Integer id = cartography.getId();
    boolean hasParameters =
        id != null && cartographyServiceParameterRepository.existsByCartography_Id(id);
    Set<String> publishedFilterKeys =
        id == null
            ? Set.of()
            : OgcRequestNames.filterKeys(
                cartographyServiceParameterRepository.findByCartography_Id(id).stream()
                    .map(CartographyServiceParameter::getName)
                    .toList());
    Set<String> typeNames = new LinkedHashSet<>(layers);
    typePrefix.ifPresent(
        prefix ->
            layers.stream()
                .filter(layer -> !layer.contains(":"))
                .forEach(layer -> typeNames.add(prefix + ":" + layer)));
    return new CartographyGrant(
        id,
        layers,
        typeNames,
        hasParameters,
        publishedFilterKeys,
        id != null && writable.contains(id),
        fieldRulesApply && hasFieldRules(cartography));
  }

  private static boolean hasFieldRules(Cartography cartography) {
    return cartography.getParameters() != null
        && cartography.getParameters().stream()
            .anyMatch(row -> FieldRuleKeys.INFO.equals(row.getType()));
  }

  private static Set<String> styleNames(Cartography cartography) {
    return cartography.getStyles() == null
        ? Set.of()
        : cartography.getStyles().stream()
            .map(CartographyStyle::getName)
            .filter(Objects::nonNull)
            .map(String::strip)
            .collect(Collectors.toSet());
  }

  /**
   * The prefix a WFS client writes for a layer named without one (#593: MapServer's {@code ms}):
   * the service's only declared NAMESPACES prefix. With none or several, any prefix may name
   * another workspace's type, so a layer named without a prefix matches only as written.
   */
  private static Optional<String> typePrefix(Service service) {
    Map<String, String> declared = declaredNamespaces(service);
    return declared.size() == 1 ? declared.keySet().stream().findFirst() : Optional.empty();
  }

  /** The prefix bindings of the service's active NAMESPACES rows. */
  private static Map<String, String> declaredNamespaces(Service service) {
    Map<String, String> declared = new HashMap<>();
    if (service.getParameters() != null) {
      service.getParameters().stream()
          .filter(row -> row.getUse() != null && "NAMESPACES".equalsIgnoreCase(row.getName()))
          .forEach(row -> declared.putAll(OgcRequestNames.namespaces(row.getValue())));
    }
    return declared;
  }

  private static boolean acceptsBody(AcceptPost acceptPost, String userName) {
    return switch (acceptPost == null ? AcceptPost.OFF : acceptPost) {
      case OFF -> false;
      case AUTHENTICATED -> !SecurityConstants.isPublicPrincipal(userName);
      case EVERYONE -> true;
    };
  }

  /**
   * Why a Transaction is refused, or null when it may pass to the layer checks: the service allows
   * it and it names one layer. The layer check then needs a read/write permission on that layer. A
   * NARROW FILTER row is written into the body afterwards, which refuses Insert and Replace. A
   * public user is refused before this.
   */
  private static String transactionRefusal(Service service, ConfigProxyRequestDto request) {
    if (!Boolean.TRUE.equals(service.getAllowTransaction())) {
      return "this service does not allow a Transaction";
    }
    Integer cartographyId = request.getCartographyId();
    if (cartographyId == null) {
      return "a Transaction names one layer";
    }
    return null;
  }

  private static final Set<OgcRequestNames.Operation> BODY_FILTERED =
      EnumSet.of(
          OgcRequestNames.Operation.GET_FEATURE,
          OgcRequestNames.Operation.GET_PROPERTY_VALUE,
          OgcRequestNames.Operation.TRANSACTION);

  private record FilterRow(String name, Control rule, String value) {
    boolean narrows() {
      return "FILTER".equals(name) && rule == Control.NARROW;
    }
  }

  /**
   * The active filter-key rows on the service and on the layer that apply to {@code operation}: a
   * WMS row on a WFS service applies to no WFS operation.
   */
  private List<FilterRow> filterRows(
      Service service, Integer cartographyId, RuleOperation operation) {
    Stream<FilterRow> serviceRows =
        service.getParameters() == null
            ? Stream.empty()
            : service.getParameters().stream()
                .filter(
                    row ->
                        row.getUse() != null
                            && StoredRows.operations(service.getType(), row.getType())
                                .contains(operation))
                .map(row -> new FilterRow(key(row.getName()), row.getRule(), row.getValue()));
    Stream<FilterRow> layerRows =
        cartographyId == null
            ? Stream.empty()
            : cartographyServiceParameterRepository.findByCartography_Id(cartographyId).stream()
                .filter(
                    row ->
                        row.getUse() != null
                            && StoredRows.operations(service.getType(), row.getType())
                                .contains(operation))
                .map(row -> new FilterRow(key(row.getName()), row.getRule(), row.getValue()));
    return Stream.concat(serviceRows, layerRows)
        .filter(row -> OgcRequestNames.FILTER_KEYS.contains(row.name()))
        .toList();
  }

  /**
   * A body keeps the filter only as NARROW FILTER rows (FES), which are joined to the body's own
   * filters. A FIXED FILTER row is sent as stored and is never joined, so it refuses a body, and
   * the backend does not translate CQL (decision 47).
   */
  private static String bodyFilterRefusal(List<FilterRow> rows) {
    if (rows.stream().anyMatch(row -> "FILTER".equals(row.name()) && row.rule() == Control.FIXED)) {
      return "a request body is refused beside a FIXED FILTER row";
    }
    if (rows.stream().noneMatch(FilterRow::narrows)) {
      return "a request body needs the layer filter as a NARROW FILTER row";
    }
    if (!rows.stream().allMatch(FilterRow::narrows)) {
      return "a request body cannot keep a filter row that is not NARROW";
    }
    return null;
  }

  private static String key(String name) {
    return name == null ? "" : name.trim().toUpperCase(Locale.ROOT);
  }
}
