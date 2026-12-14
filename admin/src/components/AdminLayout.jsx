import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { LayoutDashboard, Megaphone, Trophy, BarChart3, LogOut, ShieldCheck, Clock, Menu, X, Waypoints } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import useSocket from '../hooks/useSocket';
import NotificationBell from './NotificationBell';
import { demoMode } from '../services/config';

const NAV = [
  { to: '/admin', label: 'operations', icon: LayoutDashboard, end: true },
  { to: '/admin/analytics', label: 'analytics', icon: BarChart3 },
  { to: '/admin/announcements', label: 'alerts', icon: Megaphone },
  { to: '/admin/leaderboard', label: 'rankings', icon: Trophy },
  { to: '/admin/super', label: 'superAdmin', icon: ShieldCheck, superOnly: true },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { t, lang, locale, setLanguage, languages } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const reduced = useReducedMotion();
  const [time, setTime] = useState('');
  const [connected, setConnected] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggle = useRef(null);
  const main = useRef(null);
  const isWardOfficer = Boolean(user?.authorityId);
  const scope = isWardOfficer ? user.authorityId?.name || t('staff.ward') : t('staff.citywide');
  const visibleNav = NAV.filter((item) => !item.superOnly || (user?.role === 'admin' && !isWardOfficer));

  useEffect(() => setMenuOpen(false), [pathname]);

  const closeMobileMenu = (event) => {
    if (event.key !== 'Escape' || !menuOpen) return;
    event.stopPropagation();
    setMenuOpen(false);
    menuToggle.current?.focus();
  };

  useSocket(null, null, null, null, null, setConnected);
  useEffect(() => {
    const formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' });
    const update = () => setTime(formatter.format(new Date()));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [locale]);

  const links = (placement) => visibleNav.map(({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={to} end={end} onClick={(event) => {
      if (placement !== 'mobile' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      setMenuOpen(false);
      main.current?.focus();
    }}
      className="civic-nav-item flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold">
      {({ isActive }) => <>
        {isActive && <motion.span className="civic-nav-highlight" aria-hidden="true" layoutId={reduced ? undefined : `staff-nav-${placement}`} transition={{ duration: .18 }} />}
        <Icon size={17} aria-hidden="true" />
        <span>{t(`nav.${label}`)}</span>
      </>}
    </NavLink>
  ));

  return (
    <div className="atlas-workspace atlas-command civic-workspace h-dvh overflow-hidden">
      <a href="#staff-content" className="atlas-skip-link">{t('access.skip')}</a>
      <aside className="atlas-command-rail min-h-0 flex-col gap-6 px-3 py-4">
        <NavLink to="/admin" className="civic-brand px-1">
          <span className="atlas-brand-mark"><Waypoints size={19} aria-hidden="true" /></span>
          <span>FixMyCity<span className="atlas-muted block text-xs font-medium tracking-normal">{t('staff.dashboard')}</span></span>
        </NavLink>
        <nav aria-label={t('staff.navigation')} className="min-h-0 space-y-1 overflow-y-auto">{links('desktop')}</nav>
        <div className="atlas-rail-context mt-auto min-w-0 rounded-xl p-2.5" title={scope}>
          <span className="atlas-avatar text-sm font-bold" aria-hidden="true">{user?.name?.[0]?.toUpperCase() || 'A'}</span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold" title={user?.name}>{user?.name || t('staff.officer')}</p>
            <p className="atlas-muted truncate text-xs">{scope}</p>
          </div>
        </div>
      </aside>
      <header className="atlas-command-header civic-toolbar relative z-40 flex min-h-16 shrink-0 items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button ref={menuToggle} type="button" aria-label={t('staff.toggle')} aria-expanded={menuOpen} aria-controls="staff-mobile-nav"
            onClick={() => setMenuOpen((open) => !open)} onKeyDown={closeMobileMenu}
            className="civic-icon-button civic-staff-menu-toggle md:hidden">
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <NavLink to="/admin" className="civic-brand min-w-0 md:hidden">
            <span className="atlas-brand-mark hidden min-[370px]:grid"><Waypoints size={17} aria-hidden="true" /></span>
            <span className="block truncate">FixMyCity</span>
          </NavLink>
          <span className="atlas-muted hidden min-w-0 truncate text-sm font-semibold md:inline">{scope}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className={`hidden items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold sm:inline-flex ${connected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            <span className={`size-2 rounded-full ${connected ? 'bg-emerald-600' : 'bg-slate-400'}`} aria-hidden="true" />
            <span>{demoMode ? t('staff.demo') : connected ? t('staff.connected') : t('staff.disconnected')}</span>
          </div>
          <div className="hidden items-center gap-1.5 whitespace-nowrap font-mono text-xs font-semibold text-slate-600 lg:flex"><Clock size={14} aria-hidden="true" />{time} IST</div>
          <select aria-label={t('common.language')} value={lang} onChange={(event) => setLanguage(event.target.value)} className="h-10 px-1 text-sm font-semibold sm:px-2">
            {languages.map(({ code, short }) => <option key={code} value={code}>{short}</option>)}
          </select>
          <NotificationBell lightTheme />
          <button type="button" aria-label={t('nav.signOut')} title={t('nav.signOut')} className="civic-icon-button"
            onClick={() => { logout(); navigate('/login/staff'); }}><LogOut size={17} /></button>
        </div>
      </header>
      <nav id="staff-mobile-nav" aria-label={t('staff.navigation')} hidden={!menuOpen} onKeyDown={closeMobileMenu}
        className="atlas-command-mobile max-h-[38dvh] shrink-0 overflow-y-auto border-b border-[#dce4f2] bg-white p-2 md:hidden">
        <p className="px-3 py-1 text-sm text-slate-600">{scope}</p>
        {links('mobile')}
      </nav>
      <main id="staff-content" ref={main} tabIndex={-1} className="atlas-command-main flex min-h-0 flex-col overflow-hidden">
        {pathname.startsWith('/admin/super/') && !isWardOfficer && (
          <nav className="atlas-setup-nav" aria-label={t('nav.superAdmin')}>
            {[
              ['/admin/super', t('nav.superAdmin')],
              ['/admin/super/authorities', t('staff.teams')],
              ['/admin/super/users', t('staff.people')],
            ].map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}
          </nav>
        )}
        <div className="min-h-0 flex-1"><Outlet /></div>
      </main>
    </div>
  );
}
