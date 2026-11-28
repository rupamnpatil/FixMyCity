import { startTransition, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const options = [
  { key: 'public', label: 'Public', path: '/' },
  { key: 'citizen', label: 'Verified Citizen', path: '/app/feed' },
  { key: 'officer', label: 'Ward Officer', path: '/admin' },
  { key: 'super', label: 'Super Admin', path: '/admin/super' },
] as const;

export default function DemoRoleSwitcher() {
  const { user, logout, persistSession } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  async function swap(option: (typeof options)[number]) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (option.key === 'public') {
        startTransition(() => {
          logout();
          navigate(option.path, { replace: true });
        });
      } else {
        const { signInDemoRole } = await import('../services/demo');
        const session = signInDemoRole(option.key);
        startTransition(() => {
          persistSession(session.token, session.user);
          navigate(option.path, { replace: true });
        });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to switch roles.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="atlas-demo-switcher fixed right-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[1000] max-w-[calc(100vw-1.5rem)] rounded-2xl border sm:right-auto sm:left-4 lg:bottom-4">
      <summary aria-label="Demo role switcher" className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 text-sm font-bold focus-visible:outline-2">
        <FlaskConical size={16} aria-hidden="true" /> Demo <span className="hidden sm:inline">· {user?.name || 'Public'}</span>
      </summary>
      <div className="max-w-72 space-y-2 border-t border-[var(--civic-line)] p-3">
        <p className="text-sm atlas-muted">Sample data stays in this browser session. Use invented account details and photos.</p>
        {options.map((option) => (
          <button key={option.key} type="button" disabled={busy} onClick={(event) => {
            const menu = event.currentTarget.closest('details');
            void swap(option).then(() => { if (menu) menu.open = false; });
          }} className="block min-h-10 w-full rounded-lg px-3 text-left text-sm font-semibold hover:bg-emerald-50 focus-visible:outline-2 disabled:opacity-50">{option.label}</button>
        ))}
        {user?.role === 'admin' && <button type="button" disabled={busy} onClick={async () => {
          setBusy(true);
          setError('');
          setMessage('');
          try {
            const { simulateIncomingReport } = await import('../services/demo');
            await simulateIncomingReport();
            setMessage('Sample report sent to the ward queue.');
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Could not simulate a report.');
          } finally {
            setBusy(false);
          }
        }} className="block min-h-10 w-full rounded-lg border border-[var(--civic-line)] px-3 text-left text-sm font-semibold hover:bg-emerald-50">
          Simulate incoming report
        </button>}
        {message && <p role="status" className="text-sm font-semibold text-emerald-800">{message}</p>}
        {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
      </div>
    </details>
  );
}
