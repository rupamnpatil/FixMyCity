import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ChartNoAxesCombined, Clock3, Flag, Gauge, RefreshCw, ThumbsUp } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import client from '../api/client';
import SkeletonList from '../components/SkeletonList';
import { CATEGORIES, STATUSES, STATUS_COLORS } from '../utils/categories';
import { useLanguage } from '../context/LanguageContext';
import useSocket from '../hooks/useSocket';

function ChartPanel({ title, children, data, emptyMessage = 'No reports in this view.' }) {
  return (
    <section className="civic-panel min-w-0 p-4 sm:p-5">
      <h2 className="text-lg font-bold text-slate-950">{title}</h2>
      {data.some(({ count }) => count > 0) ? <>
        <div className="mt-4 h-64" aria-hidden="true">{children}</div>
        <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold text-blue-800">View chart data</summary>
          <dl className="mt-2 divide-y divide-slate-200">{data.map(({ label, count }) => (
            <div key={label} className="flex justify-between gap-4 py-1"><dt>{label}</dt><dd className="font-mono">{count}</dd></div>
          ))}</dl>
        </details>
      </> : <p className="py-16 text-center text-slate-600">{data.length ? emptyMessage : 'Chart data unavailable.'}</p>}
    </section>
  );
}

function formatDuration(hours) {
  const minutes = Math.round(Number(hours) * 60);
  const days = Math.floor(minutes / 1440);
  const remainingHours = Math.floor((minutes % 1440) / 60);
  const remainingMinutes = minutes % 60;
  return [days && `${days} d`, remainingHours && `${remainingHours} h`, remainingMinutes && `${remainingMinutes} min`]
    .filter(Boolean).join(' ') || (Number(hours) > 0 ? '< 1 min' : '0 min');
}

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState(null);
  const [refreshing, setRefreshing] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const request = useRef(null);
  const { t, getCategoryLabel, getStatusLabel } = useLanguage();
  const reduced = useReducedMotion();
  const load = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(true);
    setLoadFailed(false);
    try {
      const res = await client.get('/reports/analytics', { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!res.data?.analytics) throw new Error('Missing analytics data');
      setAnalytics(res.data.analytics);
      setUpdatedAt(new Date());
    } catch {
      if (!controller.signal.aborted) setLoadFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRefreshing(false);
      }
    }
  }, []);
  useEffect(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);
  useSocket(load, load, load, undefined, undefined, undefined, load);

  const categories = analytics?.byCategory ? CATEGORIES.map(({ id }) => ({ label: getCategoryLabel(id), count: analytics.byCategory[id] ?? 0 })) : [];
  const lifecycle = analytics?.byStatus ? STATUSES.map((id) => ({ label: getStatusLabel(id), count: analytics.byStatus[id] ?? 0, color: STATUS_COLORS[id] })) : [];
  const priority = analytics?.byPriority ? ['high', 'medium', 'low'].map((id, index) => ({ label: id[0].toUpperCase() + id.slice(1), count: analytics.byPriority[id] ?? 0, color: ['#dc2626', '#d97706', '#1d4ed8'][index] })) : [];
  const week = (analytics?.last7 || []).map(({ date, day, count }) => ({ label: day || date, count }));
  const timingCount = analytics?.timedResolutionCount;
  const hasTiming = timingCount > 0 && analytics.avgHours != null && Number.isFinite(Number(analytics.avgHours));
  const metrics = analytics ? [
    ['Total reports', analytics.totalReports, ChartNoAxesCombined],
    ['Resolution rate', analytics.totalReports > 0 && Number.isFinite(analytics.resolutionRate)
      ? (analytics.resolutionRate / 100).toLocaleString('en-IN', { style: 'percent', maximumFractionDigits: 2 }) : null, Gauge,
    analytics.byStatus && analytics.totalReports > 0 ? `${analytics.byStatus.resolved ?? 0} of ${analytics.totalReports} marked resolved` : undefined],
    ['Average resolution time', hasTiming ? formatDuration(analytics.avgHours) : null, Clock3,
    hasTiming ? `From submission to resolution · ${timingCount} ${timingCount === 1 ? 'report' : 'reports'} with recorded dates`
      : 'No recorded resolution timing available.'],
    ['Total upvotes', analytics.totalUpvotes, ThumbsUp],
    ['Flagged reports', analytics.flaggedCount, Flag],
  ] : [];
  return (
    <main className="h-full overflow-y-auto bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="civic-page-heading">{t('nav.analytics')}</h1>
            {updatedAt && <p className="mt-1 text-sm text-slate-600">Last updated at <time dateTime={updatedAt.toISOString()}>{updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST</time></p>}
          </div>
          <button type="button" onClick={load} disabled={refreshing} className="civic-button civic-button--secondary shrink-0 disabled:opacity-60">
            <RefreshCw size={17} className={refreshing ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
            {refreshing ? 'Refreshing…' : loadFailed ? 'Try again' : 'Refresh analytics'}
          </button>
        </header>
        {loadFailed && (
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            {analytics ? 'Refresh failed. Showing the last stats loaded on this page.' : 'Couldn’t load GIS analytics. Try again in a moment.'}
          </p>
        )}
        {!analytics && refreshing && <div aria-hidden="true"><SkeletonList count={4} heightClass="h-24" /></div>}
        {analytics && <>
          <h2 className="text-sm font-semibold text-slate-700">All-time report totals</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {metrics.map(([label, value, Icon, detail]) => (
              <div key={label} className="civic-panel p-4">
                <Icon size={19} className="text-blue-700" aria-hidden="true" />
                <p className="mt-3 font-mono text-2xl font-bold">{value ?? '—'}</p>
                <p className="text-sm text-slate-600">{label}</p>
                {detail && <p className="mt-1 text-xs text-slate-600">{detail}</p>}
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartPanel title="Reports received in the last 7 days (IST)" data={week} emptyMessage="No reports were submitted in the last 7 days.">
              <ResponsiveContainer>
                <AreaChart data={week}>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="label" minTickGap={10} tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} width={32} />
                  <Tooltip />
                  <Area type="monotone" dataKey="count" name="Reports" stroke="#176853" fill="#c0decf" isAnimationActive={!reduced} />
                </AreaChart>
              </ResponsiveContainer>
            </ChartPanel>
            <ChartPanel title="Reports by category" data={categories}>
              <ResponsiveContainer>
                <BarChart data={categories.filter(({ count }) => count > 0)} layout="vertical">
                  <CartesianGrid strokeDasharray="4 4" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} />
                  <YAxis type="category" dataKey="label" width={105} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Reports" fill="#267861" radius={[0, 6, 6, 0]} isAnimationActive={!reduced} />
                </BarChart>
              </ResponsiveContainer>
            </ChartPanel>
            {[['Lifecycle status', lifecycle], ['Priority split', priority]].map(([title, rows]) => (
              <ChartPanel key={title} title={title} data={rows}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={rows.filter(({ count }) => count > 0)} dataKey="count" nameKey="label" innerRadius="54%" outerRadius="82%" isAnimationActive={!reduced}>
                      {rows.filter(({ count }) => count > 0).map(({ label, color }) => <Cell key={label} fill={color || '#475569'} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </ChartPanel>
            ))}
          </div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold">Ward performance</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(analytics.wardBreakdown || []).map((ward) => {
                const rate = ward.total ? ward.resolved / ward.total : null;
                return <article key={ward.id || ward.name} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="font-bold">{ward.name}</h3>
                  {ward.department && <p className="text-sm text-slate-600">{ward.department}</p>}
                  {rate === null ? <p className="text-sm text-slate-700">No reports</p> : <>
                    <progress aria-label={`${ward.name} resolution rate`} value={rate} max={1} className="block h-2 w-full accent-emerald-600" />
                    <p className="text-sm text-slate-700">{ward.resolved} of {ward.total} marked resolved</p>
                  </>}
                </article>;
              })}
            </div>
            {!analytics.wardBreakdown?.length && <p className="text-slate-600">There are no ward statistics in this view.</p>}
          </section>
        </>}
      </div>
    </main>
  );
}
