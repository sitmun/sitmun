package org.sitmun.authorization.client.service;

import org.sitmun.authorization.client.dto.TaskDto;
import org.sitmun.domain.application.Application;
import org.sitmun.domain.task.Task;
import org.sitmun.domain.territory.Territory;

public interface TaskMapper {

  boolean accept(Task task);

  TaskDto map(Task task, Application application, Territory territory);

  /**
   * Maps a task for a profile that publishes the layers and services in {@code profile}. A mapper
   * that resolves layer or service references leaves out the ones the profile does not publish.
   */
  default TaskDto map(
      Task task, Application application, Territory territory, ProfileReferences profile) {
    return map(task, application, territory);
  }
}
