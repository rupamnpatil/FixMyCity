import React, { useState, useEffect } from 'react';
import { Megaphone } from 'lucide-react';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { useLanguage } from '../context/LanguageContext';

export default function CitizenAlertsPage() {
  const { t, locale } = useLanguage();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    client
      .get('/announcements')
      .then((res) => setItems(res.data?.announcements || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useSocket(
    undefined,
    undefined,
    undefined,
    (ann) => setItems((prev) => [ann, ...prev.filter((a) => a._id !== ann._id)]),
    ({ id }) => setItems((prev) => prev.filter((a) => a._id !== id))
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
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          {t('citizenUI.alertsEmpty')}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((a) => (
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
              <p className="text-[10px] text-slate-400 mt-2">
                {t('citizenUI.posted', { date: new Date(a.createdAt).toLocaleString(locale) })}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
