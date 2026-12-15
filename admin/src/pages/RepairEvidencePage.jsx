import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Images, Maximize2, RefreshCw, X } from 'lucide-react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';

const url = '/reports/repair-evidence';

function EvidencePhoto({ source, label, onOpen }) {
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);
  return <figure className="admin-evidence-photo">
    <figcaption>{label}</figcaption>
    {failed ? <div role="img" aria-label={label} className="grid aspect-[4/3] place-items-center px-2 text-center text-xs text-slate-600">{t('repairEvidence.photoError')}</div>
      : <button type="button" className="relative block w-full cursor-zoom-in" aria-label={t('repairEvidence.enlargePhoto', { label })} onClick={() => onOpen({ source, label })}>
        <img src={source} alt={label} loading="lazy" className="aspect-[4/3] w-full object-contain" onError={() => setFailed(true)} />
        <span className="admin-evidence-zoom"><Maximize2 size={15} aria-hidden="true" /></span>
      </button>}
  </figure>;
}

function EvidenceGallery({ category, wardId, since, reload, galleryId }) {
  const { t, locale, getDepartmentLabel } = useLanguage();
  const [response, setResponse] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [cursors, setCursors] = useState([null]);
  const [preview, setPreview] = useState(null);
  const photoDialog = useRef(null);
  const before = cursors.at(-1);
  const reports = response?.reports;
  const nextCursor = response?.nextCursor;

  useEffect(() => {
    const controller = new AbortController();
    client.get(url, { params: { category, wardId: wardId || undefined, since: since || undefined, before: before || undefined }, signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data.reports)) throw new Error('Missing photo evidence');
        if (!controller.signal.aborted) setResponse(data);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [category, wardId, since, reload, before, retry]);

  useEffect(() => {
    const dialog = photoDialog.current;
    if (preview && !dialog.open) dialog.showModal();
    if (!preview && dialog.open) dialog.close();
  }, [preview]);

  const changePage = (newCursors) => {
    setResponse(null);
    setFailed(false);
    setCursors(newCursors);
  };

  return <section id={galleryId} aria-label={t('repairEvidence.proof')} className="admin-gallery">
    <dialog ref={photoDialog} aria-labelledby="repair-photo-heading" className="admin-dialog admin-photo-dialog" onCancel={() => setPreview(null)}>
      {preview && <>
        <header className="admin-dialog-heading">
          <h3 id="repair-photo-heading" className="font-bold">{preview.label}</h3>
          <button type="button" aria-label={t('common.close')} className="civic-icon-button" onClick={() => setPreview(null)}><X size={19} aria-hidden="true" /></button>
        </header>
        <img src={preview.source} alt={preview.label} className="max-h-[75dvh] w-full bg-slate-950 object-contain" />
      </>}
    </dialog>
    {(cursors.length > 1 || nextCursor) && <nav aria-label={t('repairEvidence.photoPages')} className="admin-pagination admin-gallery-pages">
      <button type="button" className="civic-button civic-button--secondary" disabled={cursors.length === 1 || (!response && !failed)}
        onClick={() => changePage(cursors.slice(0, -1))}><ChevronLeft size={15} aria-hidden="true" /> {t('staff.previous')}</button>
      <span className="text-sm font-semibold text-slate-700">{t('repairEvidence.photoPage', { page: cursors.length.toLocaleString(locale) })}</span>
      <button type="button" className="civic-button civic-button--secondary" disabled={!nextCursor}
        onClick={() => changePage([...cursors, nextCursor])}>{t('staff.next')} <ChevronRight size={15} aria-hidden="true" /></button>
    </nav>}
    {failed ? <p role="alert" className="text-sm text-rose-800">{t('repairEvidence.loadError')}{' '}
      <button type="button" className="font-bold underline" onClick={() => { setFailed(false); setRetry((count) => count + 1); }}>{t('myReports.retry')}</button></p>
      : !reports ? <p role="status" className="text-sm text-slate-600">{t('repairEvidence.loading')}</p>
      : !reports.length ? <p className="text-sm text-slate-600">{t('repairEvidence.empty')}</p>
      : <ul className="admin-gallery-grid">
        {reports.map((report) => <li key={report._id} className="admin-gallery-card">
          <h3 className="break-words text-base font-bold">{report.description}</h3>
          <div className="mb-3 mt-1 flex flex-wrap gap-x-2 gap-y-1 text-sm text-slate-600">
            {report.authorityId && <span>{report.authorityId.name} · {getDepartmentLabel(report.authorityId.department)}</span>}
            {report.resolvedAt && <time dateTime={report.resolvedAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(report.resolvedAt))}</time>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <EvidencePhoto source={report.photoUrl} label={t('repairEvidence.before')} onOpen={setPreview} />
            <EvidencePhoto source={report.resolvedPhotoUrl} label={t('repairEvidence.after')} onOpen={setPreview} />
          </div>
          <Link to={`/admin?ticket=${encodeURIComponent(report._id)}`} className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-emerald-900 underline">
            {t('repairEvidence.openReport')} <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>}
  </section>;
}

export default function RepairEvidencePage() {
  const { t, locale, getCategoryLabel, getDepartmentLabel } = useLanguage();
  const [wards, setWards] = useState([]);
  const [wardError, setWardError] = useState(false);
  const [wardId, setWardId] = useState('');
  const [since, setSince] = useState('');
  const [reload, setReload] = useState(0);
  const [openCategory, setOpenCategory] = useState('');
  const [photosOnly, setPhotosOnly] = useState(false);
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    client.get('/authorities', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setWards(data.authorities.filter((entry) => !entry.wardId));
          setWardError(false);
        }
      }).catch(() => { if (!controller.signal.aborted) setWardError(true); });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    const controller = new AbortController();
    client.get(url, { params: { wardId: wardId || undefined, since: since || undefined }, signal: controller.signal })
      .then(({ data }) => {
        if (!Array.isArray(data.categories)) throw new Error('Missing repair evidence data');
        if (!controller.signal.aborted) setResult(data);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [wardId, since, reload]);

  const resetResults = () => {
    setOpenCategory('');
    setResult(null);
    setFailed(false);
  };
  const totals = result?.categories.reduce((sum, item) => ({
    logged: sum.logged + item.logged,
    proven: sum.proven + item.proven,
  }), { logged: 0, proven: 0 });
  const fmt = (count) => count.toLocaleString(locale);
  const visibleCategories = result?.categories.filter(({ proven }) => !photosOnly || proven > 0);

  return <section className="admin-page">
    <div className="admin-page-inner">
      <header className="admin-page-heading admin-evidence-heading">
        <div>
          <h1 className="civic-page-heading">{t('repairEvidence.title')}</h1>
          <p className="civic-subtitle mt-1">{t('repairEvidence.intro')}</p>
        </div>
        <button type="button" className="civic-button civic-button--secondary" aria-label={t('common.refresh')} title={t('common.refresh')} onClick={() => { resetResults(); setReload((count) => count + 1); }}>
          <RefreshCw size={16} aria-hidden="true" /> <span className="hidden sm:inline">{t('common.refresh')}</span>
        </button>
      </header>
      {result && <dl className="grid grid-cols-2 gap-2 sm:gap-3">
          {[[t('repairEvidence.logged'), fmt(totals.logged), ClipboardList],
            [t('repairEvidence.proven'), fmt(totals.proven), Images]].map(([label, count, Icon]) =>
            <div key={label} className="civic-panel admin-evidence-metric">
              <dt><span className="admin-row-icon"><Icon size={20} aria-hidden="true" /></span>{label}</dt>
              <dd>{count}</dd>
            </div>)}
        </dl>}
      <section className="civic-panel" aria-labelledby="evidence-list-heading">
        <div className="admin-panel-header space-y-3">
          <h2 id="evidence-list-heading" className="font-bold">{t('repairEvidence.categories')}</h2>
          <div className="admin-evidence-filters">
            <label className="min-w-0 text-sm font-semibold">{t('repairEvidence.ward')}
              <select className="atlas-ward-input mt-1" value={wardId} disabled={wardError} onChange={(e) => { resetResults(); setWardId(e.target.value); }}>
                <option value="">{t('repairEvidence.allReports')}</option>
                {wards.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-semibold">{t('repairEvidence.since')}
              <input className="atlas-ward-input mt-1" type="date" value={since} onChange={(e) => { resetResults(); setSince(e.target.value); }} />
            </label>
            <label className="admin-evidence-checkbox"><input type="checkbox" checked={photosOnly} onChange={(event) => setPhotosOnly(event.target.checked)} />{t('repairEvidence.photosOnly')}</label>
          </div>
          {wardError && <p role="status" className="text-sm text-rose-800">{t('repairEvidence.wardError')}</p>}
        </div>
        {failed && <p role="alert" className="admin-directory-state text-rose-800">{t('repairEvidence.loadError')}</p>}
        {!failed && !result && <p role="status" className="admin-directory-state">{t('repairEvidence.loading')}</p>}
        {visibleCategories?.length === 0 && <div className="admin-empty-state"><span className="atlas-tile-icon"><Images size={22} aria-hidden="true" /></span><p>{t('repairEvidence.empty')}</p></div>}
        {visibleCategories?.length > 0 && <ul aria-labelledby="evidence-list-heading" className="admin-evidence-list">
          {visibleCategories.map((item) => {
            const title = getCategoryLabel(item.id);
            const open = item.id === openCategory;
            const galleryId = `repair-gallery-${item.id}`;
            return <li key={item.id}>
              <div className="admin-evidence-row" data-expanded={open}>
                <div className="min-w-0"><h3 className="break-words text-base font-bold">{title}</h3><p className="atlas-muted text-sm">{getDepartmentLabel(item.department)}</p></div>
                <p className="admin-evidence-counts">
                  <span>{t('repairEvidence.rowLogged', { count: fmt(item.logged) })}</span>
                  <span className="admin-evidence-count" data-has-photos={item.proven > 0}>
                    {t('repairEvidence.rowProven', { count: fmt(item.proven) })}
                  </span>
                </p>
                {item.proven > 0 && <button type="button" aria-expanded={open} aria-controls={open ? galleryId : undefined} aria-label={`${t(open ? 'repairEvidence.hidePhotos' : 'repairEvidence.proof')} · ${title}`}
                  className="civic-button civic-button--secondary admin-evidence-toggle" onClick={() => setOpenCategory(open ? '' : item.id)}>
                  {t(open ? 'repairEvidence.hidePhotos' : 'repairEvidence.proof')} <ChevronDown size={15} className={open ? 'rotate-180' : ''} aria-hidden="true" />
                </button>}
              </div>
              {open && <EvidenceGallery category={item.id} wardId={wardId} since={since} reload={reload} galleryId={galleryId} />}
            </li>;
          })}
        </ul>}
      </section>
    </div>
  </section>;
}
