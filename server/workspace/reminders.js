import { Task, Milestone, Meeting } from './models.js';
import { Project } from '../models/Project.js';
import { notify } from './events.js';
import { CommunityContent } from '../models/CommunityContent.js';
import { Notification } from '../models/Notification.js';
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
  for (const event of await CommunityContent.find({ type: 'event' })) {
    const startsAt = Date.parse(event.data?.startsAt);
    if (!Number.isFinite(startsAt) || startsAt > now + 86400000 || startsAt < now || event.data?.reminderSent) continue;
    const recipients = new Set((event.data?.rsvps || []).filter(rsvp => ['going', 'interested'].includes(rsvp.status)).map(rsvp => String(rsvp.user?._id || rsvp.user)));
    for (const recipient of recipients) await Notification.create({ recipient, sender: null, type: 'community', title: `Upcoming event: ${event.title}`, message: `This community event starts ${new Date(startsAt).toLocaleString()}.`, link: `/communities/${event.community}/events` });
    await CommunityContent.findByIdAndUpdate(event._id, { data: { ...event.data, reminderSent: true } });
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
