import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Search,
  ThumbsUp,
  MapPin,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Clock,
  RefreshCw,
  ClipboardList,
  Compass,
  ListFilter,
  RotateCcw,
} from 'lucide-react';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { getTicketAge } from '../utils/timeAgo';
import StatusBadge from '../components/StatusBadge';
import {
  CATEGORIES,
  CATEGORY_EMOJI,
} from '../utils/civicConstants';

export default function CitizenFeedPage() {
  const { user } = useAuth();
  const { t, getCategoryLabel, getStatusLabel } = useLanguage();
  const { showToast } = useToast();
  const reducedMotion = useReducedMotion();

  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState('recent');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [settledSearch, setSettledSearch] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [pendingVotes, setPendingVotes] = useState({});
  const voteLock = useRef(new Set());
  const isOwn = (report) => String(report.reporterId?._id || '') === String(user?.id || user?._id);

  useEffect(() => {
    const timer = setTimeout(() => setSettledSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchFeed = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(false);
      const res = await client.get(`/reports/feed?sort=${sort}&limit=60`);
      setReports(res.data?.reports || []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [sort]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  useSocket(
    (r) => setReports((prev) => (prev.some((x) => x._id === r._id) ? prev : [r, ...prev])),
    (r) =>
      setReports((prev) =>
        prev.map((x) =>
          x._id === r._id
            ? {
                ...r,
                hasUpvoted: typeof r.hasUpvoted === 'boolean' ? r.hasUpvoted : x.hasUpvoted,
              }
            : x
        )
      ),
    ({ id }) => setReports((prev) => prev.filter((x) => x._id !== id)),
    undefined,
    undefined,
    undefined,
    ({ _id, upvoteCount }) =>
      setReports((prev) => prev.map((x) => (x._id === _id ? { ...x, upvoteCount } : x)))
  );

  const handleUpvote = async (e, report) => {
    e.preventDefault();
    if (isOwn(report) || voteLock.current.has(report._id)) return;
    voteLock.current.add(report._id);
    setPendingVotes((prev) => ({ ...prev, [report._id]: true }));
    const apply = (hasUpvoted, upvoteCount) => setReports((prev) =>
      prev.map((item) => item._id === report._id ? { ...item, hasUpvoted, upvoteCount } : item));
    apply(!report.hasUpvoted, Math.max(0, (report.upvoteCount || 0) + (report.hasUpvoted ? -1 : 1)));
    try {
      const res = await client.post(`/reports/${report._id}/upvote`);
      const nowUpvoted = Boolean(res.data?.upvoted);
      const upvoteCount =
        typeof res.data?.upvoteCount === 'number'
          ? res.data.upvoteCount
          : res.data?.upvotes ?? 0;
      apply(nowUpvoted, upvoteCount);
    } catch (err) {
      apply(report.hasUpvoted, report.upvoteCount || 0);
      showToast(err.response?.data?.message || 'Unable to update vote.', 'error');
    } finally {
      voteLock.current.delete(report._id);
      setPendingVotes((prev) => ({ ...prev, [report._id]: false }));
    }
  };

  const filtered = useMemo(() => {
    return reports.filter((r) => {
      if (filter !== 'all') {
        if (['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'].includes(filter)) {
          if (r.status !== filter) return false;
        } else if (r.category !== filter) {
          return false;
        }
      }
      if (settledSearch.trim()) {
        const q = settledSearch.toLowerCase().trim();
        const hay = `${r.description || ''} ${r.address || ''} ${r.category || ''} ${
          r.reporterId?.name || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (sort === 'popular' ? (b.upvoteCount || 0) - (a.upvoteCount || 0) : 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [reports, filter, settledSearch, sort]);

  const hasFilters = filter !== 'all' || Boolean(search.trim());
  const clearFilters = () => {
    setFilter('all');
    setSearch('');
    setSettledSearch('');
  };

  return (
    <div className="space-y-5">
      {/* Verification Reminder */}
      {user && !user.isEmailVerified && !user.isPhoneVerified && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="text-xs font-extrabold text-amber-900">
                {t('feed.verifyBannerTitle')}
              </p>
              <p className="text-[11px] text-amber-700">{user.email}</p>
            </div>
          </div>
          <Link
            to="/verify-otp"
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold transition"
          >
            {t('feed.verifyBannerCta')}
          </Link>
        </div>
      )}

      <section className="atlas-workspace-intro">
        <div>
          <h1 className="civic-page-heading">{t('feed.title')}</h1>
          <p className="civic-subtitle mt-1.5">{t('feed.subtitle')}</p>
          <div className="mt-3 hidden flex-wrap gap-2 lg:flex">
            <Link to="/app/map" className="atlas-shortcut">
              <Compass size={15} aria-hidden="true" /> {t('nav.map')}
            </Link>
            <Link to="/app/my-reports" className="atlas-shortcut">
              <ClipboardList size={15} aria-hidden="true" /> {t('nav.myReports')}
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/app/report" className="civic-button civic-button--primary">
            <Plus size={18} aria-hidden="true" /> {t('feed.reportCta')}
          </Link>
          <button type="button" onClick={fetchFeed} className="civic-icon-button size-11" title="Refresh" aria-label="Refresh feed">
            <RefreshCw className={loading ? 'size-4 motion-safe:animate-spin' : 'size-4'} aria-hidden="true" />
          </button>
        </div>
      </section>

      <div className="atlas-feed-controls civic-panel p-3">
        <div className="relative min-w-0">
          <Search className="atlas-muted pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            aria-label={t('feed.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('feed.search')}
            className="atlas-feed-input min-h-10 w-full rounded-[10px] border py-2 pl-9 pr-3 text-base sm:text-sm"
          />
        </div>
        <div className="atlas-feed-filters flex min-w-0 flex-wrap items-center gap-2">
          <div role="group" aria-label={t('feed.statusFilter')} className="atlas-feed-status atlas-segmented justify-self-start">
            {['all', 'submitted', 'in_progress', 'resolved'].map((status) => (
              <button key={status} type="button" onClick={() => setFilter(status)} aria-pressed={filter === status}>
                {status === 'all' ? t('feed.all') : getStatusLabel(status)}
              </button>
            ))}
          </div>
          <select
            aria-label={t('reportForm.categoryLabel')}
            value={CATEGORIES.some(({ id }) => id === filter) ? filter : ''}
            onChange={(e) => setFilter(e.target.value || 'all')}
            className="atlas-feed-input min-h-10 min-w-0 max-w-full rounded-[10px] border px-2.5 text-sm font-semibold"
          >
            <option value="">{t('feed.allCategories')}</option>
            {CATEGORIES.map(({ id }) => <option key={id} value={id}>{getCategoryLabel(id)}</option>)}
          </select>
        </div>
        <div role="group" aria-label={t('feed.sort')} className="atlas-segmented justify-self-start">
          {['recent', 'popular'].map((mode) => (
            <button key={mode} type="button" onClick={() => setSort(mode)} aria-pressed={sort === mode}>
              {t('feed.' + mode)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-sm">
        <p role="status" className="atlas-muted flex items-center gap-2">
          {!loading && !loadError && <>
            <ListFilter size={16} aria-hidden="true" />
            {t('feed.resultsShown').replace('{count}', filtered.length)}
          </>}
        </p>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="atlas-shortcut min-h-11 cursor-pointer">
            <RotateCcw size={14} aria-hidden="true" /> {t('feed.clearFilters')}
          </button>
        )}
      </div>

      {/* Cards Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 bg-white rounded-2xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">The civic feed could not load. <button type="button" onClick={fetchFeed} className="font-bold underline">Try again</button></p>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500 font-semibold">
          {t('feed.empty')}
        </div>
      ) : (
        <div className="atlas-citizen-cards grid gap-4">
          {filtered.map((item, index) => {
            const count =
              typeof item.upvoteCount === 'number' ? item.upvoteCount : item.upvotes?.length || 0;

            return (
              <motion.article
                key={item._id}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : .2, delay: reducedMotion ? 0 : Math.min(index, 4) * .032 }}
                className="civic-panel civic-panel--interactive flex flex-col overflow-hidden"
              >
                <Link to={`/app/ticket/${item._id}`} aria-label={item.description} className="group relative block h-44 overflow-hidden bg-slate-100 focus-visible:-outline-offset-2 sm:h-48">
                  <img
                    src={item.photoUrl}
                    alt={item.category}
                    className="w-full h-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.035]"
                    loading="lazy"
                  />
                  <span className="absolute left-3 top-3">
                    <StatusBadge status={item.status} />
                  </span>
                  {item.resolvedPhotoUrl && (
                    <span className="absolute bottom-2.5 right-2.5 bg-emerald-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-md shadow">
                      After Photo Ready
                    </span>
                  )}
                </Link>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="atlas-eyebrow text-xs font-extrabold">
                        {CATEGORY_EMOJI[item.category] || '📌'} {getCategoryLabel(item.category)}
                      </span>
                      {item.authorityId?.name && (
                        <span className="atlas-muted max-w-[140px] truncate text-[11px] font-semibold">
                          {item.authorityId.name}
                        </span>
                      )}
                    </div>

                    <Link to={`/app/ticket/${item._id}`} className="line-clamp-2 text-base font-semibold leading-snug text-slate-800 hover:text-blue-800 hover:underline">{item.description}</Link>

                    {item.address && (
                      <p className="atlas-muted flex items-center gap-1 truncate text-xs">
                        <MapPin className="w-3 h-3 shrink-0 text-[#0F766E]" />
                        <span className="truncate">{item.address}</span>
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-800 flex items-center gap-1 truncate">
                        <span>{item.reporterId?.name || 'Citizen'}</span>
                        {(item.reporterId?.isEmailVerified || item.reporterId?.isPhoneVerified) && (
                          <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                        )}
                      </p>
                      <p className="atlas-muted flex items-center gap-1 text-[11px]">
                        <Clock className="size-3" />
                        {getTicketAge(item.createdAt, item.status).label}
                      </p>
                    </div>

                    <motion.button
                      type="button"
                      onClick={(e) => handleUpvote(e, item)}
                      aria-label={isOwn(item) ? 'You cannot upvote your own report' : 'Upvote'}
                      aria-pressed={Boolean(item.hasUpvoted)}
                      title={isOwn(item) ? 'You cannot upvote your own report' : undefined}
                      disabled={isOwn(item) || Boolean(pendingVotes[item._id])}
                      whileTap={reducedMotion ? undefined : { scale: 0.93 }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                        item.hasUpvoted
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#0F766E]'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span>{count}</span>
                    </motion.button>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
