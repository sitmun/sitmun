package org.sitmun.domain.tree.node;

import java.util.List;
import org.jetbrains.annotations.Nullable;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.infrastructure.security.core.SecurityRole;
import org.springframework.stereotype.Service;

/** Warnings for a tree node, shown to administrators in the tree form. */
@Service
public class TreeNodeChecksService {

  public static final String STYLE_NOT_IN_LAYER = "entity.tree.warning.node-style-not-in-layer";

  public @Nullable List<String> getWarnings(TreeNode node) {
    if (!SecurityRole.isAdmin()) {
      return null;
    }
    return hasStyleNotInLayer(node) ? List.of(STYLE_NOT_IN_LAYER) : List.of();
  }

  /**
   * True when the node keeps a style its layer no longer lists. Unlinking a style from its layer
   * skips the in-use check in {@code CartographyStyleEventHandler}.
   */
  public static boolean hasStyleNotInLayer(TreeNode node) {
    Cartography cartography = node.getCartography();
    String style = node.getStyle();
    if (cartography == null || style == null || style.isBlank()) {
      return false;
    }
    return cartography.getStyles().stream().noneMatch(it -> style.trim().equals(it.getName()));
  }
}
