package org.sitmun.authorization.proxy.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import lombok.*;

@Getter
@Setter
@Builder
// lombok.config adds @ConstructorProperties, which would make the all-args constructor the JSON
// creator and bypass readParameters.
@NoArgsConstructor(onConstructor_ = @JsonCreator)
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

  @JsonProperty("cartographyId")
  private Integer cartographyId;

  @JsonProperty("method")
  private String method;

  @Setter(AccessLevel.NONE)
  private Map<String, String> parameters;

  /**
   * The first key the proxy sent with more than one value; answered as a 400 once access passes.
   * Never read from the client.
   */
  @JsonIgnore private String repeatedKey;

  @JsonProperty("requestBody")
  private String requestBody;

  /**
   * The client sent its keys as a form body; the proxy put them in {@link #parameters}, so they are
   * checked as KVP. Only the service setting decides how they go upstream.
   */
  @JsonProperty("form")
  private boolean form;

  /**
   * The upstream query the service validator resolved from the stored rules; the OGC payload is
   * built from it alone. Never read from the client.
   */
  @JsonIgnore private Map<String, String> upstreamParameters;

  /**
   * Why the service validator refused the request; answered as a 400. Never read from the client.
   */
  @JsonIgnore private String refusal;

  /**
   * Why the service validator turned the request down, for an admin who asks; never answered to the
   * client, which gets the 400 of {@link #refusal} or a bare 403.
   */
  @JsonIgnore private Denial denial;

  /** A code an admin client can tell apart and an English message naming the cause. */
  public record Denial(String code, String message) {}

  /**
   * The proxy sends each query key with every value it carried, so an exact-case repeat
   * (ENV=a&ENV=b) reaches the one-value-per-key guard. A plain string is one value.
   */
  /** Not a setter, so Jackson reads the wire only through {@link #readParameters}. */
  public void replaceParameters(Map<String, String> parameters) {
    this.parameters = parameters;
  }

  @JsonSetter("parameters")
  void readParameters(Map<String, Object> wire) {
    if (wire == null) {
      parameters = null;
      return;
    }
    parameters = new LinkedHashMap<>();
    wire.forEach(
        (key, value) -> {
          if (value instanceof List<?> values) {
            if (values.size() > 1 && repeatedKey == null) {
              repeatedKey = key;
            }
            parameters.put(key, values.isEmpty() ? null : Objects.toString(values.get(0), null));
          } else {
            parameters.put(key, value == null ? null : value.toString());
          }
        });
  }
}
