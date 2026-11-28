import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Plus, MapPin } from 'lucide-react';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { demoMode } from '../services/config';
import { useLanguage } from '../context/LanguageContext';
import { CATEGORY_EMOJI, STATUS_COLORS } from '../utils/civicConstants';

function ClickPinHandler({ onSelect }) {
  useMapEvents({
    click(e) {
      onSelect([e.latlng.lat, e.latlng.lng]);
    },
  });
  return null;
}

function ReportMarkers({ reports, getCategoryLabel, getStatusLabel }) {
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const [zoom, setZoom] = useState(() => map.getZoom());
  const groups = useMemo(() => {
    const cells = new Map();
    for (const report of reports) {
      const [lng, lat] = report.location.coordinates;
      const { x, y } = map.project([lat, lng], zoom);
      const key = zoom >= 17 ? report._id : `${Math.floor(x / 55)}:${Math.floor(y / 55)}`;
      const group = cells.get(key) || [];
      group.push(report);
      cells.set(key, group);
    }
    return [...cells.entries()];
  }, [reports, zoom, map]);
  return groups.map(([key, group]) => {
    const [lng, lat] = group[0].location.coordinates;
    if (group.length > 1) {
      const center = group.reduce(([sumLat, sumLng], item) => [sumLat + item.location.coordinates[1] / group.length, sumLng + item.location.coordinates[0] / group.length], [0, 0]);
      return <CircleMarker key={key} center={center} radius={16} pathOptions={{ color: '#fff', weight: 2, fillColor: '#1d4ed8', fillOpacity: 1 }}>
        <Tooltip permanent direction="center" opacity={1} className="civic-cluster">{group.length}</Tooltip>
        <Popup><ul className="space-y-2">{group.map((item) => <li key={item._id}><Link to={`/app/ticket/${item._id}`} className="font-semibold">{item.description}</Link></li>)}</ul></Popup>
      </CircleMarker>;
    }
    const report = group[0];
    return <CircleMarker key={key} center={[lat, lng]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: STATUS_COLORS[report.status] || '#475569', fillOpacity: 1 }}>
      <Popup>
        <div className="min-w-44 space-y-1">
          {report.photoUrl && <img src={report.photoUrl} alt="" className="h-20 w-full rounded object-cover" loading="lazy" />}
          <p className="m-0 text-sm font-bold">{CATEGORY_EMOJI[report.category]} {getCategoryLabel(report.category)}</p>
          <p className="m-0 text-sm">{getStatusLabel(report.status)}</p>
          <Link to={`/app/ticket/${report._id}`} className="block font-bold">Open report</Link>
        </div>
      </Popup>
    </CircleMarker>;
  });
}

export default function CitizenMapPage() {
  const { getCategoryLabel, getStatusLabel } = useLanguage();
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [draftPin, setDraftPin] = useState(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    client
      .get('/reports/feed?limit=120')
      .then((res) => setReports(res.data?.reports || []))
      .catch(() => setLoadError(true));
  }, []);
  useSocket(
    (report) => setReports((current) => [report, ...current.filter((item) => item._id !== report._id)]),
    (report) => setReports((current) => current.map((item) => item._id === report._id ? report : item)),
    ({ id }) => setReports((current) => current.filter((item) => item._id !== id)),
  );

  const valid = reports.filter(
    (r) => Array.isArray(r.location?.coordinates) && r.location.coordinates.length === 2
  );

  return (
    <div className="space-y-3">
      <div className="civic-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h1 className="civic-page-heading">Live Civic Map</h1>
          <p className="civic-subtitle mt-1">
            Click any marker to inspect a report, or click anywhere on the map to pin a new issue.
          </p>
        </div>
        <Link
          to="/app/report"
          className="civic-button civic-button--primary"
        >
          <Plus className="w-4 h-4" />
          <span>New Report</span>
        </Link>
      </div>

      {loadError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Report markers could not load. The map can still be used to select a report location.</p>}
      <div className="civic-panel relative isolate h-[68dvh] overflow-hidden">
        <MapContainer
          center={demoMode ? [18.5204, 73.8567] : [19.4, 72.82]}
          zoom={demoMode ? 12 : 10}
          style={{ width: '100%', height: '100%' }}
        >
          <TileLayer
            url={
              import.meta.env.VITE_MAP_TILE_URL ||
              'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
            }
            attribution={
              import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors'
            }
          />
          <ClickPinHandler onSelect={setDraftPin} />

          <ReportMarkers reports={valid} getCategoryLabel={getCategoryLabel} getStatusLabel={getStatusLabel} />

          {draftPin && (
            <Marker position={draftPin}>
              <Popup>
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#0B1F3A] m-0 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>Pinned Location</span>
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/app/report?lat=${draftPin[0]}&lng=${draftPin[1]}`)
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#0B1F3A] text-white text-[11px] font-extrabold cursor-pointer"
                  >
                    Report Issue Here →
                  </button>
                </div>
              </Popup>
            </Marker>
          )}
        </MapContainer>
      </div>
    </div>
  );
}
