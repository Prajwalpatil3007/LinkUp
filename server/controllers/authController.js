import { publicUser } from '../utils/publicUser.js';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { User, hashPassword, matchPassword } from '../models/User.js';
import { Profile } from '../models/Profile.js';
import { getFirebaseAdminAuth } from '../config/firebaseAdmin.js';
import { gmailIdentityKey } from '../utils/emailValidation.js';

async function findGmailAccount(email) {
  const key = gmailIdentityKey(email);
  const indexed = await User.findOne({ emailCanonical: key });
  if (indexed) return indexed;
  const exact = await User.findOne({ email: email.toLowerCase() });
  if (exact) return exact;
  const legacyUsers = await User.find({ emailCanonical: { $exists: false } });
  const legacy = legacyUsers.find((candidate) => gmailIdentityKey(candidate.email) === key);
  if (!legacy) return null;
  return User.findByIdAndUpdate(legacy._id, { emailCanonical: key });
}

function isConfiguredAdministrator(email) {
  const configuredEmail = process.env.LINKUP_ADMIN_EMAIL?.trim().toLowerCase();
  return Boolean(configuredEmail && email && gmailIdentityKey(configuredEmail) === gmailIdentityKey(email));
}

export const activateAccount = async (req, res) => {
  try {
    const identity = req.firebaseUser;
    if (!identity?.email_verified || !identity.email || !identity.uid) {
      return res.status(403).json({ success: false, message: 'Verify your Gmail address before activating your account.' });
    }
    const email = identity.email.trim().toLowerCase();
    if (!email.endsWith('@gmail.com')) {
      return res.status(400).json({ success: false, message: 'Please use a verified Gmail address.' });
    }
    const { name, roles, location, bio, skills, interests } = req.body;
    const emailCanonical = gmailIdentityKey(email);
    let user = await User.findOne({ firebaseUid: identity.uid });
    if (user && gmailIdentityKey(user.email) !== emailCanonical) {
      return res.status(403).json({ success: false, message: 'The verified Gmail does not match this LinkUp account.' });
    }
    if (!user) user = await findGmailAccount(email);
    if (user?.firebaseUid && user.firebaseUid !== identity.uid) {
      return res.status(409).json({ success: false, message: 'An account with this Gmail address is already linked to another authentication account. Please sign in or contact support.' });
    }
    const assignedRoles = Array.isArray(roles)
      ? roles.filter((role) => role !== 'Administrator')
      : [];
    if (!assignedRoles.length) assignedRoles.push('Student');
    if (isConfiguredAdministrator(email)) assignedRoles.push('Administrator');
    const safeName = name.trim();
    const userId = user?._id || new mongoose.Types.ObjectId().toString();
    const userSkills = Array.isArray(skills) ? skills : [];
    const userInterests = Array.isArray(interests) ? interests : [];
    const avatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(safeName)}&background=176B87&color=ffffff&bold=true`;

    if (user) {
      user = await User.findByIdAndUpdate(user._id, {
        firebaseUid: identity.uid,
        email: email,
        emailCanonical,
        emailVerified: true,
        name: safeName,
        roles: assignedRoles,
        location: location || '',
        bio: bio || '',
        skills: userSkills,
        interests: userInterests,
        avatar,
        password: await hashPassword(randomBytes(48).toString('hex')),
      });
    } else {
      user = await User.create({
        _id: userId,
        name: safeName,
        email,
        emailCanonical,
        firebaseUid: identity.uid,
        emailVerified: true,
        password: await hashPassword(randomBytes(48).toString('hex')),
        roles: assignedRoles,
        location: location || '',
        bio: bio || '',
        skills: userSkills,
        interests: userInterests,
        avatar,
      });
    }

    const profile = await Profile.findOne({ user: user._id });
    if (!profile) {
      await Profile.create({
        user: user._id,
        headline: `${assignedRoles[0]} enthusiastic about collaboration`,
        education: [], experience: [], expertise: userSkills, availability: 'Flexible',
        projectExperience: '', joinedCommunities: [], participationHistory: [],
        socialLinks: { github: '', linkedin: '', website: '' },
      });
    }
    const userObj = publicUser(user);
    return res.status(200).json({
      success: true,
      message: 'Email verified and LinkUp account activated.',
      user: userObj,
    });
  } catch (err) {
    console.error('Account activation error:', err);
    const status = err.code === 11000 ? 409 : err.name === 'ValidationError' ? 400 : 500;
    return res.status(status).json({ success: false, message: status === 409 ? 'An account with this Gmail address already exists.' : 'Account activation failed. Please try again.' });
  }
};

export const login = async (req, res) => {
  try {
    const identity = req.firebaseUser;
    if (!identity?.email_verified) {
      return res.status(403).json({ success: false, code: 'EMAIL_NOT_VERIFIED', message: 'Verify your Gmail address before signing in.' });
    }
    let user = await User.findOne({ firebaseUid: identity.uid });
    if (!user) {
      return res.status(409).json({ success: false, code: 'PROFILE_INCOMPLETE', message: 'Your Gmail is verified. Complete your LinkUp profile to activate your account.' });
    }
    if (user.emailVerified !== true || gmailIdentityKey(user.email) !== gmailIdentityKey(identity.email)) {
      return res.status(403).json({ success: false, message: 'This verified Gmail is not linked to the active LinkUp account.' });
    }
    if (user.isSuspended) {
      return res.status(403).json({ success: false, message: 'Your account has been suspended by an administrator.' });
    }
    if (isConfiguredAdministrator(identity.email) && !user.roles?.includes('Administrator')) {
      user = await User.findByIdAndUpdate(user._id, {
        $addToSet: { roles: 'Administrator' },
      }, { new: true });
    }
    return res.status(200).json({
      success: true,
      message: 'Logged in successfully.',
      user: publicUser(user),
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
};

export const migrateLegacyLogin = async (req, res) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const user = await findGmailAccount(email);
    if (!user || !await matchPassword(req.body.password, user.password)) {
      return res.status(401).json({ success: false, message: 'No matching Gmail account and password were found.' });
    }
    if (user.firebaseUid) {
      return res.status(409).json({ success: false, message: 'This account is already linked to Firebase. Sign in or reset its password.' });
    }
    const auth = getFirebaseAdminAuth();
    try {
      await auth.getUserByEmail(email);
      return res.status(409).json({ success: false, message: 'A Firebase account already uses this Gmail. Sign in or reset its password.' });
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
    await auth.createUser({ email, password: req.body.password, displayName: user.name, emailVerified: false, disabled: Boolean(user.isSuspended) });
    return res.status(200).json({ success: true, message: 'Legacy account confirmed. Verify your Gmail to continue.' });
  } catch (error) {
    if (error.code === 'auth/email-already-exists') {
      return res.status(409).json({ success: false, message: 'A Firebase account already uses this Gmail. Sign in or reset its password.' });
    }
    if (error.message?.includes('credentials are not configured')) {
      return res.status(503).json({ success: false, message: 'Firebase Authentication is not configured on the server.' });
    }
    console.error('Legacy account migration failed:', error);
    return res.status(503).json({ success: false, message: 'Could not migrate this account to verified Gmail sign-in. Please try later.' });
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

export const logout = async (req, res) => {
  try {
    await getFirebaseAdminAuth().revokeRefreshTokens(req.firebaseUser.uid);
    return res.status(200).json({ success: true, message: 'User logged out successfully.' });
  } catch {
    return res.status(503).json({ success: false, message: 'The session could not be revoked on the server.' });
  }
};

