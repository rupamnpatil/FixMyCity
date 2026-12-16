import { useState } from 'react';
import client from '../api/client';

export default function ReportVoiceEvidence({ reportId, evidenceId }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    setBusy(true);
    try {
      const response = await client.get(`/reports/${reportId}/voice${evidenceId ? `/${evidenceId}` : ''}`);
      setUrl(response.data.url);
    } catch {
      setError('Could not open this recording. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="min-w-0 space-y-2">
    {url ? <audio aria-label="Private voice evidence" controls autoPlay src={url} className="w-full max-w-xs"
      onError={() => { setUrl(''); setError('Playback failed. Open the recording again.'); }} />
      : <button type="button" onClick={load} disabled={busy} className="text-sm font-semibold text-teal-800 underline">
        {busy ? 'Opening recording…' : 'Play private voice evidence'}
      </button>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </div>;
}
