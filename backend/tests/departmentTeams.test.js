const test = require('node:test');
const assert = require('node:assert/strict');
const Authority = require('../src/models/Authority');
const Jurisdiction = require('../src/models/Jurisdiction');
const Report = require('../src/models/Report');
const User = require('../src/models/User');
const { createAuthority } = require('../src/controllers/authorityController');
const { getAllReports } = require('../src/controllers/reportController');
const { resolveAuthorityForLocation } = require('../src/services/routingService');

const wardId = '507f1f77bcf86cd799439011';
const waterId = '507f1f77bcf86cd799439012';
const electricalId = '507f1f77bcf86cd799439013';
const otherWard = '507f1f77bcf86cd799439014';
const boundary = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
const ward = { _id: wardId, name: 'Ward 01', department: 'Roads', boundary };

test.beforeEach((t) => {
  t.mock.method(Jurisdiction, 'find', () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }));
});

test('a department team inherits a ward boundary and the same department cannot be added twice', async (t) => {
  t.mock.method(Authority, 'findOne', (filter) => {
    assert.deepEqual(filter, { _id: wardId, wardId: null });
    return { lean: async () => ward };
  });
  let created = false;
  t.mock.method(Authority, 'create', async (data) => {
    if (created) throw Object.assign(new Error('duplicate team'), { code: 11000 });
    created = true;
    assert.equal(data.boundary, undefined);
    const team = new Authority(data);
    await team.validate();
    return team;
  });
  async function create(department, extra = {}) {
    const result = {};
    await createAuthority({ body: { wardId, department, ...extra } }, {
      status(status) { result.status = status; return this; },
      json(data) { result.data = data; },
    });
    return result;
  }
  assert.equal((await create('Roads')).status, 409);
  assert.equal((await create('Water', { coordinates: boundary.coordinates })).status, 400);
  const water = await create('Water');
  assert.equal(water.status, 201);
  assert.equal(String(water.data.authority.wardId), wardId);
  assert.deepEqual(water.data.authority.boundary, boundary);
  assert.equal((await create('Water')).status, 409);
});

test('complaints at the same pin go to their department and exclude teams outside the matched ward', async (t) => {
  t.mock.method(Authority, 'find', (filter) => ({ lean: async () => {
    if (filter.boundary) {
      assert.equal(filter.wardId, null);
      return filter.boundary.$geoIntersects.$geometry.coordinates[0] < 1 ? [ward] : [];
    }
    assert.deepEqual(filter.wardId, { $in: [wardId] });
    return [
      { _id: waterId, wardId, department: 'Water' },
      { _id: electricalId, wardId, department: 'Electrical' },
      { _id: otherWard, wardId: otherWard, department: 'Sanitation' },
    ].filter(({ department }) => filter.department.$in.includes(department));
  } }));
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'pothole')).authority._id, wardId);
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'water')).authority._id, waterId);
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'streetlight')).authority._id, electricalId);
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'sanitation')).reason, 'no_department');
  assert.equal((await resolveAuthorityForLocation(2, 0.5, 'water')).reason, 'outside_coverage');
});

test('all ten complaint categories route to their specialist team and existing coverage still works', async (t) => {
  const assignments = {
    pothole: 'Roads', streetlight: 'Electrical', water: 'Water', drainage: 'Drainage', sanitation: 'Sanitation',
    tree: 'Parks and Trees', traffic_signal: 'Traffic Signals', stray_animals: 'Animal Services',
    vandalism: 'Public Property', other: 'General',
  };
  let enabled = Object.values(assignments).filter((name) => name !== 'Roads');
  t.mock.method(Authority, 'find', (filter) => ({ lean: async () => {
    if (filter.boundary) return [ward];
    return enabled.filter((name) => filter.department.$in.includes(name)).map((department) => ({ _id: department, department, wardId }));
  } }));

  for (const [category, department] of Object.entries(assignments)) {
    const result = await resolveAuthorityForLocation(0.5, 0.5, category);
    assert.equal(result.department, department);
    assert.equal(result.authority.department, department);
    assert.equal(result.reason, 'matched_department');
  }

  enabled = ['Water', 'Sanitation', 'Electrical', 'General'];
  for (const [category, department] of Object.entries({ drainage: 'Water', tree: 'Sanitation', traffic_signal: 'Electrical' })) {
    const result = await resolveAuthorityForLocation(0.5, 0.5, category);
    assert.equal(result.authority.department, department);
    assert.equal(result.reason, 'department_fallback');
  }
  assert.equal((await resolveAuthorityForLocation(0.5, 0.5, 'stray_animals')).reason, 'general_fallback');
});

test('the department queue filter stays inside a scoped officer’s assignment', async (t) => {
  const lookup = t.mock.method(Authority, 'distinct', async (_path, { department, _id }) => {
    if (_id) return _id === waterId && department === 'Water' ? [waterId] : [];
    return department === 'Electrical' ? [electricalId] : [];
  });
  const query = { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve) { resolve([]); } };
  const reportFind = t.mock.method(Report, 'find', () => query);
  t.mock.method(Report, 'countDocuments', async () => 0);

  await getAllReports({ user: { authorityId: waterId }, query: { department: 'Electrical', authorityId: electricalId } }, { json() {} });
  assert.deepEqual(lookup.mock.calls[0].arguments[1], { department: 'Electrical', _id: waterId });
  assert.deepEqual(reportFind.mock.calls[0].arguments[0].authorityId, { $in: [] });

  await getAllReports({ user: {}, query: { department: 'Electrical' } }, { json() {} });
  assert.deepEqual(reportFind.mock.calls[1].arguments[0].authorityId, { $in: [electricalId] });
});

test('routing diagnostics show all wards covering the pin and keep the selected team', async (t) => {
  const overlapping = { ...ward, _id: otherWard, name: 'Ward 02', department: 'Electrical' };
  t.mock.method(Authority, 'find', (filter) => ({ lean: async () => filter.boundary ? [ward, overlapping] : [] }));
  const result = await resolveAuthorityForLocation(0.5, 0.5, 'streetlight', { includeMatchingWards: true });
  assert.equal(result.authority._id, otherWard);
  assert.deepEqual(result.matchingWards, [{ _id: wardId, name: ward.name }, { _id: otherWard, name: overlapping.name }]);
});

test('the citywide attention queue excludes closed reports and staffed teams', async (t) => {
  const staffing = t.mock.method(User, 'distinct', async () => [waterId]);
  const query = { sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; }, then(resolve) { resolve([]); } };
  t.mock.method(Report, 'find', () => query);
  const count = t.mock.method(Report, 'countDocuments', async () => 0);
  let status;
  const response = { status(code) { status = code; return this; }, json(payload) { return payload; } };
  await getAllReports({ user: { role: 'admin', authorityId: waterId }, query: { attention: 'true' } }, response);
  assert.equal(status, 403);
  assert.equal(staffing.mock.callCount(), 0);
  await getAllReports({ user: { role: 'admin' }, query: { attention: 'true', authorityId: 'unassigned' } }, response);
  assert.deepEqual(staffing.mock.calls[0].arguments, ['authorityId', { role: 'admin', authorityId: { $ne: null }, isSuspended: { $ne: true } }]);
  assert.deepEqual(count.mock.calls[0].arguments[0], {
    authorityId: null, $nor: [{ status: { $in: ['resolved', 'rejected'] } }, { authorityId: { $in: [waterId] } }],
  });
});
