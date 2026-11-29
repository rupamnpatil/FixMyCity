const Authority = require('../models/Authority');

const CATEGORY_DEPARTMENT = {
  pothole: 'Roads',
  traffic_signal: 'Electrical',
  streetlight: 'Electrical',
  sanitation: 'Sanitation',
  tree: 'Sanitation',
  water: 'Water',
  drainage: 'Water',
  stray_animals: 'General',
  vandalism: 'General',
  other: 'General',
};

/**
 * Shoelace polygon area on lon/lat coordinates — used as a deterministic
 * tie-breaker so smaller, more specific wards win over large overlapping regions.
 */
const computePolygonArea = (rings) => {
  const outer = Array.isArray(rings) ? rings[0] : null;
  if (!Array.isArray(outer) || outer.length < 3) return Number.MAX_SAFE_INTEGER;
  let area = 0;
  for (let i = 0; i < outer.length - 1; i += 1) {
    const [x1, y1] = outer[i];
    const [x2, y2] = outer[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area / 2);
};

/**
 * Find the best matching municipal authority whose boundary contains the given point.
 * A category can use its matching department or a General intake zone.
 * An unrelated department leaves the report for manual routing.
 */
const resolveAuthorityForLocation = async (lng, lat, category = null) => {
  const point = { type: 'Point', coordinates: [lng, lat] };
  const department = category ? (Object.hasOwn(CATEGORY_DEPARTMENT, category) ? CATEGORY_DEPARTMENT[category] : 'General') : null;
  const matches = await Authority.find({
    boundary: { $geoIntersects: { $geometry: point } },
  }).lean();

  if (!matches?.length) return { authority: null, department, reason: 'outside_coverage' };

  const ranked = matches
    .filter((entry) => !department || entry.department === department || entry.department === 'General')
    .sort((a, b) => {
      if (department && a.department !== b.department) return a.department === department ? -1 : 1;
      return computePolygonArea(a.boundary?.coordinates) - computePolygonArea(b.boundary?.coordinates)
        || String(a._id).localeCompare(String(b._id));
    });

  const authority = ranked[0] || null;
  const reason = !authority ? 'no_department'
    : !department ? 'location'
    : authority.department === department ? 'matched_department' : 'general_fallback';
  return { authority, department, reason };
};

exports.resolveAuthorityForLocation = resolveAuthorityForLocation;
exports.findAuthorityForLocation = async (lng, lat, category) =>
  (await resolveAuthorityForLocation(lng, lat, category)).authority;

/**
 * Check for an existing active duplicate report of the same category within `radiusMeters`.
 * Default radius increased to 50m to account for urban GPS drift.
 */
exports.findDuplicateReport = async (Report, lng, lat, category, radiusMeters = 50, authorityId) => {
  return Report.findOne({
    category,
    ...(authorityId !== undefined && { authorityId }),
    status: { $in: ['submitted', 'assigned', 'in_progress'] },
    location: {
      $near: {
        $geometry: { type: 'Point', coordinates: [lng, lat] },
        $maxDistance: radiusMeters,
      },
    },
  });
};

exports.CATEGORY_DEPARTMENT = CATEGORY_DEPARTMENT;
exports.computePolygonArea = computePolygonArea;
