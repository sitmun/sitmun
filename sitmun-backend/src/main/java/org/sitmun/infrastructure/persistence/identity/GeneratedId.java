package org.sitmun.infrastructure.persistence.identity;

import jakarta.persistence.GeneratedValue;
import jakarta.persistence.metamodel.EntityType;
import java.lang.reflect.AnnotatedElement;
import java.util.Optional;

/** Tells the entities whose id the database layer generates from those a client identifies. */
public final class GeneratedId {

  private GeneratedId() {}

  /** Returns the name of the entity's {@code @GeneratedValue} id, or empty when it has none. */
  public static Optional<String> of(EntityType<?> entity) {
    return entity.getSingularAttributes().stream()
        .filter(
            attribute ->
                attribute.isId()
                    && attribute.getJavaMember() instanceof AnnotatedElement member
                    && member.isAnnotationPresent(GeneratedValue.class))
        .map(attribute -> attribute.getName())
        .findFirst();
  }
}
