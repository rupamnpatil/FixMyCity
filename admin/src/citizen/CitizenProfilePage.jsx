import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, KeyRound, LogOut, Trash2 } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import ResidenceProfile from './ResidenceProfile';

export default function CitizenProfilePage() {
  const { user, updateUser, logout, persistSession } = useAuth();
  const { t, lang, setLanguage, languages } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePass, setDeletePass] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    if (currPass && newPass && newPass.length < 8) {
      return showToast(t('authUI.shortPassword'), 'error');
    }
    setSaving(true);
    try {
      const res = await client.patch('/users/me', {
        name: name.trim(),
        phone: phone.trim(),
      });
      updateUser(res.data?.user);

      if (currPass && newPass) {
        const pwRes = await client.patch('/users/me/password', {
          currentPassword: currPass,
          newPassword: newPass,
        });
        if (pwRes.data?.token) {
          persistSession(pwRes.data.token, pwRes.data.user || res.data?.user || user);
        }
        setCurrPass('');
        setNewPass('');
      }
      showToast(currPass && newPass ? t('profileUI.passwordChanged') : t('profileUI.saved'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || t('profileUI.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await client.post('/auth/logout-all');
      logout();
      navigate('/login', { replace: true });
    } catch (err) {
      showToast(err.response?.data?.message || t('profileUI.signOutError'), 'error');
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (!deletePass) return;
    setDeleting(true);
    try {
      await client.delete('/users/me', { data: { password: deletePass } });
      logout();
      showToast(t('profileUI.deleted'), 'success');
      navigate('/', { replace: true });
    } catch (err) {
      showToast(err.response?.data?.message || t('profileUI.deleteError'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <h1 className="civic-page-heading">{t('profile.title')}</h1>
      <ResidenceProfile />

      {/* Verification Status */}
      {user?.isEmailVerified ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
          <div>
            <p className="text-xs font-extrabold text-emerald-900">{t('profile.verified')}</p>
            <p className="text-[11px] text-emerald-700">{user.email}</p>
          </div>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />
            <div>
              <p className="text-xs font-extrabold text-amber-900">{t('profile.unverified')}</p>
              <p className="text-[11px] text-amber-700">{user?.email}</p>
            </div>
          </div>
          <Link
            to="/verify-otp"
            state={{ fromProfile: true }}
            className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-extrabold"
          >
            {t('profile.verifyBtn')}
          </Link>
        </div>
      )}

      {user?.phone && (user.smsVerificationAvailable || user.isPhoneVerified) && (
        <div className="civic-panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm font-bold">{user.isPhoneVerified ? t('profileUI.phoneVerified') : t('profileUI.verifyPhone')}</p>
            <p className="mt-1 text-sm text-slate-600">{user.phone}</p>
          </div>
          {!user.isPhoneVerified && (
            <Link to="/verify-otp?channel=sms" state={{ fromProfile: true }} className="civic-button civic-button--secondary">{t('profileUI.verifySms')}</Link>
          )}
        </div>
      )}

      {/* Language Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
        <span className="text-xs font-extrabold text-[#0B1F3A]">{t('profile.language')}</span>
        <div className="flex gap-1.5">
          {languages.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLanguage(l.code)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                lang === l.code
                  ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* Edit Profile & Password */}
      <form
        onSubmit={handleSave}
        className="civic-panel space-y-3.5 p-5"
      >
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5" />
          <span>{t('profileUI.account')}</span>
        </h2>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold text-slate-500 block mb-1">{t('authUI.name')}</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-500 block mb-1">{t('profileUI.phone')}</label>
            <p className="mb-2 text-sm text-slate-600">{t('profileUI.phoneChanged')}</p>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold text-slate-500 block mb-1">
              {t('profileUI.current')}
            </label>
            <input
              type="password"
              value={currPass}
              onChange={(e) => setCurrPass(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-500 block mb-1">
              {t('profileUI.next')}
            </label>
            <input
              type="password"
              minLength={8}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
        >
          {saving ? t('profileUI.saving') : t('common.save')}
        </button>
      </form>

      {/* Session & Account Deletion */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleLogoutAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 text-xs font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('profileUI.signOutAll')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDeletePass('');
              setDeleteOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('profile.deleteBtn')}</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500">{t('profile.deleteDesc')}</p>
        <nav aria-label={t('landing.help')} className="flex flex-wrap gap-4 border-t border-slate-200 pt-3 text-sm font-semibold text-teal-800">
          <Link to="/support" className="underline">{t('help.title')}</Link>
          <Link to="/privacy" className="underline">{t('help.privacy')}</Link>
        </nav>
      </div>

      {deleteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleDeleteAccount}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-black text-rose-700">{t('profile.deleteTitle')}</h3>
            <p className="text-xs text-slate-600">{t('profile.deleteDesc')}</p>
            <input
              type="password"
              required
              value={deletePass}
              onChange={(e) => setDeletePass(e.target.value)}
              placeholder={t('profileUI.confirmPassword')}
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold cursor-pointer"
              >
                {deleting ? t('profileUI.deleting') : t('profileUI.confirmDelete')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
