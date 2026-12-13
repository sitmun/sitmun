package org.sitmun.infrastructure.variables;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.UnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.sitmun.authorization.proxy.service.RequestCoordinates;
import org.sitmun.infrastructure.config.SystemVariableProperties;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.expression.EvaluationContext;
import org.springframework.expression.Expression;
import org.springframework.expression.ExpressionParser;
import org.springframework.expression.spel.standard.SpelExpressionParser;
import org.springframework.expression.spel.support.StandardEvaluationContext;
import org.springframework.stereotype.Service;

/**
 * Service for resolving system variables using Spring Expression Language (SpEL). System variables
 * use #{} syntax and are resolved from User, Territory, Application, plus request clock and locale.
 *
 * <p>Example configuration in application.yml:
 *
 * <pre>
 * sitmun:
 *   variables:
 *     system:
 *       USER_ID: "#{#user.id}"
 *       DATE: "#{#now.format(...)}"
 *       LANG: "#{#language}"
 * </pre>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SystemVariableResolver {

  private final SystemVariableProperties properties;
  private final Clock clock;
  private final ExpressionParser parser = new SpelExpressionParser();

  /** Pattern to match system variable placeholders: #{VARIABLE_NAME} (digits allowed, e.g. X0). */
  private static final Pattern SYSTEM_VAR_PATTERN = Pattern.compile("#\\{([A-Z0-9_]+)\\}");

  /**
   * Resolves all system variables using {@link RequestCoordinates} (user, territory, application).
   *
   * @param template template string containing {@code #{VARIABLE_NAME}} placeholders
   * @param coordinates request context; if {@code null}, resolves with no entity bindings
   * @return template with placeholders replaced where possible
   */
  public String resolve(String template, RequestCoordinates coordinates) {
    return resolve(template, coordinates, UnaryOperator.identity());
  }

  /**
   * As {@link #resolve(String, RequestCoordinates)}, with each resolved value passed through {@code
   * encode}.
   */
  public String resolve(
      String template, RequestCoordinates coordinates, UnaryOperator<String> encode) {
    if (template == null || template.isEmpty()) {
      return template;
    }

    EvaluationContext context = createEvaluationContext(coordinates);

    Matcher matcher = SYSTEM_VAR_PATTERN.matcher(template);
    StringBuilder result = new StringBuilder();

    while (matcher.find()) {
      String variableName = matcher.group(1);
      String replacement = resolveVariable(variableName, context);
      if (!replacement.equals("#{" + variableName + "}")) {
        replacement = encode.apply(replacement);
      }
      matcher.appendReplacement(result, Matcher.quoteReplacement(replacement));
    }
    matcher.appendTail(result);

    return result.toString();
  }

  /**
   * Resolves a single system variable to its value.
   *
   * @param variableName Name of the system variable (e.g., "USER_ID")
   * @param context SpEL evaluation context
   * @return Resolved value as string, or the original placeholder if resolution fails
   */
  private String resolveVariable(String variableName, EvaluationContext context) {
    String expression = properties.getSystem().get(variableName);

    if (expression == null) {
      log.warn("System variable '{}' not found in configuration", variableName);
      return "#{" + variableName + "}"; // Return unchanged if not configured
    }

    try {
      // Remove #{} wrapper if present in the expression definition
      String cleanExpression = expression.replaceAll("^#\\{(.+)\\}$", "$1");
      Expression exp = parser.parseExpression(cleanExpression);
      Object value = exp.getValue(context);

      return value != null ? value.toString() : "";
    } catch (Exception e) {
      log.error(
          "Failed to resolve system variable '{}' with expression '{}': {}",
          variableName,
          expression,
          e.getMessage());
      return "#{" + variableName + "}"; // Return unchanged on error
    }
  }

  /**
   * Creates a SpEL evaluation context with the provided entities plus request clock and locale.
   *
   * @param coordinates user, territory, and application to expose as SpEL variables; {@code null}
   *     still binds {@code now} and {@code language}
   * @return evaluation context with non-null entities registered as {@code user}, {@code
   *     territory}, and {@code application}, plus {@code now} and {@code language}
   */
  private EvaluationContext createEvaluationContext(RequestCoordinates coordinates) {
    StandardEvaluationContext context = new StandardEvaluationContext();
    context.setVariable("now", LocalDateTime.ofInstant(clock.instant(), clock.getZone()));
    Locale locale = LocaleContextHolder.getLocale();
    context.setVariable("language", locale != null ? locale.toLanguageTag() : "");
    if (coordinates == null) {
      return context;
    }

    if (coordinates.getUser() != null) {
      context.setVariable("user", coordinates.getUser());
    }
    if (coordinates.getTerritory() != null) {
      context.setVariable("territory", coordinates.getTerritory());
    }
    if (coordinates.getApplication() != null) {
      context.setVariable("application", coordinates.getApplication());
    }
    return context;
  }

  /**
   * Returns a map of all configured system variable names and their value expressions. Useful for
   * admin UI autocomplete and documentation.
   *
   * @return Map of variable name -> SpEL expression
   */
  /**
   * Resolves one system variable to the value its SpEL expression returns. {@code DATE} is the
   * request clock as a {@link LocalDateTime}, not the formatted string {@link #resolve} inserts
   * into templates.
   */
  public Object resolveValue(String variableName, RequestCoordinates coordinates) {
    if ("DATE".equals(variableName)) {
      return LocalDateTime.ofInstant(clock.instant(), clock.getZone());
    }
    String expression = properties.getSystem().get(variableName);
    if (expression == null) {
      throw new IllegalArgumentException("Unknown system variable " + variableName);
    }
    String cleanExpression = expression.replaceAll("^#\\{(.+)\\}$", "$1");
    Expression exp = parser.parseExpression(cleanExpression);
    return exp.getValue(createEvaluationContext(coordinates));
  }

  public Map<String, String> getAvailableVariables() {
    return new HashMap<>(properties.getSystem());
  }

  /** List variables and the separator between their items ({@code sitmun.variables.lists}). */
  public Map<String, String> getListSeparators() {
    return Map.copyOf(properties.getLists());
  }

  /**
   * Checks if a string contains any system variable references.
   *
   * @param template String to check
   * @return true if contains #{...} pattern
   */
  public static boolean containsSystemVariables(String template) {
    return template != null && SYSTEM_VAR_PATTERN.matcher(template).find();
  }
}
