import { Server } from 'socket.io';
import { User } from '../models/User.js';
import { getFirebaseAdminAuth } from '../config/firebaseAdmin.js';
import { Project } from '../models/Project.js';
import { Notification } from '../models/Notification.js';
import { Activity, Preference } from './models.js';
import { Community } from '../models/Community.js';
import { CommunityMember } from '../models/CommunityMember.js';
import { CommunityContent } from '../models/CommunityContent.js';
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
      const decoded = await getFirebaseAdminAuth().verifyIdToken(socket.handshake.auth.token, true);
      if (!decoded.email_verified || !decoded.email) throw new Error('Email not verified');
      const user = await User.findOne({ firebaseUid: decoded.uid });
      if (!user || user.isSuspended || user.email.toLowerCase() !== decoded.email.toLowerCase()) throw new Error('Invalid user');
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
    socket.on('community:join', async (communityId, ack) => {
      try {
        const community = await Community.findById(communityId);
        const member = await CommunityMember.findOne({ community: communityId, user: idOf(socket.data.user) });
        if (!community || (member && member.status && member.status !== 'active') || (!member && !socket.data.user.roles?.includes('Administrator'))) throw new Error('Access denied');
        await socket.join(`community:${communityId}`);
        if (typeof ack === 'function') ack({ success: true });
      } catch {
        if (typeof ack === 'function') ack({ success: false });
      }
    });
    socket.on('community:send', async (payload, ack) => {
      try {
        const communityId = String(payload?.communityId || '');
        if (!socket.rooms.has(`community:${communityId}`)) throw new Error('Join the community first');
        const text = String(payload?.text || '').trim();
        if (!text || text.length > 4000) throw new Error('Message must be 1 to 4,000 characters');
        const channel = String(payload?.channel || 'general').slice(0, 60);
        const item = await CommunityContent.create({ community: communityId, createdBy: idOf(socket.data.user), type: 'chat', title: text.slice(0, 120), content: text, channel, data: { mentions: [...text.matchAll(/@([\w.-]+)/g)].map(match => match[1]).slice(0, 20) } });
        const message = { ...item, createdBy: { _id: idOf(socket.data.user), name: socket.data.user.name, avatar: socket.data.user.avatar } };
        io.to(`community:${communityId}`).emit('community:message', message);
        const names = new Set(message.data.mentions.map(name => name.toLowerCase()));
        if (names.size) {
          const communityMembers = (await CommunityMember.find({ community: communityId }).populate('user', 'name')).filter(entry => !entry.status || entry.status === 'active');
          for (const entry of communityMembers) {
            if (idOf(entry.user) !== idOf(socket.data.user) && names.has(String(entry.user?.name || '').toLowerCase()))
              await Notification.create({ recipient: idOf(entry.user), sender: idOf(socket.data.user), type: 'community', title: `Mentioned in #${channel}`, message: `${socket.data.user.name} mentioned you in ${community.name}.`, link: `/communities/${communityId}/chat` });
          }
        }
        if (typeof ack === 'function') ack({ success: true, item: message });
      } catch (error) {
        if (typeof ack === 'function') ack({ success: false, message: error.message });
      }
    });
    socket.on('community:typing', ({ communityId, channel }) => {
      if (socket.rooms.has(`community:${communityId}`)) socket.to(`community:${communityId}`).emit('community:typing', { userId: idOf(socket.data.user), name: socket.data.user.name, channel });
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
