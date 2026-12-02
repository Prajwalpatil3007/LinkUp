import { publicUser } from '../utils/publicUser.js';
import { randomBytes, createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { User, hashPassword, matchPassword } from '../models/User.js';
import { Profile } from '../models/Profile.js';

const signToken = (id) => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d'
  });
};

export const register = async (req, res) => {
  try {
    const { name, email, password, roles, location, bio, skills, interests } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide name, email, and password.' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'An account with this email address already exists.' });
    }

    const userId = new mongoose.Types.ObjectId().toString();
    const token = signToken(userId);
    const hashedPassword = await hashPassword(password);
    const assignedRoles = Array.isArray(roles)
      ? roles.filter((role) => role !== 'Administrator')
      : [];
    if (!assignedRoles.length) assignedRoles.push('Student');

    // Generate avatar url with initials
    const avatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=176B87&color=ffffff&bold=true`;

    const user = await User.create({
      _id: userId,
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      roles: assignedRoles,
      location: location || '',
      bio: bio || '',
      skills: Array.isArray(skills) ? skills : (skills ? skills.split(',').map(s => s.trim()) : []),
      interests: Array.isArray(interests) ? interests : (interests ? interests.split(',').map(i => i.trim()) : []),
      avatar
    });

    // Create user's profile
    try {
      await Profile.create({
        user: user._id,
        headline: `${assignedRoles[0]} enthusiastic about collaboration`,
        education: [],
        experience: [],
        expertise: user.skills || [],
        availability: 'Flexible',
        projectExperience: '',
        joinedCommunities: [],
        participationHistory: [],
        socialLinks: { github: '', linkedin: '', website: '' }
      });

    } catch (error) {
      await User.findByIdAndDelete(user._id);
      throw error;
    }

    const userObj = publicUser(user);

    res.status(201).json({
      success: true,
      message: 'Registration successful! Welcome to LinkUp.',
      token,
      user: userObj
    });
  } catch (err) {
    console.error('Registration error:', err);
    const status = err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500;
    res.status(status).json({ success: false, message: status === 409 ? 'An account with this email address already exists.' : 'Registration failed. Please check your details or try again later.' });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide both email and password.' });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials. User does not exist.' });
    }

    if (user.isSuspended) {
      return res.status(403).json({ success: false, message: 'Your account has been suspended by an administrator.' });
    }

    const isMatch = await matchPassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = signToken(user._id);

    const userObj = publicUser(user);

    res.status(200).json({
      success: true,
      message: 'Logged in successfully.',
      token,
      user: userObj
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'Server error during login: ' + err.message });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    const userObj = publicUser(user);

    const profile = await Profile.findOne({ user: req.user._id });

    res.status(200).json({
      success: true,
      user: userObj,
      profile: profile || null
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const logout = (req, res) => {
  res.status(200).json({
    success: true,
    message: 'User logged out successfully.'
  });
};

export const forgotPassword = async (req, res) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ success: false, message: 'Password recovery is unavailable until an email delivery service is configured. Contact support.' });
    }
    const { email } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase() });
    if (!user) {
      return res.status(404).json({ success: false, message: 'No account found with this email address.' });
    }

    // Development-only reset code. Production requires a private email delivery flow.
    const resetToken = randomBytes(32).toString('hex');
    await User.findByIdAndUpdate(user._id, {
      resetPasswordToken: createHash('sha256').update(resetToken).digest('hex'),
      resetPasswordExpires: new Date(Date.now() + 3600000)
    });

    res.status(200).json({
      success: true,
      message: `Password reset instructions sent. For demonstration, your one-time reset code is: ${resetToken}`,
      resetToken
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { email, resetToken, newPassword } = req.body;
    const user = await User.findOne({ email: email?.toLowerCase() });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid email address.' });
    }

    if (typeof resetToken !== 'string' || !resetToken || !user.resetPasswordToken ||
        !user.resetPasswordExpires || new Date(user.resetPasswordExpires).getTime() <= Date.now() ||
        user.resetPasswordToken !== createHash('sha256').update(resetToken).digest('hex')) {
      return res.status(400).json({ success: false, message: 'Invalid or expired reset token.' });
    }

    const hashedPassword = await hashPassword(newPassword);
    await User.findByIdAndUpdate(user._id, {
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpires: null
    });

    res.status(200).json({
      success: true,
      message: 'Password reset successfully! You can now log in with your new password.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
