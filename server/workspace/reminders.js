import { Task, Milestone, Meeting } from './models.js';
import { Project } from '../models/Project.js';
import { notify } from './events.js';
export async function sendWorkspaceReminders(now = Date.now()) {
  for (const [Model, dateField] of [
    [Task, 'deadline'],
    [Milestone, 'deadline'],
    [Meeting, 'startsAt'],
  ]) {
    for (const item of await Model.find({})) {
      const due = Date.parse(item[dateField]);
      if (
        !Number.isFinite(due) ||
        due > now + 86400000 ||
        due < now - 86400000 ||
        item.reminderSent ||
        item.status === 'Completed' ||
        item.completed
      )
        continue;
      const project = await Project.findById(item.project);
      if (!project || project.status !== 'Active') continue;
      await notify(
        project,
        null,
        `Upcoming deadline: ${item.title}`,
        item.assignee ? [item.assignee] : item.participants?.length ? item.participants : undefined,
      );
      await Model.findByIdAndUpdate(item._id, { reminderSent: true });
    }
  }
}
export function startWorkspaceReminders() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sendWorkspaceReminders();
    } catch (error) {
      console.error('Workspace reminders failed:', error.message);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, 60000);
  timer.unref();
  return timer;
}
