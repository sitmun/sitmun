package org.sitmun.domain.cartography.style;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.persistence.EntityManager;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyEventHandler;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.tree.Tree;
import org.sitmun.domain.tree.TreeRepository;
import org.sitmun.domain.tree.node.TreeNode;
import org.sitmun.domain.tree.node.TreeNodeRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * {@code Cartography.styles} is the inverse side with orphan removal, so writes to the association
 * route would remove styles without {@link CartographyStyleEventHandler}'s in-use check.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@DisplayName("Cartography styles association Data REST test")
class CartographyStylesAssociationDataRestTest {

  private static final String URI_LIST = "text/uri-list";

  @Autowired private MockMvc mvc;
  @Autowired private ServiceRepository serviceRepository;
  @Autowired private CartographyRepository cartographyRepository;
  @Autowired private CartographyStyleRepository cartographyStyleRepository;
  @Autowired private TreeRepository treeRepository;
  @Autowired private TreeNodeRepository treeNodeRepository;
  @Autowired private EntityManager entityManager;

  private Cartography cartography;
  private CartographyStyle usedStyle;
  private CartographyStyle unusedStyle;

  @BeforeEach
  void init() {
    String suffix = UUID.randomUUID().toString().substring(0, 8);
    Service service =
        serviceRepository.save(
            Service.builder()
                .name("Service-" + suffix)
                .serviceURL("http://localhost/wms")
                .type("WMS")
                .blocked(false)
                .build());
    cartography =
        cartographyRepository.save(
            Cartography.builder()
                .type("I")
                .name("Carto-" + suffix)
                .layers(List.of("layer"))
                .queryableFeatureAvailable(false)
                .queryableFeatureEnabled(false)
                .service(service)
                .availabilities(Collections.emptySet())
                .blocked(false)
                .build());
    usedStyle =
        cartographyStyleRepository.save(
            CartographyStyle.builder()
                .name("used")
                .defaultStyle(true)
                .cartography(cartography)
                .build());
    unusedStyle =
        cartographyStyleRepository.save(
            CartographyStyle.builder()
                .name("unused")
                .defaultStyle(false)
                .cartography(cartography)
                .build());

    Tree tree = new Tree();
    tree.setName("Tree-" + suffix);
    treeRepository.save(tree);
    TreeNode node = new TreeNode();
    node.setName("Node-" + suffix);
    node.setTree(tree);
    node.setCartography(cartography);
    node.setStyle(usedStyle.getName());
    treeNodeRepository.save(node);
    entityManager.flush();
    entityManager.clear();
  }

  @Test
  @DisplayName("DELETE on the association does not remove a style a tree node uses")
  @WithMockUser(roles = "ADMIN")
  void deleteLinkKeepsStyleInUse() throws Exception {
    mvc.perform(delete(stylesUri() + "/" + usedStyle.getId()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.detail").value(CartographyEventHandler.STYLES_READ_ONLY));

    assertStyleStored(usedStyle);
  }

  @Test
  @DisplayName("DELETE on the association does not remove an unused style either")
  @WithMockUser(roles = "ADMIN")
  void deleteLinkKeepsUnusedStyle() throws Exception {
    mvc.perform(delete(stylesUri() + "/" + unusedStyle.getId()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.detail").value(CartographyEventHandler.STYLES_READ_ONLY));

    assertStyleStored(unusedStyle);
  }

  @Test
  @DisplayName("PUT text/uri-list on the association does not replace the styles")
  @WithMockUser(roles = "ADMIN")
  void putLinksKeepsStyles() throws Exception {
    mvc.perform(
            put(stylesUri())
                .contentType(URI_LIST)
                .content("http://localhost/api/cartography-styles/" + unusedStyle.getId()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.detail").value(CartographyEventHandler.STYLES_READ_ONLY));

    assertStyleStored(usedStyle);
  }

  @Test
  @DisplayName("PATCH text/uri-list on the association is refused")
  @WithMockUser(roles = "ADMIN")
  void patchLinksIsRefused() throws Exception {
    mvc.perform(
            patch(stylesUri())
                .contentType(URI_LIST)
                .content("http://localhost/api/cartography-styles/" + unusedStyle.getId()))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.detail").value(CartographyEventHandler.STYLES_READ_ONLY));
  }

  @Test
  @DisplayName("GET on the association still lists the styles")
  @WithMockUser(roles = "ADMIN")
  void getLinksListsStyles() throws Exception {
    mvc.perform(get(stylesUri()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$._embedded.cartography-styles.length()").value(2));
  }

  private String stylesUri() {
    return "/api/cartographies/" + cartography.getId() + "/styles";
  }

  /** Drops the request's unflushed changes, as the end of a real request does. */
  private void assertStyleStored(CartographyStyle style) {
    entityManager.clear();
    assertThat(
            cartographyStyleRepository.existsByCartographyIdAndName(
                cartography.getId(), style.getName()))
        .isTrue();
  }
}
