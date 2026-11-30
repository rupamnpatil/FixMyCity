import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ChevronRight, Plus, RefreshCw, ThumbsUp } from 'lucide-react';
import client from '../api/client';
import StatusBadge from '../components/StatusBadge';
import { useLanguage } from '../context/LanguageContext';

export default function CitizenMyReportsPage() {
  const { t, locale, getCategoryLabel, getStatusLabel } = useLanguage();
  const [reports, setReports] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [tab, setTab] = useState('all');

  useEffect(() => {
    const controller = new AbortController();
    client.get('/reports/my', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.reports)) throw new Error('Missing report list');
        setReports(data.reports);
      })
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
    all: reports ?? [],
    open: reports?.filter(({ status }) => status !== 'resolved' && status !== 'rejected') ?? [],
    resolved: reports?.filter(({ status }) => status === 'resolved') ?? [],
    rejected: reports?.filter(({ status }) => status === 'rejected') ?? [],
  }), [reports]);
  const filtered = groups[tab];
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale]);

  return (
    <div className="atlas-my-reports mx-auto w-full max-w-4xl space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 px-1 py-1 sm:py-2">
        <h1 id="my-reports-heading" className="civic-page-heading">{t('nav.myReports')}</h1>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <Link to="/app/report" className="civic-button civic-button--primary">
            <Plus size={18} aria-hidden="true" /> {t('feed.reportCta')}
          </Link>
          <button type="button" onClick={refreshReports} disabled={loading} className="civic-icon-button size-11 disabled:opacity-60"
            title={t('myReports.refresh')} aria-label={t('myReports.refresh')}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
          </button>
        </div>
      </header>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          <p>{t('myReports.error')}</p>
          <button type="button" onClick={refreshReports} className="min-h-10 cursor-pointer font-bold underline">{t('myReports.retry')}</button>
        </div>
      )}

      <section className="civic-panel overflow-hidden" aria-labelledby="my-reports-heading" aria-busy={loading}>
        <div role="group" aria-label={t('feed.statusFilter')} className="atlas-my-reports-filters grid grid-cols-4 px-1 sm:flex sm:gap-4 sm:px-4">
          {Object.entries(groups).map(([id, items]) => (
            <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={tab === id}
              className="flex min-h-11 min-w-0 cursor-pointer flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 border-b-2 border-transparent px-1 py-2 text-center text-xs font-semibold leading-tight sm:px-2.5 sm:text-sm">
              <span className="min-w-0 break-words">{id === 'all' ? t('feed.all') : id === 'open' ? t('myReports.open') : getStatusLabel(id)}</span>
              {reports && <span className="atlas-my-reports-count tabular-nums">{items.length.toLocaleString(locale)}</span>}
            </button>
          ))}
        </div>

        {loading && !reports ? (
          <p role="status" className="atlas-muted p-10 text-center text-sm">{t('myReports.loading')}</p>
        ) : filtered.length > 0 ? (
          <ul className="atlas-my-reports-list m-0 list-none p-0">
            {filtered.map((item) => {
              const votes = item.upvoteCount ?? item.upvotes?.length ?? 0;
              const submittedDate = item.createdAt ? new Date(item.createdAt) : null;
              const titleId = `my-report-${item._id}`;
              const statusId = `${titleId}-status`;
              return (
                <li key={item._id}>
                  <Link to={`/app/ticket/${item._id}`} aria-labelledby={titleId} aria-describedby={statusId}
                    className="atlas-my-report-row group grid min-w-0 items-start gap-x-3 gap-y-1.5 px-3 py-3.5 sm:gap-x-4 sm:px-5 sm:py-4">
                    <div className="atlas-my-report-photo grid size-12 place-items-center overflow-hidden rounded-lg bg-stone-100 text-emerald-800 sm:size-16">
                      {item.photoUrl
                        ? <img src={item.photoUrl} alt="" loading="lazy" className="size-full object-cover" />
                        : <Camera size={20} aria-hidden="true" />}
                    </div>
                    <div className="atlas-my-report-main min-w-0">
                      <h2 id={titleId} className="line-clamp-2 text-sm font-bold leading-snug break-words sm:text-base">{item.description}</h2>
                      <p className="atlas-muted mt-1 truncate text-xs sm:text-sm">
                        {getCategoryLabel(item.category)} <span aria-hidden="true">·</span> {item.address || t('myReports.pinned')}
                      </p>
                    </div>
                    <div className="atlas-my-report-state flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                      <span id={statusId}><StatusBadge status={item.status} compact /></span>
                      {item.resolvedPhotoUrl && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
                          <Camera size={13} aria-hidden="true" /> {t('myReports.repairPhoto')}
                        </span>
                      )}
                    </div>
                    <div className="atlas-my-report-meta atlas-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {submittedDate && Number.isFinite(submittedDate.getTime()) && (
                        <time dateTime={submittedDate.toISOString()}>{dateFormat.format(submittedDate)}</time>
                      )}
                      {votes > 0 && <span className="inline-flex items-center gap-1.5">
                        <ThumbsUp size={13} aria-hidden="true" />
                        <span aria-hidden="true">{votes.toLocaleString(locale)}</span>
                        <span className="sr-only">{t('myReports.votes', { count: votes.toLocaleString(locale) })}</span>
                      </span>}
                    </div>
                    <ChevronRight size={18} className="atlas-my-report-chevron atlas-muted self-center motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : !loadError && (
          <div className="grid justify-items-center gap-3 px-4 py-10 text-center">
            <p className="text-sm font-semibold">{t(reports?.length ? 'myReports.emptyFilter' : 'myReports.empty')}</p>
            {reports?.length ? (
              <button type="button" onClick={() => setTab('all')} className="civic-button civic-button--secondary">{t('myReports.showAll')}</button>
            ) : (
              <Link to="/app/map" className="civic-button civic-button--secondary">{t('myReports.openMap')}</Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
