package org.sitmun.administration.service.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.sitmun.administration.service.search.SearchTypeCheckService.Pair;
import org.sitmun.administration.service.search.SearchTypeCheckService.Request;
import org.sitmun.administration.service.search.SearchTypeCheckService.Result;
import org.sitmun.authorization.client.service.SearchTypeProxyCheck;
import org.sitmun.authorization.client.service.SearchTypeProxyCheck.Finding;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.availability.CartographyAvailability;
import org.sitmun.domain.cartography.permission.CartographyPermission;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.task.availability.TaskAvailability;
import org.sitmun.domain.task.availability.TaskAvailabilityRepository;
import org.sitmun.domain.territory.Territory;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("The admin's check of a task's search types")
class SearchTypeCheckServiceTest {

  @Mock private TaskRepository taskRepository;
  @Mock private TaskAvailabilityRepository taskAvailabilityRepository;
  @Mock private CartographyRepository cartographyRepository;
  @Mock private SearchTypeProxyCheck proxyCheck;

  private SearchTypeCheckService service;
  private final Role first = Role.builder().id(1).name("first").build();
  private final Role second = Role.builder().id(2).name("second").build();
  private final Territory near = Territory.builder().id(10).name("near").build();
  private final Territory far = Territory.builder().id(20).name("far").build();
  private Service wfs;
  private Cartography layer;

  @BeforeEach
  void setUp() {
    service =
        new SearchTypeCheckService(
            taskRepository, taskAvailabilityRepository, cartographyRepository, proxyCheck);
    Task task = Task.builder().id(5).roles(Set.of(second, first)).build();
    when(taskRepository.findById(5)).thenReturn(Optional.of(task));
    when(taskAvailabilityRepository.findByTaskId(5))
        .thenReturn(
            List.of(
                TaskAvailability.builder().territory(far).build(),
                TaskAvailability.builder().territory(near).build()));
    wfs = Service.builder().id(3).type("WFS").isProxied(true).blocked(false).build();
    layer =
        Cartography.builder()
            .id(42)
            .service(wfs)
            .layers(List.of("app:places"))
            .permissions(Set.of(CartographyPermission.builder().roles(Set.of(second)).build()))
            .availabilities(Set.of(CartographyAvailability.builder().territory(far).build()))
            .build();
    when(cartographyRepository.findById(42)).thenReturn(Optional.of(layer));
  }

  private static Map<String, Object> onLayer(int id) {
    return Map.of("layer", Map.of("sitmunRef", "layer", "id", id));
  }

  private Result check(Pair as) {
    return service
        .check(new Request(5, Map.of("placeName", onLayer(42)), as), "admin")
        .types()
        .get("placeName");
  }

  @Test
  @DisplayName("Checks as the first role and territory, in id order, that reach the layer")
  void defaultPair() {
    when(proxyCheck.check(eq(layer), any(), eq(20), eq(List.of(second)), eq("admin")))
        .thenReturn(Optional.empty());

    Result result = check(null);

    assertThat(result.state()).isEqualTo("sent");
    assertThat(result.checkedAs()).isEqualTo(new Pair(2, 20));
    assertThat(result.reach()).isEqualTo(new SearchTypeCheckService.Reach(4, 1));
    verify(cartographyRepository, never()).findByRolesAndTerritory(anyList(), anyInt());
  }

  @Test
  @DisplayName("A request the proxy turns down leaves the type out, with its code and reason")
  void leftOut() {
    when(proxyCheck.check(eq(layer), any(), eq(20), eq(List.of(second)), eq("admin")))
        .thenReturn(
            Optional.of(
                new Finding(
                    "the typing GetFeature",
                    "refused",
                    "a client FILTER is refused beside a FIXED FILTER row")));

    Result result = check(null);

    assertThat(result.state()).isEqualTo("left-out");
    assertThat(result.reasons())
        .containsExactly(
            new SearchTypeCheckService.Reason(
                "the typing GetFeature",
                "refused",
                "a client FILTER is refused beside a FIXED FILTER row"));
  }

  @Test
  @DisplayName("A pair the admin chooses is checked instead, if it is one of the task's")
  void chosenPair() {
    when(proxyCheck.check(eq(layer), any(), eq(10), eq(List.of(first)), eq("admin")))
        .thenReturn(Optional.of(new Finding("DescribeFeatureType", "no-layer-grant", "none")));

    assertThat(check(new Pair(1, 10)).checkedAs()).isEqualTo(new Pair(1, 10));
    assertThat(check(new Pair(1, 99)).checkedAs()).isEqualTo(new Pair(2, 20));
  }

  @Test
  @DisplayName(
      "A type on a direct service is sent where its layer is reached, not asked of the proxy")
  void directService() {
    wfs.setIsProxied(false);

    assertThat(check(null).state()).isEqualTo("sent");
    Result elsewhere = check(new Pair(1, 10));
    assertThat(elsewhere.state()).isEqualTo("left-out");
    assertThat(elsewhere.reasons().get(0).code()).isEqualTo("no-layer-grant");
    verify(proxyCheck, never()).check(any(), any(), anyInt(), anyList(), any());
  }

  @Test
  @DisplayName("A blocked service leaves the type out; a missing layer or none is not checked")
  void notChecked() {
    wfs.setBlocked(true);
    assertThat(check(null).reasons().get(0).code()).isEqualTo("service-blocked");

    Map<String, Result> types =
        service
            .check(
                new Request(5, Map.of("a", onLayer(7), "b", Map.of("url", "https://x/wfs")), null),
                "admin")
            .types();
    assertThat(types.get("a").reasons().get(0).code()).isEqualTo("layer-missing");
    assertThat(types.get("b").reasons().get(0).code()).isEqualTo("no-layer");
  }

  @Test
  @DisplayName("Lists the task's roles and territories in id order")
  void options() {
    SearchTypeCheckService.Report report = service.check(new Request(5, Map.of(), null), "admin");

    assertThat(report.roles()).extracting("name").containsExactly("first", "second");
    assertThat(report.territories()).extracting("name").containsExactly("near", "far");
  }
}
