import React, { useEffect, useState } from 'react';
import { Trophy, Award, Phone, CheckCircle2 } from 'lucide-react';
import client from '../api/client';
import SkeletonList from '../components/SkeletonList';
import { motion, useReducedMotion } from 'framer-motion';

const BADGE_LABELS = {
  first_reporter: 'First Reporter',
  reporter: 'Active Reporter',
  civic_hero: 'Civic Hero',
  community_voice: 'Community Voice',
  trending: 'Trending',
  verified: 'Verified Citizen',
};

const PODIUM_ORDER = [1, 0, 2];
const RANK_HEIGHTS = ['h-40', 'h-32', 'h-24'];
const RANK_ACCENTS = [
  'bg-amber-500 border-amber-400',
  'bg-slate-500 border-slate-400',
  'bg-amber-700 border-amber-600',
];

export default function LeaderboardPage() {
  const [leaders, setLeaders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const reduced = useReducedMotion();

  const load = async () => {
      setError(false);
      try {
        const res = await client.get('/users/leaderboard');
        setLeaders(res.data.leaderboard || []);
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
  };
  useEffect(() => { void load(); }, []);

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <h1 className="civic-page-heading">Citizen rankings</h1>
        {loading ? (
          <SkeletonList count={5} heightClass="h-16" />
        ) : error ? (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">Rankings could not load. <button type="button" className="font-bold underline" onClick={load}>Try again</button></p>
        ) : leaders.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center">
            <Trophy className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-700">No ranked citizens yet</p>
          </div>
        ) : (
          <>
            {/* Top 3 Podium */}
            {leaders.length >= 3 && (
              <div className="grid grid-cols-3 gap-4 pt-4 items-end">
                {PODIUM_ORDER.map((rank) => {
                  const u = leaders[rank];
                  if (!u) return <div key={rank} />;
                  const isFirst = rank === 0;
                  return (
                    <motion.div key={u._id} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0 : 0.19, delay: reduced ? 0 : rank * 0.07 }}
                      className="min-w-0 text-center flex flex-col items-center">
                      <div className="mb-3 flex flex-col items-center">
                        <div
                          className={`w-14 h-14 rounded-2xl flex items-center justify-center text-lg font-black border-2 ${
                            isFirst
                              ? 'bg-[#0B1F3A] text-amber-300 border-amber-400 ring-4 ring-amber-400/20'
                              : 'bg-white text-[#0B1F3A] border-slate-200'
                          }`}
                        >
                          {(u.name?.[0] || 'U').toUpperCase()}
                        </div>
                        <p className="max-w-full font-bold text-[#0B1F3A] mt-2 text-sm break-words">
                          {u.name}
                        </p>
                        <p className="text-[11px] font-extrabold text-[#0F766E] tabular-nums mt-0.5">
                          {u.points} pts
                        </p>
                      </div>
                      <div
                        className={`w-full ${RANK_ACCENTS[rank]} ${RANK_HEIGHTS[rank]} rounded-t-xl border-t-2 flex flex-col items-center justify-start pt-3 text-white shadow-sm`}
                      >
                        <Award className="w-5 h-5 mb-1" />
                        <span className="text-[10px] font-extrabold uppercase tracking-widest">
                          Rank #{rank + 1}
                        </span>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {/* Complete Standings List */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                <div className="flex items-center gap-4">
                  <span className="w-8 text-center">Rank</span>
                  <span>Citizen Details</span>
                </div>
                <span>Civic Karma</span>
              </div>

              {leaders.map((u, idx) => {
                const verified = Boolean(u.isEmailVerified || u.isPhoneVerified);
                return (
                  <div
                    key={u._id}
                    className={`flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50 ${
                      idx !== leaders.length - 1 ? 'border-b border-slate-100' : ''
                    }`}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span className="w-8 text-center font-mono font-bold text-xs text-slate-400 tabular-nums">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="w-9 h-9 rounded-lg bg-[#0B1F3A] text-amber-300 flex items-center justify-center font-black text-xs shrink-0">
                        {(u.name?.[0] || 'U').toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-[#0B1F3A] text-xs truncate">{u.name}</p>
                          {verified && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Verified
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                          {u.email && <span className="font-mono">{u.email}</span>}
                          {u.phone && (
                            <a
                              href={`tel:${u.phone}`}
                              className="inline-flex items-center gap-1 text-[#0F766E] hover:underline font-semibold"
                            >
                              <Phone className="w-3 h-3" /> {u.phone}
                            </a>
                          )}
                        </div>
                        {u.badges?.length > 0 && (
                          <div className="flex gap-1 mt-1.5 flex-wrap">
                            {u.badges.slice(0, 3).map((b) => (
                              <span
                                key={b}
                                className="text-[9px] bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded font-bold uppercase"
                              >
                                {BADGE_LABELS[b] || b}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-lg font-black text-[#0B1F3A] tabular-nums">{u.points}</p>
                      <p className="text-[10px] font-bold text-[#0F766E] uppercase">Points</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
