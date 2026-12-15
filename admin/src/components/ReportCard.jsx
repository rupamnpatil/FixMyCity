import { Camera, CheckCircle2, Flag, ShieldCheck, ThumbsUp } from 'lucide-react';
import StatusBadge from './StatusBadge';
import { useLanguage } from '../context/LanguageContext';
import { getTicketAge } from '../utils/timeAgo';

export default function ReportCard({ report, onClick, active }) {
  const { t, locale, getCategoryLabel } = useLanguage();
  const coordinates = report.location?.coordinates;
  const hasCoordinates = Array.isArray(coordinates) && coordinates.length === 2;
  const location = report.address || (hasCoordinates
    ? `${coordinates[1].toFixed(4)}°, ${coordinates[0].toFixed(4)}°`
    : null);
  const age = getTicketAge(report.createdAt, report.status, t);
  const queueName = report.authorityId?.name || report.municipalityId?.name;
  const votes = report.upvoteCount ?? report.upvotes?.length ?? 0;
  const verified = report.reporterId?.isEmailVerified || report.reporterId?.isPhoneVerified;

  return (
    <button type="button" aria-pressed={Boolean(active)} onClick={onClick}
      className="civic-queue-card grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-b border-[var(--civic-line)] p-3 transition-colors">
      <span className="grid size-11 place-items-center overflow-hidden rounded-lg bg-stone-100 text-emerald-800">
        {report.photoUrl
          ? <img src={report.photoUrl} alt="" loading="lazy" className="size-full object-cover" />
          : <Camera size={16} aria-hidden="true" />}
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="line-clamp-2 text-sm font-bold leading-snug break-words">{report.description}</span>
        <span className="atlas-muted truncate text-xs">
          {getCategoryLabel(report.category)}{location && <> <span aria-hidden="true">·</span> {location}</>}
        </span>
        <span className="atlas-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <StatusBadge status={report.status} compact />
          {report.priority && <span className={report.priority === 'high' ? 'font-semibold text-rose-800' : undefined}>
            {t(`staff.${report.priority}`)}
          </span>}
          {age.label && <span className={age.tone === 'overdue' ? 'font-semibold text-rose-800' : undefined}>{age.label}</span>}
          {report.flags?.length > 0 && (
            <span title={t('staff.flagged', { count: report.flags.length })} className="inline-flex items-center gap-1 text-rose-800">
              <Flag size={12} aria-hidden="true" /> {report.flags.length}
            </span>
          )}
          {votes > 0 && (
            <span title={t('myReports.votes', { count: votes })} className="inline-flex items-center gap-1">
              <ThumbsUp size={12} aria-hidden="true" /> {votes.toLocaleString(locale)}
            </span>
          )}
          {report.resolvedPhotoUrl && <CheckCircle2 size={13} className="text-emerald-700" aria-label={t('myReports.repairPhoto')} />}
        </span>
        <span className="atlas-muted flex min-w-0 items-center gap-1.5 text-xs">
          <span className="min-w-0 truncate">{report.reporterId?.name || t('staff.citizenShort')}</span>
          {verified && <ShieldCheck size={13} className="shrink-0 text-emerald-700" aria-label={t('staff.verified')} />}
          {queueName && (
            <span className="min-w-0 truncate" title={queueName}>
              <span aria-hidden="true">· </span>{queueName}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
