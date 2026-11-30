import { PhoneCall } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const stateDirectory = 'https://nashikrange.mahapolice.gov.in/facilities.php';
const entries = [
  { number: '112', name: 'main', scope: 'indiaNow', source: 'https://www.mha.gov.in/emergency-response-support-system-erss' },
  { number: '100', name: 'police', scope: 'maharashtra', source: stateDirectory },
  { number: '108', name: 'ambulance', scope: 'maharashtra', source: stateDirectory },
  { number: '101', name: 'fire', scope: 'maharashtra', source: 'https://depwd.maharashtra.gov.in/en/contact-us/' },
  { number: '1533', name: 'municipal', scope: 'bengaluru', source: 'https://site.bbmp.gov.in/contact.html' },
  { number: '1800-1030-222', name: 'municipal', scope: 'pune', source: 'https://pune.gov.in/en/helpline/' },
  { number: '1091', name: 'women', scope: 'maharashtra', source: stateDirectory },
  { number: '1098', name: 'child', scope: 'india', source: 'https://www.wcd.gov.in/child/child-helpline' },
  { number: '1962', name: 'animals', scope: 'livestock', source: 'https://dahd.maharashtra.gov.in/en/scheme/chief-minister-animal-health-scheme/' },
  { number: '080-46110007', name: 'mental', scope: 'counselling', source: 'https://depwd.gov.in/en/others-helplines/' },
];

export default function CitizenEmergencyPage() {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="emergency-heading" className="space-y-5">
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5">
        <h1 id="emergency-heading" className="civic-page-heading">{t('nav.emergency')}</h1>
        <p className="mt-2 text-base text-slate-700">{t('emergency.callNow')} <a href="tel:112" className="font-bold text-red-800 underline">112</a>. {t('emergency.separate')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {entries.map(({ number, name, scope, source }) => (
          <article key={number} className="civic-panel civic-panel--interactive p-5">
            <h2 className="font-bold text-slate-950">{t(`emergency.${name}`)}</h2>
            <p className="mt-1 text-sm text-slate-600">{t(`emergency.${scope}`)}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <a href={`tel:${number.replace(/-/g, '')}`} aria-label={t('emergency.call', { name: t(`emergency.${name}`), number })}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-3 font-mono font-semibold text-white hover:bg-blue-800"><PhoneCall size={16} />{number}</a>
              <a href={source} className="text-sm font-semibold text-blue-800 underline">{t('emergency.directory')}</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
