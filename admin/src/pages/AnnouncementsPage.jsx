import React, { useEffect, useState } from 'react';
import { Megaphone, Send, Trash2, Clock, Zap, Building2, Mail, RefreshCw } from 'lucide-react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import useSocket from '../hooks/useSocket';
import SkeletonList from '../components/SkeletonList';
import { residenceLabels } from '../i18n/residence';

const PRIORITIES = [
  { id: 'normal', label: 'Standard Notice', color: '#1D4ED8', bg: '#DBEAFE' },
  { id: 'important', label: 'Important Advisory', color: '#D97706', bg: '#FEF3C7' },
  { id: 'urgent', label: 'Critical Alert', color: '#DC2626', bg: '#FEE2E2' },
];

const TEMPLATES = [
  {
    title: 'Monsoon Heavy Rainfall & High Tide Advisory',
    body: 'Heavy rainfall is expected in the affected wards. Avoid waterlogged areas and report open drains or fallen branches.',
    priority: 'urgent',
  },
  {
    title: 'Scheduled Water Supply Pipeline Maintenance',
    body: 'Routine pipeline repair and pressure stabilization work scheduled from 10:00 PM to 6:00 AM. Please store adequate potable water in advance.',
    priority: 'important',
  },
  {
    title: 'Ward Cleanliness & Solid Waste Drive',
    body: 'Municipal sanitation teams conducting neighborhood deep-cleaning drive today. Please dispose of household dry and wet waste in designated bins.',
    priority: 'normal',
  },
];

export default function AnnouncementsPage() {
  const { lang, t, locale } = useLanguage();
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const userWardId = user?.authorityId?._id || user?.authorityId || '';
  const isWardOfficer = Boolean(userWardId);

  const [announcements, setAnnouncements] = useState([]);
  const [authorities, setAuthorities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState('normal');
  const [authorityId, setAuthorityId] = useState(userWardId);
  const [expiresAt, setExpiresAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [emailAvailable, setEmailAvailable] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const labels = residenceLabels[lang];

  const fetchAnnouncements = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [annRes, authRes] = await Promise.all([
        client.get('/announcements'),
        client.get('/authorities'),
      ]);
      setAnnouncements(annRes.data.announcements || []);
      setEmailAvailable(annRes.data.emailAvailable ?? null);
      setAuthorities(authRes.data.authorities || []);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnnouncements();
  }, []);

  useSocket(
    null,
    null,
    null,
    (a) => { if (!user?.jurisdictionId) setAnnouncements((prev) => (prev.some((x) => x._id === a._id) ? prev : [a, ...prev])); },
    ({ id }) => setAnnouncements((prev) => prev.filter((a) => a._id !== id))
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !title.trim() || !body.trim()) return;
    if (!isWardOfficer && !authorityId) return;
    const citywide = !isWardOfficer && authorityId === 'citywide';
    setSubmitting(true);
    try {
      if (citywide && !(await confirm({ title: labels.allWards, message: labels.confirmAllWards, confirmLabel: t('staff.publish') }))) return;
      await client.post('/announcements', {
        title: title.trim(),
        body: body.trim(),
        priority,
        authorityId: citywide ? null : isWardOfficer ? userWardId : authorityId,
        sendCitywideEmail: citywide,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      });
      setTitle('');
      setBody('');
      setPriority('normal');
      if (!isWardOfficer) setAuthorityId('');
      setExpiresAt('');
      showToast('Advisory published.', 'success');
      fetchAnnouncements();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to broadcast advisory', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    const ok = await confirm({
      title: 'Withdraw Advisory?',
      message: 'Remove this broadcast advisory from citizen feeds?',
      confirmLabel: 'Delete Advisory',
      danger: true,
    });
    if (!ok) return;

    try {
      await client.delete(`/announcements/${id}`);
      setAnnouncements((prev) => prev.filter((a) => a._id !== id));
      showToast('Advisory removed.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Delete failed', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <h1 className="civic-page-heading mx-auto mb-5 max-w-5xl">{t('citizenUI.alertsTitle')}</h1>
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-4">
          <div className="civic-panel p-4">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-2.5">
              <Zap className="w-3.5 h-3.5 text-amber-500" /> Quick Advisory Templates
            </span>
            <div className="space-y-2">
              {TEMPLATES.map((t, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setTitle(t.title);
                    setBody(t.body);
                    setPriority(t.priority);
                  }}
                  className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-[#0B1F3A] hover:bg-slate-50 transition cursor-pointer"
                >
                  <p className="text-xs font-bold text-[#0B1F3A] truncate">{t.title}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{t.body}</p>
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-xs font-extrabold text-[#0B1F3A] uppercase tracking-wider flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#0F766E]" />
                <span>{t('staff.publish')}</span>
              </h2>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Heavy Rain Alert or Scheduled Maintenance"
                maxLength={120}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] focus:bg-white"
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Message Details
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Provide affected areas, safety guidelines, and helpline numbers..."
                rows={4}
                maxLength={1000}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] focus:bg-white resize-none"
                required
              />
            </div>

            <div>
              <label htmlFor="advisory-area" className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Target Jurisdiction / Ward
              </label>
              <select
                id="advisory-area"
                value={isWardOfficer ? userWardId : authorityId}
                onChange={(e) => setAuthorityId(e.target.value)}
                disabled={isWardOfficer}
                required={!isWardOfficer}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A] disabled:opacity-70"
              >
                {!isWardOfficer && <>
                  <option value="" disabled>{labels.selectArea}</option>
                  {!user?.jurisdictionId && <option value="citywide">{labels.allWards}</option>}
                </>}
                {authorities.map((auth) => (
                  <option key={auth._id} value={auth._id}>
                    {auth.name} — {auth.department}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-slate-600">{labels.adminHint}</p>
              {emailAvailable === false && <p role="status" className="mt-2 text-xs font-semibold text-amber-800">{labels.emailUnavailable}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Severity
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  Expiry (Optional)
                </label>
                <input
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || (!isWardOfficer && !authorityId)}
              className="w-full bg-[#0B1F3A] hover:bg-[#132E53] disabled:opacity-50 text-white font-bold py-2.5 rounded-lg text-xs uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Publishing...' : 'Publish to Citizen Apps'}</span>
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between px-1">
            <p className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Active Advisories ({announcements.length})
            </p>
            <button type="button" className="civic-button civic-button--secondary" disabled={loading} onClick={fetchAnnouncements}>
              <RefreshCw size={15} aria-hidden="true" />{t('common.refresh')}
            </button>
          </div>

          {loading ? (
            <SkeletonList count={3} heightClass="h-24" />
          ) : loadFailed ? (
            <p role="alert" className="civic-panel p-4 text-sm text-rose-800">{labels.alertLoadError}</p>
          ) : announcements.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center">
              <p className="text-xs font-bold text-slate-700">No active city advisories</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Advisories published on the left appear immediately in the citizen mobile app.
              </p>
            </div>
          ) : (
            announcements.map((a) => {
              const p = PRIORITIES.find((x) => x.id === a.priority) || PRIORITIES[0];
              const canDelete = !isWardOfficer || String(a.authorityId?._id || a.authorityId || '') === String(userWardId);
              return (
                <div
                  key={a._id}
                  className="bg-white rounded-xl border border-slate-200 p-4 flex items-start gap-3.5"
                >
                  <div
                    className="w-1.5 self-stretch rounded-full shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded"
                          style={{ color: p.color, backgroundColor: p.bg }}
                        >
                          {p.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-[#0B1F3A] border border-slate-200">
                          <Building2 className="w-3 h-3 text-[#0F766E]" />
                          {a.authorityId?.name || labels.allWards}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 font-medium tabular-nums shrink-0">
                        {new Date(a.createdAt).toLocaleString(locale, {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-[#0B1F3A] mb-1">{a.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{a.body}</p>
                    {a.emailStatus && <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-700">
                      <Mail size={14} className="shrink-0" aria-hidden="true" />
                      <span>{labels[a.emailStatus.state === 'queued' && emailAvailable === false ? 'emailPaused' : `email_${a.emailStatus.state}`]}
                        {' · '}{labels.emailAccepted.replace('{count}', (a.emailStatus.accepted ?? 0).toLocaleString(locale))}
                        {(a.emailStatus.failed ?? 0) > 0 && <> · {labels.emailFailed.replace('{count}', a.emailStatus.failed.toLocaleString(locale))}</>}
                      </span>
                    </p>}
                    {a.expiresAt && (
                      <p className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-semibold mt-2">
                        <Clock className="w-3 h-3" /> Expires: {new Date(a.expiresAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                  {canDelete && (
                    <button
                      onClick={() => handleDelete(a._id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                      title="Delete advisory"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
