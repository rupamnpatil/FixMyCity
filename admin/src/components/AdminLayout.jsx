import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { LayoutDashboard, Megaphone, Trophy, BarChart3, LogOut, ShieldCheck, Clock, Menu, X, Waypoints, MapPin, Users, ClipboardCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import useSocket from '../hooks/useSocket';
import NotificationBell from './NotificationBell';
import { demoMode } from '../services/config';

const operationsLink = { to: '/admin', label: 'nav.operations', icon: LayoutDashboard, end: true };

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
  const delegated = Boolean(user?.jurisdictionId);
  const supervisor = user?.isAreaOfficial === true || (!isWardOfficer && !delegated && user?.role === 'admin');
  const scope = user?.jurisdiction?.name || (delegated ? t('areas.assigned') : isWardOfficer ? user.authorityId?.name || t('staff.ward') : t('staff.citywide'));
  const reports = [
    operationsLink,
    { to: '/admin/analytics', label: 'nav.analytics', icon: BarChart3 },
    ...(!demoMode && supervisor ? [{ to: '/admin/repair-evidence', label: 'repairEvidence.title', icon: ClipboardCheck }] : []),
  ];
  const community = [
    { to: '/admin/announcements', label: 'nav.alerts', icon: Megaphone },
    ...(!delegated ? [{ to: '/admin/leaderboard', label: 'nav.rankings', icon: Trophy }] : []),
  ];
  const administration = [];
  if (!demoMode && supervisor) administration.push({ to: '/admin/areas', label: 'areas.areaNav', icon: Users });
  if (!demoMode && user?.isAreaOfficial) administration.push({ to: '/admin/wards', label: 'areas.wardNav', icon: MapPin });
  if (!isWardOfficer && !delegated) administration.push({ to: '/admin/super', label: 'nav.superAdmin', icon: ShieldCheck });
  const navGroups = [
    { name: 'staff.navReports', items: reports },
    { name: 'staff.navCommunity', items: community },
    { name: 'staff.navAdministration', items: administration },
  ];
  const current = [...reports, ...community, ...administration].find(({ to, end }) => pathname === to || (!end && pathname.startsWith(`${to}/`)));
  const currentLabel = t((current || operationsLink).label);

  useEffect(() => setMenuOpen(false), [pathname]);

  const closeMobileMenu = (event) => {
    if (event.key !== 'Escape' || !menuOpen) return;
    event.stopPropagation();
    setMenuOpen(false);
    menuToggle.current?.focus();
  };

  useSocket(null, null, null, null, null, setConnected);
  useEffect(() => {
    const formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    const update = () => setTime(formatter.format(new Date()));
    update();
    const timer = setInterval(update, 15000);
    return () => clearInterval(timer);
  }, [locale]);

  const links = (placement) => navGroups.filter(({ items }) => items.length).map(({ name, items }) => (
    <div key={name} className="admin-nav-group">
      <p className="admin-nav-label">{t(name)}</p>
      <ul className="space-y-1">
        {items.map(({ to, label, icon: Icon, end }) => <li key={to}>
          <NavLink to={to} end={end} onClick={(event) => {
            if (placement !== 'mobile' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            setMenuOpen(false);
            main.current?.focus();
          }} className="civic-nav-item flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold">
            {({ isActive }) => <>
              {isActive && <motion.span className="civic-nav-highlight" aria-hidden="true" layoutId={reduced ? undefined : `staff-nav-${placement}`} transition={{ duration: .18 }} />}
              <Icon size={17} className="shrink-0" aria-hidden="true" />
              <span>{t(label)}</span>
            </>}
          </NavLink>
        </li>)}
      </ul>
    </div>
  ));

  return (
    <div className="atlas-workspace atlas-command civic-workspace h-dvh overflow-hidden">
      <a href="#staff-content" className="atlas-skip-link">{t('access.skip')}</a>
      <aside className="atlas-command-rail min-h-0 flex-col gap-5 px-3 py-4">
        <NavLink to="/admin" className="civic-brand px-1">
          <span className="atlas-brand-mark"><Waypoints size={19} aria-hidden="true" /></span>
          <span>FixMyCity<span className="atlas-muted block text-xs font-medium tracking-normal">{t('staff.dashboard')}</span></span>
        </NavLink>
        <nav aria-label={t('staff.navigation')} className="min-h-0 space-y-4 overflow-y-auto px-1">{links('desktop')}</nav>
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
            <span className="min-w-0"><span className="block truncate">FixMyCity</span><span className="atlas-muted block truncate text-[11px] font-medium tracking-normal">{currentLabel}</span></span>
          </NavLink>
          <span className="admin-header-scope hidden min-w-0 items-center gap-2 text-sm font-semibold md:inline-flex"><MapPin size={16} aria-hidden="true" className="shrink-0" /><span className="truncate" title={scope}>{scope}</span></span>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {!delegated && <div className={`hidden items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold sm:inline-flex ${connected ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            <span className={`size-2 rounded-full ${connected ? 'bg-emerald-600' : 'bg-slate-400'}`} aria-hidden="true" />
            <span>{demoMode ? t('staff.demo') : connected ? t('staff.connected') : t('staff.disconnected')}</span>
          </div>}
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
        className="atlas-command-mobile max-h-[65dvh] shrink-0 space-y-3 overflow-y-auto border-b bg-white p-3 md:hidden">
        <p className="admin-header-scope flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold"><MapPin size={16} className="shrink-0" aria-hidden="true" />{scope}</p>
        {links('mobile')}
      </nav>
      <main id="staff-content" ref={main} tabIndex={-1} className="atlas-command-main flex min-h-0 flex-col overflow-hidden">
        {pathname.startsWith('/admin/super/') && !isWardOfficer && !delegated && (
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
