import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polygon,
  Tooltip,
  ZoomControl,
  useMap,
} from 'react-leaflet';
import {
  Layers,
  MapPin,
  User,
  Phone,
  ArrowRight,
  Compass,
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import StatusBadge from './StatusBadge';
import { CATEGORY_LABEL } from '../utils/categories';
import { demoMode } from '../services/config';
import LocationSearch from './LocationSearch';
import { departmentColors } from '../utils/departments';

const STATUS_COLOR = {
  submitted: '#D97706',
  assigned: '#1D4ED8',
  in_progress: '#6D28D9',
  resolved: '#059669',
  rejected: '#DC2626',
};

const CATEGORY_CODE = {
  pothole: 'PH',
  streetlight: 'SL',
  sanitation: 'SN',
  water: 'WT',
  drainage: 'DR',
  tree: 'TR',
  traffic_signal: 'TS',
  stray_animals: 'SA',
  vandalism: 'VN',
  other: 'OT',
};

function createPinIcon(report, isSelected) {
  const status = report.status || 'submitted';
  const color = STATUS_COLOR[status] || '#475569';
  const code = CATEGORY_CODE[report.category] || 'OT';
  const isHigh = report.priority === 'high';

  if (isSelected) {
    return L.divIcon({
      className: 'custom-pin-selected',
      html: `
        <div style="
          background:${color};
          width:32px;height:32px;border-radius:50%;
          border:3px solid #ffffff;
          box-shadow:0 0 0 6px ${color}55, 0 4px 12px rgba(11,31,58,0.45);
          display:flex;align-items:center;justify-content:center;
          color:#ffffff;font-size:10px;font-weight:900;letter-spacing:-0.4px;
          cursor:pointer;transform:scale(1.12);font-family:system-ui,sans-serif;
        ">${code}</div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
      popupAnchor: [0, -16],
    });
  }

  return L.divIcon({
    className: 'custom-pin',
    html: `
      <div style="
        background:${color};
        width:26px;height:26px;border-radius:50%;
        border:2.5px solid #ffffff;
        box-shadow:${isHigh ? '0 0 0 4px rgba(220,38,38,0.42), ' : ''}0 2px 8px rgba(11,31,58,0.35);
        display:flex;align-items:center;justify-content:center;
        color:#ffffff;font-size:9px;font-weight:800;letter-spacing:-0.3px;
        cursor:pointer;font-family:system-ui,sans-serif;
      ">${code}</div>
    `,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14],
  });
}

function reportPosition(report) {
  const coordinates = report?.location?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  const [lng, lat] = coordinates;
  return Number.isFinite(lng) && Math.abs(lng) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90 ? [lat, lng] : null;
}

function FitBounds({ reports, selected, mapTarget }) {
  const map = useMap();
  const hasFittedRef = useRef(false);

  useEffect(() => {
    const container = map.getContainer();
    if (!container.clientWidth || !container.clientHeight) return;
    map.invalidateSize({ pan: false, animate: false });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const move = (position, zoom) => {
      if (reduced) map.setView(position, zoom, { animate: false });
      else map.flyTo(position, zoom, { duration: 0.65 });
    };
    if (mapTarget && Number.isFinite(mapTarget.lat) && Number.isFinite(mapTarget.lng)) {
      move([mapTarget.lat, mapTarget.lng], mapTarget.zoom || 13);
      return;
    }

    const position = reportPosition(selected);
    if (position) {
      move(position, 16);
      return;
    }

    if (hasFittedRef.current) return;

    const positions = (reports || []).map(reportPosition).filter(Boolean);
    if (positions.length === 0) return;

    hasFittedRef.current = true;
    const bounds = L.latLngBounds(positions);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: !reduced });
  }, [selected?._id, mapTarget, reports, map]);

  return null;
}

const DEFAULT_CENTER = demoMode ? [18.5204, 73.8567] : [19.076, 72.877];

export default function ReportMap({
  reports,
  authorities = [],
  selected,
  onSelect,
  mapTarget,
}) {
  const [localTarget, setLocalTarget] = useState(null);
  const [showWards, setShowWards] = useState(true);

  useEffect(() => {
    if (selected) {
      setLocalTarget(null);
    }
  }, [selected?._id]);

  const validReports = useMemo(() => (reports || []).filter((report) => reportPosition(report)), [reports]);
  const wardShapes = useMemo(() => {
    const wards = new Map();
    for (const authority of authorities) {
      const ring = authority.boundary?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const key = authority.wardId || authority._id;
      if (authority.wardId && wards.has(key)) continue;
      const positions = ring.map(([lng, lat]) => [lat, lng]);
      wards.set(key, { key, label: authority.wardName || authority.name, department: authority.department, positions });
    }
    return [...wards.values()];
  }, [authorities]);
  const findLocal = useCallback((query) => {
    const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return validReports.filter((report) => {
      const text = [report.address, report.authorityId?.name, report.description].join(' ').toLowerCase();
      return words.length && words.every((word) => text.includes(word));
    }).slice(0, 5).map((report) => ({
      id: report._id,
      label: report.address ? `${report.description} · ${report.address}` : report.description,
      report,
    }));
  }, [validReports]);

  return (
    <div className="w-full h-full relative">
      {/* Floating Search & District Jumps (positioned cleanly above map tiles, zero zoom-control overlap) */}
      <div className="absolute top-3 left-3 right-3 z-[1001] flex items-center gap-2 flex-wrap pointer-events-none">
        <div className="pointer-events-auto w-full max-w-sm rounded-xl border border-slate-200 bg-white/95 p-2 shadow-md backdrop-blur-md">
          <LocationSearch label="Search the operations map" findLocal={findLocal} onSelect={(result) => {
            if (result.report) {
              setLocalTarget(null);
              onSelect?.(result.report);
            } else {
              setLocalTarget({ lat: result.lat, lng: result.lng, zoom: 14 });
            }
          }} />
        </div>

        <div className="pointer-events-auto hidden md:flex items-center gap-1 bg-white/95 backdrop-blur-md p-1 rounded-xl shadow-md border border-slate-200">
          {wardShapes.slice(0, 4).map((ward) => (
            <button
              key={ward.key}
              type="button"
              onClick={() => {
                const { lat, lng } = L.latLngBounds(ward.positions).getCenter();
                setLocalTarget({ lat, lng, zoom: 13 });
              }}
              className="text-[11px] font-bold px-2.5 py-1 rounded-lg text-slate-700 hover:bg-slate-100 hover:text-[#0B1F3A] transition cursor-pointer"
            >
              {ward.label}
            </button>
          ))}
          {wardShapes.length > 0 && (
            <>
              <div className="w-px h-4 bg-slate-200 mx-0.5" />
              <button
                type="button"
                onClick={() => setShowWards((v) => !v)}
                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  showWards
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Wards</span>
              </button>
            </>
          )}
        </div>
      </div>

      <MapContainer
        center={DEFAULT_CENTER}
        zoom={11}
        zoomControl={false}
        style={{ width: '100%', height: '100%' }}
      >
        <ZoomControl position="bottomright" />
        <TileLayer
          url={
            import.meta.env.VITE_MAP_TILE_URL ||
            'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
          }
          attribution={
            import.meta.env.VITE_MAP_ATTRIBUTION ||
            '&copy; OpenStreetMap contributors'
          }
        />
        <FitBounds
          reports={validReports}
          selected={selected}
          mapTarget={localTarget || mapTarget}
        />

        {showWards &&
          wardShapes.map((ward) => {
            const color = departmentColors[ward.department] || '#0B1F3A';
            return (
              <Polygon
                key={ward.key}
                positions={ward.positions}
                pathOptions={{
                  color,
                  weight: 1.8,
                  dashArray: '4 4',
                  fillColor: color,
                  fillOpacity: 0.08,
                }}
              >
                <Tooltip sticky direction="center">
                  <span className="text-[11px] font-bold">
                    {ward.label}
                  </span>
                </Tooltip>
              </Polygon>
            );
          })}

        {validReports.map((r) => {
          const rLat = r.location.coordinates[1];
          const rLng = r.location.coordinates[0];

          return (
            <Marker
              key={r._id}
              position={[rLat, rLng]}
              icon={createPinIcon(r, selected?._id === r._id)}
              zIndexOffset={selected?._id === r._id ? 1000 : 0}
              eventHandlers={{
                click: () => {
                  setLocalTarget(null);
                  onSelect?.(r);
                },
              }}
            >
              <Popup>
                <div className="text-xs p-1 min-w-[220px] max-w-[260px] font-sans">
                  <div className="flex items-center justify-between gap-1 mb-1.5">
                    <span className="text-[11px] font-black text-[#0B1F3A] uppercase tracking-wider">
                      {CATEGORY_LABEL[r.category] || r.category}
                    </span>
                    <StatusBadge status={r.status} />
                  </div>

                  {r.photoUrl && (
                    <img
                      src={r.photoUrl}
                      alt="preview"
                      className="w-full h-24 object-cover rounded-md mb-1.5 border border-slate-200"
                    />
                  )}

                  <p className="text-slate-700 font-medium text-[11px] line-clamp-2 mb-1.5 leading-snug">
                    {r.description}
                  </p>

                  <div className="bg-[#0B1F3A] text-teal-300 font-mono text-[10px] font-bold px-2 py-1 rounded mb-1.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <Compass className="w-3 h-3" /> GPS
                    </span>
                    <span>
                      {rLat.toFixed(5)}°, {rLng.toFixed(5)}°
                    </span>
                  </div>

                  {r.address && (
                    <p className="text-[10px] text-slate-500 font-medium truncate mb-1 flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{r.address}</span>
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[10px] text-slate-600 font-bold mb-2">
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3 h-3" /> {r.reporterId?.name || 'Citizen'}
                    </span>
                    {r.reporterId?.phone && (
                      <a
                        href={`tel:${r.reporterId.phone}`}
                        className="inline-flex items-center gap-1 text-[#0F766E] hover:underline font-extrabold"
                      >
                        <Phone className="w-3 h-3" /> {r.reporterId.phone}
                      </a>
                    )}
                  </div>

                  <button
                    onClick={() => onSelect?.(r)}
                    className="w-full bg-[#0B1F3A] hover:bg-[#132E53] text-white text-[10px] font-black uppercase py-1.5 rounded-lg transition tracking-wider shadow-sm flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <span>Open Drawer Inspector</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}
