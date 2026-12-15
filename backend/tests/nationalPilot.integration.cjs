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

  const app = require('../src/app');
  const User = require('../src/models/User');
  const Authority = require('../src/models/Authority');
  const Jurisdiction = require('../src/models/Jurisdiction');
  const Report = require('../src/models/Report');
  const Notification = require('../src/models/Notification');
  const Announcement = require('../src/models/Announcement');
  const { processAnnouncementEmails } = require('../src/services/announcementEmailService');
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
    const state = await createArea(nationalToken, 'state', `State ${suffix}`);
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

  const report = (await request('/api/reports', { token: citizen, status: 201, body: photoForm({
    category: 'water', description: 'Water leaking beside the public footpath', lat: 19.05, lng: 73.05,
  }, before) })).report;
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
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.origin === base) return actualFetch(input, options);
    assert.ok(['/search', '/lookup'].includes(url.pathname));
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

  const direct = (await request('/api/reports', { token: citizen, status: 201, body: photoForm({
    category: 'water', description: 'Test water report outside ward but inside city coverage', lat: 19.15, lng: 73.15,
  }, before) })).report;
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

  const pending = (await request('/api/reports', { token: citizen, status: 201, body: photoForm({
    category: 'tree', description: 'Tree blocking access to the path', lat: 19.07, lng: 73.04,
  }, before) })).report;
  assert.equal(pending.status, 'submitted');
  assert.equal(pending.authorityId, null);
  assert.deepEqual(new Set((await request('/api/reports?attention=true', { token: areaA.localAdmin.token })).reports.map(({ _id }) => _id)), new Set([pending._id, direct._id]));
  assert.deepEqual((await request('/api/reports?attention=true', { token: areaB.districtAdmin.token })).reports, []);
  for (let attempt = 0; attempt < 30; attempt++) {
    const notifications = (await request('/api/notifications', { token: citizen })).notifications;
    if (notifications.some(({ title, reportId }) => title.startsWith('Report Resolved:') && reportId === report._id)) return;
    await delay(100);
  }
  assert.fail('The citizen did not receive a stored resolution notification.');
});
