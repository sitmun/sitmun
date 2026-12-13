package org.sitmun.proxy.middleware.controllers;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.net.URI;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.sitmun.proxy.middleware.service.RequestConfigurationService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.util.MultiValueMap;

/**
 * What the proxy hands to the backend policy for a hostile query string or body. The backend sees
 * exactly this map and body, and the upstream request is built only from the backend's answer.
 */
@WebMvcTest(ProxyMiddlewareController.class)
class ProxyRequestSurfaceAuditTest {

  @Autowired private MockMvc mockMvc;

  @MockitoBean private RequestConfigurationService requestConfigurationService;

  @SuppressWarnings("unchecked")
  private MultiValueMap<String, String> paramsFor(String uri) throws Exception {
    mockMvc.perform(get(URI.create(uri)));
    ArgumentCaptor<MultiValueMap<String, String>> params =
        ArgumentCaptor.forClass(MultiValueMap.class);
    verify(requestConfigurationService)
        .doRequest(
            anyInt(),
            anyInt(),
            anyString(),
            anyInt(),
            isNull(),
            params.capture(),
            anyString(),
            isNull());
    return params.getValue();
  }

  @Test
  @DisplayName("A repeated key reaches the backend with every value, so the backend refuses it")
  void duplicateKeyKeepsEveryValue() throws Exception {
    assertThat(paramsFor("/proxy/1/2/WMS/3?REQUEST=GetMap&REQUEST=Transaction&LAYERS=a"))
        .containsEntry("REQUEST", List.of("GetMap", "Transaction"))
        .hasSize(2);
  }

  @Test
  @DisplayName("A percent-encoded key is decoded before the backend sees it")
  void encodedKeyIsDecoded() throws Exception {
    assertThat(paramsFor("/proxy/1/2/WMS/3?%52EQUEST=GetMap&%53LD=x"))
        .containsEntry("REQUEST", List.of("GetMap"))
        .containsEntry("SLD", List.of("x"));
  }

  @Test
  @DisplayName("&amp; and array syntax produce keys the policy does not list")
  void entityAndArrayKeysStayLiteral() throws Exception {
    assertThat(paramsFor("/proxy/1/2/WMS/3?REQUEST=GetMap&amp;SLD=x&LAYERS[]=a"))
        .containsKeys("amp;SLD", "LAYERS[]")
        .doesNotContainKey("SLD")
        .doesNotContainKey("LAYERS");
  }

  @Test
  @DisplayName("A multipart POST is refused before the backend is called")
  void multipartPostRefused() throws Exception {
    mockMvc
        .perform(
            post("/proxy/1/2/WFS/3")
                .contentType("multipart/form-data; boundary=b")
                .content(
                    "--b\r\nContent-Disposition: form-data; name=\"REQUEST\"\r\n\r\n"
                        + "Transaction\r\n--b--\r\n"))
        .andExpect(status().isUnsupportedMediaType());
    verifyNoInteractions(requestConfigurationService);
  }

  @SuppressWarnings("unchecked")
  private MultiValueMap<String, String> formParams(Integer cartographyId) {
    ArgumentCaptor<MultiValueMap<String, String>> params =
        ArgumentCaptor.forClass(MultiValueMap.class);
    verify(requestConfigurationService)
        .doFormRequest(
            eq(1),
            eq(2),
            eq("WFS"),
            eq(3),
            cartographyId == null ? isNull() : eq(cartographyId),
            isNull(),
            params.capture(),
            anyString());
    return params.getValue();
  }

  @Test
  @DisplayName("A form POST on an OGC service route reaches the backend as KVP, with no body")
  void formPostIsKvp() throws Exception {
    mockMvc
        .perform(
            post("/proxy/1/2/WFS/3?SERVICE=WFS")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .content("REQUEST=GetFeature&TYPENAMES=a&FILTER=%3CFilter%2F%3E"))
        .andExpect(status().is(not(415)));
    assertThat(formParams(null))
        .containsEntry("SERVICE", List.of("WFS"))
        .containsEntry("REQUEST", List.of("GetFeature"))
        .containsEntry("TYPENAMES", List.of("a"))
        .containsEntry("FILTER", List.of("<Filter/>"))
        .hasSize(4);
  }

  @Test
  @DisplayName("A form POST on the layer route reaches the backend as KVP for that layer")
  void formPostOnLayerRoute() throws Exception {
    mockMvc
        .perform(
            post("/proxy/1/2/WFS/3/4")
                .contentType("application/x-www-form-urlencoded; charset=UTF-8")
                .content("REQUEST=GetFeature&TYPENAME=a"))
        .andExpect(status().is(not(415)));
    assertThat(formParams(4)).containsEntry("TYPENAME", List.of("a"));
  }

  @Test
  @DisplayName("A key in both the query and the form reaches the backend twice, which refuses it")
  void formKeyRepeatedInQuery() throws Exception {
    mockMvc.perform(
        post("/proxy/1/2/WFS/3?REQUEST=GetFeature")
            .contentType(MediaType.APPLICATION_FORM_URLENCODED)
            .content("REQUEST=Transaction"));
    assertThat(formParams(null)).containsEntry("REQUEST", List.of("GetFeature", "Transaction"));
  }

  @Test
  @DisplayName("A form POST to a task route is refused: a task reads no form")
  void formPostToTaskRefused() throws Exception {
    for (String route : new String[] {"/proxy/1/2/SQL/3", "/proxy/1/2/API/3"}) {
      mockMvc
          .perform(post(route).contentType(MediaType.APPLICATION_FORM_URLENCODED).content("a=1"))
          .andExpect(status().isUnsupportedMediaType());
    }
    verifyNoInteractions(requestConfigurationService);
  }

  @Test
  @DisplayName("A form body over the size limit answers 413 before the backend is called")
  void formPostTooLarge() throws Exception {
    mockMvc
        .perform(
            post("/proxy/1/2/WFS/3")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .content("FILTER=" + "a".repeat(ProxyMiddlewareController.MAX_FORM_BYTES)))
        .andExpect(status().isPayloadTooLarge());
    verifyNoInteractions(requestConfigurationService);
  }

  @Test
  @DisplayName("A POST with no content type and no body is handled as a GET of its query")
  void emptyPostIsAGet() throws Exception {
    mockMvc.perform(post("/proxy/1/2/WFS/3?REQUEST=GetCapabilities"));
    verify(requestConfigurationService)
        .doRequest(
            anyInt(),
            anyInt(),
            anyString(),
            anyInt(),
            isNull(),
            eq(MultiValueMap.fromSingleValue(Map.of("REQUEST", "GetCapabilities"))),
            anyString(),
            isNull());
  }

  @Test
  @DisplayName("An XML POST body reaches the backend verbatim, whatever it contains")
  void xmlBodyReachesBackendVerbatim() throws Exception {
    String body = "REQUEST=Transaction&TYPENAME=x";
    mockMvc.perform(post("/proxy/1/2/WFS/3").contentType(MediaType.APPLICATION_XML).content(body));
    verify(requestConfigurationService)
        .doRequest(
            anyInt(), anyInt(), anyString(), anyInt(), isNull(), any(), anyString(), eq(body));
  }

  @Test
  @DisplayName("A text/xml body, with or without a charset, reaches the backend on both routes")
  void textXmlBodyReachesBackend() throws Exception {
    String body = "<wfs:GetFeature xmlns:wfs=\"http://www.opengis.net/wfs/2.0\"/>";
    mockMvc
        .perform(post("/proxy/1/2/WFS/3").contentType("text/xml; charset=UTF-8").content(body))
        .andExpect(status().is(not(415)));
    mockMvc
        .perform(post("/proxy/1/2/WFS/3/4").contentType(MediaType.TEXT_XML).content(body))
        .andExpect(status().is(not(415)));
    verify(requestConfigurationService)
        .doRequest(
            anyInt(), anyInt(), anyString(), anyInt(), isNull(), any(), anyString(), eq(body));
  }

  @Test
  @DisplayName("A JSON or text/plain body is refused before the backend is called")
  void jsonAndPlainTextRefused() throws Exception {
    for (String type : new String[] {"application/json", "text/plain"}) {
      mockMvc
          .perform(post("/proxy/1/2/WFS/3").contentType(type).content("<x/>"))
          .andExpect(status().isUnsupportedMediaType());
    }
    verifyNoInteractions(requestConfigurationService);
  }

  @Test
  @DisplayName("A JSON body reaches the backend verbatim on the API task route only")
  void jsonBodyOnApiTaskRoute() throws Exception {
    String body = "{\"text\":\"rambla\"}";
    mockMvc
        .perform(post("/proxy/1/2/API/3").contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().is(not(415)));
    verify(requestConfigurationService)
        .doRequest(anyInt(), anyInt(), eq("API"), anyInt(), isNull(), any(), anyString(), eq(body));
    mockMvc
        .perform(
            post("/proxy/1/2/api/3").contentType("application/json; charset=UTF-8").content(body))
        .andExpect(status().is(not(415)));
    for (String route :
        new String[] {"/proxy/1/2/SQL/3", "/proxy/1/2/WMS/3/4", "/proxy/1/2/API/3/4"}) {
      mockMvc
          .perform(post(route).contentType(MediaType.APPLICATION_JSON).content(body))
          .andExpect(status().isUnsupportedMediaType());
    }
  }
}
