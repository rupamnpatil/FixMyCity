import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet, Link } from 'react-router-dom';
import { ChevronRight, Map, Users } from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import DashboardPage from './DashboardPage';
import AnnouncementsPage from './AnnouncementsPage';
import LeaderboardPage from './LeaderboardPage';
import AuthoritiesPage from './AuthoritiesPage';
import UsersPage from './UsersPage';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const AnalyticsPage = lazy(() => import('./AnalyticsPage'));

function SuperAdminAccess() {
  const { user } = useAuth();
  return user?.role === 'admin' && !user.authorityId ? <Outlet /> : <Navigate to="/admin" replace />;
}

function SuperAdminHome() {
  const { t } = useLanguage();
  return (
    <section className="h-full overflow-y-auto px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="atlas-workspace-intro">
          <div>
            <h1 className="civic-page-heading">{t('nav.superAdmin')}</h1>
            <p className="civic-subtitle mt-2 max-w-lg">{t('staff.superIntro')}</p>
          </div>
        </div>
        <ul className="civic-panel mt-5 max-w-3xl list-none divide-y divide-[var(--civic-line)] overflow-hidden">
          {[
            { to: 'authorities', title: t('staff.teams'), detail: t('staff.teamsIntro'), icon: Map },
            { to: 'users', title: t('staff.people'), detail: t('staff.peopleIntro'), icon: Users },
          ].map(({ to, title, detail, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="atlas-settings-card grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-4 transition-colors hover:bg-emerald-50/60 focus-visible:outline-offset-[-3px] sm:px-5">
                <Icon size={21} className="text-emerald-800" aria-hidden="true" />
                <div>
                  <h2 className="font-bold">{title}</h2>
                  <p className="atlas-muted mt-1 text-sm leading-relaxed">{detail}</p>
                </div>
                <ChevronRight size={18} className="atlas-settings-arrow atlas-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function AdminApp() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route element={<AdminLayout key={user?.id || user?._id} />}>
        <Route index element={<DashboardPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route element={<SuperAdminAccess />}>
          <Route path="super" element={<SuperAdminHome />} />
          <Route path="super/authorities" element={<AuthoritiesPage />} />
          <Route path="super/users" element={<UsersPage />} />
          <Route path="authorities" element={<Navigate to="/admin/super/authorities" replace />} />
          <Route path="users" element={<Navigate to="/admin/super/users" replace />} />
        </Route>
        <Route path="leaderboard" element={<LeaderboardPage />} />
        <Route path="analytics" element={<Suspense fallback={<p className="p-5">Loading analytics…</p>}><AnalyticsPage /></Suspense>} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
