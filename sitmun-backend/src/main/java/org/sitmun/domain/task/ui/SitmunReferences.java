package org.sitmun.domain.task.ui;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;

/**
 * SITMUN references in an option value: objects with a {@code sitmunRef} key, at the top or nested
 * in arrays and objects, such as {@code {"sitmunRef":"service","id":7}} in a dataLoader suggestion.
 */
public final class SitmunReferences {

  public static final String SITMUN_REF = "sitmunRef";
  public static final String ID = "id";

  private SitmunReferences() {}

  /** Every reference in {@code value}, in document order. A reference is not searched inside. */
  public static List<Map<?, ?>> find(Object value) {
    List<Map<?, ?>> found = new ArrayList<>();
    collect(value, found);
    return found;
  }

  /** Ids of the references of {@code kind} in {@code value}, in document order, once each. */
  public static Set<Integer> ids(Object value, String kind) {
    Set<Integer> ids = new LinkedHashSet<>();
    for (Map<?, ?> reference : find(value)) {
      if (kind.equals(reference.get(SITMUN_REF)) && reference.get(ID) instanceof Number id) {
        ids.add(id.intValue());
      }
    }
    return ids;
  }

  /**
   * {@code value} with each reference replaced by what {@code resolver} gives for it. A reference
   * that does not resolve takes with it the array element that holds it; when no array holds it,
   * the whole value does not resolve. Call it only on a value that {@link #find} finds references
   * in: a value that is JSON {@code null} also gives an empty result.
   */
  public static Optional<Object> resolve(
      Object value, Function<Map<?, ?>, Optional<Object>> resolver) {
    Object resolved = resolveOrMark(value, resolver);
    return resolved == UNRESOLVED ? Optional.empty() : Optional.ofNullable(resolved);
  }

  /** Marks a value that did not resolve; JSON {@code null} values stay {@code null}. */
  private static final Object UNRESOLVED = new Object();

  private static Object resolveOrMark(
      Object value, Function<Map<?, ?>, Optional<Object>> resolver) {
    if (value instanceof Map<?, ?> map) {
      if (map.containsKey(SITMUN_REF)) {
        return resolver.apply(map).orElse(UNRESOLVED);
      }
      Map<Object, Object> resolved = new LinkedHashMap<>();
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        Object property = resolveOrMark(entry.getValue(), resolver);
        if (property == UNRESOLVED) {
          return UNRESOLVED;
        }
        resolved.put(entry.getKey(), property);
      }
      return resolved;
    }
    if (value instanceof List<?> list) {
      List<Object> resolved = new ArrayList<>(list.size());
      for (Object element : list) {
        Object item = resolveOrMark(element, resolver);
        if (item != UNRESOLVED) {
          resolved.add(item);
        }
      }
      return resolved;
    }
    return value;
  }

  private static void collect(Object value, List<Map<?, ?>> found) {
    if (value instanceof Map<?, ?> map) {
      if (map.containsKey(SITMUN_REF)) {
        found.add(map);
      } else {
        map.values().forEach(v -> collect(v, found));
      }
    } else if (value instanceof List<?> list) {
      list.forEach(v -> collect(v, found));
    }
  }
}
