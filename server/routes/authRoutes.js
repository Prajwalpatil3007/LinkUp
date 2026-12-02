import express from 'express';
import { register, login, getMe, logout, forgotPassword, resetPassword } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { validateAuthInput } from '../middleware/authInput.js';

const router = express.Router();

router.post('/register', validateAuthInput, register);
router.post('/login', validateAuthInput, login);
router.post('/logout', logout);
router.get('/me', protect, getMe);
router.post('/forgot-password', validateAuthInput, forgotPassword);
router.post('/reset-password', validateAuthInput, resetPassword);

export default router;
