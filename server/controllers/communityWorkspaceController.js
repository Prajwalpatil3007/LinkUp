import multer from 'multer';
import { z } from 'zod';
import { Community } from '../models/Community.js';
import { CommunityMember } from '../models/CommunityMember.js';
import { CommunityContent } from '../models/CommunityContent.js';
import { CommunityPost } from '../models/CommunityPost.js';
import { Project } from '../models/Project.js';
import { Profile } from '../models/Profile.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { putFile, readFile, removeFile, validateUpload } from '../workspace/storage.js';
import { generateAssistant } from '../workspace/services.js';

const itemTypes = new Set(['announcement', 'discussion', 'event', 'project', 'poll', 'idea', 'course', 'learningPath', 'resource', 'mentorship', 'challenge', 'report', 'chat']);
const managerTypes = new Set(['announcement', 'course', 'learningPath', 'challenge']);
export const communityUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const idOf = value => String(value?._id || value || '');
const fail = (res, status, message) => res.status(status).json({ success: false, message });

export async function loadCommunityWorkspace(req, res, next) {
  try {
    const community = await Community.findById(req.params.id);
    if (!community) return fail(res, 404, 'Community not found.');
    const candidate = await CommunityMember.findOne({ community: community._id, user: req.user._id });
    const member = candidate && (!candidate.status || candidate.status === 'active') ? candidate : null;
    const isCommunityOwner = idOf(community.creator) === idOf(req.user._id);
    const isGlobalAdministrator = req.user.roles?.includes('Administrator');
    if (!member && !isCommunityOwner && !isGlobalAdministrator) return fail(res, 403, candidate?.status === 'pending' ? 'Your join request is awaiting approval.' : 'Join this community to access its workspace.');
    req.community = community;
    req.communityMember = member || (isCommunityOwner ? { role: 'Admin' } : null);
    next();
  } catch (error) { next(error); }
}

const isManager = req => req.user.roles?.includes('Administrator') || ['Admin', 'Moderator'].includes(req.communityMember?.role);
const isAdmin = req => req.user.roles?.includes('Administrator') || req.communityMember?.role === 'Admin';
const requiredManager = (req, res) => isManager(req) ? null : fail(res, 403, 'Community admin or moderator permission is required.');

export async function getWorkspaceOverview(req, res) {
  const id = req.community._id;
  const [members, items, posts] = await Promise.all([
    CommunityMember.find({ community: id }).populate('user', 'name avatar roles').sort({ joinedAt: -1 }),
    CommunityContent.find({ community: id, hidden: false }).populate('createdBy', 'name avatar roles').sort({ createdAt: -1 }).limit(100),
    CommunityPost.find({ community: id }).populate('author', 'name avatar roles').sort({ createdAt: -1 }).limit(20)
  ]);
  const events = items.filter(item => item.type === 'event' && item.data?.startsAt && Date.parse(item.data.startsAt) >= Date.now()).slice(0, 5);
  const admins = members.filter(member => ['Admin', 'Moderator'].includes(member.role));
  const reports = items.filter(item => item.type === 'report');
  const stats = {
    members: members.filter(item => !item.status || item.status === 'active').length,
    activeMembers: members.filter(item => Date.now() - Date.parse(item.joinedAt || item.createdAt) < 30 * 86400000).length,
    newMembers30d: members.filter(item => Date.now() - Date.parse(item.joinedAt || item.createdAt) < 30 * 86400000).length,
    discussions: posts.length + items.filter(item => item.type === 'discussion').length,
    engagement: items.reduce((total, item) => total + (item.reactions?.length || 0) + (item.comments?.length || 0), 0),
    eventAttendance: items.filter(item => item.type === 'event').reduce((n, item) => n + (item.data?.rsvps?.length || 0), 0),
    resources: items.filter(item => item.type === 'resource').length,
    pendingReports: reports.filter(item => item.data?.status !== 'resolved').length
  };
  res.json({ success: true, community: req.community, members, admins, stats, recentActivity: items.slice(0, 8), upcomingEvents: events, popularDiscussions: posts.slice(0, 5) });
}

export async function listWorkspaceItems(req, res) {
  const { type, search, channel, folder } = req.query;
  if (type && !itemTypes.has(type)) return fail(res, 400, 'Unsupported community workspace section.');
  let items = await CommunityContent.find({ community: req.community._id, ...(type ? { type } : {}) }).populate('createdBy', 'name avatar roles').populate('comments.author', 'name avatar').sort({ pinned: -1, createdAt: -1 });
  if (!isManager(req)) items = items.filter(item => !item.hidden && item.type !== 'report');
  if (type === 'chat') items = items.filter(item => !item.data?.recipientId || [idOf(item.createdBy), String(item.data.recipientId)].includes(idOf(req.user._id)));
  if (channel) items = items.filter(item => item.channel === channel);
  if (folder !== undefined) items = items.filter(item => (item.data?.folder || '') === folder);
  if (search) { const q = String(search).toLowerCase(); items = items.filter(item => `${item.title} ${item.content} ${item.category} ${JSON.stringify(item.data || {})}`.toLowerCase().includes(q)); }
  res.json({ success: true, count: items.length, items });
}

export async function createWorkspaceItem(req, res) {
  const { type, title, content = '', category = 'general', channel = 'general', data = {} } = req.body;
  if (!itemTypes.has(type)) return fail(res, 400, 'Unsupported community workspace item type.');
  if (managerTypes.has(type) && requiredManager(req, res)) return;
  if (type === 'report') {
    if (!/^[a-f\d]{24}$/i.test(String(data.targetId || '')) || !String(data.reason || '').trim()) return fail(res, 400, 'Choose the content and provide a report reason.');
    const contentTarget = await CommunityContent.findById(data.targetId);
    const postTarget = contentTarget ? null : await CommunityPost.findById(data.targetId);
    const target = contentTarget || postTarget;
    if (!target || idOf(target.community) !== idOf(req.community._id)) return fail(res, 404, 'Reported content was not found in this community.');
  }
  if (type === 'poll' && (!Array.isArray(data.options) || data.options.length < 2 || data.options.length > 10 || data.options.filter(option => String(option.label || '').trim()).length < 2)) return fail(res, 400, 'A poll needs between 2 and 10 non-empty options.');
  if (type === 'resource' && !data.isFolder) return fail(res, 400, 'Upload a file through the secure resource upload endpoint.');
  if (type === 'event' && (!data.startsAt || Number.isNaN(Date.parse(data.startsAt)))) return fail(res, 400, 'Enter a valid event start date.');
  if (typeof title !== 'string' || !title.trim() || title.length > 240 || typeof content !== 'string' || content.length > 20000) return fail(res, 400, 'Enter a title and valid content.');
  const safeData = { ...data };
  if (type === 'event') { safeData.rsvps = []; safeData.feedback = []; safeData.reminderSent = false; }
  if (type === 'poll') safeData.options = data.options.map(option => ({ label: String(option.label || '').trim().slice(0, 240), votes: [] })).filter(option => option.label);
  if (type === 'course' || type === 'learningPath') safeData.progress = [];
  if (type === 'resource') { delete safeData.storageKey; delete safeData.mime; delete safeData.filename; delete safeData.size; }
  const item = await CommunityContent.create({ community: req.community._id, createdBy: req.user._id, type, title: title.trim(), content, category, channel, data: safeData });
  res.status(201).json({ success: true, item });
}

export async function updateWorkspaceItem(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id)) return fail(res, 404, 'Community item not found.');
  const owns = idOf(item.createdBy) === idOf(req.user._id);
  if (!owns && !isManager(req)) return fail(res, 403, 'You can only edit your own content.');
  if (managerTypes.has(item.type) && !isManager(req)) return fail(res, 403, 'Community moderator permission is required.');
  if (['pinned', 'hidden'].some(key => req.body[key] !== undefined) && !isManager(req)) return fail(res, 403, 'Community moderator permission is required for this action.');
  if (req.body.acceptedAnswer !== undefined && !isManager(req) && !owns) return fail(res, 403, 'Only the discussion author or a moderator can accept an answer.');
  const patch = {};
  for (const key of ['title', 'content', 'category', 'channel', 'pinned', 'hidden', 'acceptedAnswer']) if (req.body[key] !== undefined) patch[key] = req.body[key];
  if (req.body.data !== undefined && req.body.data && typeof req.body.data === 'object') patch.data = { ...item.data, ...req.body.data };
  if (item.type === 'resource' && req.body.data?.storageKey !== undefined) return fail(res, 400, 'Resource storage paths cannot be changed.');
  const updated = await CommunityContent.findByIdAndUpdate(item._id, patch, { new: true });
  if (item.type === 'report' && patch.data?.status === 'resolved' && item.data?.targetId) {
    const targetId = String(item.data.targetId);
    const contentTarget = await CommunityContent.findById(targetId);
    if (contentTarget && idOf(contentTarget.community) === idOf(req.community._id)) await CommunityContent.findByIdAndUpdate(contentTarget._id, { hidden: true });
    else {
      const postTarget = await CommunityPost.findById(targetId);
      if (postTarget && idOf(postTarget.community) === idOf(req.community._id)) await CommunityPost.findByIdAndUpdate(postTarget._id, { hidden: true });
    }
  }
  res.json({ success: true, item: updated });
}

export async function deleteWorkspaceItem(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id)) return fail(res, 404, 'Community item not found.');
  if (idOf(item.createdBy) !== idOf(req.user._id) && !isManager(req)) return fail(res, 403, 'You can only remove your own content.');
  if (item.type === 'resource' && item.data?.isFolder) {
    const prefix = `${item.data.folder ? `${item.data.folder}/` : ''}${item.title}`;
    const children = (await CommunityContent.find({ community: req.community._id, type: 'resource' })).filter(entry => String(entry.data?.folder || '').startsWith(prefix));
    if (children.length) return fail(res, 409, 'Move or remove files from this folder before deleting it.');
  }
  if (item.data?.storageKey && String(item.data.storageKey).startsWith(`${idOf(req.community._id)}/`)) await removeFile(item.data.storageKey);
  await CommunityContent.findByIdAndDelete(item._id);
  res.json({ success: true });
}

export async function reactToWorkspaceItem(req, res) {
  const emoji = z.string().min(1).max(16).parse(req.body.emoji || '👍');
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id)) return fail(res, 404, 'Community item not found.');
  const reactions = item.reactions || [];
  const index = reactions.findIndex(reaction => idOf(reaction.user) === idOf(req.user._id) && reaction.emoji === emoji);
  if (index >= 0) reactions.splice(index, 1); else reactions.push({ user: req.user._id, emoji });
  await CommunityContent.findByIdAndUpdate(item._id, { reactions });
  res.json({ success: true, reactions });
}

export async function commentOnWorkspaceItem(req, res) {
  const content = String(req.body.content || '').trim();
  if (!content || content.length > 4000) return fail(res, 400, 'Enter a comment under 4,000 characters.');
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id)) return fail(res, 404, 'Community item not found.');
  const comments = [...(item.comments || []), { author: req.user._id, content, createdAt: new Date() }];
  const updated = await CommunityContent.findByIdAndUpdate(item._id, { comments }, { new: true });
  res.status(201).json({ success: true, comments: updated.comments });
}

export async function bookmarkWorkspaceItem(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id)) return fail(res, 404, 'Community item not found.');
  const bookmarks = (item.bookmarks || []).map(idOf);
  const userId = idOf(req.user._id);
  const next = bookmarks.includes(userId) ? bookmarks.filter(id => id !== userId) : [...bookmarks, userId];
  await CommunityContent.findByIdAndUpdate(item._id, { bookmarks: next });
  res.json({ success: true, bookmarked: next.includes(userId) });
}

export async function rsvpEvent(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || item.type !== 'event') return fail(res, 404, 'Community event not found.');
  const status = ['going', 'interested', 'attended'].includes(req.body.status) ? req.body.status : 'going';
  const startsAt = Date.parse(item.data?.startsAt);
  if (status !== 'attended' && Number.isFinite(startsAt) && startsAt < Date.now()) return fail(res, 409, 'This event has already started.');
  if (status === 'attended' && !isManager(req)) return fail(res, 403, 'Only a community moderator can mark attendance.');
  const targetUser = status === 'attended' ? String(req.body.userId || '') : idOf(req.user._id);
  if (status === 'attended') {
    const member = await CommunityMember.findOne({ community: req.community._id, user: targetUser });
    if (!member || (member.status && member.status !== 'active')) return fail(res, 404, 'Community attendee not found.');
  }
  const rsvps = [...(item.data?.rsvps || [])];
  const idx = rsvps.findIndex(entry => idOf(entry.user) === targetUser);
  if (idx >= 0) rsvps[idx] = { user: targetUser, status, updatedAt: new Date() }; else rsvps.push({ user: targetUser, status, updatedAt: new Date() });
  const updated = await CommunityContent.findByIdAndUpdate(item._id, { data: { ...item.data, rsvps } }, { new: true });
  res.json({ success: true, event: updated });
}

export async function submitEventFeedback(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || item.type !== 'event') return fail(res, 404, 'Community event not found.');
  if (!Number.isFinite(Date.parse(item.data?.startsAt)) || Date.parse(item.data.startsAt) >= Date.now()) return fail(res, 409, 'Feedback opens after the event starts.');
  const rsvp = (item.data?.rsvps || []).find(entry => idOf(entry.user) === idOf(req.user._id));
  if (!rsvp || !['going', 'attended'].includes(rsvp.status)) return fail(res, 403, 'RSVP to this event before submitting feedback.');
  const rating = Number(req.body.rating);
  const text = String(req.body.content || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || text.length > 2000) return fail(res, 400, 'Provide a 1–5 rating and optional feedback up to 2,000 characters.');
  const feedback = [...(item.data?.feedback || []).filter(entry => idOf(entry.user) !== idOf(req.user._id)), { user: req.user._id, rating, content: text, submittedAt: new Date() }];
  const updated = await CommunityContent.findByIdAndUpdate(item._id, { data: { ...item.data, feedback } }, { new: true });
  res.status(201).json({ success: true, feedback: updated.data.feedback });
}

export async function voteInPoll(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || item.type !== 'poll') return fail(res, 404, 'Community poll not found.');
  const optionIndex = Number(req.body.optionIndex);
  const options = [...(item.data?.options || [])];
  if (!Number.isInteger(optionIndex) || !options[optionIndex]) return fail(res, 400, 'Choose a valid poll option.');
  for (const option of options) option.votes = (option.votes || []).map(idOf).filter(id => id !== idOf(req.user._id));
  options[optionIndex].votes = [...(options[optionIndex].votes || []), req.user._id];
  const updated = await CommunityContent.findByIdAndUpdate(item._id, { data: { ...item.data, options } }, { new: true });
  res.json({ success: true, poll: updated });
}

export async function updateLearningProgress(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || !['course', 'learningPath'].includes(item.type)) return fail(res, 404, 'Learning item not found.');
  const progress = (item.data?.progress || []).map(idOf);
  const userId = idOf(req.user._id);
  const completed = progress.includes(userId);
  const updatedProgress = completed ? progress.filter(id => id !== userId) : [...progress, userId];
  const updated = await CommunityContent.findByIdAndUpdate(item._id, { data: { ...item.data, progress: updatedProgress } }, { new: true });
  res.json({ success: true, completed: !completed, item: updated });
}

export async function searchMembers(req, res) {
  const members = await CommunityMember.find({ community: req.community._id }).populate('user', 'name avatar roles skills bio interests').sort({ joinedAt: -1 });
  const q = String(req.query.search || '').trim().toLowerCase();
  const filtered = members.filter(member => member.user && (isManager(req) || !['pending', 'invited', 'rejected'].includes(member.status)) && (!q || `${member.user.name} ${(member.user.skills || []).join(' ')} ${(member.user.interests || []).join(' ')}`.toLowerCase().includes(q)));
  res.json({ success: true, members: filtered });
}

export async function updateMemberRole(req, res) {
  if (!isAdmin(req)) return fail(res, 403, 'Only a community admin can change member roles.');
  const { role } = req.body;
  if (!['Member', 'Moderator', 'Admin'].includes(role)) return fail(res, 400, 'Choose a valid community role.');
  const member = await CommunityMember.findById(req.params.memberId);
  if (!member || idOf(member.community) !== idOf(req.community._id)) return fail(res, 404, 'Community member not found.');
  if (idOf(member.user) === idOf(req.user._id) && role !== 'Admin') return fail(res, 400, 'You cannot remove your own admin access.');
  const updated = await CommunityMember.findByIdAndUpdate(member._id, { role }, { new: true });
  res.json({ success: true, member: updated });
}

export async function reviewMembershipRequest(req, res) {
  if (!isManager(req)) return fail(res, 403, 'Community moderator permission is required.');
  const member = await CommunityMember.findById(req.params.memberId);
  if (!member || idOf(member.community) !== idOf(req.community._id) || member.status !== 'pending') return fail(res, 404, 'Pending join request not found.');
  const accepted = req.body.action === 'accept';
  if (!accepted && req.body.action !== 'reject') return fail(res, 400, 'Choose accept or reject.');
  await CommunityMember.findByIdAndUpdate(member._id, { status: accepted ? 'active' : 'rejected' });
  if (accepted) {
    await Community.findByIdAndUpdate(req.community._id, { $inc: { membersCount: 1 } });
    await Profile.findByIdAndUpdate(member.user, { $addToSet: { joinedCommunities: req.community._id } });
  }
  res.json({ success: true, status: accepted ? 'active' : 'rejected' });
}

export async function inviteCommunityMember(req, res) {
  if (!isManager(req)) return fail(res, 403, 'Community moderator permission is required.');
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Enter a valid LinkUp member email address.');
  const user = await User.findOne({ email });
  if (!user) return fail(res, 404, 'No LinkUp member has that email address.');
  if (idOf(user) === idOf(req.user._id)) return fail(res, 400, 'You are already a member of this community.');
  const existing = await CommunityMember.findOne({ community: req.community._id, user: user._id });
  if (existing && ['active', 'invited', 'pending'].includes(existing.status || 'active')) return fail(res, 409, 'This person is already a member or has a pending invitation.');
  const member = existing
    ? await CommunityMember.findByIdAndUpdate(existing._id, { status: 'invited', role: 'Member' }, { new: true })
    : await CommunityMember.create({ community: req.community._id, user: user._id, role: 'Member', status: 'invited' });
  await Notification.create({ recipient: user._id, sender: req.user._id, type: 'community', title: `Invitation to ${req.community.name}`, message: `${req.user.name} invited you to join ${req.community.name}.`, link: `/communities/${req.community._id}` });
  res.status(201).json({ success: true, member });
}

export async function updateCommunitySettings(req, res) {
  if (!isAdmin(req)) return fail(res, 403, 'Only a community admin can update settings.');
  const patch = {};
  for (const field of ['name', 'description', 'isPrivate', 'rules']) if (req.body[field] !== undefined) patch[field] = req.body[field];
  if (patch.name !== undefined && (!String(patch.name).trim() || String(patch.name).length > 120)) return fail(res, 400, 'Community name must be 1 to 120 characters.');
  if (patch.description !== undefined && (!String(patch.description).trim() || String(patch.description).length > 3000)) return fail(res, 400, 'Description must be 1 to 3,000 characters.');
  if (patch.rules !== undefined && !Array.isArray(patch.rules)) patch.rules = String(patch.rules).split('\n').map(rule => rule.trim()).filter(Boolean);
  const community = await Community.findByIdAndUpdate(req.community._id, patch, { new: true });
  res.json({ success: true, community });
}

export async function linkCommunityProject(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || item.type !== 'project') return fail(res, 404, 'Community project proposal not found.');
  if (item.data?.projectId) return res.json({ success: true, projectId: item.data.projectId });
  const project = await Project.create({ title: item.title, description: item.content || item.title, category: req.community.category, requiredSkills: item.data?.skills || [], teamSize: item.data?.teamSize || 4, duration: item.data?.duration || '3 months', githubUrl: '', owner: req.user._id, members: [{ user: req.user._id, role: 'Project Lead', joinedAt: new Date() }], joinRequests: [], status: 'Active', visibility: 'Public' });
  await CommunityContent.findByIdAndUpdate(item._id, { data: { ...item.data, projectId: project._id } });
  res.status(201).json({ success: true, projectId: project._id, url: `/projects/${project._id}/workspace` });
}

export async function getLeaderboard(req, res) {
  const [members, items] = await Promise.all([CommunityMember.find({ community: req.community._id }).populate('user', 'name avatar'), CommunityContent.find({ community: req.community._id })]);
  const scores = new Map();
  for (const item of items) { const n = item.type === 'chat' ? 1 : 3; scores.set(idOf(item.createdBy), (scores.get(idOf(item.createdBy)) || 0) + n + (item.reactions?.length || 0)); }
  res.json({ success: true, leaderboard: members.map(member => ({ user: member.user, role: member.role, points: scores.get(idOf(member.user)) || 0 })).sort((a, b) => b.points - a.points).slice(0, 25) });
}

export async function uploadCommunityResource(req, res) {
  if (!req.file) return fail(res, 400, 'Choose a file to upload.');
  const mime = validateUpload(req.file);
  const stored = await putFile(idOf(req.community._id), req.file);
  try {
    const item = await CommunityContent.create({ community: req.community._id, createdBy: req.user._id, type: 'resource', title: req.body.title || req.file.originalname, content: req.body.description || '', data: { filename: req.file.originalname, mime, size: req.file.size, storageKey: stored.key, folder: String(req.body.folder || '').slice(0, 200) } });
    res.status(201).json({ success: true, item });
  } catch (error) { await removeFile(stored.key).catch(() => {}); throw error; }
}

export async function downloadCommunityResource(req, res) {
  const item = await CommunityContent.findById(req.params.itemId);
  if (!item || idOf(item.community) !== idOf(req.community._id) || item.type !== 'resource' || !item.data?.storageKey || !String(item.data.storageKey).startsWith(`${idOf(req.community._id)}/`)) return fail(res, 404, 'Community resource not found.');
  const file = await readFile(item.data.storageKey);
  res.setHeader('Content-Type', item.data.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${req.query.inline === 'true' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(item.data.filename || item.title)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(file);
}

export async function askCommunityAssistant(req, res) {
  const prompt = String(req.body.prompt || '').trim();
  if (!prompt || prompt.length > 4000) return fail(res, 400, 'Enter a question under 4,000 characters.');
  if (!process.env.AI_GATEWAY_API_KEY || !process.env.AI_MODEL) return fail(res, 503, 'AI is not configured. Set AI_GATEWAY_API_KEY and AI_MODEL on the backend.');
  const [posts, items] = await Promise.all([CommunityPost.find({ community: req.community._id }).sort({ createdAt: -1 }).limit(30), CommunityContent.find({ community: req.community._id, hidden: false }).sort({ createdAt: -1 }).limit(60)]);
  const resourceContext = [];
  for (const resource of items.filter(item => item.type === 'resource' && item.data?.mime === 'text/plain' && item.data?.storageKey && String(item.data.storageKey).startsWith(`${idOf(req.community._id)}/`)).slice(0, 8)) {
    try { resourceContext.push({ title: resource.title, text: (await readFile(resource.data.storageKey)).toString('utf8').slice(0, 5000) }); }
    catch { /* Unavailable files are omitted from assistant context. */ }
  }
  const context = {
    community: { name: req.community.name, description: req.community.description, category: req.community.category },
    discussions: posts.map(post => ({ title: post.title, content: post.content })).concat(items.filter(item => ['discussion', 'announcement', 'course', 'resource', 'event'].includes(item.type)).map(item => { const metadata = { ...(item.data || {}) }; delete metadata.storageKey; return { type: item.type, title: item.title, content: item.content, metadata }; })).slice(0, 60),
    uploadedTextResources: resourceContext
  };
  const result = await generateAssistant({ mode: 'summary', prompt: `Answer using only this authorized community content. If it does not contain the answer, say so. ${prompt}` }, context);
  res.json({ success: true, answer: result.text });
}

export async function getCommunityAnalytics(req, res) {
  if (requiredManager(req, res)) return;
  const [members, items, posts] = await Promise.all([CommunityMember.find({ community: req.community._id }), CommunityContent.find({ community: req.community._id }), CommunityPost.find({ community: req.community._id })]);
  const byType = {};
  for (const item of items) byType[item.type] = (byType[item.type] || 0) + 1;
  const active = new Set(items.filter(item => Date.now() - Date.parse(item.updatedAt || item.createdAt) < 30 * 86400000).map(item => idOf(item.createdBy)));
  res.json({ success: true, analytics: { totalMembers: members.length, activeMembers30d: active.size, newMembers30d: members.filter(member => Date.now() - Date.parse(member.joinedAt || member.createdAt) < 30 * 86400000).length, discussions: posts.length + (byType.discussion || 0), engagement: items.reduce((sum, item) => sum + (item.reactions?.length || 0) + (item.comments?.length || 0), posts.reduce((sum, post) => sum + (post.likes?.length || 0) + (post.comments?.length || 0), 0)), eventRsvps: items.filter(item => item.type === 'event').reduce((sum, item) => sum + (item.data?.rsvps?.length || 0), 0), resources: byType.resource || 0, contentByType: byType } });
}
