import React from 'react';
import { Link } from 'react-router-dom';
import { supportEmail } from '../services/config';
import LanguageSelect from '../components/LanguageSelect';
import { useLanguage } from '../context/LanguageContext';

export default function PrivacyPolicyPage() {
  const { t } = useLanguage();
  return (
    <div className="civic-policy min-h-screen px-4 py-8 text-slate-800 sm:py-12">
      <div className="civic-panel civic-enter mx-auto max-w-3xl space-y-6 p-5 sm:p-8">
        <div className="border-b border-slate-200 pb-4 flex items-center justify-between flex-wrap gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-teal-600">
              FixMyCity
            </span>
            <h1 className="civic-page-heading mt-1">{t('help.privacy')}</h1>
            <p className="text-xs text-slate-500 mt-1">{t('privacy.effective')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
            <Link to="/support" className="text-teal-700 hover:underline">
              {t('landing.help')}
            </Link>
            <Link to="/login/staff" className="text-slate-600 hover:underline">
              {t('help.staff')}
            </Link>
            <LanguageSelect />
          </div>
        </div>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('privacy.collect')}</h2>
          <p>{t('privacy.intro')}</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>{t('privacy.account')}</li>
            <li>{t('privacy.report')}</li>
            <li>{t('privacy.location')}</li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('privacy.use')}</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>{t('privacy.send')}</li>
            <li>{t('privacy.map')}</li>
            <li>{t('privacy.code')}</li>
          </ul>
          <p>{t('privacy.ads')}</p>
          <p>{t('privacy.reporterVisibility')}</p>
          <p>{t('privacy.voiceVisibility')}</p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('privacy.permissions')}</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>{t('privacy.where')}</li>
            <li>{t('privacy.camera')}</li>
            <li>{t('privacy.microphone')}</li>
          </ul>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('privacy.delete')}</h2>
          <p>{t('privacy.deleteIntro')} {t('help.deleteEffect')}</p>
          <Link to="/support#account-deletion" className="font-bold text-teal-700 underline">{t('privacy.instructions')}</Link>
        </section>

        {supportEmail && <section className="space-y-2 text-sm leading-relaxed text-slate-600">
          <h2 className="text-base font-extrabold text-slate-900">{t('privacy.contact')}</h2>
          <p>
            {t('privacy.contactIntro')}{' '}
            <a href={`mailto:${supportEmail}`} className="text-teal-700 font-bold hover:underline">
              {supportEmail}
            </a>
            .
          </p>
        </section>}
      </div>
    </div>
  );
}
