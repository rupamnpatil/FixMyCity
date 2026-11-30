import { STATUS_COLORS, STATUS_BG } from '../utils/categories';
import { useLanguage } from '../context/LanguageContext';

export default function StatusBadge({ status, compact = false }) {
  const color = STATUS_COLORS[status] || '#64748B';
  const bg = STATUS_BG[status] || '#F1F5F9';
  const { getStatusLabel } = useLanguage();
  const label = status in STATUS_COLORS ? getStatusLabel(status) : status;
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${compact
        ? 'text-xs font-semibold'
        : 'rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider'}`}
      style={{ color: `color-mix(in srgb, ${color} 68%, #1c2e27)`, backgroundColor: compact ? undefined : bg, borderColor: `${color}33` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      {label}
    </span>
  );
}
