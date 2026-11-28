const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-unit-suite';
process.env.NODE_ENV = 'test';

const upload = require('../src/middleware/upload');
const errorHandler = require('../src/middleware/errorHandler');
const { uploadToCloudinary } = require('../src/config/cloudinary');
const {
  computePolygonArea,
  findAuthorityForLocation,
} = require('../src/services/routingService');
const Authority = require('../src/models/Authority');
const User = require('../src/models/User');
const Report = require('../src/models/Report');
const { protect } = require('../src/middleware/auth');
const authController = require('../src/controllers/authController');
const { deleteAuthority } = require('../src/controllers/authorityController');
const userController = require('../src/controllers/userController');
const reportController = require('../src/controllers/reportController');
const notificationController = require('../src/controllers/notificationController');

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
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

test('routingService prefers matching department and smaller zone area when polygons overlap', async () => {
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
  assert.equal(sanitized.statusHistory[0].changedBy, undefined);
  assert.equal(sanitized.corroborations[0].userId, undefined);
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
  assert.match(res.body.message, /cannot upvote your own/i);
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
  assert.match(resMissingPhoto.body.message, /proof photo/i);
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
