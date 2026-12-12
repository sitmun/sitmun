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
 * service.
 */
@Component
@RequiredArgsConstructor
public class TaskOptionReferences {

  private final TaskUiOptionsChecker checker;

  /** Ids of the services the task's accepted option rows refer to, in row order. */
  public Set<Integer> serviceIds(Task task) {
    Set<Integer> ids = new LinkedHashSet<>();
    for (RowResult row : acceptedRows(task)) {
      ids.addAll(SitmunReferences.ids(row.value(), TaskUiOptionsChecker.REF_SERVICE));
    }
    return ids;
  }

  /** Ids of the services the options of any of {@code tasks} refer to. */
  public Set<Integer> serviceIds(Collection<Task> tasks) {
    Set<Integer> ids = new LinkedHashSet<>();
    tasks.forEach(task -> ids.addAll(serviceIds(task)));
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
