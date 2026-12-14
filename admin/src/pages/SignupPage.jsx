import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck, ArrowRight, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useLanguage } from '../context/LanguageContext';
import LanguageSelect from '../components/LanguageSelect';
import { isReportCategory } from '../utils/civicConstants';
import Turnstile, { turnstileSiteKey } from '../components/Turnstile';
import ResidenceFields, { emptyResidence } from '../components/ResidenceFields';
import { residenceLabels } from '../i18n/residence';

export default function SignupPage() {
  const { register } = useAuth();
  const { showToast } = useToast();
  const { lang, t } = useLanguage();
  const navigate = useNavigate();
  const { state, search } = useLocation();
  const category = new URLSearchParams(search).get('category');
  const nextState = isReportCategory(category) ? { action: 'report', category } : state;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [addResidence, setAddResidence] = useState(false);
  const [residenceReady, setResidenceReady] = useState(false);
  const [residence, setResidence] = useState(emptyResidence);
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [widgetKey, setWidgetKey] = useState(0);
  const strength = password.length < 8 ? 0 : 1 + Number(/\d/.test(password)) + Number(/[A-Z]/.test(password)) + Number(/[^\p{L}\p{N}]/u.test(password));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      return setError(t('authUI.shortPassword'));
    }
    if (password !== confirmPass) {
      return setError(t('authUI.noMatch'));
    }
    if (addResidence && !residenceReady) return setError(residenceLabels[lang].signupHold);
    if (turnstileSiteKey && !turnstileToken) return setError(t('authUI.human'));
    setLoading(true);
    try {
      await register({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password,
        cfTurnstileToken: turnstileToken || undefined,
        ...(addResidence ? { residence } : {}),
      });
      showToast(t('authUI.accountCreated'), 'success');
      navigate('/verify-otp', { replace: true, state: nextState });
    } catch (err) {
      setError(err.response?.data?.message || err.message || t('authUI.signupError'));
      if (turnstileSiteKey) { setTurnstileToken(''); setWidgetKey((key) => key + 1); }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="civic-auth flex min-h-screen flex-col items-center justify-center p-4 sm:p-8">
      <Link to="/" className="civic-brand mb-5"><img src="/app-icon.svg" alt="" />FixMyCity</Link>
      <div className="civic-auth-card civic-panel civic-enter w-full max-w-lg overflow-hidden">
        <div className="civic-feature-banner flex items-center gap-3 rounded-none px-6 py-6">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-amber-400/50 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{t('authUI.signup')}</h1>
            <p className="mt-1 text-sm text-indigo-100">
              {t('authUI.signupIntro')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="flex justify-end"><LanguageSelect /></div>
          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold px-3.5 py-2.5 rounded-xl">
              {error}
            </div>
          )}

          <div>
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
              {t('authUI.name')}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('authUI.name')}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
              {t('authUI.email')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
              {t('authUI.phoneOptional')}
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t('authUI.phonePlaceholder')}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
                {t('authUI.passwordMin')}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
                {t('authUI.confirmPassword')}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPass}
                onChange={(e) => setConfirmPass(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              />
            </div>
          </div>
          {password && (
            <div className="space-y-1 text-sm text-slate-600">
              <label htmlFor="signup-strength">{t('authUI.strength', { strength: t(`authUI.s${strength}`) })}</label>
              <meter id="signup-strength" min={0} max={4} low={1} high={3} optimum={4} value={strength} className="block h-2 w-full" />
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={addResidence} onChange={(event) => {
                setAddResidence(event.target.checked);
                setResidenceReady(false);
              }} />
              {residenceLabels[lang].add}
            </label>
            {addResidence && <ResidenceFields value={residence} onChange={setResidence} disabled={loading} onReady={setResidenceReady} />}
          </div>
          <Turnstile key={widgetKey} onToken={setTurnstileToken} />
          <button
            type="submit"
            disabled={loading || (addResidence && !residenceReady) || Boolean(turnstileSiteKey && !turnstileToken)}
            className="civic-button civic-button--primary w-full disabled:opacity-50"
          >
            <UserPlus className="w-4 h-4" />
            <span>{loading ? t('authUI.creating') : t('authUI.create')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-slate-600">
            <Link to="/login" state={nextState} className="text-[#0F766E] hover:underline">
              {t('authUI.haveAccount')}
            </Link>
            <Link to="/" className="hover:text-[#0B1F3A]">
              {t('authUI.home')}
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
