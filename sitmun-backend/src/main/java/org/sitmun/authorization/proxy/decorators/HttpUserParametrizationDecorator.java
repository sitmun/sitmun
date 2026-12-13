package org.sitmun.authorization.proxy.decorators;

import java.util.HashMap;
import java.util.Map;
import org.sitmun.authorization.proxy.dto.HttpPayloadDto;
import org.sitmun.authorization.proxy.dto.PayloadDto;
import org.sitmun.authorization.proxy.exception.BadRequestException;
import org.sitmun.infrastructure.util.UriTemplateExpander;
import org.springframework.stereotype.Component;

@Component
public class HttpUserParametrizationDecorator implements Decorator<Map<String, String>> {

  @Override
  public boolean accept(Map<String, String> target, PayloadDto payload) {
    return payload instanceof HttpPayloadDto;
  }

  @Override
  public void addBehavior(Map<String, String> target, PayloadDto payload) {
    if (payload instanceof HttpPayloadDto http) {
      applyHttpParameterization(target, http);
    }
  }

  private void applyHttpParameterization(Map<String, String> target, HttpPayloadDto http) {
    if (target == null || target.isEmpty()) {
      return;
    }

    // effectiveParameters (target) already has a correct precedence: locked > provided > client >
    // literal > empty. Just expand URI templates and write leftovers to payload parameters.
    Map<String, String> remainingParameters = new HashMap<>(target);

    String uri = http.getUri();
    refuseDotSegments(uri, target);

    UriTemplateExpander.ExpandedResult result =
        UriTemplateExpander.expandWithUsedVariables(uri, target);
    uri = result.getUri();
    result.getUsedVariables().forEach(remainingParameters::remove);

    http.setUri(uri);
    http.setParameters(remainingParameters);
  }

  /**
   * Simple template expansion keeps {@code .} unencoded, and the proxy's HTTP client resolves dot
   * segments, so a slot filled with {@code .} or {@code ..} would move the upstream path.
   */
  private static void refuseDotSegments(String uri, Map<String, String> values) {
    for (String name : UriTemplateExpander.getVariableNames(uri)) {
      String value = values.get(name);
      if (".".equals(value) || "..".equals(value)) {
        throw new BadRequestException(name + " cannot be a dot segment");
      }
    }
  }
}
