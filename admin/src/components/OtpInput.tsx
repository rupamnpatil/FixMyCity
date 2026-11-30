import { useId } from 'react';
import { useLanguage } from '../context/LanguageContext';

export function OtpInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const { t } = useLanguage();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-slate-700">{t('authUI.code')}</label>
      <div className="relative">
        <input id={id} type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} required value={value} onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
          className="peer absolute inset-0 size-full cursor-text opacity-0" />
        <div aria-hidden="true" className="pointer-events-none grid grid-cols-6 gap-2 rounded-xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-blue-700">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className="grid h-12 place-items-center rounded-lg border border-slate-300 bg-slate-50 font-mono text-xl font-bold">{value[index] || '·'}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function formatCountdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
