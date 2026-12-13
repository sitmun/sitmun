package org.sitmun.authorization.proxy.dto;

import java.util.Map;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public abstract class HttpPayloadDto extends PayloadDto {

  private String uri;
  private String method;
  private Map<String, String> parameters;
  private HttpSecurityDto security;
  private String body;

  /** The media type of {@link #body} sent upstream: XML for an OGC body, JSON for an API task. */
  private String contentType;

  protected HttpPayloadDto() {}

  protected HttpPayloadDto(
      String uri,
      String method,
      Map<String, String> parameters,
      HttpSecurityDto security,
      String body) {
    this.uri = uri;
    this.method = method;
    this.parameters = parameters;
    this.security = security;
    this.body = body;
  }
}
