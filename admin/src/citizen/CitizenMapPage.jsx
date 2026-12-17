import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, LoaderCircle, Plus, MapPin } from 'lucide-react';
import client from '../api/client';
import useSocket from '../hooks/useSocket';
import { demoMode } from '../services/config';
import { useLanguage } from '../context/LanguageContext';
import { CATEGORY_EMOJI, STATUS_COLORS } from '../utils/civicConstants';
import { issueLocationIcon } from '../utils/issueLocationIcon';

function ClickPinHandler({ onSelect }) {
  useMapEvents({
    click(e) {
      onSelect([e.latlng.lat, e.latlng.lng]);
    },
  });
  return null;
}

function CurrentLocation({ position }) {
  const map = useMap();

  useEffect(() => {
    map.setView(position, Math.max(16, map.getZoom()), { animate: false });
  }, [map, position]);

  return <CircleMarker center={position} radius={9} interactive={false} className="civic-current-location"
    pathOptions={{ color: '#fff', weight: 3, fillColor: '#1d4ed8', fillOpacity: 1 }} />;
}

function ReportMarkers({ reports, getCategoryLabel, getStatusLabel, fitReports }) {
  const { t } = useLanguage();
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const [zoom, setZoom] = useState(() => map.getZoom());
  const fitted = useRef(false);
  useEffect(() => {
    if (!fitReports || fitted.current || !reports.length) return;
    fitted.current = true;
    const points = reports.map(({ location }) => [location.coordinates[1], location.coordinates[0]]);
    map.fitBounds(points, { padding: [32, 32], maxZoom: 15, animate: false });
  }, [fitReports, map, reports]);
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
          <Link to={`/app/ticket/${report._id}`} className="block font-bold">{t('citizenUI.openReport')}</Link>
        </div>
      </Popup>
    </CircleMarker>;
  });
}

export default function CitizenMapPage() {
  const { t, getCategoryLabel, getStatusLabel } = useLanguage();
  const navigate = useNavigate();
  const [reports, setReports] = useState([]);
  const [draftPin, setDraftPin] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [gpsPosition, setGpsPosition] = useState(null);
  const [gpsStatus, setGpsStatus] = useState('');
  const gpsRequest = useRef(null);

  useEffect(() => () => gpsRequest.current?.abort(), []);

  const useCurrentLocation = () => {
    if (!window.isSecureContext || !navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }
    gpsRequest.current?.abort();
    const request = new AbortController();
    gpsRequest.current = request;
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request.signal.aborted) return;
        setGpsPosition([coords.latitude, coords.longitude]);
        setGpsStatus('located');
      },
      (error) => {
        if (!request.signal.aborted) setGpsStatus(error.code === 1 ? 'denied' : 'failed');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const loadReports = useCallback(() => {
    client
      .get('/reports/my')
      .then((res) => {
        setReports(res.data?.reports || []);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));
  }, []);
  useEffect(loadReports, [loadReports]);
  useSocket(
    loadReports,
    loadReports,
    ({ id }) => setReports((current) => current.filter((item) => item._id !== id)),
  );

  const valid = reports.filter(
    (r) => Array.isArray(r.location?.coordinates) && r.location.coordinates.length === 2
  );

  return (
    <div className="space-y-3">
      <div className="civic-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h1 className="civic-page-heading">{t('nav.map')}</h1>
          <p className="civic-subtitle mt-1">
            {t(demoMode ? 'citizenUI.mapIntro' : 'citizenUI.mapBrowseIntro')}
          </p>
        </div>
        <div className="hidden lg:block">
          <Link to="/app/report" className="civic-button civic-button--primary">
            <Plus className="w-4 h-4" />
            <span>{t('citizenUI.newReport')}</span>
          </Link>
        </div>
      </div>

      {loadError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t('citizenUI.markersError')}{' '}
        <button type="button" className="font-bold underline" onClick={loadReports}>{t('myReports.retry')}</button></p>}
      <div className="civic-panel relative isolate h-[68dvh] overflow-hidden">
        <button type="button" onClick={useCurrentLocation} disabled={gpsStatus === 'locating'}
          className="absolute top-3 right-3 z-[500] inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-sm font-bold text-emerald-900 shadow-sm hover:bg-emerald-50 disabled:opacity-75">
          {gpsStatus === 'locating' ? <LoaderCircle size={17} className="motion-safe:animate-spin" aria-hidden="true" />
            : <Crosshair size={17} aria-hidden="true" />}
          {t(gpsStatus === 'locating' ? 'liveMap.locating' : 'reportForm.gpsBtn')}
        </button>
        <MapContainer
          center={demoMode ? [18.5204, 73.8567] : [22.5, 79]}
          zoom={demoMode ? 12 : 4}
          className="z-0"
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
          {demoMode && <ClickPinHandler onSelect={setDraftPin} />}

          <ReportMarkers reports={valid} fitReports={!demoMode && !gpsStatus} getCategoryLabel={getCategoryLabel} getStatusLabel={getStatusLabel} />
          {gpsPosition && <CurrentLocation position={gpsPosition} />}

          {draftPin && (
            <Marker position={draftPin} icon={issueLocationIcon}>
              <Popup>
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#0B1F3A] m-0 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>{t('citizenUI.selectedLocation')}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/app/report?lat=${draftPin[0]}&lng=${draftPin[1]}`)
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#0B1F3A] text-white text-[11px] font-extrabold cursor-pointer"
                  >
                    {t('citizenUI.reportHere')} →
                  </button>
                </div>
              </Popup>
            </Marker>
          )}
        </MapContainer>
      </div>
      {gpsStatus && gpsStatus !== 'locating' && (
        <p role="status" className="civic-panel px-3 py-2 text-sm text-slate-700">{t(`liveMap.${gpsStatus}`)}</p>
      )}
    </div>
  );
}
