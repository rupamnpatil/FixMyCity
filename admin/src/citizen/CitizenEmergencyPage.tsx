import { PhoneCall } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const stateDirectory = 'https://nashikrange.mahapolice.gov.in/facilities.php';
const entries = [
  { number: '112', name: 'Emergency response', scope: 'India · immediate danger', source: 'https://www.mha.gov.in/emergency-response-support-system-erss' },
  { number: '100', name: 'Police', scope: 'Maharashtra', source: stateDirectory },
  { number: '108', name: 'Ambulance', scope: 'Maharashtra', source: stateDirectory },
  { number: '101', name: 'Fire brigade', scope: 'Maharashtra', source: 'https://depwd.maharashtra.gov.in/en/contact-us/' },
  { number: '1533', name: 'Municipal complaints', scope: 'Greater Bengaluru', source: 'https://site.bbmp.gov.in/contact.html' },
  { number: '1800-1030-222', name: 'Municipal complaints', scope: 'Pune', source: 'https://pune.gov.in/en/helpline/' },
  { number: '1091', name: 'Women’s helpline', scope: 'Maharashtra', source: stateDirectory },
  { number: '1098', name: 'Child helpline', scope: 'India', source: 'https://www.wcd.gov.in/child/child-helpline' },
  { number: '1962', name: 'Mobile veterinary services', scope: 'Maharashtra · livestock', source: 'https://dahd.maharashtra.gov.in/en/scheme/chief-minister-animal-health-scheme/' },
  { number: '080-46110007', name: 'NIMHANS helpline', scope: 'Mental health advice and counselling', source: 'https://depwd.gov.in/en/others-helplines/' },
];

export default function CitizenEmergencyPage() {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="emergency-heading" className="space-y-5">
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5">
        <h1 id="emergency-heading" className="civic-page-heading">{t('nav.emergency')}</h1>
        <p className="mt-2 text-base text-slate-700">For immediate danger, call <a href="tel:112" className="font-bold text-red-800 underline">112</a>. Civic reports are handled separately.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {entries.map(({ number, name, scope, source }) => (
          <article key={number} className="civic-panel civic-panel--interactive p-5">
            <h2 className="font-bold text-slate-950">{name}</h2>
            <p className="mt-1 text-sm text-slate-600">{scope}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <a href={`tel:${number.replace(/-/g, '')}`} aria-label={`Call ${name} on ${number}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-3 font-mono font-semibold text-white hover:bg-blue-800"><PhoneCall size={16} />{number}</a>
              <a href={source} className="text-sm font-semibold text-blue-800 underline">Official directory</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
