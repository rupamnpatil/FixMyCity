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
 * Evaluates all intersecting polygons, prefers the category's department (or General),
 * and breaks ties by picking the smallest-area boundary.
 */
exports.findAuthorityForLocation = async (lng, lat, category = null) => {
  const point = { type: 'Point', coordinates: [lng, lat] };
  const matches = await Authority.find({
    boundary: { $geoIntersects: { $geometry: point } },
  }).lean();

  if (!matches || matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  const expectedDept = category ? CATEGORY_DEPARTMENT[category] || 'General' : null;

  const ranked = matches.sort((a, b) => {
    if (expectedDept) {
      const rankDept = (dept) =>
        dept === expectedDept ? 0 : dept === 'General' ? 1 : 2;
      const diff = rankDept(a.department) - rankDept(b.department);
      if (diff !== 0) return diff;
    }
    return computePolygonArea(a.boundary?.coordinates) - computePolygonArea(b.boundary?.coordinates);
  });

  return ranked[0];
};

/**
 * Check for an existing active duplicate report of the same category within `radiusMeters`.
 * Default radius increased to 50m to account for urban GPS drift.
 */
exports.findDuplicateReport = async (Report, lng, lat, category, radiusMeters = 50) => {
  return Report.findOne({
    category,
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
