require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const User = require('../src/models/User');
const Jurisdiction = require('../src/models/Jurisdiction');
const Authority = require('../src/models/Authority');
const Report = require('../src/models/Report');
const { signToken } = require('../src/controllers/authController');
const { resolveAuthorityForLocation } = require('../src/services/routingService');
const areaRoutes = require('../src/routes/jurisdictionRoutes');
const reportRoutes = require('../src/routes/reportRoutes');
const usersRoutes = require('../src/routes/userRoutes');

const makeId = (number) => number.toString(16).padStart(24, '0');
const state = { _id: makeId(1), name: 'State A', type: 'state', ancestorIds: [] };
const district = { _id: makeId(2), name: 'District A', type: 'district', ancestorIds: [state._id] };
const sibling = { _id: makeId(3), name: 'District B', type: 'district', ancestorIds: [state._id] };
const municipality = { _id: makeId(4), name: 'Local Body A', type: 'municipality', ancestorIds: [state._id, district._id] };
const otherMunicipality = { _id: makeId(5), name: 'Local Body B', type: 'municipality', ancestorIds: [state._id, sibling._id] };
const team = makeId(8);
const otherTeam = makeId(9);

test('a district admin can appoint municipal staff and only work with reports in their own district', async (t) => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'national-staff-fixture';
  t.after(() => { if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret; });

  const admin = { _id: makeId(10), role: 'regional_admin', jurisdictionId: district._id, isAreaOfficial: true };
  const userQuery = (value) => ({ select() { return this; }, populate() { return this; }, lean: async () => value, then(resolve) { resolve(value); } });
  t.mock.method(User, 'findById', (id) => userQuery(id === admin._id ? admin : { _id: makeId(11) }));
  t.mock.method(Jurisdiction, 'findById', (id) => userQuery([district, municipality, otherMunicipality].find(({ _id }) => _id === id)));
  t.mock.method(Jurisdiction, 'distinct', async (_key, filter) => {
    assert.equal(filter.ancestorIds, district._id);
    return [municipality._id];
  });
  t.mock.method(Authority, 'distinct', async (_key, filter) => {
    if (filter.municipalityId) assert.deepEqual(filter.municipalityId, { $in: [municipality._id] });
    return [team];
  });
  const appointed = t.mock.method(User, 'create', async () => ({ _id: makeId(11) }));
  t.mock.method(Report, 'findById', (id) => userQuery({ _id: id, authorityId: id === makeId(12) ? team : otherTeam }));
  t.mock.method(Report, 'find', () => ({ ...userQuery([]), sort() { return this; }, skip() { return this; }, limit() { return this; } }));
  const count = t.mock.method(Report, 'countDocuments', async () => 0);

  const app = express();
  app.use(express.json());
  app.use('/areas', areaRoutes);
  app.use('/reports', reportRoutes);
  app.use('/users', usersRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const token = signToken(admin);
  const request = (path, payload, method = 'POST') => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(payload ? { method, body: JSON.stringify(payload) } : {}),
  });

  const staff = { name: 'Staff A', email: 'staff@example.com', password: 'test-fixture-pass' };
  assert.equal((await request('/areas/staff', { ...staff, jurisdictionId: district._id, official: true })).status, 403);
  assert.equal((await request('/areas/staff', { ...staff, jurisdictionId: district._id })).status, 201);
  assert.equal((await request('/areas/staff', { ...staff, jurisdictionId: otherMunicipality._id })).status, 403);
  assert.equal((await request('/areas/staff', { ...staff, authorityId: otherTeam })).status, 403);
  assert.equal((await request('/areas/staff', { ...staff, jurisdictionId: municipality._id, role: 'super_admin' })).status, 201);
  assert.equal(appointed.mock.callCount(), 2);
  assert.equal(appointed.mock.calls[0].arguments[0].jurisdictionId, district._id);
  assert.equal(appointed.mock.calls[0].arguments[0].isAreaOfficial, false);
  assert.equal(appointed.mock.calls[1].arguments[0].role, 'regional_admin');
  assert.equal(appointed.mock.calls[1].arguments[0].jurisdictionId, municipality._id);
  assert.equal(appointed.mock.calls[1].arguments[0].isAreaOfficial, false);
  assert.equal((await request('/users')).status, 403);
  assert.equal((await request(`/reports/${makeId(12)}`)).status, 200);
  assert.equal((await request(`/reports/${makeId(13)}`)).status, 403);
  assert.equal((await request(`/reports/${makeId(12)}/manage`, { authorityId: otherTeam }, 'PATCH')).status, 403);
  assert.equal((await request(`/reports?authorityId=${otherTeam}`)).status, 200);
  const filter = count.mock.calls[0].arguments[0];
  assert.equal(filter.authorityId, otherTeam);
  assert.deepEqual(filter.$and, [{ $or: [{ authorityId: { $in: [team] } }, { authorityId: null, municipalityId: { $in: [municipality._id] } }] }]);
});

test('one local body can receive an unassigned report, and competing local bodies require review', async (t) => {
  const ward = { _id: team, name: 'Ward A', department: 'Roads', municipalityId: municipality._id };
  let matches = [ward, { _id: otherTeam, name: 'Legacy ward', department: 'Water' }];
  t.mock.method(Authority, 'find', (filter) => ({ lean: async () => filter.boundary ? matches : [] }));
  const result = await resolveAuthorityForLocation(0.5, 0.5, 'water');
  assert.equal(result.authority, null);
  assert.equal(result.reason, 'no_department');
  assert.equal(result.municipalityId, municipality._id);
  matches[1] = { ...matches[1], municipalityId: otherMunicipality._id };
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'water')).reason, 'ambiguous_area');
});
