package org.sitmun.authorization.proxy.protocols.wms;

import com.fasterxml.jackson.annotation.JsonTypeName;
import java.util.List;
import java.util.Map;
import lombok.Builder;
import lombok.Getter;
import lombok.Setter;
import org.sitmun.authorization.proxy.dto.HttpPayloadDto;
import org.sitmun.authorization.proxy.dto.HttpSecurityDto;

@Getter
@Setter
@JsonTypeName("OgcWmsPayload")
public class WmsPayloadDto extends HttpPayloadDto {

  /**
   * The fields a GetFeatureInfo response may keep, besides the geometry; null when the layer has no
   * field rules. The middleware strips every other property.
   */
  private List<String> fields;

  /**
   * The fields a DescribeFeatureType response may list, besides the geometry; null when the layer
   * has no field rules. The middleware removes every other property from the schema.
   */
  private List<String> schemaFields;

  public WmsPayloadDto() {}

  @Builder
  public WmsPayloadDto(
      List<String> vary,
      String uri,
      String method,
      Map<String, String> parameters,
      HttpSecurityDto security,
      String body) {
    super(vary, uri, method, parameters, security, body);
  }
}
