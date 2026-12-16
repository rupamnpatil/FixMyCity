import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { supportEmail } from '../services/config';
import SearchField from '../components/SearchField';
import LanguageSelect from '../components/LanguageSelect';
import { useLanguage } from '../context/LanguageContext';

const topics = ['report', 'near', 'visibility', 'repair', 'delete'];

export default function SupportPage() {
  const { t, locale } = useLanguage();
  const [search, setSearch] = useState('');
  const terms = search.toLocaleLowerCase(locale).split(/[\s,]+/).filter(Boolean);
  const questions = topics.map((topic) => ({ topic, title: t(`help.${topic}Q`), answer: t(`help.${topic}A`) }));
  const matches = questions.filter(({ title, answer }) => {
    const text = `${title} ${answer}`.toLocaleLowerCase(locale);
    return terms.every((term) => text.includes(term));
  });
  return (
    <div className="civic-policy min-h-screen px-4 py-8 text-slate-800 sm:py-12">
      <div className="civic-panel civic-enter mx-auto max-w-3xl space-y-6 p-5 sm:p-8">
        <div className="border-b border-slate-200 pb-4 flex items-center justify-between flex-wrap gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-teal-600">
              {t('help.brand')}
            </span>
            <h1 className="civic-page-heading mt-1">{t('help.title')}</h1>
            <p className="text-xs text-slate-500 mt-1">
              {t('help.intro')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
            <Link to="/privacy" className="text-teal-700 hover:underline">
              {t('help.privacy')}
            </Link>
            <Link to="/login/staff" className="text-slate-600 hover:underline">
              {t('help.staff')}
            </Link>
            <LanguageSelect />
          </div>
        </div>

        {supportEmail ? <section className="space-y-3 text-sm text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('help.contact')}</h2>
          <a href={`mailto:${supportEmail}`} className="text-teal-700 font-bold hover:underline">{supportEmail}</a>
        </section> : <p className="text-sm text-slate-600">{t('help.noEmail')}</p>}
        <p className="text-sm text-slate-600">
          {t('emergency.callNow')} <a className="font-semibold underline" href="tel:112">112</a>.
        </p>

        <section className="space-y-3 text-sm text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('help.questions')}</h2>

          <SearchField label={t('help.search')} placeholder={t('help.placeholder')} value={search} onChange={setSearch} />
          {terms.length > 0 && <p role="status">{matches.length === 0
            ? t('help.noMatches')
            : t(matches.length === 1 ? 'help.matchOne' : 'help.matchMany', { count: matches.length })}</p>}
          {matches.map(({ topic, title, answer }) => (
            <details key={topic} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <summary className="cursor-pointer font-bold text-slate-900">{title}</summary>
              <p className="mt-2 text-base leading-relaxed">{answer}</p>
            </details>
          ))}

          <div id="account-deletion" className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
            <h3 className="font-bold text-slate-900">{t('help.deleteTitle')}</h3>
            <ol className="ml-5 list-decimal space-y-1 text-base">
              <li><Link to="/login" className="font-bold text-blue-800 underline">{t('help.deleteSignIn')}</Link>.</li>
              <li>{t('help.deleteProfile')}</li>
              <li>{t('help.deleteConfirm')}</li>
            </ol>
            <p className="text-xs leading-relaxed">
              {t('help.deleteEffect')}
            </p>
            {supportEmail && <p className="text-xs leading-relaxed">
              {t('help.deleteEmail')} <a href={`mailto:${supportEmail}?subject=FixMyCity%20account%20deletion`} className="font-bold text-teal-700 underline">{supportEmail}</a>.
            </p>}
          </div>
        </section>
      </div>
    </div>
  );
}
