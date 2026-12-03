import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { authAPI } from '../services/api';
import { firebaseAuth, requireFirebaseAuth } from '../services/firebase';

const AuthContext = createContext(null);
const verificationSettings = () => ({
  url: `${window.location.origin}/verify-email`,
  handleCodeInApp: false,
});

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);

  const refreshLinkUpUser = async (authUser = firebaseAuth?.currentUser) => {
    if (!authUser?.emailVerified) {
      setUser(null);
      setProfile(null);
      setNeedsProfileCompletion(false);
      return null;
    }
    await authUser.getIdToken(true);
    try {
      const response = await authAPI.getMe();
      setUser(response.data.user);
      setProfile(response.data.profile || null);
      setNeedsProfileCompletion(false);
      return response.data.user;
    } catch (error) {
      setUser(null);
      setProfile(null);
      if (error.status === 403 || error.code === 'PROFILE_INCOMPLETE' || error.message?.includes('Complete your LinkUp profile')) {
        setNeedsProfileCompletion(true);
        return null;
      }
      throw error;
    }
  };

  useEffect(() => {
    if (!firebaseAuth) {
      setLoading(false);
      return undefined;
    }
    return onAuthStateChanged(firebaseAuth, async (authUser) => {
      setFirebaseUser(authUser);
      try {
        if (authUser?.emailVerified) await refreshLinkUpUser(authUser);
        else {
          setUser(null);
          setProfile(null);
          setNeedsProfileCompletion(false);
        }
      } catch (error) {
        console.warn('Could not refresh LinkUp session:', error.message);
        setUser(null);
        setProfile(null);
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const register = async ({ email, password }) => {
    const auth = requireFirebaseAuth();
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await sendEmailVerification(credential.user, verificationSettings());
    sessionStorage.setItem(`linkup-verification-sent:${email.trim().toLowerCase()}`, String(Date.now()));
    setFirebaseUser(credential.user);
    return { verificationPending: true };
  };

  const login = async (email, password) => {
    const auth = requireFirebaseAuth();
    let credential;
    try {
      credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (firebaseError) {
      if (!['auth/user-not-found', 'auth/invalid-credential'].includes(firebaseError.code)) throw firebaseError;
      try {
        await authAPI.migrateLegacyLogin({ email: email.trim(), password });
        credential = await signInWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(credential.user, verificationSettings());
        sessionStorage.setItem(`linkup-verification-sent:${email.trim().toLowerCase()}`, String(Date.now()));
      } catch (migrationError) {
        if (migrationError.status === 401 || migrationError.status === 409) throw firebaseError;
        throw migrationError;
      }
    }
    await reload(credential.user);
    setFirebaseUser(credential.user);
    if (!credential.user.emailVerified) return { verificationRequired: true };
    try {
      const response = await authAPI.login();
      setUser(response.data.user);
      const me = await authAPI.getMe();
      setProfile(me.data.profile || null);
      setNeedsProfileCompletion(false);
      return { success: true, user: response.data.user };
    } catch (error) {
      if (error.status === 409 || error.message?.includes('Complete your LinkUp profile')) {
        setNeedsProfileCompletion(true);
        return { needsProfileCompletion: true };
      }
      throw error;
    }
  };

  const resendVerification = async () => {
    const authUser = firebaseAuth?.currentUser;
    if (!authUser) throw new Error('Sign in with the Gmail address awaiting verification, then resend the email.');
    await reload(authUser);
    if (authUser.emailVerified) return { alreadyVerified: true };
    const key = `linkup-verification-sent:${authUser.email.toLowerCase()}`;
    const sentAt = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - sentAt < 60_000) {
      const waitSeconds = Math.ceil((60_000 - (Date.now() - sentAt)) / 1000);
      const error = new Error(`Please wait ${waitSeconds} seconds before requesting another verification email.`);
      error.code = 'auth/too-many-requests';
      throw error;
    }
    await sendEmailVerification(authUser, verificationSettings());
    sessionStorage.setItem(key, String(Date.now()));
    return { sent: true };
  };

  const refreshVerification = async () => {
    const authUser = firebaseAuth?.currentUser;
    if (!authUser) return false;
    await reload(authUser);
    setFirebaseUser(authUser);
    return Boolean(authUser.emailVerified);
  };

  const completeRegistration = async (profileData) => {
    const authUser = firebaseAuth?.currentUser;
    if (!authUser) throw new Error('Sign in with your verified Gmail address to finish registration.');
    await reload(authUser);
    if (!authUser.emailVerified) throw new Error('Verify your Gmail address before completing your profile.');
    await authUser.getIdToken(true);
    await authAPI.activate(profileData);
    const me = await authAPI.getMe();
    setFirebaseUser(authUser);
    setUser(me.data.user);
    setProfile(me.data.profile || null);
    setNeedsProfileCompletion(false);
    return me.data.user;
  };

  const resetPassword = async (email) => sendPasswordResetEmail(requireFirebaseAuth(), email.trim());

  const logout = async () => {
    if (firebaseAuth) {
      try { await authAPI.logout(); } catch { /* Local sign-out still completes if the server is unreachable. */ }
      await signOut(firebaseAuth);
    }
    setUser(null);
    setProfile(null);
    setFirebaseUser(null);
    setNeedsProfileCompletion(false);
  };

  const updateUserData = (updatedUser, updatedProfile) => {
    if (updatedUser) setUser(updatedUser);
    if (updatedProfile) setProfile(updatedProfile);
  };

  const value = useMemo(() => ({
    user, profile, firebaseUser, loading, needsProfileCompletion,
    login, register, completeRegistration, resendVerification,
    refreshVerification, refreshLinkUpUser, resetPassword, logout, updateUserData,
    isAdmin: user?.roles?.includes('Administrator') || false,
    isAuthenticated: Boolean(user),
  }), [user, profile, firebaseUser, loading, needsProfileCompletion]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
