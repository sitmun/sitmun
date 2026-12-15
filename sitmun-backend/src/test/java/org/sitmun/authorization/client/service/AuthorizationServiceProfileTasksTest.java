package org.sitmun.authorization.client.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.access.UserApplicationAccessPolicy;
import org.sitmun.domain.DomainConstants;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.application.ApplicationRepository;
import org.sitmun.domain.application.tree.ApplicationTreeRepository;
import org.sitmun.domain.background.BackgroundRepository;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.permission.CartographyPermissionRepository;
import org.sitmun.domain.configuration.ConfigurationParameterRepository;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.role.RoleRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.service.usage.ViewerUsage;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.task.type.TaskType;
import org.sitmun.domain.task.ui.TaskOptionReferences;
import org.sitmun.domain.task.ui.TaskUI;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker;
import org.sitmun.domain.territory.Territory;
import org.sitmun.domain.territory.TerritoryRepository;
import org.sitmun.domain.tree.node.TreeNodeRepository;
import org.sitmun.infrastructure.persistence.type.i18n.TranslationService;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

class AuthorizationServiceProfileTasksTest {

  private final TaskRepository taskRepository = mock(TaskRepository.class);
  private final CartographyRepository cartographyRepository = mock(CartographyRepository.class);
  private AuthorizationService service;

  private static final ProfileContext CONTEXT =
      ProfileContext.builder()
          .username("viewer")
          .appId(5)
          .territoryId(7)
          .nodeSectionBehaviour(ProfileContext.NodeSectionBehaviour.VIRTUAL_ROOT_ALL_NODES)
          .build();

  @BeforeEach
  void setUp() {
    RoleRepository roleRepository = mock(RoleRepository.class);
    ApplicationRepository applicationRepository = mock(ApplicationRepository.class);
    UserApplicationAccessPolicy accessPolicy = mock(UserApplicationAccessPolicy.class);
    when(accessPolicy.mayUseClientConfigEndpoints("viewer")).thenReturn(true);
    when(accessPolicy.mayAccessApplication(5, "viewer")).thenReturn(true);
    when(applicationRepository.findByRestrictedUserApplicationAndTerritory("viewer", 5, 7))
        .thenReturn(Optional.of(Application.builder().id(5).build()));
    TerritoryRepository territoryRepository = mock(TerritoryRepository.class);
    BackgroundRepository backgroundRepository = mock(BackgroundRepository.class);
    ApplicationTreeRepository applicationTreeRepository = mock(ApplicationTreeRepository.class);
    TreeNodeRepository treeNodeRepository = mock(TreeNodeRepository.class);
    ConfigurationParameterRepository configurationParameterRepository =
        mock(ConfigurationParameterRepository.class);
    when(roleRepository.findRolesByApplicationAndUserAndTerritory("viewer", 5, 7))
        .thenReturn(List.of(Role.builder().id(3).build()));
    when(territoryRepository.existsByIdAndBlockedFalse(7)).thenReturn(true);
    when(territoryRepository.findById(7))
        .thenReturn(Optional.of(Territory.builder().id(7).build()));
    when(backgroundRepository.findActiveByApplication(5)).thenReturn(List.of());
    when(applicationTreeRepository.findByAppAndRoles(eq(5), any())).thenReturn(List.of());
    when(treeNodeRepository.findByTrees(any())).thenReturn(List.of());
    when(configurationParameterRepository.findAll()).thenReturn(List.of());

    service =
        new AuthorizationService(
            applicationRepository,
            territoryRepository,
            roleRepository,
            configurationParameterRepository,
            mock(CartographyPermissionRepository.class),
            cartographyRepository,
            taskRepository,
            backgroundRepository,
            applicationTreeRepository,
            treeNodeRepository,
            mock(TranslationService.class),
            accessPolicy,
            mock(ViewerUsage.class),
            mock(ServiceRepository.class),
            new TaskOptionReferences(new TaskUiOptionsChecker()));
  }

  @Test
  void profileTasksKeepBasicTasksAndOmitTemplatesAndMapImages() {
    Task template = task(401, DomainConstants.Tasks.TASK_TYPE_ID_TEMPLATE);
    Task basic = task(11, DomainConstants.Tasks.TASK_TYPE_ID_BASIC);
    Task mapImage = task(418, DomainConstants.Tasks.TASK_TYPE_ID_MAP_IMAGE);
    when(taskRepository.findByRolesAndTerritory(any(), eq(7)))
        .thenReturn(List.of(template, basic, mapImage));

    assertThat(service.createProfile(CONTEXT))
        .get()
        .extracting(Profile::getTasks)
        .isEqualTo(List.of(basic));
    assertThat(service.findTasksByUserApplicationAndTerritory("viewer", 5, 7))
        .containsExactly(template, basic, mapImage);
  }

  @Test
  @DisplayName("A layer a task option names stays in the profile when the user's roles reach it")
  void taskOptionKeepsReachableLayer() throws IOException {
    Service wms = Service.builder().id(2).type("WMS").build();
    Cartography named = Cartography.builder().id(30).service(wms).build();
    Cartography unused = Cartography.builder().id(31).service(wms).build();
    when(cartographyRepository.findByRolesAndTerritory(any(), eq(7)))
        .thenReturn(List.of(named, unused));
    when(taskRepository.findByRolesAndTerritory(any(), eq(7))).thenReturn(List.of(threed(27, 30)));

    Profile profile = service.createProfile(CONTEXT).orElseThrow();

    assertThat(profile.getLayers()).containsExactly(named);
    assertThat(profile.getServices()).containsExactly(wms);
  }

  @Test
  @DisplayName("A task option does not add a layer the user's roles do not reach")
  void taskOptionDoesNotAddUnreachableLayer() throws IOException {
    when(cartographyRepository.findByRolesAndTerritory(any(), eq(7))).thenReturn(List.of());
    when(taskRepository.findByRolesAndTerritory(any(), eq(7))).thenReturn(List.of(threed(27, 30)));

    Profile profile = service.createProfile(CONTEXT).orElseThrow();

    assertThat(profile.getLayers()).isEmpty();
    assertThat(profile.getServices()).isEmpty();
  }

  private static Task task(int id, int typeId) {
    return Task.builder().id(id).type(TaskType.builder().id(typeId).build()).build();
  }

  /** A 3D View task whose basemap option names layer {@code layerId}. */
  private static Task threed(int id, int layerId) throws IOException {
    TaskUI ui = TaskUI.builder().id(1).name("sitna.threed").build();
    try (InputStream in =
        AuthorizationServiceProfileTasksTest.class.getResourceAsStream(
            "/task-ui/sitna.threed.schema.json")) {
      ui.setSchema(new ObjectMapper().readValue(in, new TypeReference<>() {}));
    }
    Map<String, Object> properties = new HashMap<>();
    properties.put(
        "parameters",
        List.of(
            Map.of(
                "name",
                "baseLayer",
                "type",
                "sitmun",
                "value",
                "{\"sitmunRef\":\"layer\",\"id\":" + layerId + "}")));
    return Task.builder()
        .id(id)
        .ui(ui)
        .type(TaskType.builder().id(DomainConstants.Tasks.TASK_TYPE_ID_BASIC).build())
        .properties(properties)
        .build();
  }
}
