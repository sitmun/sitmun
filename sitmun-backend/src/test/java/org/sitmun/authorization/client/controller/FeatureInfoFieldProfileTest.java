package org.sitmun.authorization.client.controller;

import static org.hamcrest.Matchers.hasItem;
import static org.sitmun.test.URIConstants.CONFIG_CLIENT_PROFILE_URI;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.cartography.CartographyRepository;
import org.sitmun.domain.cartography.parameter.CartographyParameter;
import org.sitmun.domain.cartography.parameter.CartographyParameterRepository;
import org.sitmun.domain.cartography.parameter.FeatureInfoFormatOptions;
import org.sitmun.infrastructure.persistence.type.i18n.LanguageRepository;
import org.sitmun.infrastructure.persistence.type.i18n.Translation;
import org.sitmun.infrastructure.persistence.type.i18n.TranslationRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("Client profile feature information fields")
class FeatureInfoFieldProfileTest {

  @Autowired private MockMvc mvc;
  @Autowired private CartographyRepository cartographyRepository;
  @Autowired private CartographyParameterRepository cartographyParameterRepository;
  @Autowired private LanguageRepository languageRepository;
  @Autowired private TranslationRepository translationRepository;

  @Test
  @DisplayName("GET: no INFO rows omits the field list")
  void omittedWhenEmpty() throws Exception {
    mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "es"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.layers[?(@.id=='layer/10003')].featureInfoFields").doesNotExist());
  }

  @Test
  @DisplayName("GET: lang returns the translated label and the original property name")
  void translatedLabelKeepsPropertyName() throws Exception {
    var cartography = cartographyRepository.findById(10001).orElseThrow();
    var code =
        cartographyParameterRepository.saveAndFlush(
            CartographyParameter.builder()
                .cartography(cartography)
                .name("code")
                .value("Code")
                .type("INFO")
                .format("T")
                .order(0)
                .build());
    var season =
        cartographyParameterRepository.saveAndFlush(
            CartographyParameter.builder()
                .cartography(cartography)
                .name("season")
                .value("Season")
                .type("INFO")
                .format("T")
                .order(2)
                .build());
    var spanish = languageRepository.findByShortname("es").orElseThrow();
    var translation =
        translationRepository.saveAndFlush(
            Translation.builder()
                .element(season.getId())
                .column("CartographyParameter.value")
                .language(spanish)
                .translation("Temporada")
                .build());
    try {
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "es"))
          .andExpect(status().isOk())
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].name", hasItem("code")))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].label", hasItem("Code")))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[1].name", hasItem("season")))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[1].label",
                  hasItem("Temporada")));

      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "en"))
          .andExpect(status().isOk())
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[1].label",
                  hasItem("Season")));
    } finally {
      translationRepository.delete(translation);
      cartographyParameterRepository.delete(season);
      cartographyParameterRepository.delete(code);
    }
  }

  @Test
  @DisplayName("GET: image field publishes max width and max height")
  void imageLimitsArePublished() throws Exception {
    var cartography = cartographyRepository.findById(10001).orElseThrow();
    var options = new FeatureInfoFormatOptions();
    options.setMaxWidth(240);
    options.setMaxHeight(160);
    var photo =
        cartographyParameterRepository.saveAndFlush(
            CartographyParameter.builder()
                .cartography(cartography)
                .name("lnkimatge")
                .value("Image")
                .type("INFO")
                .format("I")
                .order(0)
                .options(options)
                .build());
    try {
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001).param("lang", "es"))
          .andExpect(status().isOk())
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].name",
                  hasItem("lnkimatge")))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].maxWidth", hasItem(240)))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].maxHeight", hasItem(160)))
          .andExpect(
              jsonPath(
                  "$.layers[?(@.id=='layer/10001')].featureInfoFields[0].format", hasItem("I")));
    } finally {
      cartographyParameterRepository.delete(photo);
    }
  }

  @Test
  @DisplayName(
      "GET: field settings publish show, edit and required, and keep the default on the server")
  void fieldSettingsArePublished() throws Exception {
    var cartography = cartographyRepository.findById(10001).orElseThrow();
    var typed = new FeatureInfoFormatOptions();
    typed.setShow(true);
    typed.setEdit(true);
    typed.setRequired(true);
    var filled = new FeatureInfoFormatOptions();
    filled.setRequired(true);
    filled.setDefaultValue("#{USER_NAME}");
    filled.setSetOn("create");
    var code = save(cartography, "code", 0, typed);
    var owner = save(cartography, "owner", 1, filled);
    String layer = "$.layers[?(@.id=='layer/10001')].featureInfoFields";
    try {
      mvc.perform(get(CONFIG_CLIENT_PROFILE_URI, 10001, 10001))
          .andExpect(status().isOk())
          .andExpect(jsonPath(layer + "[0].show", hasItem(true)))
          .andExpect(jsonPath(layer + "[0].edit", hasItem(true)))
          .andExpect(jsonPath(layer + "[0].required", hasItem(true)))
          .andExpect(jsonPath(layer + "[1].name", hasItem("owner")))
          .andExpect(jsonPath(layer + "[1].show").isEmpty())
          .andExpect(jsonPath(layer + "[1].required").isEmpty())
          .andExpect(jsonPath(layer + "[1].default").isEmpty())
          .andExpect(jsonPath(layer + "[1].setOn").isEmpty());
    } finally {
      cartographyParameterRepository.delete(code);
      cartographyParameterRepository.delete(owner);
    }
  }

  private CartographyParameter save(
      org.sitmun.domain.cartography.Cartography cartography,
      String name,
      int order,
      FeatureInfoFormatOptions options) {
    return cartographyParameterRepository.saveAndFlush(
        CartographyParameter.builder()
            .cartography(cartography)
            .name(name)
            .value(name)
            .type("INFO")
            .order(order)
            .options(options)
            .build());
  }
}
