import { getFirebaseAdminAuth } from '../config/firebaseAdmin.js';
import { validateRegistrationEmail } from '../utils/emailValidation.js';

export async function verifyFirebaseIdentity(req, res, next) {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) {
    return res.status(401).json({ success: false, message: 'A Firebase authentication token is required.' });
  }

  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(token, true);
    if (!decoded.email || typeof decoded.email !== 'string') {
      return res.status(401).json({ success: false, message: 'The Firebase token has no verified email identity.' });
    }
    const emailCheck = validateRegistrationEmail(decoded.email);
    if (!emailCheck.valid) {
      return res.status(403).json({ success: false, message: emailCheck.message });
    }
    req.firebaseUser = decoded;
    next();
  } catch (error) {
    if (error.message?.includes('credentials are not configured') || error.message?.includes('must contain valid JSON')) {
      return res.status(503).json({ success: false, message: 'Firebase Authentication is not configured on the server.' });
    }
    return res.status(401).json({ success: false, message: 'Invalid or expired Firebase authentication token.' });
  }
}

export function requireVerifiedEmail(req, res, next) {
  if (!req.firebaseUser?.email_verified) {
    return res.status(403).json({ success: false, message: 'Verify your Gmail address before continuing.' });
  }
  next();
}
