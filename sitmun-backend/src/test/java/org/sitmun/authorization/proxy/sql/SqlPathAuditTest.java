package org.sitmun.authorization.proxy.sql;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.sitmun.authorization.proxy.exception.BadRequestException;
import org.sitmun.authorization.proxy.service.RequestCoordinates;
import org.sitmun.domain.task.parameter.TaskParameter;
import org.sitmun.infrastructure.variables.SystemVariableResolver;

/** A hostile client value never becomes SQL text. */
@ExtendWith(MockitoExtension.class)
class SqlPathAuditTest {

  private static final String HOSTILE = "x' OR '1'='1'; DROP TABLE t; --";
  private static final TaskParameter CODE =
      new TaskParameter("code", null, null, "string", true, false, "Code", null, Map.of());

  @Mock private SystemVariableResolver resolver;

  private SqlTaskBinder binder;

  @BeforeEach
  void setUp() {
    binder = new SqlTaskBinder(resolver);
    when(resolver.getAvailableVariables()).thenReturn(Map.of("TERR_ID", "id"));
  }

  @Test
  @DisplayName("A client value for ${name} is bound, bare or inside quotes")
  void clientValueIsBound() {
    for (String sql :
        List.of("SELECT * FROM t WHERE code = ${code}", "SELECT * FROM t WHERE code = '${code}'")) {
      BoundSql bound = binder.bind(sql, List.of(CODE), Map.of("code", HOSTILE), null);

      assertThat(bound.sql()).isEqualTo("SELECT * FROM t WHERE code = ?").doesNotContain("DROP");
      assertThat(bound.parameters()).singleElement().extracting(p -> p.value()).isEqualTo(HOSTILE);
    }
  }

  @Test
  @DisplayName("The legacy {name} syntax is refused or left as text, never filled")
  void legacyBraceSyntaxNeverFilled() {
    String sql = "SELECT * FROM t WHERE code = {code}";
    try {
      BoundSql bound = binder.bind(sql, List.of(CODE), Map.of("code", HOSTILE), null);
      assertThat(bound.sql()).doesNotContain("DROP");
      assertThat(bound.parameters()).noneMatch(p -> HOSTILE.equals(p.value()));
    } catch (BadRequestException refused) {
      assertThat(refused).hasMessageContaining("Rejected SQL");
    }
  }

  @Test
  @DisplayName("A client value for a system variable is ignored; the session value is bound")
  void systemVariableNotFromClient() {
    when(resolver.resolveValue("TERR_ID", null)).thenReturn(4);

    BoundSql bound =
        binder.bind(
            "SELECT * FROM t WHERE ter = #{TERR_ID}",
            List.of(),
            Map.of("TERR_ID", "1 OR 1=1"),
            (RequestCoordinates) null);

    assertThat(bound.sql()).isEqualTo("SELECT * FROM t WHERE ter = ?");
    assertThat(bound.parameters()).singleElement().extracting(p -> p.value()).isEqualTo(4);
  }
}
