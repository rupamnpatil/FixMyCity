import React from 'react';
import { MapPin, ThumbsUp, ShieldCheck, CheckCircle2, Building2, Clock, Flag } from 'lucide-react';
import StatusBadge from './StatusBadge';
import { useLanguage } from '../context/LanguageContext';
import { getTicketAge } from '../utils/timeAgo';

const CATEGORY_CODE = {
  pothole: 'PH',
  streetlight: 'SL',
  sanitation: 'SN',
  water: 'WT',
  drainage: 'DR',
  tree: 'TR',
  traffic_signal: 'TS',
  stray_animals: 'SA',
  vandalism: 'VN',
  other: 'OT',
};

export default function ReportCard({ report, onClick, active }) {
  const { t, getCategoryLabel } = useLanguage();
  const coords = report.location?.coordinates;
  const hasCoords = Array.isArray(coords) && coords.length === 2;
  const lng = hasCoords ? coords[0] : null;
  const lat = hasCoords ? coords[1] : null;

  const prioColors = {
    high: 'bg-rose-50 text-rose-800 border-rose-200',
    medium: 'bg-amber-50 text-amber-800 border-amber-200',
    low: 'bg-slate-100 text-slate-600 border-slate-200',
  };

  const isVerified = Boolean(
    report.reporterId?.isEmailVerified || report.reporterId?.isPhoneVerified
  );
  const age = getTicketAge(report.createdAt, report.status, t);
  const ageBadgeCls = {
    overdue: prioColors.high,
    warning: prioColors.medium,
  }[age.tone] || prioColors.low;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={Boolean(active)}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick?.(); }
      }}
      className="civic-queue-card mb-2 cursor-pointer border border-slate-200 bg-white p-3 transition-colors duration-150"
    >
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          {report.photoUrl ? (
            <img
              src={report.photoUrl}
              alt="report"
              className="w-14 h-14 rounded-lg object-cover bg-slate-100 border border-slate-200/30"
            />
          ) : (
            <div
              className="flex size-14 items-center justify-center rounded-lg bg-slate-100 text-xs font-black tracking-wider text-slate-700"
            >
              {CATEGORY_CODE[report.category] || 'OT'}
            </div>
          )}
          {report.priority && (
            <span
              className={`absolute -top-1.5 -left-1.5 text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded border tracking-wider ${
                prioColors[report.priority] || prioColors.medium
              }`}
            >
              {report.priority}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex justify-between items-center gap-2 mb-1">
            <span
              className="atlas-eyebrow truncate text-[11px] font-extrabold uppercase tracking-wider"
            >
              {getCategoryLabel(report.category) || report.category}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {report.flags?.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                  <Flag className="w-2.5 h-2.5" />
                  {report.flags.length}
                </span>
              )}
              {age.label && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${ageBadgeCls}`}
                >
                  <Clock className="w-2.5 h-2.5" />
                  {age.label}
                </span>
              )}
              <StatusBadge status={report.status} />
            </div>
          </div>

          <p
            className="mb-1.5 line-clamp-2 text-sm font-semibold leading-snug"
          >
            {report.description}
          </p>

          <div
            className="atlas-muted mb-1.5 flex items-center gap-1.5 truncate text-[11px] font-medium"
          >
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate tabular-nums">
              {report.address ||
                (hasCoords ? `${lat.toFixed(4)}°, ${lng.toFixed(4)}°` : 'No location')}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] pt-1.5 border-t border-slate-200">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="atlas-muted truncate font-semibold"
              >
                {report.reporterId?.name || 'Citizen'}
              </span>
              {isVerified && (
                <ShieldCheck
                  className="size-3 shrink-0 text-emerald-700"
                  title="Verified Citizen"
                />
              )}
              {report.resolvedPhotoUrl && (
                <CheckCircle2
                  className="size-3 shrink-0 text-emerald-700"
                  title="Repair Proof Attached"
                />
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {report.authorityId?.name && (
                <span
                  className="inline-flex max-w-[120px] items-center gap-1 truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 xl:max-w-[150px]"
                  title={report.authorityId.name}
                >
                  <Building2 className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{report.authorityId.name}</span>
                </span>
              )}
              {(report.upvoteCount ?? report.upvotes?.length ?? 0) > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-extrabold text-teal-800 tabular-nums"
                >
                  <ThumbsUp className="w-2.5 h-2.5" />
                  {report.upvoteCount ?? report.upvotes?.length ?? 0}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
