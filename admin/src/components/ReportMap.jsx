import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Polygon, Popup, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet';
import { ChevronDown, Layers, Scan } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import LocationSearch from './LocationSearch';
import StatusBadge from './StatusBadge';
import { useLanguage } from '../context/LanguageContext';
import { demoMode } from '../services/config';
import { departmentColors } from '../utils/departments';

const STATUS_COLOR = {
  submitted: '#a95308',
  assigned: '#1d4ed8',
  in_progress: '#6d28d9',
  resolved: '#087257',
  rejected: '#bc2543',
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

const DEFAULT_CENTER = demoMode ? [18.5204, 73.8567] : [19.076, 72.877];

function pinIcon(reports, selectedId) {
  const grouped = reports.length > 1;
  const report = reports[0];
  const color = grouped ? '#20463d' : STATUS_COLOR[report.status] || '#475569';
  const label = grouped ? reports.length : CATEGORY_CODE[report.category] || 'OT';
  const active = reports.some(({ _id }) => _id === selectedId);
  const priority = !grouped && report.priority === 'high';
  return L.divIcon({
    className: 'atlas-report-marker',
    html: '<span class="atlas-report-pin" data-active="' + active + '" data-priority="' + priority + '" style="--pin-color:' + color + '">' + label + '</span>',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

function reportPosition(report) {
  const coordinates = report.location?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  const [lng, lat] = coordinates;
  return Number.isFinite(lng) && Math.abs(lng) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90 ? [lat, lng] : null;
}

function MapViewport({ queueKey, pinBounds, wardBounds, target }) {
  const map = useMap();
  const fittedQueue = useRef(null);
  const handledTarget = useRef(null);

  useEffect(() => {
    let frame;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ animate: false, debounceMoveend: true }));
    });
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map]);

  useEffect(() => {
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fit = (bounds, maxZoom) => map.fitBounds(bounds, { padding: [30, 30], maxZoom, animate });

    if (target && handledTarget.current !== target) {
      handledTarget.current = target;
      fittedQueue.current = queueKey;
      if (target.bounds) fit(target.bounds, target.maxZoom);
      else map.setView(target.position, target.zoom, { animate });
      return;
    }

    const bounds = pinBounds || wardBounds;
    if (queueKey === null || fittedQueue.current === queueKey || !bounds) return;
    fittedQueue.current = queueKey;
    fit(bounds, pinBounds ? 16 : 12);
  }, [map, queueKey, pinBounds, wardBounds, target]);

  return null;
}

export default function ReportMap({ reports, authorities, selected, onSelect, queueKey, loading }) {
  const { t, locale, getCategoryLabel } = useLanguage();
  const [target, setTarget] = useState(null);
  const [showWards, setShowWards] = useState(false);
  const [wardKey, setWardKey] = useState('');
  const [basemapError, setBasemapError] = useState(false);
  const tileFailed = useRef(false);
  const mapTools = useRef(null);
  const points = useMemo(() => reports.flatMap((report) => {
    const position = reportPosition(report);
    return position ? [{ report, position }] : [];
  }), [reports]);
  const markers = useMemo(() => {
    const locations = new Map();
    for (const { report, position } of points) {
      const key = position.join(',');
      if (!locations.has(key)) locations.set(key, { key, position, reports: [] });
      locations.get(key).reports.push(report);
    }
    return [...locations.values()];
  }, [points]);
  const wards = useMemo(() => {
    const unique = new Map();
    for (const authority of authorities) {
      const ring = authority.boundary?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const key = String(authority.wardId || authority._id);
      if (authority.wardId && unique.has(key)) continue;
      const positions = ring.map(([lng, lat]) => [lat, lng]);
      unique.set(key, { key, label: authority.wardName || authority.name, department: authority.department, positions });
    }
    return [...unique.values()].sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [authorities, locale]);
  const pinBounds = useMemo(() => points.length ? L.latLngBounds(points.map(({ position }) => position)) : null, [points]);
  const wardBounds = useMemo(() => wards.length ? L.latLngBounds(wards.flatMap(({ positions }) => positions)) : null, [wards]);

  useEffect(() => {
    const dismissOutside = (event) => {
      const tools = mapTools.current;
      if (tools?.open && !tools.contains(event.target)) tools.open = false;
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, []);

  const findLocal = useCallback((query) => {
    const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean);
    return points.filter(({ report }) => {
      const text = [report.address, report.authorityId?.name, report.description, getCategoryLabel(report.category)].join(' ').toLowerCase();
      return words.length && words.every((word) => text.includes(word));
    }).slice(0, 5).map(({ report, position }) => ({
      id: report._id,
      label: report.address ? report.description + ' · ' + report.address : report.description,
      report,
      position,
    }));
  }, [points, getCategoryLabel]);

  const jumpToWard = (key) => {
    setWardKey(key);
    const ward = wards.find((item) => item.key === key);
    if (ward) setTarget({ bounds: L.latLngBounds(ward.positions), maxZoom: 15 });
  };

  const closeMapTools = () => {
    const tools = mapTools.current;
    if (!tools?.open) return;
    tools.open = false;
    tools.querySelector('summary')?.focus();
  };

  const fitReports = () => {
    if (!pinBounds) return;
    setWardKey('');
    setTarget({ bounds: pinBounds, maxZoom: 16 });
  };

  return <div className="atlas-report-map">
    <div className="atlas-report-map-toolbar">
      <div className="atlas-report-map-search">
        <LocationSearch compact label={t('staff.mapSearch')} placeholder={t('staff.mapPlaceHint')} findLocal={findLocal} onSelect={(result) => {
          setWardKey('');
          setTarget({ position: result.position || [result.lat, result.lng], zoom: result.report ? 16 : 14 });
          if (result.report) onSelect(result.report);
        }} />
      </div>
      <div className="atlas-report-map-actions">
        {wards.length > 0 && <details ref={mapTools} className="atlas-map-tools" onKeyDown={(event) => {
          if (event.key === 'Escape' && mapTools.current?.open && event.target.tagName !== 'SELECT') {
            event.stopPropagation();
            closeMapTools();
          }
        }}>
          <summary className="civic-button civic-button--secondary list-none [&::-webkit-details-marker]:hidden" aria-label={t('staff.mapTools')} title={t('staff.mapTools')}>
            <Layers size={15} aria-hidden="true" /><span className="hidden md:inline">{t('staff.mapTools')}</span>
            <ChevronDown size={13} className="hidden md:block" aria-hidden="true" />
          </summary>
          <div className="atlas-map-tools-panel">
            <label className="text-sm font-semibold">
              {t('staff.jumpToWard')}
              <select className="atlas-ward-input mt-1" value={wards.some(({ key }) => key === wardKey) ? wardKey : ''}
                onChange={(event) => { jumpToWard(event.target.value); closeMapTools(); }}>
                <option value="" disabled>{t('staff.jumpToWard')}</option>
                {wards.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="civic-button civic-button--secondary" aria-pressed={showWards}
              onClick={() => { setShowWards((open) => !open); closeMapTools(); }}>
              <Layers size={15} aria-hidden="true" />{t('staff.wardBoundaries')}
            </button>
          </div>
        </details>}
        <button type="button" className="civic-button civic-button--secondary" onClick={fitReports} disabled={!pinBounds}
          aria-label={t('staff.fitReports')} title={t('staff.fitReports')}>
          <Scan size={15} aria-hidden="true" /><span className="hidden md:inline">{t('staff.fitReports')}</span>
        </button>
      </div>
    </div>

    <div className="atlas-report-map-canvas">
      <MapContainer center={DEFAULT_CENTER} zoom={11} zoomControl={false} scrollWheelZoom={false} className="size-full">
        <ZoomControl position="bottomright" />
        <TileLayer
          url={import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
          attribution={import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors'}
          eventHandlers={{
            loading: () => { tileFailed.current = false; },
            tileerror: () => { tileFailed.current = true; },
            load: () => setBasemapError(tileFailed.current),
          }}
        />
        <MapViewport queueKey={queueKey} pinBounds={pinBounds} wardBounds={wardBounds} target={target} />

        {showWards && wards.map(({ key, label, department, positions }) => {
          const color = departmentColors[department] || '#20463d';
          return <Polygon key={key} positions={positions} pathOptions={{ color, weight: 2, fillOpacity: 0.07 }}>
            <Tooltip sticky>{label}</Tooltip>
          </Polygon>;
        })}

        {markers.map(({ key, position, reports: atLocation }) => {
          const grouped = atLocation.length > 1;
          const label = grouped ? t('staff.mapSameLocation', { count: atLocation.length.toLocaleString(locale) }) : atLocation[0].description;
          return <Marker key={key} position={position} title={label} icon={pinIcon(atLocation, selected?._id)}
            eventHandlers={grouped ? undefined : { click: () => onSelect(atLocation[0]) }}>
            {grouped && <Popup>
              <p className="font-bold">{label}</p>
              <ul className="max-h-48 divide-y divide-slate-200 overflow-y-auto">
                {atLocation.map((report) => <li key={report._id}>
                  <button type="button" className="w-full cursor-pointer py-2 text-start hover:text-emerald-800" onClick={() => onSelect(report)}>
                    <span className="block font-semibold">{report.description}</span>
                    <StatusBadge status={report.status} compact />
                  </button>
                </li>)}
              </ul>
            </Popup>}
          </Marker>;
        })}
      </MapContainer>
    </div>
    <p className="atlas-report-map-caption" role="status">
      <span>{loading ? t('common.loading') : queueKey === null ? t('staff.mapReportsUnavailable') : points.length
        ? t('staff.mapReportCount', { count: points.length.toLocaleString(locale) })
        : t('staff.mapNoReports')}</span>
      {basemapError && <span className="atlas-report-map-warning">{t('staff.mapTilesUnavailable')}</span>}
    </p>
  </div>;
}
