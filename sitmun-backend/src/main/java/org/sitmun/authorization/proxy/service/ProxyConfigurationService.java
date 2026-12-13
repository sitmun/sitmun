package org.sitmun.authorization.proxy.service;

import static org.sitmun.authorization.proxy.decorators.QueryPaginationDecorator.SQL_LIMIT;
import static org.sitmun.authorization.proxy.decorators.QueryPaginationDecorator.SQL_OFFSET;
import static org.sitmun.domain.DomainConstants.Proxy.*;
import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.authorization.access.UserApplicationAccessPolicy;
import org.sitmun.authorization.proxy.decorators.HttpUserParametrizationDecorator;
import org.sitmun.authorization.proxy.decorators.QueryPaginationDecorator;
import org.sitmun.authorization.proxy.decorators.SqlUserParametrizationDecorator;
import org.sitmun.authorization.proxy.dto.ConfigProxyDto;
import org.sitmun.authorization.proxy.dto.ConfigProxyRequestDto;
import org.sitmun.authorization.proxy.dto.HttpPayloadDto;
import org.sitmun.authorization.proxy.dto.HttpSecurityDto;
import org.sitmun.authorization.proxy.dto.PayloadDto;
import org.sitmun.authorization.proxy.exception.BadRequestException;
import org.sitmun.authorization.proxy.ogc.FieldReads;
import org.sitmun.authorization.proxy.ogc.OgcLayerAccess;
import org.sitmun.authorization.proxy.ogc.OgcRequestNames;
import org.sitmun.authorization.proxy.ogc.TransactionFieldPolicy;
import org.sitmun.authorization.proxy.parameter.FilterList;
import org.sitmun.authorization.proxy.parameter.VendorPairs;
import org.sitmun.authorization.proxy.protocols.jdbc.JdbcPayloadDto;
import org.sitmun.authorization.proxy.protocols.wms.WmsPayloadDto;
import org.sitmun.authorization.proxy.sql.BoundSql;
import org.sitmun.authorization.proxy.sql.SqlTaskBinder;
import org.sitmun.authorization.proxy.validator.ResourceAccessValidator;
import org.sitmun.domain.DomainConstants;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.database.DatabaseConnection;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.task.MoreInfoTaskResolver;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.task.parameter.TaskParameter;
import org.sitmun.domain.task.parameter.TaskParameterProcessor;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.user.UserRepository;
import org.sitmun.infrastructure.variables.SystemVariableResolver;
import org.sitmun.proxy.contract.JdbcBindings;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.util.StringUtils;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@Slf4j
@org.springframework.stereotype.Service
public class ProxyConfigurationService {

  /** OpenAPI 3.x {@code SecurityScheme.type} for username/password HTTP authentication. */
  private static final String SECURITY_SCHEME_TYPE_HTTP = "http";

  /** OpenAPI 3.x {@code SecurityScheme.type} for API key authentication. */
  private static final String SECURITY_SCHEME_TYPE_API_KEY = "apiKey";

  /**
   * OpenAPI 3.x {@code SecurityScheme.scheme} for HTTP Basic (IANA, lowercase per spec examples).
   */
  private static final String OPENAPI_SECURITY_SCHEME_HTTP_BASIC = "basic";

  private final ServiceRepository serviceRepository;

  private final TaskRepository taskRepository;

  private final UserRepository userRepository;

  private final TerritoryRepository territoryRepository;

  private final ApplicationRepository applicationRepository;

  private final SqlUserParametrizationDecorator sqlUserParametrizationDecorator;

  private final HttpUserParametrizationDecorator httpUserParametrizationDecorator;

  private final QueryPaginationDecorator queryPaginationDecorator;

  private final List<ResourceAccessValidator> accessValidators;

  private final SystemVariableResolver systemVariableResolver;

  private final MoreInfoTaskResolver moreInfoTaskResolver;

  private final TaskParameterProcessor taskParameterProcessor;

  private final UserApplicationAccessPolicy userApplicationAccessPolicy;

  private final CartographyRepository cartographyRepository;

  private final CartographyServiceParameterRepository cartographyServiceParameterRepository;

  private final SqlTaskBinder sqlTaskBinder;

  private final TransactionFieldPolicy transactionFieldPolicy;

  @Value("${sitmun.proxy-middleware.config-response-validity-in-seconds:3600}")
  private int responseValidityTime;

  @Value("${sitmun.jdbc.max-rows:1000}")
  private int jdbcMaxRows = JdbcBindings.DEFAULT_MAX_ROWS;

  @Value("${sitmun.jdbc.query-timeout-seconds:60}")
  private int jdbcQueryTimeoutSeconds = JdbcBindings.DEFAULT_TIMEOUT_SECONDS;

  public ProxyConfigurationService(
      ServiceRepository serviceRepository,
      TaskRepository taskRepository,
      UserRepository userRepository,
      TerritoryRepository territoryRepository,
      ApplicationRepository applicationRepository,
      SqlUserParametrizationDecorator sqlUserParametrizationDecorator,
      HttpUserParametrizationDecorator httpUserParametrizationDecorator,
      QueryPaginationDecorator queryPaginationDecorator,
      List<ResourceAccessValidator> accessValidators,
      SystemVariableResolver systemVariableResolver,
      MoreInfoTaskResolver moreInfoTaskResolver,
      TaskParameterProcessor taskParameterProcessor,
      UserApplicationAccessPolicy userApplicationAccessPolicy,
      CartographyRepository cartographyRepository,
      CartographyServiceParameterRepository cartographyServiceParameterRepository,
      TransactionFieldPolicy transactionFieldPolicy) {
    this.serviceRepository = serviceRepository;
    this.taskRepository = taskRepository;
    this.userRepository = userRepository;
    this.territoryRepository = territoryRepository;
    this.applicationRepository = applicationRepository;
    this.sqlUserParametrizationDecorator = sqlUserParametrizationDecorator;
    this.httpUserParametrizationDecorator = httpUserParametrizationDecorator;
    this.queryPaginationDecorator = queryPaginationDecorator;
    this.accessValidators = accessValidators;
    this.systemVariableResolver = systemVariableResolver;
    this.moreInfoTaskResolver = moreInfoTaskResolver;
    this.taskParameterProcessor = taskParameterProcessor;
    this.userApplicationAccessPolicy = userApplicationAccessPolicy;
    this.cartographyRepository = cartographyRepository;
    this.cartographyServiceParameterRepository = cartographyServiceParameterRepository;
    this.sqlTaskBinder = new SqlTaskBinder(systemVariableResolver);
    this.transactionFieldPolicy = transactionFieldPolicy;
  }

  private WmsPayloadDto getOgcWmsConfiguration(
      Service service,
      ConfigProxyRequestDto configProxyRequestDto,
      RequestCoordinates coordinates) {

    if (service == null) {
      return null;
    }

    HttpSecurityDto security = null;
    if (Boolean.TRUE.equals(service.getPasswordSet())) {
      security =
          HttpSecurityDto.builder()
              .type(SECURITY_SCHEME_TYPE_HTTP)
              .scheme(OPENAPI_SECURITY_SCHEME_HTTP_BASIC)
              .username(service.getUser())
              .password(service.getPassword())
              .build();
    }

    // Built from the rules alone (ServiceResourceAccessValidator); a client key reaches upstream
    // only as the resolver passed it. #{...} is refused in client values, so any left comes from
    // an admin's FIXED value.
    Map<String, String> upstream = configProxyRequestDto.getUpstreamParameters();
    if (upstream == null) {
      throw new BadRequestException("The request was not validated");
    }
    final Map<String, String> parameters = new LinkedHashMap<>();
    boolean listExpanded = false;
    for (Map.Entry<String, String> entry : upstream.entrySet()) {
      String expanded = expandLists(entry.getValue(), coordinates);
      listExpanded |= !Objects.equals(expanded, entry.getValue());
      parameters.put(
          entry.getKey(),
          VendorPairs.holdsPairs(entry.getKey())
              ? systemVariableResolver.resolve(expanded, coordinates, VendorPairs::escape)
              : systemVariableResolver.resolve(expanded, coordinates));
    }
    configProxyRequestDto.replaceParameters(parameters);
    if (listExpanded && !configProxyRequestDto.isForm() && queryLength(parameters) > GET_LIMIT) {
      // GeoServer 2.27.2 in Docker answered 400 to a GET past about 8 KB: a long list goes as a
      // form POST, where the service takes one (decision 51).
      if (!Boolean.TRUE.equals(service.getFormPostUpstream())) {
        throw new BadRequestException(
            "The list filter is too long for a GET: turn on Send form requests as POST for the"
                + " service");
      }
      configProxyRequestDto.setForm(true);
    }
    OgcRequestNames.Operation operation =
        OgcRequestNames.parse(parameters, configProxyRequestDto.getRequestBody()).operation();
    Optional<List<String>> readable = readableFields(service, configProxyRequestDto, operation);
    readable
        .flatMap(
            fields ->
                FieldReads.propertyName(
                    operation, parameters, configProxyRequestDto.getRequestBody(), fields))
        .ifPresent(value -> ParameterMaps.put(parameters, "PROPERTYNAME", value));

    final String resolvedUrl = systemVariableResolver.resolve(service.getServiceURL(), coordinates);
    WmsPayloadDto ogcPayload =
        WmsPayloadDto.builder()
            .uri(resolvedUrl)
            .method(configProxyRequestDto.getMethod())
            .parameters(parameters)
            .body(
                expandLists(
                    readable
                        .filter(fields -> operation == OgcRequestNames.Operation.GET_FEATURE)
                        .map(
                            fields ->
                                FieldReads.project(configProxyRequestDto.getRequestBody(), fields))
                        .orElseGet(configProxyRequestDto::getRequestBody),
                    coordinates))
            .security(security)
            .build();
    if (ogcPayload.getBody() != null) {
      ogcPayload.setContentType("application/xml");
    }
    if (configProxyRequestDto.isForm()) {
      // The body is written in applyDecorators, once the upstream keys are final.
      ogcPayload.setMethod(Boolean.TRUE.equals(service.getFormPostUpstream()) ? "POST" : "GET");
    }
    if (operation == OgcRequestNames.Operation.GET_FEATURE_INFO) {
      readable.ifPresent(ogcPayload::setFields);
    }
    if (operation == OgcRequestNames.Operation.DESCRIBE_FEATURE_TYPE) {
      describableFields(service, configProxyRequestDto).ifPresent(ogcPayload::setSchemaFields);
    }
    log.debug(
        "OGC/WMS proxy payload: uri={} method={} security={}",
        resolvedUrl,
        configProxyRequestDto.getMethod(),
        security == null ? "none" : security.describeForLog());
    return ogcPayload;
  }

  /** A Transaction body without the values the layer's field settings drop; validated already. */
  /**
   * The readable fields of the requested cartography for a read of field values; see {@link
   * FieldReads}.
   */
  private Optional<List<String>> readableFields(
      Service service, ConfigProxyRequestDto request, OgcRequestNames.Operation operation) {
    if (request.getCartographyId() == null || !OgcLayerAccess.readsFields(operation)) {
      return Optional.empty();
    }
    return cartographyRepository
        .findById(request.getCartographyId())
        .filter(
            cartography ->
                cartography.getService() != null
                    && service.getId().equals(cartography.getService().getId()))
        .flatMap(
            cartography ->
                transactionFieldPolicy.readable(cartography, FieldReads.needsSchema(operation)));
  }

  /** The fields a DescribeFeatureType of the requested cartography may list. */
  private Optional<List<String>> describableFields(Service service, ConfigProxyRequestDto request) {
    if (request.getCartographyId() == null) {
      return Optional.empty();
    }
    return cartographyRepository
        .findById(request.getCartographyId())
        .filter(
            cartography ->
                cartography.getService() != null
                    && service.getId().equals(cartography.getService().getId()))
        .flatMap(transactionFieldPolicy::describable);
  }

  /** The checked keys as a form body: never the client's bytes. */
  private static String formBody(Map<String, String> parameters) {
    return parameters.entrySet().stream()
        .map(
            entry ->
                URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8)
                    + "="
                    + URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8))
        .collect(Collectors.joining("&"));
  }

  private static String getSqlByTask(Task task) {
    String sql = "";
    Map<String, Object> taskParams = task.getProperties();
    if (taskParams != null && taskParams.containsKey(PROPERTY_COMMAND)) {
      sql = (String) taskParams.get(PROPERTY_COMMAND);
    }

    if (!StringUtils.hasText(sql)) {
      throw new BadRequestException("Bad request");
    }
    return sql;
  }

  /** Query length past which an expanded list goes upstream as a form POST. */
  static final int GET_LIMIT = 6000;

  private static int queryLength(Map<String, String> parameters) {
    return parameters.entrySet().stream()
        .mapToInt(
            e ->
                java.net.URLEncoder.encode(e.getKey(), java.nio.charset.StandardCharsets.UTF_8)
                        .length()
                    + java.net.URLEncoder.encode(
                            Objects.toString(e.getValue(), ""),
                            java.nio.charset.StandardCharsets.UTF_8)
                        .length()
                    + 2)
        .sum();
  }

  /** A NARROW FILTER row's list term written per item for this request (decision 51). */
  private String expandLists(String value, RequestCoordinates coordinates) {
    FilterList.Expanded expanded =
        FilterList.expand(
            value,
            systemVariableResolver.getListSeparators(),
            name -> Objects.toString(systemVariableResolver.resolveValue(name, coordinates), ""));
    if (expanded.refusal() != null) {
      throw new BadRequestException(expanded.refusal());
    }
    return expanded.xml();
  }

  private JdbcPayloadDto getDatasourceConfiguration(Task task, RequestCoordinates coordinates) {
    DatabaseConnection databaseConnection = task.getConnection();
    String sql = getSqlByTask(task);

    if (databaseConnection == null) {
      return null;
    }
    log.debug("JDBC proxy payload built (connection URL, credentials, and SQL omitted from logs)");
    return JdbcPayloadDto.builder()
        .uri(databaseConnection.getUrl())
        .user(databaseConnection.getUser())
        .password(databaseConnection.getPassword())
        .driver(databaseConnection.getDriver())
        .sql(sql)
        .maxRows(jdbcMaxRows)
        .timeoutSeconds(jdbcQueryTimeoutSeconds)
        .build();
  }

  private WmsPayloadDto getHttpApiConfiguration(Task task, RequestCoordinates coordinates) {
    final Map<String, Object> taskProps = task.getProperties();

    if (taskProps == null) {
      return null;
    }

    String url = (String) taskProps.get(PROPERTY_COMMAND);

    if (!StringUtils.hasText(url)) {
      return null;
    }

    // Resolve system variables (#{}) in URL before sending to proxy
    url = systemVariableResolver.resolve(url, coordinates);

    // HTTP payload parameters contain only strict backend defaults (locked + provided)
    // so logging at construction time shows only what the backend controls.
    // Full effectiveParameters (including client values) are overlaid later in applyDecorators.
    List<TaskParameter> parameters = taskParameterProcessor.parse(task);
    Map<String, String> backendOnlyParameters =
        taskParameterProcessor.buildEffectiveParameters(parameters, null, coordinates);
    Map<String, String> filteredBackendOnly = new LinkedHashMap<>();
    for (TaskParameter param : parameters) {
      if (taskParameterProcessor.classify(param).isBackendOnly()) {
        String value = backendOnlyParameters.get(param.name());
        if (value != null) {
          filteredBackendOnly.put(param.name(), value);
        }
      }
    }

    final String body = (String) taskProps.getOrDefault(PROPERTY_BODY, null);
    final HttpSecurityDto security = buildHttpSecurity(taskProps);

    // API method is hardcoded to GET as per current proxy middleware implementation.
    // The actual HTTP method (GET/POST) is determined by the client's original request in the
    // middleware.
    // This value is used for HTTP-based payloads but may need to be parameterized in future
    // versions
    // if backend-level method switching is required.
    WmsPayloadDto httpApiPayload =
        WmsPayloadDto.builder()
            .uri(url)
            .method("GET")
            .parameters(filteredBackendOnly)
            .body(body)
            .security(security)
            .build();
    log.debug(
        "HTTP API proxy payload: uri={} security={}",
        url,
        security == null ? "none" : security.describeForLog());
    return httpApiPayload;
  }

  /**
   * Validates whether the user may obtain proxy configuration for the requested resource.
   *
   * <p>Denies a blank username, a blocked account (including the built-in {@code public} user), and
   * the public principal on a private application. Then delegates to the resource validator for the
   * request type. An unknown type is denied.
   */
  public boolean validateUserAccess(ConfigProxyRequestDto configProxyRequestDto, String userName) {
    if (userName == null || userName.isBlank()) {
      log.warn("Username is null or blank, denying access");
      return false;
    }

    if (userApplicationAccessPolicy.isBlockedAccount(userName)) {
      return false;
    }
    if (userApplicationAccessPolicy.isPrivateAppDeniedForPublic(
        userName, configProxyRequestDto.getAppId())) {
      return false;
    }
    if (userApplicationAccessPolicy.isInMaintenance(configProxyRequestDto.getAppId())) {
      return false;
    }

    String resourceType = configProxyRequestDto.getType();
    log.debug(
        "Validating user access: user={}, type={}, typeId={}, appId={}, terId={}",
        userName,
        resourceType,
        configProxyRequestDto.getTypeId(),
        configProxyRequestDto.getAppId(),
        configProxyRequestDto.getTerId());

    return accessValidators.stream()
        .filter(validator -> validator.supports(resourceType))
        .findFirst()
        .map(validator -> validator.validate(configProxyRequestDto, userName))
        .orElseGet(
            () -> {
              // Deny by default for unknown resource types
              log.warn("No validator found for resource type: {}, denying access", resourceType);
              return false;
            });
  }

  public RequestCoordinates getRequestCoordinates(
      ConfigProxyRequestDto configProxyRequestDto, String username) {
    var response = new RequestCoordinates();
    // Fetch context entities for system variable resolution
    response.user = userRepository.findByUsername(username).orElse(null);
    response.territory =
        territoryRepository.findById(configProxyRequestDto.getTerId()).orElse(null);
    response.application =
        applicationRepository.findById(configProxyRequestDto.getAppId()).orElse(null);
    return response;
  }

  public ConfigProxyDto getConfiguration(
      ConfigProxyRequestDto configProxyRequestDto,
      long expirationTimeToken,
      RequestCoordinates coordinates) {
    log.info(
        "Fetching configuration for service type {} with id {}",
        configProxyRequestDto.getType(),
        configProxyRequestDto.getTypeId());

    Objects.requireNonNull(coordinates, "coordinates");

    AtomicReference<PayloadDto> payload = new AtomicReference<>(null);
    AtomicReference<String> configType = new AtomicReference<>("");
    if (TYPE_SQL.equalsIgnoreCase(configProxyRequestDto.getType())) {
      taskRepository
          .findById(configProxyRequestDto.getTypeId())
          .ifPresent(
              task -> {
                payload.set(
                    getDatasourceConfiguration(
                        moreInfoTaskResolver.resolveOrSelf(task), coordinates));
                configType.set(TYPE_SQL);
              });
    } else if (TYPE_API.equalsIgnoreCase(configProxyRequestDto.getType())) {
      taskRepository
          .findById(configProxyRequestDto.getTypeId())
          .ifPresent(
              task -> {
                payload.set(
                    getHttpApiConfiguration(moreInfoTaskResolver.resolveOrSelf(task), coordinates));
                configType.set(TYPE_API);
              });
    } else {
      log.info(
          "Searching service type {} with id {}",
          configProxyRequestDto.getType(),
          configProxyRequestDto.getTypeId());
      serviceRepository
          .findById(configProxyRequestDto.getTypeId())
          .ifPresent(
              service -> {
                payload.set(getOgcWmsConfiguration(service, configProxyRequestDto, coordinates));
                configType.set(service.getType());
              });
    }
    if (payload.get() != null) {
      long expirationTime =
          expirationTimeToken > 0
              ? expirationTimeToken / 1000
              : (new Date().getTime() / 1000) + responseValidityTime;
      log.debug(
          "Proxy configuration built: requestedType={} resultConfigType={} expSec={} summary={}",
          configProxyRequestDto.getType(),
          configType.get(),
          expirationTime,
          summarizePayloadForLog(payload.get()));
      return ConfigProxyDto.builder()
          .type(configType.get())
          .exp(expirationTime)
          .payload(payload.get())
          .build();
    }
    throw new BadRequestException(
        "Bad request for service type "
            + configProxyRequestDto.getType()
            + " with id "
            + configProxyRequestDto.getTypeId());
  }

  public void applyDecorators(
      ConfigProxyDto configProxyDto,
      ConfigProxyRequestDto configProxyRequestDto,
      RequestCoordinates coordinates) {
    Objects.requireNonNull(coordinates, "coordinates");

    PayloadDto payload = configProxyDto.getPayload();

    ClientRequestParameters clientParams =
        ClientRequestParameters.of(configProxyRequestDto.getParameters());

    log.debug(
        "applyDecorators: incomingRequestParameterCount={} payloadClass={}",
        clientParams.asMap().size(),
        payload.getClass().getSimpleName());

    // Security: reject any client-supplied parameter value containing #{...} patterns before
    // processing, to prevent injection of system variable expressions.
    clientParams.rejectSystemVariables(taskParameterProcessor);

    ClientRequestParameters.PaginationExtractionResult paginationResult =
        clientParams.takePagination();
    Pagination pagination = paginationResult.pagination();
    ClientRequestParameters paramsWithoutPagination = paginationResult.remainingParameters();

    boolean apiTask = TYPE_API.equalsIgnoreCase(configProxyRequestDto.getType());
    List<TaskParameter> declaredParameters =
        apiTask ? getTaskParametersForRequest(configProxyRequestDto, Map.of()) : List.of();
    Set<String> bodyKeys = bodyKeys(declaredParameters);
    if (apiTask) {
      paramsWithoutPagination =
          withJsonBody(
              paramsWithoutPagination,
              configProxyRequestDto.getRequestBody(),
              bodyKeys,
              declaredParameters);
    }

    configProxyRequestDto.replaceParameters(new LinkedHashMap<>(paramsWithoutPagination.asMap()));

    boolean task =
        TYPE_SQL.equalsIgnoreCase(configProxyRequestDto.getType())
            || TYPE_API.equalsIgnoreCase(configProxyRequestDto.getType());
    List<TaskParameter> taskParameters =
        getTaskParametersForRequest(configProxyRequestDto, paramsWithoutPagination.asMap());

    boolean sqlTask =
        TYPE_SQL.equalsIgnoreCase(configProxyRequestDto.getType())
            && payload instanceof JdbcPayloadDto;

    // A task refuses a client key it does not declare, even when it
    // declares none; a URL slot is a key like any other. Other requests reach here with the query
    // the parameter rules already built.
    ClientRequestParameters filteredClientParameters =
        task
            ? paramsWithoutPagination.filterToAllowed(taskParameters, taskParameterProcessor)
            : paramsWithoutPagination;

    if (sqlTask) {
      JdbcPayloadDto jdbc = (JdbcPayloadDto) payload;
      BoundSql bound =
          sqlTaskBinder.bind(
              jdbc.getSql(), taskParameters, filteredClientParameters.asMap(), coordinates);
      jdbc.setSql(bound.sql());
      jdbc.setParameters(bound.parameters());
      jdbc.setMaxRows(jdbcMaxRows);
      jdbc.setTimeoutSeconds(jdbcQueryTimeoutSeconds);
    }

    // Build effectiveParameters with priority: locked > provided > client > literal > empty
    EffectiveParameters effectiveParameters =
        buildEffectiveParametersTyped(
            taskParameters, filteredClientParameters.asMap(), coordinates);

    // For OGC/WMS/WMTS services, use filtered client parameters directly for expansion
    // For task requests, use effective parameters
    Map<String, String> parametersForExpansion =
        task ? effectiveParameters.asMap() : filteredClientParameters.asMap();

    if (!bodyKeys.isEmpty() && payload instanceof HttpPayloadDto http) {
      parametersForExpansion =
          sendBodyKeysAsJson(
              http, parametersForExpansion, bodyKeys, paramsWithoutPagination.asMap());
    }

    if (!parametersForExpansion.isEmpty()) {
      expandUserParameters(parametersForExpansion, payload);
    }

    addPagination(pagination.limit(), pagination.offset(), payload);

    if (configProxyRequestDto.isForm()
        && payload instanceof HttpPayloadDto http
        && "POST".equals(http.getMethod())) {
      http.setBody(formBody(http.getParameters()));
      http.setContentType(FORM_CONTENT_TYPE);
      http.setParameters(new LinkedHashMap<>());
    }
  }

  private static final String FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";

  /**
   * Builds effective parameters and wraps result in {@link EffectiveParameters}.
   *
   * @param taskParameters declared task parameters
   * @param filteredClientParameters client-supplied parameters after filtering
   * @param coordinates request coordinates
   * @return typed effective parameters
   */
  private EffectiveParameters buildEffectiveParametersTyped(
      List<TaskParameter> taskParameters,
      Map<String, String> filteredClientParameters,
      RequestCoordinates coordinates) {
    Map<String, String> effectiveMap =
        taskParameterProcessor.buildEffectiveParameters(
            taskParameters, filteredClientParameters, coordinates);
    // Wrap in LinkedHashMap to ensure stable iteration order
    return new EffectiveParameters(new LinkedHashMap<>(effectiveMap));
  }

  /**
   * Gets the parsed task parameters for the current request. Returns empty list for non-task
   * requests (OGC/WMS services).
   */
  /**
   * The parameters of the task that runs. A locator runs its query task, but the keys a client may
   * send are the locator's own request rows: each one the client sent joins the query task's
   * parameters for this request, and one it did not send is not sent upstream.
   */
  private List<TaskParameter> getTaskParametersForRequest(
      ConfigProxyRequestDto configProxyRequestDto, Map<String, String> clientParameters) {
    if (!TYPE_SQL.equalsIgnoreCase(configProxyRequestDto.getType())
        && !TYPE_API.equalsIgnoreCase(configProxyRequestDto.getType())) {
      return Collections.emptyList();
    }
    Task requested = taskRepository.findById(configProxyRequestDto.getTypeId()).orElse(null);
    if (requested == null) {
      return Collections.emptyList();
    }
    Task execution = moreInfoTaskResolver.resolveOrSelf(requested);
    List<TaskParameter> parameters = taskParameterProcessor.parse(execution);
    if (!DomainConstants.Tasks.isLocatorTask(requested) || execution == requested) {
      return parameters;
    }
    Set<String> locatorKeys = new HashSet<>();
    taskParameterProcessor
        .requestKeys(taskParameterProcessor.parse(requested))
        .forEach(parameter -> locatorKeys.add(parameter.name()));
    Set<String> declared = new HashSet<>();
    parameters.forEach(parameter -> declared.add(parameter.name()));
    List<TaskParameter> merged = new ArrayList<>(parameters);
    for (String key : clientParameters.keySet()) {
      if (!locatorKeys.contains(key)) {
        throw new BadRequestException("Undeclared parameter '" + key + "'");
      }
      if (declared.add(key)) {
        merged.add(new TaskParameter(key, null, null, null, false, false, null, null, Map.of()));
      }
    }
    return merged;
  }

  /** The names of the parameters an API task declares as {@code "type": "body"}. */
  private static Set<String> bodyKeys(List<TaskParameter> parameters) {
    Set<String> keys = new LinkedHashSet<>();
    parameters.stream()
        .filter(p -> p.type() != null && PARAM_TYPE_BODY.equalsIgnoreCase(p.type().trim()))
        .forEach(p -> keys.add(p.name()));
    return keys;
  }

  /**
   * Adds the keys of an API task's JSON body to the client's query keys, so both pass the same
   * checks. A body key belongs in the body and a query key in the query; a task that declares no
   * body key refuses a body.
   */
  private ClientRequestParameters withJsonBody(
      ClientRequestParameters query,
      String body,
      Set<String> bodyKeys,
      List<TaskParameter> declared) {
    query
        .asMap()
        .keySet()
        .forEach(
            key -> {
              if (bodyKeys.contains(key)) {
                throw new BadRequestException("'" + key + "' is a body parameter");
              }
            });
    if (body == null || body.isBlank()) {
      return query;
    }
    if (bodyKeys.isEmpty()) {
      throw new BadRequestException("this task does not accept a request body");
    }
    Map<String, String> sent = new LinkedHashMap<>();
    try {
      JsonNode root = JSON.readTree(body);
      if (root == null || !root.isObject()) {
        throw new BadRequestException(JSON_BODY_SHAPE);
      }
      for (Map.Entry<String, JsonNode> field : root.properties()) {
        if (!field.getValue().isString()) {
          throw new BadRequestException(JSON_BODY_SHAPE);
        }
        sent.put(field.getKey(), field.getValue().stringValue());
      }
    } catch (JacksonException ex) {
      throw new BadRequestException(JSON_BODY_SHAPE);
    }
    taskParameterProcessor.rejectClientSystemVariables(sent);
    for (String key : sent.keySet()) {
      if (!bodyKeys.contains(key) && declared.stream().anyMatch(p -> p.name().equals(key))) {
        throw new BadRequestException("'" + key + "' is not a body parameter");
      }
    }
    Map<String, String> merged = new LinkedHashMap<>(query.asMap());
    merged.putAll(sent);
    return ClientRequestParameters.of(merged);
  }

  private static final String JSON_BODY_SHAPE =
      "the request body must be a JSON object of text values";

  private static final ObjectMapper JSON = new ObjectMapper();

  /**
   * Moves the body keys out of the query and sends them upstream as a JSON POST. A key goes in the
   * body when it has a value or the client sent it. Returns the keys left for the query.
   */
  private static Map<String, String> sendBodyKeysAsJson(
      HttpPayloadDto payload,
      Map<String, String> effective,
      Set<String> bodyKeys,
      Map<String, String> client) {
    Map<String, String> query = new LinkedHashMap<>(effective);
    ObjectNode json = JSON.createObjectNode();
    for (String key : bodyKeys) {
      String value = query.remove(key);
      if (value != null && (!value.isEmpty() || client.containsKey(key))) {
        json.put(key, value);
      }
    }
    if (payload.getParameters() != null) {
      Map<String, String> backendQuery = new LinkedHashMap<>(payload.getParameters());
      backendQuery.keySet().removeAll(bodyKeys);
      payload.setParameters(backendQuery);
    }
    payload.setMethod("POST");
    payload.setBody(json.toString());
    payload.setContentType("application/json");
    return query;
  }

  /**
   * Reads LIMIT and OFFSET from the request map using case-insensitive key names, removes every
   * matching key, and returns {@code [limit, offset]}. When several keys match the same semantic
   * (e.g. {@code limit} and {@code LIMIT}), the last entry encountered in map iteration order wins.
   */
  private void expandUserParameters(Map<String, String> parameters, PayloadDto payload) {
    sqlUserParametrizationDecorator.apply(parameters, payload);
    httpUserParametrizationDecorator.apply(parameters, payload);
  }

  private void addPagination(Integer limit, Integer offset, PayloadDto payload) {
    Map<String, String> pagination = new HashMap<>();
    if (limit != null) {
      pagination.put(SQL_LIMIT, Integer.toString(limit));
    }
    if (offset != null) {
      pagination.put(SQL_OFFSET, Integer.toString(offset));
    }
    queryPaginationDecorator.apply(pagination, payload);
  }

  /**
   * Extracts string key-value pairs from a map object, filtering out non-string keys or values and
   * empty keys.
   *
   * @param mapObject the object to extract from (expected to be a Map)
   * @return a new map containing only valid string key-value pairs
   */
  private Map<String, String> extractStringMap(Object mapObject) {
    if (!(mapObject instanceof Map<?, ?> sourceMap)) {
      return new HashMap<>();
    }
    Map<String, String> result = new HashMap<>();
    for (var entry : sourceMap.entrySet()) {
      if (entry.getKey() instanceof String key
          && StringUtils.hasText(key)
          && entry.getValue() instanceof String value) {
        result.put(key, value);
      }
    }
    return result;
  }

  /**
   * Builds HTTP security DTO from task properties. Supports three authentication types with
   * precedence: HTTP Basic Auth > API Key Headers > API Key Query Params.
   *
   * @param taskProps the task properties map
   * @return HttpSecurityDto if authentication is configured, null otherwise
   */
  private HttpSecurityDto buildHttpSecurity(Map<String, Object> taskProps) {
    String authenticationMode = (String) taskProps.getOrDefault(PROPERTY_AUTHENTICATION_MODE, null);
    String apiUser = (String) taskProps.getOrDefault(PROPERTY_USER, null);
    String apiPassword = (String) taskProps.getOrDefault(PROPERTY_PASSWORD, null);
    Object headersObject = taskProps.get(PROPERTY_HEADERS);
    Object queryParamsObject = taskProps.get(PROPERTY_QUERY_PARAMS);

    boolean isApiKeyType =
        headersObject instanceof Map<?, ?> && !((Map<?, ?>) headersObject).isEmpty();
    boolean isQueryParamType =
        queryParamsObject instanceof Map<?, ?> && !((Map<?, ?>) queryParamsObject).isEmpty();
    boolean isHttpType =
        StringUtils.hasText(authenticationMode)
            && StringUtils.hasText(apiUser)
            && StringUtils.hasText(apiPassword);

    // HTTP basic authentication takes precedence if multiple security configurations are present
    if (isHttpType) {
      return HttpSecurityDto.builder()
          .type(SECURITY_SCHEME_TYPE_HTTP)
          .scheme(OPENAPI_SECURITY_SCHEME_HTTP_BASIC)
          .username(apiUser)
          .password(apiPassword)
          .build();
    } else if (isApiKeyType) {
      Map<String, String> securityHeaders = extractStringMap(headersObject);
      return HttpSecurityDto.builder()
          .type(SECURITY_SCHEME_TYPE_API_KEY)
          .headers(securityHeaders)
          .build();
    } else if (isQueryParamType) {
      Map<String, String> securityQueryParams = extractStringMap(queryParamsObject);
      return HttpSecurityDto.builder()
          .type(SECURITY_SCHEME_TYPE_API_KEY)
          .queryParams(securityQueryParams)
          .build();
    }

    return null;
  }

  private static String summarizePayloadForLog(PayloadDto payload) {
    if (payload instanceof WmsPayloadDto wms) {
      HttpSecurityDto sec = wms.getSecurity();
      return "uri="
          + wms.getUri()
          + ", method="
          + wms.getMethod()
          + ", "
          + (sec == null ? "security=null" : sec.describeForLog());
    }
    if (payload instanceof JdbcPayloadDto) {
      return "jdbc(payload credentials and SQL omitted)";
    }
    return payload.getClass().getSimpleName();
  }
}
