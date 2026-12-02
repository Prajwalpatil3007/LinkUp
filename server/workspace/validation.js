import { z } from 'zod';
const text = z.string().trim().max(20000);
const short = z.string().trim().min(1).max(250);
export const identifier = z.string().regex(/^[a-f\d]{24}$/i);
const date = z
  .string()
  .refine(
    (value) => !value || (/^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value))),
    'Enter a valid ISO date',
  );
const link = z
  .string()
  .max(2000)
  .refine((value) => !value || /^https?:\/\//i.test(value), 'Use an http or https URL');
const ids = z.array(identifier).max(100);
export const taskInput = z
  .object({
    title: short,
    description: text.optional(),
    status: z.enum(['To Do', 'In Progress', 'Completed']).optional(),
    priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
    assignee: identifier.nullable().optional(),
    parentTask: identifier.nullable().optional(),
    startDate: date.optional(),
    deadline: date.optional(),
    checklist: z
      .array(z.object({ _id: identifier.optional(), title: short, done: z.boolean() }))
      .max(100)
      .optional(),
    dependencies: ids.optional(),
    attachments: ids.optional(),
    githubIssue: link.optional(),
  })
  .strict();
export const schemas = {
  tasks: taskInput,
  milestones: z
    .object({
      title: short,
      description: text.optional(),
      owner: identifier.nullable().optional(),
      startDate: date.optional(),
      deadline: date.optional(),
      completed: z.boolean().optional(),
    })
    .strict(),
  discussions: z
    .object({
      title: short,
      text: text.min(1),
      category: z
        .enum(['general', 'development', 'design', 'research', 'announcements'])
        .optional(),
      attachments: ids.optional(),
    })
    .strict(),
  chat: z
    .object({
      text: text.default(''),
      channel: z.enum(['general', 'development', 'design', 'research', 'announcements']).optional(),
      recipient: identifier.nullable().optional(),
      replyTo: identifier.nullable().optional(),
      attachments: ids.optional(),
    })
    .strict(),
  files: z
    .object({
      name: short,
      folder: text.max(1000).optional(),
      description: text.optional(),
      tags: z.array(short).max(20).optional(),
      isFolder: z.boolean().optional(),
    })
    .strict(),
  meetings: z
    .object({
      title: short,
      description: text.optional(),
      startsAt: date.refine(Boolean, 'Start time is required'),
      endsAt: date.refine(Boolean, 'End time is required'),
      participants: ids,
      url: link.optional(),
      agenda: text.optional(),
      minutes: text.optional(),
      decisions: text.optional(),
      actionItems: text.optional(),
    })
    .strict(),
};
export const projectInput = z
  .object({
    title: short.optional(),
    description: text.optional(),
    coverImage: link.optional(),
    technologies: z.array(short).max(30).optional(),
    startDate: date.optional(),
    deadline: date.optional(),
    visibility: z.enum(['Public', 'Private', 'Invite Only']).optional(),
    status: z.enum(['Active', 'Completed', 'Archived']).optional(),
  })
  .strict();
export const showcaseInput = z
  .object({
    description: text.min(1),
    problem: text.min(1),
    objectives: text.min(1),
    achievements: text.optional(),
    screenshots: z.array(link).max(10).optional(),
    video: link.optional(),
    liveUrl: link.optional(),
    report: identifier.nullable().optional(),
    presentation: identifier.nullable().optional(),
  })
  .strict();
export const commentInput = z.object({ text: text.min(1) }).strict();
export const roleInput = z.enum(['Team Leader', 'Team Member', 'Viewer']);
