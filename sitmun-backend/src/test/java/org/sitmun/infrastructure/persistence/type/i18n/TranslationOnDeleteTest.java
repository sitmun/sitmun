package org.sitmun.infrastructure.persistence.type.i18n;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.style.CartographyStyle;
import org.sitmun.domain.cartography.style.CartographyStyleRepository;
import org.sitmun.domain.tree.Tree;
import org.sitmun.domain.tree.TreeRepository;
import org.sitmun.domain.tree.node.TreeNode;
import org.sitmun.domain.tree.node.TreeNodeRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@WithMockUser(roles = "ADMIN")
@DisplayName("Deleting an entity deletes its translations")
class TranslationOnDeleteTest {

  @Autowired private MockMvc mvc;
  @Autowired private CartographyRepository cartographyRepository;
  @Autowired private CartographyStyleRepository cartographyStyleRepository;
  @Autowired private CartographyParameterRepository cartographyParameterRepository;
  @Autowired private TreeRepository treeRepository;
  @Autowired private TreeNodeRepository treeNodeRepository;
  @Autowired private LanguageRepository languageRepository;
  @Autowired private TranslationRepository translationRepository;

  private final List<Translation> created = new ArrayList<>();

  @AfterEach
  void removeLeftovers() {
    created.stream()
        .map(Translation::getId)
        .filter(translationRepository::existsById)
        .forEach(translationRepository::deleteById);
  }

  @Test
  @DisplayName("DELETE a layer style removes its translations")
  void deletingStyleRemovesItsTranslations() throws Exception {
    var style = newStyle(cartographyRepository.findById(10001).orElseThrow());
    translate(style.getId(), "CartographyStyle.title", "CartographyStyle.description");

    mvc.perform(delete("/api/cartography-styles/{id}", style.getId()))
        .andExpect(status().isNoContent());

    assertThat(translationsOf(style.getId(), "CartographyStyle.")).isEmpty();
  }

  @Test
  @DisplayName("DELETE a layer removes its translations and those of its styles and parameters")
  void deletingLayerRemovesCascadedTranslations() throws Exception {
    var template = cartographyRepository.findById(10001).orElseThrow();
    var layer =
        cartographyRepository.saveAndFlush(
            Cartography.builder()
                .name("orphan-translations")
                .layers(List.of("layer"))
                .queryableFeatureAvailable(false)
                .queryableFeatureEnabled(false)
                .service(template.getService())
                .build());
    var style = newStyle(layer);
    var parameter =
        cartographyParameterRepository.saveAndFlush(
            CartographyParameter.builder()
                .cartography(layer)
                .name("field")
                .value("Field")
                .type("INFO")
                .format("T")
                .build());
    translate(layer.getId(), "Cartography.name", "Cartography.description");
    translate(style.getId(), "CartographyStyle.title");
    translate(parameter.getId(), "CartographyParameter.value");
    var otherEntitySameId = translate(layer.getId(), "CartographyStyle.title").get(0);

    mvc.perform(delete("/api/cartographies/{id}", layer.getId())).andExpect(status().isNoContent());

    assertThat(translationsOf(layer.getId(), "Cartography.")).isEmpty();
    assertThat(translationsOf(style.getId(), "CartographyStyle.")).isEmpty();
    assertThat(translationsOf(parameter.getId(), "CartographyParameter.")).isEmpty();
    assertThat(translationRepository.existsById(otherEntitySameId.getId())).isTrue();
  }

  @Test
  @DisplayName("DELETE a tree removes its translations and those of its nodes")
  void deletingTreeRemovesNodeTranslations() throws Exception {
    var tree = treeRepository.saveAndFlush(Tree.builder().name("orphan-translations").build());
    var node =
        treeNodeRepository.saveAndFlush(TreeNode.builder().tree(tree).name("folder").build());
    translate(tree.getId(), "Tree.name");
    translate(node.getId(), "TreeNode.name", "TreeNode.description");

    mvc.perform(delete("/api/trees/{id}", tree.getId())).andExpect(status().isNoContent());

    assertThat(translationsOf(tree.getId(), "Tree.")).isEmpty();
    assertThat(translationsOf(node.getId(), "TreeNode.")).isEmpty();
  }

  private CartographyStyle newStyle(Cartography layer) {
    return cartographyStyleRepository.saveAndFlush(
        CartographyStyle.builder()
            .cartography(layer)
            .name("orphan-translations")
            .title("Title")
            .description("Description")
            .defaultStyle(false)
            .build());
  }

  private List<Translation> translate(Integer element, String... columns) {
    var spanish = languageRepository.findByShortname("es").orElseThrow();
    var saved =
        translationRepository.saveAllAndFlush(
            java.util.Arrays.stream(columns)
                .map(
                    column ->
                        Translation.builder()
                            .element(element)
                            .column(column)
                            .language(spanish)
                            .translation("es " + column)
                            .build())
                .toList());
    created.addAll(saved);
    return saved;
  }

  private List<Translation> translationsOf(Integer element, String columnPrefix) {
    return translationRepository.findByElementAndColumnStartingWith(element, columnPrefix);
  }
}
