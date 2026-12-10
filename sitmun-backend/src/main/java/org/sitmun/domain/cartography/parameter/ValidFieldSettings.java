package org.sitmun.domain.cartography.parameter;

import static java.lang.annotation.ElementType.TYPE;
import static java.lang.annotation.RetentionPolicy.RUNTIME;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import java.lang.annotation.Retention;
import java.lang.annotation.Target;

/**
 * A field default names only configured system variables, and {@code setOn} is {@code create} or
 * {@code createAndUpdate} and comes with a default.
 */
@Target(TYPE)
@Retention(RUNTIME)
@Constraint(validatedBy = FieldSettingsValidator.class)
public @interface ValidFieldSettings {

  String message() default "Invalid field settings";

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};
}
