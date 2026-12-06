package org.sitmun.domain.cartography;

import jakarta.validation.constraints.NotNull;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterEventHandler;
import org.sitmun.domain.cartography.parameter.CartographyServiceParameterRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.task.TaskRepository;
import org.sitmun.domain.tree.node.TreeNodeRepository;
import org.sitmun.infrastructure.persistence.exception.BusinessRuleException;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.data.rest.core.annotation.HandleBeforeDelete;
import org.springframework.data.rest.core.annotation.HandleBeforeLinkDelete;
import org.springframework.data.rest.core.annotation.HandleBeforeLinkSave;
import org.springframework.data.rest.core.annotation.HandleBeforeSave;
import org.springframework.data.rest.core.annotation.RepositoryEventHandler;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@RepositoryEventHandler
public class CartographyEventHandler {

  public static final String STYLES_READ_ONLY =
      "The styles of a layer cannot be added or removed through the layer."
          + " Create or delete the style itself through /api/cartography-styles.";

  private final TreeNodeRepository treeNodeRepository;
  private final TaskRepository taskRepository;
  private final CartographyServiceParameterRepository cartographyServiceParameterRepository;

  public CartographyEventHandler(
      TreeNodeRepository treeNodeRepository,
      TaskRepository taskRepository,
      CartographyServiceParameterRepository cartographyServiceParameterRepository) {
    this.treeNodeRepository = treeNodeRepository;
    this.taskRepository = taskRepository;
    this.cartographyServiceParameterRepository = cartographyServiceParameterRepository;
  }

  @HandleBeforeSave
  public void handleBeforeSave(@NotNull Cartography cartography) {
    if (cartography.getId() == null
        || !cartographyServiceParameterRepository.existsByCartography_Id(cartography.getId())) {
      return;
    }
    Service service = cartography.getService();
    if (service == null || !Boolean.TRUE.equals(service.getIsProxied())) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          CartographyServiceParameterEventHandler.PROXIED_REQUIRED);
    }
  }

  /**
   * {@code styles} is the inverse side with orphan removal: a link write would delete styles
   * without the style delete rules, so styles change only through their own resource.
   */
  @HandleBeforeLinkSave
  @HandleBeforeLinkDelete
  public void rejectStylesLinkChange(@NotNull Cartography cartography, Object linked) {
    if (linked == cartography.getStyles()) {
      throw new BusinessRuleException(ProblemTypes.BAD_REQUEST, STYLES_READ_ONLY);
    }
  }

  @HandleBeforeDelete
  @Transactional(rollbackFor = BusinessRuleException.class)
  public void handleCartographyDelete(@NotNull Cartography cartography) {
    Integer id = cartography.getId();

    if (treeNodeRepository.existsByCartographyId(id)) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          "Cartography is in use by tree nodes and cannot be deleted",
          "entity.tree-node.plural");
    }

    if (taskRepository.existsByCartographyId(id)) {
      throw new BusinessRuleException(
          ProblemTypes.DATA_INTEGRITY_VIOLATION,
          "Cartography is in use by tasks and cannot be deleted",
          "entity.task.plural");
    }
  }
}
