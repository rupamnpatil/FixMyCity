import { useEffect } from 'react';
import { activeAlerts } from '../utils/alertDates';

export default function useActiveAlerts(alerts, setAlerts) {
  useEffect(() => {
    const expiries = alerts.map(({ expiresAt }) => Date.parse(expiresAt)).filter(Number.isFinite);
    if (!expiries.length) return undefined;
    const prune = () => setAlerts((current) => {
      const next = activeAlerts(current);
      return next.length === current.length ? current : next;
    });
    const nextExpiry = Math.min(...expiries);
    let timer;
    const schedule = () => {
      const wait = nextExpiry - Date.now();
      if (wait <= 0) prune();
      else timer = setTimeout(schedule, Math.min(wait, 60_000));
    };
    timer = setTimeout(schedule, Math.max(0, Math.min(nextExpiry - Date.now(), 60_000)));
    document.addEventListener('visibilitychange', prune);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', prune);
    };
  }, [alerts, setAlerts]);

  return activeAlerts(alerts);
}
