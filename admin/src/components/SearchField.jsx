import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export default function SearchField({ label, placeholder = label, value, onChange, onSubmit, inputRef, maxLength = 100 }) {
  const { t } = useLanguage();
  const localInput = useRef(null);
  const input = inputRef ?? localInput;
  return (
    <div className="relative min-w-0">
      <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !onSubmit) return;
          event.preventDefault();
          onSubmit();
        }}
        className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white pl-10 pr-12 text-base text-slate-900 placeholder:text-slate-500 focus-visible:ring-2 focus-visible:ring-emerald-700 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" aria-label={t('common.clearSearch')} onClick={() => {
          onChange('');
          input.current?.focus();
        }}
          className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-xl text-slate-600 hover:bg-slate-100">
          <X size={17} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
