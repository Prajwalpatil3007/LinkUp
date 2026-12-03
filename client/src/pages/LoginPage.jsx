import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { validateRegistrationEmail } from '../utils/emailValidation';

export default function LoginPage() {
  const { login, firebaseUser, resendVerification, resetPassword } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [resending, setResending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const emailValidation = validateRegistrationEmail(email);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!emailValidation.valid) {
      setError(emailValidation.message);
      return;
    }
    setSubmitting(true);
    try {
      const result = await login(emailValidation.normalized, password);
      if (result.verificationRequired) {
        setPendingVerification(true);
        setError('Please verify your Gmail address before signing in.');
      } else if (result.needsProfileCompletion) {
        navigate('/register?complete=1', { replace: true });
      } else {
        addToast('Welcome back to LinkUp!', 'success');
        navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
      }
    } catch (loginError) {
      setError(loginError.code === 'auth/invalid-credential' || loginError.code === 'auth/user-not-found' || loginError.code === 'auth/wrong-password'
        ? 'No matching Gmail account and password were found.'
        : loginError.message || 'Login failed. Check your credentials and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError('');
    try {
      await resendVerification();
      addToast('Verification email sent! Please check your Gmail inbox.', 'success');
    } catch (sendError) {
      setError(sendError.code === 'auth/too-many-requests' ? 'Too many verification requests. Please wait before trying again.' : sendError.message);
    } finally {
      setResending(false);
    }
  };

  const forgotPassword = async () => {
    setError('');
    if (!emailValidation.valid) {
      setError(emailValidation.message || 'Enter your Gmail address first.');
      return;
    }
    setResetting(true);
    try {
      await resetPassword(emailValidation.normalized);
      addToast('If an account exists for that address, a password reset email has been sent.', 'info');
    } catch (resetError) {
      setError(resetError.code === 'auth/too-many-requests' ? 'Too many password reset requests. Please wait before trying again.' : resetError.message);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', backgroundColor: 'var(--color-bg)' }}>
      <section className="card" style={{ maxWidth: 460, width: '100%', padding: '36px 32px' }}>
        <header style={{ textAlign: 'center', marginBottom: 26 }}>
          <div style={{ width: 48, height: 48, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-navy)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}><ShieldCheck size={22} color="var(--color-teal)" /></div>
          <h2 style={{ fontSize: '1.6rem', color: 'var(--color-navy)' }}>Log In to LinkUp</h2>
          <p style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', marginTop: 4 }}>Sign in with your verified Gmail account.</p>
        </header>

        {error && <div role="alert" style={{ padding: '10px 14px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-sm)', fontSize: 13.5, marginBottom: 18, border: '1px solid #FCA5A5' }}>{error}</div>}
        {pendingVerification && <div style={{ marginBottom: 18 }}><button type="button" className="btn btn-outline" onClick={resend} disabled={resending} style={{ width: '100%' }}><RefreshCw size={15} />{resending ? 'Sending…' : 'Resend verification email'}</button><p className="form-hint" style={{ textAlign: 'center' }}>After clicking the link in Gmail, return here and sign in again.</p></div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group"><label className="form-label" htmlFor="login-email">Gmail address</label><div style={{ position: 'relative' }}><Mail size={17} color="var(--color-text-light)" style={{ position: 'absolute', left: 14, top: 13 }} /><input id="login-email" type="email" autoComplete="email" className="form-input" style={{ paddingLeft: 42 }} placeholder="name@gmail.com" value={email} onChange={(event) => setEmail(event.target.value)} required /></div></div>
          <div className="form-group"><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}><label className="form-label" htmlFor="login-password" style={{ margin: 0 }}>Password</label><button type="button" onClick={forgotPassword} disabled={resetting} style={{ background: 'none', border: 'none', color: 'var(--color-teal)', fontSize: 12, cursor: 'pointer', fontWeight: 500 }}>{resetting ? 'Sending…' : 'Forgot password?'}</button></div><div style={{ position: 'relative' }}><Lock size={17} color="var(--color-text-light)" style={{ position: 'absolute', left: 14, top: 13 }} /><input id="login-password" type="password" autoComplete="current-password" className="form-input" style={{ paddingLeft: 42 }} placeholder="Password" value={password} onChange={(event) => setPassword(event.target.value)} required /></div></div>
          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ width: '100%', marginTop: 8, padding: 12 }}>{submitting ? 'Authenticating…' : 'Sign In to LinkUp'}</button>
        </form>

        <div style={{ textAlign: 'center', marginTop: 24, fontSize: 13.5, color: 'var(--color-text-secondary)' }}>New to LinkUp? <Link to="/register" style={{ fontWeight: 600, color: 'var(--color-teal)' }}>Create a verified account</Link></div>
      </section>
    </div>
  );
}
