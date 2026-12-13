package org.sitmun.authorization.proxy.decorators;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.exception.BadRequestException;
import org.sitmun.authorization.proxy.protocols.wms.WmsPayloadDto;

class WmtsTemplateAuditTest {

  @Test
  @DisplayName("F9: a client value cannot add a dot segment to a service URL template")
  void serviceTemplateValueCannotAddDotSegment() {
    WmsPayloadDto payload =
        WmsPayloadDto.builder()
            .uri("https://tiles.example/wmts/{TileMatrixSet}/{TileMatrix}/{TileRow}/{TileCol}.png")
            .method("GET")
            .parameters(new HashMap<>())
            .build();

    Map<String, String> values =
        Map.of(
            "REQUEST", "GetTile",
            "LAYER", "ortho",
            "TileMatrixSet", "g",
            "TileMatrix", "..",
            "TileRow", "..",
            "TileCol", "x");

    assertThatThrownBy(() -> new HttpUserParametrizationDecorator().apply(values, payload))
        .isInstanceOf(BadRequestException.class)
        .hasMessageContaining("dot segment");
  }
}
