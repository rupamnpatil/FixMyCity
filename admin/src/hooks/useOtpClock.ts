import { useEffect, useState } from 'react';

export function useOtpClock() {
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sentAt]);
  const elapsed = sentAt ? Math.floor((now - sentAt) / 1000) : 0;
  return {
    start() { const time = Date.now(); setNow(time); setSentAt(time); },
    issued: Boolean(sentAt),
    cooldown: sentAt ? Math.max(0, 45 - elapsed) : 0,
    expires: sentAt ? Math.max(0, 600 - elapsed) : 0,
  };
}
