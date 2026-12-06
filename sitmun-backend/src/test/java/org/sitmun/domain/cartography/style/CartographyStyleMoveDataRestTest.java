package org.sitmun.domain.cartography.style;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.ServiceRepository;
import org.sitmun.domain.tree.Tree;
import org.sitmun.domain.tree.TreeRepository;
import org.sitmun.domain.tree.node.TreeNode;
import org.sitmun.domain.tree.node.TreeNodeRepository;
import org.sitmun.infrastructure.web.dto.ProblemTypes;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/** Moving a style off its layer must keep the style of every tree node on that layer listed. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@DisplayName("Cartography style move Data REST test")
class CartographyStyleMoveDataRestTest {

  private static final String URI_LIST = "text/uri-list";

  @Autowired private MockMvc mvc;
  @Autowired private ServiceRepository serviceRepository;
  @Autowired private CartographyRepository cartographyRepository;
  @Autowired private CartographyStyleRepository cartographyStyleRepository;
  @Autowired private TreeRepository treeRepository;
  @Autowired private TreeNodeRepository treeNodeRepository;
  @Autowired private EntityManager entityManager;

  private Cartography source;
  private Cartography target;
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
    source = cartographyRepository.save(cartography("Source-" + suffix, service));
    target = cartographyRepository.save(cartography("Target-" + suffix, service));
    usedStyle =
        cartographyStyleRepository.save(
            CartographyStyle.builder()
                .name("used")
                .defaultStyle(false)
                .cartography(source)
                .build());
    unusedStyle =
        cartographyStyleRepository.save(
            CartographyStyle.builder()
                .name("unused")
                .defaultStyle(false)
                .cartography(source)
                .build());

    Tree tree = new Tree();
    tree.setName("Tree-" + suffix);
    treeRepository.save(tree);
    TreeNode node = new TreeNode();
    node.setName("Node-" + suffix);
    node.setTree(tree);
    node.setCartography(source);
    node.setStyle(usedStyle.getName());
    treeNodeRepository.save(node);
    entityManager.flush();
    entityManager.clear();
  }

  @Test
  @DisplayName("PATCH of the cartography link does not move a style a tree node uses")
  @WithMockUser(roles = "ADMIN")
  void patchRefusesMovingStyleInUse() throws Exception {
    mvc.perform(
            patch(styleUri(usedStyle))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"cartography\":\"" + cartographyUri(target) + "\"}"))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.type").value(ProblemTypes.DATA_INTEGRITY_VIOLATION));

    assertStyleOn(source, usedStyle);
  }

  @Test
  @DisplayName("PUT text/uri-list on the style's cartography does not move a style in use")
  @WithMockUser(roles = "ADMIN")
  void putLinkRefusesMovingStyleInUse() throws Exception {
    mvc.perform(
            put(styleUri(usedStyle) + "/cartography")
                .contentType(URI_LIST)
                .content(cartographyUri(target)))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.type").value(ProblemTypes.DATA_INTEGRITY_VIOLATION));

    assertStyleOn(source, usedStyle);
  }

  @Test
  @DisplayName("DELETE on the style's cartography does not detach a style in use")
  @WithMockUser(roles = "ADMIN")
  void deleteLinkRefusesDetachingStyleInUse() throws Exception {
    mvc.perform(delete(styleUri(usedStyle) + "/cartography"))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.type").value(ProblemTypes.DATA_INTEGRITY_VIOLATION));

    assertStyleOn(source, usedStyle);
  }

  @Test
  @DisplayName("PATCH of the cartography link moves a style no tree node uses")
  @WithMockUser(roles = "ADMIN")
  void patchMovesUnusedStyle() throws Exception {
    mvc.perform(
            patch(styleUri(unusedStyle))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"cartography\":\"" + cartographyUri(target) + "\"}"))
        .andExpect(status().is2xxSuccessful());

    entityManager.flush();
    assertStyleOn(target, unusedStyle);
  }

  @Test
  @DisplayName("PUT text/uri-list on the style's cartography moves a style no tree node uses")
  @WithMockUser(roles = "ADMIN")
  void putLinkMovesUnusedStyle() throws Exception {
    mvc.perform(
            put(styleUri(unusedStyle) + "/cartography")
                .contentType(URI_LIST)
                .content(cartographyUri(target)))
        .andExpect(status().isNoContent());

    entityManager.flush();
    assertStyleOn(target, unusedStyle);
  }

  @Test
  @DisplayName("PUT text/uri-list on the style's cartography refuses a name the target layer has")
  @WithMockUser(roles = "ADMIN")
  void putLinkRefusesDuplicateNameOnTarget() throws Exception {
    cartographyStyleRepository.save(
        CartographyStyle.builder()
            .name(unusedStyle.getName())
            .defaultStyle(false)
            .cartography(target)
            .build());
    entityManager.flush();
    entityManager.clear();

    mvc.perform(
            put(styleUri(unusedStyle) + "/cartography")
                .contentType(URI_LIST)
                .content(cartographyUri(target)))
        .andExpect(status().isUnprocessableEntity())
        .andExpect(jsonPath("$.type").value(ProblemTypes.DATA_INTEGRITY_VIOLATION));

    assertStyleOn(source, unusedStyle);
  }

  @Test
  @DisplayName("PUT text/uri-list on the style's own cartography keeps the style")
  @WithMockUser(roles = "ADMIN")
  void putLinkToSameCartographyKeepsStyle() throws Exception {
    mvc.perform(
            put(styleUri(usedStyle) + "/cartography")
                .contentType(URI_LIST)
                .content(cartographyUri(source)))
        .andExpect(status().isNoContent());

    entityManager.flush();
    assertStyleOn(source, usedStyle);
  }

  @Test
  @DisplayName("PUT without a cartography, as the admin Styles tab sends, keeps a style in use")
  @WithMockUser(roles = "ADMIN")
  void putWithoutCartographyKeepsStyleInUse() throws Exception {
    mvc.perform(
            put(styleUri(usedStyle))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"used\",\"title\":\"Edited\",\"defaultStyle\":false}"))
        .andExpect(status().is2xxSuccessful());

    entityManager.flush();
    assertStyleOn(source, usedStyle);
  }

  @Test
  @DisplayName("PATCH of the name on the same layer still renames the nodes")
  @WithMockUser(roles = "ADMIN")
  void patchRenameCascadesToNodes() throws Exception {
    mvc.perform(
            patch(styleUri(usedStyle))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"renamed\"}"))
        .andExpect(status().is2xxSuccessful());

    entityManager.flush();
    entityManager.clear();
    assertThat(treeNodeRepository.existsByCartographyIdAndStyle(source.getId(), "renamed"))
        .isTrue();
  }

  private static Cartography cartography(String name, Service service) {
    return Cartography.builder()
        .type("I")
        .name(name)
        .layers(List.of("layer"))
        .queryableFeatureAvailable(false)
        .queryableFeatureEnabled(false)
        .service(service)
        .availabilities(Collections.emptySet())
        .blocked(false)
        .build();
  }

  private static String styleUri(CartographyStyle style) {
    return "/api/cartography-styles/" + style.getId();
  }

  private static String cartographyUri(Cartography cartography) {
    return "http://localhost/api/cartographies/" + cartography.getId();
  }

  /** Drops the request's unflushed changes, as the end of a refused request does. */
  private void assertStyleOn(Cartography cartography, CartographyStyle style) {
    entityManager.clear();
    assertThat(
            cartographyStyleRepository.existsByCartographyIdAndName(
                cartography.getId(), style.getName()))
        .isTrue();
  }
}
