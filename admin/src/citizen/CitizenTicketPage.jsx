import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ThumbsUp,
  Flag,
  MapPin,
  ShieldCheck,
  Building2,
  Edit3,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { MapContainer, TileLayer, Marker } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import client from '../api/client';
import ReportVoiceEvidence from '../components/ReportVoiceEvidence';
import useSocket from '../hooks/useSocket';
import RepairComparison from '../components/RepairComparison';
import { issueLocationIcon } from '../utils/issueLocationIcon';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  CATEGORIES,
  CATEGORY_EMOJI,
  STATUS_COLORS,
  STATUS_BG,
} from '../utils/civicConstants';

export default function CitizenTicketPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, locale, getCategoryLabel, getStatusLabel } = useLanguage();
  const { showToast, confirm } = useToast();

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editCategory, setEditCategory] = useState('pothole');
  const [editDesc, setEditDesc] = useState('');
  const [editAddr, setEditAddr] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [reopenOpen, setReopenOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');

  const fetchReport = useCallback(async () => {
    try {
      const res = await client.get(`/reports/${id}`);
      setReport(res.data?.report || null);
    } catch {
      showToast(t('reportDetails.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [id, showToast, t]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  useSocket(
    undefined,
    (u) => {
      if (u._id === id) {
        setReport((prev) => ({
          ...u,
          hasUpvoted: typeof u.hasUpvoted === 'boolean' ? u.hasUpvoted : prev?.hasUpvoted,
          isOwnReport: u.isOwnReport ?? prev?.isOwnReport,
          corroborations: u.corroborations?.map((item) => ({
            ...item,
            canPlayVoice: item.canPlayVoice ?? prev?.corroborations?.find((old) => old._id === item._id)?.canPlayVoice,
          })),
        }));
      }
    },
    ({ id: deletedId }) => {
      if (deletedId === id) {
        navigate('/app/feed', { replace: true });
      }
    },
    undefined,
    undefined,
    undefined,
    ({ _id, upvoteCount }) => {
      if (_id === id) {
        setReport((prev) => (prev ? { ...prev, upvoteCount } : prev));
      }
    }
  );

  const handleUpvote = async () => {
    try {
      const res = await client.post(`/reports/${id}/upvote`);
      setReport((prev) =>
        prev
          ? {
              ...prev,
              hasUpvoted: Boolean(res.data?.upvoted),
              upvoteCount:
                typeof res.data?.upvoteCount === 'number'
                  ? res.data.upvoteCount
                  : res.data?.upvotes ?? prev.upvoteCount,
            }
          : prev
      );
    } catch (err) {
      showToast(err.response?.data?.message || t('citizenUI.voteError'), 'error');
    }
  };

  const handleFlag = async (event) => {
    event.preventDefault();
    if (!flagReason.trim() || busy) return;
    setBusy(true);
    try {
      const res = await client.post(`/reports/${id}/flag`, {
        reason: flagReason.trim(),
      });
      setReport((previous) => previous ? { ...previous, hasFlagged: true } : previous);
      setFlagOpen(false);
      setFlagReason('');
      showToast(res.data?.message || t('reportDetails.flagSent'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || t('reportDetails.flagError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await client.patch(`/reports/${id}`, {
        category: editCategory,
        description: editDesc,
        address: editAddr,
      });
      setReport(res.data?.report);
      setEditOpen(false);
      showToast(t('reportDetails.updated'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || t('reportDetails.updateError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async () => {
    const ok = await confirm({
      title: t('reportDetails.withdrawTitle'),
      message: t('reportDetails.withdrawBody'),
      confirmLabel: t('reportDetails.withdraw'),
      danger: true,
    });
    if (!ok) return;
    try {
      await client.delete(`/reports/${id}`);
      showToast(t('reportDetails.withdrawn'), 'success');
      navigate('/app/my-reports', { replace: true });
    } catch (err) {
      showToast(err.response?.data?.message || t('reportDetails.withdrawError'), 'error');
    }
  };

  const handleReopen = async (e) => {
    e.preventDefault();
    if (reopenReason.trim().length < 5) return showToast(t('reportDetails.reasonShort'), 'error');
    setBusy(true);
    try {
      const res = await client.post(`/reports/${id}/reopen`, {
        reason: reopenReason.trim(),
      });
      setReport(res.data?.report);
      setReopenOpen(false);
      setReopenReason('');
      showToast(t('reportDetails.reopened'), 'success');
    } catch (err) {
      showToast(err.response?.data?.message || t('reportDetails.reopenError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
        {t('reportDetails.loading')}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
        <p className="text-sm font-bold text-slate-700">{t('reportDetails.missing')}</p>
        <Link to="/app/feed" className="text-xs font-extrabold text-[#0F766E] hover:underline">
          {t('reportDetails.back')}
        </Link>
      </div>
    );
  }

  const isOwner = Boolean(report.isOwnReport);
  const count =
    typeof report.upvoteCount === 'number' ? report.upvoteCount : report.upvotes?.length || 0;
  const coords = report.location?.coordinates;
  const hasCoords = Array.isArray(coords) && coords.length === 2;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-600 hover:text-[#0B1F3A] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{t('common.back')}</span>
      </button>

      <div className="civic-panel overflow-hidden">
        {/* Photos: Before & After */}
        {report.resolvedPhotoUrl ? (
          <RepairComparison before={report.photoUrl} after={report.resolvedPhotoUrl} />
        ) : (
          <img
            src={report.photoUrl}
            alt={report.category}
            className="w-full max-h-96 object-cover bg-slate-100"
          />
        )}

        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-base font-black text-[#0B1F3A]">
                {CATEGORY_EMOJI[report.category] || '📌'} {getCategoryLabel(report.category)}
              </span>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider"
                style={{
                  backgroundColor: STATUS_BG[report.status] || '#f1f5f9',
                  color: STATUS_COLORS[report.status] || '#475569',
                }}
              >
                {getStatusLabel(report.status)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUpvote}
                disabled={isOwner}
                title={isOwner ? t('citizenUI.ownVote') : undefined}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition ${
                  report.hasUpvoted
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#0F766E]'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>{report.hasUpvoted ? t('reportDetails.voted') : t('reportDetails.vote')} ({count})</span>
              </button>
              <button
                type="button"
                onClick={() => setFlagOpen(true)}
                aria-label={t('reportDetails.flag')}
                className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                title={t('reportDetails.flag')}
              >
                <Flag className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">{report.description}</p>

          <div className="grid sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="space-y-1">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {t('reportDetails.location')}
              </p>
              <p className="font-bold text-slate-800 flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <span>{report.address || t('reportDetails.onMap')}</span>
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {t('reportDetails.who')}
              </p>
              <p className="font-bold text-slate-800 flex items-center gap-1.5">
                <span>{report.reporterId?.name || t('reportDetails.resident')}</span>
                {(report.reporterId?.isEmailVerified || report.reporterId?.isPhoneVerified) && (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                )}
              </p>
              {report.authorityId?.name && (
                <p className="text-slate-600 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-[#0B1F3A]" />
                  <span>
                    {report.authorityId.name} ({report.authorityId.department})
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Owner Actions */}
          {isOwner && (
            <div className="flex flex-wrap gap-2 pt-1">
              {report.status === 'submitted' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditCategory(report.category);
                      setEditDesc(report.description);
                      setEditAddr(report.address || '');
                      setEditOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t('reportDetails.edit')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleWithdraw}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-extrabold text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('reportDetails.withdraw')}</span>
                  </button>
                </>
              )}
              {report.status === 'resolved' && (
                <button
                  type="button"
                  onClick={() => setReopenOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-xs font-extrabold text-amber-800 border border-amber-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('reportDetails.reopenAsk')}</span>
                </button>
              )}
            </div>
          )}

          {report.hasVoice && isOwner && <ReportVoiceEvidence key={report._id} reportId={report._id} />}
          {report.hasVoice && !isOwner && <p className="text-sm text-slate-600">Private voice evidence attached</p>}
          {Number.isFinite(report.resolutionMinutes) && <p className="text-sm font-semibold text-emerald-800">
            Resolved in {Math.floor(report.resolutionMinutes / 60)}h {report.resolutionMinutes % 60}m
          </p>}

          {/* Embedded Mini Map */}
          {hasCoords && (
            <div className="h-52 rounded-xl overflow-hidden border border-slate-200">
              <MapContainer
                center={[coords[1], coords[0]]}
                zoom={15}
                style={{ width: '100%', height: '100%' }}
              >
                <TileLayer
                  url={
                    import.meta.env.VITE_MAP_TILE_URL ||
                    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
                  }
                  attribution={
                    import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors'
                  }
                />
                <Marker position={[coords[1], coords[0]]} icon={issueLocationIcon} />
              </MapContainer>
            </div>
          )}

          {/* Corroborations */}
          {Array.isArray(report.corroborations) && report.corroborations.length > 0 && (
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                {t('reportDetails.extras', { count: report.corroborations.length })}
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {report.corroborations.map((c, idx) => (
                  <div
                    key={c._id || idx}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex gap-3 items-center"
                  >
                    {c.photoUrl && (
                      <img
                        src={c.photoUrl}
                        alt={t('reportDetails.extraPhoto')}
                        className="w-16 h-16 rounded-lg object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs text-slate-700 font-medium line-clamp-2">
                        {c.description}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-1">
                        {new Date(c.createdAt).toLocaleDateString(locale)}
                      </p>
                      {c.canPlayVoice && <ReportVoiceEvidence reportId={report._id} evidenceId={c._id} />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Audit Timeline */}
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">
              {t('reportDetails.history')}
            </h3>
            <div className="space-y-3 border-l-2 border-slate-200 pl-4 ml-1">
              {(report.statusHistory || []).map((h, i) => (
                <div key={h._id || i} className="relative">
                  <span
                    className="w-2.5 h-2.5 rounded-full absolute -left-[22px] top-1 border-2 border-white"
                    style={{ backgroundColor: STATUS_COLORS[h.status] || '#64748b' }}
                  />
                  <p className="text-xs font-extrabold text-[#0B1F3A]">
                    {getStatusLabel(h.status)}
                  </p>
                  {h.note && <p className="text-xs text-slate-600">{h.note}</p>}
                  <p className="text-[10px] text-slate-400">
                    {new Date(h.timestamp).toLocaleString(locale)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-black text-[#0B1F3A]">{t('reportDetails.edit')}</h3>
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji} {getCategoryLabel(c.id)}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={editAddr}
              onChange={(e) => setEditAddr(e.target.value)}
              placeholder={t('reportForm.addressLabel')}
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs"
            />
            <textarea
              rows={3}
              required
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-extrabold cursor-pointer"
              >
                {busy ? t('profileUI.saving') : t('common.save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reopen Modal */}
      {flagOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleFlag} role="dialog" aria-modal="true" aria-labelledby="flag-heading" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl">
            <h2 id="flag-heading" className="text-lg font-bold">{t('reportDetails.flagTitle')}</h2>
            <label htmlFor="flag-reason" className="block text-sm font-semibold">{t('reportDetails.flagWhy')}</label>
            <textarea id="flag-reason" autoFocus required maxLength={200} rows={3} value={flagReason} onChange={(event) => setFlagReason(event.target.value)} className="w-full rounded-lg border border-slate-300 p-3" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFlagOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2">{t('common.cancel')}</button>
              <button type="submit" disabled={busy || !flagReason.trim()} className="rounded-lg bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50">{t('reportDetails.flagSubmit')}</button>
            </div>
          </form>
        </div>
      )}
      {reopenOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReopen}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-black text-[#0B1F3A]">{t('reportDetails.reopen')}</h3>
            <p className="text-sm text-slate-600">{t('reportDetails.reopenBody')}</p>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={250}
              placeholder={t('reportDetails.reopenPlaceholder')}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReopenOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-extrabold cursor-pointer"
              >
                {busy ? t('common.loading') : t('reportDetails.reopen')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
