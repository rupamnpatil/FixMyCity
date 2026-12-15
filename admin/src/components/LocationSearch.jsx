import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, LoaderCircle, MapPin } from 'lucide-react';
import client from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import { demoMode } from '../services/config';
import SearchField from './SearchField';

const autocompleteAllowed = demoMode || import.meta.env.VITE_ADDRESS_AUTOCOMPLETE === 'true';

export default function LocationSearch({ label, placeholder, onSelect, inputRef, autocomplete = false, findLocal, compact = false }) {
  const { lang, t } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [searching, setSearching] = useState(false);
  const request = useRef(null);
  const timer = useRef(null);
  const resultList = useRef(null);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
  }, []);

  const search = useCallback(async (value, suggest = false) => {
    const q = value.trim();
    if (q.length < 2) {
      if (!suggest) setFeedback('locationSearch.short');
      return;
    }
    cancel();
    const local = suggest ? [] : findLocal?.(q);
    if (local?.length) {
      setSearching(false);
      setResults(local);
      setFeedback('');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    if (!suggest) {
      setResults([]);
      setFeedback('');
      setSearching(true);
    }
    try {
      const { data } = await client.get('/reports/search/locations', {
        params: { q, lang, ...(suggest ? { autocomplete: 'true' } : {}) },
        signal: controller.signal,
        timeout: 11000,
      });
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.results)) throw new Error('Missing places');
      setResults(data.results);
      setFeedback(data.results.length ? '' : 'locationSearch.empty');
    } catch (error) {
      if (!controller.signal.aborted && !(suggest && error.response?.status === 400)) {
        setFeedback('locationSearch.error');
      }
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }, [cancel, findLocal, lang]);

  useEffect(() => {
    if (autocomplete && autocompleteAllowed && query.trim().length >= 3) {
      timer.current = setTimeout(() => void search(query, true), 400);
    }
    return () => clearTimeout(timer.current);
  }, [autocomplete, query, search]);
  useEffect(() => cancel, [cancel]);

  const changeQuery = (value) => {
    cancel();
    setQuery(value);
    setResults([]);
    setFeedback('');
    setSearching(false);
  };

  const submit = () => {
    if (!searching) void search(query);
  };
  const actionLabel = t(searching ? 'locationSearch.searching' : 'locationSearch.find');

  return (
    <div className="min-w-0 space-y-2" aria-busy={searching} onKeyDown={(event) => {
      if (event.key === 'ArrowDown' && event.target.type === 'search' && results.length) {
        event.preventDefault();
        resultList.current?.querySelector('button')?.focus();
      }
      if (event.key === 'Escape') changeQuery('');
    }}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <SearchField label={label} placeholder={placeholder || t('locationSearch.placeholder')} value={query}
          onChange={changeQuery} onSubmit={submit} inputRef={inputRef} maxLength={150} />
        <button type="button" onClick={submit} disabled={searching} aria-label={compact ? actionLabel : undefined}
          title={compact ? actionLabel : undefined}
          className="civic-button civic-button--primary min-h-11 shrink-0 whitespace-nowrap disabled:opacity-60">
          {compact ? (searching ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />) : actionLabel}
        </button>
      </div>
      {feedback && <p role="status" className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{t(feedback)}</p>}
      {results.length > 0 && (
        <ul ref={resultList} aria-label={t('locationSearch.results')}
          className="max-h-64 divide-y divide-slate-200 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white">
          {results.map((result) => (
            <li key={result.id}>
              <button type="button" aria-label={result.label} onClick={() => {
                onSelect(result);
                changeQuery('');
              }} className="flex min-h-12 w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-start text-sm text-slate-800 hover:bg-emerald-50 focus-visible:bg-emerald-50">
                <MapPin size={17} aria-hidden="true" className="shrink-0 text-emerald-700" />
                <span className="min-w-0 flex-1 break-words">{result.label}</span>
                <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-slate-500" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
