import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet, Link } from 'react-router-dom';
import { ChevronRight, Map, Network, Users } from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import DashboardPage from './DashboardPage';
import AnnouncementsPage from './AnnouncementsPage';
import LeaderboardPage from './LeaderboardPage';
import AuthoritiesPage from './AuthoritiesPage';
import UsersPage from './UsersPage';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { demoMode } from '../services/config';

const AnalyticsPage = lazy(() => import('./AnalyticsPage'));
const AreaStaffPage = lazy(() => import('./AreaStaffPage'));
const RepairEvidencePage = lazy(() => import('./RepairEvidencePage'));

function SuperAdminAccess() {
  const { user } = useAuth();
  return user?.role === 'admin' && !user.authorityId && !user.jurisdictionId ? <Outlet /> : <Navigate to="/admin" replace />;
}

function SuperAdminHome() {
  const { t } = useLanguage();
  return (
    <section className="admin-page">
      <div className="admin-page-inner">
        <header className="admin-page-heading">
          <div>
            <h1 className="civic-page-heading">{t('nav.superAdmin')}</h1>
            <p className="civic-subtitle mt-2 max-w-lg">{t('staff.superIntro')}</p>
          </div>
        </header>
        <ul className="admin-setup-cards">
          {[
            ...(!demoMode ? [{ to: '/admin/areas', title: t('areas.areaNav'), detail: t('areas.intro'), icon: Network }] : []),
            { to: 'authorities', title: t('staff.teams'), detail: t('staff.teamsIntro'), icon: Map },
            { to: 'users', title: t('staff.people'), detail: t('staff.peopleIntro'), icon: Users },
          ].map(({ to, title, detail, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="civic-panel atlas-settings-card admin-setup-card">
                <span className="atlas-tile-icon"><Icon size={21} aria-hidden="true" /></span>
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
  const { t } = useLanguage();
  const supervisor = user?.isAreaOfficial === true || (user?.role === 'admin' && !user.authorityId && !user.jurisdictionId);
  return (
    <Routes>
      <Route element={<AdminLayout key={user?.id || user?._id} />}>
        <Route index element={<DashboardPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        {!demoMode && supervisor && <Route path="areas" element={<Suspense fallback={<p className="p-5">Loading areas…</p>}><AreaStaffPage /></Suspense>} />}
        {!demoMode && supervisor && <Route path="repair-evidence" element={<Suspense fallback={<p role="status" className="p-5">{t('repairEvidence.loading')}</p>}><RepairEvidencePage /></Suspense>} />}
        {!demoMode && user?.isAreaOfficial && <Route path="wards" element={<AuthoritiesPage />} />}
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
