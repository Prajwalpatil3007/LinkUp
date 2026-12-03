import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, UserPlus, RefreshCw, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { APPROVED_CATEGORIES, USER_ROLES } from '../utils/constants';
import { validateRegistrationEmail } from '../utils/emailValidation';

const initialProfile = {
  name: '', location: '', bio: '', skills: '', roles: ['Student'],
  interests: ['Academics and Research', 'Technology and Digital Awareness'],
};

function firebaseMessage(error) {
  if (error.code === 'auth/email-already-in-use') return 'An account with this Gmail already exists. Sign in or reset its password.';
  if (error.code === 'auth/weak-password') return 'Choose a stronger password with at least 8 characters.';
  if (error.code === 'auth/too-many-requests') return 'Too many attempts. Please wait before trying again.';
  return error.message || 'Registration failed. Please try again.';
}

export default function RegisterPage() {
  const { register, firebaseUser, user, loading, needsProfileCompletion, resendVerification, refreshVerification, completeRegistration } = useAuth();
  const { addToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profile, setProfile] = useState(initialProfile);
  const [stage, setStage] = useState(params.has('complete') || needsProfileCompletion ? 'profile' : params.has('pending') ? 'pending' : 'credentials');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const validation = validateRegistrationEmail(email);

  useEffect(() => {
    if (!params.has('complete') && !needsProfileCompletion) return;
    if (firebaseUser?.emailVerified || needsProfileCompletion) setStage('profile');
  }, [firebaseUser, needsProfileCompletion, location.search]);

  useEffect(() => {
    const emailKey = (firebaseUser?.email || email).toLowerCase();
    const tick = () => {
      const sentAt = Number(sessionStorage.getItem(`linkup-verification-sent:${emailKey}`) || 0);
      setCooldown(Math.max(0, Math.ceil((sentAt + 60_000 - Date.now()) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [firebaseUser?.email, email]);

  useEffect(() => {
    if (!user) return;
    navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
  }, [user, navigate, location.state]);

  const onEmailChange = (event) => {
    const value = event.target.value;
    setEmail(value);
    setEmailTouched(true);
    setError('');
  };

  const beginRegistration = async (event) => {
    event.preventDefault();
    setEmailTouched(true);
    setError('');
    if (!validation.valid) return;
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await register({ email: validation.normalized, password });
      sessionStorage.setItem(`linkup-verification-sent:${validation.normalized.toLowerCase()}`, String(Date.now()));
      setStage('pending');
      addToast('Verification email sent! Please check your Gmail inbox.', 'success');
    } catch (registrationError) {
      setError(firebaseMessage(registrationError));
    } finally {
      setSubmitting(false);
    }
  };

  const resend = async () => {
    if (cooldown > 0 || resendBusy) return;
    setResendBusy(true);
    setError('');
    try {
      const result = await resendVerification();
      if (result.alreadyVerified) {
        setStage('profile');
        return;
      }
      const address = (firebaseUser?.email || email).toLowerCase();
      sessionStorage.setItem(`linkup-verification-sent:${address}`, String(Date.now()));
      setCooldown(60);
      addToast('Verification email sent! Please check your Gmail inbox.', 'success');
    } catch (sendError) {
      setError(firebaseMessage(sendError));
    } finally {
      setResendBusy(false);
    }
  };

  const checkVerification = async () => {
    setSubmitting(true);
    setError('');
    try {
      const verified = await refreshVerification();
      if (verified) setStage('profile');
      else setError('We have not received the verification yet. Open the link in your Gmail, then try again.');
    } catch (refreshError) {
      setError(firebaseMessage(refreshError));
    } finally {
      setSubmitting(false);
    }
  };

  const updateProfile = (event) => setProfile((current) => ({ ...current, [event.target.name]: event.target.value }));
  const toggleInterest = (interest) => setProfile((current) => ({
    ...current,
    interests: current.interests.includes(interest)
      ? current.interests.filter((item) => item !== interest)
      : [...current.interests, interest],
  }));

  const finishProfile = async (event) => {
    event.preventDefault();
    setError('');
    if (!firebaseUser?.emailVerified) {
      setError('Verify your Gmail address before completing your profile.');
      setStage('pending');
      return;
    }
    setSubmitting(true);
    try {
      await completeRegistration({
        name: profile.name,
        roles: profile.roles,
        location: profile.location,
        bio: profile.bio,
        skills: profile.skills.split(',').map((skill) => skill.trim()).filter(Boolean),
        interests: profile.interests,
      });
      addToast('Your verified LinkUp account is ready.', 'success');
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
    } catch (activationError) {
      setError(firebaseMessage(activationError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', backgroundColor: 'var(--color-bg)' }}>
      <section className="card" style={{ maxWidth: 620, width: '100%', padding: '36px 32px' }}>
        <header style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{ width: 48, height: 48, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-teal)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            {stage === 'profile' ? <CheckCircle2 size={22} /> : stage === 'pending' ? <Mail size={22} /> : <UserPlus size={22} />}
          </div>
          <h2 style={{ fontSize: '1.6rem', color: 'var(--color-navy)' }}>
            {stage === 'profile' ? 'Complete your LinkUp profile' : stage === 'pending' ? 'Verify your Gmail' : 'Join the LinkUp Community'}
          </h2>
          <p style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', marginTop: 6 }}>
            {stage === 'profile' ? 'Your email is verified. Add your profile details to activate your account.' : stage === 'pending' ? 'Verification email sent! Please check your Gmail inbox.' : 'Create your account with a Gmail address you can access.'}
          </p>
        </header>

        {error && <div role="alert" style={{ padding: '10px 14px', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: 'var(--radius-sm)', fontSize: 13.5, marginBottom: 18, border: '1px solid #FCA5A5' }}>{error}</div>}

        {stage === 'credentials' && <form onSubmit={beginRegistration}>
          <div className="form-group">
            <label className="form-label" htmlFor="registration-email">Gmail address *</label>
            <input id="registration-email" type="email" autoComplete="email" className="form-input" placeholder="name@gmail.com" value={email} onChange={onEmailChange} onBlur={() => setEmailTouched(true)} aria-invalid={emailTouched && Boolean(email) && !validation.valid} aria-describedby="registration-email-help" required />
            <div id="registration-email-help" className="form-hint" role={emailTouched && email ? 'status' : undefined} style={{ color: emailTouched && email && !validation.valid ? 'var(--color-danger)' : undefined }}>
              {emailTouched && email ? validation.message || 'Gmail address format looks good.' : 'Use letters and numbers in your username and the exact gmail.com domain.'}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="registration-password">Password *</label>
            <div style={{ position: 'relative' }}><Lock size={16} color="var(--color-text-light)" style={{ position: 'absolute', left: 14, top: 13 }} /><input id="registration-password" type="password" autoComplete="new-password" className="form-input" style={{ paddingLeft: 40 }} placeholder="At least 8 characters" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /></div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="registration-confirm">Confirm password *</label>
            <div style={{ position: 'relative' }}><Lock size={16} color="var(--color-text-light)" style={{ position: 'absolute', left: 14, top: 13 }} /><input id="registration-confirm" type="password" autoComplete="new-password" className="form-input" style={{ paddingLeft: 40 }} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting || !validation.valid} style={{ width: '100%', marginTop: 8, padding: 12 }}>{submitting ? 'Creating secure account…' : 'Send verification email'}</button>
        </form>}

        {stage === 'pending' && <div>
          <p style={{ textAlign: 'center', margin: '0 0 18px', color: 'var(--color-text-secondary)' }}>We sent a verification link to <strong>{firebaseUser?.email || email}</strong>. Your LinkUp profile remains inactive until you verify this address.</p>
          <button type="button" className="btn btn-primary" onClick={checkVerification} disabled={submitting} style={{ width: '100%', marginBottom: 10 }}>{submitting ? 'Checking verification…' : 'I verified my Gmail'}</button>
          <button type="button" className="btn btn-outline" onClick={resend} disabled={resendBusy || cooldown > 0} style={{ width: '100%' }}><RefreshCw size={15} /> {resendBusy ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend verification email'}</button>
          <p className="form-hint" style={{ textAlign: 'center', marginTop: 12 }}>Links can expire. Request a fresh email if your link is invalid or expired.</p>
        </div>}

        {stage === 'profile' && <form onSubmit={finishProfile}>
          {!firebaseUser && <div role="status" className="form-hint" style={{ marginBottom: 16 }}>Your Gmail is verified. Sign in with that address to finish creating your LinkUp profile.</div>}
          <div className="form-group"><label className="form-label" htmlFor="profile-name">Full name *</label><input id="profile-name" name="name" className="form-input" value={profile.name} onChange={updateProfile} required /></div>
          <div className="grid-2" style={{ gap: 16 }}>
            <div className="form-group"><label className="form-label" htmlFor="profile-role">Primary role</label><select id="profile-role" className="form-select" value={profile.roles[0]} onChange={(event) => setProfile((current) => ({ ...current, roles: [event.target.value] }))}>{USER_ROLES.filter((role) => role !== 'Administrator').map((role) => <option key={role} value={role}>{role}</option>)}</select></div>
            <div className="form-group"><label className="form-label" htmlFor="profile-location">General location</label><input id="profile-location" name="location" className="form-input" value={profile.location} onChange={updateProfile} placeholder="City, region" /></div>
          </div>
          <div className="form-group"><label className="form-label" htmlFor="profile-skills">Skills</label><input id="profile-skills" name="skills" className="form-input" value={profile.skills} onChange={updateProfile} placeholder="Python, teaching, design" /></div>
          <div className="form-group"><label className="form-label" htmlFor="profile-bio">Short bio</label><textarea id="profile-bio" name="bio" className="form-input" rows={3} value={profile.bio} onChange={updateProfile} /></div>
          <div className="form-group"><span className="form-label">Interests</span><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>{APPROVED_CATEGORIES.map((interest) => <label key={interest} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={profile.interests.includes(interest)} onChange={() => toggleInterest(interest)} />{interest}</label>)}</div></div>
          <button type="submit" className="btn btn-primary" disabled={submitting || !firebaseUser?.emailVerified} style={{ width: '100%', marginTop: 8, padding: 12 }}>{submitting ? 'Activating account…' : 'Activate LinkUp account'}</button>
          {!firebaseUser && <Link className="btn btn-outline" to="/login" style={{ width: '100%', marginTop: 10 }}>Sign in to continue</Link>}
        </form>}

        <div style={{ textAlign: 'center', marginTop: 22, fontSize: 13.5, color: 'var(--color-text-secondary)' }}>Already registered? <Link to="/login" style={{ fontWeight: 600, color: 'var(--color-teal)' }}>Sign in</Link></div>
      </section>
    </div>
  );
}
