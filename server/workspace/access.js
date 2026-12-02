import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
export const idOf = (value) => String(value?._id || value || '');
export const fail = (status, message) => Object.assign(new Error(message), { status });
export function roleFor(project, user) {
  if (idOf(project.owner) === idOf(user)) return 'Project Owner';
  const role = project.members?.find((member) => idOf(member.user) === idOf(user))?.role;
  if (!role) return null;
  return ['Team Leader', 'Viewer'].includes(role) ? role : 'Team Member';
}
export const canManage = (role) => ['Project Owner', 'Team Leader'].includes(role);
export async function requireProject(req, res, next) {
  try {
    const project = await Project.findById(req.params.projectId);
    if (!project || !roleFor(project, req.user))
      throw fail(404, 'Workspace not found or access denied.');
    req.project = project;
    req.projectRole = roleFor(project, req.user);
    next();
  } catch (error) {
    next(error);
  }
}
export function writable(req) {
  if (req.projectRole === 'Viewer') throw fail(403, 'Viewers have read-only access.');
  if (req.project.status === 'Archived') throw fail(409, 'This project is archived.');
}
export function manager(req) {
  writable(req);
  if (!canManage(req.projectRole)) throw fail(403, 'A project owner or team leader is required.');
}
export function owner(req) {
  if (req.projectRole !== 'Project Owner')
    throw fail(403, 'Only the project owner can perform this action.');
}
export async function memberIds(project) {
  const ids = [
    ...new Set([
      idOf(project.owner),
      ...(project.members || []).map((member) => idOf(member.user)),
    ]),
  ];
  const users = await User.find({ _id: { $in: ids } });
  return users.map((user) => ({
    _id: user._id,
    name: user.name,
    avatar: user.avatar,
    skills: user.skills || [],
    role: roleFor(project, user),
  }));
}
