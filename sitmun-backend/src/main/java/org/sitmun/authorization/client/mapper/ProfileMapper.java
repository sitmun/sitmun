package org.sitmun.authorization.client.mapper;

import static org.sitmun.domain.DomainConstants.Services.TYPE_WFS;
import static org.sitmun.domain.DomainConstants.Services.TYPE_WMS;
import static org.sitmun.domain.DomainConstants.Services.TYPE_WMTS;
import static org.sitmun.domain.DomainConstants.Tasks.PROFILE_GROUP_ID_PREFIX;
import static org.sitmun.domain.DomainConstants.Tasks.PROFILE_LAYER_ID_PREFIX;
import static org.sitmun.domain.DomainConstants.Tasks.PROFILE_NODE_ID_PREFIX;
import static org.sitmun.domain.DomainConstants.Tasks.PROFILE_SERVICE_ID_PREFIX;
import static org.sitmun.domain.DomainConstants.Tasks.PROFILE_TREE_ID_PREFIX;
import static org.sitmun.domain.DomainConstants.Tasks.TASK_PROFILE_ID_PREFIX;

import java.util.*;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.mapstruct.*;
import org.sitmun.authorization.client.dto.*;
import org.sitmun.authorization.client.service.ApplicationBackgroundView;
import org.sitmun.authorization.client.service.ApplicationTreeView;
import org.sitmun.authorization.client.service.Profile;
import org.sitmun.authorization.client.service.ProfileReferences;
import org.sitmun.authorization.client.service.SearchTypeProxyCheck;
import org.sitmun.authorization.client.service.TaskMapper;
import org.sitmun.authorization.proxy.parameter.Use;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.application.territory.ApplicationTerritory;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.FeatureInfoFormatOptions;
import org.sitmun.domain.cartography.permission.CartographyPermission;
import org.sitmun.domain.configuration.ConfigurationParameter;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ServiceParameter;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.territory.Territory;
import org.sitmun.domain.tree.Tree;
import org.sitmun.domain.tree.node.TreeNode;
import org.sitmun.domain.tree.node.TreeNodeChecksService;
import org.sitmun.domain.tree.node.TreeNodeRadioPolicy;
import org.sitmun.domain.user.User;
import org.sitmun.infrastructure.persistence.type.point.Point;
import org.springframework.beans.factory.annotation.Autowired;

@Slf4j
@Mapper(componentModel = "spring", unmappedTargetPolicy = ReportingPolicy.IGNORE)
public abstract class ProfileMapper {

  private static final Set<String> SITNA_WFS_GEOMETRY_TYPES =
      Set.of("point", "multipoint", "polyline", "polygon", "multipolyline", "multipolygon");

  @Autowired private List<TaskMapper> taskMappers;
  @Autowired private SearchTypeProxyCheck searchTypeProxyCheck;

  @Mapping(target = "tasks", ignore = true)
  public abstract ProfileDto map(
      Profile profile, @Context Application application, @Context Territory territory);

  String map(User user) {
    if (user == null) {
      return null;
    }
    return user.getUsername();
  }

  /**
   * Maps a resolved application background to a profile DTO.
   *
   * @param applicationBackground application background view with display order
   * @return mapped background DTO
   */
  ApplicationBackgroundDto map(ApplicationBackgroundView applicationBackground) {
    return ApplicationBackgroundDto.builder()
        .id(applicationBackground.getId())
        .title(applicationBackground.getTitle())
        .thumbnail(applicationBackground.getThumbnail())
        .order(applicationBackground.getOrder())
        .build();
  }

  /**
   * Maps a Cartography entity to a CartographyDto.
   *
   * @param cartography the Cartography entity to map
   * @return the mapped CartographyDto
   */
  CartographyDto map(Cartography cartography) {
    return CartographyDto.builder()
        .id(PROFILE_LAYER_ID_PREFIX + cartography.getId())
        .title(cartography.getName())
        .description(cartography.getDescription())
        .layers(cartography.getLayers())
        .service(PROFILE_SERVICE_ID_PREFIX + cartography.getService().getId())
        .kind(layerKind(cartography.getService()))
        .geometryName(publishedGeometryName(cartography))
        .geometryKind(publishedGeometryKind(cartography))
        .preferredGeometryType(publishedPreferredGeometryType(cartography))
        .minScaleDenominator(positiveOrNull(cartography.getMinimumScale()))
        .maxScaleDenominator(positiveOrNull(cartography.getMaximumScale()))
        .transparency(cartography.getTransparency())
        .order(cartography.getOrder())
        .metadataURL(cartography.getMetadataURL())
        .datasetURL(cartography.getDatasetURL())
        .legendType(cartography.getLegendType())
        .legendURL(cartography.getLegendURL())
        .style(publishedStyle(cartography))
        .queryableFeatureEnabled(cartography.getQueryableFeatureEnabled())
        .featureInfoFields(mapFeatureInfoFields(cartography))
        .build();
  }

  private List<FeatureInfoFieldDto> mapFeatureInfoFields(Cartography cartography) {
    if (cartography.getParameters() == null || cartography.getParameters().isEmpty()) {
      return null;
    }
    List<FeatureInfoFieldDto> fields =
        cartography.getParameters().stream()
            .filter(parameter -> "INFO".equals(parameter.getType()))
            .sorted(
                Comparator.comparing(
                    CartographyParameter::getOrder,
                    Comparator.nullsLast(Comparator.naturalOrder())))
            .map(
                parameter -> {
                  FeatureInfoFormatOptions options = parameter.getOptions();
                  return FeatureInfoFieldDto.builder()
                      .name(parameter.getName())
                      .label(parameter.getValue())
                      .format(publishedFormat(parameter))
                      .order(parameter.getOrder())
                      .fractionDigits(options == null ? null : options.getFractionDigits())
                      .padFractionDigits(options == null ? null : options.getPadFractionDigits())
                      .dateStyle(options == null ? null : blankToNull(options.getDateStyle()))
                      .maxWidth(options == null ? null : positiveOrNull(options.getMaxWidth()))
                      .maxHeight(options == null ? null : positiveOrNull(options.getMaxHeight()))
                      .show(options == null ? null : trueOrNull(options.getShow()))
                      .edit(options == null ? null : trueOrNull(options.getEdit()))
                      .build();
                })
            .toList();
    return fields.isEmpty() ? null : fields;
  }

  private static String publishedFormat(CartographyParameter parameter) {
    if (isGeometryParameter(parameter)) {
      return "Geometry";
    }
    return blankToNull(parameter.getFormat());
  }

  private static Boolean trueOrNull(Boolean value) {
    return Boolean.TRUE.equals(value) ? true : null;
  }

  private static String blankToNull(String value) {
    if (value == null || value.isBlank()) {
      return null;
    }
    return value;
  }

  private static String layerKind(Service service) {
    if (service == null || service.getType() == null) {
      return null;
    }
    return switch (service.getType().toUpperCase(Locale.ROOT)) {
      case TYPE_WFS -> "vector";
      case TYPE_WMS, TYPE_WMTS -> "raster";
      default -> null;
    };
  }

  /**
   * Name of the default style; the viewer sends it as WMS {@code STYLES} for every layer name, or
   * as WMTS GetTile {@code Style}.
   */
  private static String publishedStyle(Cartography cartography) {
    if (!hasStyles(cartography) || cartography.getStyles() == null) {
      return null;
    }
    return cartography.getStyles().stream()
        .filter(style -> Boolean.TRUE.equals(style.getDefaultStyle()))
        .map(style -> blankToNull(style.getName()))
        .filter(Objects::nonNull)
        .findFirst()
        .orElse(null);
  }

  static String publishedStyle(TreeNode node) {
    return node.getCartography() != null
            && hasStyles(node.getCartography())
            && !TreeNodeChecksService.hasStyleNotInLayer(node)
        ? blankToNull(node.getStyle())
        : null;
  }

  private static boolean hasStyles(Cartography cartography) {
    if (cartography.getService() == null || cartography.getService().getType() == null) {
      return false;
    }
    String type = cartography.getService().getType();
    return TYPE_WMS.equalsIgnoreCase(type) || TYPE_WMTS.equalsIgnoreCase(type);
  }

  private static String publishedGeometryName(Cartography cartography) {
    if (!"vector".equals(layerKind(cartography.getService()))) {
      return null;
    }
    CartographyParameter chosen = chosenGeometry(cartography);
    return chosen == null ? null : blankToNull(chosen.getName());
  }

  private static String publishedGeometryKind(Cartography cartography) {
    if (!"vector".equals(layerKind(cartography.getService()))) {
      return null;
    }
    CartographyParameter chosen = chosenGeometry(cartography);
    if (chosen == null || chosen.getOptions() == null) {
      return null;
    }
    return blankToNull(chosen.getOptions().getGeometryKind());
  }

  private static String publishedPreferredGeometryType(Cartography cartography) {
    CartographyParameter chosen = chosenGeometry(cartography);
    if (chosen == null || chosen.getOptions() == null) {
      return null;
    }
    if (!"Geometry".equals(blankToNull(chosen.getOptions().getGeometryKind()))) {
      return null;
    }
    return preferredGeometryType(chosen.getOptions().getPreferredGeometryType());
  }

  private static CartographyParameter chosenGeometry(Cartography cartography) {
    List<CartographyParameter> geometry = geometryParameters(cartography);
    return geometry.stream()
        .filter(ProfileMapper::isChosenGeometry)
        .findFirst()
        .orElse(geometry.isEmpty() ? null : geometry.get(0));
  }

  private static List<CartographyParameter> geometryParameters(Cartography cartography) {
    if (cartography.getParameters() == null) {
      return List.of();
    }
    return cartography.getParameters().stream()
        .filter(ProfileMapper::isGeometryParameter)
        .sorted(
            Comparator.comparing(
                    CartographyParameter::getOrder, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(
                    CartographyParameter::getId, Comparator.nullsLast(Comparator.naturalOrder())))
        .toList();
  }

  private static boolean isGeometryParameter(CartographyParameter parameter) {
    FeatureInfoFormatOptions options = parameter.getOptions();
    return (options != null && blankToNull(options.getGeometryKind()) != null)
        || "Geometry".equals(blankToNull(parameter.getFormat()));
  }

  private static boolean isChosenGeometry(CartographyParameter parameter) {
    FeatureInfoFormatOptions options = parameter.getOptions();
    return isGeometryParameter(parameter)
        && options != null
        && Boolean.TRUE.equals(options.getLayerGeometry())
        && blankToNull(parameter.getName()) != null;
  }

  private static String preferredGeometryType(String value) {
    String normalized = blankToNull(value);
    if (normalized == null || !SITNA_WFS_GEOMETRY_TYPES.contains(normalized)) {
      return null;
    }
    return normalized;
  }

  /**
   * Maps scale to profile JSON only when positive. Zero and negatives are normalized to null so
   * they are omitted (NON_NULL) and SITNA never sees a zero max denominator.
   */
  private static Integer positiveOrNull(Integer v) {
    if (v == null || v <= 0) {
      return null;
    }
    return v;
  }

  /**
   * Maps a CartographyPermission entity to a CartographyPermissionDto.
   *
   * @param cartographyPermission the CartographyPermission entity to map
   * @return the mapped CartographyPermissionDto
   */
  CartographyPermissionDto map(CartographyPermission cartographyPermission) {
    return CartographyPermissionDto.builder()
        .id(PROFILE_GROUP_ID_PREFIX + cartographyPermission.getId())
        .title(cartographyPermission.getName())
        .layers(
            cartographyPermission.getMembers().stream()
                .map(it -> PROFILE_LAYER_ID_PREFIX + it.getId())
                .collect(Collectors.toList()))
        .build();
  }

  /**
   * Maps a Service entity to a ServiceDto.
   *
   * @param service the Service entity to map
   * @return the mapped ServiceDto
   */
  ServiceDto map(Service service) {
    return ServiceDto.builder()
        .id(PROFILE_SERVICE_ID_PREFIX + service.getId())
        .title(service.getName())
        .description(service.getDescription())
        .url(service.getServiceURL())
        .type(service.getType())
        .isProxied(service.getIsProxied())
        .parameters(publishedParameters(service))
        .crs(service.getSupportedSRS())
        .build();
  }

  /**
   * UI and BOTH rows, and a direct service's request rows; an inactive row never. Two rows of one
   * name keep the lower id, and a null value is published empty, so the profile never fails to
   * build.
   */
  static Map<String, String> publishedParameters(Service service) {
    Map<String, String> published = new LinkedHashMap<>();
    if (service.getParameters() == null) {
      return published;
    }
    boolean proxied = Boolean.TRUE.equals(service.getIsProxied());
    service.getParameters().stream()
        .filter(row -> published(service.getType(), row, proxied))
        .sorted(
            Comparator.comparing(
                ServiceParameter::getId, Comparator.nullsLast(Comparator.naturalOrder())))
        .forEach(
            row ->
                published.putIfAbsent(
                    row.getName(), Objects.requireNonNullElse(row.getValue(), "")));
    return published;
  }

  /**
   * A request row goes upstream only, so the viewer sees it only on a direct service, where the
   * viewer itself calls upstream. The 1.3.1 backfill made the rows 1.3.0 published for a proxied
   * service (WMTS rows, SRS and CRS) UI or BOTH rows.
   */
  private static boolean published(String serviceType, ServiceParameter row, boolean proxied) {
    if (row.getName() == null || row.getUse() == null || row.getRule() == null) {
      return false;
    }
    if (row.getUse() != Use.REQUEST) {
      return true;
    }
    return !proxied && normalize(row.getType()).equals(normalize(serviceType));
  }

  private static String normalize(String code) {
    return code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
  }

  /**
   * Maps a Task entity to a TaskDto.
   *
   * @param task the Task entity to map
   * @return the mapped TaskDto
   */
  TaskDto map(Task task, Application application, Territory territory, ProfileReferences profile) {
    TaskDto taskDto =
        taskMappers.stream()
            .filter(taskMapper -> taskMapper.accept(task))
            .findFirst()
            .map(taskMapper -> taskMapper.map(task, application, territory, profile))
            .orElseGet(
                () -> {
                  log.warn("No task mapper found for task id: {}", task.getId());
                  return TaskDto.builder().id(TASK_PROFILE_ID_PREFIX + task.getId()).build();
                });
    taskDto.setTitle(blankToNull(task.getTitle()));
    return taskDto;
  }

  TreeDto map(ApplicationTreeView applicationTree) {
    Tree tree = applicationTree.getTree();
    return TreeDto.builder()
        .id(PROFILE_TREE_ID_PREFIX + tree.getId())
        .title(tree.getName())
        .type(tree.getType())
        .image(tree.getImage())
        .order(applicationTree.getOrder())
        .build();
  }

  TreeDto map(Tree tree) {
    return TreeDto.builder()
        .id(PROFILE_TREE_ID_PREFIX + tree.getId())
        .title(tree.getName())
        .type(tree.getType())
        .image(tree.getImage())
        .build();
  }

  final void completeTreeDto(Profile profile, ProfileDto.ProfileDtoBuilder builder) {
    List<TreeDto> treeDtos = builder.build().getTrees();
    profile
        .getTreeNodes()
        .forEach((tree, allNodes) -> completeTreeSection(profile, tree, allNodes, treeDtos));
    builder.trees(treeDtos);
  }

  /** Builds parent→children index keyed by profile node id ({@code node/…}). */
  private static Map<String, List<TreeNode>> buildListNodesIndex(List<TreeNode> allNodes) {
    Map<String, List<TreeNode>> listNodes = new HashMap<>();
    allNodes.forEach(
        it -> {
          String id = PROFILE_NODE_ID_PREFIX + it.getId();
          listNodes.putIfAbsent(id, new ArrayList<>());
          if (it.getParentId() != null) {
            String parent = PROFILE_NODE_ID_PREFIX + it.getParentId();
            if (listNodes.containsKey(parent)) {
              listNodes.get(parent).add(it);
            } else {
              listNodes.put(parent, new ArrayList<>(List.of(it)));
            }
          }
        });
    listNodes.forEach((key, children) -> children.sort(Comparator.comparing(TreeNode::getOrder)));
    return listNodes;
  }

  private void completeTreeSection(
      Profile profile, Tree tree, List<TreeNode> allNodes, List<TreeDto> treeDtos) {
    Map<String, List<TreeNode>> listNodes = buildListNodesIndex(allNodes);
    Map<String, NodeDto> nodes = new HashMap<>();
    String rootNodeId = resolveRootNodeId(profile, tree, allNodes, nodes);
    fillNodeDtos(allNodes, listNodes, nodes);
    applyRootAndNodesToTreeDto(tree, treeDtos, rootNodeId, nodes);
  }

  private String resolveRootNodeId(
      Profile profile, Tree tree, List<TreeNode> allNodes, Map<String, NodeDto> nodes) {
    return switch (profile.getContext().getNodeSectionBehaviour()) {
      case VIRTUAL_ROOT_ALL_NODES, VIRTUAL_ROOT_NODE_PAGE ->
          resolveVirtualTreeRootId(tree, allNodes, nodes);
      case ANY_NODE_PAGE -> PROFILE_NODE_ID_PREFIX + profile.getContext().getNodeId();
    };
  }

  /**
   * Virtual tree root: either collapse to the single top-level child id or keep a synthetic root
   * node in {@code nodes}.
   */
  private String resolveVirtualTreeRootId(
      Tree tree, List<TreeNode> allNodes, Map<String, NodeDto> nodes) {
    String syntheticRootId = PROFILE_NODE_ID_PREFIX + PROFILE_TREE_ID_PREFIX + tree.getId();
    NodeDto rootNode = createRootNode(tree, allNodes);
    if (rootNode.getChildren().size() == 1) {
      return rootNode.getChildren().get(0);
    }
    nodes.put(syntheticRootId, rootNode);
    return syntheticRootId;
  }

  private void fillNodeDtos(
      List<TreeNode> allNodes, Map<String, List<TreeNode>> listNodes, Map<String, NodeDto> nodes) {
    allNodes.forEach(
        it -> {
          String id = PROFILE_NODE_ID_PREFIX + it.getId();
          nodes.put(id, createNode(it, listNodes, id));
        });
  }

  private static void applyRootAndNodesToTreeDto(
      Tree tree, List<TreeDto> treeDtos, String rootNodeId, Map<String, NodeDto> nodes) {
    treeDtos.stream()
        .filter(it -> it.getId().equals(PROFILE_TREE_ID_PREFIX + tree.getId()))
        .findFirst()
        .ifPresent(
            treeDto -> {
              treeDto.setRootNode(rootNodeId);
              treeDto.setNodes(nodes);
            });
  }

  private NodeDto createNode(TreeNode it, Map<String, List<TreeNode>> listNodes, String id) {
    NodeDto.NodeDtoBuilder nodeDtoBuilder =
        NodeDto.builder()
            .title(it.getName())
            .description(it.getDescription())
            .isRadio(resolveIsRadio(it))
            .loadData(it.getLoadData())
            .queryableActive(Boolean.TRUE.equals(it.getQueryableActive()))
            .loadByDefault(Boolean.TRUE.equals(it.getActive()))
            .style(publishedStyle(it))
            .type(it.getType())
            .image(it.getImage())
            .order(it.getOrder())
            .mapping(it.getMapping())
            .metadataURL(it.getMetadataURL())
            .datasetURL(it.getDatasetURL());
    if (it.getCartographyId() != null) {
      nodeDtoBuilder = nodeDtoBuilder.resource(PROFILE_LAYER_ID_PREFIX + it.getCartographyId());
    }
    if (it.getTaskId() != null) {
      nodeDtoBuilder = nodeDtoBuilder.action(TASK_PROFILE_ID_PREFIX + it.getTaskId());
      nodeDtoBuilder = nodeDtoBuilder.viewMode(it.getViewMode());
    }
    List<String> nodeChildren =
        listNodes.get(id).stream()
            .map(node -> PROFILE_NODE_ID_PREFIX + node.getId())
            .collect(Collectors.toList());
    if (!nodeChildren.isEmpty()) {
      nodeDtoBuilder = nodeDtoBuilder.children(nodeChildren);
    }

    return nodeDtoBuilder.build();
  }

  private static Boolean resolveIsRadio(TreeNode node) {
    if (!TreeNodeRadioPolicy.canExposeRadio(node)) {
      return null;
    }
    return node.getRadio();
  }

  private NodeDto createRootNode(Tree tree, List<TreeNode> allNodes) {
    return NodeDto.builder()
        .title(tree.getName())
        .loadData(false)
        .queryableActive(false)
        .loadByDefault(false)
        .children(
            allNodes.stream()
                .filter(it1 -> it1.getParent() == null)
                .sorted(
                    Comparator.comparing(
                        TreeNode::getOrder, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(it1 -> PROFILE_NODE_ID_PREFIX + it1.getId())
                .collect(Collectors.toList()))
        .build();
  }

  final void copyDefaultZoomLevelFromTerritory(ApplicationDto applicationDto, Profile profile) {
    Integer defaultZoomLevel = profile.getTerritory().getDefaultZoomLevel();
    applicationDto.setDefaultZoomLevel(defaultZoomLevel);
  }

  final void copyInitialExtentFromTerritory(ApplicationDto applicationDto, Profile profile) {
    Integer selectedTerritory = profile.getTerritory().getId();
    applicationDto.setInitialExtentFromEnvelope(profile.getTerritory().getComputedView());
    profile.getApplication().getTerritories().stream()
        .filter(it -> Objects.equals(it.getTerritory().getId(), selectedTerritory))
        .findFirst()
        .map(ApplicationTerritory::getInitialExtent)
        .ifPresent(applicationDto::setInitialExtentFromEnvelope);
  }

  final void copyPointFromTerritory(ApplicationDto applicationDto, Profile profile) {
    Point point = profile.getTerritory().getCenter();
    if (point != null) {
      PointOfInterestDto poi = PointOfInterestDto.builder().x(point.getX()).y(point.getY()).build();
      applicationDto.setPointOfInterest(poi);
    }
  }

  final void copySrsFromTerritory(ApplicationDto applicationDto, Profile profile) {
    if (profile.getTerritory().getSrs() != null) {
      applicationDto.setSrs(profile.getTerritory().getSrs());
    }
  }

  final void completeApplicationDto(Profile profile, ProfileDto.ProfileDtoBuilder builder) {
    ApplicationDto applicationDto = builder.build().getApplication();
    copyInitialExtentFromTerritory(applicationDto, profile);
    copyDefaultZoomLevelFromTerritory(applicationDto, profile);
    copyPointFromTerritory(applicationDto, profile);
    copySrsFromTerritory(applicationDto, profile);
    applicationDto.setTerritoryId(profile.getTerritory().getId());
    copyTerritoryCodeFromTerritory(applicationDto, profile);
    copyTerritoryNameFromTerritory(applicationDto, profile);
    copyTerritoryDetailsFromTerritory(applicationDto, profile);
    copySituationMap(applicationDto, profile);
    builder.application(applicationDto);
  }

  final void copyTerritoryCodeFromTerritory(ApplicationDto applicationDto, Profile profile) {
    applicationDto.setTerritoryCode(profile.getTerritory().getCode());
  }

  final void copyTerritoryNameFromTerritory(ApplicationDto applicationDto, Profile profile) {
    applicationDto.setTerritoryName(profile.getTerritory().getName());
  }

  final void copyTerritoryDetailsFromTerritory(ApplicationDto applicationDto, Profile profile) {
    Territory territory = profile.getTerritory();
    applicationDto.setTerritoryDescription(territory.getDescription());
    applicationDto.setTerritorialAuthorityName(territory.getTerritorialAuthorityName());
    applicationDto.setTerritorialAuthorityAddress(territory.getTerritorialAuthorityAddress());
    if (territory.getType() != null) {
      applicationDto.setTerritoryTypeName(territory.getType().getName());
    }
  }

  /** Maps situation-map from Application to ApplicationDto. */
  final void copySituationMap(ApplicationDto applicationDto, Profile profile) {
    CartographyPermission situationMap = profile.getApplication().getSituationMap();
    if (situationMap != null) {
      applicationDto.setSituationMap(mapCartographyPermissionToString(situationMap));
    }
  }

  Map<String, String> map(List<ConfigurationParameter> global) {
    return global.stream()
        .collect(
            Collectors.toMap(ConfigurationParameter::getName, ConfigurationParameter::getValue));
  }

  @AfterMapping
  void completeProfile(
      Profile profile,
      @MappingTarget ProfileDto.ProfileDtoBuilder builder,
      @Context Application application,
      @Context Territory territory) {
    completeApplicationDto(profile, builder);
    completeTreeDto(profile, builder);
    completeLayers(profile, builder);
    completeTasks(profile, builder, application, territory);
  }

  /** Marks the layers the user may edit; the proxy checks the same grant on a Transaction. */
  final void completeLayers(Profile profile, ProfileDto.ProfileDtoBuilder builder) {
    List<CartographyDto> layers = builder.build().getLayers();
    if (layers == null) {
      return;
    }
    Set<String> editable =
        profile.getEditableLayerIds().stream()
            .map(id -> PROFILE_LAYER_ID_PREFIX + id)
            .collect(Collectors.toSet());
    layers.stream().filter(it -> editable.contains(it.getId())).forEach(it -> it.setEditable(true));
  }

  /** Tasks, with references resolved against the services and layers left in the profile. */
  final void completeTasks(
      Profile profile,
      ProfileDto.ProfileDtoBuilder builder,
      Application application,
      Territory territory) {
    if (profile.getTasks() == null) {
      return;
    }
    ProfileReferences references =
        ProfileReferences.of(
            profile.getServices(),
            profile.getLayers(),
            searchTypeProxyCheck.forProfile(profile.getContext(), profile.getLayers()));
    builder.tasks(
        profile.getTasks().stream()
            .map(task -> map(task, application, territory, references))
            .collect(Collectors.toList()));
  }

  String mapCartographyPermissionToString(CartographyPermission value) {
    if (value == null) {
      return null;
    }
    return PROFILE_GROUP_ID_PREFIX + value.getId();
  }
}
