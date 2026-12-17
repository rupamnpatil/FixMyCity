import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  MapContainer,
  TileLayer,
  Polygon,
  Polyline,
  CircleMarker,
  Popup,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import {
  Plus,
  Pencil,
  Trash2,
  Undo2,
  X,
  CheckCircle2,
  AlertTriangle,
  Compass,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SkeletonList from '../components/SkeletonList';
import { CATEGORIES } from '../utils/civicConstants';
import { demoMode } from '../services/config';
import LocationSearch from '../components/LocationSearch';
import { useLanguage } from '../context/LanguageContext';
import { departmentColors, existingDepartments } from '../utils/departments';

function geoJsonToLatLngs(boundary) {
  const ring = boundary?.coordinates?.[0];
  if (!Array.isArray(ring)) return [];
  return ring.map(([lng, lat]) => [lat, lng]);
}

function MapController({ focusPolygon, searchFly, drawMode, onAddPoint, onTestPoint }) {
  const map = useMap();

  useEffect(() => {
    if (focusPolygon && focusPolygon.length >= 3) {
      map.fitBounds(focusPolygon, { padding: [50, 50], maxZoom: 14 });
    }
  }, [focusPolygon, map]);

  useEffect(() => {
    if (Number.isFinite(searchFly?.lat) && Number.isFinite(searchFly?.lng)) {
      map.setView([searchFly.lat, searchFly.lng], 14);
    }
  }, [searchFly, map]);

  useMapEvents({
    click(e) {
      const point = [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))];
      if (onTestPoint) onTestPoint(point);
      else if (drawMode) onAddPoint(point);
    },
  });

  return null;
}

export default function AuthoritiesPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const isWardOfficer = Boolean(user?.authorityId);
  const localAdmin = Boolean(user?.jurisdictionId);
  const chooseWardCity = localAdmin && user?.jurisdiction?.type !== 'municipality';

  const [authorities, setAuthorities] = useState([]);
  const [departments, setDepartments] = useState(existingDepartments);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [mode, setMode] = useState('browse');
  const [wardQuery, setWardQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [parentWard, setParentWard] = useState(null);
  const formRef = useRef(null);
  const mapRef = useRef(null);
  const wardActionRef = useRef(null);

  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Roads');
  const [municipalityId, setMunicipalityId] = useState('');
  const [cities, setCities] = useState([]);
  const [inputMode, setInputMode] = useState('draw');
  const [drawPoints, setDrawPoints] = useState([]);
  const [bbox, setBbox] = useState({ minLat: '', maxLat: '', minLng: '', maxLng: '' });
  const [submitting, setSubmitting] = useState(false);

  const [testLat, setTestLat] = useState('');
  const [testLng, setTestLng] = useState('');
  const [testCategory, setTestCategory] = useState('pothole');
  const [testPick, setTestPick] = useState(false);
  const [routeTest, setRouteTest] = useState(null);
  const [testingRoute, setTestingRoute] = useState(false);
  const routeTestRequest = useRef(null);

  // Place search geocoder
  const { t, getCategoryLabel, getDepartmentLabel } = useLanguage();
  const [searchFly, setSearchFly] = useState(null);
  const wards = useMemo(() => authorities.filter((authority) => !authority.wardId), [authorities]);
  const selectedWard = wards.find(({ _id }) => _id === selectedId);
  const wardTeams = selectedWard ? [selectedWard, ...authorities.filter(({ wardId }) => wardId === selectedWard._id)] : [];
  const wardSearch = wardQuery.trim().toLowerCase();
  const visibleWards = wards.filter(({ name }) => name.toLowerCase().includes(wardSearch));
  const editing = mode === 'edit';
  const testing = mode === 'test';
  const needsWardCity = chooseWardCity && mode === 'add' && !parentWard;

  const fetchAuthorities = async () => {
    setLoadFailed(false);
    try {
      const res = await client.get('/authorities');
      const next = res.data.authorities || [];
      setAuthorities(next);
      setSelectedId((current) => next.some(({ _id, wardId }) => _id === current && !wardId)
        ? current : next.find(({ wardId }) => !wardId)?._id ?? null);
      if (Array.isArray(res.data.departments) && res.data.departments.length) setDepartments(res.data.departments);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuthorities();
    return () => routeTestRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (!needsWardCity) return;
    const request = new AbortController();
    client.get('/jurisdictions', { signal: request.signal }).then(({ data }) => {
      setCities(data.areas.filter((area) => area.type === 'municipality'));
    }).catch(() => { if (!request.signal.aborted) showToast(t('areas.loadError'), 'error'); });
    return () => request.abort();
  }, [needsWardCity]);

  useEffect(() => {
    if (mode === 'edit' || mode === 'add') {
      formRef.current?.focus();
      formRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [mode]);

  const resetForm = () => {
    setEditingId(null);
    setParentWard(null);
    setName('');
    setDepartment('Roads');
    setMunicipalityId('');
    setInputMode('draw');
    setDrawPoints([]);
    setBbox({ minLat: '', maxLat: '', minLng: '', maxLng: '' });
  };

  const closeForm = () => {
    resetForm();
    setMode('browse');
    requestAnimationFrame(() => wardActionRef.current?.focus());
  };

  const startEdit = (auth) => {
    setParentWard(null);
    setEditingId(auth._id);
    setSelectedId(auth._id);
    setName(auth.wardLabel || auth.name);
    setDepartment(auth.department);
    setInputMode('draw');
    const latLngs = geoJsonToLatLngs(auth.boundary);
    if (
      latLngs.length > 1 &&
      latLngs[0][0] === latLngs[latLngs.length - 1][0] &&
      latLngs[0][1] === latLngs[latLngs.length - 1][1]
    ) {
      latLngs.pop();
    }
    setDrawPoints(latLngs);
    setMode('edit');
  };

  const availableDepartments = (ward) => departments.filter((entry) => entry !== ward.department
    && !authorities.some((team) => team.wardId === ward._id && team.department === entry));

  const startTeam = (ward) => {
    resetForm();
    setParentWard(ward);
    setSelectedId(ward._id);
    setDepartment(availableDepartments(ward)[0]);
    setMode('add');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!parentWard && !name.trim()) return showToast('Please enter a ward/zone name.', 'error');

    const payload = parentWard ? { wardId: parentWard._id, department } : { name: name.trim(), department };
    if (needsWardCity) payload.municipalityId = municipalityId;
    if (!parentWard && inputMode === 'draw') {
      if (drawPoints.length < 3) {
        return showToast('Click at least 3 points on the map to form a boundary.', 'error');
      }
      payload.coordinates = [drawPoints.map(([lat, lng]) => [lng, lat])];
    } else if (!parentWard) {
      payload.bounds = bbox;
    }

    setSubmitting(true);
    try {
      const { data } = editingId
        ? await client.patch(`/authorities/${editingId}`, payload)
        : await client.post('/authorities', payload);
      if (editingId) {
        showToast('Municipal ward updated.', 'success');
      } else {
        showToast(parentWard ? t('staff.departmentCreated') : 'New municipal ward created.', 'success');
      }
      setSelectedId(data.authority?.wardId || data.authority?._id || selectedId);
      setWardQuery('');
      closeForm();
      await fetchAuthorities();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to save municipal zone.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (auth) => {
    const ok = await confirm({
      title: 'Delete Municipal Ward?',
      message: `Delete "${auth.name}"? Existing reports in this zone will become unassigned.`,
      confirmLabel: 'Delete Zone',
      danger: true,
    });
    if (!ok) return;

    try {
      await client.delete(`/authorities/${auth._id}`);
      if (editingId === auth._id) resetForm();
      await fetchAuthorities();
      showToast('Ward zone removed.', 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Delete failed.', 'error');
    }
  };

  const locate = async (lat, lng) => {
    if (lat === '' || lng === '') return;
    routeTestRequest.current?.abort();
    const controller = new AbortController();
    routeTestRequest.current = controller;
    setTestingRoute(true);
    setRouteTest(null);
    try {
      const res = await client.get('/authorities/locate', {
        params: { lat, lng, category: testCategory },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setRouteTest({ ...res.data, lat, lng, category: testCategory });
    } catch (err) {
      if (!controller.signal.aborted) showToast(err.response?.data?.message || 'Lookup failed', 'error');
    } finally {
      if (!controller.signal.aborted) setTestingRoute(false);
    }
  };
  const handleLocateTest = (e) => { e.preventDefault(); void locate(testLat, testLng); };
  const locateResult = routeTest?.category === testCategory && routeTest.lat === testLat && routeTest.lng === testLng ? routeTest : null;
  const testedWards = locateResult?.routing?.matchingWards || [];

  const closeTest = () => {
    routeTestRequest.current?.abort();
    setTestingRoute(false);
    setTestPick(false);
    setTestLat('');
    setTestLng('');
    setRouteTest(null);
    setMode('browse');
    requestAnimationFrame(() => wardActionRef.current?.focus());
  };

  const selectTestPoint = (lat, lng) => {
    setTestLat(lat);
    setTestLng(lng);
    setTestPick(false);
    void locate(lat, lng);
  };

  const focusPolygon = useMemo(() => {
    if (!selectedId) return null;
    const found = authorities.find((a) => a._id === selectedId);
    return found ? geoJsonToLatLngs(found.boundary) : null;
  }, [selectedId, authorities]);

  const showMap = () => {
    mapRef.current?.focus({ preventScroll: true });
    mapRef.current?.scrollIntoView({ block: 'start' });
  };

  if (isWardOfficer) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F4F6F9] p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center space-y-2 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-sm font-extrabold text-[#0B1F3A]">{t('staff.needsSuper')}</h2>
          <p className="text-xs text-slate-500">
            Ask a super admin to change the areas that wards cover.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="atlas-wards admin-ward-workspace flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <aside className="atlas-wards-sidebar civic-panel w-full shrink-0 space-y-4 p-4 lg:overflow-y-auto">
        <header className="admin-ward-header">
          <h1 className="civic-page-heading">{t('staff.teams')}</h1>
          <p className="civic-subtitle mt-1 text-sm">{t('staff.wardIntro')}</p>
        </header>
        {loadFailed && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {t('staff.teamsLoadError')}{' '}<button className="font-semibold underline" type="button" onClick={fetchAuthorities}>{t('myReports.retry')}</button>
        </p>}
        {(editing || mode === 'add') && <form
          id="ward-setup-form"
          ref={formRef}
          tabIndex={-1}
          onSubmit={handleSave}
          className="atlas-ward-card space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <span>{parentWard ? t('staff.addDepartment') : editingId ? t('staff.editBoundary') : t('staff.createWard')}</span>
            </h2>
            <button type="button" onClick={closeForm} disabled={submitting} className="civic-button civic-button--secondary">{t('common.cancel')}</button>
          </div>

          {parentWard ? <p className="text-sm text-slate-600">{t('staff.sharedWard', { ward: parentWard.name })}</p> : <div>
            <label htmlFor="coverage-name" className="mb-1 block text-sm font-semibold">
              {t('staff.wardName')}
            </label>
            <input
              type="text"
              id="coverage-name"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('staff.wardNameExample')}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              required
            />
          </div>}

          {needsWardCity && <label className="block text-sm font-semibold">
            {t('areas.municipality')}
            <select className="atlas-ward-input mt-1" required value={municipalityId} onChange={(event) => setMunicipalityId(event.target.value)}>
              <option value="" disabled>{t('areas.chooseArea')}</option>
              {cities.map((city) => <option key={city._id} value={city._id}>{city.name}</option>)}
            </select>
          </label>}

          <div>
            <label htmlFor="coverage-department" className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              {parentWard ? t('staff.department') : t('staff.firstDepartment')}
            </label>
            <select
              id="coverage-department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            >
              {(parentWard ? availableDepartments(parentWard) : departments).map((d) => (
                <option key={d} value={d}>
                  {getDepartmentLabel(d)}
                </option>
              ))}
            </select>
          </div>

          {!parentWard && <><div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              {t('staff.boundaryInput')}
            </label>
            <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-1 rounded-lg">
              <button
                type="button"
                aria-pressed={inputMode === 'draw'}
                onClick={() => setInputMode('draw')}
                className={`py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  inputMode === 'draw' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('staff.drawOnMap')}
              </button>
              <button
                type="button"
                aria-pressed={inputMode === 'bbox'}
                onClick={() => setInputMode('bbox')}
                className={`py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  inputMode === 'bbox' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('staff.rectangle')}
              </button>
            </div>
          </div>

          {inputMode === 'draw' ? (
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
              <p className="text-sm text-slate-600" aria-live="polite">
                {t('staff.boundaryPoints', { count: drawPoints.length })}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDrawPoints((prev) => prev.slice(0, -1))}
                  disabled={drawPoints.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" /> Undo
                </button>
                <button
                  type="button"
                  onClick={() => setDrawPoints([])}
                  disabled={drawPoints.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 disabled:opacity-40 cursor-pointer"
                >
                  <X className="w-3 h-3" /> Clear
                </button>
              </div>
              <button type="button" onClick={showMap} className="civic-button civic-button--secondary lg:hidden">
                <MapPin size={16} aria-hidden="true" /> {t('staff.goToMap')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                placeholder="Min Lat (19.35)"
                value={bbox.minLat}
                onChange={(e) => setBbox({ ...bbox, minLat: e.target.value })}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                step="any"
                placeholder="Max Lat (19.45)"
                value={bbox.maxLat}
                onChange={(e) => setBbox({ ...bbox, maxLat: e.target.value })}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                step="any"
                placeholder="Min Lng (72.75)"
                value={bbox.minLng}
                onChange={(e) => setBbox({ ...bbox, minLng: e.target.value })}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                required
              />
              <input
                type="number"
                step="any"
                placeholder="Max Lng (72.88)"
                value={bbox.maxLng}
                onChange={(e) => setBbox({ ...bbox, maxLng: e.target.value })}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                required
              />
            </div>
          )}</>}

          <button
            type="submit"
            disabled={submitting || !department || (editing && inputMode === 'draw' && drawPoints.length < 3)}
            className="civic-button civic-button--primary w-full justify-center"
          >
            {submitting
              ? t('staff.savingWard')
              : parentWard
              ? t('staff.addDepartment')
              : editingId
              ? t('staff.saveWard')
              : t('staff.createWard')}
          </button>
        </form>}

        {!editing && mode !== 'add' && <>
          <div className="flex flex-wrap items-center gap-2">
            <button ref={wardActionRef} type="button" className="civic-button civic-button--primary" disabled={testing || loading || loadFailed}
              onClick={() => { resetForm(); setMode('edit'); }}>
              <Plus size={16} aria-hidden="true" /> {t('staff.createWard')}
            </button>
            <button type="button" className="civic-button civic-button--secondary" aria-pressed={testing}
              onClick={() => testing ? closeTest() : setMode('test')}>
              <Compass size={16} aria-hidden="true" /> {testing ? t('staff.closeTest') : t('staff.testRouting')}
            </button>
            <button type="button" onClick={showMap} className="civic-button civic-button--secondary lg:hidden">
              <MapPin size={16} aria-hidden="true" /> {t('staff.goToMap')}
            </button>
          </div>
          {!testing && <>
            <section aria-label={t('staff.wardList')} className="space-y-2">
              <label className="block text-sm font-bold" htmlFor="ward-list-search">{t('staff.wardList')}</label>
              <input id="ward-list-search" type="search" className="atlas-ward-input" value={wardQuery} onChange={(event) => setWardQuery(event.target.value)} placeholder={t('staff.findWard')} />
              {loading ? <SkeletonList count={3} heightClass="h-10" /> : !loadFailed && (
                wards.length === 0 ? <p className="text-sm text-slate-600">{t('staff.wardEmpty')}</p>
                : visibleWards.length === 0 ? <p role="status" className="text-sm text-slate-600">{t('staff.noWardMatch')}</p>
                : <ul className="atlas-ward-list">
                  {visibleWards.map((ward) => <li key={ward._id}>
                    <button type="button" aria-pressed={selectedId === ward._id} onClick={() => setSelectedId(ward._id)}>
                      <MapPin size={15} aria-hidden="true" /> <span>{ward.name}</span>
                    </button>
                  </li>)}
                </ul>
              )}
            </section>
            {selectedWard && !loadFailed && <section className="atlas-ward-card space-y-3" aria-labelledby="selected-ward-heading">
              <div className="space-y-2">
                <h2 id="selected-ward-heading" className="break-words text-lg font-bold">{selectedWard.name}</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="civic-button civic-button--secondary" onClick={() => startEdit(selectedWard)}>
                    <Pencil size={14} aria-hidden="true" /> {t('staff.editBoundary')}
                  </button>
                  {availableDepartments(selectedWard).length > 0 && <button type="button" className="civic-button civic-button--secondary" onClick={() => startTeam(selectedWard)}>
                    <Plus size={14} aria-hidden="true" /> {t('staff.addDepartment')}
                  </button>}
                </div>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-bold">{t('staff.wardDepartments')}</h3>
                {wardTeams.map((team) => (
                  <article key={team._id} aria-label={`${selectedWard.name} · ${getDepartmentLabel(team.department)}`} className="atlas-team-card">
                    <div className="min-w-0 space-y-1">
                      <h4 className="break-words text-sm font-bold">{getDepartmentLabel(team.department)}</h4>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                        {Number.isInteger(team.activeOfficers) && <span className={team.activeOfficers === 0 ? 'atlas-staff-gap' : ''}>
                          {t(team.activeOfficers === 0 ? 'staff.noOfficersAssigned' : team.activeOfficers === 1 ? 'staff.officerOne' : 'staff.officerMany', { count: team.activeOfficers })}
                        </span>}
                        {Number.isInteger(team.openReportCount) && <span>{t(team.openReportCount === 1 ? 'staff.openReportOne' : 'staff.openReportMany', { count: team.openReportCount })}</span>}
                      </div>
                      <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-teal-800 underline"
                        to={`/admin/${demoMode ? 'super/users' : 'areas'}?team=${encodeURIComponent(team._id)}`}>{t('staff.assignOfficers')}</Link>
                    </div>
                    <button type="button" aria-label={t(team.wardId ? 'staff.removeDepartment' : 'staff.removeWard')} className="atlas-team-delete" onClick={() => handleDelete(team)}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>
              {wardTeams.some(({ activeOfficers }) => activeOfficers === 0) && <Link to="/admin?attention=true" className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-teal-800 underline">
                <AlertTriangle size={15} aria-hidden="true" /> {t('staff.needsAttention')}
              </Link>}
            </section>}
          </>}
          {testing && <p className="atlas-ward-card text-sm text-slate-600">{t('staff.testHint')}</p>}
        </>}
      </aside>

      <section ref={mapRef} tabIndex={-1} aria-label={t('staff.wardSearch')} className="atlas-ward-map civic-panel flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="atlas-ward-map-tools">
          {testing && <div className="min-w-0 space-y-2">
            <h2 className="text-base font-bold">{t('staff.routeQuestion')}</h2>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block min-w-0 text-sm font-semibold">
                {t('staff.problemTest')}
                <select value={testCategory} onChange={(event) => setTestCategory(event.target.value)} className="atlas-ward-input mt-1">
                  {CATEGORIES.map(({ id }) => <option key={id} value={id}>{getCategoryLabel(id)}</option>)}
                </select>
              </label>
              <button type="button" disabled={testingRoute} aria-pressed={testPick} onClick={() => setTestPick((value) => !value)} className="civic-button civic-button--primary">
                <MapPin size={16} aria-hidden="true" /> {t(testPick ? 'staff.choosePoint' : 'staff.pickPoint')}
              </button>
              {testLat !== '' && testLng !== '' && <button type="button" disabled={testingRoute} onClick={() => locate(testLat, testLng)} className="civic-button civic-button--secondary">
                {t('staff.checkAgain')}
              </button>}
            </div>
            <details>
              <summary className="w-fit cursor-pointer text-sm font-semibold text-teal-900">{t('staff.enterCoordinates')}</summary>
              <form onSubmit={handleLocateTest} className="mt-2 flex flex-wrap items-center gap-2">
                <input type="number" aria-label={t('staff.testLatitude')} placeholder={t('staff.testLatitude')}
                  value={testLat} onChange={(event) => setTestLat(event.target.value)} className="atlas-coordinate-input" required step="any" min="-90" max="90" />
                <input type="number" aria-label={t('staff.testLongitude')} placeholder={t('staff.testLongitude')}
                  value={testLng} onChange={(event) => setTestLng(event.target.value)} className="atlas-coordinate-input" required step="any" min="-180" max="180" />
                <button type="submit" disabled={testingRoute} className="civic-button civic-button--secondary">{t('staff.checkWard')}</button>
              </form>
            </details>
          </div>}
          {editing && inputMode === 'draw' && <p className="text-sm font-semibold" aria-live="polite">{t('staff.boundaryPoints', { count: drawPoints.length })}</p>}
          <div className="w-full max-w-sm">
            <LocationSearch label={t('staff.wardSearch')} onSelect={({ lat, lng }) => {
              setSearchFly({ lat, lng });
              if (testing) selectTestPoint(lat, lng);
            }} />
          </div>
        </div>
        {testing && testingRoute && <p role="status" className="px-4 py-2 text-sm">{t('staff.checking')}</p>}
        {testing && locateResult && (
          <div role="status" className="flex items-start gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">
            {locateResult.authority ? (
              <>
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
                <div>
                  <p className="font-bold">{locateResult.authority.name} ({getDepartmentLabel(locateResult.authority.department)})</p>
                  {locateResult.routing?.reason === 'general_fallback' && (
                    <p>{t('staff.generalTeam', { dept: getDepartmentLabel(locateResult.routing.department) })}</p>
                  )}
                  {locateResult.routing?.reason === 'department_fallback' && (
                    <p>{t('staff.coveringTeam', { dept: getDepartmentLabel(locateResult.routing.department) })}</p>
                  )}
                  {locateResult.routing?.activeOfficers === 0 ? (
                    <p className="text-amber-900">{t('staff.noStaff')} <Link to={`/admin/${demoMode ? 'super/users' : 'areas'}?team=${encodeURIComponent(locateResult.authority._id)}`} className="font-bold underline">{t('staff.assign')}</Link></p>
                  ) : Number.isInteger(locateResult.routing?.activeOfficers) && (
                    <p>{t(locateResult.routing.activeOfficers === 1 ? 'staff.officerOne' : 'staff.officerMany', { count: locateResult.routing.activeOfficers })}</p>
                  )}
                </div>
              </>
            ) : (
              <>
                <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <p className="font-bold">{locateResult.routing?.cityName || t('staff.manual')}</p>
                  <p>{t({
                    no_department: 'staff.noCoverage',
                    ambiguous_area: 'staff.routingConflict',
                    outside_coverage: 'staff.noTeam',
                    city_queue: 'staff.cityQueue',
                  }[locateResult.routing?.reason] || 'staff.noTeam', { dept: getDepartmentLabel(locateResult.routing?.department) })}</p>
                </div>
              </>
            )}
          </div>
        )}

        {testing && testedWards.length > 1 && <p className="atlas-overlap-warning" role="status">
          <AlertTriangle size={16} aria-hidden="true" /> {t('staff.overlapWarning', { wards: testedWards.map(({ name }) => name).join(', ') })}
        </p>}

        <div className="atlas-ward-canvas relative flex-1">
          <MapContainer
            center={demoMode ? [18.5204, 73.8567] : [22.5, 79]}
            zoom={demoMode ? 10 : 4}
            style={{ width: '100%', height: '100%' }}
          >
            <TileLayer
              attribution={
                import.meta.env.VITE_MAP_ATTRIBUTION ||
                '&copy; OpenStreetMap contributors'
              }
              url={
                import.meta.env.VITE_MAP_TILE_URL ||
                'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
              }
            />
            <MapController
              focusPolygon={focusPolygon}
              searchFly={searchFly}
              drawMode={editing && inputMode === 'draw'}
              onAddPoint={(pt) => setDrawPoints((prev) => [...prev, pt])}
              onTestPoint={testing && testPick ? ([lat, lng]) => selectTestPoint(lat, lng) : undefined}
            />
            {wards.map((auth) => {
              const positions = geoJsonToLatLngs(auth.boundary);
              if (positions.length < 3) return null;
              const color = departmentColors[auth.department] || '#64748b';
              const isSelected = selectedId === auth._id;
              return (
                <Polygon
                  key={auth._id}
                  positions={positions}
                  interactive={mode === 'browse'}
                  pathOptions={{
                    color,
                    weight: isSelected ? 4 : 2,
                    fillColor: color,
                    fillOpacity: isSelected ? 0.25 : 0.12,
                  }}
                  eventHandlers={{
                    click: () => {
                      if (mode === 'browse') setSelectedId(auth._id);
                    },
                  }}
                >
                  <Popup>
                    <div className="text-xs">
                      <p className="font-bold text-[#0B1F3A]">{auth.name}</p>
                      <p className="text-slate-600">Department: {auth.department}</p>
                      <p className="text-slate-600">Tickets: {auth.reportCount || 0}</p>
                    </div>
                  </Popup>
                </Polygon>
              );
            })}
            {testing && locateResult && <CircleMarker center={[Number(testLat), Number(testLng)]} radius={7} interactive={false} pathOptions={{ color: '#fff', fillColor: '#7c4a10', fillOpacity: 1, weight: 2 }} />}
            {editing && inputMode === 'draw' && drawPoints.length >= 2 && (
              <Polyline
                positions={
                  drawPoints.length >= 3 ? [...drawPoints, drawPoints[0]] : drawPoints
                }
                interactive={false}
                pathOptions={{ color: '#0B1F3A', weight: 3, dashArray: '6 6' }}
              />
            )}
            {editing && inputMode === 'draw' &&
              drawPoints.map((pt, idx) => (
                <CircleMarker
                  key={idx}
                  center={pt}
                  radius={5}
                  interactive={false}
                  pathOptions={{ color: '#0B1F3A', fillColor: '#F59E0B', fillOpacity: 1 }}
                />
              ))}
          </MapContainer>
        </div>
        {editing && inputMode === 'draw' && <button type="submit" form="ward-setup-form" disabled={submitting || drawPoints.length < 3} className="civic-button civic-button--primary m-3 justify-center lg:hidden">
          {t(submitting ? 'staff.savingWard' : editingId ? 'staff.saveWard' : 'staff.createWard')}
        </button>}
      </section>
    </div>
  );
}
