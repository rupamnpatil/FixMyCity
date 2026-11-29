import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, Camera, ClipboardList, MapPin, Plus, RefreshCw, ThumbsUp } from 'lucide-react';
import client from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useLanguage } from '../context/LanguageContext';

export default function CitizenMyReportsPage() {
  const { t, lang, getCategoryLabel, getStatusLabel } = useLanguage();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [tab, setTab] = useState('all');

  useEffect(() => {
    const controller = new AbortController();
    client.get('/reports/my', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setReports(data?.reports || []); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [requestVersion]);

  const refreshReports = () => {
    setLoading(true);
    setLoadError(false);
    setRequestVersion((version) => version + 1);
  };

  const groups = useMemo(() => ({
    all: reports,
    open: reports.filter(({ status }) => status !== 'resolved' && status !== 'rejected'),
    resolved: reports.filter(({ status }) => status === 'resolved'),
    rejected: reports.filter(({ status }) => status === 'rejected'),
  }), [reports]);
  const filtered = groups[tab];
  const locale = `${lang}-IN`;
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale]);

  return (
    <div className="space-y-4">
      <section className="atlas-workspace-intro">
        <div>
          <h1 className="civic-page-heading">{t('nav.myReports')}</h1>
          <p className="civic-subtitle mt-1">{t('myReports.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/app/report" className="civic-button civic-button--primary">
            <Plus size={18} aria-hidden="true" /> {t('feed.reportCta')}
          </Link>
          <button type="button" onClick={refreshReports} disabled={loading} className="civic-icon-button size-11 disabled:opacity-60"
            title={t('myReports.refresh')} aria-label={t('myReports.refresh')}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
          </button>
        </div>
      </section>

      <div role="group" aria-label={t('feed.statusFilter')} className="atlas-my-reports-filters grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries(groups).map(([id, items]) => (
          <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={tab === id}
            className="civic-panel flex min-h-14 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm font-semibold">
            <span>{id === 'all' ? t('feed.all') : id === 'open' ? t('myReports.open') : getStatusLabel(id)}</span>
            <span className="atlas-my-reports-count rounded-full px-2 py-0.5 text-xs tabular-nums">
              {items.length.toLocaleString(locale)}
            </span>
          </button>
        ))}
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          <p>{t('myReports.error')}</p>
          <button type="button" onClick={refreshReports} className="min-h-10 cursor-pointer font-bold underline">{t('myReports.retry')}</button>
        </div>
      )}
      {loading ? (
        <p role="status" className="civic-panel atlas-muted p-8 text-center text-sm">{t('myReports.loading')}</p>
      ) : filtered.length > 0 ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {filtered.map((item) => {
            const votes = item.upvoteCount ?? item.upvotes?.length ?? 0;
            const voteLabel = votes.toLocaleString(locale);
            const submittedDate = new Date(item.createdAt);
            return (
              <Link key={item._id} to={`/app/ticket/${item._id}`}
                className="civic-panel civic-panel--interactive flex min-w-0 items-start gap-3 p-3 sm:gap-4 sm:p-4">
                <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-emerald-50 text-emerald-800 sm:size-24">
                  {item.photoUrl ? <img src={item.photoUrl} alt="" loading="lazy" className="size-full object-cover" /> : <Camera size={22} aria-hidden="true" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="atlas-eyebrow text-xs font-bold">{getCategoryLabel(item.category)}</span>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="line-clamp-2 break-words font-semibold leading-snug">{item.description}</p>
                  <p className="atlas-muted flex min-w-0 items-center gap-1.5 text-xs">
                    <MapPin size={14} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.address || t('myReports.pinned')}</span>
                  </p>
                  <div className="atlas-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {item.createdAt && Number.isFinite(submittedDate.getTime()) && (
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays size={13} aria-hidden="true" />
                        <time dateTime={submittedDate.toISOString()}>{dateFormat.format(submittedDate)}</time>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <ThumbsUp size={13} aria-hidden="true" />
                      <span aria-hidden="true">{voteLabel}</span>
                      <span className="sr-only">{t('myReports.votes').replace('{count}', voteLabel)}</span>
                    </span>
                    {item.resolvedPhotoUrl && (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                        <Camera size={13} aria-hidden="true" /> {t('myReports.repairPhoto')}
                      </span>
                    )}
                  </div>
                </div>
                <ArrowUpRight size={16} className="atlas-muted shrink-0" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
      ) : !loadError && (
        <div className="civic-panel grid justify-items-center gap-3 p-8 text-center">
          <ClipboardList size={26} className="text-emerald-800" aria-hidden="true" />
          <p className="text-sm font-semibold">{t(reports.length ? 'myReports.emptyFilter' : 'myReports.empty')}</p>
          {reports.length ? (
            <button type="button" onClick={() => setTab('all')} className="civic-button civic-button--secondary">{t('myReports.showAll')}</button>
          ) : (
            <Link to="/app/map" className="civic-button civic-button--secondary">{t('myReports.openMap')}</Link>
          )}
        </div>
      )}
    </div>
  );
}
