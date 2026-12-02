import { USER_ROLES } from '../utils/constants.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const publicRoles = (roles) =>
  Array.isArray(roles) &&
  roles.length > 0 &&
  roles.every(
    (role) => typeof role === 'string' && USER_ROLES.includes(role) && role !== 'Administrator',
  );

export function validateAuthInput(req, res, next) {
  const body = req.body || {};
  if (typeof body.email !== 'string' || !emailPattern.test(body.email.trim())) {
    return res.status(400).json({ success: false, message: 'A valid email address is required.' });
  }
  body.email = body.email.trim().toLowerCase();
  const password = req.path === '/reset-password' ? body.newPassword : body.password;
  if (
    ['/register', '/login', '/reset-password'].includes(req.path) &&
    (typeof password !== 'string' ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      password.length < (req.path === '/login' ? 1 : 8))
  ) {
    return res
      .status(400)
      .json({
        success: false,
        message: 'Password must contain at least 8 characters and at most 72 UTF-8 bytes.',
      });
  }
  if (req.path === '/register') {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return res.status(400).json({ success: false, message: 'Name is required.' });
    }
    body.name = body.name.trim();
    if (body.roles !== undefined && !publicRoles(body.roles)) {
      return res
        .status(400)
        .json({ success: false, message: 'Choose valid public account roles.' });
    }
    for (const field of ['skills', 'interests']) {
      if (
        body[field] !== undefined &&
        typeof body[field] !== 'string' &&
        !(Array.isArray(body[field]) && body[field].every((item) => typeof item === 'string'))
      ) {
        return res
          .status(400)
          .json({ success: false, message: `${field} must be text or a list of text values.` });
      }
    }
  }
  next();
}
