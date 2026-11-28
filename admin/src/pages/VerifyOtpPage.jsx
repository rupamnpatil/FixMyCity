import React, { useState, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MailCheck, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import client from '../api/client';
import { useAuth, homeFor } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { OtpInput, formatCountdown } from '../components/OtpInput';
import { useOtpClock } from '../hooks/useOtpClock';
import Turnstile, { turnstileSiteKey } from '../components/Turnstile';
import { demoMode } from '../services/config';

export default function VerifyOtpPage() {
  const { search } = useLocation();
  const channel = new URLSearchParams(search).get('channel') === 'sms' ? 'sms' : 'email';
  return <VerificationForm key={channel} sms={channel === 'sms'} />;
}

function VerificationForm({ sms }) {
  const { user, loading, updateUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();

  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const clock = useOtpClock();
  const requestedFor = useRef(null);
  const [locked, setLocked] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [widget, refreshWidget] = useState(0);
  const [error, setError] = useState('');
  const smsAvailable = user?.smsVerificationAvailable && user?.phone;
  const canSend = !sms || smsAvailable;
  const ChannelIcon = sms ? Smartphone : MailCheck;
  const recipient = sms ? user?.phone : user?.email;

  const sendCode = async () => {
    if (!canSend || (turnstileSiteKey && !challenge)) return;
    setError('');
    setSending(true);
    try {
      const res = await client.post(sms ? '/auth/send-otp' : '/auth/send-email-otp', { cfTurnstileToken: challenge || undefined });
      setDevOtp(demoMode ? res.data?.devOtp || '' : '');
      setOtp('');
      clock.start();
      setLocked(false);
      showToast(res.data?.message || 'Verification code sent!', 'success');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not send OTP.');
    } finally {
      setSending(false);
      if (turnstileSiteKey) { setChallenge(''); refreshWidget((key) => key + 1); }
    }
  };

  useEffect(() => {
    const accountId = user?.id || user?._id;
    if (!sms && !turnstileSiteKey && accountId && !user.isEmailVerified && requestedFor.current !== accountId) {
      requestedFor.current = accountId;
      sendCode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sms, user?.id, user?._id]);

  if (loading) return null;
  if (!user) return <Navigate to="/login" state={state} replace />;
  const destination = state?.fromProfile && user.role === 'citizen'
    ? '/app/profile'
    : homeFor(user.role, state?.action, state?.category, state?.location);
  if (sms ? user.isPhoneVerified : user.isEmailVerified) return <Navigate to={destination} replace />;

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setVerifying(true);
    try {
      const res = await client.post(sms ? '/auth/verify-otp' : '/auth/verify-email-otp', { otp: otp.trim() });
      updateUser(res.data?.user);
      showToast(sms ? 'Phone number verified successfully!' : 'Email verified successfully!', 'success');
      navigate(destination, { replace: true });
    } catch (err) {
      if (err.response?.status === 429) setLocked(true);
      setError(err.response?.data?.message || 'Invalid or expired OTP.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="civic-auth flex min-h-screen items-center justify-center p-4">
      <div className="civic-auth-card civic-panel civic-enter w-full max-w-md overflow-hidden">
        <div className="civic-feature-banner flex items-center gap-3 rounded-none px-6 py-6">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-amber-400/50 flex items-center justify-center">
            <ChannelIcon className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">{sms ? 'Verify your phone' : 'Verify your email'}</h1>
            <p className="max-w-[260px] truncate text-sm text-indigo-100">{recipient}</p>
          </div>
        </div>

        <form onSubmit={handleVerify} className="p-6 space-y-4">
          {(sms ? !user.isEmailVerified : smsAvailable && !user.isPhoneVerified) && (
            <Link to={sms ? '/verify-otp' : '/verify-otp?channel=sms'} state={state} className="inline-flex min-h-9 items-center text-sm font-bold text-teal-800 underline">
              {sms ? 'Verify by email' : 'Verify by SMS'}
            </Link>
          )}
          <p className="text-sm text-slate-600 leading-relaxed">
            {!canSend ? 'SMS is unavailable for this account. Save a valid mobile number in your profile or use email.'
              : devOtp ? 'Use the demo code below to try verification.'
              : clock.issued ? <>Enter the 6-digit code sent to <strong>{recipient}</strong>.</>
              : <>Request a 6-digit code for <strong>{recipient}</strong>.</>}
          </p>

          {devOtp && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs font-bold text-amber-900">
              Demo verification code{' '}
              <span className="font-mono text-sm tracking-widest">{devOtp}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold px-3.5 py-2.5 rounded-xl">
              {error}
            </div>
          )}

          <OtpInput value={otp} onChange={setOtp} />
          {canSend && turnstileSiteKey && clock.cooldown === 0 && <Turnstile key={widget} onToken={setChallenge} />}
          {clock.issued && <p className="text-sm text-slate-600">{clock.expires ? `Code expires in ${formatCountdown(clock.expires)}` : 'Code expired. Request a new one.'}</p>}

          <button
            type="submit"
            disabled={!canSend || verifying || otp.length < 6 || (clock.issued && clock.expires === 0) || locked}
            className="civic-button civic-button--primary w-full disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{verifying ? 'Verifying...' : 'Verify & Continue'}</span>
          </button>

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={sendCode}
              disabled={!canSend || sending || clock.cooldown > 0 || Boolean(turnstileSiteKey && !challenge)}
              className="inline-flex items-center gap-1.5 font-bold text-[#0F766E] disabled:text-slate-400 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {clock.cooldown > 0
                  ? `Resend in ${clock.cooldown}s`
                  : sending
                  ? 'Sending...'
                  : clock.issued ? 'Resend Code' : 'Send Code'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate(state?.fromProfile ? destination : homeFor(user.role))}
              className="font-bold text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
            >
              Skip for now
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
