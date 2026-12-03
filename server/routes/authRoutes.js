import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { activateAccount, login, migrateLegacyLogin, getMe, logout } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { validateEmailPasswordInput, validateProfileInput } from '../middleware/authInput.js';
import { verifyFirebaseIdentity, requireVerifiedEmail } from '../middleware/firebaseAuth.js';

const router = express.Router();
const activationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many activation attempts. Please wait before trying again.' },
});

router.post('/activate', activationLimiter, verifyFirebaseIdentity, requireVerifiedEmail, validateProfileInput, activateAccount);
router.post('/migrate-login', validateEmailPasswordInput, migrateLegacyLogin);
router.post('/login', verifyFirebaseIdentity, requireVerifiedEmail, login);
router.post('/logout', verifyFirebaseIdentity, requireVerifiedEmail, logout);
router.get('/me', protect, getMe);

export default router;
