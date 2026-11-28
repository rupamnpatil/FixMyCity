import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Camera, CheckCheck, ChevronRight, ClipboardList, Construction, Droplets, Landmark, Lightbulb, MapPin, ShieldCheck, Trash2, Users, Waypoints } from 'lucide-react';
import { motion, useReducedMotion, animate } from 'framer-motion';
import { useAuth, homeFor } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import client from '../api/client';
import { demoMode } from '../services/config';
import ReportPreview from '../components/ReportPreview';
import InstallPrompt from '../components/InstallPrompt';
import './landing.css';

const reportShortcuts = [
  { category: 'pothole', Icon: Construction },
  { category: 'streetlight', Icon: Lightbulb },
  { category: 'water', Icon: Droplets },
  { category: 'sanitation', Icon: Trash2 },
];

function Count({ value }) {
  const reduced = useReducedMotion();
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const animation = animate(0, value, { duration: 0.8, onUpdate: (next) => setCurrent(Math.round(next)) });
    return () => animation.stop();
  }, [value, reduced]);
  return (reduced ? value : current).toLocaleString('en-IN');
}

export default function LandingPage() {
  const { user, loading } = useAuth();
  const { lang, setLanguage, languages, t, getCategoryLabel } = useLanguage();
  const [stats, setStats] = useState(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const controller = new AbortController();
    const loadStats = () => client.get('/public/stats', { signal: controller.signal }).then(({ data }) => setStats(data)).catch(() => {});
    loadStats();
    const timer = setInterval(loadStats, 60000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);
  const staff = user && user.role !== 'citizen';
  const portalPath = user ? homeFor(user.role) : '/login';
  const reportPath = user?.role === 'citizen' ? '/app/report' : '/signup';

  return (
    <div className="atlas-public">
      <InstallPrompt />
      <header className="public-header">
        <nav aria-label="Main navigation" className="public-container public-navigation">
          <Link to="/" className="civic-brand">
            <span className="atlas-brand-mark"><Waypoints size={21} aria-hidden="true" /></span> FixMyCity
          </Link>
          <div className="public-nav-actions">
            <a href="#how-it-works" className="public-how-link">{t('landing.how')}</a>
            <select aria-label="Site language" value={lang} onChange={(event) => setLanguage(event.target.value)}>
              {languages.map((item) => <option value={item.code} key={item.code}>{item.label}</option>)}
            </select>
            <Link to={portalPath} className="civic-button civic-button--secondary">{t(user ? 'landing.dashboard' : 'landing.signin')}</Link>
          </div>
        </nav>
      </header>

      <main>
        <section className="public-hero">
          <div className="public-container public-hero-grid">
            <div className="public-intro civic-enter">
              <p className="public-kicker"><MapPin size={15} aria-hidden="true" />{t('landing.label')}</p>
              <h1>{t('landing.lead')} <em>{t('landing.accent')}</em></h1>
              <p className="public-description">{t('landing.description')}</p>
              <div className="public-actions">
                <Link to={!loading && staff ? portalPath : reportPath} state={{ action: 'report' }} className="civic-button civic-button--primary">
                  {staff ? <Building2 size={18} /> : <MapPin size={18} />} {t(staff ? 'landing.workspace' : 'landing.report')}
                </Link>
                {!staff && <Link to={user ? '/app/my-reports' : '/login'} state={{ action: 'track' }} className="public-track">
                  <ClipboardList size={16} aria-hidden="true" />{t('landing.track')}
                </Link>}
              </div>
            </div>
            <ReportPreview />
          </div>
        </section>

        {!staff && (
          <section className="public-report-shortcuts" aria-labelledby="public-report-shortcuts-heading">
            <div className="public-container public-report-shortcuts-inner">
              <h2 id="public-report-shortcuts-heading">{t('landing.reportShortcuts')}</h2>
              <ul>
                {reportShortcuts.map(({ category, Icon }) => (
                  <li key={category}>
                    <Link to={user?.role === 'citizen' ? homeFor('citizen', 'report', category) : '/signup?category=' + category}>
                      <span className="public-report-shortcut-icon"><Icon size={19} aria-hidden="true" /></span>
                      <span>{getCategoryLabel(category)}</span>
                      <ChevronRight size={16} className="public-report-shortcut-arrow" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {stats && (
          <section className="public-totals" aria-label={t(demoMode ? 'landing.demo' : 'landing.city')}>
            <div className="public-container public-totals-inner">
              <h2>{t(demoMode ? 'landing.demo' : 'landing.city')}</h2>
              <dl>{[
                [ClipboardList, 'reports', stats.reportCount],
                [CheckCheck, 'resolved', stats.resolvedCount],
                [Landmark, 'wards', stats.wardCount],
              ].map(([Icon, key, value]) => (
                <div key={key}>
                  <dt>{t('landing.' + key)}</dt>
                  <dd><Icon size={21} aria-hidden="true" /><Count value={value} /></dd>
                </div>
              ))}</dl>
            </div>
          </section>
        )}

        <section id="how-it-works" className="public-container public-guide">
          <h2 className="public-section-title">{t('landing.how')}</h2>
          <div className="public-guide-grid">
            {[[Camera, 'photo'], [MapPin, 'pin'], [ShieldCheck, 'repair']].map(([Icon, key], index) => (
              <motion.article key={key} initial={reduced ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }} transition={{ duration: .25, delay: reduced ? 0 : index * .06 }}>
                <span className="atlas-tile-icon"><Icon size={21} aria-hidden="true" /></span>
                <h3>{t('landing.' + key + 'Title')}</h3>
                <p>{t('landing.' + key + 'Body')}</p>
              </motion.article>
            ))}
          </div>
        </section>
        <div className="public-container public-portals">
          <article>
            <Users size={24} aria-hidden="true" />
            <h2>{t('landing.residents')}</h2><p>{t('landing.residentBody')}</p>
            <Link to={reportPath} state={{ action: 'report' }}>{t('landing.entry')}</Link>
          </article>
          <article>
            <Building2 size={24} aria-hidden="true" />
            <h2>{t('landing.staff')}</h2><p>{t('landing.staffBody')}</p>
            <Link to={staff ? portalPath : '/login/staff'}>{t('landing.staffLink')}</Link>
          </article>
        </div>
      </main>
      <footer className="public-footer"><div className="public-container">
        <Link to="/" className="civic-brand">FixMyCity</Link>
        <nav aria-label="Footer">
          <Link to="/privacy">{t('landing.privacy')}</Link>
          <Link to="/support">{t('landing.help')}</Link>
          <Link to={user ? portalPath : '/login/staff'}>{t(user ? 'landing.dashboard' : 'landing.staffLink')}</Link>
        </nav>
      </div></footer>
    </div>
  );
}
