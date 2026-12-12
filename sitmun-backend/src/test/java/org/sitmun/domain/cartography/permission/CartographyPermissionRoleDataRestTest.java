package org.sitmun.domain.cartography.permission;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@DisplayName("Layer permission role links")
class CartographyPermissionRoleDataRestTest {

  private static final String LINKS = "http://localhost/api/cartography-group-roles";

  @Autowired private MockMvc mvc;

  @Test
  @DisplayName("PATCH from the admin origin changes the access of an existing link")
  @WithMockUser(roles = "ADMIN")
  void patchChangesAccessOfExistingLink() throws Exception {
    String list =
        mvc.perform(get(LINKS))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String self = JsonPath.read(list, "$._embedded.cartography-group-roles[0]._links.self.href");
    String id = self.substring(self.lastIndexOf('/') + 1);
    String access =
        CartographyPermissionRole.READ.equals(
                JsonPath.read(list, "$._embedded.cartography-group-roles[0].access"))
            ? CartographyPermissionRole.READ_WRITE
            : CartographyPermissionRole.READ;

    mvc.perform(
            patch(self)
                .header(HttpHeaders.ORIGIN, "http://localhost:4200")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"id\":\""
                        + id
                        + "\",\"_links\":{\"self\":{\"href\":\"/backend/api/cartography-group-roles/"
                        + id
                        + "\"}},\"access\":\""
                        + access
                        + "\"}"))
        .andExpect(status().is2xxSuccessful());

    mvc.perform(get(self)).andExpect(status().isOk()).andExpect(jsonPath("$.access").value(access));
  }
}
