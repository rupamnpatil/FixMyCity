import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

const audioTypes = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export default function ReportVoiceRecorder({ disabled, beforeCapture, onCapture, onBusyChange }) {
  const active = useRef(null);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');

  useEffect(() => () => {
    const current = active.current;
    active.current = null;
    if (current?.recorder?.state === 'recording') current.recorder.stop();
    current?.stream?.getTracks().forEach((track) => track.stop());
    clearTimeout(current?.timer);
  }, []);

  const start = async () => {
    if (active.current) return;
    const type = window.MediaRecorder && audioTypes.find((mime) => MediaRecorder.isTypeSupported(mime));
    if (!type || !navigator.mediaDevices?.getUserMedia) {
      setError('Voice recording is unavailable in this browser.');
      return;
    }
    const current = {};
    active.current = current;
    setError('');
    setPhase('starting');
    onBusyChange(true);
    const finish = () => {
      clearTimeout(current.timer);
      current.stream?.getTracks().forEach((track) => track.stop());
      if (active.current !== current) return false;
      active.current = null;
      setPhase('idle');
      onBusyChange(false);
      return true;
    };
    try {
      const capture = await beforeCapture();
      if (active.current !== current) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      current.stream = stream;
      if (active.current !== current) { finish(); return; }
      const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 64000 });
      current.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = () => { if (finish()) setError('Voice recording failed. Try again.'); };
      recorder.onstop = () => {
        if (!finish()) return;
        const mime = type.split(';')[0];
        const file = new File(chunks, `report.${mime.split('/')[1]}`, { type: mime });
        if (file.size) onCapture(file, capture);
        else setError('No audio was captured. Try again.');
      };
      recorder.start();
      current.timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 45000);
      setPhase('recording');
    } catch (failure) {
      if (finish()) setError(failure.name === 'NotAllowedError' ? 'Allow microphone access to record a report.' : 'Could not start recording. Check microphone access and GPS.');
    }
  };

  return (
    <div className="space-y-1">
      <button type="button" disabled={phase === 'starting' || (disabled && phase !== 'recording')}
        onClick={phase === 'recording' ? () => {
          setPhase('starting');
          active.current?.recorder.stop();
        } : start}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 disabled:opacity-60">
        {phase === 'recording' ? <Square size={16} /> : <Mic size={16} />}
        {phase === 'recording' ? 'Stop recording' : phase === 'starting' ? 'Please wait…' : 'Record voice instead'}
      </button>
      {phase === 'recording' && <p role="status" className="text-sm text-slate-600">Recording · up to 45 seconds</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
