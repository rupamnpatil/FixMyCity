import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

type InstallEvent = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export default function InstallPrompt() {
  const [install, setInstall] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const available = (event: Event) => { event.preventDefault(); setInstall(event as InstallEvent); };
    const installed = () => setInstall(null);
    window.addEventListener('beforeinstallprompt', available);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', available);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);
  if (!install) return null;
  return (
    <aside className="fixed bottom-4 left-4 z-[900] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-blue-200 bg-white p-3 shadow-lg">
      <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-bold text-white hover:bg-blue-800"
        onClick={() => { void install.prompt().then(() => install.userChoice).catch(() => null).finally(() => setInstall(null)); }}><Download size={16} /> Install FixMyCity</button>
      <button type="button" aria-label="Dismiss install prompt" onClick={() => setInstall(null)} className="p-2 text-slate-600"><X size={18} /></button>
    </aside>
  );
}
