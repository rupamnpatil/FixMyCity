import { useEffect, useId, useState } from 'react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { residenceLabels } from '../i18n/residence';

export const emptyResidence = { address: '', wardId: null, emailAlerts: true };

export default function ResidenceFields({ value, onChange, disabled, onReady }) {
  const { lang, t } = useLanguage();
  const labels = residenceLabels[lang];
  const fieldId = useId();
  const addressField = `${fieldId}-address`;
  const wardField = `${fieldId}-ward`;
  const [wards, setWards] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    client.get('/public/wards', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.wards)) {
          setFailed(true);
          return;
        }
        setWards(data.wards);
        onReady?.(true);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt, onReady]);

  const inputClass = 'block w-full min-h-11 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm';
  return <fieldset disabled={disabled} className="space-y-3">
    <div className="space-y-1 text-sm font-semibold">
      <label className="block" htmlFor={addressField}>{labels.address}</label>
      <textarea className={inputClass} id={addressField} value={value.address} autoComplete="street-address" rows={2} maxLength={250} required
        onChange={(event) => onChange({ ...value, address: event.target.value })} />
    </div>
    <div className="space-y-1 text-sm font-semibold">
      <label className="block" htmlFor={wardField}>{labels.ward}</label>
      <select className={inputClass} id={wardField} value={value.wardId || ''} disabled={!wards}
        onChange={(event) => onChange({ ...value, wardId: event.target.value || null })}>
        <option value="">{labels.noWard}</option>
        {value.wardId && !wards?.some(({ _id }) => _id === value.wardId) &&
          <option value={value.wardId} disabled>{wards ? labels.missingWard : '…'}</option>}
        {wards?.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
      </select>
    </div>
    {failed && <p role="alert" className="text-sm text-rose-700">{onReady ? labels.signupHold : labels.wardError}{' '}
      <button type="button" className="underline" onClick={() => { setFailed(false); setAttempt((previous) => previous + 1); }}>{t('myReports.retry')}</button>
    </p>}
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" checked={Boolean(value.wardId && value.emailAlerts)} disabled={!value.wardId}
        onChange={(event) => onChange({ ...value, emailAlerts: event.target.checked })} />
      {labels.email}
    </label>
    <p className="text-sm text-slate-600">{labels.help}</p>
  </fieldset>;
}
