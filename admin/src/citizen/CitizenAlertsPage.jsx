import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Megaphone } from 'lucide-react';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { useLanguage } from '../context/LanguageContext';
import { residenceLabels } from '../i18n/residence';
import { formatAlertDate } from '../utils/alertDates';
import useActiveAlerts from '../hooks/useActiveAlerts';

export default function CitizenAlertsPage() {
  const { t, locale, lang } = useLanguage();
  const [items, setItems] = useState([]);
  const active = useActiveAlerts(items, setItems);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const request = useRef(null);

  const load = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoadFailed(false);
    client.get('/announcements', { signal: controller.signal })
      .then((res) => setItems(res.data?.announcements || []))
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  }, []);
  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  useSocket(
    undefined,
    undefined,
    undefined,
    load,
    load,
    (connected) => { if (connected) load(); }
  );

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div>
        <h1 className="civic-page-heading flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-[#0F766E]" />
          <span>{t('citizenUI.alertsTitle')}</span>
        </h1>
        <p className="civic-subtitle mt-1">
          {t('citizenUI.alertsIntro')}
        </p>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          {t('citizenUI.alertsLoading')}
        </div>
      ) : loadFailed ? (
        <p role="alert" className="civic-panel p-4 text-sm text-rose-800">{residenceLabels[lang].alertLoadError}{' '}
          <button type="button" className="font-bold underline" onClick={load}>{t('myReports.retry')}</button></p>
      ) : active.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          {t('citizenUI.alertsEmpty')}
        </div>
      ) : (
        <div className="space-y-3">
          {active.map((a) => {
            const postedDate = formatAlertDate(a.createdAt, locale);
            return (
            <div
              key={a._id}
              className={`civic-panel border-l-4 p-4 ${
                a.priority === 'urgent' ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-[#0B1F3A]">{a.title}</h2>
                {a.priority === 'urgent' && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold uppercase">
                    {t('common.urgent')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-700 mt-2 leading-relaxed">{a.body}</p>
              {postedDate && <time dateTime={a.createdAt} className="mt-2 block text-[10px] text-slate-500">
                {t('citizenUI.posted', { date: postedDate + ' IST' })}
              </time>}
            </div>
          ); })}
        </div>
      )}
    </div>
  );
}
