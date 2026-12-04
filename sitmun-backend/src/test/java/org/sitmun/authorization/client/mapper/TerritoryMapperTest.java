package org.sitmun.authorization.client.mapper;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.domain.territory.Territory;

@DisplayName("TerritoryMapper")
class TerritoryMapperTest {

  @Test
  @DisplayName("maps the territory description for the viewer territory page")
  void mapsDescription() {
    Territory territory =
        Territory.builder().id(7).name("Montseny").description("Natural park").build();

    assertThat(TerritoryMapper.INSTANCE.map(territory).getDescription()).isEqualTo("Natural park");
  }
}
