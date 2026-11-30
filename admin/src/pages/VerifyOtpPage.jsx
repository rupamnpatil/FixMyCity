import React, { useState, useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { MailCheck, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import client from '../api/client';
import { useAuth, homeFor } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useLanguage } from '../context/LanguageContext';
import LanguageSelect from '../components/LanguageSelect';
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
  const { t } = useLanguage();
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
      showToast(res.data?.message || t('authUI.codeSent'), 'success');
    } catch (err) {
      setError(err.response?.data?.message || t('authUI.codeError'));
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
      showToast(sms ? t('authUI.phoneOk') : t('authUI.emailOk'), 'success');
      navigate(destination, { replace: true });
    } catch (err) {
      if (err.response?.status === 429) setLocked(true);
      setError(err.response?.data?.message || t('authUI.badCode'));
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
            <h1 className="text-xl font-extrabold tracking-tight">{sms ? t('authUI.phoneVerify') : t('authUI.emailVerify')}</h1>
            <p className="max-w-[260px] truncate text-sm text-indigo-100">{recipient}</p>
          </div>
        </div>

        <form onSubmit={handleVerify} className="p-6 space-y-4">
          <div className="flex justify-end"><LanguageSelect /></div>
          {(sms ? !user.isEmailVerified : smsAvailable && !user.isPhoneVerified) && (
            <Link to={sms ? '/verify-otp' : '/verify-otp?channel=sms'} state={state} className="inline-flex min-h-9 items-center text-sm font-bold text-teal-800 underline">
              {sms ? t('authUI.verifyByEmail') : t('authUI.verifyBySms')}
            </Link>
          )}
          <p className="text-sm text-slate-600 leading-relaxed">
            {!canSend ? t('authUI.smsUnavailable')
              : devOtp ? t('authUI.useDemo')
              : clock.issued ? <>{t('authUI.sentTo')} <strong>{recipient}</strong>.</>
              : <>{t('authUI.requestCode')} <strong>{recipient}</strong>.</>}
          </p>

          {devOtp && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs font-bold text-amber-900">
              {t('authUI.demoCode')}{' '}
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
          {clock.issued && <p className="text-sm text-slate-600">{clock.expires ? t('authUI.expiresIn', { time: formatCountdown(clock.expires) }) : t('authUI.expired')}</p>}

          <button
            type="submit"
            disabled={!canSend || verifying || otp.length < 6 || (clock.issued && clock.expires === 0) || locked}
            className="civic-button civic-button--primary w-full disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{verifying ? t('authUI.verifying') : t('authUI.continue')}</span>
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
                  ? t('authUI.resendIn', { seconds: clock.cooldown })
                  : sending
                  ? t('authUI.sending')
                  : clock.issued ? t('authUI.resendCode') : t('authUI.sendCode')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate(state?.fromProfile ? destination : homeFor(user.role))}
              className="font-bold text-slate-500 hover:text-[#0B1F3A] cursor-pointer"
            >
              {t('authUI.skip')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
