/** Returns the text the viewer shows for a profile task: its title, or its name when the title is blank. */
export function taskLabel(task: { title?: unknown; name?: unknown } | null | undefined): string {
  const title = typeof task?.title === 'string' ? task.title.trim() : '';
  if (title) {
    return title;
  }
  return typeof task?.name === 'string' ? task.name : '';
}
