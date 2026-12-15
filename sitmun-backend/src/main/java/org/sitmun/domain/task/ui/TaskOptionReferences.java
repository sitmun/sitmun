package org.sitmun.domain.task.ui;

import static org.sitmun.domain.DomainConstants.Tasks.*;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.task.ui.TaskUiOptionsChecker.RowResult;
import org.springframework.stereotype.Component;

/**
 * Records that the options of a basic task refer to, read from the rows its UI control's schema
 * accepts. A task in a profile brings the services its options refer to, as it brings its own
 * service. It brings no layer: a layer its options refer to only stays in a profile that has it.
 */
@Component
@RequiredArgsConstructor
public class TaskOptionReferences {

  private final TaskUiOptionsChecker checker;

  /** Ids of the services the options of any of {@code tasks} refer to. */
  public Set<Integer> serviceIds(Collection<Task> tasks) {
    return ids(tasks, TaskUiOptionsChecker.REF_SERVICE);
  }

  /** Ids of the layers the options of any of {@code tasks} refer to. */
  public Set<Integer> layerIds(Collection<Task> tasks) {
    return ids(tasks, TaskUiOptionsChecker.REF_LAYER);
  }

  /** Ids of the {@code kind} references in the accepted option rows of {@code tasks}. */
  private Set<Integer> ids(Collection<Task> tasks, String kind) {
    Set<Integer> ids = new LinkedHashSet<>();
    for (Task task : tasks) {
      for (RowResult row : acceptedRows(task)) {
        ids.addAll(SitmunReferences.ids(row.value(), kind));
      }
    }
    return ids;
  }

  private List<RowResult> acceptedRows(Task task) {
    if (!isBasicTask(task)
        || task.getUi() == null
        || task.getUi().getSchema() == null
        || task.getProperties() == null
        || !(task.getProperties().get(PROPERTY_PARAMETERS) instanceof List<?> rows)) {
      return List.of();
    }
    Map<String, Object> schema = task.getUi().getSchema();
    return checker.check(schema, rows).stream().filter(RowResult::accepted).toList();
  }
}
