import roadBefore from '../assets/demo/road-before.webp';
import roadAfter from '../assets/demo/road-after.webp';

export type Ward = {
  _id: string;
  name: string;
  department: string;
  boundary: { type: 'Polygon'; coordinates: number[][][] };
};

export type Account = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  role: 'citizen' | 'admin';
  authorityId: string | null;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  isSuspended: boolean;
  points: number;
  badges: string[];
  tokenVersion: number;
};

export type Report = {
  _id: string;
  reporter: string | null;
  ward: string | null;
  category: string;
  description: string;
  address: string;
  location: { type: 'Point'; coordinates: [number, number] };
  photoUrl: string;
  resolvedPhotoUrl: string;
  resolvedAt: string | null;
  awardedResolution: boolean;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
  voters: string[];
  flags: { userId: string; reason: string; createdAt: string }[];
  corroborations: { userId: string; description: string; note: string; photoUrl: string; createdAt: string }[];
  statusHistory: { status: string; note: string; changedBy: string; timestamp: string }[];
};

export const roles = { citizen: 'resident', officer: 'ward-officer', super: 'city-admin' } as const;
export const demoPassword = 'FixMyCityDemo2026';
export const categories = ['pothole', 'streetlight', 'sanitation', 'water', 'drainage', 'tree', 'traffic_signal', 'stray_animals', 'vandalism', 'other'];
export const statuses = ['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'];
export const badgeLabels = ['First Reporter', 'Reporter', 'Civic Hero', 'Community Voice', 'Trending', 'Verified'];
export const badgeIds = ['first_reporter', 'reporter', 'civic_hero', 'community_voice', 'trending', 'verified'];

export function createDemoData() {
  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * 3600000).toISOString();
  const ward = (id: string, name: string, department: string, west: number, south: number, east: number, north: number): Ward => ({
    _id: id, name, department,
    boundary: { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
  });
  const wards = [
    ward('kothrud', 'Kothrud–Bavdhan', 'Roads', 73.770, 18.486, 73.835, 18.535),
    ward('shivajinagar', 'Shivajinagar', 'Electrical', 73.818, 18.523, 73.872, 18.566),
    ward('hadapsar', 'Hadapsar–Mundhwa', 'Sanitation', 73.904, 18.481, 73.982, 18.545),
  ];
  const account = (id: string, name: string, role: Account['role'], authorityId: string | null, points = 0): Account => ({
    _id: id, name, email: `${id}@fixmycity.example`, role, authorityId, points, password: demoPassword,
    phone: '', isEmailVerified: true, isPhoneVerified: false, isSuspended: false,
    tokenVersion: 0, badges: role === 'citizen' ? ['Verified'] : [],
  });
  const accounts = [
    account(roles.citizen, 'Aarav Kulkarni', 'citizen', null, 45),
    account(roles.officer, 'Neha Patil', 'admin', 'kothrud'),
    account(roles.super, 'Meera Rao', 'admin', null),
    ...['Ananya Deshmukh', 'Farhan Shaikh', 'Isha Joshi', 'Rohan Shinde', 'Zoya Khan', 'Devika Pawar', 'Sahil More', 'Nisha Jadhav', 'Sagar Desai'].map((name, i) => account(`citizen-${i}`, name, 'citizen', null, 185 - i * 15)),
  ];
  const rows: [string, string, string, number, number, string, string, string, number][] = [
    ['pothole', 'Pothole on Paud Road near the bus stop', 'Paud Road, Kothrud', 73.8081, 18.5099, 'kothrud', 'resolved', 'resident', 90],
    ['pothole', 'Damaged road surface outside the market entrance', 'Karve Road, Kothrud', 73.8206, 18.5038, 'kothrud', 'submitted', 'citizen-0', 78],
    ['streetlight', 'Two streetlights out by the pedestrian crossing', 'JM Road, Shivajinagar', 73.8500, 18.5303, 'shivajinagar', 'in_progress', 'citizen-1', 27],
    ['sanitation', 'Overflowing public bins by the market gate', 'Gadital, Hadapsar', 73.9298, 18.5064, 'hadapsar', 'assigned', 'citizen-2', 15],
    ['drainage', 'Blocked drain near the school entrance', 'Bavdhan, Pune', 73.7820, 18.5203, 'kothrud', 'submitted', 'citizen-3', 4],
  ];
  const reports: Report[] = rows.map(([category, description, address, lng, lat, ward, status, reporter, hours], i) => ({
    _id: `pune-${1001 + i}`, category, description, address, ward, reporter,
    location: { type: 'Point', coordinates: [lng, lat] },
    photoUrl: roadBefore, resolvedPhotoUrl: status === 'resolved' ? roadAfter : '',
    resolvedAt: status === 'resolved' ? ago(48) : null, awardedResolution: status === 'resolved',
    status, priority: i === 1 ? 'high' : 'medium', createdAt: ago(hours), updatedAt: ago(hours - 1),
    voters: ['citizen-4', 'citizen-5'].slice(0, i % 3), flags: i === 1 ? [{ userId: 'citizen-1', reason: 'Possible duplicate location', createdAt: ago(2) }] : [],
    corroborations: [],
    statusHistory: [
      { status: 'submitted', note: 'Resident submitted the report.', changedBy: reporter, timestamp: ago(hours) },
      ...(status !== 'submitted' ? [{ status, note: status === 'resolved' ? 'Surface repaired and inspected.' : 'Ward team reviewed the location.', changedBy: 'ward-officer', timestamp: ago(hours - 1) }] : []),
    ],
  }));
  const announcements = [
    { _id: 'monsoon', title: 'Monsoon drain inspections', body: 'Ward teams are inspecting storm drains this week. Please flag blocked drains with a photo and a map pin.', severity: 'important', authorityId: null as string | null, createdBy: roles.super as string, createdAt: ago(9), expiresAt: new Date(now + 6 * 86400000).toISOString() as string | null },
    { _id: 'road-works', title: 'Paud Road resurfacing', body: 'Expect intermittent lane restrictions near the bus stop while the resurfacing work is inspected.', severity: 'normal', authorityId: 'kothrud', createdBy: roles.officer, createdAt: ago(25), expiresAt: null },
  ];
  const notifications = [
    { _id: 'repair-ready', userId: roles.citizen as string, title: 'Paud Road repair completed', message: 'The ward added a completion photo to your report.', link: '/app/ticket/pune-1001', read: false, createdAt: ago(2) },
  ];
  return { accounts, wards, reports, announcements, notifications };
}
