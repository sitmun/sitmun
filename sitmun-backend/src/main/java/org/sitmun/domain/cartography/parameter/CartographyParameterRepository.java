package org.sitmun.domain.cartography.parameter;

import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;
import org.springframework.data.rest.core.annotation.RestResource;

@Tag(name = "cartography parameter")
@RepositoryRestResource(
    collectionResourceRel = "cartography-parameters",
    itemResourceRel = "cartography-parameter",
    path = "cartography-parameters")
public interface CartographyParameterRepository
    extends org.springframework.data.jpa.repository.JpaRepository<CartographyParameter, Integer> {

  @RestResource(exported = false)
  List<CartographyParameter> findByCartography_IdAndType(Integer cartographyId, String type);

  @RestResource(exported = false)
  List<CartographyParameter> findByCartography_Service_IdAndType(Integer serviceId, String type);
}
