import { useEffect, useRef, useState } from 'react';
import { GeoJSON, MapContainer, TileLayer } from 'react-leaflet';
import { geoJSON } from 'leaflet';
import { X } from 'lucide-react';
import client from '../api/client';
import SearchField from '../components/SearchField';
import { useLanguage } from '../context/LanguageContext';

export default function CityCoverageDialog({ area, hierarchy, mode, onClose, onSaved }) {
  const { t } = useLanguage();
  const selectingLocation = mode === 'location';
  const selectingCatalog = mode === 'catalog';
  const searchPath = selectingCatalog ? `/jurisdictions/${area._id}/catalog-boundaries`
    : selectingLocation ? '/jurisdictions/city-locations' : '/jurisdictions/city-boundaries';
  const existingLabel = selectingLocation ? area.locationLabel : area.coverageLabel;
  const dialog = useRef(null);
  const request = useRef(null);
  const [query, setQuery] = useState(area.name);
  const [results, setResults] = useState(null);
  const [boundary, setBoundary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => {
      request.current?.abort();
      element.close();
    };
  }, []);

  const load = async (path, params, onResult) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const { data } = await client.get(path, { params, signal: controller.signal });
      if (!controller.signal.aborted) onResult(data);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.response?.data?.message || t('areas.coverageError'));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const search = () => {
    if (busy || saving || (!selectingCatalog && query.trim().length < 2)) return;
    setBoundary(null);
    setResults(null);
    setReviewed(false);
    void load(searchPath, { q: query.trim() }, (data) => setResults(data.results));
  };

  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBoundary(null);
    setError('');
    setBusy(true);
    try {
      if (file.size > 750_000) throw new Error();
      const data = JSON.parse(await file.text());
      const feature = data?.type === 'FeatureCollection' && data.features?.length === 1 ? data.features[0] : data;
      const geometry = feature?.type === 'Feature' ? feature.geometry : feature;
      const outline = geometry && { type: geometry.type, coordinates: geometry.coordinates };
      if (!outline || !['Polygon', 'MultiPolygon'].includes(outline.type) || !geoJSON(outline).getBounds().isValid()) throw new Error();
      setResults(null);
      setBoundary({ label: area.name, geometry: outline, imported: true });
    } catch {
      setError(t('areas.coverageFileError'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!boundary || saving || busy || (selectingCatalog && !reviewed)) return;
    setSaving(true);
    setError('');
    try {
      const target = selectingCatalog ? `${searchPath}/${boundary.id}` : `/jurisdictions/${area._id}/city-${selectingLocation ? 'location' : 'coverage'}`;
      const payload = selectingCatalog ? { release: boundary.release, reviewed, currentCoverageRef: area.coverageRef || null }
        : boundary.imported ? { geometry: boundary.geometry } : { reference: boundary.id };
      const { data } = await client.patch(target, payload);
      onSaved(data.area);
    } catch (err) {
      setError(err.response?.data?.message || t('areas.coverageError'));
    } finally {
      setSaving(false);
    }
  };

  return <dialog ref={dialog} className="admin-dialog" aria-labelledby="city-coverage-heading" onCancel={(event) => {
    event.preventDefault();
    if (!saving) onClose();
  }}>
    <header className="admin-dialog-heading">
      <div className="min-w-0">
        <h2 id="city-coverage-heading" className="text-lg font-bold">{t(selectingCatalog ? 'areas.boundaryCatalog' : selectingLocation ? 'areas.cityLocation' : 'areas.cityCoverage')}</h2>
        <p className="atlas-muted break-words text-sm">{hierarchy}</p>
      </div>
      <button type="button" disabled={saving} className="civic-icon-button" aria-label={t('common.close')} onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="admin-dialog-body space-y-3">
      {existingLabel && <p className="atlas-muted break-words text-sm">{existingLabel}</p>}
      <p className="text-sm">{t(selectingCatalog ? 'areas.boundaryCatalogHint' : selectingLocation ? 'areas.cityLocationHint' : 'areas.cityCoverageHint')}</p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <SearchField label={t('areas.findCity')} value={query} onChange={setQuery} onSubmit={search} />
        <button type="button" disabled={busy || saving || (!selectingCatalog && query.trim().length < 2)} className="civic-button civic-button--secondary" onClick={search}>{t('locationSearch.find')}</button>
      </div>
      {!selectingLocation && !selectingCatalog && <label className="block text-sm font-semibold">
        {t('areas.importCoverage')}
        <input type="file" accept=".geojson,.json,application/geo+json,application/json" disabled={busy || saving}
          className="atlas-ward-input mt-1 block file:mr-3 file:font-semibold" onChange={importFile} />
      </label>}
      {error && <p role="alert" className="break-words text-sm text-rose-800">{error}</p>}
      {busy && <p role="status" className="atlas-muted text-sm">{t('common.loading')}</p>}
      {results?.length === 0 && <p role="status" className="atlas-muted text-sm">{t(selectingCatalog ? 'areas.noCatalogBoundary' : selectingLocation ? 'areas.noCityLocation' : 'areas.noCityBoundary')}</p>}
      {results?.length > 0 && <ul aria-label={t('locationSearch.results')} className="max-h-32 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
        {results.map(({ id, label }) => <li key={id}>
          <button type="button" disabled={busy || saving} aria-pressed={boundary?.id === id}
            className="w-full cursor-pointer break-words px-3 py-2 text-start text-sm hover:bg-emerald-50 aria-pressed:bg-emerald-50"
            onClick={() => {
              if (selectingLocation) {
                setBoundary({ id, label });
                setError('');
                return;
              }
              setBoundary(null);
              setReviewed(false);
              void load(`${searchPath}/${id}`, undefined, (data) => setBoundary(data.boundary));
            }}>{label}</button>
        </li>)}
      </ul>}
      {selectingLocation && results?.length > 0 && <p className="atlas-muted text-xs">© OpenStreetMap contributors</p>}
      {boundary?.geometry && <figure className="overflow-hidden rounded-lg border border-slate-200">
        <MapContainer key={boundary.id} className="h-52 w-full" bounds={geoJSON(boundary.geometry).getBounds()}
          boundsOptions={{ padding: [15, 15], maxZoom: 15 }} scrollWheelZoom={false}>
          <TileLayer url={import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
            attribution={import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors'} />
          <GeoJSON data={boundary.geometry} style={{ color: '#176853', fillOpacity: 0.15 }} />
        </MapContainer>
        <figcaption className="break-words p-2 text-sm">
          {boundary.label}{selectingCatalog ? ` · ${boundary.source}` : boundary.imported ? '' : ' · © OpenStreetMap contributors'}
        </figcaption>
      </figure>}
      {selectingCatalog && boundary && <label className="flex items-start gap-2 text-sm">
        <input className="mt-0.5 size-4 shrink-0" type="checkbox" checked={reviewed} disabled={saving} onChange={(event) => setReviewed(event.target.checked)} />
        {t('areas.confirmBoundaryReview')}
      </label>}
    </div>
    <footer className="admin-dialog-footer">
      <button type="button" disabled={saving} className="civic-button civic-button--secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button type="button" disabled={saving || busy || !boundary || (selectingCatalog && !reviewed)} className="civic-button civic-button--primary" onClick={save}>
        {t(saving ? 'profileUI.saving' : selectingLocation ? 'areas.saveCityLocation' : 'areas.saveCoverage')}
      </button>
    </footer>
  </dialog>;
}
