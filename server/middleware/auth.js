import { User } from '../models/User.js';
import { verifyFirebaseIdentity, requireVerifiedEmail } from './firebaseAuth.js';
import { gmailIdentityKey } from '../utils/emailValidation.js';

export const protect = async (req, res, next) => {
  verifyFirebaseIdentity(req, res, (identityError) => {
    if (identityError) return next(identityError);
    requireVerifiedEmail(req, res, async () => {
      try {
        const user = await User.findOne({ firebaseUid: req.firebaseUser.uid });
        if (!user) {
          return res.status(403).json({ success: false, message: 'Complete your LinkUp profile to activate your account.' });
        }
        if (user.emailVerified !== true || gmailIdentityKey(user.email) !== gmailIdentityKey(req.firebaseUser.email)) {
          return res.status(403).json({ success: false, message: 'The verified email does not match this LinkUp account.' });
        }
        if (user.isSuspended) {
          return res.status(403).json({ success: false, message: 'Your account has been suspended by an administrator. Please contact support.' });
        }
        req.user = user;
        next();
      } catch {
        res.status(401).json({ success: false, message: 'Unable to verify your account. Please sign in again.' });
      }
    });
  });
};

export const optionalAuth = (req, res, next) => req.headers.authorization ? protect(req, res, next) : next();
