import { USER_ROLES } from '../utils/constants.js';
import { validateRegistrationEmail } from '../utils/emailValidation.js';
export const publicRoles = (roles) =>
  Array.isArray(roles) &&
  roles.length > 0 &&
  roles.every(
    (role) => typeof role === 'string' && USER_ROLES.includes(role) && role !== 'Administrator',
  );

export function validateProfileInput(req, res, next) {
  const body = req.body || {};
  if (typeof body.name !== 'string' || !body.name.trim()) {
    return res.status(400).json({ success: false, message: 'Name is required to complete your profile.' });
  }
  body.name = body.name.trim();
  if (body.roles !== undefined && !publicRoles(body.roles)) {
    return res.status(400).json({ success: false, message: 'Choose a valid public account role.' });
  }
  for (const field of ['skills', 'interests']) {
    if (body[field] !== undefined && (!Array.isArray(body[field]) || !body[field].every((item) => typeof item === 'string'))) {
      return res.status(400).json({ success: false, message: `${field} must be a list of text values.` });
    }
  }
  next();
}

export function validateEmailPasswordInput(req, res, next) {
  const body = req.body || {};
  const emailCheck = validateRegistrationEmail(body.email);
  if (!emailCheck.valid) {
    return res.status(400).json({ success: false, message: emailCheck.message });
  }
  body.email = emailCheck.email || String(body.email).trim().toLowerCase();
  if (typeof body.password !== 'string' || body.password.length < 1 || Buffer.byteLength(body.password, 'utf8') > 72) {
    return res.status(400).json({ success: false, message: 'A valid password is required.' });
  }
  next();
}
