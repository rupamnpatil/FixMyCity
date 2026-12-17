const router = require('express').Router();
const { createHash } = require('node:crypto');
const { isObjectIdOrHexString } = require('mongoose');
const { protectScoped, authorize } = require('../middleware/auth');
const Jurisdiction = require('../models/Jurisdiction');
const Authority = require('../models/Authority');
const Report = require('../models/Report');
const User = require('../models/User');
const { resolveAuthorityForLocation } = require('../services/routingService');
const { isValidNewPassword, PASSWORD_LENGTH_MESSAGE } = require('../controllers/authController');
const { removeAccount } = require('../controllers/userController');
const { isNationalAdmin, canSupervise, inJurisdiction, jurisdictionFilter, scopedTeamIds } = require('../services/staffScope');
const disconnectUser = require('../sockets/disconnectUser');
const { CATEGORY_DEPARTMENT } = require('../utils/departments');
const { getCityBoundary, searchCityBoundaries, referencePattern, normalizeCityGeometry, usesPublicGeocoder,
  searchCityLocations, getCityLocation, locationReferencePattern, normalizeAreaName, normalizeDistrictName } = require('../services/geocoderService');
const { getActiveMunicipalCatalog, searchMunicipalCatalog, findMunicipalBoundary, municipalLabel, sourceLabel } = require('../services/municipalCatalog');

const fields = 'name email role authorityId jurisdictionId appointedBy isSuspended isAreaOfficial reportCategories createdAt updatedAt';
const validCategories = (value) => value === null || (Array.isArray(value) && value.length <= Object.keys(CATEGORY_DEPARTMENT).length &&
  value.every((category) => typeof category === 'string' && Object.hasOwn(CATEGORY_DEPARTMENT, category)));
const areaFields = 'name type parentId ancestorIds coverageRef coverageLabel locationRef locationLabel';
const staffView = (query) => query.select(fields).populate('authorityId', 'name department').populate('jurisdictionId', 'name type').lean();
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const cityRoutingFields = {
  'city-location': { locationRef: '', locationLabel: '', locationKey: '' },
  'city-coverage': { coverageRef: '', coverageLabel: '', coverageBoundary: '', coverageSource: '', coverageSourceCode: '',
    coverageConfirmedAt: '', coverageConfirmedBy: '' },
};

router.use(protectScoped, authorize('admin'), (req, res, next) => {
  if (!canSupervise(req)) return fail(res, 403, 'Area management requires an official appointment.');
  next();
});

router.get('/', async (req, res) => {
  const areas = await Jurisdiction.find(jurisdictionFilter(req.staffScope)).select(areaFields).sort({ name: 1 }).lean();
  res.json({ areas, scope: req.staffScope?._id || null });
});

const nationalCoverageAccess = (req, res, next) => {
  if (!isNationalAdmin(req.user)) return fail(res, 403, 'Only a national administrator can set city routing.');
  next();
};

const cityLocationAccess = (_req, res, next) => {
  if (usesPublicGeocoder) return fail(res, 503, 'City routing needs a dedicated map service. Ask your administrator to configure it.');
  next();
};

router.get('/city-locations', cityLocationAccess, async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  if (query.length < 2) return fail(res, 400, 'Enter a city or town name.');
  try {
    res.json({ results: await searchCityLocations(query) });
  } catch {
    return fail(res, 503, 'City search is temporarily unavailable. Try again shortly.');
  }
});

router.patch('/:id/city-location', cityLocationAccess, async (req, res) => {
  const { id } = req.params;
  const { reference } = req.body;
  if (!isObjectIdOrHexString(id) || typeof reference !== 'string' || !locationReferencePattern.test(reference)) {
    return fail(res, 400, 'Choose a valid city and map result.');
  }
  const filter = { ...jurisdictionFilter(req.staffScope), _id: id, type: 'municipality' };
  const city = await Jurisdiction.findOne(filter).select('name ancestorIds').lean();
  if (!city) return fail(res, 404, 'City not found.');
  let location;
  try {
    location = await getCityLocation(reference);
  } catch {
    return fail(res, 503, 'The map service is temporarily unavailable. Try again shortly.');
  }
  if (!location) return fail(res, 404, 'No city or town was found with that map reference.');
  const ancestors = await Jurisdiction.find({ _id: { $in: city.ancestorIds } }).select('type name').lean();
  const district = ancestors.find(({ type }) => type === 'district');
  const state = ancestors.find(({ type }) => type === 'state');
  if (!district || !state || normalizeDistrictName(district.name) !== normalizeDistrictName(location.district)
    || normalizeAreaName(state.name) !== normalizeAreaName(location.state)) {
    return fail(res, 422, 'Choose a map result in this city’s assigned district and state.');
  }
  try {
    const area = await Jurisdiction.findOneAndUpdate(filter, { $set: {
      locationRef: location.id, locationLabel: location.label, locationKey: location.key,
    } }, { returnDocument: 'after', runValidators: true }).select(areaFields).lean();
    if (!area) return fail(res, 404, 'City not found.');
    res.json({ area });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'This map location already routes reports to another city.');
    throw error;
  }
});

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

async function saveCityCoverage(res, filter, boundary, confirmation = undefined) {
  const $set = { coverageRef: boundary.id, coverageLabel: boundary.label, coverageBoundary: boundary.geometry, ...confirmation };
  const $unset = confirmation ? {} : { coverageSource: '', coverageSourceCode: '', coverageConfirmedAt: '', coverageConfirmedBy: '' };
  try {
    const area = await Jurisdiction.findOneAndUpdate(filter, { $set, $unset }, { returnDocument: 'after', runValidators: true })
      .select(areaFields).lean();
    if (!area) return confirmation ? fail(res, 409, 'City coverage changed. Refresh this area before confirming a new boundary.')
      : fail(res, 404, 'City not found.');
    return res.json({ area });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'This boundary already routes reports to another city.');
    if (error.code === 16755 || error.code === 16756) return fail(res, 422, 'This boundary could not be used for routing.');
    throw error;
  }
}

const localBoundaryRef = (geometry) => `file:${createHash('sha256').update(JSON.stringify(geometry)).digest('hex')}`;

async function loadCityCatalog(req, res, next) {
  if (!isObjectIdOrHexString(req.params.id)) return fail(res, 400, 'Choose a valid city.');
  const filter = { ...jurisdictionFilter(req.staffScope), _id: req.params.id, type: 'municipality' };
  const city = await Jurisdiction.findOne(filter).select('ancestorIds').lean();
  if (!city) return fail(res, 404, 'City not found in your assigned area.');
  const [active, parents] = await Promise.all([
    getActiveMunicipalCatalog(),
    Jurisdiction.find({ _id: { $in: city.ancestorIds } }).select('type name').lean(),
  ]);
  if (!active) return fail(res, 409, 'The national boundary catalog has not been loaded. Contact the national administrator.');
  const stateKey = normalizeAreaName(parents.find(({ type }) => type === 'state')?.name);
  const districtKey = normalizeDistrictName(parents.find(({ type }) => type === 'district')?.name);
  if (!stateKey || !districtKey) return fail(res, 422, 'This city needs a state and district before you can select its boundary.');
  req.cityCatalog = { filter, area: { stateKey, districtKey }, release: active.release };
  next();
}

router.get('/:id/catalog-boundaries', loadCityCatalog, async (req, res) => {
  const { release, area } = req.cityCatalog;
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const records = await searchMunicipalCatalog(release, area, query);
  res.json({ results: records.map((record) => ({ id: record.code, label: municipalLabel(record) })) });
});

router.get('/:id/catalog-boundaries/:reference', loadCityCatalog, async (req, res) => {
  const { release, area } = req.cityCatalog;
  const record = await findMunicipalBoundary(release, area, req.params.reference);
  if (!record) return fail(res, 404, 'Boundary not found in this district and state.');
  res.json({ boundary: { id: record.code, label: municipalLabel(record), geometry: record.geometry, release, source: sourceLabel } });
});

router.patch('/:id/catalog-boundaries/:reference', loadCityCatalog, async (req, res) => {
  const { release, area, filter } = req.cityCatalog;
  const { reviewed, currentCoverageRef } = req.body;
  if (reviewed !== true || (currentCoverageRef !== null && typeof currentCoverageRef !== 'string')) {
    return fail(res, 400, 'Review the outline and confirm that it matches the city’s current service limits.');
  }
  if (req.body.release !== release) return fail(res, 409, 'The catalog was updated. Open the boundary again before confirming.');
  const record = await findMunicipalBoundary(release, area, req.params.reference);
  if (!record) return fail(res, 404, 'Boundary not found in this district and state.');
  return saveCityCoverage(res, { ...filter, coverageRef: currentCoverageRef }, {
    id: localBoundaryRef(record.geometry), label: municipalLabel(record), geometry: record.geometry,
  }, { coverageSource: sourceLabel, coverageSourceCode: record.code, coverageConfirmedAt: new Date(), coverageConfirmedBy: req.user._id });
});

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
    boundary = { id: localBoundaryRef(outline), label: city.name, geometry: outline };
  } else {
    boundary = await loadCityBoundary(reference, res);
  }
  if (!boundary) return;
  return saveCityCoverage(res, filter, boundary);
});

router.delete('/:id/:routing(city-location|city-coverage)', async (req, res) => {
  const { id, routing } = req.params;
  const { reference } = req.body || {};
  if (!isObjectIdOrHexString(id) || typeof reference !== 'string' || !reference || reference.length > 150) {
    return fail(res, 400, 'Choose a saved city routing setting.');
  }
  const refField = routing === 'city-coverage' ? 'coverageRef' : 'locationRef';
  const scope = { ...jurisdictionFilter(req.staffScope), _id: id, type: 'municipality' };
  const area = await Jurisdiction.findOneAndUpdate({ ...scope, [refField]: reference }, { $unset: cityRoutingFields[routing] },
    { returnDocument: 'after' }).select(areaFields).lean();
  if (area) return res.json({ area });
  const current = await Jurisdiction.findOne(scope).select(areaFields).lean();
  if (!current) return fail(res, 404, 'City not found in your assigned area.');
  if (current[refField]) return fail(res, 409, 'City routing changed. Refresh the area before removing it.');
  return res.json({ area: current });
});

router.post('/:id/reconcile-reports', async (req, res) => {
  const { id } = req.params;
  const { coverageRef, after } = req.body;
  if (!isObjectIdOrHexString(id) || typeof coverageRef !== 'string' || (after != null && !isObjectIdOrHexString(after))) {
    return fail(res, 400, 'Choose a city with confirmed coverage.');
  }
  const city = await Jurisdiction.findOne({ ...jurisdictionFilter(req.staffScope), _id: id, type: 'municipality' })
    .select('coverageRef +coverageBoundary').lean();
  if (!city) return fail(res, 404, 'City not found in your assigned area.');
  if (!city.coverageBoundary || city.coverageRef !== coverageRef) {
    return fail(res, 409, 'Refresh the city and confirm its current coverage before matching reports.');
  }

  const unassigned = { authorityId: null, municipalityId: null };
  const batchSize = 32;
  const candidates = await Report.find({ ...unassigned, ...(after && { _id: { $gt: after } }),
    location: { $geoWithin: { $geometry: city.coverageBoundary } },
  }).sort({ _id: 1 }).limit(batchSize + 1).select('location').lean();
  const batch = candidates.slice(0, batchSize);
  const matches = await Promise.all(batch.map(async ({ _id, location }) => {
    const [lng, lat] = location.coordinates;
    const route = await resolveAuthorityForLocation(lng, lat, null, { allowGeocoder: false });
    return String(route.municipalityId) === String(city._id) && { _id, location };
  }));
  const operations = matches.filter(Boolean).map(({ _id, location }) => ({
    updateOne: { filter: { _id, ...unassigned, 'location.coordinates': location.coordinates },
      update: { $set: { municipalityId: city._id } }, timestamps: false },
  }));
  const result = operations.length ? await Report.bulkWrite(operations, { ordered: false }) : null;
  res.json({ matched: result?.modifiedCount ?? 0, next: candidates.length > batchSize ? batch.at(-1)._id : null });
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

router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return fail(res, 400, 'Choose an existing area.');
  if (String(req.staffScope?._id) === id.toLowerCase()) return fail(res, 403, 'You cannot remove your own assigned area.');
  const scope = { ...jurisdictionFilter(req.staffScope), _id: id };
  const area = await Jurisdiction.findOne(scope).select('locationRef coverageRef updatedAt').lean();
  if (!area) return fail(res, 404, 'Area not found in your assigned area.');
  const [children, staff, wards, reports] = await Promise.all([
    Jurisdiction.exists({ ancestorIds: area._id }), User.exists({ jurisdictionId: area._id }),
    Authority.exists({ municipalityId: area._id }), Report.exists({ municipalityId: area._id }),
  ]);
  if (children) return fail(res, 409, 'Remove the areas under this one first.');
  if (staff) return fail(res, 409, 'Remove the staff appointments for this area first.');
  if (reports) return fail(res, 409, 'Move this area’s reports to another area before removing it.');
  if (wards) return fail(res, 409, 'Remove the wards and department teams linked to this area first.');
  if (area.locationRef || area.coverageRef) return fail(res, 409, 'Remove the saved city routing settings first.');
  const result = await Jurisdiction.deleteOne({ ...scope, updatedAt: area.updatedAt, locationRef: null, coverageRef: null });
  if (!result.deletedCount) return fail(res, 409, 'The area changed. Refresh it before removing it.');
  res.json({ id: area._id });
});

async function managedStaffFilter(req, areaId) {
  const area = areaId ? await Jurisdiction.findOne({ _id: areaId, ...jurisdictionFilter(req.staffScope) }).lean() : null;
  if (areaId && !area) return null;
  const matchingArea = area || req.staffScope;
  const [areas, teamIds] = await Promise.all([
    Jurisdiction.distinct('_id', jurisdictionFilter(matchingArea)),
    scopedTeamIds(matchingArea === req.staffScope ? req : { staffScope: matchingArea }),
  ]);
  return { $or: [
    { role: 'regional_admin', jurisdictionId: { $in: areas }, ...(req.staffScope ? { isAreaOfficial: { $ne: true } } : {}) },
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
  const { name, email, password, jurisdictionId, authorityId, official = false, reportCategories = null } = req.body;
  if (typeof official !== 'boolean' || (official && !jurisdictionId)) return fail(res, 400, 'Choose an area for the official appointment.');
  if (official && !isNationalAdmin(req.user)) return fail(res, 403, 'Only the Super Admin can appoint verified officials.');
  if (!validCategories(reportCategories) || (official && reportCategories !== null)) return fail(res, 400, 'Choose valid complaint categories for an operations staff account.');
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
    if (!inJurisdiction(req.staffScope, area)) return fail(res, 403, 'You can only appoint staff within the area you manage.');
  } else {
    const teams = await scopedTeamIds(req);
    if (teams ? !teams.some((id) => String(id) === authorityId) : !(await Authority.exists({ _id: authorityId }))) {
      return fail(res, 403, 'You can only appoint an officer to a department you manage.');
    }
  }
  const user = await User.create({ name: name.trim(), email: email.trim().toLowerCase(), password, role: jurisdictionId ? 'regional_admin' : 'admin',
    jurisdictionId: jurisdictionId || null, authorityId: authorityId || null, isAreaOfficial: official, appointedBy: req.user._id,
    ...(reportCategories !== null && { reportCategories: [...new Set(reportCategories)].sort() }),
    staffActions: official ? [{ actorId: req.user._id, action: 'official_appointed', at: new Date() }] : undefined });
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
    $set: { isSuspended },
    $inc: { tokenVersion: 1 }, $push: { staffActions: change },
  }, { new: true });
  if (updated) disconnectUser(req, id);
  const user = await staffView(User.findOne(scope));
  if (!user) return fail(res, 404, 'Staff account not found in your area.');
  res.json({ user });
});

router.patch('/staff/:id/report-categories', async (req, res) => {
  const { id } = req.params;
  const { reportCategories } = req.body || {};
  if (!isObjectIdOrHexString(id) || !validCategories(reportCategories)) return fail(res, 400, 'Choose a staff account and valid complaint categories.');
  const filter = { ...await managedStaffFilter(req), _id: id, isAreaOfficial: { $ne: true } };
  const categories = reportCategories === null ? null : [...new Set(reportCategories)].sort();
  const changed = await staffView(User.findOneAndUpdate({
    ...filter, reportCategories: { $ne: categories },
  }, {
    ...(categories === null ? { $unset: { reportCategories: 1 } } : { $set: { reportCategories: categories } }),
    $inc: { tokenVersion: 1 },
    $push: { staffActions: { actorId: req.user._id, action: 'report_categories_changed', at: new Date(),
      ...(categories !== null && { reportCategories: categories }) } },
  }, { returnDocument: 'after' }));
  if (changed) disconnectUser(req, id);
  const user = changed || await staffView(User.findOne(filter));
  if (!user) return fail(res, 404, 'Operations staff account not found in your area.');
  res.json({ user });
});

router.delete('/staff/:id', async (req, res) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return fail(res, 400, 'Choose a valid staff account.');
  if (String(req.user._id) === id.toLowerCase()) return fail(res, 403, 'You cannot remove your own staff account.');
  const scope = { ...await managedStaffFilter(req), _id: id };
  if (!(await removeAccount(req, scope))) return fail(res, 404, 'Staff account not found in your area.');
  res.json({ id });
});

async function managedOfficers(req, id) {
  const teams = await scopedTeamIds(req);
  return { _id: id, role: 'admin', jurisdictionId: null, authorityId: teams ? { $in: teams } : { $ne: null } };
}

router.patch('/staff/:id/official', async (req, res) => {
  if (!isNationalAdmin(req.user)) return fail(res, 403, 'Only the Super Admin can change official appointments.');
  const { id } = req.params;
  const { enabled } = req.body || {};
  if (!isObjectIdOrHexString(id) || typeof enabled !== 'boolean') return fail(res, 400, 'Choose an area staff account and an appointment status.');

  const filter = {
    _id: id,
    role: 'regional_admin', jurisdictionId: { $ne: null }, authorityId: null,
    ...(enabled ? { isSuspended: { $ne: true } } : {}),
  };
  const changed = await staffView(User.findOneAndUpdate({ ...filter, isAreaOfficial: { $ne: enabled } }, {
    $set: { isAreaOfficial: enabled },
    $inc: { tokenVersion: 1 },
    $push: { staffActions: { actorId: req.user._id, action: enabled ? 'official_appointed' : 'official_appointment_revoked', at: new Date() } },
  }, { returnDocument: 'after' }));
  if (changed) disconnectUser(req, id);
  const user = changed || await staffView(User.findOne(filter));
  if (!user) return fail(res, 404, 'Choose an eligible staff account.');
  res.json({ user });
});

router.patch('/staff/:id/team', async (req, res) => {
  const { id } = req.params;
  const { authorityId } = req.body || {};
  if (!isObjectIdOrHexString(id) || !isObjectIdOrHexString(authorityId)) return fail(res, 400, 'Choose a staff account and department team.');
  const teams = await scopedTeamIds(req);
  if (teams ? !teams.some((team) => String(team) === authorityId) : !(await Authority.exists({ _id: authorityId }))) {
    return fail(res, 403, 'Choose a department team in your assigned area.');
  }
  const filter = await managedOfficers(req, id);
  const changed = await staffView(User.findOneAndUpdate({ ...filter, $and: [{ authorityId: { $ne: authorityId } }] }, {
    $set: { authorityId },
    $inc: { tokenVersion: 1 },
    $push: { staffActions: { actorId: req.user._id, action: 'team_reassigned', at: new Date() } },
  }, { returnDocument: 'after' }));
  if (changed) disconnectUser(req, id);
  const user = changed || await staffView(User.findOne(filter));
  if (!user) return fail(res, 404, 'Officer not found in your assigned area.');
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
