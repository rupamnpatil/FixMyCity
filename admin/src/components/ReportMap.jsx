import React, { useEffect, useState, useRef } from 'react';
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
  Search,
  Layers,
  MapPin,
  User,
  Phone,
  ArrowRight,
  Compass,
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import StatusBadge from './StatusBadge';
import { CATEGORY_LABEL } from '../utils/categories';
import { demoMode } from '../services/config';

const DefaultIcon = L.icon({
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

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

function FitBounds({ reports, selected, mapTarget }) {
  const map = useMap();
  const hasFittedRef = useRef(false);

  useEffect(() => {
    if (selected && selected.location?.coordinates?.length === 2) {
      map.flyTo([selected.location.coordinates[1], selected.location.coordinates[0]], 16, {
        duration: 0.9,
      });
      return;
    }

    if (mapTarget && mapTarget.lat && mapTarget.lng) {
      map.flyTo([mapTarget.lat, mapTarget.lng], mapTarget.zoom || 13, { duration: 0.9 });
      return;
    }

    if (hasFittedRef.current) return;

    const validReports = (reports || []).filter(
      (r) => r.location?.coordinates && r.location.coordinates.length === 2
    );
    if (validReports.length === 0) return;

    hasFittedRef.current = true;
    const bounds = L.latLngBounds(
      validReports.map((r) => [r.location.coordinates[1], r.location.coordinates[0]])
    );
    map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
  }, [selected?._id, mapTarget, reports, map]);

  return null;
}

const DEFAULT_CENTER = demoMode ? [18.5204, 73.8567] : [19.076, 72.877];

const QUICK_DISTRICTS = [
  { label: 'Palghar', lat: 19.6967, lng: 72.765, zoom: 13 },
  { label: 'Vasai-Virar', lat: 19.3833, lng: 72.825, zoom: 13 },
  { label: 'Thane', lat: 19.2183, lng: 72.9781, zoom: 13 },
  { label: 'Mumbai', lat: 19.076, lng: 72.8777, zoom: 13 },
];

const DEPT_COLORS = {
  Roads: '#1D4ED8',
  Electrical: '#D97706',
  Sanitation: '#059669',
  Water: '#0F766E',
  General: '#0B1F3A',
};

export default function ReportMap({
  reports,
  authorities = [],
  selected,
  onSelect,
  mapTarget,
  onMapSearch,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [localTarget, setLocalTarget] = useState(null);
  const [showWards, setShowWards] = useState(true);

  useEffect(() => {
    if (selected) {
      setLocalTarget(null);
    }
  }, [selected?._id]);

  const validReports = (reports || []).filter(
    (r) => r.location?.coordinates && r.location.coordinates.length === 2
  );

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!searchQuery.trim()) return;

    const q = searchQuery.toLowerCase().trim();
    const matched = validReports.find(
      (r) =>
        r.address?.toLowerCase().includes(q) ||
        r.authorityId?.name?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q)
    );

    if (matched) {
      setLocalTarget({
        lat: matched.location.coordinates[1],
        lng: matched.location.coordinates[0],
        zoom: 15,
      });
      onSelect?.(matched);
      return;
    }

    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          searchQuery.trim()
        )}&limit=5&countrycodes=in`,
        {
          headers: {
            'User-Agent': 'FixMyCity-AdminPortal/1.0 (contact: support@fixmycity.in)',
            Accept: 'application/json',
          },
        }
      );
      const data = await res.json();
      if (data && data.length > 0) {
        const item = data[0];
        setLocalTarget({
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon),
          zoom: 13,
        });
        onMapSearch?.(searchQuery.trim());
      }
    } catch (err) {
      console.log('Map geocoding failed', err);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="w-full h-full relative">
      {/* Floating Search & District Jumps (positioned cleanly above map tiles, zero zoom-control overlap) */}
      <div className="absolute top-3 left-3 right-3 z-[1001] flex items-center gap-2 flex-wrap pointer-events-none">
        <form
          onSubmit={handleSearch}
          className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-xl shadow-md border border-slate-200 p-1.5 flex items-center gap-2"
        >
          <Search className="w-3.5 h-3.5 text-slate-400 ml-1.5 shrink-0" />
          <input
            type="text"
            placeholder="Jump to locality or address..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="text-xs outline-none w-44 sm:w-52 font-medium text-slate-800 placeholder-slate-400 py-1 bg-transparent"
          />
          <button
            type="submit"
            disabled={searching}
            className="bg-[#0B1F3A] text-white text-[10px] font-bold uppercase px-3 py-1.5 rounded-lg hover:bg-[#132E53] transition disabled:opacity-50 cursor-pointer shrink-0"
          >
            {searching ? '...' : 'Jump'}
          </button>
        </form>

        <div className="pointer-events-auto hidden md:flex items-center gap-1 bg-white/95 backdrop-blur-md p-1 rounded-xl shadow-md border border-slate-200">
          {QUICK_DISTRICTS.map((d) => (
            <button
              key={d.label}
              type="button"
              onClick={() => setLocalTarget({ lat: d.lat, lng: d.lng, zoom: d.zoom })}
              className="text-[11px] font-bold px-2.5 py-1 rounded-lg text-slate-700 hover:bg-slate-100 hover:text-[#0B1F3A] transition cursor-pointer"
            >
              {d.label}
            </button>
          ))}
          {authorities.length > 0 && (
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
          authorities.map((auth) => {
            const ring = auth.boundary?.coordinates?.[0];
            if (!Array.isArray(ring) || ring.length < 3) return null;
            const positions = ring.map(([lng, lat]) => [lat, lng]);
            const color = DEPT_COLORS[auth.department] || '#0B1F3A';
            return (
              <Polygon
                key={auth._id}
                positions={positions}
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
                    {auth.name} ({auth.department})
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
