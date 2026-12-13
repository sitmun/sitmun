package org.sitmun.domain.task.parameter;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.sitmun.authorization.proxy.exception.BadRequestException;
import org.sitmun.infrastructure.variables.SystemVariableResolver;

/**
 * A client parameter the task does not declare refuses the request, as an unknown OGC key does.
 * Today {@code filterClientParameters} drops it and the request goes on.
 */
class UndeclaredTaskParameterAuditTest {

  private final TaskParameterProcessor processor =
      new TaskParameterProcessor(mock(SystemVariableResolver.class));

  @Test
  @DisplayName("An undeclared client parameter refuses the task request")
  void undeclaredClientParameterRefused() {
    List<TaskParameter> declared =
        List.of(new TaskParameter("municipi", null, null, null, null, false, null, null, Map.of()));

    assertThatThrownBy(
            () ->
                processor.filterClientParameters(
                    declared, Map.of("municipi", "08019", "owner", "2")))
        .isInstanceOf(BadRequestException.class);
  }
}
