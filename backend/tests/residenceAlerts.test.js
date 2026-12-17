const test = require('node:test');
const assert = require('node:assert/strict');
const Announcement = require('../src/models/Announcement');
const Authority = require('../src/models/Authority');
const User = require('../src/models/User');
const { register, serializeUser } = require('../src/controllers/authController');
const { createAnnouncement, getAnnouncements } = require('../src/controllers/announcementController');
const { getMyResidence, updateMyResidence } = require('../src/controllers/userController');
const { processAnnouncementEmails } = require('../src/services/announcementEmailService');
const email = require('../src/services/emailService');

const wardId = '507f1f77bcf86cd799439012';
const otherWard = '507f1f77bcf86cd799439013';
const userId = '507f1f77bcf86cd799439014';
const noticeId = '507f1f77bcf86cd799439015';
const residence = { address: '12 Example Road, Palghar', wardId, emailAlerts: true };
const announcement = {
  _id: noticeId, authorityId: wardId, title: 'Water outage', body: 'Supply resumes this evening.',
  priority: 'urgent', expiresAt: null, emailDelivery: { wardName: 'Market Ward' },
};

const selected = (value) => ({ select: () => ({ lean: async () => value }) });

function setEnvironment(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
}

async function call(handler, options) {
  const result = { status: 200 };
  await handler({ app: { get: () => null }, user: { _id: userId }, ...options }, {
    status(code) { result.status = code; return this; },
    json(body) { result.body = body; },
  });
  return result;
}

test('sign-up accepts an optional private residence independently of staff ward assignments', async (t) => {
  setEnvironment(t, { NODE_ENV: 'test', JWT_SECRET: 'residence-fixture-signing-key' });
  t.mock.method(Authority, 'exists', async ({ _id }) => _id === wardId);
  t.mock.method(User, 'findOne', async () => null);
  const create = t.mock.method(User, 'create', async (fields) => ({ _id: userId, ...fields }));
  const body = { name: 'Resident', email: 'resident@example.com', password: 'demo-password' };
  const registered = await call(register, { body: { ...body, residence: { ...residence, address: ' ' + residence.address }, authorityId: otherWard } });
  assert.equal(registered.status, 201);
  const fields = create.mock.calls[0].arguments[0];
  assert.deepEqual(fields.residence, residence);
  assert.equal(fields.authorityId, null);
  assert.equal(registered.body.user.residence, undefined);
  assert.equal(serializeUser({ ...fields }).residence, undefined);
  assert.equal((await call(register, { body })).status, 201);
  assert.equal(create.mock.calls[1].arguments[0].residence, undefined);
});

test('only the owner can update or remove their saved residence through the profile handlers', async (t) => {
  t.mock.method(Authority, 'exists', async ({ _id }) => _id === wardId);
  const scope = { _id: userId, role: 'citizen', isSuspended: { $ne: true } };
  let saved = null;
  t.mock.method(User, 'findOne', (filter) => {
    assert.deepEqual(filter, scope);
    return selected({ residence: saved });
  });
  const update = t.mock.method(User, 'findOneAndUpdate', (filter, change) => {
    assert.deepEqual(filter, scope);
    saved = change.$set?.residence ?? null;
    return selected({ residence: saved });
  });
  const updateWith = (value) => call(updateMyResidence, { body: { _id: 'other-user', residence: value } });
  assert.equal((await call(getMyResidence)).body.residence, null);
  assert.equal((await updateWith({ ...residence, wardId: { $ne: null } })).status, 400);
  assert.equal((await updateWith({ ...residence, wardId: otherWard })).status, 400);
  assert.equal(update.mock.callCount(), 0);
  assert.deepEqual((await updateWith({ ...residence, emailAlerts: false })).body.residence, { ...residence, emailAlerts: false });
  assert.deepEqual((await call(getMyResidence)).body.residence, { ...residence, emailAlerts: false });
  assert.equal((await updateWith(null)).body.residence, null);
});

test('area administrators queue ward emails within scope and national email is explicit', async (t) => {
  let saved;
  t.mock.method(Announcement, 'create', async (fields) => {
    saved = fields;
    return new Announcement({ ...fields, _id: noticeId });
  });
  t.mock.method(Announcement, 'findById', () => ({ populate: () => ({ populate: async () => null }) }));
  t.mock.method(Authority, 'findById', (id) => selected(id === wardId ? { name: 'Market Ward' } : null));
  const body = { title: announcement.title, body: announcement.body, authorityId: null };
  const supervisor = { user: { _id: userId, role: 'regional_admin', isAreaOfficial: true }, staffScope: { _id: otherWard, type: 'municipality' }, scopedTeams: [wardId] };
  assert.equal((await call(createAnnouncement, { user: { _id: userId, role: 'admin', authorityId: wardId }, body })).status, 403);
  assert.equal((await call(createAnnouncement, { ...supervisor, body: { ...body, authorityId: otherWard } })).status, 403);
  const scoped = await call(createAnnouncement, { ...supervisor, body: { ...body, authorityId: wardId } });
  assert.equal(scoped.status, 201);
  assert.equal(saved.authorityId, wardId);
  assert.equal(saved.emailDelivery.wardName, 'Market Ward');
  assert.equal(scoped.body.announcement.emailDelivery, undefined);
  assert.equal(scoped.body.announcement.emailStatus, undefined);
  assert.deepEqual(saved.emailStatus, { state: 'queued' });
  const national = { user: { _id: userId, role: 'admin' } };
  await call(createAnnouncement, { ...national, body });
  assert.equal(saved.emailDelivery, undefined);
  await call(createAnnouncement, { ...national, body: { ...body, sendCitywideEmail: true } });
  assert.ok(saved.emailDelivery.nextAttemptAt instanceof Date);
});

test('a department alert emails verified subscribers in its parent ward without selecting their address', async (t) => {
  let claim;
  t.mock.method(Announcement, 'findOneAndUpdate', (_filter, change) => {
    claim = change.$set['emailDelivery.lease'];
    return selected({ ...announcement, authorityId: otherWard, emailDelivery: { ...announcement.emailDelivery, wardId } });
  });
  const update = t.mock.method(Announcement, 'updateOne', (filter) => {
    assert.equal(filter['emailDelivery.lease'], claim);
    return { matchedCount: 1 };
  });
  t.mock.method(Authority, 'distinct', async (field, filter) => {
    assert.equal(field, '_id');
    assert.deepEqual(filter, { wardId: null, _id: wardId });
    return [wardId];
  });
  t.mock.method(User, 'findOne', (filter) => {
    assert.equal(filter['residence.wardId'], wardId);
    assert.equal(filter['residence.emailAlerts'], true);
    assert.equal(filter.role, 'citizen');
    assert.equal(filter.isEmailVerified, true);
    assert.deepEqual(filter.isSuspended, { $ne: true });
    return { sort: () => ({ select: (fields) => {
      assert.equal(fields, '_id email');
      return { lean: async () => filter._id ? null : { _id: userId, email: 'resident@example.com' } };
    } }) };
  });
  const send = t.mock.method(email, 'sendAnnouncementEmail', async () => ({ success: true }));
  await processAnnouncementEmails();
  assert.equal(send.mock.callCount(), 1);
  assert.equal(send.mock.calls[0].arguments[0].to, 'resident@example.com');
  assert.ok(update.mock.calls.some(({ arguments: [, changes] }) => changes.$inc?.['emailStatus.accepted'] === 1));
  assert.equal(update.mock.calls.at(-1).arguments[1].$set['emailStatus.state'], 'complete');
  assert.deepEqual(update.mock.calls.at(-1).arguments[1].$unset, { emailDelivery: 1 });
});

test('a past, ambiguous, or invalid expiry cannot publish or queue an alert', async (t) => {
  const create = t.mock.method(Announcement, 'create', async (fields) => new Announcement({ ...fields, _id: noticeId }));
  t.mock.method(Announcement, 'findById', () => ({ populate: () => ({ populate: async () => null }) }));
  const publish = (expiresAt) => call(createAnnouncement, {
    user: { _id: userId, role: 'admin' },
    body: { title: 'Water work', body: 'Maintenance is underway.', authorityId: null, sendCitywideEmail: true, expiresAt },
  });
  for (const expiry of [new Date(Date.now() - 60_000).toISOString(), '2099-02-31T13:00:00+05:30', '2099-04-01T08:00', 'next Tuesday', 3000]) {
    assert.equal((await publish(expiry)).status, 400);
  }
  assert.equal(create.mock.callCount(), 0);
  assert.equal((await publish('2099-04-01T00:15+05:30')).status, 201);
  assert.equal(create.mock.calls[0].arguments[0].expiresAt.toISOString(), '2099-03-31T18:45:00.000Z');
  assert.equal((await publish(null)).status, 201);
  assert.equal(create.mock.calls[1].arguments[0].expiresAt, null);
});

test('the delivery worker drops an already-expired alert without emailing', async (t) => {
  t.mock.method(Announcement, 'findOneAndUpdate', () => selected({ ...announcement, expiresAt: new Date(Date.now() - 1) }));
  const update = t.mock.method(Announcement, 'updateOne', async () => ({ matchedCount: 1 }));
  const send = t.mock.method(email, 'sendAnnouncementEmail', async () => ({ success: true }));
  await processAnnouncementEmails();
  assert.equal(send.mock.callCount(), 0);
  assert.equal(update.mock.calls[0].arguments[1].$set['emailStatus.state'], 'expired');
});

test('staff can check email processing while residents see only published alerts', async (t) => {
  const status = { state: 'complete', accepted: 2, failed: 1 };
  t.mock.method(email, 'isEmailGatewayConfigured', () => true);
  t.mock.method(Announcement, 'find', () => {
    let includeStatus = false;
    return {
      populate() { return this; }, sort() { return this; }, limit() { return this; },
      select(field) { assert.equal(field, '+emailStatus'); includeStatus = true; return this; },
      then(resolve) { resolve([includeStatus ? { _id: noticeId, emailStatus: status } : { _id: noticeId }]); },
    };
  });
  const staff = await call(getAnnouncements, { user: { role: 'admin' }, query: {} });
  assert.equal(staff.body.emailAvailable, true);
  assert.deepEqual(staff.body.announcements[0].emailStatus, status);
  const regional = await call(getAnnouncements, {
    user: { role: 'regional_admin' }, staffScope: { type: 'municipality', _id: otherWard }, scopedTeams: [wardId], query: {},
  });
  assert.deepEqual(regional.body.announcements[0].emailStatus, status);
  const resident = await call(getAnnouncements, { user: { role: 'citizen' }, query: {} });
  assert.equal(resident.body.emailAvailable, undefined);
  assert.equal(resident.body.announcements[0].emailStatus, undefined);
});

test('the alert email uses the ward label and links to private residence settings', async (t) => {
  setEnvironment(t, {
    RESEND_API_KEY: 'fixture-only', EMAIL_FROM: 'sender@example.com', CLIENT_URL: 'http://localhost:3000,https://example.com',
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true }));
  const result = await email.sendAnnouncementEmail({ to: 'resident@example.com', notice: announcement, recipientId: userId });
  const request = fetch.mock.calls[0].arguments[1];
  const message = JSON.parse(request.body);
  assert.equal(result.success, true);
  assert.deepEqual(message.to, ['resident@example.com']);
  assert.match(message.text, /Market Ward/);
  assert.match(message.text, /https:\/\/example\.com\/app\/profile#residence/);
  assert.equal(request.headers['Idempotency-Key'], `announcement/${noticeId}/${userId}`);
});
