require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Authority = require('../models/Authority');
const Report = require('../models/Report');
const Announcement = require('../models/Announcement');

/**
 * Guarded database seeder for local development only.
 * Requires a loopback MongoDB server and explicit confirmation.
 */
const assertSeedSafe = () => {
  const env = (process.env.NODE_ENV || 'development').toLowerCase();
  if (env === 'production') {
    console.error('❌ Refusing to run seed script when NODE_ENV=production.');
    process.exit(1);
  }
  const hasConfirmFlag = process.argv.includes('--confirm');
  const hasAllowEnv = process.env.ALLOW_SEED === 'true';
  if (!hasConfirmFlag && !hasAllowEnv) {
    console.error('❌ Seed aborted: pass --confirm or set ALLOW_SEED=true to wipe and reseed the dev database.');
    process.exit(1);
  }
  if (!process.env.MONGO_URI) {
    console.error('❌ MONGO_URI is required to run seed.');
    process.exit(1);
  }
  const localMongo = /^mongodb:\/\/(?:[^@/?#]+@)?(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|\?|$)/i;
  if (!localMongo.test(process.env.MONGO_URI)) {
    console.error('Seed aborted: MONGO_URI must point to a local MongoDB server.');
    process.exit(1);
  }
};

const seed = async () => {
  assertSeedSafe();
  const { SEED_ADMIN_PASSWORD: adminPassword, SEED_OFFICER_PASSWORD: officerPassword, SEED_CITIZEN_PASSWORD: citizenPassword } = process.env;
  if ([adminPassword, officerPassword, citizenPassword].some((password) => !password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72)) {
    throw new Error('Set all three SEED_*_PASSWORD variables to custom passwords of at least 12 characters and at most 72 UTF-8 bytes.');
  }
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to DB for dev seeding...');

  await Promise.all([
    User.deleteMany({}),
    Authority.deleteMany({}),
    Report.deleteMany({}),
    Announcement.deleteMany({}),
  ]);

  // Sample ward boundaries for local development
  const zoneDefinitions = [
    {
      name: 'Ward 01',
      department: 'Roads',
      email: 'roads-01@fixmycity.example',
      phone: '9800000001',
      boundary: {
        type: 'Polygon',
        coordinates: [[[72.60, 19.55], [72.76, 19.55], [72.76, 19.80], [72.60, 19.80], [72.60, 19.55]]],
      },
    },
    {
      name: 'Ward 02',
      department: 'Water',
      email: 'water-02@fixmycity.example',
      phone: '9800000002',
      boundary: {
        type: 'Polygon',
        coordinates: [[[72.76, 19.55], [72.95, 19.55], [72.95, 19.80], [72.76, 19.80], [72.76, 19.55]]],
      },
    },
    {
      name: 'Ward 03',
      department: 'Sanitation',
      email: 'sanitation-03@fixmycity.example',
      phone: '9800000003',
      boundary: {
        type: 'Polygon',
        coordinates: [[[72.60, 19.80], [72.95, 19.80], [72.95, 20.05], [72.60, 20.05], [72.60, 19.80]]],
      },
    },
    {
      name: 'Ward 04',
      department: 'Electrical',
      email: 'electrical-04@fixmycity.example',
      phone: '9800000004',
      boundary: {
        type: 'Polygon',
        coordinates: [[[72.78, 19.12], [72.98, 19.12], [72.98, 19.30], [72.78, 19.30], [72.78, 19.12]]],
      },
    },
    {
      name: 'Ward 05',
      department: 'Roads',
      email: 'roads-05@fixmycity.example',
      phone: '9800000005',
      boundary: {
        type: 'Polygon',
        coordinates: [[[72.78, 18.88], [72.98, 18.88], [72.98, 19.12], [72.78, 19.12], [72.78, 18.88]]],
      },
    },
  ];

  const authorities = await Authority.insertMany(
    zoneDefinitions.map(({ name, department, boundary }) => ({ name, department, boundary }))
  );

  const adminUser = await User.create({
    name: 'Municipal Super Admin',
    email: 'admin@civic.com',
    phone: '9999999999',
    password: adminPassword,
    role: 'admin',
    isEmailVerified: true,
    points: 0,
  });

  const officers = [];
  for (let i = 0; i < authorities.length; i++) {
    const auth = authorities[i];
    const meta = zoneDefinitions[i];
    const officer = await User.create({
      name: `${auth.department} Ward Officer ${i + 1}`,
      email: meta.email,
      phone: meta.phone,
      password: officerPassword,
      role: 'admin',
      authorityId: auth._id,
      isEmailVerified: true,
      points: 0,
    });
    officers.push(officer);
  }

  const citizen1 = await User.create({
    name: 'Demo Citizen 01',
    email: 'citizen@civic.com',
    phone: '9111111111',
    password: citizenPassword,
    role: 'citizen',
    isEmailVerified: true,
    points: 45,
    badges: ['first_reporter', 'verified'],
  });

  const citizen2 = await User.create({
    name: 'Demo Citizen 02',
    email: 'priya@civic.com',
    phone: '9222222222',
    password: citizenPassword,
    role: 'citizen',
    isEmailVerified: true,
    points: 15,
    badges: ['first_reporter'],
  });

  await Report.insertMany([
    {
      category: 'pothole',
      description: 'Deep pothole near the junction causing two-wheeler skids near the bus depot.',
      priority: 'high',
      status: 'in_progress',
      location: { type: 'Point', coordinates: [72.74, 19.70] },
      address: 'Bus depot, Ward 01',
      photoUrl: 'https://placehold.co/800x600/e2e8f0/1e293b?text=Sample+Road+Report',
      reporterId: citizen1._id,
      authorityId: authorities[0]._id,
      upvoteCount: 2,
      upvotes: [citizen2._id, officers[0]._id],
      pointsAwardedOnCreate: true,
      statusHistory: [
        { status: 'submitted', changedBy: citizen1._id, note: 'Reported via mobile app' },
        { status: 'assigned', changedBy: officers[0]._id, note: 'Assigned to Ward A road crew' },
        { status: 'in_progress', changedBy: officers[0]._id, note: 'Cold-mix asphalt dispatch scheduled' },
      ],
    },
    {
      category: 'water',
      description: 'Broken main water pipeline leaking continuously near the public square.',
      priority: 'high',
      status: 'assigned',
      location: { type: 'Point', coordinates: [72.79, 19.69] },
      address: 'Public square, Ward 02',
      photoUrl: 'https://placehold.co/800x600/e2e8f0/1e293b?text=Sample+Water+Leak',
      reporterId: citizen2._id,
      authorityId: authorities[1]._id,
      upvoteCount: 1,
      upvotes: [citizen1._id],
      pointsAwardedOnCreate: true,
      statusHistory: [
        { status: 'submitted', changedBy: citizen2._id, note: 'Reported via mobile app' },
        { status: 'assigned', changedBy: officers[1]._id, note: 'Valve inspection team dispatched' },
      ],
    },
    {
      category: 'streetlight',
      description: 'Three LED poles dark along the pedestrian crossing for 4 nights.',
      priority: 'medium',
      status: 'resolved',
      location: { type: 'Point', coordinates: [72.85, 19.19] },
      address: 'Pedestrian crossing, Ward 04',
      photoUrl: 'https://placehold.co/800x600/e2e8f0/1e293b?text=Sample+Streetlight',
      resolvedPhotoUrl: 'https://placehold.co/800x600/dcfce7/166534?text=Resolved+Proof',
      reporterId: citizen1._id,
      authorityId: authorities[3]._id,
      pointsAwardedOnCreate: true,
      resolvedPointsAwarded: true,
      resolvedAt: new Date(),
      statusHistory: [
        { status: 'submitted', changedBy: citizen1._id, note: 'Reported via mobile app' },
        { status: 'resolved', changedBy: officers[3]._id, note: 'Replaced faulty LED driver and tested' },
      ],
    },
  ]);

  await Announcement.create({
    title: 'Pre-Monsoon Drain Desilting Schedule',
    body: 'Ward Sanitation and Water teams will inspect and clear major stormwater drains across the sample wards this week. Citizens can continue flagging blocked culverts via the app.',
    priority: 'normal',
    createdBy: adminUser._id,
    active: true,
  });

  console.log('✅ Dev database seeded cleanly.');
  console.log('   Admin login: admin@civic.com');
  await mongoose.disconnect();
  process.exit(0);
};

seed().catch((err) => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
