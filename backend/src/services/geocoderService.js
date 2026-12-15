const base = (process.env.GEOCODER_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
const usesPublicGeocoder = new URL(base).hostname === 'nominatim.openstreetmap.org';
let nextSlot = 0;

async function fetchGeocoder(path) {
  if (usesPublicGeocoder) {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    if (slot - now > 3000) throw new Error('Geocoder is busy');
    nextSlot = slot + 1100;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
  }
  const response = await fetch(`${base}${path}`, {
    headers: {
      'User-Agent': process.env.GEOCODER_USER_AGENT || 'FixMyCity-CivicPlatform/1.0',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error(`Geocoder returned ${response.status}`);
  return response.json();
}

const cityTypes = new Set(['city', 'town', 'municipality']);
const cityRecord = (row) => row?.osm_type === 'relation' && /^\d{1,15}$/.test(String(row.osm_id))
  && row.category === 'boundary' && row.type === 'administrative' && cityTypes.has(row.addresstype)
  && row.address?.country_code === 'in' && typeof row.display_name === 'string';
const referencePattern = /^R\d{1,15}$/;
const boundaries = new Map();

async function searchCityBoundaries(query) {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', countrycodes: 'in', featureType: 'city', addressdetails: '1', limit: '15' });
  const rows = await fetchGeocoder(`/search?${params}`);
  if (!Array.isArray(rows)) throw new Error('Invalid city search response');
  return rows.filter(cityRecord).map((row) => ({ id: `R${row.osm_id}`, label: row.display_name }));
}

async function getCityBoundary(reference) {
  const cached = boundaries.get(reference);
  if (cached?.expires > Date.now()) return cached.boundary;
  const params = new URLSearchParams({ osm_ids: reference, format: 'jsonv2', addressdetails: '1', polygon_geojson: '1', polygon_threshold: '0.00005' });
  const rows = await fetchGeocoder(`/lookup?${params}`);
  if (!Array.isArray(rows)) throw new Error('Invalid city boundary response');
  const row = rows.find((entry) => cityRecord(entry) && `R${entry.osm_id}` === reference);
  const geometry = normalizeCityGeometry(row?.geojson);
  if (!geometry) return null;
  const boundary = { id: reference, label: row.display_name, geometry };
  if (boundaries.size >= 25) boundaries.delete(boundaries.keys().next().value);
  boundaries.set(reference, { boundary, expires: Date.now() + 10 * 60_000 });
  return boundary;
}

function normalizeCityGeometry(geometry) {
  if (!['Polygon', 'MultiPolygon'].includes(geometry?.type) || !Array.isArray(geometry.coordinates)) return null;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let points = 0;
  const valid = polygons.length && polygons.every((polygon) => Array.isArray(polygon) && polygon.length && polygon.every((ring) => {
    if (!Array.isArray(ring) || ring.length < 4) return false;
    points += ring.length;
    return points <= 12000 && ring.every((point) => Array.isArray(point) && point.length === 2
      && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90)
      && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
  }));
  return valid ? { type: geometry.type, coordinates: geometry.coordinates } : null;
}

module.exports = { fetchGeocoder, usesPublicGeocoder, searchCityBoundaries, getCityBoundary, referencePattern, normalizeCityGeometry };
