import { useId, useState } from 'react';
import { Check, ClipboardCheck, MapPin, Route } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import RepairComparison from './RepairComparison';
import roadBefore from '../assets/demo/road-before.webp';
import roadAfter from '../assets/demo/road-after.webp';

const stages = [
  { id: 'submitted', icon: ClipboardCheck },
  { id: 'assigned', icon: Route },
  { id: 'resolved', icon: Check },
] as const;

export default function ReportPreview() {
  const { t } = useLanguage();
  const [stage, setStage] = useState<(typeof stages)[number]['id']>('resolved');
  const headingId = useId();
  const detailsId = useId();

  return (
    <section id="repair-example" tabIndex={-1} aria-labelledby={headingId} className="atlas-report-preview">
      <RepairComparison
        before={roadBefore}
        after={stage === 'resolved' ? roadAfter : undefined}
        label={t(stage === 'resolved' ? 'preview.compare' : 'preview.reportedPhoto')}
        priority
        showViews
      />
      <header className="atlas-report-preview-header">
        <div>
          <p className="public-kicker">{t('preview.label')}</p>
          <h2 id={headingId}>{t('preview.title')}</h2>
        </div>
        <p className="report-location">
          <MapPin size={15} aria-hidden="true" /> {t('preview.location')}
        </p>
      </header>
      <div className="atlas-report-preview-status">
        <div role="group" aria-label={t('preview.statusGroup')} className="atlas-report-stages">
          {stages.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="atlas-report-stage"
              aria-pressed={stage === id}
              aria-controls={detailsId}
              onClick={() => setStage(id)}
            >
              <span className="report-stage-icon"><Icon size={14} aria-hidden="true" /></span>
              {t('preview.' + id)}
            </button>
          ))}
        </div>
        <p id={detailsId} aria-live="polite" className="atlas-muted text-sm leading-relaxed">
          {t('preview.' + stage + 'Detail')}
        </p>
      </div>
    </section>
  );
}
