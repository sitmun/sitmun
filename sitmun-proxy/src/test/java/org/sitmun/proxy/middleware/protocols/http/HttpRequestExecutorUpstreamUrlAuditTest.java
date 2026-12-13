package org.sitmun.proxy.middleware.protocols.http;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

/** The upstream URL the proxy builds from the backend payload. */
class HttpRequestExecutorUpstreamUrlAuditTest {

  private static HttpRequestExecutor executor(String url, Map<String, String> parameters) {
    HttpRequestExecutor executor =
        new HttpRequestExecutor("https://proxy.example", Mockito.mock(HttpClient.class));
    executor.setUrl(url);
    executor.setParameters(parameters);
    return executor;
  }

  @Test
  @DisplayName("F9: an upstream path with a dot segment is refused before it is sent")
  void dotSegmentDoesNotLeaveConfiguredPath() throws Exception {
    HttpClient client = Mockito.mock(HttpClient.class);
    for (String expanded :
        List.of(
            "https://api.example/stops/Stopcode/..",
            "https://api.example/stops/%2E%2E/x",
            "https://api.example/stops/./x")) {
      HttpRequestExecutor executor = new HttpRequestExecutor("https://proxy.example", client);
      executor.setUrl(expanded);

      assertThat(executor.execute().asResponseEntity().getStatusCode().value())
          .as(expanded)
          .isEqualTo(400);
    }
    Mockito.verifyNoInteractions(client);
  }

  @Test
  @DisplayName("F10: an encoded value in the service URL query reaches upstream unchanged")
  void serviceUrlQueryNotEncodedTwice() {
    String url = "https://maps.example/cgi-bin/mapserv?map=%2Fmaps%2Fa.map";
    String sent = executor(url, Map.of("REQUEST", "GetMap")).getUrl();

    assertThat(sent).contains("map=%2Fmaps%2Fa.map").doesNotContain("%252F");
  }

  @Test
  @DisplayName("A payload key that differs in case from a service URL key is sent as well")
  void caseVariantKeyIsAddedNextToServiceUrlKey() {
    String url = "https://maps.example/cgi-bin/mapserv?map=/maps/a.map";
    String sent = executor(url, Map.of("MAP", "/etc/b.map")).getUrl();

    assertThat(sent).contains("map=/maps/a.map").contains("MAP=/etc/b.map");
  }

  @Test
  @DisplayName("';' in a value reaches upstream unencoded")
  void semicolonStaysRaw() {
    String sent =
        executor("https://maps.example/wms", Map.of("FORMAT_OPTIONS", "dpi:96;layout:x")).getUrl();

    assertThat(sent).contains("FORMAT_OPTIONS=dpi:96;layout:x");
  }
}
