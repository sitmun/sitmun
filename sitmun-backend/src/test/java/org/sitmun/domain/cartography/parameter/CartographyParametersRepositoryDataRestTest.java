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
  @DisplayName("POST: field settings round-trip, keeping true flags only")
  @WithMockUser(roles = "ADMIN")
  void fieldSettingsRoundTrip() throws Exception {
    String location =
        mvc.perform(
                post("/api/cartography-parameters")
                    .content(
                        """
                        {"value":"Owner","name":"owner","type":"INFO",
                         "options":{"show":true,"edit":false},
                         "cartography":"http://localhost/api/cartographies/10001"}"""))
            .andExpect(status().isCreated())
            .andReturn()
            .getResponse()
            .getHeader("Location");
    assertNotNull(location);
    mvc.perform(get(location))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.options.show").value(true))
        .andExpect(jsonPath("$.options.edit").doesNotExist());
    mvc.perform(delete(location)).andExpect(status().isNoContent());
  }

  @Test
  @DisplayName("GET: field settings are for admins only")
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
