const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { once } = require('node:events');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const test = require('node:test');
const mongoose = require('mongoose');

test('two-district pilot goes from delegated setup through citizen verification and report resolution', { timeout: 45000 }, async (t) => {
  const port = Number(process.env.FIXMYCITY_PILOT_MONGO_PORT);
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, 'Set FIXMYCITY_PILOT_MONGO_PORT to the port of a local test MongoDB instance.');

  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.GEOCODER_BASE_URL = 'https://geocoder.example.invalid';
  delete process.env.TURNSTILE_SECRET_KEY;

  const email = require('../src/services/emailService');
  const media = require('../src/config/cloudinary');
  const verificationCodes = new Map();
  t.mock.method(email, 'isEmailGatewayConfigured', () => true);
  t.mock.method(email, 'sendEmailOtp', async (recipient, code) => {
    verificationCodes.set(recipient, code);
    return { success: true };
  });
  t.mock.method(email, 'sendStatusUpdateEmail', async () => ({ success: true }));
  let uploads = 0;
  t.mock.method(media, 'uploadToCloudinary', async () => ({ secure_url: `https://example.invalid/photo-${++uploads}.webp` }));
  t.mock.method(media, 'uploadPrivateVoice', async () => ({ publicId: 'test/voice', format: 'webm' }));
  t.mock.method(media, 'privateVoiceUrl', () => 'https://example.invalid/signed-voice');

  const app = require('../src/app');
  const User = require('../src/models/User');
  const Authority = require('../src/models/Authority');
  const Jurisdiction = require('../src/models/Jurisdiction');
  const Report = require('../src/models/Report');
  const Notification = require('../src/models/Notification');
  const Announcement = require('../src/models/Announcement');
  const { processAnnouncementEmails } = require('../src/services/announcementEmailService');
  const { prepareMunicipalCatalog, publishMunicipalCatalog } = require('../src/services/municipalCatalog');
  const database = `fixmycity_pilot_${randomBytes(8).toString('hex')}`;
  const db = await mongoose.connect(`mongodb://127.0.0.1:${port}/${database}`, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    try {
      assert.equal(db.connection.host, '127.0.0.1');
      assert.equal(db.connection.name, database);
      await db.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Authority.init(), Jurisdiction.init(), Report.init(), Notification.init(), Announcement.init()]);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { token, body, method = body ? 'POST' : 'GET', status = 200 } = {}) {
    const form = body instanceof FormData;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !form && { 'Content-Type': 'application/json' }) },
      ...(body && { body: form ? body : JSON.stringify(body) }),
    });
    const payload = await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${payload.message || response.statusText}`);
    return payload;
  }

  const password = randomBytes(16).toString('hex');
  const credentials = (role, suffix) => ({ email: `${role}-${suffix.toLowerCase()}@example.invalid`, password });
  const login = async (account) => (await request('/api/auth/login', { body: account })).token;
  const national = credentials('national', 'test');
  await User.create({ ...national, name: 'Pilot administrator', role: 'admin' });
  const nationalToken = await login(national);
  assert.deepEqual(await request('/ready'), { ready: true });

  async function createArea(token, type, name, parentId = null) {
    return (await request('/api/jurisdictions', { token, body: { type, name, parentId }, status: 201 })).area;
  }

  async function appoint(token, role, suffix, assignment) {
    const account = credentials(role, suffix);
    const { user } = await request('/api/jurisdictions/staff', { token, body: { ...account, ...assignment, name: `${role} ${suffix}` }, status: 201 });
    return { id: user._id, token: await login(account) };
  }

  async function configureDistrict(suffix, west) {
    const state = await createArea(nationalToken, 'state', suffix === 'A' ? 'Maharashtra' : 'Gujarat');
    const stateAdmin = await appoint(nationalToken, 'state', suffix, { jurisdictionId: state._id });
    const district = await createArea(stateAdmin.token, 'district', `District ${suffix}`, state._id);
    const districtAdmin = await appoint(stateAdmin.token, 'district', suffix, { jurisdictionId: district._id });
    const municipality = await createArea(districtAdmin.token, 'municipality', `Local body ${suffix}`, district._id);
    const localAdmin = await appoint(districtAdmin.token, 'local', suffix, { jurisdictionId: municipality._id });
    const { authority: ward } = await request('/api/authorities', { token: localAdmin.token, status: 201,
      body: { name: 'Ward 01', department: 'Roads', bounds: { minLat: 19, maxLat: 19.1, minLng: west, maxLng: west + 0.1 } } });
    const { authority: water } = await request('/api/authorities', { token: localAdmin.token, status: 201,
      body: { wardId: ward._id, department: 'Water' } });
    const officer = await appoint(localAdmin.token, 'officer', suffix, { authorityId: water._id });
    return { state, stateAdmin, district, municipality, districtAdmin, localAdmin, ward, water, officer };
  }

  const areaA = await configureDistrict('A', 73);
  const areaB = await configureDistrict('B', 75);
  assert.notEqual(areaA.ward.name, areaB.ward.name);
  assert.equal(areaA.ward.wardLabel, areaB.ward.wardLabel);
  await request('/api/jurisdictions/staff', { token: areaB.districtAdmin.token, status: 403,
    body: { ...credentials('outside', 'area'), name: 'Outside assignment', jurisdictionId: areaA.municipality._id } });
  await request(`/api/authorities/${areaA.ward._id}`, { token: areaB.localAdmin.token, method: 'PATCH', status: 404, body: { name: 'Outside edit' } });

  const resident = credentials('resident', 'test');
  const { token: citizen } = await request('/api/auth/register', { status: 201, body: { ...resident, name: 'Pilot resident' } });
  await request('/api/auth/send-email-otp', { token: citizen, body: {} });
  const { user } = await request('/api/auth/verify-email-otp', { token: citizen, body: { otp: verificationCodes.get(resident.email) } });
  assert.equal(user.isEmailVerified, true);

  const locationQuery = '?lat=19.05&lng=73.05&category=water';
  const routePreview = await request(`/api/authorities/locate${locationQuery}`, { token: areaA.localAdmin.token });
  assert.equal(routePreview.authority._id, areaA.water._id);
  assert.equal(routePreview.routing.activeOfficers, 1);
  const outsidePreview = await request(`/api/authorities/locate${locationQuery}`, { token: areaB.localAdmin.token });
  assert.equal(outsidePreview.authority, null);
  assert.equal(outsidePreview.routing.reason, 'outside_coverage');
  assert.deepEqual(outsidePreview.routing.matchingWards, []);

  await request('/api/users/me/residence', { token: citizen, method: 'PUT', body: {
    residence: { address: 'Test address', wardId: areaA.ward._id, emailAlerts: true },
  } });
  await User.create([
    { ...credentials('out-of-area', 'test'), name: 'Test subscriber', role: 'citizen', isEmailVerified: true,
      residence: { address: 'Test address', wardId: areaB.ward._id, emailAlerts: true } },
    { ...credentials('opted-out', 'test'), name: 'Test resident', role: 'citizen', isEmailVerified: true,
      residence: { address: 'Test address', wardId: areaA.ward._id, emailAlerts: false } },
  ]);
  const deliveries = t.mock.method(email, 'sendAnnouncementEmail', async () => ({ success: true }));
  const alertBody = { title: 'Test ward notice', body: 'Email scope is checked against the ward.' };
  await request('/api/announcements', { token: areaB.localAdmin.token, status: 403, body: { ...alertBody, authorityId: areaA.water._id } });
  const published = (await request('/api/announcements', { token: areaA.localAdmin.token, status: 201,
    body: { ...alertBody, authorityId: areaA.water._id } })).announcement;
  assert.equal(published.emailDelivery, undefined);
  await processAnnouncementEmails();
  assert.deepEqual(deliveries.mock.calls.map(({ arguments: [message] }) => message.to), [resident.email]);
  const staffAlert = (await request('/api/announcements', { token: areaA.localAdmin.token })).announcements.find(({ _id }) => _id === published._id);
  assert.deepEqual(staffAlert.emailStatus, { state: 'complete', accepted: 1, failed: 0 });
  const citizenAlert = (await request('/api/announcements', { token: citizen })).announcements.find(({ _id }) => _id === published._id);
  assert.equal(citizenAlert.emailStatus, undefined);

  const readPhoto = (name) => readFile(resolve(__dirname, '../../admin/src/assets/demo', name));
  const [before, after] = await Promise.all([readPhoto('road-before.webp'), readPhoto('road-after.webp')]);
  function photoForm(fields, photo) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
    form.append('photo', new Blob([photo], { type: 'image/webp' }), 'evidence.webp');
    return form;
  }
  const captureAt = async (lat, lng, modality = 'photo', token = citizen) => (await request('/api/reports/capture', {
    token, status: 201, body: { lat, lng, modality, timestamp: Date.now(), accuracy: 8 },
  })).captureId;
  async function reportPhoto({ lat, lng, ...fields }) {
    return photoForm({ ...fields, captureId: await captureAt(lat, lng) }, before);
  }

  const report = (await request('/api/reports', { token: citizen, status: 201, body: await reportPhoto({
    category: 'water', description: 'Water leaking beside the public footpath', lat: 19.05, lng: 73.05,
  }) })).report;
  await request('/api/reports', { token: citizen, status: 400, body: photoForm({
    category: 'water', description: 'Missing on-site capture', lat: 19.05, lng: 73.05,
  }, before) });
  assert.deepEqual(report.reporterId, { name: 'Citizen' });
  assert.equal(report.isOwnReport, true);
  assert.deepEqual((await request(`/api/reports/${report._id}`, { token: areaA.officer.token })).report.reporterId, { name: 'Citizen' });
  assert.equal((await request(`/api/reports/${report._id}`, { token: nationalToken })).report.reporterId.email, resident.email);
  assert.equal(report.authorityId._id, areaA.water._id);
  assert.equal(report.status, 'assigned');
  const repairEvidence = (token, query = '') => request(`/api/reports/repair-evidence${query}`, { token });
  const summary = await repairEvidence(areaA.localAdmin.token, `?wardId=${areaA.ward._id}`);
  assert.equal(summary.categories.length, 10);
  assert.deepEqual(summary.categories.find(({ id }) => id === 'water'), { id: 'water', department: 'Water', logged: 1, proven: 0 });
  assert.ok(summary.categories.filter(({ id }) => id !== 'water').every(({ logged, proven }) => logged === 0 && proven === 0));
  await request('/api/reports/repair-evidence', { token: citizen, status: 403 });
  await request('/api/reports/repair-evidence', { token: areaA.officer.token, status: 403 });
  await request(`/api/reports/repair-evidence?wardId=${areaA.ward._id}`, { token: areaB.districtAdmin.token, status: 404 });
  await request('/api/reports/repair-evidence?since=2026-02-30', { token: nationalToken, status: 400 });
  assert.deepEqual((await repairEvidence(areaA.districtAdmin.token, '?category=water')).reports, []);
  assert.deepEqual((await request('/api/reports', { token: areaA.officer.token })).reports.map(({ _id }) => _id), [report._id]);
  assert.deepEqual((await request('/api/reports', { token: areaB.districtAdmin.token })).reports, []);
  await request(`/api/reports/${report._id}`, { token: areaB.officer.token, status: 403 });
  await request(`/api/reports/${report._id}/manage`, { token: areaA.districtAdmin.token, method: 'PATCH', body: { authorityId: areaB.water._id }, status: 403 });
  await request(`/api/reports/${report._id}/status`, { token: areaA.officer.token, method: 'PATCH', body: { status: 'in_progress', note: 'Repair crew started work.' } });
  await request(`/api/reports/${report._id}/status`, { token: areaA.officer.token, method: 'PATCH', status: 400, body: { status: 'resolved', note: 'Repair is complete.' } });
  await request(`/api/reports/${report._id}/status`, { token: areaA.officer.token, method: 'PATCH', body: photoForm({ status: 'resolved', note: 'Repair is complete.' }, after) });
  const tracked = (await request('/api/reports/my', { token: citizen })).reports.find(({ _id }) => _id === report._id);
  assert.equal(tracked.status, 'resolved');
  assert.ok(tracked.resolvedPhotoUrl);
  assert.equal(uploads, 2);
  const resolvedSummary = await repairEvidence(areaA.districtAdmin.token);
  assert.equal(resolvedSummary.categories.find(({ id }) => id === 'water').proven, 1);
  assert.ok((await repairEvidence(areaB.districtAdmin.token)).categories.every(({ logged, proven }) => logged === 0 && proven === 0));
  assert.ok((await repairEvidence(nationalToken, '?since=2099-01-01')).categories.every(({ logged }) => logged === 0));
  const evidence = (await repairEvidence(areaA.districtAdmin.token, `?wardId=${areaA.ward._id}&category=water`)).reports;
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]._id, report._id);
  assert.equal(evidence[0].photoUrl, tracked.photoUrl);
  assert.equal(evidence[0].resolvedPhotoUrl, tracked.resolvedPhotoUrl);
  assert.equal(evidence[0].reporterId, undefined);

  const cityBoundary = {
    type: 'MultiPolygon',
    coordinates: [[[[72.99, 18.99], [73.2, 18.99], [73.2, 19.2], [72.99, 19.2], [72.99, 18.99]]]],
  };
  const actualFetch = globalThis.fetch;
  const mappedTown = (suffix, id, locality = `Local body ${suffix}`) => ({
    osm_type: 'node', osm_id: id, category: 'place', type: 'town', addresstype: 'town',
    address: { town: locality, county: 'Subdistrict', state_district: 'District B', state: 'Gujarat', country_code: 'in' },
    display_name: `${locality}, District B, Gujarat, India`,
  });
  const townC = mappedTown('C', 9100);
  const townB = mappedTown('B', 9101);
  let reverseRequests = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.origin === base) return actualFetch(input, options);
    assert.equal(url.origin, process.env.GEOCODER_BASE_URL);
    if (url.pathname === '/reverse') {
      reverseRequests++;
      assert.equal(url.searchParams.get('accept-language'), 'en');
      const lng = url.searchParams.get('lon');
      if (lng === '74.3') return { ok: false, status: 503 };
      const address = lng === '74.31' ? { ...townC.address, state_district: 'District A' }
        : lng === '74.32' ? { ...townC.address, city: 'Local body B' }
        : { ...townC.address, state_district: 'DISTRICT B District', state: 'GUJARAT' };
      return { ok: true, json: async () => ({ address }) };
    }
    assert.ok(['/search', '/lookup'].includes(url.pathname));
    if (url.pathname === '/search' && !url.searchParams.has('featureType')) {
      return { ok: true, json: async () => [townC, townB, { ...townC, osm_id: 9102, addresstype: 'village' }] };
    }
    const reference = url.searchParams.get('osm_ids');
    if (reference?.startsWith('N')) return { ok: true, json: async () => [townC, townB] };
    if (url.pathname === '/lookup') assert.equal(url.searchParams.get('osm_ids'), 'R9042');
    return { ok: true, json: async () => [{
      osm_type: 'relation', osm_id: 9042, category: 'boundary', type: 'administrative', addresstype: 'city',
      address: { country_code: 'in' }, display_name: 'Test coverage boundary', geojson: cityBoundary,
    }] };
  });
  const previewResult = await request('/api/jurisdictions/city-boundaries?q=Test', { token: nationalToken });
  assert.deepEqual(previewResult.results, [{ id: 'R9042', label: 'Test coverage boundary' }]);
  const previewBoundary = await request('/api/jurisdictions/city-boundaries/R9042', { token: nationalToken });
  assert.deepEqual(previewBoundary.boundary.geometry, cityBoundary);
  const coverageRoute = (area) => `/api/jurisdictions/${area.municipality._id}/city-coverage`;
  await request(coverageRoute(areaA), { token: areaB.districtAdmin.token, method: 'PATCH', status: 403, body: { reference: 'R9042' } });
  const coveredCity = await request(coverageRoute(areaA), { token: nationalToken, method: 'PATCH', body: { reference: 'R9042' } });
  assert.equal(coveredCity.area.coverageRef, 'R9042');
  await request(coverageRoute(areaB), { token: nationalToken, method: 'PATCH', status: 409, body: { reference: 'R9042' } });
  await request(coverageRoute(areaA), { token: nationalToken, method: 'PATCH', status: 400, body: {
    geometry: { type: 'Point', coordinates: [73.15, 19.15] },
  } });
  const imported = await request(coverageRoute(areaA), { token: nationalToken, method: 'PATCH', body: { geometry: cityBoundary } });
  assert.match(imported.area.coverageRef, /^file:[0-9a-f]{64}$/);

  const direct = (await request('/api/reports', { token: citizen, status: 201, body: await reportPhoto({
    category: 'water', description: 'Test water report outside ward but inside city coverage', lat: 19.15, lng: 73.15,
  }) })).report;
  assert.equal(direct.authorityId, null);
  assert.equal(direct.status, 'submitted');
  for (const staff of [areaA.localAdmin, areaA.districtAdmin, areaA.stateAdmin]) {
    const queue = await request('/api/reports', { token: staff.token });
    assert.equal(queue.reports.find(({ _id }) => _id === direct._id).municipalityId.name, areaA.municipality.name);
    assert.equal((await request(`/api/reports/${direct._id}`, { token: staff.token })).report._id, direct._id);
  }
  await request(`/api/reports/${direct._id}`, { token: areaB.districtAdmin.token, status: 403 });
  const directRoute = await request('/api/authorities/locate?lat=19.15&lng=73.15&category=water', { token: areaA.localAdmin.token });
  assert.equal(directRoute.routing.reason, 'city_queue');
  assert.equal(directRoute.routing.cityName, areaA.municipality.name);
  assert.equal((await request(`/api/authorities/locate${locationQuery}`, { token: areaA.localAdmin.token })).authority._id, areaA.water._id);

  const storedReport = await Report.findById(report._id).lean();
  delete storedReport._id;
  const additionalReports = await Report.insertMany(Array.from({ length: 24 }, () => ({ ...storedReport })));
  const allRepairs = await repairEvidence(areaA.districtAdmin.token);
  assert.deepEqual(allRepairs.categories.find(({ id }) => id === 'water'), {
    id: 'water', department: 'Water', logged: 26, proven: 25,
  });
  const waterQuery = `?wardId=${areaA.ward._id}&category=water`;
  const firstPage = await repairEvidence(areaA.districtAdmin.token, waterQuery);
  assert.ok(firstPage.nextCursor);
  const secondPage = await repairEvidence(areaA.districtAdmin.token, `${waterQuery}&before=${firstPage.nextCursor}`);
  assert.ok(secondPage.nextCursor);
  const lastPage = await repairEvidence(areaA.districtAdmin.token, `${waterQuery}&before=${secondPage.nextCursor}`);
  assert.equal(lastPage.nextCursor, null);
  const seen = [firstPage, secondPage, lastPage].flatMap(({ reports }) => reports.map(({ _id }) => _id));
  assert.equal(seen.length, 25);
  assert.deepEqual(new Set(seen), new Set([report._id, ...additionalReports.map(({ _id }) => String(_id))]));

  const pending = (await request('/api/reports', { token: citizen, status: 201, body: await reportPhoto({
    category: 'tree', description: 'Tree blocking access to the path', lat: 19.07, lng: 73.04,
  }) })).report;
  assert.equal(pending.status, 'submitted');
  assert.equal(pending.authorityId, null);
  assert.deepEqual(new Set((await request('/api/reports?attention=true', { token: areaA.localAdmin.token })).reports.map(({ _id }) => _id)), new Set([pending._id, direct._id]));
  assert.deepEqual((await request('/api/reports?attention=true', { token: areaB.districtAdmin.token })).reports, []);

  const city = await createArea(areaB.districtAdmin.token, 'municipality', 'Local body C', areaB.district._id);
  const cityAdmin = await appoint(areaB.districtAdmin.token, 'local', 'C', { jurisdictionId: city._id });
  assert.deepEqual((await request('/api/authorities', { token: cityAdmin.token })).authorities, []);
  const chooseLocation = (id, reference, status = 200, token = nationalToken) => request(`/api/jurisdictions/${id}/city-location`, {
    token, method: 'PATCH', status, body: { reference },
  });
  await request('/api/jurisdictions/city-locations?q=Local', { token: cityAdmin.token, status: 403 });
  assert.deepEqual((await request('/api/jurisdictions/city-locations?q=Local', { token: nationalToken })).results.map(({ id }) => id), ['N9100', 'N9101']);
  await chooseLocation(city._id, 'N9100', 403, cityAdmin.token);
  await chooseLocation(areaA.municipality._id, 'N9100', 422);
  await chooseLocation(city._id, 'N9900', 404);
  assert.equal((await chooseLocation(city._id, 'N9100')).area.locationLabel, townC.display_name);
  await chooseLocation(areaB.municipality._id, 'N9100', 409);
  await chooseLocation(areaB.municipality._id, 'N9101');

  const submitCityReport = async (lng) => (await request('/api/reports', { token: citizen, status: 201, body: await reportPhoto({
    category: 'vandalism', description: 'Damage to public property', address: 'Manually typed address', lat: 19.35, lng,
  }) })).report;
  const cityReport = await submitCityReport(74.25);
  assert.equal((await Report.findById(cityReport._id).lean()).municipalityId.toString(), city._id);
  assert.equal(cityReport.authorityId, null);
  assert.equal(cityReport.status, 'submitted');
  const lookup = '/api/authorities/locate?lat=19.35&lng=74.25&category=vandalism';
  assert.equal((await request(lookup, { token: cityAdmin.token })).routing.cityName, city.name);
  assert.equal(reverseRequests, 1, 'An exact repeat reuses the city lookup');
  for (const staff of [cityAdmin, areaB.districtAdmin, areaB.stateAdmin]) {
    assert.equal((await request(`/api/reports/${cityReport._id}`, { token: staff.token })).report._id, cityReport._id);
    assert.equal((await request('/api/reports', { token: staff.token })).reports.find(({ _id }) => _id === cityReport._id).municipalityId.name, city.name);
  }
  for (const staff of [areaB.localAdmin, areaA.districtAdmin, areaA.stateAdmin]) {
    await request(`/api/reports/${cityReport._id}`, { token: staff.token, status: 403 });
    assert.ok((await request('/api/reports', { token: staff.token })).reports.every(({ _id }) => _id !== cityReport._id));
  }
  await request(`/api/reports/${cityReport._id}/manage`, { token: cityAdmin.token, method: 'PATCH', status: 403, body: { municipalityId: areaB.municipality._id } });
  await request(`/api/reports/${cityReport._id}/status`, { token: cityAdmin.token, method: 'PATCH', body: { status: 'in_progress', note: 'The city team is working on the report.' } });
  await request(`/api/reports/${cityReport._id}/status`, { token: cityAdmin.token, method: 'PATCH', body: photoForm({ status: 'resolved', note: 'The city team completed the repair.' }, after) });
  assert.equal((await request('/api/reports/my', { token: citizen })).reports.find(({ _id }) => _id === cityReport._id).status, 'resolved');

  const review = [];
  for (const lng of [74.3, 74.31, 74.32]) {
    const unresolvedLocation = await submitCityReport(lng);
    assert.equal((await Report.findById(unresolvedLocation._id).lean()).municipalityId, null);
    review.push(unresolvedLocation._id);
  }
  const nationalReview = await request('/api/reports?attention=true', { token: nationalToken });
  assert.ok(review.every((id) => nationalReview.reports.some(({ _id }) => _id === id)));
  await request(`/api/reports/${review[0]}`, { token: cityAdmin.token, status: 403 });
  const moved = await request(`/api/reports/${review[0]}/manage`, { token: nationalToken, method: 'PATCH', body: { municipalityId: city._id } });
  assert.equal(moved.report.municipalityId.name, city.name);
  assert.equal((await request(`/api/reports/${review[0]}`, { token: cityAdmin.token })).report._id, review[0]);

  const catalogRoute = `/api/jurisdictions/${city._id}/catalog-boundaries`;
  await request(catalogRoute, { token: nationalToken, status: 409 });
  const catalogGeometry = { type: 'Polygon', coordinates: [[[74.49, 19.34], [74.51, 19.34], [74.51, 19.36], [74.49, 19.36], [74.49, 19.34]]] };
  const boundaryEntry = (code, district, stateCode, geometry = catalogGeometry) => ({ type: 'Feature',
    properties: { ulbcode: code, ulbnm: 'Local body C', distnm: district, stcode: stateCode }, geometry });
  const catalogInput = { type: 'FeatureCollection', features: [
    boundaryEntry('1001', 'District B', '24'), boundaryEntry('1002', 'District A', '27', cityBoundary),
    boundaryEntry('1003', '', '24'), boundaryEntry('1004', 'District B', '24'), boundaryEntry('1004', 'District B', '24'),
  ] };
  const prepared = prepareMunicipalCatalog(Buffer.from(JSON.stringify(catalogInput)));
  assert.equal(prepared.records.length, 2);
  assert.equal(prepared.skipped, 3);
  await publishMunicipalCatalog(prepared);
  await publishMunicipalCatalog(prepared);
  assert.equal((await Jurisdiction.findById(city._id).lean()).coverageRef, undefined);
  const reverseBeforeCatalogCoverage = reverseRequests;
  for (const staff of [{ token: nationalToken }, areaB.stateAdmin, areaB.districtAdmin]) {
    const { results } = await request(`${catalogRoute}?q=body`, { token: staff.token });
    assert.deepEqual(results, [{ id: '1001', label: 'Local body C, District B, Gujarat' }]);
  }
  await request(catalogRoute, { token: cityAdmin.token, status: 403 });
  await request(catalogRoute, { token: areaA.stateAdmin.token, status: 404 });
  await request(catalogRoute, { token: areaA.districtAdmin.token, status: 404 });
  await request(`${catalogRoute}/1002`, { token: nationalToken, status: 404 });
  const { boundary: preview } = await request(`${catalogRoute}/1001`, { token: areaB.districtAdmin.token });
  assert.deepEqual(preview.geometry, catalogGeometry);
  const confirmBoundary = (token, status, overrides = {}, code = '1001') => request(`${catalogRoute}/${code}`, {
    token, status, method: 'PATCH', body: { release: preview.release, reviewed: true, currentCoverageRef: null, ...overrides },
  });
  await confirmBoundary(cityAdmin.token, 403);
  await confirmBoundary(areaA.stateAdmin.token, 404);
  await confirmBoundary(areaB.districtAdmin.token, 404, {}, '1002');
  await confirmBoundary(areaB.districtAdmin.token, 400, { reviewed: false });
  await confirmBoundary(areaB.districtAdmin.token, 409, { release: 'stale' });
  const activation = await confirmBoundary(areaB.districtAdmin.token, 200);
  assert.match(activation.area.coverageRef, /^file:[0-9a-f]{64}$/);
  await confirmBoundary(areaB.stateAdmin.token, 409);
  const savedCoverage = await Jurisdiction.findById(city._id).lean();
  assert.equal(savedCoverage.coverageSourceCode, '1001');
  assert.equal(savedCoverage.coverageConfirmedBy.toString(), areaB.districtAdmin.id);
  assert.ok(savedCoverage.coverageConfirmedAt instanceof Date);

  const catalogReport = await submitCityReport(74.5);
  assert.equal(reverseRequests, reverseBeforeCatalogCoverage, 'Confirmed coverage routes without consulting the map provider');
  for (const staff of [cityAdmin, areaB.districtAdmin, areaB.stateAdmin]) {
    assert.equal((await request(`/api/reports/${catalogReport._id}`, { token: staff.token })).report.municipalityId.name, city.name);
  }
  await request(`/api/reports/${catalogReport._id}`, { token: areaA.stateAdmin.token, status: 403 });

  const contactCredentials = credentials('ward-contact', 'A');
  const contact = await User.create({ ...contactCredentials, name: 'Ward contact', role: 'citizen', isEmailVerified: true });
  const contactToken = await login(contactCredentials);
  const contactPath = `/api/users/${contact._id}/status`;
  await request(contactPath, { token: areaA.localAdmin.token, method: 'PATCH', status: 403,
    body: { representativeWardId: areaA.ward._id } });
  await request(contactPath, { token: nationalToken, method: 'PATCH', body: { representativeWardId: areaA.ward._id } });
  const voiceCaptureId = await captureAt(19.06, 73.05, 'voice');
  const voiceForm = new FormData();
  voiceForm.set('captureId', voiceCaptureId);
  voiceForm.set('category', 'water');
  voiceForm.set('description', 'Private voice evidence');
  voiceForm.set('lat', '0');
  voiceForm.set('lng', '0');
  voiceForm.set('voice', new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'audio/webm' }), 'voice.webm');
  const voice = (await request('/api/reports', { token: citizen, body: voiceForm, status: 201 })).report;
  assert.deepEqual(voice.location.coordinates, [73.05, 19.06]);
  assert.equal(voice.hasVoice, true);
  assert.equal(voice.voice, undefined);
  assert.equal(voice.authorityId._id, areaA.water._id);
  await request('/api/reports', { token: citizen, body: voiceForm, status: 409 });
  await request(`/api/reports/${voice._id}/voice`, { token: contactToken, status: 404 });
  await request(`/api/reports/${voice._id}/voice`, { token: areaB.officer.token, status: 404 });
  for (const token of [citizen, areaA.officer.token]) {
    assert.deepEqual(await request(`/api/reports/${voice._id}/voice`, { token }), { url: 'https://example.invalid/signed-voice' });
  }
  const merged = await request('/api/reports', { token: citizen, status: 200, body: await reportPhoto({
    category: 'water', description: 'Same leak', lat: 19.06005, lng: 73.05,
  }) });
  assert.equal(merged.report._id, voice._id);
  await request('/api/reports', { token: citizen, status: 201, body: await reportPhoto({
    category: 'water', description: 'Different leak', lat: 19.06019, lng: 73.05,
  }) });

  for (let attempt = 0; attempt < 30; attempt++) {
    const notifications = (await request('/api/notifications', { token: citizen })).notifications;
    const wardNotice = await Notification.findOne({ userId: contact._id, reportId: voice._id, type: 'corporator_report' }).lean();
    const officerNotice = await Notification.findOne({ userId: areaA.officer.id, reportId: voice._id, type: 'ward_new_report' }).lean();
    if (notifications.some(({ title, reportId }) => title.startsWith('Report Resolved:') && reportId === report._id) && wardNotice && officerNotice) {
      assert.equal(wardNotice.message, 'water reported near 19.06000, 73.05000.');
      assert.equal(wardNotice.link, '');
      assert(await Notification.exists({ userId: areaA.officer.id, reportId: report._id, type: 'officer_appreciation' }));
      return;
    }
    await delay(100);
  }
  assert.fail('A citizen resolution notice or a scoped new-report notification was not delivered.');
});
