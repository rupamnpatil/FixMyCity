import { useEffect, useState } from 'react';
import client from '../api/client';
import ResidenceFields, { emptyResidence } from '../components/ResidenceFields';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { residenceLabels } from '../i18n/residence';

const endpoint = '/users/me/residence';

export default function ResidenceProfile() {
  const { lang, t } = useLanguage();
  const { showToast } = useToast();
  const labels = residenceLabels[lang];
  const [saved, setSaved] = useState(undefined);
  const [draft, setDraft] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    client.get(endpoint, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setSaved(data.residence); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  async function save(residence) {
    setSaving(true);
    try {
      const { data } = await client.put(endpoint, { residence });
      setSaved(data.residence);
      setDraft(null);
      showToast(residence ? labels.saved : labels.cleared, 'success');
    } catch {
      showToast(labels.error, 'error');
    } finally {
      setSaving(false);
    }
  }

  return <section id="residence" className="civic-panel space-y-3 p-5" aria-labelledby="residence-title">
    <h2 id="residence-title" className="font-bold">{labels.title}</h2>
    {failed ? <p role="alert" className="text-sm text-rose-700">{labels.loadError}{' '}
      <button type="button" className="underline" onClick={() => { setFailed(false); setAttempt((previous) => previous + 1); }}>{t('myReports.retry')}</button>
    </p> : saved === undefined ? <p role="status" className="text-sm">{labels.loading}</p> :
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(draft || saved); }}>
        <ResidenceFields value={draft || saved || emptyResidence} onChange={setDraft} disabled={saving} />
        <div className="flex flex-wrap gap-2">
          <button className="civic-button civic-button--primary" type="submit" disabled={!draft || saving}>
            {saving ? t('profileUI.saving') : labels.save}
          </button>
          {saved && <button className="civic-button civic-button--secondary" type="button" disabled={saving} onClick={() => void save(null)}>{labels.clear}</button>}
        </div>
      </form>}
  </section>;
}
