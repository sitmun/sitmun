package org.sitmun.infrastructure.persistence.identity;

import jakarta.persistence.EntityManager;
import org.springframework.beans.PropertyAccessorFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.data.rest.core.event.AbstractRepositoryEventListener;
import org.springframework.stereotype.Component;

/**
 * Clears the generated id a client sends when it creates an entity. With the id, the repository
 * would merge the body into the row that already has it, and only the create rules would run.
 *
 * <p>Runs before every other listener, so validators and handlers see an entity without id.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class PostedIdEventListener extends AbstractRepositoryEventListener<Object> {

  private final EntityManager entityManager;

  public PostedIdEventListener(EntityManager entityManager) {
    this.entityManager = entityManager;
  }

  @Override
  protected void onBeforeCreate(Object entity) {
    GeneratedId.of(entityManager.getMetamodel().entity(entity.getClass()))
        .ifPresent(
            id -> PropertyAccessorFactory.forDirectFieldAccess(entity).setPropertyValue(id, null));
  }
}
