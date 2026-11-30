import { useLanguage } from '../context/LanguageContext';

export default function LanguageSelect() {
  const { lang, setLanguage, languages, t } = useLanguage();
  return (
    <select aria-label={t('common.language')} value={lang} onChange={(event) => setLanguage(event.target.value)}
      className="min-h-10 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800">
      {languages.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
    </select>
  );
}
