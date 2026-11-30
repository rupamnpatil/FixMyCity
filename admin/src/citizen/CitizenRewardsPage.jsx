import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Award, Trophy, ShieldCheck, RefreshCw } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import useSocket from '../hooks/useSocket';

const milestones = {
  first_reporter: ['reportCount', 1],
  reporter: ['reportCount', 5],
  civic_hero: ['reportCount', 20],
  community_voice: ['totalUpvotes', 10],
  trending: ['maxUpvotes', 20],
  verified: ['resolvedCount', 1],
};
const activity = [
  ['reports', 'reportCount'],
  ['resolved', 'resolvedCount'],
  ['votesGiven', 'votesGiven'],
  ['votesReceived', 'totalUpvotes'],
  ['photosAdded', 'photosAdded'],
];

export default function CitizenRewardsPage() {
  const [stats, setStats] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [rankingsError, setRankingsError] = useState(false);
  const [unlocked, setUnlocked] = useState([]);
  const dialog = useRef(null);
  const request = useRef(null);
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const accountId = user?.id || user?._id;
  const number = (count) => Number.isFinite(count) ? count.toLocaleString(locale) : '—';
  const badgeLabel = (badge) => milestones[badge.id] ? t(`rewards.${badge.id}`) : badge.label;

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    setRankingsError(false);
    const options = { signal: controller.signal };
    const [personal, rankings] = await Promise.allSettled([
      client.get('/users/me/stats', options).then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data?.stats) throw new Error('Missing reward stats');
        setStats(data);
        if (!accountId) return;
        try {
          const key = `fixmycity.badges.${accountId}`;
          const previous = sessionStorage.getItem(key);
          const earned = data.badges || [];
          if (previous) {
            const seen = new Set(JSON.parse(previous));
            const recent = (data.allBadges || []).filter((badge) => earned.includes(badge.id) && !seen.has(badge.id));
            if (recent.length) setUnlocked(recent);
          }
          sessionStorage.setItem(key, JSON.stringify(earned));
        } catch { /* Badge alerts are optional when storage is unavailable. */ }
      }),
      client.get('/users/leaderboard', options).then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.leaderboard)) throw new Error('Missing rankings');
        setLeaderboard(data.leaderboard);
      }),
    ]);
    if (controller.signal.aborted) return;
    setError(personal.status === 'rejected');
    setRankingsError(rankings.status === 'rejected');
    setLoading(false);
  }, [accountId]);

  useEffect(() => {
    void load();
    const refreshOnReturn = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      document.removeEventListener('visibilitychange', refreshOnReturn);
      request.current?.abort();
    };
  }, [load]);
  useSocket(load, load, load, undefined, undefined, undefined, load);
  useEffect(() => {
    if (unlocked.length && !dialog.current?.open) dialog.current?.showModal();
  }, [unlocked]);

  if (loading && !stats) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
        {t('rewards.loading')}
      </div>
    );
  }
  if (error && !stats) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{t('rewards.loadError')} <button type="button" onClick={load} className="font-bold underline">{t('myReports.retry')}</button></p>;

  return (
    <div className="space-y-5">
      <section className="space-y-4" aria-labelledby="rewards-title" aria-busy={loading}>
        <header className="flex flex-wrap items-start justify-between gap-3 px-1 py-1 sm:py-2">
          <div>
            <h1 id="rewards-title" className="civic-page-heading">{t('nav.rewards')}</h1>
            <p className="mt-1 text-lg font-semibold text-emerald-900">{t('rewards.points', { count: number(stats?.points) })}</p>
          </div>
          <button type="button" onClick={load} disabled={loading} className="civic-button civic-button--secondary min-h-11">
            <RefreshCw size={16} aria-hidden="true" className={loading ? 'motion-safe:animate-spin' : ''} />
            {t('rewards.refresh')}
          </button>
        </header>
        <dl className="civic-panel grid grid-cols-2 gap-x-3 gap-y-4 p-4 sm:grid-cols-3 lg:grid-cols-5">
          {activity.map(([key, metric]) => (
            <div key={key} className="flex min-w-0 flex-col-reverse gap-1 border-l border-[var(--civic-line)] pl-3">
              <dt className="atlas-muted text-xs font-semibold">{t(`rewards.${key}`)}</dt>
              <dd className="text-xl font-bold tabular-nums">{number(stats?.stats?.[metric])}</dd>
            </div>
          ))}
        </dl>
        <details className="px-1 text-sm">
          <summary className="w-fit cursor-pointer py-2 font-semibold text-emerald-900">{t('rewards.rules')}</summary>
          <div className="atlas-muted max-w-3xl space-y-1.5 pb-2 leading-relaxed">
            <p>{t('rewards.how')}</p>
            <p>{t('rewards.explain')}</p>
          </div>
        </details>
      </section>
      {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t('rewards.stale')}</p>}

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="civic-panel space-y-3 p-5">
          <h2 className="text-sm font-black text-[#0B1F3A] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#0F766E]" />
            <span>{t('rewards.badges')}</span>
          </h2>
          <div className="divide-y divide-[var(--civic-line)]">
            {(stats?.allBadges || []).map((b) => {
              const earned = (stats?.badges || []).includes(b.id);
              const [metric, goal] = milestones[b.id] || [];
              const progress = earned ? goal : Math.min(goal, stats?.stats?.[metric] || 0);
              return (
                <div
                  key={b.id}
                  className={`py-3 text-sm ${earned ? 'text-emerald-900' : 'text-slate-700'}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="font-semibold">{badgeLabel(b)}</p>
                    <p className="atlas-muted text-xs">{t(earned ? 'rewards.earned' : 'rewards.locked')}</p>
                  </div>
                  {goal && <div className="atlas-muted mt-1.5 flex items-center gap-2 text-xs"><progress className="h-1.5 min-w-0 flex-1 accent-emerald-600" aria-label={badgeLabel(b)} value={progress} max={goal} />{number(progress)}/{number(goal)}</div>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="civic-panel space-y-3 p-5">
          <h2 className="text-sm font-black text-[#0B1F3A] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>{t('rewards.rankings')}</span>
          </h2>
          {rankingsError && <p role="status" className="text-sm text-slate-700">{t('rewards.rankingsError')}</p>}
          {!rankingsError && !loading && !leaderboard.length && <p className="text-sm text-slate-600">{t('rewards.noRankings')}</p>}
          <div className="divide-y divide-slate-100">
            {leaderboard.map((u, idx) => (
              <div key={u._id} className="py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-[#0B1F3A] font-black flex items-center justify-center">
                    {number(idx + 1)}
                  </span>
                  <span className="font-bold text-slate-800 flex items-center gap-1">
                    {u.name}
                    {(u.isEmailVerified || u.isPhoneVerified) && (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                  </span>
                </div>
                <span className="font-black text-[#0F766E]">{t('rewards.pointsShort', { count: number(u.points) })}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <dialog ref={dialog} onClose={() => setUnlocked([])} className="fixed inset-0 m-auto max-w-[calc(100vw-2rem)] rounded-2xl border border-emerald-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/55">
        <Award className="size-9 text-emerald-700" aria-hidden="true" />
        <h2 className="mt-3 text-xl font-bold">{t('rewards.newBadge')}</h2>
        <ul className="mt-2 space-y-1">{unlocked.map((badge) => <li key={badge.id}>{badgeLabel(badge)}</li>)}</ul>
        <form method="dialog"><button className="mt-4 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white">{t('common.done')}</button></form>
      </dialog>
    </div>
  );
}
