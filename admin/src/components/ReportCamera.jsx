import { useEffect, useId, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { makeEvidenceJpeg } from '../utils/evidencePhoto';

export default function ReportCamera({ disabled, beforeCapture, onCapture }) {
  const { t } = useLanguage();
  const titleId = useId();
  const dialogRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const requestId = useRef(0);
  const [mode, setMode] = useState('idle');
  const [error, setError] = useState('');

  useEffect(() => () => {
    requestId.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  function closeCamera() {
    requestId.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    videoRef.current.srcObject = null;
    dialogRef.current.close();
    setMode('idle');
  }

  async function openCamera() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof dialogRef.current.showModal !== 'function') {
      setError('unavailable');
      return;
    }
    const currentRequest = ++requestId.current;
    setMode('opening');
    dialogRef.current.showModal();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
        audio: false,
      });
      if (currentRequest !== requestId.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (currentRequest === requestId.current) setMode('live');
    } catch (failure) {
      if (currentRequest !== requestId.current) return;
      closeCamera();
      setError(failure.name === 'NotAllowedError' ? 'denied' : 'unavailable');
    }
  }

  async function takePhoto() {
    const video = videoRef.current;
    if (mode !== 'live' || !video.videoWidth || !video.videoHeight) return;
    const currentRequest = requestId.current;
    setError('');
    setMode('capturing');
    try {
      const capture = await beforeCapture?.();
      if (currentRequest !== requestId.current) return;
      const photo = await makeEvidenceJpeg(video, video.videoWidth, video.videoHeight, 'evidence-photo.jpg');
      if (currentRequest !== requestId.current) return;
      if (!photo) throw new Error('Camera frame unavailable');
      closeCamera();
      onCapture(photo, photo.size, capture);
    } catch {
      if (currentRequest === requestId.current) {
        setError('captureFailed');
        setMode('live');
      }
    }
  }

  return (
    <>
      <button type="button" disabled={disabled} onClick={openCamera}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
        <Camera size={17} aria-hidden="true" /> {t('reportForm.takePhoto')}
      </button>
      {error && mode === 'idle' && <p role="alert" className="text-sm text-slate-700">{t(`camera.${error}`)}</p>}
      <dialog ref={dialogRef} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); closeCamera(); }}
        className="civic-panel fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto p-4 text-slate-800 backdrop:bg-slate-950/70 sm:p-5">
        <h2 id={titleId} className="mb-3 text-lg font-bold">{t('camera.title')}</h2>
        <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full rounded-xl bg-slate-950 object-contain" />
        {mode === 'opening' && <p role="status" className="mt-3 text-sm text-slate-600">{t('camera.opening')}</p>}
        {error === 'captureFailed' && <p role="alert" className="mt-3 text-sm text-red-700">{t('camera.captureFailed')}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={closeCamera} className="civic-button civic-button--secondary">{t('camera.close')}</button>
          <button type="button" disabled={mode !== 'live'} onClick={takePhoto} className="civic-button civic-button--primary disabled:opacity-50">
            <Camera size={17} aria-hidden="true" /> {t(mode === 'capturing' ? 'reportForm.preparingPhoto' : 'camera.capture')}
          </button>
        </div>
      </dialog>
    </>
  );
}
