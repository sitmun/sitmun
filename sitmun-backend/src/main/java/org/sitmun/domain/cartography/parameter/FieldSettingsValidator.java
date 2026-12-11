package org.sitmun.domain.cartography.parameter;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jetbrains.annotations.NotNull;
import org.sitmun.infrastructure.config.SystemVariableProperties;
import org.springframework.beans.BeansException;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationContextAware;

public class FieldSettingsValidator
    implements ConstraintValidator<ValidFieldSettings, FeatureInfoFormatOptions>,
        ApplicationContextAware {

  static final Set<String> SET_ON =
      Set.of(FeatureInfoFormatOptions.SET_ON_CREATE, "createAndUpdate");

  private static final Pattern VARIABLE = Pattern.compile("#\\{([^}]*)}");

  private ApplicationContext applicationContext;

  @Override
  public void setApplicationContext(@NotNull ApplicationContext applicationContext)
      throws BeansException {
    this.applicationContext = applicationContext;
  }

  @Override
  public boolean isValid(FeatureInfoFormatOptions options, ConstraintValidatorContext context) {
    if (options == null) {
      return true;
    }
    String setOn = options.getSetOn();
    if (setOn != null && (!SET_ON.contains(setOn) || options.getDefaultValue() == null)) {
      return violation(context, "setOn", "setOn is create or createAndUpdate, with a default");
    }
    String value = options.getDefaultValue();
    if (value == null || applicationContext == null) {
      return true;
    }
    Map<String, String> variables =
        applicationContext.getBean(SystemVariableProperties.class).getSystem();
    Matcher matcher = VARIABLE.matcher(value);
    while (matcher.find()) {
      if (!variables.containsKey(matcher.group(1))) {
        return violation(context, "default", "Unknown system variable #{" + matcher.group(1) + "}");
      }
    }
    return true;
  }

  private static boolean violation(
      ConstraintValidatorContext context, String node, String message) {
    context.disableDefaultConstraintViolation();
    context
        .buildConstraintViolationWithTemplate(message)
        .addPropertyNode(node)
        .addConstraintViolation();
    return false;
  }
}
