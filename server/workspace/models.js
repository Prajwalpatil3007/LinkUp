import mongoose from 'mongoose';
import { createModel } from '../models/modelFactory.js';
const ref = (model, required = false) => ({
  type: mongoose.Schema.Types.ObjectId,
  ref: model,
  required,
});
const mixed = mongoose.Schema.Types.Mixed;
function model(name, fields) {
  return createModel(
    name,
    {
      project: ref('Project', true),
      createdBy: ref('User', true),
      revision: { type: Number, default: 0 },
      ...fields,
    },
    `workspace${name}`,
  );
}
export const Task = model('WorkspaceTask', {
  title: { type: String, required: true },
  description: String,
  status: { type: String, enum: ['To Do', 'In Progress', 'Completed'], default: 'To Do' },
  priority: { type: String, enum: ['Low', 'Medium', 'High', 'Urgent'], default: 'Medium' },
  assignee: ref('User'),
  startDate: String,
  deadline: String,
  parentTask: ref('WorkspaceTask'),
  checklist: [{ title: String, done: { type: Boolean, default: false } }],
  dependencies: [ref('WorkspaceTask')],
  attachments: [ref('WorkspaceFile')],
  comments: [{ author: ref('User'), text: String, createdAt: { type: Date, default: Date.now } }],
  completedAt: Date,
  reminderSent: { type: Boolean, default: false },
  revision: { type: Number, default: 0 },
  githubIssue: String,
});
export const Milestone = model('WorkspaceMilestone', {
  title: { type: String, required: true },
  description: String,
  owner: ref('User'),
  startDate: String,
  deadline: String,
  completed: { type: Boolean, default: false },
  reminderSent: Boolean,
});
export const Discussion = model('WorkspaceDiscussion', {
  title: { type: String, required: true },
  text: { type: String, required: true },
  category: { type: String, default: 'general' },
  pinned: Boolean,
  attachments: [ref('WorkspaceFile')],
  replies: [
    {
      author: ref('User'),
      text: String,
      createdAt: { type: Date, default: Date.now },
      votes: [ref('User')],
    },
  ],
  acceptedReply: String,
});
export const Chat = model('WorkspaceChat', {
  text: String,
  channel: { type: String, default: 'general' },
  recipient: ref('User'),
  replyTo: ref('WorkspaceChat'),
  attachments: [ref('WorkspaceFile')],
  reactions: { type: mixed, default: {} },
  pinned: Boolean,
  editedAt: Date,
});
export const ProjectFile = model('WorkspaceFile', {
  name: { type: String, required: true },
  folder: { type: String, default: '' },
  folderId: ref('WorkspaceFile'),
  isFolder: { type: Boolean, default: false },
  description: String,
  tags: [String],
  versions: [
    {
      key: String,
      size: Number,
      mime: String,
      uploadedBy: ref('User'),
      uploadedAt: { type: Date, default: Date.now },
    },
  ],
});
export const Meeting = model('WorkspaceMeeting', {
  title: { type: String, required: true },
  description: String,
  startsAt: Date,
  endsAt: Date,
  participants: [ref('User')],
  url: String,
  agenda: String,
  minutes: String,
  decisions: String,
  actionItems: String,
  reminderSent: { type: Boolean, default: false },
});
export const Activity = model('WorkspaceActivity', {
  action: { type: String, required: true },
  target: String,
});
export const Invitation = model('WorkspaceInvitation', {
  tokenHash: { type: String, required: true, unique: true },
  email: String,
  role: { type: String, enum: ['Team Leader', 'Team Member', 'Viewer'], default: 'Team Member' },
  expiresAt: Date,
  usedAt: Date,
  revoked: Boolean,
});
export const Integration = model('WorkspaceIntegration', {
  repository: String,
  encryptedToken: String,
  authorizedBy: ref('User'),
});
export const Preference = model('WorkspacePreference', {
  user: ref('User'),
  muted: { type: Boolean, default: false },
});
export const workspaceModels = {
  tasks: Task,
  milestones: Milestone,
  discussions: Discussion,
  chat: Chat,
  files: ProjectFile,
  meetings: Meeting,
};
for (const name of [
  'WorkspaceTask',
  'WorkspaceMilestone',
  'WorkspaceDiscussion',
  'WorkspaceChat',
  'WorkspaceFile',
  'WorkspaceMeeting',
  'WorkspaceActivity',
  'WorkspaceInvitation',
]) {
  mongoose.models[name].schema.index({ project: 1, createdAt: -1 });
}
