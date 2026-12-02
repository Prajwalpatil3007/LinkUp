import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { Notification } from '../models/Notification.js';
import { Activity, Preference } from './models.js';
import { idOf, memberIds, roleFor } from './access.js';
let io;
export function attachWorkspaceRealtime(server) {
  io = new Server(server, {
    path: '/api/workspace-socket',
    cors: {
      origin: (process.env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim()),
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 32000,
  });
  io.use(async (socket, next) => {
    try {
      const decoded = jwt.verify(socket.handshake.auth.token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id);
      if (!user || user.isSuspended) throw new Error('Invalid user');
      socket.data.user = user;
      next();
    } catch {
      next(new Error('Authentication required'));
    }
  });
  io.on('connection', (socket) => {
    socket.on('workspace:join', async (projectId, ack) => {
      try {
        const project = await Project.findById(projectId);
        if (!project || !roleFor(project, socket.data.user)) throw new Error('Access denied');
        await socket.join(`project:${projectId}`);
        if (typeof ack === 'function') ack({ success: true });
        io.to(`project:${projectId}`).emit('workspace:presence');
      } catch {
        if (typeof ack === 'function') ack({ success: false });
      }
    });
    socket.on('disconnecting', () => {
      for (const room of socket.rooms)
        if (room.startsWith('project:')) socket.to(room).emit('workspace:presence');
    });
  });
  return io;
}
export async function onlineMembers(projectId) {
  if (!io) return [];
  const sockets = await io.in(`project:${projectId}`).fetchSockets();
  return [...new Set(sockets.map((socket) => idOf(socket.data.user)))];
}
export async function changed(projectId) {
  if (!io) return;
  const project = await Project.findById(projectId);
  for (const socket of await io.in(`project:${projectId}`).fetchSockets()) {
    const user = await User.findById(idOf(socket.data.user));
    if (!project || !user || user.isSuspended || !roleFor(project, user))
      await socket.leave(`project:${projectId}`);
  }
  io.to(`project:${projectId}`).emit('workspace:changed');
}
export async function record(req, action, target = '') {
  await Activity.create({ project: req.project._id, createdBy: req.user._id, action, target });
  await changed(req.project._id);
}
export async function notify(project, sender, message, recipients) {
  const members = await memberIds(project);
  for (const member of members) {
    if (idOf(member) === idOf(sender) || (recipients && !recipients.includes(idOf(member))))
      continue;
    const preference = await Preference.findOne({ project: project._id, user: member._id });
    if (preference?.muted) continue;
    await Notification.create({
      recipient: member._id,
      sender: sender || null,
      type: 'project',
      title: project.title,
      message,
      link: `/projects/${project._id}/workspace`,
    });
  }
}
