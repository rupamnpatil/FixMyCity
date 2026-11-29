const mongoose = require('mongoose');
const Authority = require('../models/Authority');
const Report = require('../models/Report');
const User = require('../models/User');
const { resolveAuthorityForLocation } = require('../services/routingService');

const VALID_DEPARTMENTS = ['Roads', 'Electrical', 'Sanitation', 'Water', 'General'];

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
  const { name, department, coordinates, bounds } = req.body;
  if (!name || !String(name).trim() || !department) {
    return res.status(400).json({ success: false, message: 'Zone name and department are required.' });
  }
  if (!VALID_DEPARTMENTS.includes(department)) {
    return res.status(400).json({ success: false, message: 'Invalid department.' });
  }

  const normalized = normalizePolygonCoordinates(coordinates, bounds);
  if (normalized.error) {
    return res.status(400).json({ success: false, message: normalized.error });
  }

  const authority = await Authority.create({
    name: String(name).trim(),
    department,
    boundary: { type: 'Polygon', coordinates: normalized.coordinates },
  });

  res.status(201).json({ success: true, authority });
};

exports.getAllAuthorities = async (req, res) => {
  const [authorities, counts] = await Promise.all([
    Authority.find().sort('name').lean(),
    Report.aggregate([
      { $match: { authorityId: { $ne: null } } },
      { $group: { _id: '$authorityId', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
  const enriched = authorities.map((a) => ({
    ...a,
    reportCount: countMap.get(String(a._id)) || 0,
  }));

  res.json({ success: true, count: enriched.length, authorities: enriched });
};

exports.updateAuthority = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
  }

  const authority = await Authority.findById(id);
  if (!authority) {
    return res.status(404).json({ success: false, message: 'Municipal zone not found.' });
  }

  const { name, department, coordinates, bounds } = req.body;

  if (name !== undefined) {
    if (!String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Zone name cannot be empty.' });
    }
    authority.name = String(name).trim();
  }

  if (department !== undefined) {
    if (!VALID_DEPARTMENTS.includes(department)) {
      return res.status(400).json({ success: false, message: 'Invalid department.' });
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

  if (await User.exists({ authorityId: id })) {
    return res.status(409).json({
      success: false,
      message: 'Reassign users connected to this ward before deleting it.',
    });
  }

  const authority = await Authority.findByIdAndDelete(id);
  if (!authority) {
    return res.status(404).json({ success: false, message: 'Municipal zone not found.' });
  }

  await Report.updateMany({ authorityId: id }, { $set: { authorityId: null } });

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
  const { authority, department, reason } = await resolveAuthorityForLocation(x, y, typeof category === 'string' ? category : null);
  const routing = { department, reason };
  if (authority && req.user?.role === 'admin' && !req.user.authorityId) {
    routing.activeOfficers = await User.countDocuments({ role: 'admin', authorityId: authority._id, isSuspended: { $ne: true } });
  }
  res.json({ success: true, authority, routing });
};
