package org.sitmun.authorization.client.service;

import java.util.Set;
import org.sitmun.authorization.client.dto.TaskDto;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.territory.Territory;

public interface TaskMapper {

  boolean accept(Task task);

  TaskDto map(Task task, Application application, Territory territory);

  /**
   * Maps a task for a profile whose layers are {@code profileLayerIds}. A mapper that resolves
   * layer references leaves out the ones not in that set.
   */
  default TaskDto map(
      Task task, Application application, Territory territory, Set<Integer> profileLayerIds) {
    return map(task, application, territory);
  }
}
