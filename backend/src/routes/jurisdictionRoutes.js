const router = require('express').Router();
const { createHash } = require('node:crypto');
const { isObjectIdOrHexString } = require('mongoose');
const { protectScoped, authorize } = require('../middleware/auth');
const Jurisdiction = require('../models/Jurisdiction');
const Authority = require('../models/Authority');
const User = require('../models/User');
const { isValidNewPassword, PASSWORD_LENGTH_MESSAGE } = require('../controllers/authController');
const { isNationalAdmin, inJurisdiction, canAppoint, jurisdictionFilter, scopedTeamIds } = require('../services/staffScope');
const disconnectUser = require('../sockets/disconnectUser');
const { getCityBoundary, searchCityBoundaries, referencePattern, normalizeCityGeometry } = require('../services/geocoderService');

const fields = 'name email role authorityId jurisdictionId appointedBy isSuspended createdAt updatedAt';
const staffView = (query) => query.select(fields).populate('authorityId', 'name department').populate('jurisdictionId', 'name type').lean();
const fail = (res, status, message) => res.status(status).json({ success: false, message });

router.use(protectScoped, authorize('admin'), (req, res, next) => {
  if (!req.staffScope && !isNationalAdmin(req.user)) return fail(res, 403, 'Area management is for administrators.');
  next();
});

router.get('/', async (req, res) => {
  const areas = await Jurisdiction.find(jurisdictionFilter(req.staffScope)).select('name type parentId ancestorIds coverageRef coverageLabel').sort({ name: 1 }).lean();
  res.json({ areas, scope: req.staffScope?._id || null });
});

const nationalCoverageAccess = (req, res, next) => {
  if (!isNationalAdmin(req.user)) return fail(res, 403, 'Only a national administrator can set city coverage.');
  next();
};

router.get('/city-boundaries', nationalCoverageAccess, async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  if (query.length < 2) return fail(res, 400, 'Enter a city or town name.');
  try {
    res.json({ results: await searchCityBoundaries(query) });
  } catch {
    return fail(res, 503, 'City search is temporarily unavailable. Try again shortly.');
  }
});

async function loadCityBoundary(reference, res) {
  if (typeof reference !== 'string' || !referencePattern.test(reference)) {
    fail(res, 400, 'Choose a valid city boundary.');
    return null;
  }
  try {
    const boundary = await getCityBoundary(reference);
    if (boundary) return boundary;
    fail(res, 404, 'No usable boundary was found for this city.');
  } catch {
    fail(res, 503, 'The city boundary service is temporarily unavailable.');
  }
  return null;
}

router.get('/city-boundaries/:reference', nationalCoverageAccess, async (req, res) => {
  const boundary = await loadCityBoundary(req.params.reference, res);
  if (boundary) res.json({ boundary });
});

router.patch('/:id/city-coverage', nationalCoverageAccess, async (req, res) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return fail(res, 400, 'Choose a valid city.');
  const filter = { _id: id, type: 'municipality' };
  const city = await Jurisdiction.findOne(filter).select('name').lean();
  if (!city) return fail(res, 404, 'City not found.');
  const { reference, geometry } = req.body;
  let boundary;
  if (geometry !== undefined) {
    const outline = normalizeCityGeometry(geometry);
    if (!outline || reference !== undefined) return fail(res, 400, 'Choose one valid Polygon or MultiPolygon boundary.');
    const hash = createHash('sha256').update(JSON.stringify(outline)).digest('hex');
    boundary = { id: `file:${hash}`, label: city.name, geometry: outline };
  } else {
    boundary = await loadCityBoundary(reference, res);
  }
  if (!boundary) return;
  try {
    const area = await Jurisdiction.findOneAndUpdate(filter, { $set: {
      coverageRef: boundary.id, coverageLabel: boundary.label, coverageBoundary: boundary.geometry,
    } }, { returnDocument: 'after', runValidators: true }).select('name type parentId ancestorIds coverageRef coverageLabel').lean();
    if (!area) return fail(res, 404, 'City not found.');
    res.json({ area });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'This boundary already routes reports to another city.');
    if (error.code === 16755 || error.code === 16756) return fail(res, 422, 'This boundary could not be used for routing.');
    throw error;
  }
});

router.post('/', async (req, res) => {
  const { type, parentId = null, name } = req.body;
  const parentTypes = Jurisdiction.parentTypes;
  if (typeof type !== 'string' || !Object.hasOwn(parentTypes, type) || typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return fail(res, 400, 'Enter a valid area type and name.');
  }
  if (Boolean(parentId) !== Boolean(parentTypes[type]) || (parentId && !isObjectIdOrHexString(parentId))) {
    return fail(res, 400, 'Choose the parent area.');
  }
  const parent = parentId ? await Jurisdiction.findById(parentId).lean() : null;
  if (parentId && parent?.type !== parentTypes[type]) return fail(res, 400, 'Choose the correct parent area.');
  if (req.staffScope && !inJurisdiction(req.staffScope, parent)) return fail(res, 403, 'You can only add areas below your assigned area.');

  const cleanName = name.trim().replace(/\s+/g, ' ');
  const area = await Jurisdiction.create({ name: cleanName, nameKey: cleanName.normalize('NFC').toLowerCase(), type, parentId,
    ancestorIds: parent ? [...parent.ancestorIds, parent._id] : [], createdBy: req.user._id });
  res.status(201).json({ area });
});

async function managedStaffFilter(req, areaId) {
  const area = areaId ? await Jurisdiction.findOne({ _id: areaId, ...jurisdictionFilter(req.staffScope) }).lean() : null;
  if (areaId && !area) return null;
  const matchingArea = area || req.staffScope;
  const [areas, teamIds] = await Promise.all([
    Jurisdiction.distinct('_id', jurisdictionFilter(matchingArea)),
    scopedTeamIds(matchingArea === req.staffScope ? req : { staffScope: matchingArea }),
  ]);
  const manageableAreas = req.staffScope ? areas.filter((id) => String(id) !== String(req.staffScope._id)) : areas;
  return { $or: [
    { role: 'regional_admin', jurisdictionId: { $in: manageableAreas } },
    { role: 'admin', jurisdictionId: null, authorityId: teamIds ? { $in: teamIds } : { $ne: null } },
  ] };
}

router.get('/staff', async (req, res) => {
  const areaId = req.query.area;
  if (areaId !== undefined && !isObjectIdOrHexString(areaId)) return fail(res, 400, 'Choose a valid area.');
  const filter = await managedStaffFilter(req, areaId);
  if (!filter) return fail(res, 404, 'Area not found.');
  const page = Math.max(1, Math.min(1_000_000, parseInt(req.query.page, 10) || 1));
  const pageSize = 25;
  const [staff, count] = await Promise.all([
    staffView(User.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize)),
    User.countDocuments(filter),
  ]);
  res.json({ staff, pages: Math.max(1, Math.ceil(count / pageSize)) });
});

router.post('/staff', async (req, res) => {
  const { name, email, password, jurisdictionId, authorityId } = req.body;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 || typeof email !== 'string'
      || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return fail(res, 400, 'Enter a staff name and valid email address.');
  }
  if (!isValidNewPassword(password)) return fail(res, 400, PASSWORD_LENGTH_MESSAGE);
  if (Boolean(jurisdictionId) === Boolean(authorityId) || !isObjectIdOrHexString(jurisdictionId || authorityId)) {
    return fail(res, 400, 'Choose one area or department team.');
  }
  if (jurisdictionId) {
    const area = await Jurisdiction.findById(jurisdictionId).lean();
    if (!canAppoint(req.staffScope, area)) return fail(res, 403, 'You can only appoint an administrator to a lower area you manage.');
  } else {
    const teams = await scopedTeamIds(req);
    if (teams ? !teams.some((id) => String(id) === authorityId) : !(await Authority.exists({ _id: authorityId }))) {
      return fail(res, 403, 'You can only appoint an officer to a department you manage.');
    }
  }
  const user = await User.create({ name: name.trim(), email: email.trim().toLowerCase(), password, role: jurisdictionId ? 'regional_admin' : 'admin',
    jurisdictionId: jurisdictionId || null, authorityId: authorityId || null, appointedBy: req.user._id });
  res.status(201).json({ user: await staffView(User.findById(user._id)) });
});

router.patch('/staff/:id', async (req, res) => {
  const { id } = req.params;
  const { isSuspended } = req.body;
  if (!isObjectIdOrHexString(id) || typeof isSuspended !== 'boolean') return fail(res, 400, 'Choose a staff account and its status.');
  if (String(req.user._id) === id) return fail(res, 403, 'You cannot change your own staff status here.');
  const scope = { ...(await managedStaffFilter(req)), _id: id };
  const change = { actorId: req.user._id, action: isSuspended ? 'suspended' : 'reactivated', at: new Date() };
  const updated = await User.findOneAndUpdate({ ...scope, isSuspended: { $ne: isSuspended } }, {
    $set: { isSuspended }, $inc: { tokenVersion: 1 }, $push: { staffActions: change },
  }, { new: true });
  if (updated) disconnectUser(req, id);
  const user = await staffView(User.findOne(scope));
  if (!user) return fail(res, 404, 'Staff account not found in your area.');
  res.json({ user });
});

router.patch('/wards/:id', async (req, res) => {
  const { id } = req.params;
  const { municipalityId } = req.body;
  if (!isNationalAdmin(req.user)) return fail(res, 403, 'Only a national administrator can link an existing ward.');
  if (!isObjectIdOrHexString(id) || !isObjectIdOrHexString(municipalityId)) return fail(res, 400, 'Choose an existing ward and local body.');
  if (!(await Jurisdiction.exists({ _id: municipalityId, type: 'municipality' }))) return fail(res, 404, 'Local body not found.');
  const ward = await Authority.findOneAndUpdate({ _id: id, wardId: null, $or: [{ municipalityId: null }, { municipalityId }] },
    { $set: { municipalityId } }, { new: true });
  if (!ward) return fail(res, 409, 'The ward is unavailable or is already assigned to another local body.');
  res.json({ ward });
});

module.exports = router;
