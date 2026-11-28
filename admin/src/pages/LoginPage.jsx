import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  AlertTriangle,
  ArrowRight,
  KeyRound,
  X,
} from 'lucide-react';
import { useAuth, homeFor } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import client from '../api/client';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { OtpInput, formatCountdown } from '../components/OtpInput';
import { useOtpClock } from '../hooks/useOtpClock';
import Turnstile, { turnstileSiteKey } from '../components/Turnstile';
import { demoMode } from '../services/config';

export default function LoginPage({ staff = false }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();

  // Forgot Password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetStep, setResetStep] = useState(1);
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetDevOtp, setResetDevOtp] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetLocked, setResetLocked] = useState(false);
  const [resetChallenge, setResetChallenge] = useState('');
  const [resetWidget, refreshResetWidget] = useState(0);
  const resetClock = useOtpClock();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const nextUser = await login(email, password, !staff && remember);
      const action = state?.action || (state?.trackReports ? 'track' : undefined);
      const destination = homeFor(nextUser.role, action, state?.category, state?.location);
      navigate(destination, { replace: true });
    } catch (err) {
      if (err.message === 'Network Error') {
        setError('Cannot connect to the Municipal API Server. Please verify backend connectivity.');
      } else {
        setError(err.response?.data?.message || err.message || 'Login failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSendResetCode = async (e) => {
    e.preventDefault();
    if (!resetEmail.trim() || (turnstileSiteKey && !resetChallenge)) return;
    setResetBusy(true);
    try {
      const res = await client.post('/auth/forgot-password', {
        email: resetEmail.trim().toLowerCase(),
        cfTurnstileToken: resetChallenge || undefined,
      });
      setResetDevOtp(demoMode ? res.data?.devOtp || '' : '');
      setResetOtp('');
      resetClock.start();
      setResetLocked(false);
      setResetStep(2);
      showToast('If an account exists, a 6-digit reset code was sent.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to send reset code', 'error');
    } finally {
      setResetBusy(false);
      if (turnstileSiteKey) { setResetChallenge(''); refreshResetWidget((key) => key + 1); }
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (resetNewPass.length < 8) {
      showToast('New password must be at least 8 characters.', 'error');
      return;
    }
    setResetBusy(true);
    try {
      await client.post('/auth/reset-password', {
        email: resetEmail.trim().toLowerCase(),
        otp: resetOtp.trim(),
        newPassword: resetNewPass,
      });
      setForgotOpen(false);
      setEmail(resetEmail.trim().toLowerCase());
      setPassword('');
      setResetOtp('');
      setResetNewPass('');
      setResetDevOtp('');
      setResetStep(1);
      showToast('Password updated. Previous sessions were signed out. Sign in with your new password.', 'success');
    } catch (err) {
      if (err.response?.status === 429) setResetLocked(true);
      showToast(err.response?.data?.message || 'Invalid or expired reset code', 'error');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="civic-auth flex min-h-screen flex-col lg:flex-row">
      {/* Left Institutional Brand Column */}
      <div className="civic-feature-banner relative flex flex-col justify-between rounded-none lg:w-5/12">
        <div className="space-y-7 p-6 sm:p-9 lg:p-12">
          <Link to="/" className="civic-brand text-white"><img src="/app-icon.svg" alt="" />FixMyCity</Link>
          <div className="hidden space-y-4 sm:block lg:pt-7">
            <p className="max-w-md font-[var(--civic-display)] text-3xl font-extrabold leading-tight tracking-tight lg:text-5xl">See reports through to repair.</p>
            <p className="max-w-sm text-base leading-relaxed text-indigo-100">Residents can follow their reports. Municipal staff can review their ward queue and share repair updates.</p>
          </div>
        </div>

        <div className="hidden flex-wrap items-center gap-4 px-9 pb-8 text-sm font-semibold text-indigo-100 sm:flex lg:px-12">
          <Link to="/privacy" className="hover:text-amber-300 transition">
            Privacy Policy
          </Link>
          <span>•</span>
          <Link to="/support" className="hover:text-amber-300 transition">
            Citizen Support &amp; Help
          </Link>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <form
          onSubmit={handleSubmit}
          className="civic-auth-card civic-panel civic-enter w-full max-w-md p-5 sm:p-8"
        >
          <div className="mb-6 pb-4 border-b border-slate-100">
            <div className="flex items-center justify-between">
              <h1 className="civic-page-heading">{staff ? 'Staff sign-in' : 'Citizen sign-in'}</h1>
            </div>
            <p className="civic-subtitle mt-2">
              {staff ? 'Use your municipal staff account.' : 'Sign in to report issues and follow their progress.'}
            </p>
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-xs font-semibold mb-4 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <label htmlFor="login-email" className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
            {staff ? 'Official email address' : 'Email address'}
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 mb-4 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] focus:bg-white"
            placeholder={staff ? 'officer@municipality.gov.in' : 'you@example.com'}
            required
          />

          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password" className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider">
              Password
            </label>
            <button
              type="button"
              onClick={() => {
                setResetEmail(email);
                setResetStep(1);
                setResetDevOtp('');
                setForgotOpen(true);
              }}
              className="text-[11px] font-bold text-[#0F766E] hover:underline cursor-pointer"
            >
              Forgot Password?
            </button>
          </div>
          <div className="relative mb-6">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-3.5 pr-10 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] focus:bg-white"
              placeholder="••••••••"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {!staff && !demoMode && (
            <label className="mb-4 flex min-h-10 cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5">
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-emerald-700" />
              <span className="text-sm">
                <span className="block font-semibold text-slate-900">Remember me</span>
                <span className="block text-xs text-slate-600">Keep me signed in on this device until my session expires.</span>
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="civic-button civic-button--primary w-full disabled:opacity-50"
          >
            <span>{loading ? 'Verifying Credentials...' : 'Sign In to FixMyCity'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs font-bold text-slate-600">
            {!staff && <Link to="/signup" state={state} className="text-[#0F766E] hover:underline">Create a citizen account</Link>}
            <Link to={staff ? '/login' : '/login/staff'} className="hover:text-[#0B1F3A] hover:underline">
              {staff ? 'Citizen sign-in' : 'Staff sign-in'}
            </Link>
          </div>

        </form>
      </div>

      {/* Password Reset Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#0B1F3A] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0F766E]" />
                <span>Reset Officer Password</span>
              </h3>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetStep === 1 ? (
              <form onSubmit={handleSendResetCode} className="space-y-3">
                <p className="text-xs text-slate-600">
                  Enter your official email address to receive a 6-digit reset verification code.
                </p>
                <input
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="officer@municipality.gov.in"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold"
                  required
                />
                <button
                  type="submit"
                  disabled={resetBusy || Boolean(turnstileSiteKey && !resetChallenge)}
                  className="w-full bg-[#0B1F3A] text-white text-xs font-extrabold py-2.5 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {resetBusy ? 'Sending Code...' : 'Send Reset Code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword} className="space-y-3">
                {resetDevOtp && (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs font-bold text-amber-800">
                    Demo reset code <span className="font-mono">{resetDevOtp}</span>
                  </div>
                )}
                <OtpInput value={resetOtp} onChange={setResetOtp} />
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{resetClock.expires ? `Expires in ${formatCountdown(resetClock.expires)}` : 'Code expired'}</span>
                  <button type="button" onClick={handleSendResetCode} disabled={resetBusy || resetClock.cooldown > 0 || Boolean(turnstileSiteKey && !resetChallenge)} className="font-semibold text-blue-800 disabled:text-slate-500">
                    {resetClock.cooldown ? `Resend in ${resetClock.cooldown}s` : 'Resend code'}
                  </button>
                </div>
                <input
                  type="password"
                  value={resetNewPass}
                  onChange={(e) => setResetNewPass(e.target.value)}
                  placeholder="New Password (min 8 characters)"
                  minLength={8}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold"
                  required
                />
                <button
                  type="submit"
                  disabled={resetBusy || resetLocked || !resetClock.expires || resetOtp.length !== 6}
                  className="w-full bg-[#0F766E] text-white text-xs font-extrabold py-2.5 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {resetBusy ? 'Updating...' : 'Confirm Password Reset'}
                </button>
              </form>
            )}
            {turnstileSiteKey && (resetStep === 1 || resetClock.cooldown === 0) && <div className="mt-3"><Turnstile key={resetWidget} onToken={setResetChallenge} /></div>}
          </div>
        </div>
      )}
    </div>
  );
}
