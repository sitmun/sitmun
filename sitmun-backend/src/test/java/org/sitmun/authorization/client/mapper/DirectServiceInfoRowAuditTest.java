package org.sitmun.authorization.client.mapper;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;
import org.sitmun.authorization.client.dto.ServiceDto;
import org.sitmun.domain.service.Service;
import org.sitmun.domain.service.parameter.ServiceParameter;

/**
 * A direct (not proxied) service is called by the viewer, never by the proxy, so the profile is the
 * only way a service row reaches its requests. The required behaviour: such a row reaches the
 * viewer.
 */
@Disabled(
    "1.4.0: the viewer cannot apply a row per operation yet, so 1.3.1 keeps the 1.3.0 profile")
class DirectServiceInfoRowAuditTest {

  private final ProfileMapper mapper = Mappers.getMapper(ProfileMapper.class);

  @Test
  @DisplayName("An INFO row on a direct WMS service reaches the viewer profile")
  void infoRowOnDirectServiceIsPublished() {
    Service service =
        Service.builder()
            .id(166)
            .name("Direct WMS")
            .serviceURL("https://sitmun.example/wms")
            .type("WMS")
            .isProxied(false)
            .build();
    service.setParameters(
        Set.of(
            ServiceParameter.builder()
                .id(1)
                .type("INFO")
                .name("INFO_FORMAT")
                .value("text/html")
                .service(service)
                .build(),
            ServiceParameter.builder()
                .id(2)
                .type("WMS")
                .name("FORMAT")
                .value("image/png")
                .service(service)
                .build()));

    ServiceDto dto = mapper.map(service);

    assertThat(dto.getParameters()).containsEntry("FORMAT", "image/png");
    assertThat(dto.getParameters()).containsEntry("INFO_FORMAT", "text/html");
  }
}
