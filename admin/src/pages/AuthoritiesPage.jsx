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
  Search,
  ShieldAlert,
} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SkeletonList from '../components/SkeletonList';
import { CATEGORIES } from '../utils/civicConstants';
import { demoMode } from '../services/config';

const DEPARTMENTS = ['Roads', 'Electrical', 'Sanitation', 'Water', 'General'];

const DEPT_COLORS = {
  Roads: '#1D4ED8',
  Electrical: '#D97706',
  Sanitation: '#059669',
  Water: '#0F766E',
  General: '#0B1F3A',
};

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
    if (searchFly?.lat && searchFly?.lng) {
      map.flyTo([searchFly.lat, searchFly.lng], searchFly.zoom || 13, { duration: 1.0 });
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

  const [authorities, setAuthorities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Roads');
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
  const [placeQuery, setPlaceQuery] = useState('');
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [searchFly, setSearchFly] = useState(null);

  const fetchAuthorities = async () => {
    try {
      const res = await client.get('/authorities');
      setAuthorities(res.data.authorities || []);
    } catch (err) {
      console.log(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuthorities();
    return () => routeTestRequest.current?.abort();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDepartment('Roads');
    setDrawPoints([]);
    setBbox({ minLat: '', maxLat: '', minLng: '', maxLng: '' });
  };

  const startEdit = (auth) => {
    setEditingId(auth._id);
    setSelectedId(auth._id);
    setName(auth.name);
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
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim()) return showToast('Please enter a ward/zone name.', 'error');

    const payload = { name: name.trim(), department };
    if (inputMode === 'draw') {
      if (drawPoints.length < 3) {
        return showToast('Click at least 3 points on the map to form a boundary.', 'error');
      }
      payload.coordinates = [drawPoints.map(([lat, lng]) => [lng, lat])];
    } else {
      payload.bounds = bbox;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await client.patch(`/authorities/${editingId}`, payload);
        showToast('Municipal ward updated.', 'success');
      } else {
        await client.post('/authorities', payload);
        showToast('New municipal ward created.', 'success');
      }
      resetForm();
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
      if (selectedId === auth._id) setSelectedId(null);
      setAuthorities((prev) => prev.filter((a) => a._id !== auth._id));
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
      if (res.data.authority) setSelectedId(res.data.authority._id);
    } catch (err) {
      if (!controller.signal.aborted) showToast(err.response?.data?.message || 'Lookup failed', 'error');
    } finally {
      if (!controller.signal.aborted) setTestingRoute(false);
    }
  };
  const handleLocateTest = (e) => { e.preventDefault(); void locate(testLat, testLng); };
  const locateResult = routeTest?.category === testCategory && routeTest.lat === testLat && routeTest.lng === testLng ? routeTest : null;

  const handlePlaceSearch = async (e) => {
    e.preventDefault();
    if (!placeQuery.trim()) return;
    setSearchingPlace(true);
    try {
      const res = await client.get('/reports/search/locations', {
        params: { q: placeQuery.trim() },
      });
      const first = res.data?.results?.[0];
      if (first) {
        setSearchFly({ lat: first.lat, lng: first.lng, zoom: 13 });
      } else {
        showToast(`Place "${placeQuery}" not found.`, 'info');
      }
    } catch {
      showToast('Location lookup unavailable right now.', 'error');
    } finally {
      setSearchingPlace(false);
    }
  };

  const focusPolygon = useMemo(() => {
    if (!selectedId) return null;
    const found = authorities.find((a) => a._id === selectedId);
    return found ? geoJsonToLatLngs(found.boundary) : null;
  }, [selectedId, authorities]);

  if (isWardOfficer) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F4F6F9] p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center space-y-2 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-sm font-extrabold text-[#0B1F3A]">Super Administrator Required</h2>
          <p className="text-xs text-slate-500">
            Ward Officers cannot modify city-wide geo-fenced ward polygons. Contact a city Super Administrator for boundary updates.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <aside className="w-full shrink-0 space-y-4 border-b border-[#dce4f2] bg-white p-4 lg:w-[400px] lg:overflow-y-auto lg:border-r lg:border-b-0">
        <h1 className="civic-page-heading">Wards and authorities</h1>
        <p className="civic-subtitle text-sm">Create a service area for each ward department, then assign officers to its queue.</p>
        <form
          onSubmit={handleSave}
          className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{editingId ? 'Edit Municipal Ward' : 'Create Municipal Ward'}</span>
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Ward / Zone Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Vasai-Virar Ward C (West)"
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
              required
            />
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Department
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Boundary Input Mode
            </label>
            <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setInputMode('draw')}
                className={`py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  inputMode === 'draw' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Click Map to Draw
              </button>
              <button
                type="button"
                onClick={() => setInputMode('bbox')}
                className={`py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  inputMode === 'bbox' ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Lat / Lng Box
              </button>
            </div>
          </div>

          {inputMode === 'draw' ? (
            <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
              <p className="text-[11px] text-slate-600">
                Click points on the map to outline this ward ({drawPoints.length} points, min 3).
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
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-[#0B1F3A] hover:bg-[#132E53] text-white text-xs font-bold py-2.5 rounded-lg transition disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Saving Zone...'
              : editingId
              ? 'Save Zone Changes'
              : 'Create Municipal Zone'}
          </button>
        </form>

        <div>
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
            Configured Zones ({authorities.length})
          </h3>
          {loading ? (
            <SkeletonList count={4} heightClass="h-16" />
          ) : authorities.length === 0 ? (
            <p className="text-xs text-slate-400">No zones configured yet.</p>
          ) : (
            <div className="space-y-2">
              {authorities.map((auth) => {
                const isSelected = selectedId === auth._id;
                const color = DEPT_COLORS[auth.department] || '#64748b';
                return (
                  <div
                    key={auth._id}
                    onClick={() => setSelectedId(auth._id)}
                    className={`p-3 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? 'border-[#0B1F3A] bg-blue-50/40 ring-1 ring-[#0B1F3A]/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0B1F3A] truncate">{auth.name}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded text-white"
                            style={{ backgroundColor: color }}
                          >
                            {auth.department}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            {auth.reportCount || 0} tickets
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(auth);
                          }}
                          title="Edit zone"
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(auth);
                          }}
                          title="Delete zone"
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-[360px]">
        <div className="bg-white border-b border-slate-200 px-5 py-2.5 flex items-center gap-3 flex-wrap justify-between">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              <Compass className="w-3.5 h-3.5 text-[#0F766E]" />
              Test Auto-Routing:
            </span>
            <form onSubmit={handleLocateTest} className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                aria-label="Test latitude"
                step="any"
                placeholder="Lat (19.69)"
                value={testLat}
                onChange={(e) => setTestLat(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs w-28"
              />
              <input
                type="number"
                aria-label="Test longitude"
                step="any"
                placeholder="Lng (72.76)"
                value={testLng}
                onChange={(e) => setTestLng(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs w-28"
              />
              <select aria-label="Routing test issue category" value={testCategory} onChange={(event) => setTestCategory(event.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
                {CATEGORIES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
              <button
                type="submit"
                disabled={testingRoute}
                className="bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold px-3 py-1 rounded-lg transition cursor-pointer disabled:opacity-60"
              >
                {testingRoute ? 'Checking…' : 'Check Ward'}
              </button>
              <button type="button" aria-pressed={testPick} onClick={() => setTestPick((value) => !value)} className="rounded-lg border border-blue-200 px-2.5 py-1 text-sm font-bold text-blue-800">
                {testPick ? 'Choose a point on the map' : 'Pick test point'}
              </button>
            </form>
          </div>

          <form onSubmit={handlePlaceSearch} className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="Fly map to town/locality..."
                className="bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2.5 py-1 text-xs w-44"
              />
            </div>
            <button
              type="submit"
              disabled={searchingPlace}
              className="bg-[#0B1F3A] text-white text-[11px] font-bold px-3 py-1 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {searchingPlace ? '...' : 'Find Area'}
            </button>
          </form>
        </div>

        {locateResult && (
          <div role="status" className="flex items-start gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">
            {locateResult.authority ? (
              <>
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
                <div>
                  <p className="font-bold">{locateResult.authority.name} ({locateResult.authority.department})</p>
                  {locateResult.routing?.reason === 'general_fallback' && (
                    <p>General intake will receive this report because there is no {locateResult.routing.department} coverage here.</p>
                  )}
                  {locateResult.routing?.activeOfficers === 0 ? (
                    <p className="text-amber-900">No active officers. Super admins receive the alert. <Link to="/admin/super/users" className="font-bold underline">Assign officers</Link></p>
                  ) : Number.isInteger(locateResult.routing?.activeOfficers) && (
                    <p>{locateResult.routing.activeOfficers} active {locateResult.routing.activeOfficers === 1 ? 'officer' : 'officers'} on this queue</p>
                  )}
                </div>
              </>
            ) : (
              <>
                <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <p className="font-bold">Super-admin manual queue</p>
                  <p>{locateResult.routing?.reason === 'no_department'
                    ? `There is no ${locateResult.routing.department} or General coverage at this point.`
                    : 'This point is outside the configured service areas.'}</p>
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex-1 relative">
          <MapContainer
            center={demoMode ? [18.5204, 73.8567] : [19.4, 72.85]}
            zoom={10}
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
              drawMode={inputMode === 'draw'}
              onAddPoint={(pt) => setDrawPoints((prev) => [...prev, pt])}
              onTestPoint={testPick ? ([lat, lng]) => { setTestLat(lat); setTestLng(lng); setTestPick(false); void locate(lat, lng); } : undefined}
            />
            {authorities.map((auth) => {
              const positions = geoJsonToLatLngs(auth.boundary);
              if (positions.length < 3) return null;
              const color = DEPT_COLORS[auth.department] || '#64748b';
              const isSelected = selectedId === auth._id;
              return (
                <Polygon
                  key={auth._id}
                  positions={positions}
                  pathOptions={{
                    color,
                    weight: isSelected ? 4 : 2,
                    fillColor: color,
                    fillOpacity: isSelected ? 0.25 : 0.12,
                  }}
                  eventHandlers={{
                    click: () => {
                      if (inputMode !== 'draw') setSelectedId(auth._id);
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
            {inputMode === 'draw' && drawPoints.length >= 2 && (
              <Polyline
                positions={
                  drawPoints.length >= 3 ? [...drawPoints, drawPoints[0]] : drawPoints
                }
                pathOptions={{ color: '#0B1F3A', weight: 3, dashArray: '6 6' }}
              />
            )}
            {inputMode === 'draw' &&
              drawPoints.map((pt, idx) => (
                <CircleMarker
                  key={idx}
                  center={pt}
                  radius={5}
                  pathOptions={{ color: '#0B1F3A', fillColor: '#F59E0B', fillOpacity: 1 }}
                />
              ))}
          </MapContainer>
        </div>
      </div>
    </div>
  );
}
