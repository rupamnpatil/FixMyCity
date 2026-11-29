import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  Camera,
  CircleCheck,
  Crosshair,
  ImagePlus,
  MapPin,
  Search,
  AlertTriangle,
  ThumbsUp,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import client from '../api/client';
import { demoMode } from '../services/config';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { CATEGORIES, isReportCategory, readReportPosition } from '../utils/civicConstants';
import { issueLocationIcon } from '../utils/issueLocationIcon';

const defaultMapCenter = demoMode ? [18.5099, 73.8081] : [19.6967, 72.765];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Compress phone camera images client-side via <canvas> (max 1600px) so 5-10 MB
 * uploads shrink under ~400 KB and respect backend 5 MB limits reliably.
 */
const compressImageFile = async (file) => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
};

function PinPicker({ position, onChange }) {
  useMapEvents({
    click(e) {
      onChange([e.latlng.lat, e.latlng.lng]);
    },
  });
  return position ? (
    <Marker
      position={position}
      icon={issueLocationIcon}
      draggable
      eventHandlers={{
        dragend(e) {
          const ll = e.target.getLatLng();
          onChange([ll.lat, ll.lng]);
        },
      }}
    />
  ) : null;
}

function Recenter({ center }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.flyTo(center, 16, { duration: 0.6 });
    }
  }, [center, map]);
  return null;
}

export default function CitizenReportPage() {
  const { user } = useAuth();
  const { t, getCategoryLabel } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const linkedLocation = { lat: searchParams.get('lat'), lng: searchParams.get('lng') };

  const initialCategory = searchParams.get('category');
  const [category, setCategory] = useState(() => isReportCategory(initialCategory) ? initialCategory : 'pothole');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [position, setPosition] = useState(() => readReportPosition(linkedLocation.lat, linkedLocation.lng));
  const [flyTarget, setFlyTarget] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [originalSize, setOriginalSize] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [locationSearchFeedback, setLocationSearchFeedback] = useState('');
  const [nearbyMatch, setNearbyMatch] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const locationSearchInput = useRef(null);
  const addressLookup = useRef(null);
  const addressEdited = useRef(false);
  const pinRevision = useRef(0);
  useEffect(() => {
    if (!photoFile) return;
    const url = URL.createObjectURL(photoFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);
  useEffect(() => () => { pinRevision.current += 1; }, []);
  useEffect(() => {
    if (!demoMode && import.meta.env.VITE_ADDRESS_AUTOCOMPLETE !== 'true') return;
    const q = searchQuery.trim();
    if (q.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      client.get('/reports/search/locations', { params: { q, autocomplete: 'true' }, signal: controller.signal })
        .then(({ data }) => {
          if (controller.signal.aborted) return;
          setSearchResults(data?.results || []);
          setLocationSearchFeedback(data?.results?.length ? '' : 'No matching locations.');
        })
        .catch((error) => {
          if (!controller.signal.aborted) setLocationSearchFeedback(error.response?.data?.message || 'Location suggestions could not load.');
        });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [searchQuery]);

  // Look up an address only after a pin is chosen.
  useEffect(() => {
    if (!position || addressEdited.current) return;
    const controller = new AbortController();
    addressLookup.current = controller;
    const [lat, lng] = position;
    client
      .get('/reports/reverse-geocode', { params: { lat, lng }, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && !addressEdited.current && res.data?.address) {
          setAddress(res.data.address);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [position]);

  // Pre-submit 50m duplicate detector
  useEffect(() => {
    if (!position) return;
    let active = true;
    const [lat, lng] = position;
    client
      .get(
        `/reports/nearby?lat=${lat}&lng=${lng}&radius=50&category=${category}&activeOnly=true`
      )
      .then((res) => {
        if (active) {
          setNearbyMatch(res.data?.reports?.[0] || null);
        }
      })
      .catch(() => {
        if (active) setNearbyMatch(null);
      });
    return () => {
      active = false;
    };
  }, [position, category]);

  const choosePosition = (next, label = '') => {
    pinRevision.current += 1;
    addressLookup.current?.abort();
    addressEdited.current = Boolean(label);
    setAddress(label);
    setNearbyMatch(null);
    setPosition(next);
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      return showToast('Geolocation is not supported by your browser.', 'error');
    }
    const revision = ++pinRevision.current;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (revision !== pinRevision.current) return;
        const next = [pos.coords.latitude, pos.coords.longitude];
        choosePosition(next);
        setFlyTarget(next);
        showToast('GPS location locked. Drag the pin if fine-tuning is needed.', 'success');
      },
      () => {
        if (revision !== pinRevision.current) return;
        showToast(
          'Unable to fetch browser GPS (requires HTTPS & location permission). Drag the pin or search below.',
          'error'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSearch = async () => {
    if (searchQuery.trim().length < 2) return;
    try {
      const res = await client.get(
        `/reports/search/locations?q=${encodeURIComponent(searchQuery.trim())}`
      );
      setSearchResults(res.data?.results || []);
      setLocationSearchFeedback(res.data?.results?.length ? '' : 'No matching locations.');
    } catch {
      showToast('Location search unavailable.', 'error');
    }
  };

  const handlePhotoSelect = async (e) => {
    const file = e.currentTarget.files?.[0];
    if (!file) return;
    e.currentTarget.value = '';
    setPhotoError('');
    setPreparingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      if (compressed.size > MAX_PHOTO_BYTES) {
        setPhotoError('reportForm.photoTooLarge');
        return;
      }
      setPhotoFile(compressed);
      setOriginalSize(file.size);
    } catch {
      setPhotoError('reportForm.photoError');
    } finally {
      setPreparingPhoto(false);
    }
  };

  const handleUpvoteExisting = async () => {
    if (!nearbyMatch || submitting) return;
    if (nearbyMatch.hasUpvoted || nearbyMatch.reporterId?._id === (user.id || user._id)) {
      navigate(`/app/ticket/${nearbyMatch._id}`);
      return;
    }
    setSubmitting(true);
    try {
      await client.post(`/reports/${nearbyMatch._id}/upvote`);
      showToast('Upvoted existing issue! Redirecting to ticket...', 'success');
      navigate(`/app/ticket/${nearbyMatch._id}`);
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to upvote.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (preparingPhoto || submitting) return;
    if (!position) {
      locationSearchInput.current?.focus();
      return showToast(t('reportForm.pinRequired'), 'error');
    }
    if (!photoFile) {
      return showToast('Please capture or choose a photo first.', 'error');
    }
    if (!description.trim()) {
      return showToast('Please describe the civic issue.', 'error');
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('category', category);
      fd.append('description', description.trim());
      fd.append('lat', String(position[0]));
      fd.append('lng', String(position[1]));
      fd.append('address', address.trim());
      fd.append('photo', photoFile);

      const res = await client.post('/reports', fd);
      showToast(
        res.data?.merged
          ? res.data.message || 'Corroboration added to nearby ticket!'
          : 'Report submitted and routed!',
        'success'
      );
      navigate(`/app/ticket/${res.data.report._id}`, { replace: true });
    } catch (err) {
      showToast(err.response?.data?.message || 'Submission failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (user && !user.isEmailVerified && !user.isPhoneVerified) {
    return (
      <div className="max-w-lg mx-auto bg-white rounded-2xl border border-amber-200 p-6 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
        <h2 className="text-lg font-black text-[#0B1F3A]">{t('feed.verifyBannerTitle')}</h2>
        <p className="text-xs text-slate-600">
          Email OTP verification helps keep municipal queues authentic and unlocks reporting +
          email status alerts.
        </p>
        <Link
          to="/verify-otp"
          state={{ action: 'report', category, location: linkedLocation }}
          className="inline-block px-6 py-3 rounded-xl bg-amber-600 text-white text-xs font-extrabold"
        >
          {t('feed.verifyBannerCta')}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="civic-report-form mx-auto grid max-w-6xl gap-4">
      <div className="civic-report-header py-2">
        <h1 className="civic-page-heading">{t('reportForm.title')}</h1>
        <p className="civic-subtitle mt-1">{t('reportForm.subtitle')}</p>
      </div>

      {/* Category */}
      <div className="civic-report-category civic-panel space-y-3 p-4 sm:p-5">
        <label className="block text-sm font-bold text-slate-700">
          {t('reportForm.categoryLabel')}
        </label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                if (category === c.id) return;
                setNearbyMatch(null);
                setCategory(c.id);
              }}
              aria-pressed={category === c.id}
              className={`min-h-11 p-2.5 rounded-xl border text-sm font-semibold text-left flex items-center gap-1.5 cursor-pointer transition ${
                category === c.id
                  ? 'bg-indigo-50 text-indigo-900 border-indigo-300'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
              }`}
            >
              <span>{c.emoji}</span>
              <span className="truncate">{getCategoryLabel(c.id)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Photo Upload */}
      <div className="civic-report-photo civic-panel space-y-3 p-4 sm:p-5" role="group" aria-labelledby="report-evidence-label">
        <p id="report-evidence-label" className="text-sm font-bold text-slate-700">
          {t('reportForm.photoLabel')}
        </p>
        <label className="relative flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/65 p-4 text-center transition-colors hover:border-emerald-500 hover:bg-emerald-50 focus-within:ring-2 focus-within:ring-emerald-700">
          {previewUrl ? <img src={previewUrl} alt={t('reportForm.photoPreview')} onError={() => setPreviewUrl('')} className="max-h-60 max-w-full rounded-xl object-contain" />
            : <ImagePlus size={26} className="text-emerald-800" aria-hidden="true" />}
          <span className="text-sm font-bold text-emerald-900">{t(photoFile ? 'reportForm.replacePhoto' : 'reportForm.choosePhoto')}</span>
          {!photoFile && <span className="text-xs text-slate-600">{t('reportForm.photoHint')}</span>}
          <input
            type="file"
            aria-label={t('reportForm.choosePhoto')}
            accept="image/*"
            onChange={handlePhotoSelect}
            disabled={preparingPhoto || submitting}
            className="absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-wait"
          />
        </label>
        <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-emerald-700">
          <Camera size={17} aria-hidden="true" /> {t('reportForm.takePhoto')}
          <input
            type="file"
            aria-label={t('reportForm.takePhoto')}
            accept="image/*"
            capture="environment"
            onChange={handlePhotoSelect}
            disabled={preparingPhoto || submitting}
            className="absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-wait"
          />
        </label>
        {preparingPhoto && <p role="status" className="text-sm text-slate-600">{t('reportForm.preparingPhoto')}</p>}
        {!preparingPhoto && photoFile && <p role="status" className="break-words text-sm text-slate-600">
          {t('reportForm.photoReady')}{!previewUrl && ` · ${photoFile.name}`} · {t('reportForm.photoSize')
            .replace('{original}', Math.ceil(originalSize / 1024)).replace('{upload}', Math.ceil(photoFile.size / 1024))}
        </p>}
        {photoError && <p role="alert" className="text-sm font-semibold text-red-700">{t(photoError)}</p>}
      </div>

      {/* Location + Interactive Pin */}
      <div className="civic-report-location civic-panel min-w-0 space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-sm font-bold text-slate-700">
            {t('reportForm.locationLabel')}
          </label>
          <button
            type="button"
            onClick={handleUseGps}
            className="inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 text-[#0F766E] border border-teal-200 text-xs font-extrabold cursor-pointer hover:bg-teal-100"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('reportForm.gpsBtn')}</span>
          </button>
        </div>

        <div role="status" className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm ${
          position ? 'border-teal-200 bg-teal-50 text-teal-900' : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}>
          {position ? <CircleCheck size={17} className="mt-0.5 shrink-0" aria-hidden="true" /> : <MapPin size={17} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <div className="min-w-0">
            <p className="font-bold">{t(position ? 'reportForm.pinSelected' : 'reportForm.noPin')}</p>
            {position ? (
              <p dir="ltr" className="text-xs tabular-nums">{position[0].toFixed(5)}, {position[1].toFixed(5)}</p>
            ) : <p className="text-xs leading-relaxed">{t('reportForm.pickPin')}</p>}
          </div>
        </div>

        <div className="flex gap-2">
          <input
            ref={locationSearchInput}
            type="search"
            aria-label="Search for a report location"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchResults([]);
              setLocationSearchFeedback('');
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleSearch())}
            placeholder="Search street, station, landmark..."
            className="min-h-10 min-w-0 flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base"
          />
          <button
            type="button"
            onClick={handleSearch}
            className="px-3.5 py-2 rounded-xl bg-[#0B1F3A] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Find</span>
          </button>
        </div>
        {locationSearchFeedback && <p role="status" className="text-sm text-slate-600">{locationSearchFeedback}</p>}

        {searchResults.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-40 overflow-y-auto">
            {searchResults.slice(0, 5).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  const next = [r.lat, r.lng];
                  choosePosition(next, r.label);
                  setFlyTarget(next);
                  setSearchQuery('');
                  setSearchResults([]);
                  setLocationSearchFeedback('');
                }}
                className="w-full text-left px-3 py-2 text-xs hover:bg-white cursor-pointer"
              >
                {r.label}
              </button>
            ))}
          </div>
        )}

        <div className="isolate h-64 overflow-hidden rounded-xl border border-slate-200 lg:h-72">
          <MapContainer
            center={position || defaultMapCenter}
            zoom={14}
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
            <Recenter center={flyTarget} />
            <PinPicker position={position} onChange={choosePosition} />
          </MapContainer>
        </div>

        {position && (
          <div className="space-y-1.5">
            <label htmlFor="report-address" className="block text-xs font-bold text-slate-700">{t('reportForm.addressLabel')}</label>
            <input
              id="report-address"
              type="text"
              value={address}
              onChange={(e) => {
                addressEdited.current = true;
                setAddress(e.target.value);
              }}
              placeholder={t('reportForm.addressPlaceholder')}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm"
            />
          </div>
        )}

        {/* Pre-submit duplicate alert */}
        {nearbyMatch && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 flex-1 min-w-[200px]">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-extrabold text-amber-900">
                  {t('reportForm.duplicateTitle')}
                </p>
                <p className="text-[11px] text-amber-800 line-clamp-1">
                  <Link to={`/app/ticket/${nearbyMatch._id}`} className="font-semibold underline">{nearbyMatch.description}</Link>
                </p>
                <p className="text-[10px] text-amber-700 mt-0.5">{t('reportForm.duplicateHint')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleUpvoteExisting}
              disabled={submitting}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
            >
              <ThumbsUp className="w-3.5 h-3.5" />
              <span>{nearbyMatch.hasUpvoted || nearbyMatch.reporterId?._id === (user.id || user._id) ? 'View existing ticket' : 'Upvote existing ticket'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Description */}
      <div className="civic-report-details civic-panel space-y-2 p-4 sm:p-5">
        <label className="block text-sm font-bold text-slate-700" htmlFor="report-description">
          {t('reportForm.descLabel')}
        </label>
        <textarea
          id="report-description"
          rows={4}
          required
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('reportForm.descPlaceholder')}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0B1F3A]"
        />
        <p className="text-right font-mono text-xs text-slate-600">{description.length}/500</p>
      </div>

      <button
        type="submit"
        disabled={submitting || preparingPhoto}
        className="civic-report-submit civic-button civic-button--primary w-full disabled:opacity-50"
      >
        <Send className="w-4 h-4" />
        <span>{submitting ? 'Uploading & Auto-Routing...' : nearbyMatch ? 'Submit as corroboration' : t('reportForm.submitBtn')}</span>
      </button>
    </form>
  );
}
