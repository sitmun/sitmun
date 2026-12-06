package org.sitmun.infrastructure.persistence.type.i18n;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Locale;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.Cartography;
import org.sitmun.domain.cartography.CartographyRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;

/**
 * Cache-miss path of {@link TranslationService}: no request, so no {@link TranslationCache}, and
 * the repository query runs. A row of an entity whose name extends the target's name (here {@code
 * CartographyStyle} for {@code Cartography}) with the same element id must not be applied.
 */
@SpringBootTest
@Transactional
@DisplayName("TranslationService entity prefix on the repository fallback")
class TranslationServiceEntityPrefixTest {

  @Autowired private TranslationService translationService;
  @Autowired private TranslationRepository translationRepository;
  @Autowired private LanguageRepository languageRepository;
  @Autowired private CartographyRepository cartographyRepository;

  @BeforeEach
  void setUp() {
    RequestContextHolder.resetRequestAttributes();
    LocaleContextHolder.setLocale(Locale.forLanguageTag("es"));
  }

  @AfterEach
  void tearDown() {
    LocaleContextHolder.resetLocaleContext();
  }

  @Test
  @DisplayName("ignores rows of an entity whose name starts with the target entity name")
  void ignoresRowsOfLongerEntityName() {
    Language es = languageRepository.findByShortname("es").orElseThrow();
    Cartography cartography = cartographyRepository.findAll().get(0);
    translationRepository.save(
        Translation.builder()
            .element(cartography.getId())
            .column("Cartography.name")
            .language(es)
            .translation("Nombre de la capa")
            .build());
    translationRepository.save(
        Translation.builder()
            .element(cartography.getId())
            .column("CartographyStyle.title")
            .language(es)
            .translation("Título del estilo")
            .build());

    translationService.updateInternationalization(cartography);

    assertThat(cartography.getName()).isEqualTo("Nombre de la capa");
  }
}
