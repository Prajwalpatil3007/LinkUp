import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, MailWarning } from 'lucide-react';
import { applyActionCode, confirmPasswordReset, reload, verifyPasswordResetCode } from 'firebase/auth';
import { firebaseAuth, requireFirebaseAuth } from '../services/firebase';

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState('working');
  const [message, setMessage] = useState('Confirming your Gmail verification…');
  const [resetEmail, setResetEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    let active = true;
    const verify = async () => {
      const mode = searchParams.get('mode');
      const code = searchParams.get('oobCode');
      if (!code || !['verifyEmail', 'resetPassword'].includes(mode)) {
        // With handleCodeInApp:false Firebase completes the action on its hosted
        // handler, then redirects to the continue URL without the one-time code.
        // Refresh any signed-in user before deciding whether this is actually
        // an invalid link. This UI never grants access; the backend still checks
        // the Firebase ID token's email_verified claim.
        try {
          const authUser = firebaseAuth?.currentUser;
          if (authUser) {
            await reload(authUser);
            if (authUser.emailVerified) {
              if (active) {
                setStatus('success');
                setMessage('Your Gmail address is verified. Sign in or continue to complete your LinkUp profile.');
              }
              return;
            }
          }
        } catch {
          // Fall through to the actionable invalid-link state.
        }
        if (active) {
          setStatus('invalid');
          setMessage('Firebase returned without a verification code. Sign in to refresh your verification status, or request a new verification email.');
        }
        return;
      }
      try {
        if (mode === 'resetPassword') {
          const accountEmail = await verifyPasswordResetCode(requireFirebaseAuth(), code);
          if (active) {
            setResetEmail(accountEmail);
            setStatus('reset');
            setMessage('Choose a new password for your LinkUp account.');
          }
          return;
        }
        await applyActionCode(requireFirebaseAuth(), code);
        if (firebaseAuth.currentUser) await reload(firebaseAuth.currentUser);
        if (active) {
          setStatus('success');
          setMessage('Your Gmail address is verified. Sign in or continue to complete your LinkUp profile.');
        }
      } catch (error) {
        if (!active) return;
        setStatus('invalid');
        if (['auth/expired-action-code', 'auth/invalid-action-code'].includes(error.code)) {
          setMessage('This email action link has expired or has already been used. Sign in if you already completed it, or request a new email.');
        } else {
          setMessage('We could not verify this address. Please request a fresh verification email and try again.');
        }
      }
    };
    verify();
    return () => { active = false; };
  }, [searchParams]);

  const savePassword = async (event) => {
    event.preventDefault();
    setResetError('');
    if (newPassword.length < 8) {
      setResetError('Use a password with at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await confirmPasswordReset(requireFirebaseAuth(), searchParams.get('oobCode'), newPassword);
      setStatus('resetSuccess');
      setMessage('Your password has been updated. You can sign in now.');
    } catch (error) {
      setResetError(error.code === 'auth/expired-action-code' || error.code === 'auth/invalid-action-code'
        ? 'This password reset link expired or was already used. Request another reset email.'
        : error.message || 'Could not update your password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div style={{ minHeight: '70vh', display: 'grid', placeItems: 'center', padding: 24, backgroundColor: 'var(--color-bg)' }}>
      <section className="card" style={{ maxWidth: 500, width: '100%', padding: 36, textAlign: 'center' }}>
        <div style={{ width: 52, height: 52, borderRadius: 'var(--radius-md)', margin: '0 auto 16px', display: 'grid', placeItems: 'center', background: status === 'success' ? 'var(--color-teal)' : 'var(--color-navy)', color: '#fff' }}>
          {status === 'success' || status === 'resetSuccess' ? <CheckCircle2 size={24} /> : <MailWarning size={24} />}
        </div>
        <h2 style={{ color: 'var(--color-navy)' }}>{status === 'success' ? 'Email verification successful' : status === 'reset' ? 'Reset your password' : status === 'resetSuccess' ? 'Password updated' : status === 'invalid' ? 'Email action could not be completed' : 'Verifying your email'}</h2>
        <p role="status" style={{ color: 'var(--color-text-secondary)', margin: '12px 0 22px' }}>{message}</p>
        {status === 'reset' && <form onSubmit={savePassword} style={{ textAlign: 'left' }}>
          <p className="form-hint" style={{ marginBottom: 12 }}>Password reset for {resetEmail}</p>
          {resetError && <div role="alert" style={{ padding: 10, color: 'var(--color-danger)', background: 'var(--color-danger-bg)', marginBottom: 12 }}>{resetError}</div>}
          <div className="form-group"><label className="form-label" htmlFor="reset-password">New password</label><input id="reset-password" type="password" className="form-input" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></div>
          <div className="form-group"><label className="form-label" htmlFor="reset-confirm">Confirm new password</label><input id="reset-confirm" type="password" className="form-input" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></div>
          <button className="btn btn-primary" type="submit" disabled={savingPassword} style={{ width: '100%' }}>{savingPassword ? 'Updating…' : 'Update password'}</button>
        </form>}
        {status === 'success' && <Link className="btn btn-primary" to="/register?complete=1">Continue to profile</Link>}
        {status === 'resetSuccess' && <Link className="btn btn-primary" to="/login">Sign in to LinkUp</Link>}
        {status === 'invalid' && <div style={{ display: 'grid', gap: 10 }}>
          <Link className="btn btn-primary" to="/login">Sign in to refresh verification</Link>
          <Link className="btn btn-outline" to="/register?pending=1">Request a new verification email</Link>
        </div>}
      </section>
    </div>
  );
}
