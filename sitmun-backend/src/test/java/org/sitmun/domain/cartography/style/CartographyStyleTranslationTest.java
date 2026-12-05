package org.sitmun.domain.cartography.style;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.infrastructure.persistence.type.i18n.LanguageRepository;
import org.sitmun.infrastructure.persistence.type.i18n.Translation;
import org.sitmun.infrastructure.persistence.type.i18n.TranslationRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("CartographyStyle title and description translations")
class CartographyStyleTranslationTest {

  @Autowired private MockMvc mvc;
  @Autowired private CartographyRepository cartographyRepository;
  @Autowired private CartographyStyleRepository cartographyStyleRepository;
  @Autowired private LanguageRepository languageRepository;
  @Autowired private TranslationRepository translationRepository;

  @Test
  @DisplayName("GET: lang returns the translated title and description")
  @WithMockUser(roles = "ADMIN")
  void titleAndDescriptionAreTranslated() throws Exception {
    var style =
        cartographyStyleRepository.saveAndFlush(
            CartographyStyle.builder()
                .cartography(cartographyRepository.findById(10001).orElseThrow())
                .name("e2e-translated")
                .title("Full symbology")
                .description("The server default rendering")
                .defaultStyle(false)
                .build());
    var spanish = languageRepository.findByShortname("es").orElseThrow();
    var translations =
        translationRepository.saveAllAndFlush(
            List.of(
                Translation.builder()
                    .element(style.getId())
                    .column("CartographyStyle.title")
                    .language(spanish)
                    .translation("Simbología completa")
                    .build(),
                Translation.builder()
                    .element(style.getId())
                    .column("CartographyStyle.description")
                    .language(spanish)
                    .translation("La representación por defecto del servidor")
                    .build()));
    try {
      mvc.perform(get("/api/cartography-styles/{id}", style.getId()).param("lang", "es"))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.title").value("Simbología completa"))
          .andExpect(jsonPath("$.description").value("La representación por defecto del servidor"));

      mvc.perform(get("/api/cartography-styles/{id}", style.getId()))
          .andExpect(status().isOk())
          .andExpect(jsonPath("$.title").value("Full symbology"));
    } finally {
      translationRepository.deleteAll(translations);
      cartographyStyleRepository.delete(style);
    }
  }
}
