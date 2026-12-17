const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-suite';
process.env.NODE_ENV = 'test';

const upload = require('../src/middleware/upload');
const errorHandler = require('../src/middleware/errorHandler');
const { cloudinary, reportPhotoUrl, uploadToCloudinary, uploadPrivateVoice } = require('../src/config/cloudinary');
const {
  computePolygonArea,
  findAuthorityForLocation,
  findDuplicateReport,
  resolveAuthorityForLocation,
} = require('../src/services/routingService');
const Authority = require('../src/models/Authority');
const Jurisdiction = require('../src/models/Jurisdiction');
const User = require('../src/models/User');
const Report = require('../src/models/Report');
const ReportCapture = require('../src/models/ReportCapture');
const { protect } = require('../src/middleware/auth');
const authController = require('../src/controllers/authController');
const { deleteAuthority } = require('../src/controllers/authorityController');
const userController = require('../src/controllers/userController');
const reportController = require('../src/controllers/reportController');
const notificationController = require('../src/controllers/notificationController');
const { notifyOfficersNewReport, notificationView } = require('../src/services/notificationService');
const Notification = require('../src/models/Notification');

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(name, value) {
      this.headers ??= {};
      this.headers[name] = value;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

test('GIS analytics uses aggregation expressions for overdue and open reports', async (t) => {
  const wardId = '64d000000000000000000001';
  const aggregate = t.mock.method(Report, 'aggregate', async () => []);
  t.mock.method(Authority, 'find', () => ({ select: () => ({ lean: async () => [] }) }));

  const res = makeRes();
  await reportController.getReportAnalytics({ user: { authorityId: wardId } }, res);

  const [match, aggregation] = aggregate.mock.calls[0].arguments[0];
  assert.equal(String(match.$match.authorityId), wardId);
  const { overview, byWard } = aggregation.$facet;
  const openStatus = { $not: [{ $in: ['$status', ['resolved', 'rejected']] }] };
  assert.deepEqual(overview[0].$group.overdueCount.$sum.$cond[0].$and[0], openStatus);
  assert.deepEqual(byWard[0].$group.open.$sum.$cond[0], openStatus);
  assert.equal(res.body.analytics.totalReports, 0);
  assert.equal(res.body.analytics.avgHours, null);
  assert.equal(res.body.analytics.timedResolutionCount, 0);
  assert.equal(res.body.analytics.resolutionRate, null);
  assert.equal(res.body.analytics.last7.length, 7);
  assert.equal(res.body.analytics.last7.every(({ count }) => count === 0), true);
});

test('GIS analytics averages only recorded resolution timestamps and buckets report dates in India time', async (t) => {
  const aggregate = t.mock.method(Report, 'aggregate', async (pipeline) => {
    const facet = pipeline[1].$facet;
    const start = facet.last7Days[0].$match.createdAt.$gte;
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(start);
    return [{
      overview: [{ totalReports: 3, totalUpvotes: 11, flaggedCount: 0, overdueCount: 0 }],
      byStatus: [{ _id: 'resolved', count: 3 }],
      last7Days: [{ _id: date, count: 1 }],
      resolutionTiming: [{ totalMs: 2 * 531.8 * 3600000, count: 2 }],
    }];
  });
  t.mock.method(Authority, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  const res = makeRes();
  await reportController.getReportAnalytics({ user: { role: 'admin' } }, res);

  const { last7Days, resolutionTiming } = aggregate.mock.calls[0].arguments[0][1].$facet;
  const weekStart = last7Days[0].$match.createdAt.$gte;
  assert.equal(weekStart.toISOString().slice(11), '18:30:00.000Z');
  assert.equal(last7Days[1].$group._id.$dateToString.timezone, 'Asia/Kolkata');
  assert.deepEqual(resolutionTiming[0].$match, { status: 'resolved', createdAt: { $type: 'date' }, resolvedAt: { $type: 'date' } });
  assert.deepEqual(resolutionTiming[2].$match, { durationMs: { $gte: 0 } });
  assert.equal(res.body.analytics.avgHours, 531.8);
  assert.equal(res.body.analytics.timedResolutionCount, 2);
  assert.equal(res.body.analytics.resolutionRate, 100);
  assert.equal(res.body.analytics.last7[0].count, 1);
});

test('community search excludes locations and staff search excludes account identity', async (t) => {
  const wardId = '64d000000000000000000001';
  const query = { populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, then(resolve) { resolve([]); } };
  const reportFind = t.mock.method(Report, 'find', () => query);
  t.mock.method(Report, 'countDocuments', async () => 0);
  const users = t.mock.method(User, 'find', () => ({ distinct: async () => [] }));
  t.mock.method(Authority, 'find', () => ({ distinct: async () => [] }));

  await reportController.getFeed({ query: { q: 'Palghar, pothole', status: 'submitted', page: '3' } }, makeRes());
  const citizenFilter = reportFind.mock.calls[0].arguments[0];
  assert.equal(citizenFilter.status, 'submitted');
  assert.equal(citizenFilter.$and.length, 2);
  assert.deepEqual(citizenFilter.$and[0].$or, [{ category: /palghar/i }]);
  assert.deepEqual(citizenFilter.$and[1].$or, [{ category: /pothole/i }]);
  assert.equal(users.mock.calls.length, 0);

  await reportController.getAllReports({ user: { authorityId: wardId }, query: { q: '#00000001' } }, makeRes());
  const adminFilter = reportFind.mock.calls[1].arguments[0];
  assert.equal(adminFilter.authorityId, wardId);
  assert.equal(adminFilter.$and[0].$or.at(-1).$expr.$regexMatch.regex.source, '00000001$');
  assert.equal(users.mock.calls.length, 0);

  await reportController.getAllReports({ user: { authorityId: wardId }, query: { q: 'market garbage' } }, makeRes());
  const categoryFilter = reportFind.mock.calls[2].arguments[0];
  assert.equal(categoryFilter.authorityId, wardId);
  assert.deepEqual(categoryFilter.$and[0].$or[2], { address: /market/i });
  assert.deepEqual(categoryFilter.$and[1].$or.at(-1), { category: { $in: ['sanitation'] } });
  await reportController.getAllReports({ user: { role: 'admin' }, query: { q: 'reporter' } }, makeRes());
  assert.equal(users.mock.calls.length, 0);
});

test('location lookup distinguishes provider failures from an empty result', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 503 }));
  const failed = makeRes();
  await reportController.searchLocations({ query: { q: 'Palghar test lookup', lang: 'mr' } }, failed);
  assert.equal(failed.statusCode, 503);
  const url = new URL(fetch.mock.calls[0].arguments[0]);
  assert.equal(url.searchParams.get('countrycodes'), 'in');
  assert.equal(url.searchParams.get('accept-language'), 'mr');
  assert.equal(url.searchParams.has('bounded'), false);
  assert.equal(url.searchParams.has('viewbox'), false);

  fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => [] }));
  const empty = makeRes();
  await reportController.searchLocations({ query: { q: 'Palghar test lookup', lang: 'mr' } }, empty);
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.body.results, []);

  await reportController.searchLocations({ query: { q: '400001' } }, makeRes());
  const pinUrl = new URL(fetch.mock.calls.at(-1).arguments[0]);
  assert.equal(pinUrl.searchParams.get('postalcode'), '400001');
  assert.equal(pinUrl.searchParams.has('q'), false);
});

test('seed.js aborts safely when NODE_ENV=production or confirmation flag is missing', () => {
  const seedPath = path.resolve(__dirname, '../src/utils/seed.js');

  const noConfirm = spawnSync(process.execPath, [seedPath], {
    env: { ...process.env, NODE_ENV: 'development', ALLOW_SEED: 'false' },
    encoding: 'utf8',
  });
  assert.notEqual(noConfirm.status, 0);
  assert.match(noConfirm.stderr, /Seed aborted/i);

  const prodAttempt = spawnSync(process.execPath, [seedPath, '--confirm'], {
    env: { ...process.env, NODE_ENV: 'production', ALLOW_SEED: 'true' },
    encoding: 'utf8',
  });
  assert.notEqual(prodAttempt.status, 0);
  assert.match(prodAttempt.stderr, /Refusing to run seed script/i);

  const hostedAttempt = spawnSync(process.execPath, [seedPath, '--confirm'], {
    env: { ...process.env, NODE_ENV: 'development', MONGO_URI: 'mongodb+srv://example.invalid/demo' },
    encoding: 'utf8',
  });
  assert.notEqual(hostedAttempt.status, 0);
  assert.match(hostedAttempt.stderr, /MONGO_URI must point to a local MongoDB server/i);
});

test('upload.validateImageBuffer verifies real image signatures and rejects spoofed buffers', () => {
  assert.equal(upload.validateImageBuffer(Buffer.from('<script>alert(1)</script>')), false);
  assert.equal(upload.validateImageBuffer(Buffer.from([0x00, 0x01, 0x02])), false);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const webp = Buffer.from('RIFF1234WEBPxxxx', 'ascii');
  assert.equal(upload.validateImageBuffer(jpeg), true);
  assert.equal(upload.validateImageBuffer(png), true);
  assert.equal(upload.validateImageBuffer(webp), true);
});

test('errorHandler maps file limit to 413, CORS to 403, and masks 500 details in production', () => {
  const resSize = makeRes();
  errorHandler({ code: 'LIMIT_FILE_SIZE', message: 'File too large' }, {}, resSize, () => {});
  assert.equal(resSize.statusCode, 413);

  const resCors = makeRes();
  errorHandler(new Error('Origin not allowed by CORS'), {}, resCors, () => {});
  assert.equal(resCors.statusCode, 403);

  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const res500 = makeRes();
  errorHandler(new Error('mongodb://secret:pass@host crashed'), {}, res500, () => {});
  process.env.NODE_ENV = prevEnv;
  assert.equal(res500.statusCode, 500);
  assert.equal(res500.body.message, 'Internal server error.');
});

test('uploadToCloudinary fails with 503 when unconfigured instead of saving base64', async () => {
  const prevCloud = process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_CLOUD_NAME;
  await assert.rejects(
    () => uploadToCloudinary(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])),
    (err) => err.statusCode === 503
  );
  if (prevCloud !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevCloud;
});

test('OTP hashing uses SHA-256 digest and timing-safe check', () => {
  const otp = '482913';
  const digest = authController.hashOtp(otp);
  assert.notEqual(digest, otp);
  assert.equal(digest.length, 64);
  assert.equal(authController.verifyHashedOtp(digest, otp), true);
  assert.equal(authController.verifyHashedOtp(digest, '000000'), false);
});

test('JWT signing embeds tokenVersion and protect middleware rejects invalidated versions', async () => {
  const userObj = { _id: '507f1f77bcf86cd799439011', role: 'citizen', tokenVersion: 2 };
  const token = authController.signToken(userObj);
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(decoded.tv, 2);

  const origFindById = User.findById;
  User.findById = () => ({
    select() {
      return this;
    },
    populate: async () => ({
      _id: userObj._id,
      role: 'citizen',
      tokenVersion: 3, // password changed / logged out elsewhere
      isSuspended: false,
    }),
  });

  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = makeRes();
  let nextCalled = false;
  await protect(req, res, () => {
    nextCalled = true;
  });

  User.findById = origFindById;
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('staff session tokens expire after eight hours and authentication requires an expiration', async () => {
  const userId = '507f1f77bcf86cd799439011';
  const staffToken = jwt.decode(authController.signToken({ _id: userId, role: 'admin' }));
  assert.equal(staffToken.exp - staffToken.iat, 8 * 60 * 60);
  const res = makeRes();
  const tokenWithoutExpiry = jwt.sign({ id: userId }, process.env.JWT_SECRET);
  await protect({ headers: { authorization: `Bearer ${tokenWithoutExpiry}` } }, res, () => {
    assert.fail('A session without expiration was authorized');
  });
  assert.equal(res.statusCode, 401);
});

test('password reset changes the password once and revokes sessions in the same write', async (t) => {
  const otp = '482913';
  const newPassword = 'example-new-password';
  const snapshot = {
    _id: '507f1f77bcf86cd799439011',
    resetPasswordOtp: authController.hashOtp(otp),
    resetPasswordExpires: new Date(Date.now() + 60000),
  };
  let activeDigest = snapshot.resetPasswordOtp;
  let change;
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ ...snapshot }) }));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    assert.equal(filter.resetPasswordOtp, snapshot.resetPasswordOtp);
    assert.equal(filter.resetPasswordExpires.$eq, snapshot.resetPasswordExpires);
    if (activeDigest !== filter.resetPasswordOtp) return { modifiedCount: 0 };
    activeDigest = update.$set.resetPasswordOtp;
    change = update;
    return { modifiedCount: 1 };
  });

  const req = { body: { email: 'reset-test@example.com', otp, newPassword } };
  const responses = [makeRes(), makeRes()];
  await Promise.all(responses.map((res) => authController.resetPassword(req, res)));
  assert.deepEqual(responses.map(({ statusCode }) => statusCode).sort(), [200, 400]);
  assert.equal(activeDigest, null);
  assert.equal(change.$inc.tokenVersion, 1);
  assert.equal(await bcrypt.compare(newPassword, change.$set.password), true);
});

test('rankings select no email or phone fields even for ward officers', async (t) => {
  const select = t.mock.fn(async () => []);
  t.mock.method(User, 'find', () => ({ sort: () => ({ limit: () => ({ select }) }) }));
  const res = makeRes();
  await userController.getLeaderboard({ user: { role: 'admin', authorityId: 'ward-a' } }, res);
  assert.deepEqual(res.body.leaderboard, []);
  assert.deepEqual(select.mock.calls[0].arguments[0].split(' '), ['points', 'badges']);
});

test('ticket details keep reporter contact out of the standard response for every account', async (t) => {
  const report = {
    _id: 'ticket-a',
    authorityId: { _id: 'ward-a' },
    reporterId: { _id: 'resident-a', name: 'Resident', email: 'resident@example.com', phone: '5550100', fcmToken: 'sample-private-token' },
    address: 'Private landmark', location: { coordinates: [73, 19] },
    description: 'Private report text', photoUrl: 'https://example.invalid/private-photo',
  };
  t.mock.method(Report, 'findById', () => ({ populate() { return this; }, then(resolve) { resolve(report); } }));
  const lookup = t.mock.method(User, 'findById', () => ({
    select(fields) {
      assert.equal(fields, 'name email phone -_id');
      return { lean: async () => report.reporterId };
    },
  }));
  const citizen = makeRes();
  await reportController.getReportById({ params: { id: report._id }, user: { _id: 'resident-b', role: 'citizen' } }, citizen);
  assert.equal(citizen.statusCode, 200);
  assert.deepEqual(citizen.body.report.reporterId, { name: 'Citizen' });
  assert.equal(citizen.body.report.isOwnReport, false);
  assert.equal(citizen.body.reporter, undefined);
  for (const field of ['location', 'address', 'description', 'photoUrl', 'authorityId']) {
    assert.equal(citizen.body.report[field], undefined);
  }
  const owner = makeRes();
  await reportController.getReportById({ params: { id: report._id }, user: { _id: 'resident-a', role: 'citizen' } }, owner);
  assert.equal(owner.body.report.isOwnReport, true);
  assert.deepEqual(owner.body.report.reporterId, { name: 'Citizen' });
  assert.equal(owner.body.report.address, report.address);
  assert.equal(owner.body.reporter, undefined);

  const otherWard = makeRes();
  await reportController.getReportById({ params: { id: report._id }, user: { role: 'admin', authorityId: { _id: 'ward-b' }, canViewReporterDetails: true } }, otherWard);
  assert.equal(otherWard.statusCode, 403);
  assert.equal('report' in otherWard.body, false);

  const assignedWard = makeRes();
  await reportController.getReportById({ params: { id: report._id }, user: { role: 'admin', authorityId: { _id: 'ward-a' } } }, assignedWard);
  assert.equal(assignedWard.statusCode, 200);
  assert.deepEqual(assignedWard.body.report.reporterId, { name: 'Citizen' });
  assert.equal(assignedWard.body.report.photoUrl, report.photoUrl);
  assert.equal(assignedWard.body.reporter, undefined);
  assert.equal(lookup.mock.callCount(), 0);
  const national = makeRes();
  await reportController.getReportById({ params: { id: report._id }, user: { role: 'admin' } }, national);
  assert.deepEqual(national.body.report.reporterId, { name: 'Citizen' });
  assert.equal(national.body.canViewReporterContact, true);
  assert.equal(national.body.reporter, undefined);
  assert.equal(national.headers['Cache-Control'], 'private, no-store');
  const selected = makeRes();
  await reportController.getReportById({
    params: { id: report._id }, user: { role: 'admin', authorityId: { _id: 'ward-a' }, canViewReporterDetails: true },
  }, selected);
  assert.equal(selected.body.reporter, undefined);
  assert.equal(selected.body.canViewReporterContact, undefined);
  assert.equal(lookup.mock.callCount(), 0);
});

test('escapeRegex neutralizes ReDoS / invalid regex metacharacters', () => {
  const evil = 'admin([.*+?^${}()|[]\\';
  const escaped = userController.escapeRegex(evil);
  assert.doesNotThrow(() => new RegExp(escaped, 'i'));
});

test('a ward with assigned users cannot be deleted', async (t) => {
  const id = '507f1f77bcf86cd799439011';
  t.mock.method(User, 'exists', async (filter) => {
    assert.deepEqual(filter, { authorityId: id });
    return { _id: id };
  });
  const remove = t.mock.method(Authority, 'findByIdAndDelete', async () => null);
  const res = makeRes();

  await deleteAuthority({ params: { id } }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(remove.mock.callCount(), 0);
});

test('an officer with a missing ward cannot access protected routes', async (t) => {
  const id = '507f1f77bcf86cd799439011';
  const token = authController.signToken({ _id: id });
  t.mock.method(User, 'findById', () => ({
    select() { return this; },
    populate: async () => ({
      role: 'admin',
      authorityId: null,
      populated: (field) => field === 'authorityId' ? id : undefined,
    }),
  }));
  const res = makeRes();

  await protect({ headers: { authorization: `Bearer ${token}` } }, res, () => {
    assert.fail('The invalid ward session was allowed');
  });

  assert.equal(res.statusCode, 403);
});

test('routingService prefers matching department and smaller zone area when polygons overlap', async (t) => {
  t.mock.method(Jurisdiction, 'find', () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }));
  const smallSquare = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];
  const hugeSquare = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]];
  assert.equal(computePolygonArea(smallSquare), 1);
  assert.equal(computePolygonArea(hugeSquare), 100);

  const origFind = Authority.find;
  Authority.find = () => ({
    lean: async () => [
      { _id: 'z-big-water', name: 'Huge Water', department: 'Water', boundary: { coordinates: hugeSquare } },
      { _id: 'z-big-roads', name: 'Big Roads', department: 'Roads', boundary: { coordinates: hugeSquare } },
      { _id: 'z-small-roads', name: 'Small Roads', department: 'Roads', boundary: { coordinates: smallSquare } },
    ],
  });

  const picked = await findAuthorityForLocation(0.5, 0.5, 'pothole');
  Authority.find = origFind;
  assert.equal(picked._id, 'z-small-roads');
});

test('routing uses General intake or manual review when the requested department has no coverage', async (t) => {
  t.mock.method(Jurisdiction, 'find', () => ({ select: () => ({ limit: () => ({ lean: async () => [] }) }) }));
  const water = { _id: 'water', department: 'Water' };
  const general = { _id: 'general', department: 'General' };
  let matches = [water, general];
  t.mock.method(Authority, 'find', () => ({ lean: async () => matches }));

  assert.deepEqual(await resolveAuthorityForLocation(0.5, 0.5, 'pothole'), {
    authority: general, department: 'Roads', reason: 'general_fallback', wardId: 'general',
  });
  matches = [water];
  assert.deepEqual(await resolveAuthorityForLocation(0.5, 0.5, 'pothole'), {
    authority: null, department: 'Roads', reason: 'no_department', wardId: 'water',
  });
  matches = [];
  assert.deepEqual(await resolveAuthorityForLocation(0.5, 0.5, 'pothole'), {
    authority: null, department: 'Roads', reason: 'outside_coverage',
  });
});

test('duplicate lookup stays in the selected queue, including the unassigned queue', async () => {
  const reportModel = { findOne: async (query) => query };
  for (const authorityId of ['ward-a-roads', null]) {
    const query = await findDuplicateReport(reportModel, 73.8, 18.5, 'pothole', undefined, authorityId);
    assert.equal(query.authorityId, authorityId);
    assert.equal(query.location.$near.$maxDistance, 15);
  }
});

test('queue notifications reach every active officer and escalate an unstaffed queue', async (t) => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = previousEnv; });
  const authority = { _id: 'roads', name: 'Ward A Roads' };
  const report = { _id: 'ticket', category: 'pothole', description: 'PRIVATE', address: 'PRIVATE', location: { coordinates: [70, 19] } };
  const officers = Array.from({ length: 30 }, (_, index) => ({ _id: `officer-${index}` }));
  let staffed = true;
  const emitted = [];
  const io = { to: (room) => ({ emit: (event, payload) => emitted.push([room, event, payload]) }) };
  let previousCorporators = [];
  t.mock.method(User, 'find', (query) => {
    if (query.role === 'citizen') {
      assert.equal(query.representativeWardId, authority._id);
      assert.deepEqual(query.$or, [{ isEmailVerified: true }, { isPhoneVerified: true }]);
      return { select: () => ({ lean: async () => [{ _id: 'ward-contact' }] }) };
    }
    assert.equal(query.role, 'admin');
    assert.deepEqual(query.isSuspended, { $ne: true });
    if (query.authorityId !== null) assert.equal(query.authorityId, authority._id);
    const recipients = query.authorityId === null ? [{ _id: 'citywide' }] : staffed ? officers : [];
    return { select: () => ({ lean: async () => recipients }) };
  });
  t.mock.method(Notification, 'distinct', async () => previousCorporators);
  const insert = t.mock.method(Notification, 'insertMany', async (rows) => rows);

  await notifyOfficersNewReport({ io, report, authority });
  const notices = insert.mock.calls[0].arguments[0];
  assert.deepEqual(notices.map((row) => row.userId), [...officers.map((officer) => officer._id), 'ward-contact']);
  assert.equal(notices.at(-1).type, 'corporator_report');
  assert.equal(notices.at(-1).link, '');
  assert(!JSON.stringify(notices).includes('PRIVATE'));
  assert.doesNotMatch(JSON.stringify(notices), /Ward A Roads|19\.00000|70\.00000/);
  assert.equal(emitted.at(-1)[2].reportId, undefined);
  assert.equal(emitted.length, officers.length + 1);
  previousCorporators = ['ward-contact'];
  staffed = false;
  await notifyOfficersNewReport({ io, report, authority });
  assert.equal(insert.mock.calls[1].arguments[0][0].title, 'New civic report');
  assert.deepEqual(emitted.at(-1).slice(0, 2), ['user:citywide', 'notification:new']);
});

test('older stored report alerts are redacted when read', () => {
  const old = {
    _id: 'notice', userId: 'private-account', reportId: 'report',
    title: 'Report Resolved: resident name and private address',
    message: 'private coordinates and owner phone',
    link: '/private-link',
  };
  const citizen = notificationView({ ...old, type: 'report_status' });
  assert.equal(citizen.title, 'Report Resolved');
  assert.equal(citizen.link, '/app/ticket/report');
  assert.doesNotMatch(JSON.stringify(citizen), /private|resident name/);
  const corporator = notificationView({ ...old, type: 'corporator_report' });
  assert.equal(corporator.reportId, undefined);
  assert.equal(corporator.link, '');
  assert.doesNotMatch(JSON.stringify(corporator), /private|resident name/);
});

test('sanitizeReportForPublic strips flags, raw upvotes IDs, and staff actor IDs', () => {
  const sanitized = reportController.sanitizeReportForPublic(
    {
      _id: 'r1',
      description: 'Broken pipe',
      reporterId: {
        _id: 'u1',
        name: 'Aarav',
        email: 'aarav@example.com',
        phone: '9999999999',
        isEmailVerified: true,
      },
      upvotes: ['u2', 'u3'],
      upvoteCount: 0, // simulates default: 0 on legacy doc missing upvoteCount in DB
      flags: [{ userId: 'u9', reason: 'spam' }],
      corroborations: [{ _id: 'c1', userId: 'u4', description: 'Same issue', photoUrl: 'https://x/y.jpg' }],
      statusHistory: [{ _id: 'h1', status: 'assigned', changedBy: 'staff1', actor: 'staff1', note: 'Assigned' }],
    },
    'u2'
  );

  assert.equal(sanitized.flags, undefined);
  assert.equal(sanitized.upvotes, undefined);
  assert.equal(sanitized.upvoteCount, 2);
  assert.equal(sanitized.hasUpvoted, true);
  assert.equal(sanitized.reporterId.email, undefined);
  assert.equal(sanitized.reporterId.phone, undefined);
  assert.equal(sanitized.description, undefined);
  assert.equal(sanitized.statusHistory, undefined);
  assert.equal(sanitized.corroborations, undefined);
});

test('createReport requires verified email or phone before accepting submissions', async () => {
  const req = {
    user: { _id: 'u1', isEmailVerified: false, isPhoneVerified: false },
    body: { category: 'pothole', description: 'Test', lng: '72.8', lat: '19.1' },
    file: { buffer: Buffer.from([0xff, 0xd8, 0xff]) },
  };
  const res = makeRes();
  await reportController.createReport(req, res);
  assert.equal(res.statusCode, 403);
});

test('on-site capture requires a fresh GPS fix and binds the stored location to the evidence type and owner', async (t) => {
  const owner = { _id: '000000000000000000000003', isEmailVerified: true };
  const captureId = '000000000000000000000004';
  const create = t.mock.method(ReportCapture, 'create', async (capture) => ({ id: captureId, ...capture }));
  const location = { lat: 19, lng: 73, accuracy: 8, timestamp: Date.now(), modality: 'voice' };
  for (const changes of [{ timestamp: Date.now() - 61000 }, { accuracy: 101 }, { lat: 91 }]) {
    const res = makeRes();
    await reportController.startCapture({ user: owner, body: { ...location, ...changes } }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(create.mock.calls.length, 0);
  const session = makeRes();
  await reportController.startCapture({ user: owner, body: location }, session);
  assert.equal(session.statusCode, 201);
  assert.equal(session.body.captureId, captureId);
  const [saved] = create.mock.calls[0].arguments;
  assert.deepEqual(saved.coordinates, [73, 19]);
  assert.equal(saved.userId, owner._id);
  assert.equal(saved.modality, 'voice');

  const consume = t.mock.method(ReportCapture, 'findOneAndDelete', async () => null);
  const file = { mimetype: 'audio/webm', buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]) };
  const res = makeRes();
  await reportController.createReport({
    user: owner, files: { voice: [file] }, body: { captureId, category: 'water', description: 'Leaking pipe', lat: 1, lng: 1 },
  }, res);
  assert.equal(res.statusCode, 409);
  const [predicate] = consume.mock.calls[0].arguments;
  assert.equal(predicate.userId, owner._id);
  assert.equal(predicate._id, captureId);
  assert.equal(predicate.modality, 'voice');
  assert(predicate.expiresAt.$gt instanceof Date);
});

test('private recording storage identifiers are omitted from report detail', () => {
  const report = {
    reporterId: 'account-a', voice: { publicId: 'storage/one', format: 'webm' },
    corroborations: [{ _id: 'extra', userId: 'account-b', voice: { publicId: 'storage/two', format: 'ogg' } }],
  };
  const result = reportController.sanitizeReportForPublic(report, 'account-b');
  assert.equal(result.hasVoice, undefined);
  assert.equal(result.isOwnReport, false);
  assert.equal(result.corroborations[0].canPlayVoice, true);
  assert.equal(result.corroborations[0].hasVoice, true);
  const owner = reportController.sanitizeReportForPublic(report, 'account-a');
  assert.equal(owner.hasVoice, true);
  assert.deepEqual(owner.corroborations, []);
  assert.doesNotMatch(JSON.stringify(result), /storage\/|account-[ab]/);
});

test('voice uploads use authenticated storage in a mobile-compatible audio format', async (t) => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const original = keys.map((key) => process.env[key]);
  for (const key of keys) process.env[key] = 'test-value';
  t.after(() => keys.forEach((key, index) => {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }));
  let duration = 6;
  const uploadStream = t.mock.method(cloudinary.uploader, 'upload_stream', (_, callback) => ({
    end: () => callback(null, { format: 'm4a', public_id: 'example-private', duration, audio: { codec: 'aac' } }),
  }));
  const deleted = t.mock.method(cloudinary.uploader, 'destroy', async () => {});
  assert.deepEqual(await uploadPrivateVoice(Buffer.alloc(12)), { format: 'm4a', publicId: 'example-private' });
  assert.equal(uploadStream.mock.calls[0].arguments[0].format, 'm4a');
  assert.equal(uploadStream.mock.calls[0].arguments[0].media_metadata, true);
  assert.equal(uploadStream.mock.calls[0].arguments[0].type, 'authenticated');
  assert.equal(uploadStream.mock.calls[0].arguments[0].resource_type, 'video');
  duration = 50;
  await assert.rejects(uploadPrivateVoice(Buffer.alloc(12)), /45 seconds/);
  assert.deepEqual(deleted.mock.calls[0].arguments, ['example-private', { resource_type: 'video', type: 'authenticated' }]);
});

test('new photos use authenticated storage and temporary delivery links', async (t) => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const original = keys.map((key) => process.env[key]);
  for (const key of keys) process.env[key] = 'test-value';
  t.after(() => keys.forEach((key, index) => {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }));
  const raw = 'https://res.cloudinary.com/test-value/image/authenticated/s--Abc_987--/v1/civic_reports/private.jpg';
  const uploadStream = t.mock.method(cloudinary.uploader, 'upload_stream', (_, callback) => ({
    end: () => callback(null, { secure_url: raw }),
  }));
  const sign = t.mock.method(cloudinary.utils, 'private_download_url', () => 'https://example.invalid/temporary');
  assert.equal((await uploadToCloudinary(Buffer.alloc(12))).secure_url, raw);
  assert.equal(uploadStream.mock.calls[0].arguments[0].type, 'authenticated');
  assert.equal(reportPhotoUrl(raw), 'https://example.invalid/temporary');
  const [id, format, options] = sign.mock.calls[0].arguments;
  assert.equal(id, 'civic_reports/private');
  assert.equal(format, 'jpg');
  assert.equal(options.type, 'authenticated');
  assert(options.expires_at > Date.now() / 1000);
});

test('upvoteReport prevents self-voting on own report', async () => {
  const origFindById = Report.findById;
  Report.findById = () => ({
    select: async () => ({ _id: 'r1', reporterId: 'u1', authorityId: null }),
  });

  const req = { params: { id: 'r1' }, user: { _id: 'u1' } };
  const res = makeRes();
  await reportController.upvoteReport(req, res);
  Report.findById = origFindById;

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /vote for your own report/i);
});

test('personal rewards count saved votes and extra photos separately from new reports', async (t) => {
  const userId = '64d000000000000000000001';
  const ownReports = [{ status: 'submitted', upvoteCount: 0, upvotes: ['v1', 'v2'] }];
  t.mock.method(User, 'findById', async () => ({ points: 10, badges: ['first_reporter'] }));
  t.mock.method(Report, 'find', () => ({
    select: () => ({ lean: async () => ownReports }),
    sort: () => ({ limit: async () => [] }),
  }));
  const votes = t.mock.method(Report, 'countDocuments', async () => 3);
  const photos = t.mock.method(Report, 'aggregate', async () => [{ total: 2 }]);

  const res = makeRes();
  await userController.getMyStats({ user: { _id: userId } }, res);
  assert.deepEqual(votes.mock.calls[0].arguments[0], { upvotes: userId });
  assert.deepEqual(photos.mock.calls[0].arguments[0][2], { $match: { 'corroborations.userId': userId, 'corroborations.photoUrl': { $gt: '' } } });
  assert.deepEqual(res.body.stats, {
    reportCount: 1, resolvedCount: 0, totalUpvotes: 2, maxUpvotes: 2, votesGiven: 3, photosAdded: 2,
  });
  assert.equal(res.body.points, 10);
});

test('updateStatus enforces resolution note and proof photo before resolving', async () => {
  const origFindById = Report.findById;
  Report.findById = async () => ({
    _id: 'r1',
    status: 'in_progress',
    authorityId: null,
    resolvedPhotoUrl: '',
  });

  const reqMissingNote = {
    params: { id: 'r1' },
    user: { _id: 'admin1', role: 'admin' },
    body: { status: 'resolved', note: 'ok' },
  };
  const resMissingNote = makeRes();
  await reportController.updateStatus(reqMissingNote, resMissingNote);
  assert.equal(resMissingNote.statusCode, 400);

  const reqMissingPhoto = {
    params: { id: 'r1' },
    user: { _id: 'admin1', role: 'admin' },
    body: { status: 'resolved', note: 'Fixed asphalt cleanly' },
  };
  const resMissingPhoto = makeRes();
  await reportController.updateStatus(reqMissingPhoto, resMissingPhoto);
  Report.findById = origFindById;
  assert.equal(resMissingPhoto.statusCode, 400);
  assert.match(resMissingPhoto.body.message, /photo of the finished repair/i);
});

test('deleteMyAccount rejects deletion without current password confirmation', async () => {
  const req = { user: { _id: 'u1', role: 'citizen' }, body: {} };
  const res = makeRes();
  await userController.deleteMyAccount(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /current password/i);
});

test('sendEmailOtp enforces 45-second per-account resend cooldown', async () => {
  const origFindById = User.findById;
  User.findById = () => ({
    select: async () => ({
      _id: 'u1',
      email: 'citizen@example.com',
      emailOtpLastSentAt: new Date(Date.now() - 10 * 1000), // 10s ago
    }),
  });

  const req = { user: { _id: 'u1' }, body: {}, ip: '127.0.0.1' };
  const res = makeRes();
  await authController.sendEmailOtp(req, res);
  User.findById = origFindById;

  assert.equal(res.statusCode, 429);
  assert.match(res.body.message, /wait 45 seconds/i);
});

test('unconfigured email verification reports an error and writes no code', async (t) => {
  for (const key of ['RESEND_API_KEY', 'SMTP_PASS']) {
    const original = process.env[key];
    delete process.env[key];
    t.after(() => { if (original !== undefined) process.env[key] = original; });
  }
  const save = t.mock.fn();
  t.mock.method(User, 'findById', () => ({ select: async () => ({ email: 'resident@example.com', save }) }));
  const res = makeRes();
  await authController.sendEmailOtp({ user: { _id: 'u1' }, body: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.devOtp, undefined);
  assert.equal(save.mock.callCount(), 0);
});

test('SMS reserves a cooldown and sends only to the saved number through the DLT template', async (t) => {
  for (const [key, value] of Object.entries({
    ENABLE_SMS_OTP: 'true',
    FAST2SMS_API_KEY: 'fixture-key',
    FAST2SMS_DLT_SENDER_ID: 'FIXMCT',
    FAST2SMS_DLT_MESSAGE_ID: '12345',
  })) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: 'u1', phone: '+91 98765 43210', isPhoneVerified: false }),
  }));
  const update = t.mock.method(User, 'updateOne', async () => ({ modifiedCount: 1 }));
  const dispatch = t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const message = JSON.parse(body);
    assert.equal(message.route, 'dlt');
    assert.equal(message.sender_id, 'FIXMCT');
    assert.equal(message.message, '12345');
    assert.equal(message.numbers, '9876543210');
    assert.match(message.variables_values, /^\d{6}$/);
    return { ok: true, json: async () => ({ return: true }) };
  });
  const req = { user: { _id: 'u1' }, body: {} };
  const rejected = makeRes();
  await authController.sendOtp({ ...req, body: { phone: '9876543211' } }, rejected);
  assert.equal(rejected.statusCode, 400);
  assert.equal(dispatch.mock.callCount(), 0);
  const res = makeRes();
  await authController.sendOtp(req, res);
  assert.equal(res.body.success, true);
  assert.equal(res.body.devOtp, undefined);
  assert.equal(dispatch.mock.callCount(), 1);
  const [filter, changes] = update.mock.calls[0].arguments;
  assert.equal(filter.phone, '+91 98765 43210');
  const sentCode = JSON.parse(dispatch.mock.calls[0].arguments[1].body).variables_values;
  assert.equal(changes.$set.phoneOtp, authController.hashOtp(sentCode));
});

test('markNotificationRead rejects invalid ObjectId cleanly', async () => {
  const req = { params: { id: 'not-an-id' }, user: { _id: 'u1' } };
  const res = makeRes();
  await notificationController.markNotificationRead(req, res);
  assert.equal(res.statusCode, 400);
});
