import { useEffect, useRef, useState } from 'react';
import { demoMode } from '../services/config';

export const turnstileSiteKey = demoMode ? '' : import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
type Widget = { render: (node: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
let dependency: Promise<Widget> | undefined;
function loadWidget() {
  const host = window as Window & { turnstile?: Widget };
  if (host.turnstile) return Promise.resolve(host.turnstile);
  if (!dependency) dependency = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => host.turnstile ? resolve(host.turnstile) : reject(new Error('Verification did not load.'));
    script.onerror = () => { script.remove(); reject(new Error('Verification did not load.')); };
    document.head.append(script);
  }).catch((error) => { dependency = undefined; throw error; });
  return dependency;
}

export default function Turnstile({ onToken }: { onToken: (token: string) => void }) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!turnstileSiteKey) return;
    let disposed = false;
    let clear: (() => void) | undefined;
    loadWidget().then((widget) => {
      if (!element.current || disposed) return;
      const id = widget.render(element.current, {
        sitekey: turnstileSiteKey, size: 'flexible', theme: 'light',
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': () => { onToken(''); setFailed(true); },
      });
      clear = () => widget.remove(id);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; clear?.(); };
  }, [onToken, attempt]);
  return turnstileSiteKey ? (
    <div>
      <div ref={element} />
      {failed && <p role="alert" className="text-sm text-red-800">Verification failed. <button type="button" className="underline" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Try again</button></p>}
    </div>
  ) : null;
}
