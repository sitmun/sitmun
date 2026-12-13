package org.sitmun.proxy.middleware.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import okhttp3.MediaType;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.sitmun.proxy.middleware.dto.ConfigProxyDto;
import org.sitmun.proxy.middleware.protocols.http.HttpClient;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddApiKeyHeaders;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddBasicSecurity;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddBody;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddEndpoint;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddHeaderSecurity;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestDecoratorAddQueryParamSecurity;
import org.sitmun.proxy.middleware.protocols.wms.WmsPayloadDto;
import org.sitmun.proxy.middleware.servicecheck.ProxyServiceCheckProperties;
import org.sitmun.proxy.middleware.servicecheck.ProxyServiceCheckReporter;
import org.sitmun.proxy.middleware.usage.ProxyUsage;
import org.sitmun.proxy.middleware.usage.ProxyUsageProperties;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestTemplate;
import tools.jackson.databind.ObjectMapper;

/**
 * The one fact the request policy rests on: the upstream request is built from the backend's
 * answer, not from the client's request.
 */
class UpstreamFromBackendOnlyAuditTest {

  @Test
  @DisplayName("Client keys, body and token never reach upstream unless the backend returns them")
  void upstreamComesFromBackendAnswerOnly() throws Exception {
    HttpClient httpClient = mock(HttpClient.class);
    ArgumentCaptor<Request> sent = ArgumentCaptor.forClass(Request.class);
    when(httpClient.executeRequest(sent.capture()))
        .thenAnswer(
            call ->
                new Response.Builder()
                    .request(call.getArgument(0))
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(ResponseBody.create("ok", MediaType.get("text/plain")))
                    .build());
    RequestExecutorService executor =
        new RequestExecutorService(
            new RequestExecutorFactory(httpClient),
            List.of(
                new HttpRequestDecoratorAddEndpoint(),
                new HttpRequestDecoratorAddBody(),
                new HttpRequestDecoratorAddBasicSecurity(),
                new HttpRequestDecoratorAddHeaderSecurity(),
                new HttpRequestDecoratorAddQueryParamSecurity(),
                new HttpRequestDecoratorAddApiKeyHeaders()),
            List.of(),
            mock(ProxyServiceCheckReporter.class),
            mock(ProxyServiceCheckProperties.class),
            mock(ProxyUsage.class),
            mock(ProxyUsageProperties.class));
    Map<String, String> backendParameters = new LinkedHashMap<>();
    backendParameters.put("REQUEST", "GetMap");
    backendParameters.put("LAYERS", "a");
    WmsPayloadDto payload =
        WmsPayloadDto.builder()
            .uri("https://upstream.example/wms")
            .method("GET")
            .parameters(backendParameters)
            .build();
    RestTemplate restTemplate = mock(RestTemplate.class);
    when(restTemplate.exchange(
            eq("http://backend/api/config/proxy"),
            eq(HttpMethod.POST),
            any(HttpEntity.class),
            eq(ConfigProxyDto.class)))
        .thenReturn(
            ResponseEntity.ok(ConfigProxyDto.builder().type("WMS").payload(payload).build()));
    RequestConfigurationService service =
        new RequestConfigurationService(restTemplate, executor, new ObjectMapper());
    ReflectionTestUtils.setField(service, "configUrl", "http://backend/api/config/proxy");
    ReflectionTestUtils.setField(service, "secret", "s");

    MultiValueMap<String, String> client = new LinkedMultiValueMap<>();
    client.add("REQUEST", "GetMap");
    client.add("LAYERS", "a");
    client.add("SLD", "http://attacker.example/s.xml");
    service.doRequest(
        1, 2, "WMS", 3, "client-token", client, "http://attacker.example/proxy", "<GetMap/>");

    Request upstream = sent.getValue();
    assertThat(upstream.url().host()).isEqualTo("upstream.example");
    assertThat(upstream.url().queryParameterNames()).containsExactlyInAnyOrder("REQUEST", "LAYERS");
    assertThat(upstream.method()).isEqualTo("GET");
    assertThat(upstream.body()).isNull();
    assertThat(upstream.headers().toString()).doesNotContain("client-token");
  }
}
