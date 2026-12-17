import { createDemoData, badgeLabels, badgeIds, categories, statuses, roles, type Account, type Report, type Ward } from './demo-data';
import { emitDemo } from './socket';
import roadBefore from '../assets/demo/road-before.webp';
import roadAfter from '../assets/demo/road-after.webp';
import type { Residence } from '../context/AuthContext';
import { demoDepartments } from '../utils/departments';

const storageKey = 'fixmycity.demo.data.v2';
function load() {
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) {
      const data = JSON.parse(saved) as ReturnType<typeof createDemoData>;
      for (const report of data.reports) {
        if (report.photoUrl === '/demo/road-before.webp') report.photoUrl = roadBefore;
        if (report.resolvedPhotoUrl === '/demo/road-after.webp') report.resolvedPhotoUrl = roadAfter;
      }
      return data;
    }
  } catch { /* Private browsing may disable storage. */ }
  return createDemoData();
}
const db = load();
const otpCodes = new Map<string, { code: string; issued: number; attempts: number; lockedUntil: number }>();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const wardById = (key: string | null) => db.wards.find((ward) => ward._id === key) ?? null;
const teamWithBoundary = (team: Ward) => {
  const ward = team.wardId ? wardById(team.wardId) : null;
  return ward ? { ...team, wardName: ward.name, boundary: ward.boundary } : team;
};
const accountById = (key: string | null) => db.accounts.find((account) => account._id === key);
const activeTeamOfficers = (team: string) => db.accounts.filter((entry) => entry.role === 'admin' && !entry.isSuspended && entry.authorityId === team).length;
const active = (report: Report) => !['resolved', 'rejected'].includes(report.status);
const MAX_OTP_AGE = 600000;

export class DemoError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function fail(status: number, message: string): never { throw new DemoError(status, message); }

function persist() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(db)); } catch { /* Keep large demo uploads in memory. */ }
}
function profile(account: Account) {
  const { password: _, tokenVersion: __, residence: ___, ...publicAccount } = account;
  return { ...publicAccount, id: account._id, authorityId: wardById(account.authorityId), smsVerificationAvailable: true };
}
function ticket(report: Report, user: Account, summaryOnly = false) {
  const reporter = accountById(report.reporter);
  const staff = user.role === 'admin';
  const owner = report.reporter === user._id;
  const { reporter: _reporter, voters, flags, corroborations, statusHistory, staffRecognized: _staffRecognized, ...visible } = report;
  const summary = {
    _id: report._id, category: report.category, status: report.status,
    reporterId: { name: reporter?._id === roles.citizen ? 'ABC' : 'XYZ' },
    upvoteCount: voters.length, hasUpvoted: voters.includes(user._id), isOwnReport: owner,
  };
  if (summaryOnly || (!staff && !owner)) return summary;
  const resolutionMinutes = report.status === 'resolved' && report.resolvedAt
    ? Math.floor((Date.parse(report.resolvedAt) - Date.parse(report.createdAt)) / 60000) : undefined;
  return {
    ...visible,
    ...summary,
    isReporterDeleted: !reporter,
    authorityId: wardById(report.ward),
    userUpvoted: voters.includes(user._id),
    flags: staff ? flags.map(({ userId: _userId, ...flag }) => flag) : undefined,
    isOwner: owner,
    hasFlagged: report.flags.some((flag) => flag.userId === user._id),
    corroborations: corroborations.filter((item) => staff || item.userId === user._id)
      .map(({ userId: _userId, ...item }) => item),
    statusHistory: statusHistory.map(({ changedBy: _changedBy, ...item }) => ({ ...item, note: staff ? item.note : '' })),
    resolutionMinutes,
    resolvedOnTime: resolutionMinutes !== undefined && resolutionMinutes <= 72 * 60,
  };
}
function token(account: Account) { return `demo:${account._id}:${account.tokenVersion}`; }
function session(value: string) {
  const [prefix, accountId, version] = value.split(':');
  const account = accountById(accountId);
  if (prefix !== 'demo' || !account || String(account.tokenVersion) !== version) fail(401, 'Please sign in again.');
  if (account.isSuspended) fail(403, 'Your demo account is suspended.');
  return account;
}
export function signInDemoRole(role: keyof typeof roles) {
  const account = accountById(roles[role]);
  if (!account || account.isSuspended) fail(403, 'This demo account is unavailable.');
  return { token: token(account), user: profile(account) };
}
function shapeContains(ward: Ward, lng: number, lat: number) {
  const ring = ward.boundary.coordinates[0];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i];
    const [previousX, previousY] = ring[j];
    if ((y > lat) !== (previousY > lat) && lng < (previousX - x) * (lat - y) / (previousY - y) + x) inside = !inside;
  }
  return inside;
}
function area(ward: Ward) {
  const ring = ward.boundary.coordinates[0];
  return Math.abs(ring.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length];
    return sum + x * nextY - nextX * y;
  }, 0));
}
function route(lng: number, lat: number, category: string) {
  const departments = {
    pothole: 'Roads', streetlight: 'Electrical', water: 'Water', drainage: 'Drainage', sanitation: 'Sanitation',
    tree: 'Parks and Trees', traffic_signal: 'Traffic Signals', stray_animals: 'Animal Services', vandalism: 'Public Property',
  } as Record<string, string>;
  const existing = { drainage: 'Water', tree: 'Sanitation', traffic_signal: 'Electrical' } as Record<string, string>;
  const department = category ? (Object.hasOwn(departments, category) ? departments[category] : 'General') : null;
  const priorities = [department, Object.hasOwn(existing, category) ? existing[category] : null, 'General'];
  const matches = db.wards.filter((team) => department || !team.wardId).map(teamWithBoundary)
    .filter((ward) => shapeContains(ward, lng, lat));
  const authority = matches.filter((ward) => !department || priorities.includes(ward.department)).sort((a, b) => {
    if (department && a.department !== b.department) return priorities.indexOf(a.department) - priorities.indexOf(b.department);
    return area(a) - area(b) || a._id.localeCompare(b._id);
  })[0] ?? null;
  const reason = !matches.length ? 'outside_coverage' : !authority ? 'no_department'
    : !department ? 'location' : authority.department === department ? 'matched_department'
    : authority.department === 'General' ? 'general_fallback' : 'department_fallback';
  const matchingWards = matches.filter(({ wardId }) => !wardId).map(({ _id, name }) => ({ _id, name }));
  return { authority, reason, department, matchingWards };
}
function near(report: Report, lng: number, lat: number, meters: number) {
  const [x, y] = report.location.coordinates;
  const dx = (x - lng) * 111320 * Math.cos(lat * Math.PI / 180);
  return Math.hypot(dx, (y - lat) * 111320) <= meters;
}
function notify(userId: string, title: string, message: string, link: string) {
  const item = { _id: id(), userId, title, message, link, read: false, createdAt: now() };
  db.notifications.unshift(item);
  emitDemo('notification:new', item, [userId]);
}
function notifyQueue(report: Report) {
  const admins = db.accounts.filter((entry) => entry.role === 'admin' && !entry.isSuspended);
  const queueOfficers = admins.filter((entry) => entry.authorityId === report.ward);
  const recipients = queueOfficers.length ? queueOfficers : admins.filter((entry) => !entry.authorityId);
  recipients.forEach((entry) => notify(entry._id, 'New civic report', 'Sign in to review the report in your staff queue.', `/admin?ticket=${report._id}`));
  const team = wardById(report.ward);
  const wardId = team?.wardId || team?._id;
  if (!wardId) return;
  for (const account of db.accounts) {
    if (account.role === 'citizen' && !account.isSuspended && account.representativeWardId === wardId &&
        (account.isEmailVerified || account.isPhoneVerified)) {
      notify(account._id, 'New ward report', 'A civic report was received in your assigned ward.', '');
    }
  }
}
function reportEvent(name: string, report: Report) {
  for (const user of db.accounts) {
    if (user.role === 'admin' && user.authorityId && user.authorityId !== report.ward) continue;
    const payload = name === 'report:deleted' ? { id: report._id, _id: report._id }
      : name === 'report:upvote' ? { _id: report._id, reportId: report._id, id: report._id, upvotes: report.voters.length, upvoteCount: report.voters.length }
        : ticket(report, user, true);
    emitDemo(name, payload, [user._id]);
  }
}
function issueOtp(key: string) {
  const issued = Date.now();
  const last = otpCodes.get(key);
  if (last && issued - last.issued < 45000) fail(429, 'Wait 45 seconds before requesting a new code.');
  if (last && last.lockedUntil > issued) fail(429, 'Too many attempts. Wait 15 minutes and request a new code.');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
  otpCodes.set(key, { code, issued, attempts: 0, lockedUntil: 0 });
  return { devOtp: code, message: 'Demo code ready', expiresIn: MAX_OTP_AGE / 1000 };
}
function verifyOtp(key: string, code: string) {
  const otp = otpCodes.get(key);
  if (otp && otp.lockedUntil > Date.now()) fail(429, 'Too many attempts. Wait 15 minutes and request a new code.');
  if (!otp || Date.now() - otp.issued >= MAX_OTP_AGE) fail(400, 'This code expired. Request a new one.');
  if (otp.code !== code) {
    otp.attempts++;
    if (otp.attempts >= 5) {
      otp.lockedUntil = Date.now() + 15 * 60000;
      fail(429, 'Too many attempts. Wait 15 minutes and request a new code.');
    }
    fail(400, 'Incorrect verification code.');
  }
  otpCodes.delete(key);
}
async function photo(file: unknown): Promise<string> {
  if (!(file instanceof Blob) || !file.type.startsWith('image/')) fail(400, 'An image is required.');
  if (file.size > 5 * 1024 * 1024) fail(413, 'Choose an image smaller than 5 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new DemoError(400, 'Could not read the image.'));
    reader.readAsDataURL(file);
  });
}
function stats(reports: Report[]) {
  const group = (key: 'category' | 'status' | 'priority') => reports.reduce<Record<string, number>>((counts, report) => {
    counts[report[key]] = (counts[report[key]] ?? 0) + 1;
    return counts;
  }, {});
  const resolved = reports.filter((report) => report.status === 'resolved');
  const timings = resolved.map((report) => Date.parse(report.resolvedAt || '') - Date.parse(report.createdAt)).filter((duration) => duration >= 0);
  const last7 = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(Date.now() - (6 - index) * 86400000).toISOString().slice(0, 10);
    return { date, day: date, count: reports.filter((report) => report.createdAt.startsWith(date)).length };
  });
  return {
    totalReports: reports.length, totalUpvotes: reports.reduce((sum, report) => sum + report.voters.length, 0),
    flaggedCount: reports.filter((report) => report.flags.length).length,
    overdueCount: reports.filter((report) => active(report) && Date.now() - Date.parse(report.createdAt) > 72 * 3600000).length,
    resolutionRate: reports.length ? resolved.length * 100 / reports.length : null,
    avgHours: timings.length ? timings.reduce((sum, duration) => sum + duration, 0) / timings.length / 3600000 : null,
    timedResolutionCount: timings.length,
    byCategory: group('category'), byStatus: group('status'), byPriority: group('priority'), last7,
    wardBreakdown: db.wards.filter((ward) => reports.some((report) => report.ward === ward._id)).map((ward) => {
      const assigned = reports.filter((report) => report.ward === ward._id);
      const closed = assigned.filter((report) => report.status === 'resolved').length;
      return { id: ward._id, _id: ward._id, name: ward.name, wardName: ward.name, department: ward.department, total: assigned.length, open: assigned.filter(active).length, resolved: closed, resolutionRate: Math.round(closed * 100 / assigned.length) };
    }),
  };
}

type Input = Record<string, unknown>;
function text(value: unknown) { return typeof value === 'string' ? value.trim() : ''; }
function password(value: unknown) { if (typeof value !== 'string' || value.length < 8) fail(400, 'Use at least 8 characters.'); return value; }

function readResidence(value: unknown): Residence | null {
  if (value == null) return null;
  const fields = value as Partial<Residence>;
  if (typeof fields.address !== 'string' || !fields.address.trim() || fields.address.trim().length > 250) {
    fail(400, 'Enter your permanent residence address.');
  }
  const wardId = fields.wardId ?? null;
  if (wardId !== null && !db.wards.some((ward) => !ward.wardId && ward._id === wardId)) fail(400, 'Choose an available ward.');
  return { address: fields.address.trim(), wardId, emailAlerts: Boolean(wardId && fields.emailAlerts !== false) };
}

export async function demoRequest(method: string, url: URL, input: Input, auth: string) {
  const path = url.pathname.replace(/^\/api(?=\/)/, '');
  const query = url.searchParams;
  const get = method === 'get';
  const post = method === 'post';
  const patch = method === 'patch';
  const remove = method === 'delete';
  const email = text(input.email).toLowerCase();
  const ok = <T extends object>(value: T) => structuredClone({ success: true, ...value });
  if (path === '/public/stats' && get) return ok({
    reportCount: db.reports.length,
    resolvedCount: db.reports.filter((report) => report.status === 'resolved').length,
    wardCount: db.wards.filter((ward) => !ward.wardId).length,
  });
  if (path === '/public/wards' && get) return ok({ wards: db.wards.filter((ward) => !ward.wardId).map(({ _id, name }) => ({ _id, name })) });
  if (path === '/auth/login' && post) {
    const account = db.accounts.find((item) => item.email === email && item.password === input.password);
    if (!account) fail(401, 'Email or password is incorrect.');
    if (account.isSuspended) fail(403, 'Account suspended.');
    return ok({ token: token(account), user: profile(account) });
  }
  if (path === '/auth/forgot-password' && post) return ok(issueOtp(`reset:${email}`));
  if (path === '/auth/reset-password' && post) {
    const account = db.accounts.find((item) => item.email === email);
    if (!account) fail(400, 'No demo account with that email.');
    const nextPassword = password(input.newPassword);
    verifyOtp(`reset:${email}`, text(input.otp));
    account.password = nextPassword;
    account.tokenVersion++;
    persist();
    return ok({});
  }
  const createAccount = (role: Account['role'], authorityId: string | null) => {
    const name = text(input.name);
    const secret = password(input.password);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'A name and valid email are required.');
    if (db.accounts.some((entry) => entry.email === email)) fail(409, 'That email already has an account.');
    const account: Account = { _id: id(), name, email, password: secret, authorityId, role, phone: text(input.phone),
      isEmailVerified: role === 'admin', isPhoneVerified: false, isSuspended: false, points: 0, badges: [], tokenVersion: 0 };
    if (role === 'citizen') account.residence = readResidence(input.residence);
    db.accounts.push(account);
    persist();
    return ok({ user: profile(account), ...(role === 'citizen' ? { token: token(account) } : {}) });
  };
  if (path === '/auth/register' && post) return createAccount('citizen', null);
  if (path === '/reports/search/locations' && get) {
    const search = text(query.get('q')).toLowerCase();
    const results = search.length < 2 ? [] : db.reports.filter((report) => report.address.toLowerCase().includes(search)).map((report) => ({
      id: report._id, label: report.address, lng: report.location.coordinates[0], lat: report.location.coordinates[1],
    }));
    return ok({ results });
  }
  const lng = Number(query.get('lng'));
  const lat = Number(query.get('lat'));
  if (path === '/reports/reverse-geocode' && get) {
    const close = db.reports.find((report) => near(report, lng, lat, 250));
    return ok({ address: close?.address || route(lng, lat, '').authority?.name || '' });
  }
  const user = session(auth);
  const staff = user.role === 'admin';
  const superAdmin = staff && !user.authorityId;
  const requireStaff = () => { if (!staff) fail(403, 'Staff access is required.'); };
  const requireSuper = () => { if (!superAdmin) fail(403, 'Super-admin access is required.'); };
  const scoped = (report: Report) => !user.authorityId || user.authorityId === report.ward;
  const reportRows = (rows: Report[]) => rows.map((report) => ticket(report, user));
  if (path === '/auth/me' && get) return ok({ user: profile(user) });
  if (path === '/users/me/residence' && (get || method === 'put')) {
    if (staff) fail(403, 'Citizen access is required.');
    if (!get) {
      if (input.residence === undefined) fail(400, 'Provide or clear your residence address.');
      user.residence = readResidence(input.residence);
      persist();
    }
    return ok({ residence: user.residence ?? null });
  }
  if (path === '/auth/logout-all' && post) { user.tokenVersion++; persist(); return ok({}); }
  if (path === '/auth/send-email-otp' && post) return ok(issueOtp(`email:${user._id}`));
  if (path === '/auth/verify-email-otp' && post) {
    verifyOtp(`email:${user._id}`, text(input.otp));
    user.isEmailVerified = true;
    persist();
    return ok({ user: profile(user) });
  }
  if (path === '/auth/send-otp' && post) {
    if (!/^(?:\+?91)?[6-9]\d{9}$/.test(user.phone.replace(/[\s()-]/g, ''))) fail(400, 'Save a valid Indian mobile number in your profile first.');
    if (user.isPhoneVerified) fail(409, 'This phone number is already verified.');
    return ok(issueOtp('sms:' + user._id));
  }
  if (path === '/auth/verify-otp' && post) {
    verifyOtp('sms:' + user._id, text(input.otp));
    user.isPhoneVerified = true;
    persist();
    return ok({ user: profile(user) });
  }
  if (path === '/notifications' || path.startsWith('/notifications/')) {
    const notifications = db.notifications.filter((item) => item.userId === user._id);
    let notification;
    if (patch && path === '/notifications/read-all') notifications.forEach((item) => { item.read = true; });
    else if (patch) {
      notification = notifications.find((item) => path === `/notifications/${item._id}/read`);
      if (!notification) fail(404, 'Notification not found.');
      notification.read = true;
    }
    if (patch) persist();
    return ok({ notifications, notification, unreadCount: notifications.filter((item) => !item.read).length });
  }
  if (path === '/reports/analytics' && get) { requireStaff(); return ok({ analytics: stats(db.reports.filter(scoped)) }); }
  if (get && ['/reports', '/reports/feed', '/reports/nearby', '/reports/my'].includes(path)) {
    if (path === '/reports') requireStaff();
    const attention = path === '/reports' && query.get('attention') === 'true';
    if (attention) requireSuper();
    const unstaffed = attention ? new Set(db.wards.filter(({ _id }) => !activeTeamOfficers(_id)).map(({ _id }) => _id)) : null;
    const nearbyCategory = query.get('category');
    const terms = (query.get('q') || '').trim().slice(0, 100).toLowerCase().split(/[\s,]+/).filter(Boolean).slice(0, 5);
    const duplicateQueue = path === '/reports/nearby' && query.get('activeOnly') === 'true' && nearbyCategory
      ? route(lng, lat, nearbyCategory).authority?._id ?? null : undefined;
    let rows = db.reports.filter((row) => {
      if (path === '/reports' && !scoped(row)) return false;
      if (unstaffed && (!active(row) || (row.ward && wardById(row.ward) && !unstaffed.has(row.ward)))) return false;
      if (path === '/reports' && query.get('department') && wardById(row.ward)?.department !== query.get('department')) return false;
      if (path === '/reports/my' && row.reporter !== user._id) return false;
      if (path === '/reports/nearby' && (row.reporter !== user._id || !near(row, lng, lat, Number(query.get('radius')) || 5000))) return false;
      if (duplicateQueue !== undefined && row.ward !== duplicateQueue) return false;
      if (query.get('activeOnly') === 'true' && !active(row)) return false;
      if (query.get('status') && row.status !== query.get('status')) return false;
      if (query.get('category') && row.category !== query.get('category')) return false;
      if (query.get('flagged') === 'true' && !row.flags.length) return false;
      if (query.get('overdue') === 'true' && (!active(row) || Date.now() - Date.parse(row.createdAt) < 72 * 3600000)) return false;
      const fields = [row._id, row.category];
      if (path === '/reports') fields.push(row.description, row.address, wardById(row.ward)?.name || '');
      if (!terms.every((term) => fields.some((value) => value?.toLowerCase().includes(term.replace(/^#/, ''))))) return false;
      const ward = query.get('authorityId');
      if (ward && !user.authorityId && (row.ward || 'unassigned') !== ward) return false;
      return true;
    });
    const sort = query.get('sort');
    const rank: Record<string, number> = { high: 3, medium: 2, low: 1 };
    rows.sort((a, b) => {
      if (sort === 'oldest') return a.createdAt.localeCompare(b.createdAt);
      const difference = sort === 'popular' || sort === 'upvotes' ? b.voters.length - a.voters.length
        : sort === 'priority' ? (rank[b.priority] || 2) - (rank[a.priority] || 2) : 0;
      return difference || b.createdAt.localeCompare(a.createdAt);
    });
    const page = Math.max(1, Number(query.get('page')) || 1);
    const limit = Math.min(1000, Math.max(1, Number(query.get('limit')) || 100));
    const totalCount = rows.length;
    rows = rows.slice((page - 1) * limit, page * limit);
    return ok({ reports: path === '/reports/feed' ? rows.map((row) => ticket(row, user, true)) : reportRows(rows),
      count: rows.length, totalCount, page, totalPages: Math.max(1, Math.ceil(totalCount / limit)), ...(attention ? { attention: true } : {}) });
  }
  const vote = (report: Report, toggle: boolean) => {
    if (report.reporter === user._id) fail(400, 'You cannot upvote your own report.');
    const already = report.voters.includes(user._id);
    if (already && !toggle) return true;
    report.voters = already ? report.voters.filter((key) => key !== user._id) : [...report.voters, user._id];
    const reporter = accountById(report.reporter);
    if (reporter) reporter.points = Math.max(0, reporter.points + (already ? -5 : 5));
    reportEvent('report:upvote', report);
    return !already;
  };
  if (path === '/reports' && post) {
    if (!user.isEmailVerified && !user.isPhoneVerified) fail(403, 'Verify your email or phone before reporting.');
    const x = Number(input.lng);
    const y = Number(input.lat);
    const category = text(input.category);
    const description = text(input.description);
    if (!categories.includes(category) || !description || description.length > 500 || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) fail(400, 'Check the category, description, and location.');
    const photoUrl = await photo(input.photo);
    const { authority } = route(x, y, category);
    const ward = authority?._id ?? null;
    const duplicate = db.reports.find((item) => active(item) && item.category === category && item.ward === ward && near(item, x, y, 15));
    if (duplicate) {
      duplicate.corroborations.push({ userId: user._id, description, note: description, photoUrl, createdAt: now() });
      if (duplicate.reporter !== user._id) vote(duplicate, false);
      persist();
      reportEvent('report:updated', duplicate);
      return ok({ report: ticket(duplicate, user), merged: true, message: 'Your evidence was added to the existing ticket.' });
    }
    const status = ward ? 'assigned' : 'submitted';
    const createdAt = now();
    const report: Report = { _id: id(), reporter: user._id, ward, category, description, address: text(input.address),
      location: { type: 'Point', coordinates: [x, y] }, photoUrl, resolvedPhotoUrl: '', resolvedAt: null, awardedResolution: false,
      status, priority: 'medium', createdAt, updatedAt: createdAt,
      voters: [], flags: [], corroborations: [], statusHistory: [{ status, note: authority ? `Auto-routed to ${authority.name} (${authority.department})` : 'Awaiting manual routing', changedBy: user._id, timestamp: createdAt }] };
    db.reports.unshift(report);
    user.points += 10;
    reportEvent('report:new', report);
    notifyQueue(report);
    persist();
    return ok({ report: ticket(report, user), merged: false });
  }
  const reportMatch = path.match(/^\/reports\/([^/]+)(?:\/([^/]+))?$/);
  if (reportMatch) {
    const [, reportId, action] = reportMatch;
    const report = db.reports.find((row) => row._id === reportId);
    if (!report) fail(404, 'Report not found.');
    const owner = report.reporter === user._id;
    if (staff && !scoped(report)) fail(403, 'This ticket is outside your assigned ward.');
    if (get && !action) {
      return ok({ report: ticket(report, user), ...(superAdmin && { canViewReporterContact: Boolean(accountById(report.reporter)) }) });
    }
    if (post && action === 'reporter-contact') {
      requireSuper();
      if (!['clarify_report', 'coordinate_repair', 'verify_resolution'].includes(text(input.purpose))) fail(400, 'Choose a reason to view reporter contact details.');
      const reporter = accountById(report.reporter);
      return ok({ reporter: reporter ? { name: reporter.name, email: reporter.email, phone: reporter.phone } : null });
    }
    if (post && action === 'upvote') {
      const upvoted = vote(report, true);
      persist();
      return ok({ upvoted, upvotes: report.voters.length, upvoteCount: report.voters.length });
    }
    if (post && action === 'flag') {
      if (!report.flags.some((flag) => flag.userId === user._id)) report.flags.push({ userId: user._id, reason: text(input.reason).slice(0, 200) || 'Abuse or spam', createdAt: now() });
    } else if (remove && action === 'flags') {
      requireSuper();
      report.flags = [];
    } else if (patch && action === 'manage') {
      requireSuper();
      if ('authorityId' in input) {
        const ward = text(input.authorityId);
        if (ward && !wardById(ward)) fail(404, 'Ward not found.');
        const previousWard = report.ward;
        const nextWard = ward || null;
        if (previousWard !== nextWard) {
          report.ward = nextWard;
          if (nextWard && report.status === 'submitted') report.status = 'assigned';
          const previousOfficers = db.accounts.filter((entry) => entry.role === 'admin' && previousWard && entry.authorityId === previousWard);
          emitDemo('report:deleted', { id: report._id }, previousOfficers.map((entry) => entry._id));
          notifyQueue(report);
        }
      }
      if (['low', 'medium', 'high'].includes(text(input.priority))) report.priority = text(input.priority);
    } else if (patch && action === 'status') {
      requireStaff();
      const status = text(input.status);
      const note = text(input.note);
      if (!statuses.includes(status) || note.length < 5) fail(400, 'Choose a status and enter a note of at least five characters.');
      if (status === 'submitted' || status === 'rejected') requireSuper();
      if (status === 'resolved') {
        report.resolvedPhotoUrl = await photo(input.photo);
        report.resolvedAt = now();
        if (!report.staffRecognized && report.status !== 'resolved' && Date.now() - Date.parse(report.createdAt) <= 72 * 3600000) {
          report.staffRecognized = true;
          notify(user._id, 'Thank you for resolving this report on time', 'Repair evidence was submitted within 72 hours.', `/admin?ticket=${report._id}`);
        }
        const reporter = accountById(report.reporter);
        if (reporter && !report.awardedResolution) reporter.points += 20;
        report.awardedResolution = true;
      }
      report.status = status;
      report.statusHistory.push({ status, note, changedBy: user._id, timestamp: now() });
      if (report.reporter) notify(report.reporter, 'Report status updated', 'Sign in to view the latest report status.', `/app/ticket/${report._id}`);
    } else if (post && action === 'reopen') {
      const reason = text(input.reason);
      if (!owner || report.status !== 'resolved' || reason.length < 5) fail(400, 'Only the owner can reopen a resolved report with a reason.');
      report.status = report.ward ? 'assigned' : 'submitted';
      report.resolvedAt = null;
      report.statusHistory.push({ status: report.status, note: reason, changedBy: user._id, timestamp: now() });
    } else if (patch && !action) {
      if (!owner || report.status !== 'submitted') fail(403, 'Only the owner may edit a submitted report.');
      const description = text(input.description);
      const category = text(input.category);
      if (!description || description.length > 500 || !categories.includes(category)) fail(400, 'Check the description and category.');
      Object.assign(report, { description, category });
    } else if (remove && !action) {
      if (staff) requireSuper();
      if (!staff && (!owner || report.status !== 'submitted')) fail(403, 'Only the owner may withdraw a submitted report.');
      db.reports.splice(db.reports.indexOf(report), 1);
      if (owner && !staff) user.points = Math.max(0, user.points - 10);
      reportEvent('report:deleted', report);
      persist();
      return ok({ id: report._id });
    } else fail(404, 'Demo route not found.');
    report.updatedAt = now();
    reportEvent('report:updated', report);
    persist();
    return ok({ report: ticket(report, user), flagged: report.flags.some((flag) => flag.userId === user._id) });
  }
  if (path === '/authorities' && get) return ok({ departments: demoDepartments, authorities: db.wards.map((ward) => ({
    ...teamWithBoundary(ward), reportCount: db.reports.filter((report) => report.ward === ward._id).length,
    ...(superAdmin ? { activeOfficers: activeTeamOfficers(ward._id), openReportCount: db.reports.filter((report) => report.ward === ward._id && active(report)).length } : {}),
  })) });
  if (path === '/authorities/locate' && get) {
    const { authority, reason, department, matchingWards } = route(lng, lat, query.get('category') || '');
    const activeOfficers = authority && superAdmin ? activeTeamOfficers(authority._id) : undefined;
    return ok({ authority, routing: { reason, department, activeOfficers, ...(superAdmin ? { matchingWards } : {}) } });
  }
  if (path === '/authorities' || path.startsWith('/authorities/')) {
    requireSuper();
    const key = path.split('/')[2];
    const existing = key ? wardById(key) : null;
    if (key && !existing) fail(404, 'Ward not found.');
    if (remove && existing) {
      if (db.accounts.some((account) => account.authorityId === key)) fail(409, 'Reassign staff before deleting this ward.');
      if (db.wards.some((team) => team.wardId === key)) fail(409, 'Remove linked department teams first.');
      db.reports.forEach((report) => { if (report.ward === key) report.ward = null; });
      db.wards.splice(db.wards.indexOf(existing), 1);
      persist();
      return ok({ id: key });
    }
    if (!post && !patch) fail(404, 'Demo route not found.');
    const department = text(input.department);
    if (!demoDepartments.includes(department)) fail(400, 'Choose a valid department.');
    if (post && input.wardId != null) {
      const ward = wardById(text(input.wardId));
      if (!ward || ward.wardId) fail(404, 'Ward not found.');
      if (input.coordinates !== undefined || input.bounds !== undefined) fail(400, 'Department teams use the existing ward boundary.');
      if (ward.department === department || db.wards.some((team) => team.wardId === ward._id && team.department === department)) {
        fail(409, 'This ward already has that department.');
      }
      const authority: Ward = { _id: id(), name: `${ward.name} — ${department}`, department, wardId: ward._id, boundary: ward.boundary };
      db.wards.push(authority);
      persist();
      return ok({ authority: teamWithBoundary(authority) });
    }
    if (existing?.wardId) fail(400, 'Edit the ward to change the shared boundary.');
    if (existing && db.wards.some((team) => team.wardId === existing._id && team.department === department)) {
      fail(409, 'This ward already has that department.');
    }
    const coordinates = input.coordinates as number[][][] | undefined;
    const bounds = input.bounds as {minLat: number; minLng: number; maxLat: number; maxLng: number} | undefined;
    const box = bounds ? [[[bounds.minLng, bounds.minLat], [bounds.maxLng, bounds.minLat], [bounds.maxLng, bounds.maxLat], [bounds.minLng, bounds.maxLat], [bounds.minLng, bounds.minLat]]] : undefined;
    const ring = coordinates?.[0] || box?.[0] || existing?.boundary.coordinates[0];
    const name = text(input.name);
    if (!name || !ring || ring.length < 3 || ring.some((point) => point.some((value) => !Number.isFinite(value)))) fail(400, 'Enter a name, department, and valid ward boundary.');
    const authority: Ward = { _id: key || id(), name, department, boundary: { type: 'Polygon', coordinates: [[...ring, ...(String(ring[0]) !== String(ring.at(-1)) ? [ring[0]] : [])]] } };
    if (area(authority) === 0) fail(400, 'The boundary must enclose an area.');
    if (existing) Object.assign(existing, authority);
    else db.wards.push(authority);
    persist();
    return ok({ authority });
  }
  if (path === '/announcements' && get) return ok({ announcements: db.announcements.filter((item) =>
    (!item.expiresAt || Date.parse(item.expiresAt) > Date.now()) && (!user.authorityId || !item.authorityId || item.authorityId === user.authorityId)
  ).map((item) => ({ ...item, priority: item.severity, authorityId: wardById(item.authorityId), createdBy: { name: accountById(item.createdBy)?.name } })) });
  if (path === '/announcements' && post) {
    requireSuper();
    const title = text(input.title), body = text(input.body);
    if (!title || !body) fail(400, 'Enter a title and message.');
    const expiresAt = text(input.expiresAt);
    if (expiresAt && !(Date.parse(expiresAt) > Date.now())) fail(400, 'Alert expiry must be in the future.');
    const item = { _id: id(), title, body, severity: text(input.priority) || 'normal', authorityId: user.authorityId || text(input.authorityId) || null,
      createdBy: user._id, createdAt: now(), expiresAt: expiresAt || null };
    db.announcements.unshift(item);
    persist();
    emitDemo('announcement:new', { ...item, priority: item.severity, authorityId: wardById(item.authorityId) },
      db.accounts.filter((entry) => !entry.authorityId || !item.authorityId || entry.authorityId === item.authorityId).map((entry) => entry._id));
    return ok({ announcement: item });
  }
  if (path.startsWith('/announcements/') && remove) {
    requireSuper();
    const item = db.announcements.find((entry) => path === `/announcements/${entry._id}`);
    if (!item) fail(404, 'Advisory not found.');
    db.announcements.splice(db.announcements.indexOf(item), 1);
    persist();
    emitDemo('announcement:deleted', { id: item._id });
    return ok({});
  }
  const userStats = (account: Account) => {
    const own = db.reports.filter((report) => report.reporter === account._id);
    const reportCount = own.length, resolvedCount = own.filter((report) => report.status === 'resolved').length;
    const totalUpvotes = own.reduce((sum, report) => sum + report.voters.length, 0);
    const maxUpvotes = Math.max(0, ...own.map((report) => report.voters.length));
    const earned = [reportCount >= 1, reportCount >= 5, reportCount >= 20, totalUpvotes >= 10, maxUpvotes >= 20, resolvedCount >= 1];
    const votesGiven = db.reports.filter((report) => report.voters.includes(account._id)).length;
    const photosAdded = db.reports.reduce((count, report) =>
      count + report.corroborations.filter((photo) => photo.userId === account._id).length, 0);
    return { points: account.points, badges: badgeIds.filter((_, index) => earned[index]), stats: { reportCount, resolvedCount, totalUpvotes, maxUpvotes, votesGiven, photosAdded } };
  };
  if (path === '/users/me/stats' && get) return ok({ ...userStats(user), allBadges: badgeLabels.map((label, index) => ({ id: badgeIds[index], label })) });
  if (path === '/users/leaderboard' && get) {
    const members = db.accounts.filter((entry) => entry.role === 'citizen' && !entry.isSuspended).sort((a, b) => b.points - a.points).slice(0, 10);
    return ok({ leaderboard: members.map((entry, index) => ({
      _id: `rank-${index + 1}`, name: entry._id === roles.citizen ? 'ABC' : `Citizen ${index + 1}`,
      points: entry.points, badges: userStats(entry).badges, isMe: entry._id === user._id,
    })) });
  }
  function deleteAccount(account: Account) {
    db.accounts.splice(db.accounts.indexOf(account), 1);
    db.reports.forEach((report) => {
      if (report.reporter === account._id) report.reporter = null;
      report.flags = report.flags.filter((flag) => flag.userId !== account._id);
      report.voters = report.voters.filter((key) => key !== account._id);
    });
    db.notifications = db.notifications.filter((entry) => entry.userId !== account._id);
    persist();
  }
  if (path === '/users/me' && patch) {
    if (text(input.name)) user.name = text(input.name);
    if (typeof input.phone === 'string' && user.phone !== text(input.phone)) {
      user.phone = text(input.phone);
      user.isPhoneVerified = false;
      otpCodes.delete('sms:' + user._id);
    }
    persist();
    return ok({ user: profile(user) });
  }
  if (path === '/users/me/password' && patch) {
    if (user.password !== input.currentPassword) fail(400, 'Current password is incorrect.');
    user.password = password(input.newPassword);
    user.tokenVersion++;
    persist();
    return ok({ token: token(user) });
  }
  if (path === '/users/me' && remove) {
    if (user.password !== input.password) fail(400, 'Current password is incorrect.');
    if (superAdmin && db.accounts.filter((entry) => entry.role === 'admin' && !entry.authorityId && !entry.isSuspended).length <= 1) fail(400, 'Keep at least one active super admin.');
    deleteAccount(user);
    return ok({});
  }
  if (path === '/users' && get) { requireSuper(); return ok({ users: db.accounts.map((entry) => ({ ...profile(entry), reportCount: userStats(entry).stats.reportCount })) }); }
  if (path === '/users/admin' && post) {
    requireSuper();
    if (input.authorityId !== null && !text(input.authorityId)) fail(400, 'Choose a team or citywide access.');
    const ward = text(input.authorityId) || null;
    if (ward && !wardById(ward)) fail(404, 'Ward not found.');
    return createAccount('admin', ward);
  }
  const userMatch = path.match(/^\/users\/([^/]+)(?:\/status)?$/);
  if (userMatch && (patch || remove)) {
    requireSuper();
    const target = accountById(userMatch[1]);
    if (!target) fail(404, 'Account not found.');
    if (target === user) fail(400, 'You cannot change your own access here.');
    if (remove) { deleteAccount(target); return ok({}); }
    const ward = 'authorityId' in input ? text(input.authorityId) || null : target.authorityId;
    if (ward && !wardById(ward)) fail(404, 'Ward not found.');
    target.authorityId = ward;
    if ((input.role === 'admin' || input.role === 'citizen') && target.role !== input.role) {
      target.role = input.role;
      target.representativeWardId = null;
    }
    if ('representativeWardId' in input) {
      const ward = wardById(text(input.representativeWardId));
      if (input.representativeWardId && (!ward || ward.wardId || target.role !== 'citizen' || target.isSuspended ||
        !(target.isEmailVerified || target.isPhoneVerified))) fail(400, 'Choose a ward and a verified active citizen.');
      target.representativeWardId = ward?._id || null;
    }
    if (typeof input.isSuspended === 'boolean') target.isSuspended = input.isSuspended;
    if ('authorityId' in input || 'role' in input || typeof input.isSuspended === 'boolean') target.tokenVersion++;
    persist();
    return ok({ user: profile(target) });
  }
  fail(404, 'Demo route not found.');
}

export async function simulateIncomingReport() {
  const resident = accountById(roles.citizen) || db.accounts.find((account) => account.role === 'citizen' && account.isEmailVerified && !account.isSuspended);
  const officer = accountById(roles.officer);
  const assignedTeam = wardById(officer?.authorityId || 'ward-01');
  const ward = assignedTeam && teamWithBoundary(assignedTeam);
  if (!resident || !ward) fail(409, 'The sample resident or ward is unavailable.');
  const ring = ward.boundary.coordinates[0].slice(0, -1);
  const [centerLng, centerLat] = ring.reduce(([sumLng, sumLat], [lng, lat]) => [sumLng + lng / ring.length, sumLat + lat / ring.length], [0, 0]);
  const sample = await fetch(roadBefore);
  if (!sample.ok) fail(503, 'The sample photo could not load.');
  for (let attempt = 0; attempt < 20; attempt++) {
    const lng = centerLng + (Math.random() - 0.5) * 0.008;
    const lat = centerLat + (Math.random() - 0.5) * 0.008;
    if (route(lng, lat, 'pothole').authority?._id !== ward._id || db.reports.some((report) => active(report) && report.category === 'pothole' && near(report, lng, lat, 15))) continue;
    await demoRequest('post', new URL('https://demo.fixmycity.example/api/reports'), {
      lat, lng, category: 'pothole', photo: await sample.blob(), address: ward.name,
      description: 'New sample report: damaged asphalt beside a pedestrian route.',
    }, token(resident));
    return;
  }
  fail(409, 'Could not find an unused location in the sample ward.');
}
