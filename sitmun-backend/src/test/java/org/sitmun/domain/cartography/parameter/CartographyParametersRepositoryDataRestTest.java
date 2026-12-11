package org.sitmun.domain.cartography.parameter;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.util.UriTemplate;

@SpringBootTest
@AutoConfigureMockMvc
@DisplayName("CartographyParameters Repository Data REST test")
class CartographyParametersRepositoryDataRestTest {

  @Autowired private MockMvc mvc;

  @Test
  @DisplayName("POST: Create a CartographyParameter")
  @WithMockUser(roles = "ADMIN")
  void newCartographyParametersCanBePosted() throws Exception {
    String content =
        """
        {
        "value":"test",
        "name":"test",
        "format":"I",
        "order":null,
        "type":"INFO",
        "cartography":"http://localhost/api/cartographies/10001"
        }""";

    String location =
        mvc.perform(post("/api/cartography-parameters").content(content))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.name").value("test"))
            .andReturn()
            .getResponse()
            .getHeader("Location");

    assertNotNull(location);
    String id =
        new UriTemplate("http://localhost/api/cartography-parameters/{id}")
            .match(location)
            .get("id");

    mvc.perform(get("/api/cartography-parameters/{id}/cartography", id))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(10001));

    mvc.perform(delete("/api/cartography-parameters/{id}", id)).andExpect(status().isNoContent());
  }

  @Test
  @DisplayName("POST: new cartography parameter requires a cartography link")
  @WithMockUser(roles = "ADMIN")
  void newCartographyParameterRequiresCartographyLink() throws Exception {
    String content =
        """
        {
         "value":"test",
         "name":"test",
         "format":"I",
         "order":null,
         "type":"INFO"
         }
        """;

    mvc.perform(post("/api/cartography-parameters?lang=EN").content(content))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].field").value("cartography"))
        .andExpect(jsonPath("$.errors[0].message").value("must not be null"));
  }

  @Test
  @DisplayName("POST: field settings round-trip; an unknown variable or set on is refused")
  @WithMockUser(roles = "ADMIN")
  void fieldSettingsAreValidated() throws Exception {
    String template =
        """
        {"value":"Owner","name":"owner","type":"INFO",
         "options":{"show":true,"edit":false,"default":"%s","setOn":"%s"},
         "cartography":"http://localhost/api/cartographies/10001"}""";

    String location =
        mvc.perform(
                post("/api/cartography-parameters")
                    .content(template.formatted("#{USER_NAME}", "createAndUpdate")))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse()
            .getHeader("Location");
    assertNotNull(location);
    mvc.perform(get(location))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.options.show").value(true))
        .andExpect(jsonPath("$.options.edit").doesNotExist())
        .andExpect(jsonPath("$.options.default").value("#{USER_NAME}"))
        .andExpect(jsonPath("$.options.setOn").value("createAndUpdate"));
    mvc.perform(delete(location)).andExpect(status().isNoContent());

    mvc.perform(
            post("/api/cartography-parameters")
                .content(template.formatted("#{NO_SUCH_VARIABLE}", "create")))
        .andExpect(status().isBadRequest());
    mvc.perform(post("/api/cartography-parameters").content(template.formatted("fixed", "always")))
        .andExpect(status().isBadRequest());
  }

  @Test
  @DisplayName("GET: field settings, defaults included, are for admins only")
  @WithMockUser(roles = "USER")
  void fieldSettingsAreHiddenFromUsers() throws Exception {
    mvc.perform(get("/api/cartography-parameters")).andExpect(status().isForbidden());
    mvc.perform(get("/api/cartographies/10001/parameters")).andExpect(status().isForbidden());
  }

  @Test
  @DisplayName("GET: field settings are hidden from anonymous requests")
  void fieldSettingsAreHiddenFromAnonymous() throws Exception {
    mvc.perform(get("/api/cartography-parameters")).andExpect(status().isUnauthorized());
  }
}
