import { useId, useState, type PointerEvent } from 'react';
import { ChevronsLeftRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const views = [
  { label: 'before', position: 100 },
  { label: 'split', position: 50 },
  { label: 'after', position: 0 },
] as const;

export default function RepairComparison({ before, after, label = 'Repair comparison', priority = false, showViews = false }: {
  before: string; after?: string; label?: string; priority?: boolean; showViews?: boolean;
}) {
  const { t } = useLanguage();
  const [position, setPosition] = useState(50);
  const control = useId();
  function move(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setPosition(Math.round(Math.min(100, Math.max(0, ((event.clientX - left) / width) * 100))));
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    move(event);
  }

  return (
    <figure className={`repair-comparison overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 text-white${after && showViews ? ' repair-comparison--views' : ''}`}>
      <div className={'repair-comparison-photo relative aspect-[16/10] select-none overflow-hidden' + (after ? ' touch-pan-y cursor-ew-resize' : '')}
        onPointerDown={after ? start : undefined}
        onPointerMove={after ? (event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event); } : undefined}>
        {after && <img src={after} alt={t('comparison.afterAlt')} draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" loading={priority ? 'eager' : 'lazy'} />}
        <img src={before} alt={t('comparison.beforeAlt')} draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" loading={priority ? 'eager' : 'lazy'}
          style={after ? { clipPath: `inset(0 ${100 - position}% 0 0)` } : undefined} />
        {after && (
          <>
            {(!showViews || position > 0) && <span className="absolute left-3 top-3 rounded-md bg-slate-950/85 px-2 py-1 text-sm font-semibold text-white">{t('comparison.before')}</span>}
            {(!showViews || position < 100) && <span className="absolute right-3 top-3 rounded-md bg-slate-950/85 px-2 py-1 text-sm font-semibold text-white">{t('comparison.after')}</span>}
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${position}%` }}>
              <span className="repair-comparison-handle absolute left-1/2 top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-indigo-800 shadow-lg">
                <ChevronsLeftRight size={20} />
              </span>
            </div>
          </>
        )}
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
        {after ? (
          <>
            <label htmlFor={control} className="text-sm font-semibold">{label}</label>
            <input id={control} type="range" min={0} max={100} value={position} onChange={(event) => setPosition(Number(event.target.value))}
              aria-valuetext={t('comparison.beforeValue').replace('{amount}', String(position))} className="min-w-30 flex-1 accent-blue-400" />
            {showViews && (
              <div role="group" aria-label={t('comparison.views')} className="repair-comparison-views">
                {views.map((view) => (
                  <button key={view.label} type="button" aria-pressed={position === view.position} onClick={() => setPosition(view.position)}>
                    {t(`comparison.${view.label}`)}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : <span className="text-sm font-semibold">{label}</span>}
      </figcaption>
    </figure>
  );
}
