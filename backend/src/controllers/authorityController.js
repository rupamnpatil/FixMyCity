const mongoose = require('mongoose');
const Authority = require('../models/Authority');
const Report = require('../models/Report');
const User = require('../models/User');
const { resolveAuthorityForLocation } = require('../services/routingService');
const { canSupervise, jurisdictionFilter, scopedTeamIds, scopedWards } = require('../services/staffScope');
const Jurisdiction = require('../models/Jurisdiction');

async function wardName(label, localBody) {
  const parents = await Jurisdiction.find({ _id: { $in: localBody.ancestorIds } }).select('name').lean();
  const names = new Map(parents.map(({ _id, name }) => [String(_id), name]));
  return [label, localBody.name, ...localBody.ancestorIds.slice().reverse().map((id) => names.get(String(id)))].filter(Boolean).join(' · ');
}

const { DEPARTMENTS } = require('../utils/departments');

/**
 * Normalize and validate polygon coordinates as GeoJSON [[[lng, lat], ...]].
 * Accepts either GeoJSON `coordinates` or `{ minLat, maxLat, minLng, maxLng }` bounding box.
 */
function normalizePolygonCoordinates(coordinates, bounds) {
  let ring = null;

  if (bounds && typeof bounds === 'object') {
    const minLat = parseFloat(bounds.minLat);
    const maxLat = parseFloat(bounds.maxLat);
    const minLng = parseFloat(bounds.minLng);
    const maxLng = parseFloat(bounds.maxLng);
    if (
      [minLat, maxLat, minLng, maxLng].some((n) => Number.isNaN(n)) ||
      minLat >= maxLat ||
      minLng >= maxLng
    ) {
      return { error: 'Invalid bounding box coordinates (min must be less than max).' };
    }
    ring = [
      [minLng, minLat],
      [maxLng, minLat],
      [maxLng, maxLat],
      [minLng, maxLat],
      [minLng, minLat],
    ];
  } else if (Array.isArray(coordinates)) {
    const rawRing = Array.isArray(coordinates[0]?.[0]) ? coordinates[0] : coordinates;
    if (!Array.isArray(rawRing) || rawRing.length < 3) {
      return { error: 'A zone boundary must contain at least 3 coordinate points.' };
    }
    ring = rawRing.map((pt) => [parseFloat(pt[0]), parseFloat(pt[1])]);
    if (
      ring.some(
        ([lng, lat]) =>
          Number.isNaN(lng) ||
          Number.isNaN(lat) ||
          lng < -180 ||
          lng > 180 ||
          lat < -90 ||
          lat > 90
      )
    ) {
      return { error: 'Coordinates contain invalid longitude or latitude values.' };
    }
    // Ensure polygon ring is closed (first point === last point)
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
  } else {
    return { error: 'Polygon coordinates or bounding box are required.' };
  }

  return { coordinates: [ring] };
}

exports.createAuthority = async (req, res) => {
  const { name, department, coordinates, bounds, wardId, municipalityId } = req.body;
  if (!DEPARTMENTS.includes(department)) {
    return res.status(400).json({ success: false, message: 'Invalid department.' });
  }
  if (wardId != null) {
    if (typeof wardId !== 'string' || !mongoose.isObjectIdOrHexString(wardId) || coordinates !== undefined || bounds !== undefined) {
      return res.status(400).json({ success: false, message: 'Choose a ward. Department teams use its existing boundary.' });
    }
    const scope = req.staffScope ? await scopedWards(req) : {};
    const ward = await Authority.findOne({ _id: wardId, wardId: null, ...scope }).lean();
    if (!ward) return res.status(404).json({ success: false, message: 'Ward not found.' });
    if (ward.department === department) return res.status(409).json({ success: false, message: 'This ward already has that department.' });
    try {
      const team = await Authority.create({ name: `${ward.name} — ${department}`, department, wardId: ward._id });
      return res.status(201).json({ success: true, authority: { ...team.toObject(), wardName: ward.name, boundary: ward.boundary } });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return res.status(409).json({ success: false, message: 'That department or team name is already in use.' });
    }
  }
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return res.status(400).json({ success: false, message: 'Enter a ward name up to 120 characters.' });
  }

  const normalized = normalizePolygonCoordinates(coordinates, bounds);
  if (normalized.error) {
    return res.status(400).json({ success: false, message: normalized.error });
  }

  const localBodyId = municipalityId ?? (req.staffScope?.type === 'municipality' ? req.staffScope._id : null);
  let localBody;
  if (req.staffScope || localBodyId != null) {
    if (!mongoose.isObjectIdOrHexString(localBodyId)) {
      return res.status(400).json({ success: false, message: 'Choose a city for this ward.' });
    }
    localBody = await Jurisdiction.findOne({ ...jurisdictionFilter(req.staffScope), _id: localBodyId, type: 'municipality' }).lean();
    if (!localBody) return res.status(404).json({ success: false, message: 'City not found in your assigned area.' });
  }
  const wardLabel = name.trim();
  const authority = await Authority.create({
    name: localBody ? await wardName(wardLabel, localBody) : wardLabel,
    department,
    ...(localBody ? { wardLabel, municipalityId: localBody._id } : {}),
    boundary: { type: 'Polygon', coordinates: normalized.coordinates },
  });

  res.status(201).json({ success: true, authority });
};

exports.getAllAuthorities = async (req, res) => {
  const isSuperAdmin = canSupervise(req);
  const teams = await scopedTeamIds(req);
  const reportScope = teams ? { $in: teams } : { $ne: null };
  const [authorities, counts, staffing] = await Promise.all([
    Authority.find(teams ? { _id: { $in: teams } } : {}).sort('name').lean(),
    Report.aggregate([
      { $match: { authorityId: reportScope } },
      { $group: { _id: '$authorityId', count: { $sum: 1 }, open: {
        $sum: { $cond: [{ $in: ['$status', ['resolved', 'rejected']] }, 0, 1] },
      } } },
    ]),
    isSuperAdmin ? User.aggregate([
      { $match: { role: 'admin', authorityId: reportScope, isSuspended: { $ne: true } } },
      { $group: { _id: '$authorityId', count: { $sum: 1 } } },
    ]) : [],
  ]);

  const countMap = new Map(counts.map((row) => [String(row._id), row]));
  const staffMap = new Map(staffing.map((row) => [String(row._id), row.count]));
  const wards = new Map(authorities.filter((entry) => !entry.wardId).map((entry) => [String(entry._id), entry]));
  const enriched = authorities.filter((a) => !a.wardId || wards.has(String(a.wardId))).map((a) => ({
    ...a,
    ...(a.wardId ? { wardName: wards.get(String(a.wardId)).name, boundary: wards.get(String(a.wardId)).boundary } : {}),
    reportCount: countMap.get(String(a._id))?.count ?? 0,
    ...(isSuperAdmin ? { openReportCount: countMap.get(String(a._id))?.open ?? 0, activeOfficers: staffMap.get(String(a._id)) ?? 0 } : {}),
  }));

  res.json({ success: true, count: enriched.length, authorities: enriched, departments: DEPARTMENTS });
};

exports.updateAuthority = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
  }

  const authority = req.staffScope ? await Authority.findOne({ _id: id, ...await scopedWards(req) }) : await Authority.findById(id);
  if (!authority) {
    return res.status(404).json({ success: false, message: 'Municipal zone not found.' });
  }
  if (authority.wardId) {
    return res.status(400).json({ success: false, message: 'Edit the ward to change the shared boundary.' });
  }

  const { name, department, coordinates, bounds } = req.body;

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      return res.status(400).json({ success: false, message: 'Enter a ward name up to 120 characters.' });
    }
    const label = name.trim();
    if (authority.municipalityId && label !== (authority.wardLabel || authority.name)) {
      const localBody = await Jurisdiction.findById(authority.municipalityId).lean();
      if (!localBody) return res.status(409).json({ success: false, message: 'The ward’s local body is unavailable.' });
      authority.wardLabel = label;
      authority.name = await wardName(label, localBody);
    } else if (!authority.municipalityId) {
      authority.name = label;
    }
  }

  if (department !== undefined) {
    if (!DEPARTMENTS.includes(department)) {
      return res.status(400).json({ success: false, message: 'Invalid department.' });
    }
    if (department !== authority.department && await Authority.exists({ wardId: id, department })) {
      return res.status(409).json({ success: false, message: 'This ward already has that department.' });
    }
    authority.department = department;
  }

  if (coordinates !== undefined || bounds !== undefined) {
    const normalized = normalizePolygonCoordinates(coordinates, bounds);
    if (normalized.error) {
      return res.status(400).json({ success: false, message: normalized.error });
    }
    authority.boundary = { type: 'Polygon', coordinates: normalized.coordinates };
  }

  await authority.save();
  res.json({ success: true, authority });
};

exports.deleteAuthority = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
  }
  if (req.staffScope && !(await scopedTeamIds(req)).some((team) => String(team) === id.toLowerCase())) {
    return res.status(404).json({ success: false, message: 'Municipal zone not found.' });
  }

  if (await User.exists({ authorityId: id })) {
    return res.status(409).json({
      success: false,
      message: 'Reassign users connected to this ward before deleting it.',
    });
  }
  if (await Authority.exists({ wardId: id })) {
    return res.status(409).json({ success: false, message: 'Remove the linked department teams before deleting this ward.' });
  }

  const authority = await Authority.findByIdAndDelete(id);
  if (!authority) {
    return res.status(404).json({ success: false, message: 'Municipal zone not found.' });
  }

  await Promise.all([
    Report.updateMany({ authorityId: id }, { $set: { authorityId: null } }),
    User.updateMany({ 'residence.wardId': id }, { $set: { 'residence.wardId': null, 'residence.emailAlerts': false } }),
    User.updateMany({ representativeWardId: id }, { $set: { representativeWardId: null } }),
  ]);

  res.json({ success: true, message: 'Municipal zone deleted.', id });
};

/**
 * GET /api/authorities/locate?lng=&lat=
 * Returns which authority contains the given point.
 */
exports.locateAuthority = async (req, res) => {
  const { lng, lat, category } = req.query;
  const x = Number(lng), y = Number(lat);
  if (typeof lng !== 'string' || !lng.trim() || typeof lat !== 'string' || !lat.trim() ||
      !Number.isFinite(x) || Math.abs(x) > 180 || !Number.isFinite(y) || Math.abs(y) > 90) {
    return res.status(400).json({ success: false, message: 'Enter valid longitude and latitude.' });
  }
  const isSuperAdmin = canSupervise(req);
  const result = await resolveAuthorityForLocation(x, y, typeof category === 'string' ? category : null, { includeMatchingWards: isSuperAdmin });
  let { authority, department, reason, matchingWards, cityName } = result;
  if (req.staffScope) {
    const teams = new Set((await scopedTeamIds(req)).map(String));
    matchingWards = matchingWards.filter(({ _id }) => teams.has(String(_id)));
    const cityInScope = reason === 'city_queue' && (await scopedWards(req)).municipalityId.$in
      .some((id) => String(id) === String(result.municipalityId));
    if ((!matchingWards.length && !cityInScope) || (authority && !teams.has(String(authority._id)))) {
      authority = null;
      reason = 'outside_coverage';
      cityName = undefined;
    }
  }
  const routing = { department, reason };
  if (isSuperAdmin) {
    routing.matchingWards = matchingWards;
    if (cityName) routing.cityName = cityName;
    if (authority) routing.activeOfficers = await User.countDocuments({ role: 'admin', authorityId: authority._id, isSuspended: { $ne: true } });
  }
  res.json({ success: true, authority, routing });
};
