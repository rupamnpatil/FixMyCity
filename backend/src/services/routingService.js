const Authority = require('../models/Authority');
const Jurisdiction = require('../models/Jurisdiction');
const { CATEGORY_DEPARTMENT, departmentPriority } = require('../utils/departments');
const { reverseCityKeys, usesPublicGeocoder } = require('./geocoderService');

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
 * Keep existing department coverage available until the specialist team is configured.
 * An unrelated department leaves the report for manual routing.
 */
const resolveAuthorityForLocation = async (lng, lat, category = null, { includeMatchingWards = false, allowGeocoder = true } = {}) => {
  const point = { type: 'Point', coordinates: [lng, lat] };
  const priorities = departmentPriority(category);
  const department = priorities[0] ?? null;
  const matches = await Authority.find({
    wardId: null,
    boundary: { $geoIntersects: { $geometry: point } },
  }).lean();

  const diagnostics = includeMatchingWards ? { matchingWards: (matches || []).map(({ _id, name }) => ({ _id, name })) } : {};
  const linked = matches.filter(({ municipalityId }) => municipalityId);
  const municipalities = new Set(linked.map(({ municipalityId }) => String(municipalityId)));
  if (municipalities.size > 1) return { authority: null, department, reason: 'ambiguous_area', ...diagnostics };
  if (!linked.length) {
    let cities = await Jurisdiction.find({
      type: 'municipality',
      coverageBoundary: { $geoIntersects: { $geometry: point } },
    }).select('_id name').limit(2).lean();
    if (allowGeocoder && !cities.length && !usesPublicGeocoder && await Jurisdiction.exists({ locationKey: { $exists: true } })) {
      const locationKeys = await reverseCityKeys(lng, lat).catch(() => []);
      if (locationKeys.length) {
        cities = await Jurisdiction.find({ type: 'municipality', locationKey: { $in: locationKeys } }).select('_id name').limit(2).lean();
      }
    }
    if (cities.length > 1) return { authority: null, department, reason: 'ambiguous_area', ...diagnostics };
    if (cities.length === 1) return {
      authority: null, department, reason: 'city_queue', municipalityId: cities[0]._id, cityName: cities[0].name, ...diagnostics,
    };
    if (!matches.length) return { authority: null, department, reason: 'outside_coverage', ...diagnostics };
  }
  const candidateWards = linked.length ? linked : matches;
  const matchedWards = new Map(candidateWards.map((ward) => [String(ward._id), ward]));
  const teams = department ? await Authority.find({
    wardId: { $in: candidateWards.map(({ _id }) => _id) },
    department: { $in: priorities },
  }).lean() : [];
  const ranked = [...candidateWards, ...teams.filter((team) => matchedWards.has(String(team.wardId))).map((team) => ({
    ...team,
    boundary: matchedWards.get(String(team.wardId)).boundary,
    wardName: matchedWards.get(String(team.wardId)).name,
    municipalityId: matchedWards.get(String(team.wardId)).municipalityId,
  }))]
    .filter((entry) => !department || priorities.includes(entry.department))
    .sort((a, b) => {
      if (department && a.department !== b.department) return priorities.indexOf(a.department) - priorities.indexOf(b.department);
      return computePolygonArea(a.boundary?.coordinates) - computePolygonArea(b.boundary?.coordinates)
        || String(a._id).localeCompare(String(b._id));
    });

  const authority = ranked[0] || null;
  const reason = !authority ? 'no_department'
    : !department ? 'location'
    : authority.department === department ? 'matched_department'
    : authority.department === 'General' ? 'general_fallback' : 'department_fallback';
  const wardId = authority ? authority.wardId || authority._id : candidateWards.length === 1 ? candidateWards[0]._id : null;
  return { authority, department, reason, wardId, ...(linked.length ? { municipalityId: linked[0].municipalityId } : {}), ...diagnostics };
};

exports.resolveAuthorityForLocation = resolveAuthorityForLocation;
exports.findAuthorityForLocation = async (lng, lat, category) =>
  (await resolveAuthorityForLocation(lng, lat, category)).authority;

/**
 * Check for an existing active duplicate report of the same category within `radiusMeters`.
 * Match the active report in the same queue within 15 metres.
 */
exports.findDuplicateReport = async (Report, lng, lat, category, radiusMeters = 15, authorityId, municipalityId = null) => {
  return Report.findOne({
    category,
    ...(authorityId !== undefined && { authorityId }),
    ...(authorityId === null && { municipalityId }),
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
