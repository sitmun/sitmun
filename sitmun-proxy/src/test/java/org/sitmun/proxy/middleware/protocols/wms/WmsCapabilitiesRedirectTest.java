package org.sitmun.proxy.middleware.protocols.wms;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.sitmun.proxy.middleware.protocols.http.HttpClientFactoryService;
import org.sitmun.proxy.middleware.protocols.http.HttpRequestExecutor;
import org.sitmun.proxy.middleware.service.RequestExecutorResponseImpl;

/** #502: capabilities reached through any redirect advertise the proxy, not the target. */
@DisplayName("WMS capabilities behind an upstream redirect")
class WmsCapabilitiesRedirectTest {

  private static final String PROXY_URL = "https://proxy.sitmun.org/middleware/proxy/3/66/WMS/4";
  private static final String QUERY = "?SERVICE=WMS&REQUEST=GetCapabilities";

  private MockWebServer upstream;

  @BeforeEach
  void start() throws IOException {
    upstream = new MockWebServer();
    upstream.start(InetAddress.getByName("127.0.0.1"), 0);
  }

  @AfterEach
  void stop() throws IOException {
    upstream.shutdown();
  }

  @ParameterizedTest(name = "{0} via {1} client")
  @CsvSource({
    "300, safe",
    "301, safe",
    "302, safe",
    "303, safe",
    "307, safe",
    "308, safe",
    "300, unsafe",
    "301, unsafe",
    "302, unsafe",
    "303, unsafe",
    "307, unsafe",
    "308, unsafe"
  })
  void rewritesTheRedirectTarget(int status, String client) {
    String published = upstream.url("/servei/topografia/wms").toString();
    String target = upstream.url("/geoserveis/topografia/MapServer/WMSServer").toString();
    upstream.enqueue(new MockResponse().setResponseCode(status).setHeader("Location", target));
    upstream.enqueue(
        new MockResponse()
            .setHeader("Content-Type", "application/xml")
            .setBody("<Get><OnlineResource xlink:href=\"" + target + "?\"/></Get>"));

    HttpRequestExecutor executor =
        new HttpRequestExecutor(
            PROXY_URL,
            new HttpClientFactoryService("unsafe".equals(client) ? List.of("*") : List.of()));
    executor.setUrl(published + QUERY);
    RequestExecutorResponseImpl<?> response = (RequestExecutorResponseImpl<?>) executor.execute();
    new WmsCapabilitiesResponseDecorator(new WmsCapabilitiesProperties())
        .addBehavior(
            response,
            WmsPayloadDto.builder()
                .uri(published + QUERY)
                .method("GET")
                .parameters(Map.of("REQUEST", "GetCapabilities", "SERVICE", "WMS"))
                .build());

    assertThat(upstream.getRequestCount()).isEqualTo(2);
    assertThat(new String((byte[]) response.getBody(), StandardCharsets.UTF_8))
        .doesNotContain(target)
        .contains("<OnlineResource xlink:href=\"" + PROXY_URL + "?\"/>");
  }
}
