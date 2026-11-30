import React, { useLayoutEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Home,
  PlusCircle,
  ClipboardList,
  Award,
  Bell,
  User,
  LogOut,
  PhoneCall,
  Waypoints,
  Map as MapIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import NotificationBell from '../components/NotificationBell';
import { demoMode } from '../services/config';

export default function CitizenLayout() {
  const { user, logout } = useAuth();
  const { t, lang, setLanguage, languages } = useLanguage();
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const navItems = [
    { to: '/app/feed', label: t('nav.feed'), icon: Home },
    { to: '/app/map', label: t('nav.map'), icon: MapIcon },
    { to: '/app/report', label: t('nav.report'), icon: PlusCircle },
    { to: '/app/my-reports', label: t('nav.myReports'), icon: ClipboardList },
    { to: '/app/rewards', label: t('nav.rewards'), icon: Award },
    { to: '/app/alerts', label: t('nav.alerts'), icon: Bell },
    { to: '/app/profile', label: t('nav.profile'), icon: User },
    { to: '/app/emergency', label: t('nav.emergency'), icon: PhoneCall },
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className={`atlas-workspace civic-workspace min-h-screen flex flex-col lg:pb-0 ${demoMode ? 'pb-[calc(9rem+env(safe-area-inset-bottom))]' : 'pb-[calc(4rem+env(safe-area-inset-bottom))]'}`}>
      <header className="civic-toolbar px-3 sm:px-6 min-h-16 flex items-center justify-between gap-2 sticky top-0 z-40">
        <Link to="/app/feed" className="civic-brand min-w-0">
          <span className="atlas-brand-mark"><Waypoints size={19} aria-hidden="true" /></span>
          <div className="min-w-0">
            <span className="block leading-tight">
              FixMyCity
            </span>
            <span className="atlas-muted hidden text-xs font-semibold tracking-normal sm:block">
              {t('nav.citizenPortal')}
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          <select aria-label={t('common.language')} value={lang} onChange={(event) => setLanguage(event.target.value)} className="h-10 px-1 text-sm font-semibold sm:px-2">
            {languages.map(({ code, short }) => <option key={code} value={code}>{short}</option>)}
          </select>
          <NotificationBell lightTheme />
          <button type="button" onClick={handleLogout} title={t('nav.signOut')} aria-label={t('nav.signOut')} className="civic-icon-button">
            <LogOut className="size-4" />
          </button>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-[1470px] flex-1">
        <aside className="atlas-citizen-rail civic-sidebar hidden w-56 shrink-0 border-r lg:block">
        <nav aria-label={t('citizenUI.navigation')} className="sticky top-16 space-y-1 p-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="civic-nav-item flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold"
              >
                {({ isActive }) => <>
                  {isActive && <motion.span aria-hidden="true" className="civic-nav-highlight" layoutId={reduced ? undefined : 'citizen-sidebar-active'} transition={{ duration: .18 }} />}
                  <Icon className="size-[17px] shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </>}
              </NavLink>
            );
          })}
          <div className="atlas-rail-context mt-4 rounded-xl p-2.5">
            <span className="atlas-avatar text-sm font-bold" aria-hidden="true">{user?.name?.[0]?.toUpperCase() || 'C'}</span>
            <span className="truncate text-sm font-bold" title={user?.name}>{user?.name}</span>
          </div>
        </nav>
        </aside>

      <main className="civic-citizen-content min-w-0 flex-1 px-3 sm:px-7 py-4 sm:py-7">
        <nav aria-label={t('citizenUI.more')} className="mb-3 flex flex-wrap gap-1.5 lg:hidden">
          {navItems.filter(({ to }) => ['/app/rewards', '/app/alerts', '/app/emergency'].includes(to)).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="civic-nav-item inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--civic-line)] bg-white px-2 text-xs font-semibold">
              <Icon size={14} aria-hidden="true" />{label}
            </NavLink>
          ))}
        </nav>
        <div key={pathname} className="civic-enter-opacity"><Outlet /></div>
      </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav aria-label={t('citizenUI.mobileNav')} className="civic-mobile-nav lg:hidden fixed bottom-0 inset-x-0 border-t z-40 grid grid-cols-5 h-[calc(4rem+env(safe-area-inset-bottom))] px-1 pb-[env(safe-area-inset-bottom)]">
        {[
          { to: '/app/feed', label: t('nav.feed'), icon: Home },
          { to: '/app/map', label: t('nav.map'), icon: MapIcon },
          { to: '/app/report', label: t('nav.report'), icon: PlusCircle },
          { to: '/app/my-reports', label: t('nav.myReports'), icon: ClipboardList },
          { to: '/app/profile', label: t('nav.profile'), icon: User },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  isActive ? 'text-blue-800' : 'text-slate-600'
                }`
              }
            >
              {({ isActive }) => <>
                {isActive && <motion.span aria-hidden="true" layoutId={reduced ? undefined : 'citizen-mobile-indicator'}
                  transition={{ duration: 0.18 }} className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-blue-700" />}
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span className="max-w-full px-0.5 text-center leading-tight">{item.label}</span>
              </>}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
