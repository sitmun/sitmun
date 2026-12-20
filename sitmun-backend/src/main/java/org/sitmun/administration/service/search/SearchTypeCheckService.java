package org.sitmun.administration.service.search;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.sitmun.authorization.client.service.SearchTypeProxyCheck;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyBlockPolicy;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.availability.CartographyAvailability;
import org.sitmun.domain.role.Role;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.task.availability.TaskAvailability;
import org.sitmun.domain.task.availability.TaskAvailabilityRepository;
import org.sitmun.domain.task.ui.SitmunReferences;
import org.sitmun.domain.territory.Territory;
import org.springframework.transaction.annotation.Transactional;

/**
 * Tells an admin whether the viewer gets each search type of a task, and why not: the same proxy
 * check the profile runs ({@link SearchTypeProxyCheck}), as one role of the task in one territory
 * where the task is available, plus how many such role and territory pairs reach the type's layer.
 * Settings are checked as sent, so unsaved edits can be checked.
 */
@org.springframework.stereotype.Service
@RequiredArgsConstructor
public class SearchTypeCheckService {

  private final TaskRepository taskRepository;
  private final TaskAvailabilityRepository taskAvailabilityRepository;
  private final CartographyRepository cartographyRepository;
  private final SearchTypeProxyCheck proxyCheck;

  /** What to check: the task, its search types by key, and optionally whose view. */
  public record Request(Integer taskId, Map<String, Map<String, Object>> types, Pair as) {}

  /** A role and a territory. */
  public record Pair(Integer roleId, Integer territoryId) {}

  /** A role or territory the admin can check as. */
  public record Option(int id, String name) {}

  /** The task's roles and territories, and the result of each type by its key. */
  public record Report(List<Option> roles, List<Option> territories, Map<String, Result> types) {}

  /**
   * One type: {@code sent}, {@code left-out} or {@code not-checked}; why; the pair it was checked
   * as; how many of the task's pairs reach its layer.
   */
  public record Result(String state, List<Reason> reasons, Pair checkedAs, Reach reach) {
    static Result notChecked(String code, String message) {
      return new Result("not-checked", List.of(new Reason(null, code, message)), null, null);
    }
  }

  /** Why: the request turned down, if any, a code and an English message. */
  public record Reason(String request, String code, String message) {}

  /** Of the task's role and territory pairs, how many reach the type's layer. */
  public record Reach(int pairs, int readable) {}

  /** Checks each type of the request. */
  @Transactional(readOnly = true)
  public Report check(Request request, String asked) {
    Optional<Task> task =
        request.taskId() == null ? Optional.empty() : taskRepository.findById(request.taskId());
    List<Role> roles =
        task.map(Task::getRoles).orElse(Set.of()).stream()
            .sorted(Comparator.comparing(Role::getId))
            .toList();
    List<Territory> territories =
        task
            .map(found -> taskAvailabilityRepository.findByTaskId(found.getId()))
            .orElse(List.of())
            .stream()
            .map(TaskAvailability::getTerritory)
            .filter(Objects::nonNull)
            .distinct()
            .sorted(Comparator.comparing(Territory::getId))
            .toList();
    Map<String, Result> results = new LinkedHashMap<>();
    Map<String, Map<String, Object>> types = request.types() == null ? Map.of() : request.types();
    types.forEach(
        (key, settings) ->
            results.put(
                key,
                task.isEmpty()
                    ? Result.notChecked("no-task", "save the task first")
                    : result(settings, roles, territories, request.as(), asked)));
    return new Report(
        roles.stream().map(role -> new Option(role.getId(), role.getName())).toList(),
        territories.stream()
            .map(territory -> new Option(territory.getId(), territory.getName()))
            .toList(),
        results);
  }

  private Result result(
      Map<String, Object> settings,
      List<Role> roles,
      List<Territory> territories,
      Pair as,
      String asked) {
    Integer layerId = layerId(settings);
    if (layerId == null) {
      return Result.notChecked("no-layer", "the type names no layer");
    }
    Optional<Cartography> found = cartographyRepository.findById(layerId);
    if (found.isEmpty()) {
      return Result.notChecked("layer-missing", "layer " + layerId + " does not exist");
    }
    Cartography layer = found.get();
    Service service = layer.getService();
    if (service == null || !"WFS".equalsIgnoreCase(service.getType())) {
      return Result.notChecked("service-type", "the layer's service is not a WFS");
    }
    if (Boolean.TRUE.equals(service.getBlocked())) {
      return new Result(
          "left-out",
          List.of(new Reason(null, "service-blocked", "the service is blocked")),
          null,
          null);
    }
    Set<Integer> grantedRoles = grantedRoles(layer);
    Set<Integer> availableIn = availableIn(layer);
    List<Pair> pairs = new ArrayList<>();
    List<Pair> readable = new ArrayList<>();
    for (Role role : roles) {
      for (Territory territory : territories) {
        Pair pair = new Pair(role.getId(), territory.getId());
        pairs.add(pair);
        if (grantedRoles.contains(role.getId()) && availableIn.contains(territory.getId())) {
          readable.add(pair);
        }
      }
    }
    if (pairs.isEmpty()) {
      return Result.notChecked(
          "no-pair", "the task has no role or no territory where it is available");
    }
    Reach reach = new Reach(pairs.size(), readable.size());
    Pair checkedAs =
        Optional.ofNullable(as)
            .filter(pairs::contains)
            .orElse(readable.isEmpty() ? pairs.get(0) : readable.get(0));
    Role role =
        roles.stream()
            .filter(candidate -> candidate.getId().equals(checkedAs.roleId()))
            .findFirst()
            .orElseThrow();
    if (!Boolean.TRUE.equals(service.getIsProxied())) {
      return readable.contains(checkedAs)
          ? new Result("sent", List.of(), checkedAs, reach)
          : new Result(
              "left-out",
              List.of(
                  new Reason(
                      null,
                      "no-layer-grant",
                      "the role does not reach this layer in this territory")),
              checkedAs,
              reach);
    }
    return proxyCheck
        .check(layer, settings, checkedAs.territoryId(), List.of(role), asked)
        .map(
            finding ->
                new Result(
                    "left-out",
                    List.of(new Reason(finding.request(), finding.code(), finding.message())),
                    checkedAs,
                    reach))
        .orElseGet(() -> new Result("sent", List.of(), checkedAs, reach));
  }

  private static Integer layerId(Map<String, Object> settings) {
    if (settings != null
        && settings.get("layer") instanceof Map<?, ?> reference
        && "layer".equals(reference.get(SitmunReferences.SITMUN_REF))
        && reference.get(SitmunReferences.ID) instanceof Number id) {
      return id.intValue();
    }
    return null;
  }

  /**
   * The roles a permission gives the layer to. With {@link #availableIn}, a role reaches the layer
   * in a territory as {@code CartographyRepository.findByRolesAndTerritory} reads it, from the
   * layer's side, so a task with many pairs costs two reads, not one per pair.
   */
  private static Set<Integer> grantedRoles(Cartography layer) {
    if (!CartographyBlockPolicy.isNotDirectlyBlocked(layer)) {
      return Set.of();
    }
    return layer.getPermissions().stream()
        .flatMap(permission -> permission.getRoles().stream())
        .map(Role::getId)
        .collect(Collectors.toSet());
  }

  /** The territories where the layer is available. */
  private static Set<Integer> availableIn(Cartography layer) {
    return layer.getAvailabilities().stream()
        .map(CartographyAvailability::getTerritory)
        .filter(Objects::nonNull)
        .map(Territory::getId)
        .collect(Collectors.toSet());
  }
}
