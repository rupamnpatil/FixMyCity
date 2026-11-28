import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Award, Trophy, ShieldCheck } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import useSocket from '../hooks/useSocket';

const milestones = {
  first_reporter: ['reportCount', 1],
  reporter: ['reportCount', 5],
  civic_hero: ['reportCount', 20],
  community_voice: ['totalUpvotes', 10],
  trending: ['maxUpvotes', 20],
  verified: ['resolvedCount', 1],
};

export default function CitizenRewardsPage() {
  const [stats, setStats] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [unlocked, setUnlocked] = useState([]);
  const dialog = useRef(null);
  const { user } = useAuth();
  const accountId = user?.id || user?._id;

  const load = useCallback(() => {
    setError(false);
    Promise.all([client.get('/users/me/stats'), client.get('/users/leaderboard')])
      .then(([sRes, lRes]) => {
        setStats(sRes.data || null);
        setLeaderboard(lRes.data?.leaderboard || []);
        if (accountId) {
          const key = `fixmycity.badges.${accountId}`;
          const previous = sessionStorage.getItem(key);
          const earned = sRes.data.badges || [];
          if (previous) {
            const seen = new Set(JSON.parse(previous));
            const recent = (sRes.data.allBadges || []).filter((badge) => earned.includes(badge.id) && !seen.has(badge.id));
            if (recent.length) setUnlocked(recent);
          }
          sessionStorage.setItem(key, JSON.stringify(earned));
        }
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [accountId]);

  useEffect(() => { load(); }, [load]);
  useSocket(load, load, load, undefined, undefined, undefined, load);
  useEffect(() => {
    if (unlocked.length && !dialog.current?.open) dialog.current?.showModal();
  }, [unlocked]);

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
        Loading civic rewards...
      </div>
    );
  }
  if (error && !stats) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">Rewards could not load. <button type="button" onClick={load} className="font-bold underline">Try again</button></p>;

  return (
    <div className="space-y-5">
      <div className="civic-feature-banner flex flex-wrap items-center justify-between gap-4 p-6 sm:p-8">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
            Civic Impact Score
          </p>
          <h1 className="text-3xl font-black mt-1">{stats?.points || 0} Points</h1>
          <p className="text-xs text-slate-300 mt-1">
            +10 per verified submission · +5 per community upvote · +20 when resolved
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          {[
            { label: 'Reports', val: stats?.stats?.reportCount || 0 },
            { label: 'Resolved', val: stats?.stats?.resolvedCount || 0 },
            { label: 'Upvotes', val: stats?.stats?.totalUpvotes || 0 },
          ].map((k) => (
            <div key={k.label} className="bg-white/10 rounded-xl px-4 py-2.5">
              <p className="text-lg font-black text-amber-300">{k.val}</p>
              <p className="text-[10px] uppercase font-bold text-slate-200">{k.label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="civic-panel space-y-3 p-5">
          <h2 className="text-sm font-black text-[#0B1F3A] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#0F766E]" />
            <span>Earned &amp; Milestone Badges</span>
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {(stats?.allBadges || []).map((b) => {
              const earned = (stats?.badges || []).includes(b.id);
              const [metric, goal] = milestones[b.id] || [];
              const progress = earned ? goal : Math.min(goal, stats?.stats?.[metric] || 0);
              return (
                <div
                  key={b.id}
                  className={`p-3 rounded-xl border text-xs font-bold ${
                    earned
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  <p>{b.label}</p>
                  <p className="text-[10px] mt-1 font-semibold">
                    {earned ? 'Unlocked ✓' : 'Locked'}
                  </p>
                  {goal && <div className="mt-2 flex items-center gap-2 text-sm text-slate-700"><progress className="h-2 min-w-0 flex-1 accent-emerald-600" aria-label={b.label} value={progress} max={goal} />{progress}/{goal}</div>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="civic-panel space-y-3 p-5">
          <h2 className="text-sm font-black text-[#0B1F3A] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>Top City Contributors</span>
          </h2>
          <div className="divide-y divide-slate-100">
            {leaderboard.map((u, idx) => (
              <div key={u._id} className="py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-[#0B1F3A] font-black flex items-center justify-center">
                    {idx + 1}
                  </span>
                  <span className="font-bold text-slate-800 flex items-center gap-1">
                    {u.name}
                    {(u.isEmailVerified || u.isPhoneVerified) && (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                  </span>
                </div>
                <span className="font-black text-[#0F766E]">{u.points || 0} pts</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <dialog ref={dialog} onClose={() => setUnlocked([])} className="fixed inset-0 m-auto max-w-[calc(100vw-2rem)] rounded-2xl border border-emerald-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/55">
        <Award className="size-9 text-emerald-700" aria-hidden="true" />
        <h2 className="mt-3 text-xl font-bold">Badge unlocked</h2>
        <ul className="mt-2 space-y-1">{unlocked.map((badge) => <li key={badge.id}>{badge.label}</li>)}</ul>
        <form method="dialog"><button className="mt-4 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white">Done</button></form>
      </dialog>
    </div>
  );
}
