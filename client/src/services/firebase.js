import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Object.values(config).every(Boolean);
const app = firebaseConfigured
  ? (getApps()[0] || initializeApp(config))
  : null;
export const firebaseAuth = app ? getAuth(app) : null;

export function requireFirebaseAuth() {
  if (!firebaseAuth) {
    throw new Error('Email verification is not configured yet. Please contact the LinkUp administrator.');
  }
  return firebaseAuth;
}
