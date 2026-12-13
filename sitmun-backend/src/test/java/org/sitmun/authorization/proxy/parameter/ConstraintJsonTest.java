package org.sitmun.authorization.proxy.parameter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The ALLOWED column: reading fails closed. */
class ConstraintJsonTest {

  @Test
  @DisplayName("No constraint means any value")
  void emptyIsAny() {
    assertThat(ConstraintJson.read(null)).isEqualTo(Constraint.ANY);
    assertThat(ConstraintJson.read(" ")).isEqualTo(Constraint.ANY);
  }

  @Test
  @DisplayName("A pattern matches the whole value as written")
  void pattern() {
    Constraint constraint =
        ConstraintJson.read("{\"type\": \"pattern\", \"value\": \"dpi:\\\\d{2,3}\"}");
    assertThat(constraint.admits("dpi:180")).isTrue();
    assertThat(constraint.admits("dpi:2000")).isFalse();
    assertThat(constraint.admits("xdpi:180")).isFalse();
  }

  @Test
  @DisplayName("An enum compares exactly; a label is optional")
  void enumeration() {
    assertThat(
            ConstraintJson.read(
                "{\"type\": \"enum\", \"values\": [{\"value\": \"a\", \"label\": \"Shown\"},"
                    + " {\"value\": \"b\"}]}"))
        .isEqualTo(new Constraint.OneOf(Set.of("a", "b")));
  }

  @Test
  @DisplayName("A range takes both ends")
  void range() {
    assertThat(ConstraintJson.read("{\"type\": \"range\", \"min\": 1, \"max\": 4096}"))
        .isEqualTo(new Constraint.IntegerRange(1, 4096));
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "not json",
        "[]",
        "{}",
        "{\"type\": \"glob\", \"value\": \"*\"}",
        "{\"type\": \"pattern\"}",
        "{\"type\": \"pattern\", \"value\": 5}",
        "{\"type\": \"pattern\", \"value\": \"(\"}",
        "{\"type\": \"pattern\", \"value\": \"a\", \"flags\": \"i\"}",
        "{\"type\": \"enum\", \"values\": \"a\"}",
        "{\"type\": \"enum\", \"values\": [\"a\"]}",
        "{\"type\": \"enum\", \"values\": [{\"value\": 1}]}",
        "{\"type\": \"enum\", \"values\": [{\"value\": \"a\", \"colour\": \"red\"}]}",
        "{\"type\": \"range\", \"min\": 1}",
        "{\"type\": \"range\", \"min\": 1.5, \"max\": 3}",
        "{\"type\": \"range\", \"min\": \"1\", \"max\": 3}",
        "{\"type\": \"pattern\", \"value\": \"a\"} trailing"
      })
  @DisplayName("Anything it cannot read is refused, never read as any value")
  void unreadable(String json) {
    assertThatThrownBy(() -> ConstraintJson.read(json))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
