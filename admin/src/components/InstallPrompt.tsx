import { useEffect, useId, useState } from 'react';
import { ArrowUpRight, Download, Smartphone } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

const guides = {
  android: { label: 'Android', help: 'https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en-2' },
  iphone: { label: 'iPhone', help: 'https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27' },
} as const;

export default function InstallPrompt() {
  const { t } = useLanguage();
  const [device, setDevice] = useState<keyof typeof guides>('android');
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [prompting, setPrompting] = useState(false);
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  const headingId = useId();
  const stepsId = useId();

  useEffect(() => {
    const available = (event: Event) => { event.preventDefault(); setInstall(event as InstallEvent); };
    const onInstalled = () => { setInstalled(true); setInstall(null); };
    window.addEventListener('beforeinstallprompt', available);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', available);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = async () => {
    if (!install || prompting) return;
    setPrompting(true);
    try {
      await install.prompt();
      await install.userChoice;
    } catch {
      // The browser menu instructions remain available if its prompt closes or fails.
    } finally {
      setPrompting(false);
      setInstall(null);
    }
  };

  return (
    <section id="on-your-phone" tabIndex={-1} aria-labelledby={headingId} className="public-phone">
      <div className="public-container public-phone-inner">
        <div className="public-phone-intro">
          <span className="public-phone-icon"><Smartphone size={23} aria-hidden="true" /></span>
          <h2 id={headingId} className="public-section-title">{t('landing.install.title')}</h2>
          <p>{t('landing.install.description')}</p>
          {install && !installed && (
            <button type="button" className="civic-button civic-button--primary" disabled={prompting} onClick={promptInstall}>
              <Download size={17} aria-hidden="true" /> {t('landing.install.button')}
            </button>
          )}
          {installed && <p role="status" className="public-phone-installed">{t('landing.install.installed')}</p>}
        </div>
        <div className="public-phone-guide">
          <div role="group" aria-label={t('landing.install.device')} className="public-phone-devices">
            {(Object.keys(guides) as (keyof typeof guides)[]).map((key) => (
              <button key={key} type="button" aria-pressed={device === key} aria-controls={stepsId} onClick={() => setDevice(key)}>
                {guides[key].label}
              </button>
            ))}
          </div>
          <ol id={stepsId} className="public-phone-steps">
            {[1, 2, 3].map((step) => <li key={step}>{t(`landing.install.${device}.step${step}`)}</li>)}
          </ol>
          <a href={guides[device].help} target="_blank" rel="noreferrer" className="public-phone-help">
            {t(`landing.install.${device}.help`)} <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
