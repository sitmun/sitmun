package org.sitmun.domain.task.ui;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("SITMUN references inside an option value")
class SitmunReferencesTest {

  private static Map<String, Object> service(int id) {
    return Map.of("sitmunRef", "service", "id", id);
  }

  private static Map<String, Object> item(String name, int id) {
    return Map.of("name", name, "url", service(id));
  }

  private static final List<Object> SUGGESTIONS =
      List.of(
          Map.of("group", "Nacional", "items", List.of(item("Base", 7), item("Orto", 8))),
          Map.of("items", List.of(item("Catastro", 9))));

  /** Resolves service 7 and 9 to their profile ids; 8 is not in the profile. */
  private static Optional<Object> profile(Map<?, ?> reference) {
    Object id = reference.get("id");
    return id.equals(8) ? Optional.empty() : Optional.of("service/" + id);
  }

  @Test
  @DisplayName("finds references at any depth, in order")
  void findsNested() {
    assertThat(SitmunReferences.find(SUGGESTIONS))
        .containsExactly(service(7), service(8), service(9));
    assertThat(SitmunReferences.ids(SUGGESTIONS, "service")).containsExactly(7, 8, 9);
    assertThat(SitmunReferences.ids(SUGGESTIONS, "cartography")).isEmpty();
  }

  @Test
  @DisplayName("finds a value that is itself a reference")
  void findsTopLevel() {
    assertThat(SitmunReferences.find(service(7))).containsExactly(service(7));
    assertThat(SitmunReferences.find("text")).isEmpty();
  }

  @Test
  @DisplayName("an unresolved reference drops the array element that holds it")
  void dropsElement() {
    Object resolved = SitmunReferences.resolve(SUGGESTIONS, SitmunReferencesTest::profile).get();

    assertThat(resolved)
        .isEqualTo(
            List.of(
                Map.of(
                    "group",
                    "Nacional",
                    "items",
                    List.of(Map.of("name", "Base", "url", "service/7"))),
                Map.of("items", List.of(Map.of("name", "Catastro", "url", "service/9")))));
  }

  @Test
  @DisplayName("a value that is an unresolved reference does not resolve")
  void topLevelUnresolved() {
    assertThat(SitmunReferences.resolve(service(8), SitmunReferencesTest::profile)).isEmpty();
    assertThat(SitmunReferences.resolve(service(7), SitmunReferencesTest::profile))
        .contains("service/7");
  }

  @Test
  @DisplayName("a value without references is returned as it is")
  void noReferences() {
    Map<String, Object> legend = Map.of("orientation", "landscape");
    assertThat(SitmunReferences.resolve(legend, SitmunReferencesTest::profile)).contains(legend);
  }
}
