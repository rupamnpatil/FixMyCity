import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet, Link } from 'react-router-dom';
import { ArrowUpRight, Map, Users } from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import DashboardPage from './DashboardPage';
import AnnouncementsPage from './AnnouncementsPage';
import LeaderboardPage from './LeaderboardPage';
import AuthoritiesPage from './AuthoritiesPage';
import UsersPage from './UsersPage';
import { useAuth } from '../context/AuthContext';

const AnalyticsPage = lazy(() => import('./AnalyticsPage'));

function SuperAdminAccess() {
  const { user } = useAuth();
  return user?.role === 'admin' && !user.authorityId ? <Outlet /> : <Navigate to="/admin" replace />;
}

function SuperAdminHome() {
  return (
    <section className="h-full overflow-y-auto px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="atlas-workspace-intro">
          <div>
            <h1 className="civic-page-heading">Super-admin workspace</h1>
            <p className="civic-subtitle mt-2 max-w-lg">Set up ward boundaries and manage which staff accounts can access each queue.</p>
          </div>
        </div>
        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          {[
            { to: 'authorities', title: 'Wards and authorities', detail: 'Manage the boundaries and departments used to route citizen reports.', icon: Map },
            { to: 'users', title: 'Users and officers', detail: 'Create staff accounts, assign officers to wards, and manage account access.', icon: Users },
          ].map(({ to, title, detail, icon: Icon }) => (
            <Link key={to} to={to} className="atlas-settings-card civic-panel civic-panel--interactive p-6">
              <div className="flex items-start justify-between gap-3">
                <span className="atlas-tile-icon"><Icon aria-hidden="true" /></span>
                <ArrowUpRight size={18} className="atlas-muted" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-xl font-bold">{title}</h2>
              <p className="mt-2 text-base leading-relaxed text-slate-600">{detail}</p>
            </Link>
          ))}
        </div>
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
