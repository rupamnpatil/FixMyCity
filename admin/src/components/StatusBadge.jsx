import { STATUS_COLORS, STATUS_BG } from '../utils/categories';
import { useLanguage } from '../context/LanguageContext';

export default function StatusBadge({ status }) {
  const color = STATUS_COLORS[status] || '#64748B';
  const bg = STATUS_BG[status] || '#F1F5F9';
  const { getStatusLabel } = useLanguage();
  const label = status in STATUS_COLORS ? getStatusLabel(status) : status;
  return (
    <span
      className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 border"
      style={{ color: `color-mix(in srgb, ${color} 68%, #1c2e27)`, backgroundColor: bg, borderColor: `${color}33` }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
