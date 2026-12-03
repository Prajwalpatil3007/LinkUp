import express from 'express';
import multer from 'multer';
import { randomBytes, createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { protect } from '../middleware/auth.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import {
  workspaceModels,
  Task,
  Milestone,
  Chat,
  Discussion,
  ProjectFile,
  Meeting,
  Activity,
  Invitation,
  Preference,
  Integration,
} from './models.js';
import {
  requireProject,
  writable,
  manager,
  owner,
  canManage,
  roleFor,
  idOf,
  memberIds,
  fail,
} from './access.js';
import {
  schemas,
  projectInput,
  showcaseInput,
  identifier,
  commentInput,
  roleInput,
} from './validation.js';
import { record, notify, changed, onlineMembers } from './events.js';
import { putFile, readFile, removeFile, signedFileUrl, storageStatus } from './storage.js';
import { integrationRouter, aiHandler, githubStatus, OAuthState } from './services.js';

export const workspaceRouter = express.Router({ mergeParams: true });
export const invitationRouter = express.Router();
export const wrap = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const dateOrder = (start, end) => {
  if (start && end && Date.parse(start) > Date.parse(end))
    throw fail(400, 'End date must follow the start date.');
};
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 10 },
});
function folderSegments(value) {
  const folder = z.string().max(1000).parse(value || '');
  if (!folder) return [];
  const segments = folder.split('/');
  if (
    segments.length > 20 ||
    segments.some(
      (segment) =>
        !segment ||
        segment.length > 100 ||
        segment === '.' ||
        segment === '..' ||
        /[\\\\\x00-\x1f]/.test(segment),
    )
  )
    throw fail(400, 'Use valid folder names separated by / characters.');
  return segments;
}
async function ensureFolderPath(projectId, createdBy, value) {
  const segments = folderSegments(value);
  if (!segments.length) return null;
  const all = await ProjectFile.find({ project: projectId });
  const folders = all.filter((file) => file.isFolder);
  let parentPath = '';
  let parentId = null;
  for (const segment of segments) {
    const currentPath = `${parentPath ? parentPath + '/' : ''}${segment}`;
    let folder = folders.find((file) => file.name === segment && file.folder === parentPath);
    if (!folder) {
      folder = await ProjectFile.create({
        project: projectId,
        createdBy,
        name: segment,
        folder: parentPath,
        folderId: parentId,
        isFolder: true,
      });
      folders.push(folder);
    }
    for (const child of all)
      if (idOf(child) !== idOf(folder) && child.folder === currentPath && child.folderId == null)
        await ProjectFile.findByIdAndUpdate(child._id, { folderId: folder._id });
    parentId = folder._id;
    parentPath = currentPath;
  }
  return parentId;
}
async function linkFolderChildren(projectId, folderPath, folderId) {
  for (const child of await ProjectFile.find({ project: projectId }))
    if (child.folder === folderPath && child.folderId == null)
      await ProjectFile.findByIdAndUpdate(child._id, { folderId });
}
const serialized = new Map();
// Serialize multi-record membership changes within a single Render instance.
async function teamChange(projectId, fn) {
  const previous = serialized.get(projectId) || Promise.resolve();
  const current = previous.catch(() => {}).then(fn);
  serialized.set(projectId, current);
  try {
    return await current;
  } finally {
    if (serialized.get(projectId) === current) serialized.delete(projectId);
  }
}
export function workspaceError(error, req, res, next) {
  if (error instanceof z.ZodError)
    return res
      .status(400)
      .json({
        success: false,
        message: error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      });
  const status =
    error.status ||
    (error.code === 'LIMIT_FILE_SIZE'
      ? 413
      : error.name === 'ValidationError' ||
          error.name === 'CastError' ||
          error instanceof multer.MulterError
        ? 400
        : 500);
  if (status === 500) console.error('Workspace error:', error);
  res
    .status(status)
    .json({
      success: false,
      message: status === 500 ? 'The workspace request failed. Please try again.' : error.message,
    });
}
async function findRecord(req, kind = req.params.kind) {
  const Model = workspaceModels[kind];
  if (!Model) throw fail(404, 'Unknown workspace resource.');
  const item = await Model.findById(identifier.parse(req.params.itemId));
  if (!item || idOf(item.project) !== idOf(req.project))
    throw fail(404, 'Item not found in this workspace.');
  if (
    kind === 'chat' &&
    item.recipient &&
    ![idOf(item.recipient), idOf(item.createdBy)].includes(idOf(req.user))
  )
    throw fail(404, 'Message not found.');
  return item;
}
async function validateReferences(req, body) {
  const members = (await memberIds(req.project)).map(idOf);
  for (const id of [body.assignee, body.owner, body.recipient, ...(body.participants || [])].filter(
    Boolean,
  )) {
    if (!members.includes(id))
      throw fail(400, 'Assignments and recipients must be project members.');
  }
  for (const [field, Model] of [
    ['dependencies', Task],
    ['attachments', ProjectFile],
  ]) {
    for (const id of body[field] || []) {
      const item = await Model.findById(id);
      if (!item || idOf(item.project) !== idOf(req.project) || item.isFolder)
        throw fail(400, `Invalid ${field} reference.`);
    }
  }
  if (body.parentTask) {
    const parent = await Task.findById(body.parentTask);
    if (!parent || idOf(parent.project) !== idOf(req.project))
      throw fail(400, 'Parent task must belong to this workspace.');
  }
  if (body.replyTo) {
    const reply = await Chat.findById(body.replyTo);
    const recipient = body.recipient || null;
    const visible =
      reply &&
      (!reply.recipient
        ? !recipient && reply.channel === (body.channel || 'general')
        : recipient &&
          [idOf(reply.createdBy), idOf(reply.recipient)].sort().join() ===
            [idOf(req.user), recipient].sort().join());
    if (!reply || idOf(reply.project) !== idOf(req.project) || !visible)
      throw fail(400, 'Reply must belong to the same conversation.');
  }
  dateOrder(body.startDate, body.deadline);
  dateOrder(body.startsAt, body.endsAt);
}
async function dependenciesValid(req, body, itemId) {
  if (body.parentTask) {
    let parent = body.parentTask;
    const parents = new Set();
    while (parent) {
      if (parent === itemId || parents.has(parent))
        throw fail(400, 'Subtasks cannot contain a cycle.');
      parents.add(parent);
      parent = (await Task.findById(parent))?.parentTask;
    }
  }
  if (!body.dependencies) return;
  const visited = new Set();
  const walk = async (id) => {
    if (id === itemId) throw fail(400, 'Task dependencies cannot contain a cycle.');
    if (visited.has(id)) return;
    visited.add(id);
    const task = await Task.findById(id);
    for (const dependency of task?.dependencies || []) await walk(idOf(dependency));
  };
  for (const id of body.dependencies) await walk(id);
}
function redactFile(file) {
  return { ...file, versions: (file.versions || []).map(({ key, ...version }) => version) };
}

workspaceRouter.use(protect, requireProject);
workspaceRouter.use(
  rateLimit({
    windowMs: 60000,
    limit: 180,
    keyGenerator: (req) => String(req.user._id),
    handler: (req, res) =>
      res
        .status(429)
        .json({
          success: false,
          message: 'Too many workspace requests. Please try again shortly.',
        }),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  }),
);
workspaceRouter.get(
  '/',
  wrap(async (req, res) => {
    const [
      members,
      tasks,
      milestones,
      discussions,
      chat,
      files,
      meetings,
      activities,
      online,
      preference,
    ] = await Promise.all([
      memberIds(req.project),
      Task.find({ project: req.project._id }),
      Milestone.find({ project: req.project._id }),
      Discussion.find({ project: req.project._id }).sort({ createdAt: -1 }),
      Chat.find({ project: req.project._id }).sort({ createdAt: -1 }).limit(300),
      ProjectFile.find({ project: req.project._id }),
      Meeting.find({ project: req.project._id }),
      Activity.find({ project: req.project._id }).sort({ createdAt: -1 }).limit(200),
      onlineMembers(req.project._id),
      Preference.findOne({ project: req.project._id, user: req.user._id }),
    ]);
    const now = Date.now();
    const completed = tasks.filter((task) => task.status === 'Completed').length;
    const milestoneDone = milestones.filter((item) => item.completed).length;
    const completedWork = completed + milestoneDone;
    const totalWork = tasks.length + milestones.length;
    const weeklyActivity = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(now - (6 - index) * 86400000).toISOString().slice(0, 10);
      return {
        day,
        completed: tasks.filter((task) => task.completedAt?.slice(0, 10) === day).length,
      };
    });
    res.json({
      success: true,
      applicants:
        req.projectRole === 'Project Owner'
          ? (
              await User.find({
                _id: { $in: req.project.joinRequests.map((request) => request.user) },
              })
            ).map((user) => ({ _id: user._id, name: user.name }))
          : [],
      project: {
        ...req.project,
        joinRequests: req.projectRole === 'Project Owner' ? req.project.joinRequests : [],
      },
      role: req.projectRole,
      members,
      tasks,
      milestones,
      discussions,
      chat: chat
        .filter(
          (message) =>
            !message.recipient ||
            [idOf(message.recipient), idOf(message.createdBy)].includes(idOf(req.user)),
        )
        .reverse(),
      files: files.map(redactFile),
      meetings,
      activities,
      online,
      muted: !!preference?.muted,
      integrations: {
        storage: storageStatus(),
        github: githubStatus(),
        ai: !!(process.env.AI_GATEWAY_API_KEY && process.env.AI_MODEL),
      },
      analytics: {
        total: tasks.length,
        completed,
        pending: tasks.length - completed,
        overdue: tasks.filter(
          (task) => task.status !== 'Completed' && task.deadline && Date.parse(task.deadline) < now,
        ).length,
        completion: totalWork ? Math.round((completedWork / totalWork) * 100) : 0,
        milestones: milestones.length,
        milestoneDone,
        weeklyActivity,
        priorities: ['Low', 'Medium', 'High', 'Urgent'].map((priority) => ({
          name: priority,
          count: tasks.filter((task) => task.priority === priority).length,
        })),
        contributions: members.map((member) => ({
          name: member.name,
          assigned: tasks.filter((task) => idOf(task.assignee) === idOf(member)).length,
          completed: tasks.filter(
            (task) => idOf(task.assignee) === idOf(member) && task.status === 'Completed',
          ).length,
        })),
      },
    });
  }),
);
workspaceRouter.patch(
  '/settings',
  wrap(async (req, res) => {
    owner(req);
    const body = projectInput.parse(req.body);
    dateOrder(body.startDate || req.project.startDate, body.deadline || req.project.deadline);
    if (req.project.publishedAt && body.visibility && body.visibility !== 'Public') {
      body.publishedAt = null;
      body.showcase = null;
    }
    const project = await Project.findByIdAndUpdate(req.project._id, body);
    await record(req, 'Updated project settings');
    res.json({ success: true, project });
  }),
);
workspaceRouter.delete(
  '/project',
  wrap(async (req, res) => {
    owner(req);
    if (req.body.confirmTitle !== req.project.title)
      throw fail(400, 'Enter the project title to confirm deletion.');
    // Keep the project available if cloud deletion fails, so deletion can be retried.
    for (const file of await ProjectFile.find({ project: req.project._id }))
      for (const version of file.versions || []) await removeFile(version.key);
    for (const Model of [
      ...Object.values(workspaceModels),
      Activity,
      Invitation,
      Integration,
      Preference,
      OAuthState,
    ])
      await Model.deleteMany({ project: req.project._id });
    await Project.findByIdAndDelete(req.project._id);
    await changed(req.project._id);
    res.json({ success: true });
  }),
);
workspaceRouter.post(
  '/invitations',
  wrap(async (req, res) => {
    owner(req);
    writable(req);
    const role = roleInput.parse(req.body.role || 'Team Member');
    const email = req.body.email
      ? z.string().trim().toLowerCase().email().parse(req.body.email)
      : '';
    const token = randomBytes(32).toString('hex');
    const invitation = await Invitation.create({
      project: req.project._id,
      createdBy: req.user._id,
      tokenHash: hash(token),
      email,
      role,
      expiresAt: new Date(Date.now() + 7 * 86400000),
    });
    if (email) {
      const user = await User.findOne({ email });
      if (user)
        await Notification.create({
          recipient: user._id,
          sender: req.user._id,
          type: 'project',
          title: 'Project invitation',
          message: `You were invited to ${req.project.title}.`,
          link: `/projects/invitations/${token}`,
        });
    }
    await record(req, 'Created team invitation');
    res
      .status(201)
      .json({
        success: true,
        token,
        invitation: { _id: invitation._id, email, role, expiresAt: invitation.expiresAt },
      });
  }),
);
workspaceRouter.get(
  '/invitations',
  wrap(async (req, res) => {
    owner(req);
    const invitations = (await Invitation.find({ project: req.project._id })).map(
      ({ tokenHash, ...item }) => item,
    );
    res.json({ success: true, invitations });
  }),
);
workspaceRouter.delete(
  '/invitations/:itemId',
  wrap(async (req, res) => {
    owner(req);
    const invitation = await Invitation.findById(identifier.parse(req.params.itemId));
    if (!invitation || idOf(invitation.project) !== idOf(req.project))
      throw fail(404, 'Invitation not found.');
    await Invitation.findByIdAndUpdate(invitation._id, { revoked: true });
    await record(req, 'Revoked invitation');
    res.json({ success: true });
  }),
);
invitationRouter.post(
  '/:token/accept',
  protect,
  wrap(async (req, res) => {
    const token = z
      .string()
      .regex(/^[a-f\d]{64}$/)
      .parse(req.params.token);
    const invitation = await Invitation.findOne({ tokenHash: hash(token) });
    if (!invitation) throw fail(404, 'Invitation not found.');
    await teamChange(idOf(invitation.project), async () => {
      const current = await Invitation.findById(invitation._id);
      const project = await Project.findById(current.project);
      if (
        !project ||
        project.status === 'Archived' ||
        current.revoked ||
        current.usedAt ||
        Date.parse(current.expiresAt) <= Date.now()
      )
        throw fail(400, 'Invitation expired, revoked or already used.');
      if (current.email && current.email !== req.user.email)
        throw fail(403, 'This invitation belongs to a different email address.');
      if (!roleFor(project, req.user))
        await Project.findByIdAndUpdate(project._id, {
          members: [
            ...(project.members || []),
            { user: req.user._id, role: current.role, joinedAt: new Date() },
          ],
        });
      await Invitation.findByIdAndUpdate(current._id, { usedAt: new Date() });
      req.project = project;
      await record(req, 'Accepted team invitation');
      res.json({ success: true, projectId: project._id });
    });
  }),
);
workspaceRouter.patch(
  '/members/:userId',
  wrap(async (req, res) => {
    owner(req);
    writable(req);
    const role = roleInput.parse(req.body.role);
    const userId = identifier.parse(req.params.userId);
    if (idOf(req.project.owner) === userId)
      throw fail(400, 'Transfer ownership before changing the owner role.');
    if (!req.project.members.some((member) => idOf(member.user) === userId))
      throw fail(404, 'Member not found.');
    await Project.findByIdAndUpdate(req.project._id, {
      members: req.project.members.map((member) =>
        idOf(member.user) === userId ? { ...member, role } : member,
      ),
    });
    await record(req, 'Changed a member role', userId);
    res.json({ success: true });
  }),
);
workspaceRouter.delete(
  '/members/:userId',
  wrap(async (req, res) => {
    owner(req);
    writable(req);
    const userId = identifier.parse(req.params.userId);
    if (idOf(req.project.owner) === userId) throw fail(400, 'The project owner cannot be removed.');
    await Project.findByIdAndUpdate(req.project._id, {
      members: req.project.members.filter((member) => idOf(member.user) !== userId),
    });
    await record(req, 'Removed a team member', userId);
    res.json({ success: true });
  }),
);
workspaceRouter.post(
  '/transfer',
  wrap(async (req, res) => {
    owner(req);
    writable(req);
    const userId = identifier.parse(req.body.userId);
    if (!req.project.members.some((member) => idOf(member.user) === userId))
      throw fail(400, 'New owner must already be a project member.');
    await Project.findByIdAndUpdate(req.project._id, {
      owner: userId,
      members: req.project.members.map((member) => ({
        ...member,
        role:
          idOf(member.user) === userId
            ? 'Project Owner'
            : idOf(member.user) === idOf(req.user)
              ? 'Team Leader'
              : member.role,
      })),
    });
    await record(req, 'Transferred project ownership', userId);
    res.json({ success: true });
  }),
);
workspaceRouter.patch(
  '/preferences',
  wrap(async (req, res) => {
    const muted = z.boolean().parse(req.body.muted);
    const existing = await Preference.findOne({ project: req.project._id, user: req.user._id });
    if (existing) await Preference.findByIdAndUpdate(existing._id, { muted });
    else
      await Preference.create({
        project: req.project._id,
        createdBy: req.user._id,
        user: req.user._id,
        muted,
      });
    res.json({ success: true });
  }),
);
workspaceRouter.post(
  '/showcase',
  wrap(async (req, res) => {
    owner(req);
    writable(req);
    if (req.body.confirm !== true) throw fail(400, 'Review the showcase and confirm publication.');
    if (req.project.visibility !== 'Public' || req.project.status !== 'Completed')
      throw fail(400, 'Only completed public projects can be published.');
    const showcase = showcaseInput.parse(req.body.showcase);
    for (const id of [showcase.report, showcase.presentation].filter(Boolean)) {
      const file = await ProjectFile.findById(id);
      if (!file || file.isFolder || idOf(file.project) !== idOf(req.project))
        throw fail(400, 'Select a report from this workspace.');
    }
    const members = await memberIds(req.project);
    await Project.findByIdAndUpdate(req.project._id, {
      showcase: {
        ...showcase,
        credits: members.map((member) => ({ name: member.name, role: member.role })),
      },
      publishedAt: new Date(),
    });
    await record(req, 'Published project showcase');
    await notify(req.project, req.user._id, 'The project showcase was published.');
    res.json({ success: true });
  }),
);
workspaceRouter.delete(
  '/showcase',
  wrap(async (req, res) => {
    owner(req);
    await Project.findByIdAndUpdate(req.project._id, { showcase: null, publishedAt: null });
    await record(req, 'Unpublished project showcase');
    res.json({ success: true });
  }),
);
workspaceRouter.use('/github', integrationRouter);
workspaceRouter.post(
  '/ai',
  rateLimit({
    windowMs: 60000,
    limit: 5,
    keyGenerator: (req) => String(req.user._id),
    handler: (req, res) =>
      res
        .status(429)
        .json({ success: false, message: 'Please wait before sending another AI request.' }),
  }),
  wrap(aiHandler),
);

// Files always pass through authenticated project membership checks; storage keys never reach the browser.
workspaceRouter.post(
  '/files/upload',
  wrap(async (req, res, next) => {
    writable(req);
    next();
  }),
  upload.single('file'),
  wrap(async (req, res) => {
    const fileId = req.body.fileId ? identifier.parse(req.body.fileId) : null;
    const previous = fileId ? await ProjectFile.findById(fileId) : null;
    if (fileId && (!previous || idOf(previous.project) !== idOf(req.project) || previous.isFolder))
      throw fail(404, 'File not found.');
    if (previous && !canManage(req.projectRole) && idOf(previous.createdBy) !== idOf(req.user))
      throw fail(403, 'Only the uploader or a leader can upload a new version.');
    const folder = folderSegments(req.body.folder || previous?.folder || '').join('/');
    const version = {
      ...(await putFile(req.project._id, req.file)),
      uploadedBy: req.user._id,
      uploadedAt: new Date(),
    };
    let file;
    try {
      const folderId = await ensureFolderPath(req.project._id, req.user._id, folder);
      file = previous
        ? await ProjectFile.findByIdAndUpdate(previous._id, {
            versions: [...previous.versions, version],
            folder,
            folderId,
          })
        : await ProjectFile.create({
            project: req.project._id,
            createdBy: req.user._id,
            name: req.file.originalname.replace(/[\\/\x00-\x1f]/g, '_').slice(0, 250),
            folder,
            folderId,
            versions: [version],
          });
    } catch (error) {
      await removeFile(version.key);
      throw error;
    }
    await record(req, 'Uploaded a project file', file._id);
    await notify(req.project, req.user._id, `Uploaded ${file.name}.`);
    res.status(201).json({ success: true, item: redactFile(file) });
  }),
);
workspaceRouter.get(
  '/files/:itemId/signed-url',
  wrap(async (req, res) => {
    const file = await findRecord(req, 'files');
    if (file.isFolder) throw fail(400, 'Folders do not have a download URL.');
    const index =
      req.query.version === undefined
        ? file.versions.length - 1
        : z.coerce.number().int().min(0).parse(req.query.version);
    const version = file.versions[index];
    if (!version) throw fail(404, 'File version not found.');
    const inline = req.query.disposition === 'inline';
    const url = await signedFileUrl(version.key, {
      mime: version.mime,
      name: file.name,
      inline,
    });
    res.json({ success: true, url, expiresIn: url ? 300 : null });
  }),
);

workspaceRouter.get(
  '/files/:itemId/download',
  wrap(async (req, res) => {
    const file = await findRecord(req, 'files');
    const index =
      req.query.version === undefined
        ? file.versions.length - 1
        : z.coerce.number().int().min(0).parse(req.query.version);
    const version = file.versions[index];
    if (!version) throw fail(404, 'File version not found.');
    const body = await readFile(version.key);
    res.setHeader('Content-Type', version.mime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (Buffer.isBuffer(body)) res.send(body);
    else body.on('error', (error) => res.destroy(error)).pipe(res);
  }),
);

workspaceRouter.post(
  '/:kind',
  wrap(async (req, res) => {
    const kind = req.params.kind;
    if (!schemas[kind]) throw fail(404, 'Unknown workspace resource.');
    writable(req);
    if (['tasks', 'milestones', 'meetings'].includes(kind)) manager(req);
    const body = schemas[kind].parse(req.body);
    if (kind === 'files' && /[\\/]/.test(body.name))
      throw fail(400, 'Folder names cannot contain slashes.');
    if (kind === 'files' && body.isFolder) {
      body.folder = folderSegments(body.folder).join('/');
      body.folderId = await ensureFolderPath(req.project._id, req.user._id, body.folder);
      const alreadyExists = (await ProjectFile.find({ project: req.project._id, isFolder: true })).some(
        (folder) => folder.name === body.name && folder.folder === body.folder,
      );
      if (alreadyExists) throw fail(409, 'A folder with this name already exists here.');
    }
    await validateReferences(req, body);
    if (kind === 'tasks') {
      await dependenciesValid(req, body);
      if (body.status === 'Completed') {
        for (const id of body.dependencies || [])
          if ((await Task.findById(id))?.status !== 'Completed')
            throw fail(409, 'Complete the dependencies first.');
        body.completedAt = new Date();
      }
    }
    if (kind === 'chat' && !body.text && !body.attachments?.length)
      throw fail(400, 'Enter a message or attach a file.');
    if (kind === 'chat' && body.channel === 'announcements' && !canManage(req.projectRole))
      throw fail(403, 'Only leaders can post announcements.');
    if (kind === 'files' && !body.isFolder)
      throw fail(400, 'Use file upload to create a document.');
    const item = await workspaceModels[kind].create({
      ...body,
      project: req.project._id,
      createdBy: req.user._id,
    });
    if (kind === 'files' && item.isFolder)
      await linkFolderChildren(
        req.project._id,
        `${item.folder ? item.folder + '/' : ''}${item.name}`,
        item._id,
      );
    await record(
      req,
      kind === 'chat' && body.recipient
        ? 'Sent a direct message'
        : `Created ${kind === 'chat' ? 'a message' : kind.slice(0, -1)}`,
      kind === 'chat' && body.recipient ? '' : item._id,
    );
    const recipients =
      kind === 'tasks'
        ? [body.assignee].filter(Boolean)
        : kind === 'meetings'
          ? body.participants
          : kind === 'chat' && body.recipient
            ? [body.recipient]
            : undefined;
    await notify(
      req.project,
      req.user._id,
      kind === 'chat' && body.recipient
        ? 'You have a new direct message in the workspace.'
        : `New ${kind === 'chat' ? 'message' : kind.slice(0, -1)}: ${body.title || body.name || body.text?.slice(0, 80)}`,
      recipients,
    );
    res.status(201).json({ success: true, item });
  }),
);
workspaceRouter.patch(
  '/:kind/:itemId',
  wrap(async (req, res) => {
    const kind = req.params.kind;
    const item = await findRecord(req);
    writable(req);
    const body = schemas[kind].partial().parse(req.body);
    if (kind === 'files' && body.name && /[\\/]/.test(body.name))
      throw fail(400, 'Names cannot contain slashes.');
    if (['tasks', 'milestones', 'meetings'].includes(kind) && !canManage(req.projectRole)) {
      if (
        kind !== 'tasks' ||
        idOf(item.assignee) !== idOf(req.user) ||
        Object.keys(body).some((key) => !['status', 'checklist', 'attachments'].includes(key))
      )
        throw fail(403, 'Only a leader can edit this item.');
    }
    if (
      ['discussions', 'chat', 'files'].includes(kind) &&
      idOf(item.createdBy) !== idOf(req.user) &&
      !canManage(req.projectRole)
    )
      throw fail(403, 'Only the author or a leader can edit this item.');
    if (kind === 'files' && body.isFolder !== undefined)
      throw fail(400, 'File type cannot be changed.');
    if (kind === 'files' && item.isFolder && (body.name || body.folder !== undefined)) {
      const oldPath = `${item.folder ? item.folder + '/' : ''}${item.name}`;
      const newPath = `${(body.folder ?? item.folder) ? (body.folder ?? item.folder) + '/' : ''}${body.name || item.name}`;
      if (newPath.startsWith(oldPath + '/'))
        throw fail(400, 'A folder cannot be moved inside itself.');
      for (const file of await ProjectFile.find({ project: req.project._id })) {
        if (file.folder === oldPath || file.folder?.startsWith(oldPath + '/'))
          await ProjectFile.findByIdAndUpdate(file._id, {
            folder: newPath + file.folder.slice(oldPath.length),
          });
      }
    }
    if (kind === 'files' && body.folder !== undefined)
      body.folder = folderSegments(body.folder).join('/');
    if (kind === 'files' && (body.folder !== undefined || item.isFolder && body.name))
      body.folderId = await ensureFolderPath(
        req.project._id,
        req.user._id,
        body.folder ?? item.folder ?? '',
      );
    await validateReferences(req, { ...item, ...body });
    if (kind === 'tasks') {
      await dependenciesValid(req, body, item._id);
      if (body.status === 'Completed') {
        for (const id of body.dependencies || item.dependencies || [])
          if ((await Task.findById(id))?.status !== 'Completed')
            throw fail(409, 'Complete the dependencies first.');
        body.completedAt = item.completedAt || new Date();
      } else if (body.status) body.completedAt = null;
      if (body.deadline && body.deadline !== item.deadline) body.reminderSent = false;
    }
    if (kind === 'chat') {
      if (!(body.text ?? item.text) && !(body.attachments ?? item.attachments)?.length)
        throw fail(400, 'Enter a message or attach a file.');
      body.editedAt = new Date();
    }
    if (
      (kind === 'milestones' && body.deadline && body.deadline !== item.deadline) ||
      (kind === 'meetings' && body.startsAt && body.startsAt !== item.startsAt)
    )
      body.reminderSent = false;
    const updated = await workspaceModels[kind].compareAndUpdate(
      item._id,
      item.revision || 0,
      body,
    );
    if (!updated)
      throw fail(409, 'This item changed while you were editing it. Refresh and try again.');
    await record(
      req,
      `Updated ${kind === 'chat' ? 'message' : kind.slice(0, -1)}`,
      kind === 'chat' && item.recipient ? '' : item._id,
    );
    if (kind === 'meetings')
      await notify(
        req.project,
        req.user._id,
        `Meeting updated: ${updated.title}`,
        updated.participants,
      );
    if (kind === 'tasks')
      await notify(
        req.project,
        req.user._id,
        `Task updated: ${updated.title}`,
        [updated.assignee].filter(Boolean),
      );
    res.json({ success: true, item: kind === 'files' ? redactFile(updated) : updated });
  }),
);
workspaceRouter.delete(
  '/:kind/:itemId',
  wrap(async (req, res) => {
    const kind = req.params.kind;
    const item = await findRecord(req);
    writable(req);
    if (
      !canManage(req.projectRole) &&
      (!['chat', 'files', 'discussions'].includes(kind) || idOf(item.createdBy) !== idOf(req.user))
    )
      throw fail(403, 'You do not have permission to delete this item.');
    if (
      kind === 'tasks' &&
      (await Task.find({ project: req.project._id })).some(
        (task) => task.parentTask === item._id || task.dependencies?.includes(item._id),
      )
    )
      throw fail(
        409,
        'Remove this task from its subtasks and dependency links before deleting it.',
      );
    if (kind === 'files') {
      if (
        item.isFolder &&
        (await ProjectFile.find({ project: req.project._id })).some(
          (file) =>
            file.folder === `${item.folder ? item.folder + '/' : ''}${item.name}` ||
            file.folder?.startsWith(`${item.folder ? item.folder + '/' : ''}${item.name}/`),
        )
      )
        throw fail(409, 'Move or delete the contents before removing this folder.');
      for (const version of item.versions || []) await removeFile(version.key);
    }
    await workspaceModels[kind].findByIdAndDelete(item._id);
    await record(req, `Deleted ${kind === 'chat' ? 'message' : kind.slice(0, -1)}`);
    res.json({ success: true });
  }),
);
workspaceRouter.post(
  '/:kind/:itemId/comment',
  wrap(async (req, res) => {
    writable(req);
    const kind = req.params.kind;
    if (!['tasks', 'discussions'].includes(kind))
      throw fail(404, 'Comments are not supported here.');
    const item = await findRecord(req);
    const { text } = commentInput.parse(req.body);
    const field = kind === 'tasks' ? 'comments' : 'replies';
    const updated = await workspaceModels[kind].findByIdAndUpdate(item._id, {
      $push: { [field]: { text, author: req.user._id, createdAt: new Date() } },
    });
    await record(req, 'Added a comment', item._id);
    await notify(req.project, req.user._id, `New comment on ${item.title}.`);
    res.status(201).json({ success: true, item: updated });
  }),
);
workspaceRouter.post(
  '/:kind/:itemId/interact',
  wrap(async (req, res) => {
    writable(req);
    const kind = req.params.kind;
    const item = await findRecord(req);
    const action = z.enum(['pin', 'react', 'vote', 'accept']).parse(req.body.action);
    let update;
    if (action === 'pin' && ['chat', 'discussions'].includes(kind)) {
      manager(req);
      update = { pinned: !item.pinned };
    } else if (action === 'react' && kind === 'chat') {
      const emoji = z.enum(['👍', '❤️', '🎉', '👀']).parse(req.body.emoji);
      const reactions = { ...(item.reactions || {}) };
      const current = reactions[emoji] || [];
      reactions[emoji] = current.includes(req.user._id)
        ? current.filter((id) => id !== req.user._id)
        : [...current, req.user._id];
      update = { reactions };
    } else if (['vote', 'accept'].includes(action) && kind === 'discussions') {
      const replyId = identifier.parse(req.body.replyId);
      const reply = item.replies.find((reply) => idOf(reply) === replyId);
      if (!reply) throw fail(404, 'Reply not found.');
      if (action === 'accept') {
        if (idOf(item.createdBy) !== idOf(req.user) && !canManage(req.projectRole))
          throw fail(403, 'Only the topic author or a leader can accept a solution.');
        update = { acceptedReply: replyId };
      } else {
        const votes = reply.votes || [];
        reply.votes = votes.includes(req.user._id)
          ? votes.filter((id) => id !== req.user._id)
          : [...votes, req.user._id];
        update = { replies: item.replies };
      }
    } else throw fail(400, 'Unsupported interaction.');
    const updated = await workspaceModels[kind].compareAndUpdate(
      item._id,
      item.revision || 0,
      update,
    );
    if (!updated) throw fail(409, 'This item changed. Refresh and try again.');
    await record(
      req,
      `Updated ${kind === 'chat' && item.recipient ? 'a direct message' : kind.slice(0, -1)}`,
    );
    res.json({ success: true, item: updated });
  }),
);
workspaceRouter.use(workspaceError);
invitationRouter.use(workspaceError);
