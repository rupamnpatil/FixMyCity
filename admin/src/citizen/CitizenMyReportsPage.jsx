import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ThumbsUp, MapPin } from 'lucide-react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { CATEGORY_EMOJI, STATUS_COLORS, STATUS_BG } from '../utils/civicConstants';

export default function CitizenMyReportsPage() {
  const { getCategoryLabel, getStatusLabel } = useLanguage();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');

  useEffect(() => {
    client
      .get('/reports/my')
      .then((res) => setReports(res.data?.reports || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    if (tab === 'open') return reports.filter((r) => !['resolved', 'rejected'].includes(r.status));
    if (tab === 'resolved') return reports.filter((r) => r.status === 'resolved');
    return reports;
  }, [reports, tab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="civic-page-heading">My Submitted Reports</h1>
          <p className="civic-subtitle mt-1">
            Track status updates, edit submitted tickets, or inspect repair proof.
          </p>
        </div>
        <Link
          to="/app/report"
          className="civic-button civic-button--primary"
        >
          <Plus className="w-4 h-4" />
          <span>Report Issue</span>
        </Link>
      </div>

      <div className="flex gap-2">
        {[
          { id: 'all', label: `All (${reports.length})` },
          {
            id: 'open',
            label: `Open (${reports.filter((r) => !['resolved', 'rejected'].includes(r.status)).length})`,
          },
          {
            id: 'resolved',
            label: `Resolved (${reports.filter((r) => r.status === 'resolved').length})`,
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
              tab === t.id
                ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          Loading your reports...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <p className="text-sm font-bold text-slate-700">No reports in this view yet.</p>
          <Link
            to="/app/map"
            className="inline-block px-4 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-extrabold"
          >
            Open Civic Map
          </Link>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {filtered.map((item) => {
            const count =
              typeof item.upvoteCount === 'number' ? item.upvoteCount : item.upvotes?.length || 0;
            return (
              <Link
                key={item._id}
                to={`/app/ticket/${item._id}`}
                className="civic-panel civic-panel--interactive flex gap-3.5 p-4"
              >
                <img
                  src={item.photoUrl}
                  alt={item.category}
                  className="w-24 h-24 rounded-xl object-cover bg-slate-100 shrink-0"
                />
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#0B1F3A]">
                        {CATEGORY_EMOJI[item.category]} {getCategoryLabel(item.category)}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-extrabold"
                        style={{
                          backgroundColor: STATUS_BG[item.status] || '#f1f5f9',
                          color: STATUS_COLORS[item.status] || '#475569',
                        }}
                      >
                        {getStatusLabel(item.status)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2 mt-1">{item.description}</p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2">
                    <span className="flex items-center gap-1 truncate max-w-[160px]">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {item.address || 'Pinned location'}
                    </span>
                    <span className="font-extrabold text-[#0F766E] flex items-center gap-1">
                      <ThumbsUp className="w-3 h-3" />
                      {count}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
