package org.sitmun.proxy.middleware.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import java.util.Map;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class ConfigProxyRequestDto {

  @JsonProperty("appId")
  private int appId;

  @JsonProperty("terId")
  private int terId;

  @JsonProperty("type")
  private String type;

  @JsonProperty("typeId")
  private int typeId;

  @JsonProperty("method")
  private String method;

  /** Every value of each query key, so the backend can refuse a repeated key. */
  @JsonProperty("parameters")
  private Map<String, List<String>> parameters;

  @JsonProperty("requestBody")
  private String requestBody;

  @JsonProperty("cartographyId")
  private Integer cartographyId;

  /**
   * The client sent its keys as a form body. They are in {@link #parameters}, checked as KVP, and
   * the backend decides how they go upstream.
   */
  @JsonProperty("form")
  private boolean form;
}
