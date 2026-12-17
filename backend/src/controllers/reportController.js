const mongoose = require('mongoose');
const Report = require('../models/Report');
const ReportCapture = require('../models/ReportCapture');
const Authority = require('../models/Authority');
const Jurisdiction = require('../models/Jurisdiction');
const User = require('../models/User');
const ReporterAccessLog = require('../models/ReporterAccessLog');
const { emitAreaQueueEvent, emitQueueRoom } = require('../sockets/areaQueueEvents');
const { DEPARTMENTS, CATEGORY_DEPARTMENT } = require('../utils/departments');
const { canSupervise, reportCategoryAccess, jurisdictionFilter, scopedTeamIds, scopedWards, scopedReportFilter } = require('../services/staffScope');
const upload = require('../middleware/upload');
const { fetchGeocoder, usesPublicGeocoder } = require('../services/geocoderService');
const {
  uploadToCloudinary,
  reportPhotoUrl,
  deleteFromCloudinaryByUrl,
  uploadPrivateVoice,
  privateVoiceUrl,
  deletePrivateVoice,
} = require('../config/cloudinary');
const {
  resolveAuthorityForLocation,
  findDuplicateReport,
} = require('../services/routingService');
const { awardPoints, refreshUserBadges } = require('../services/gamificationService');
const {
  notifyReportStatusUpdated,
  notifyOfficersNewReport,
  createAndEmitNotification,
} = require('../services/notificationService');

const uploadPhotoBuffer = async (file) => {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    const err = new Error('Photo upload buffer is missing.');
    err.statusCode = 400;
    throw err;
  }
  if (!upload.validateImageBuffer(file.buffer)) {
    const err = new Error('Only valid image files (JPEG, PNG, WebP, GIF, HEIC) are allowed.');
    err.statusCode = 400;
    throw err;
  }

  const uploaded = await uploadToCloudinary(file.buffer);
  return uploaded.secure_url;
};

const getUserWardId = (user) => {
  if (!user?.authorityId) return null;
  return String(user.authorityId._id || user.authorityId);
};

const fetchReportForView = (id) => Report.findById(id)
  .populate('authorityId', 'name department')
  .populate('municipalityId', 'name');

const isAccount = (value, viewerId) => Boolean(value && viewerId && String(value._id || value) === String(viewerId));

const resolutionTiming = (report) => {
  if (report.status !== 'resolved' || !report.resolvedAt || !report.createdAt) return {};
  const elapsed = new Date(report.resolvedAt) - new Date(report.createdAt);
  return {
    resolutionMinutes: Math.max(0, Math.floor(elapsed / 60000)),
    resolvedOnTime: elapsed >= 0 && elapsed <= ON_TIME_HOURS * 3600000,
  };
};

// Keep the community payload an allowlist. Free text, attachments and routing can all contain personal details.
const serializeReport = (report, viewerId = null, { staff = false, summary = false } = {}) => {
  if (!report) return report;
  const upvotes = report.upvotes || [];
  const owner = isAccount(report.reporterId, viewerId);
  const dto = {
    _id: report._id,
    category: report.category,
    status: report.status,
    reporterId: { name: 'Citizen' },
    upvoteCount: Math.max(upvotes.length, report.upvoteCount || 0),
  };
  if (viewerId) {
    dto.isOwnReport = owner;
    dto.hasUpvoted = upvotes.some((vote) => isAccount(vote, viewerId));
  }
  if (summary) return dto;

  if (staff || owner) {
    Object.assign(dto, {
      description: report.description,
      address: report.address,
      location: report.location,
      photoUrl: reportPhotoUrl(report.photoUrl),
      resolvedPhotoUrl: report.status === 'resolved' ? reportPhotoUrl(report.resolvedPhotoUrl) : '',
      authorityId: report.authorityId,
      priority: report.priority,
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
      resolvedAt: report.resolvedAt,
      hasVoice: Boolean(report.voice),
      statusHistory: (report.statusHistory || []).map(({ _id, status, note, timestamp }) => ({
        _id, status, note: staff ? note || '' : '', timestamp,
      })),
      ...resolutionTiming(report),
    });
  }
  if (staff) {
    dto.municipalityId = report.municipalityId;
    dto.flags = (report.flags || []).map(({ _id, reason, createdAt }) => ({ _id, reason, createdAt }));
  }
  const evidence = (report.corroborations || [])
    .filter((item) => staff || isAccount(item.userId, viewerId))
    .map(({ _id, description, photoUrl, voice, createdAt }) => ({
      _id, description, photoUrl: reportPhotoUrl(photoUrl), hasVoice: Boolean(voice),
      canPlayVoice: Boolean(voice), createdAt,
    }));
  if (staff || owner || evidence.length) dto.corroborations = evidence;
  return dto;
};

const sanitizeReportForPublic = (report, viewerId) => serializeReport(report, viewerId);
const serializeStaffReport = (report) => serializeReport(report, null, { staff: true });

const emitReportEvent = (req, eventName, reportDoc, previousQueue) => {
  const io = req.app.get('io');
  if (!io || !reportDoc) return;
  const wardId = reportDoc.authorityId?._id || reportDoc.authorityId;
  const publicPayload = sanitizeReportForPublic(reportDoc);

  io.to('admins:global').emit(eventName, publicPayload);
  if (wardId) {
    emitQueueRoom(io, `admins:ward:${wardId}`, reportDoc.category, eventName, publicPayload);
  }
  io.to('citizens').emit(eventName, publicPayload);
  return emitAreaQueueEvent(io, eventName, publicPayload, reportDoc, previousQueue);
};

const assertAdminWardAccess = async (req, report) => {
  const categories = reportCategoryAccess(req.user);
  if (categories && !categories.includes(report.category)) return false;
  const userWardId = getUserWardId(req.user);
  const reportWardId = report.authorityId?._id || report.authorityId;
  if (req.staffScope) {
    const ids = reportWardId ? await scopedTeamIds(req) : (await scopedWards(req)).municipalityId.$in;
    const cityId = report.municipalityId?._id || report.municipalityId;
    return ids.some((id) => String(id) === String(reportWardId || cityId || ''));
  }
  if (
    req.user?.role === 'admin' &&
    userWardId &&
    String(reportWardId || '') !== userWardId
  ) {
    return false;
  }
  return true;
};

const CATEGORY_PRIORITY = {
  pothole: 'high',
  water: 'high',
  drainage: 'high',
  traffic_signal: 'high',
  streetlight: 'medium',
  sanitation: 'medium',
  tree: 'medium',
  stray_animals: 'medium',
  vandalism: 'low',
  other: 'low',
};

const VALID_CATEGORIES = Object.keys(CATEGORY_PRIORITY);
const VALID_STATUSES = ['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'];
const EVIDENCE_PAGE_SIZE = 12;
const ON_TIME_HOURS = 72;
const DUPLICATE_RADIUS_METERS = 15;
const CAPTURE_LIFETIME_MS = 10 * 60 * 1000;

exports.sanitizeReportForPublic = sanitizeReportForPublic;

exports.startCapture = async (req, res) => {
  if (!req.user.isEmailVerified && !req.user.isPhoneVerified) {
    return res.status(403).json({ success: false, message: 'Verify your account before starting a report.' });
  }
  const { lng, lat, accuracy, timestamp, modality } = req.body;
  if (![lng, lat, accuracy, timestamp].every(Number.isFinite) ||
      Math.abs(lng) > 180 || Math.abs(lat) > 90 || accuracy <= 0 || accuracy > 100 ||
      Math.abs(Date.now() - timestamp) > 60000 || !['photo', 'voice'].includes(modality)) {
    return res.status(400).json({ success: false, message: 'A recent, accurate location is required. Move to an open area and try again.' });
  }
  const capture = await ReportCapture.create({
    userId: req.user._id, coordinates: [lng, lat], modality, expiresAt: new Date(Date.now() + CAPTURE_LIFETIME_MS),
  });
  res.status(201).json({ captureId: capture.id, expiresAt: capture.expiresAt });
};

exports.createReport = async (req, res) => {
  if (!req.user.isEmailVerified && !req.user.isPhoneVerified) {
    return res.status(403).json({
      success: false,
      message: 'Please verify your email address before submitting a civic report.',
    });
  }

  const { category, description, captureId, address } = req.body;
  const photo = req.files?.photo?.[0];
  const recording = req.files?.voice?.[0];

  if (!mongoose.isValidObjectId(captureId) || (!photo && !recording)) {
    return res.status(400).json({ success: false, message: 'Capture a photo or record audio at the issue location.' });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ success: false, message: 'Invalid report category' });
  }

  const cleanDesc = typeof description === 'string' ? description.trim().slice(0, 500) : '';
  if (!cleanDesc) {
    return res.status(400).json({ success: false, message: 'Description cannot be empty.' });
  }

  if ((photo && !upload.validateImageBuffer(photo.buffer)) || (recording && !upload.validateVoiceBuffer(recording))) {
    return res.status(400).json({ success: false, message: 'The evidence file is invalid. Capture it again.' });
  }
  const capture = await ReportCapture.findOneAndDelete({
    _id: captureId, userId: req.user._id, modality: photo ? 'photo' : 'voice', expiresAt: { $gt: new Date() },
  });
  if (!capture) {
    return res.status(409).json({ success: false, message: 'This capture expired or was already used. Capture the evidence again.' });
  }
  const [lngNum, latNum] = capture.coordinates;
  const { authority, department, reason, municipalityId, cityName, wardId } = await resolveAuthorityForLocation(lngNum, latNum, category);
  const duplicate = await findDuplicateReport(Report, lngNum, latNum, category, DUPLICATE_RADIUS_METERS, authority?._id || null, municipalityId);
  const evidence = photo ? { photoUrl: await uploadPhotoBuffer(photo) } : { voice: await uploadPrivateVoice(recording.buffer) };

  if (duplicate) {
    const isSelfReport =
      duplicate.reporterId && String(duplicate.reporterId) === String(req.user._id);

    const updateOps = {
      $push: {
        corroborations: {
          userId: req.user._id,
          description: cleanDesc,
          ...evidence,
          createdAt: new Date(),
        },
      },
    };

    let awardedUpvote = false;
    if (!isSelfReport) {
      const votedDoc = await Report.findOneAndUpdate(
        { _id: duplicate._id, upvotes: { $ne: req.user._id } },
        {
          $addToSet: { upvotes: req.user._id },
          $inc: { upvoteCount: 1 },
          ...updateOps,
        },
        { new: true }
      );
      if (votedDoc) {
        awardedUpvote = true;
        if (votedDoc.reporterId) {
          await awardPoints(votedDoc.reporterId, 5);
          await refreshUserBadges(votedDoc.reporterId);
        }
      } else {
        await Report.findByIdAndUpdate(duplicate._id, updateOps);
      }
    } else {
      await Report.findByIdAndUpdate(duplicate._id, updateOps);
    }

    const populatedDup = await fetchReportForView(duplicate._id);
    emitReportEvent(req, 'report:updated', populatedDup || duplicate);

    return res.status(200).json({
      success: true,
      merged: true,
      message: awardedUpvote
        ? 'Your evidence and vote were added to a similar report nearby.'
        : 'Your evidence and note were added to a similar report nearby.',
      report: sanitizeReportForPublic(populatedDup || duplicate, req.user._id),
    });
  }

  const routingNote = authority
    ? `Sent to ${authority.name} (${authority.department})${['general_fallback', 'department_fallback'].includes(reason) ? ` because no ${department} team covers this spot` : ''}.`
    : reason === 'no_department'
      ? `Waiting for staff to pick a team. The ${department} and general teams do not cover this spot.`
      : reason === 'ambiguous_area' ? 'Waiting for staff to check which local body covers this spot.'
      : reason === 'city_queue' ? `Sent to the ${cityName} report queue for assignment.`
      : 'Waiting for staff to confirm the location and assign this report.';

  const report = await Report.create({
    reporterId: req.user._id,
    category,
    description: cleanDesc,
    ...evidence,
    location: { type: 'Point', coordinates: [lngNum, latNum] },
    address: address ? String(address).trim().slice(0, 250) : '',
    authorityId: authority?._id || null,
    municipalityId: municipalityId || null,
    status: authority ? 'assigned' : 'submitted',
    priority: CATEGORY_PRIORITY[category] || 'medium',
    pointsAwardedOnCreate: true,
    statusHistory: [
      {
        status: authority ? 'assigned' : 'submitted',
        changedBy: req.user._id,
        actor: req.user._id,
        note: routingNote,
      },
    ],
  });

  await awardPoints(req.user._id, 10);
  await refreshUserBadges(req.user._id);

  const populatedReport = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:new', populatedReport || report);
  notifyOfficersNewReport({ io: req.app.get('io'), report, authority, wardId });

  res.status(201).json({
    success: true,
    report: sanitizeReportForPublic(populatedReport || report, req.user._id),
  });
};

exports.getReportVoice = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) ||
      (req.params.evidenceId && !mongoose.isValidObjectId(req.params.evidenceId))) {
    return res.status(404).json({ success: false, message: 'Audio evidence not found.' });
  }
  const report = await Report.findById(req.params.id)
    .select('reporterId voice corroborations._id corroborations.userId corroborations.voice authorityId municipalityId category');
  const item = req.params.evidenceId ? report?.corroborations.id(req.params.evidenceId) : report;
  const account = req.params.evidenceId ? item?.userId : report?.reporterId;
  const owner = account && String(account) === String(req.user._id);
  const reviewer = report && (req.user.role === 'admin' || req.staffScope) &&
    await assertAdminWardAccess(req, report);
  if (!item?.voice || (!owner && !reviewer)) {
    return res.status(404).json({ success: false, message: 'Audio evidence not found.' });
  }
  res.set('Cache-Control', 'private, no-store').json({ url: privateVoiceUrl(item.voice) });
};

exports.getNearbyReports = async (req, res) => {
  const { lat, lng, radius = 5000, category, activeOnly } = req.query;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (typeof lat !== 'string' || typeof lng !== 'string' || !lat.trim() || !lng.trim() ||
      !Number.isFinite(latNum) || !Number.isFinite(lngNum) || Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) {
    return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
  }

  const query = {
    reporterId: req.user._id,
    location: {
      $near: {
        $geometry: { type: 'Point', coordinates: [lngNum, latNum] },
        $maxDistance: Math.min(parseInt(radius, 10) || 5000, 50000),
      },
    },
  };
  if (category && VALID_CATEGORIES.includes(category)) {
    query.category = category;
  }
  if (activeOnly === 'true') {
    query.status = { $in: ['submitted', 'assigned', 'in_progress'] };
  }

  const reports = await Report.find(query)
    .populate('authorityId', 'name department')
    .limit(200);

  const sanitized = reports.map((r) => sanitizeReportForPublic(r, req.user?._id));
  res.json({ success: true, count: sanitized.length, reports: sanitized });
};

const categorySearchTerms = Object.entries({
  pothole: ['potholes', 'गड्ढा', 'खड्डा'],
  streetlight: ['streetlights', 'स्ट्रीटलाइट', 'पथदिवे'],
  sanitation: ['garbage', 'waste', 'स्वच्छता', 'कचरा'],
  water: ['leak', 'leaks', 'पानी', 'रिसाव', 'पाणी', 'गळती'],
  drainage: ['drains', 'नाली', 'गटार', 'सांडपाणी'],
  tree: ['trees', 'पेड़', 'झाडाची'],
  traffic_signal: ['signals', 'सिग्नल', 'वाहतूक'],
  stray_animals: ['animals', 'आवारा', 'भटकी', 'जनावरे'],
  vandalism: ['तोड़फोड़', 'तोडफोड'],
});

async function addReportSearch(filter, value, { staff = false } = {}) {
  if (typeof value !== 'string') return;
  const query = value.trim().slice(0, 100);
  const ticketId = query.replace(/^#/, '');
  if (/^[a-f\d]{24}$/i.test(ticketId)) {
    filter._id = new mongoose.Types.ObjectId(ticketId);
    return;
  }
  const words = [...new Set(query.toLowerCase().split(/[\s,/]+/).filter(Boolean))].slice(0, 5);
  if (!words.length) return;
  filter.$and = await Promise.all(words.map(async (word) => {
    const matcher = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const fields = [{ category: matcher }];
    if (staff) {
      const wards = await Authority.find({ name: matcher }).distinct('_id');
      fields.push({ description: matcher }, { address: matcher }, { authorityId: { $in: wards } });
    }
    const matchingCategories = categorySearchTerms.filter(([, terms]) => terms.includes(word)).map(([category]) => category);
    if (matchingCategories.length) fields.push({ category: { $in: matchingCategories } });
    if (/^#?[a-f\d]{4,23}$/i.test(word)) {
      fields.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: new RegExp(word.replace(/^#/, '') + '$', 'i') } } });
    }
    return { $or: fields };
  }));
}

exports.getFeed = async (req, res) => {
  const { category, status, q, sort = 'recent', limit = 60, page = 1 } = req.query;
  if (category && !VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ success: false, message: 'Invalid report category.' });
  }
  if (status && !VALID_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid report status.' });
  }

  const filter = {};
  if (category) filter.category = category;
  if (status) filter.status = status;
  await addReportSearch(filter, q);

  const limitNum = Math.min(Math.max(parseInt(limit, 10) || 60, 1), 150);
  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const skipNum = (pageNum - 1) * limitNum;

  let docs;
  if (sort === 'popular') {
    const idRows = await Report.aggregate([
      { $match: filter },
      {
        $addFields: {
          computedUpvotes: {
            $max: [
              { $ifNull: ['$upvoteCount', 0] },
              { $size: { $ifNull: ['$upvotes', []] } },
            ],
          },
        },
      },
      { $sort: { computedUpvotes: -1, createdAt: -1, _id: -1 } },
      { $skip: skipNum },
      { $limit: limitNum },
      { $project: { _id: 1 } },
    ]);

    const ids = idRows.map((d) => d._id);
    if (ids.length === 0) {
      docs = [];
    } else {
      const unordered = await Report.find({ _id: { $in: ids } })
        .populate('authorityId', 'name department');
      const mapById = new Map(unordered.map((d) => [String(d._id), d]));
      docs = ids.map((id) => mapById.get(String(id))).filter(Boolean);
    }
  } else {
    docs = await Report.find(filter)
      .populate('authorityId', 'name department')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skipNum)
      .limit(limitNum);
  }

  const sanitized = docs.map((r) => serializeReport(r, req.user?._id, { summary: true }));
  res.json({ success: true, count: sanitized.length, page: pageNum, reports: sanitized });
};

exports.getMyReports = async (req, res) => {
  const reports = await Report.find({ reporterId: req.user._id })
    .populate('authorityId', 'name department')
    .sort('-createdAt');
  const sanitized = reports.map((r) => sanitizeReportForPublic(r, req.user._id));
  res.json({ success: true, count: sanitized.length, reports: sanitized });
};

exports.getRepairEvidence = async (req, res) => {
  if (!canSupervise(req)) {
    return res.status(403).json({ success: false, message: 'Repair evidence requires area administrator access.' });
  }

  const { wardId, since, category, before } = req.query;
  const filter = { category: { $in: Object.keys(CATEGORY_DEPARTMENT) } };
  if (category !== undefined && !VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ success: false, message: 'Invalid report category.' });
  }
  if (before !== undefined && (!category || typeof before !== 'string' || !mongoose.isObjectIdOrHexString(before))) {
    return res.status(400).json({ success: false, message: 'Invalid evidence page.' });
  }
  if (since !== undefined) {
    const day = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? new Date(`${since}T00:00:00.000Z`) : null;
    if (!day || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== since) {
      return res.status(400).json({ success: false, message: 'Choose a valid start date.' });
    }
    filter.createdAt = { $gte: new Date(`${since}T00:00:00+05:30`) };
  }

  const areaFilter = await scopedReportFilter(req);
  if (areaFilter) Object.assign(filter, areaFilter);
  if (wardId !== undefined) {
    if (typeof wardId !== 'string' || !mongoose.isObjectIdOrHexString(wardId)) {
      return res.status(400).json({ success: false, message: 'Choose a valid ward.' });
    }
    const wardObjectId = new mongoose.Types.ObjectId(wardId);
    const allowedTeamIds = await scopedTeamIds(req);
    if ((allowedTeamIds && !allowedTeamIds.some((id) => String(id) === wardId)) || !(await Authority.exists({ _id: wardObjectId, wardId: null }))) {
      return res.status(404).json({ success: false, message: 'Ward not found in your area.' });
    }
    filter.authorityId = { $in: await Authority.distinct('_id', { $or: [{ _id: wardObjectId }, { wardId: wardObjectId }] }) };
  }

  const photoUrl = /^https?:\/\/\S+$/i;
  const proof = { status: 'resolved', photoUrl, resolvedPhotoUrl: photoUrl };
  if (category) {
    const cursorFilter = before ? { _id: { $lt: new mongoose.Types.ObjectId(before) } } : {};
    const matches = await Report.find({ ...filter, ...proof, category, ...cursorFilter })
      .select('description photoUrl resolvedPhotoUrl resolvedAt')
      .populate('authorityId', 'name department')
      .sort({ _id: -1 }).limit(EVIDENCE_PAGE_SIZE + 1).lean();
    const reports = matches.slice(0, EVIDENCE_PAGE_SIZE).map((report) => ({
      ...report, photoUrl: reportPhotoUrl(report.photoUrl), resolvedPhotoUrl: reportPhotoUrl(report.resolvedPhotoUrl),
    }));
    return res.json({ reports, nextCursor: matches.length > reports.length ? String(reports.at(-1)._id) : null });
  }

  const [counts] = await Report.aggregate([
    { $match: filter },
    { $facet: {
      logged: [{ $group: { _id: '$category', count: { $sum: 1 } } }],
      evidence: [{ $match: proof }, { $group: { _id: '$category', count: { $sum: 1 } } }],
    } },
  ]);
  const logged = new Map(counts.logged.map(({ _id, count }) => [_id, count]));
  const evidence = new Map(counts.evidence.map(({ _id, count }) => [_id, count]));
  res.json({ categories: Object.entries(CATEGORY_DEPARTMENT).map(([id, department]) => ({
    id, department, logged: logged.get(id) ?? 0, proven: evidence.get(id) ?? 0,
  })) });
};

exports.getAllReports = async (req, res) => {
  const { status, category, authorityId, department, flagged, overdue, attention, q, sort, page = 1, limit = 100 } = req.query;
  if (status && !VALID_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid report status.' });
  }
  if (category && !VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ success: false, message: 'Invalid report category.' });
  }
  if (department && !DEPARTMENTS.includes(department)) {
    return res.status(400).json({ success: false, message: 'Invalid department.' });
  }
  const filter = {};
  if (status) filter.status = status;
  if (category) filter.category = category;
  if (flagged === 'true') {
    filter['flags.0'] = { $exists: true };
  }
  if (overdue === 'true') {
    filter.status = status ? { $eq: status, $nin: ['resolved', 'rejected'] } : { $nin: ['resolved', 'rejected'] };
    filter.createdAt = { $lt: new Date(Date.now() - ON_TIME_HOURS * 3600000) };
  }

  const userWardId = getUserWardId(req.user);
  if (attention === 'true') {
    if ((!req.staffScope && req.user?.role !== 'admin') || userWardId) {
      return res.status(403).json({ success: false, message: 'Citywide access is required to view reports needing attention.' });
    }
    const teams = await scopedTeamIds(req);
    const staffedTeamIds = await User.distinct('authorityId', { role: 'admin', authorityId: teams ? { $in: teams } : { $ne: null }, isSuspended: { $ne: true } });
    filter.$nor = [{ status: { $in: ['resolved', 'rejected'] } }, { authorityId: { $in: staffedTeamIds } }];
  }
  if (userWardId) {
    filter.authorityId = userWardId;
  } else if (authorityId) {
    if (authorityId !== 'unassigned' && !mongoose.Types.ObjectId.isValid(authorityId)) {
      return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
    }
    filter.authorityId = authorityId === 'unassigned' ? null : authorityId;
  }
  if (department) {
    const scope = filter.authorityId;
    const teamIds = scope === null ? [] : await Authority.distinct('_id', { department, ...(scope ? { _id: scope } : {}) });
    filter.authorityId = { $in: teamIds };
  }
  await addReportSearch(filter, q, { staff: true });
  const areaFilter = await scopedReportFilter(req);
  if (areaFilter) (filter.$and ??= []).push(areaFilter);
  const categories = reportCategoryAccess(req.user);
  if (categories) (filter.$and ??= []).push({ category: { $in: categories } });

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(1000, Math.max(1, parseInt(limit, 10) || 100));

  const ordering = sort === 'oldest' ? { createdAt: 1, _id: 1 }
    : sort === 'upvotes' ? { upvoteCount: -1, createdAt: -1, _id: -1 }
    : { createdAt: -1, _id: -1 };
  const loadReports = async () => {
    let query = Report.find(filter).sort(ordering).skip((pageNum - 1) * limitNum).limit(limitNum);
    let ids = null;
    if (sort === 'priority') {
      const conditions = Report.find(filter).cast(Report);
      ids = (await Report.aggregate([
        { $match: conditions },
        { $addFields: { rank: { $switch: { branches: [
          { case: { $eq: ['$priority', 'high'] }, then: 3 },
          { case: { $eq: ['$priority', 'low'] }, then: 1 },
        ], default: 2 } } } },
        { $sort: { rank: -1, createdAt: -1, _id: -1 } },
        { $skip: (pageNum - 1) * limitNum }, { $limit: limitNum }, { $project: { _id: 1 } },
      ])).map((row) => row._id);
      query = Report.find({ _id: { $in: ids } });
    }
    const records = await query
      .populate('authorityId', 'name department')
      .populate('municipalityId', 'name');
    if (!ids) return records;
    const byId = new Map(records.map((report) => [String(report._id), report]));
    return ids.map((id) => byId.get(String(id))).filter(Boolean);
  };
  const [reports, totalCount] = await Promise.all([loadReports(), Report.countDocuments(filter)]);

  res.json({
    success: true,
    count: reports.length,
    totalCount,
    page: pageNum,
    totalPages: Math.max(1, Math.ceil(totalCount / limitNum)),
    ...(attention === 'true' ? { attention: true } : {}),
    reports: reports.map(serializeStaffReport),
  });
};

/**
 * GET /api/reports/analytics (Admin only — executed natively via MongoDB $facet aggregation)
 */
exports.getReportAnalytics = async (req, res) => {
  const matchFilter = {};
  const userWardId = getUserWardId(req.user);
  if (userWardId) {
    matchFilter.authorityId = new mongoose.Types.ObjectId(userWardId);
  }

  const regionalTeams = await scopedTeamIds(req);
  if (regionalTeams) Object.assign(matchFilter, await scopedReportFilter(req));
  const categories = reportCategoryAccess(req.user);
  if (categories) matchFilter.category = { $in: categories };
  const authFilter = regionalTeams ? { _id: { $in: regionalTeams } } : userWardId ? { _id: userWardId } : {};
  const overdueCutoff = new Date(Date.now() - ON_TIME_HOURS * 3600000);
  const isOpenReport = { $not: [{ $in: ['$status', ['resolved', 'rejected']] }] };
  const now = new Date();
  const indiaOffset = 5.5 * 60 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;
  const todayInIndia = Math.floor((now.getTime() + indiaOffset) / dayMs) * dayMs - indiaOffset;
  const sevenDaysAgo = new Date(todayInIndia - 6 * dayMs);

  const [aggResults, authorities] = await Promise.all([
    Report.aggregate([
      { $match: matchFilter },
      {
        $facet: {
          overview: [
            {
              $group: {
                _id: null,
                totalReports: { $sum: 1 },
                totalUpvotes: {
                  $sum: {
                    $max: [
                      { $ifNull: ['$upvoteCount', 0] },
                      { $size: { $ifNull: ['$upvotes', []] } },
                    ],
                  },
                },
                flaggedCount: {
                  $sum: {
                    $cond: [{ $gt: [{ $size: { $ifNull: ['$flags', []] } }, 0] }, 1, 0],
                  },
                },
                overdueCount: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          isOpenReport,
                          { $lte: ['$createdAt', overdueCutoff] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          byCategory: [{ $group: { _id: '$category', count: { $sum: 1 } } }],
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
          byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
          last7Days: [
            { $match: { createdAt: { $gte: sevenDaysAgo } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } },
                count: { $sum: 1 },
              },
            },
          ],
          resolutionTiming: [
            { $match: { status: 'resolved', createdAt: { $type: 'date' }, resolvedAt: { $type: 'date' } } },
            {
              $project: {
                durationMs: { $subtract: ['$resolvedAt', '$createdAt'] },
              },
            },
            { $match: { durationMs: { $gte: 0 } } },
            {
              $group: {
                _id: null,
                totalMs: { $sum: '$durationMs' },
                count: { $sum: 1 },
              },
            },
          ],
          byWard: [
            {
              $group: {
                _id: '$authorityId',
                total: { $sum: 1 },
                resolved: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
                open: {
                  $sum: {
                    $cond: [isOpenReport, 1, 0],
                  },
                },
              },
            },
          ],
        },
      },
    ]),
    Authority.find(authFilter).select('name department').lean(),
  ]);

  const facet = aggResults[0] || {};
  const overview = facet.overview?.[0] || {
    totalReports: 0,
    totalUpvotes: 0,
    flaggedCount: 0,
    overdueCount: 0,
  };

  const toMapObj = (arr, initial = {}) => {
    const out = { ...initial };
    (arr || []).forEach((item) => {
      if (item._id) out[item._id] = item.count;
    });
    return out;
  };

  const byCategory = toMapObj(facet.byCategory);
  const byStatus = toMapObj(facet.byStatus);
  const byPriority = toMapObj(facet.byPriority, { high: 0, medium: 0, low: 0 });
  const dayCounts = toMapObj(facet.last7Days);

  const last7 = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(sevenDaysAgo.getTime() + i * dayMs);
    const key = new Date(date.getTime() + indiaOffset).toISOString().slice(0, 10);
    last7.push({
      date: key,
      day: date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
      count: dayCounts[key] || 0,
    });
  }

  const timing = facet.resolutionTiming?.[0];
  const timedResolutionCount = timing?.count ?? 0;
  const avgHours = timedResolutionCount ? timing.totalMs / timedResolutionCount / (60 * 60 * 1000) : null;

  const resolvedTotal = byStatus.resolved || 0;
  const resolutionRate = overview.totalReports
    ? (resolvedTotal / overview.totalReports) * 100
    : null;

  const wardMap = new Map();
  authorities.forEach((a) => {
    wardMap.set(String(a._id), {
      id: String(a._id),
      name: a.name,
      department: a.department,
      total: 0,
      resolved: 0,
      open: 0,
    });
  });

  if (!userWardId) {
    wardMap.set('unassigned', {
      id: 'unassigned',
      name: 'Unassigned Queue',
      department: 'Manual Review',
      total: 0,
      resolved: 0,
      open: 0,
    });
  }

  (facet.byWard || []).forEach((w) => {
    const key = w._id ? String(w._id) : 'unassigned';
    const existing = wardMap.get(key) || {
      id: key,
      name: 'Ward record unavailable',
      department: null,
      total: 0,
      resolved: 0,
      open: 0,
    };
    existing.total = w.total;
    existing.resolved = w.resolved;
    existing.open = w.open;
    wardMap.set(key, existing);
  });

  const wardBreakdown = Array.from(wardMap.values())
    .filter((w) => w.total > 0 || w.id !== 'unassigned')
    .sort((a, b) => b.total - a.total);

  res.json({
    success: true,
    analytics: {
      totalReports: overview.totalReports,
      totalUpvotes: overview.totalUpvotes,
      flaggedCount: overview.flaggedCount,
      overdueCount: overview.overdueCount,
      resolutionRate,
      avgHours,
      timedResolutionCount,
      byCategory,
      byStatus,
      byPriority,
      last7,
      wardBreakdown,
    },
  });
};

exports.updateStatus = async (req, res) => {
  const { status, note } = req.body;
  const allowed = ['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status' });
  }

  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  if (!canSupervise(req) && ['submitted', 'rejected'].includes(status)) {
    return res.status(403).json({ success: false, message: 'Only an area administrator can return a report to intake or reject it.' });
  }
  if (!(await assertAdminWardAccess(req, report))) {
    return res.status(403).json({
      success: false,
      message: 'This grievance belongs to a different municipal ward.',
    });
  }

  const cleanNote = String(note || '').trim();
  if (cleanNote.length < 5) {
    return res.status(400).json({
      success: false,
      message: status === 'resolved' ? 'A resolution note (minimum 5 characters) is required when resolving a report.' : 'Enter an officer note of at least five characters.',
    });
  }
  if (status === 'resolved') {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Add a photo of the finished repair before marking this report resolved.',
      });
    }
  }

  const previousStatus = report.status;
  report.status = status;

  if (req.file) {
    report.resolvedPhotoUrl = await uploadPhotoBuffer(req.file);
  }
  if (status === 'resolved' && !report.resolvedAt) {
    report.resolvedAt = new Date();
  }

  report.statusHistory.push({
    status,
    changedBy: req.user._id,
    actor: req.user._id,
    note: cleanNote,
  });

  // Idempotent resolution reward: reopen -> re-resolve cannot re-award +20 points
  const shouldAwardResolvePoints =
    status === 'resolved' &&
    previousStatus !== 'resolved' &&
    !report.resolvedPointsAwarded &&
    Boolean(report.reporterId);

  if (shouldAwardResolvePoints) {
    report.resolvedPointsAwarded = true;
  }

  await report.save();

  if (status === 'resolved' && previousStatus !== 'resolved' &&
      resolutionTiming(report).resolvedOnTime && !report.staffRecognitionAwarded) {
    try {
      const award = await Report.updateOne(
        { _id: report._id, staffRecognitionAwarded: { $ne: true } },
        { $set: { staffRecognitionAwarded: true } }
      );
      if (award.modifiedCount) {
        await createAndEmitNotification({
          io: req.app.get('io'), userId: req.user._id, type: 'officer_appreciation',
          title: 'Thank you for resolving this report on time',
          message: 'You submitted repair evidence within the existing 72-hour response window.',
          reportId: report._id, link: `/admin?ticket=${report._id}`,
          reportCategory: report.category,
        });
      }
    } catch (err) {
      console.warn('Officer appreciation could not be delivered:', err.message);
    }
  }

  if (shouldAwardResolvePoints) {
    await awardPoints(report.reporterId, 20);
    await refreshUserBadges(report.reporterId);
  }

  if (status !== previousStatus && report.reporterId) {
    notifyReportStatusUpdated({
      io: req.app.get('io'),
      report,
    });
  }

  const updatedReport = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:updated', updatedReport || report);

  res.json({ success: true, report: serializeStaffReport(updatedReport || report) });
};

/**
 * PATCH /api/reports/:id (Citizen owner edits own submitted ticket)
 */
exports.editMyReport = async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  if (String(report.reporterId) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  if (report.status !== 'submitted') {
    return res.status(400).json({
      success: false,
      message: 'Only unassigned reports in Submitted status can be edited.',
    });
  }

  const { category, description, address } = req.body;
  if (category !== undefined) {
    if (!VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid category.' });
    }
    report.category = category;
    report.priority = CATEGORY_PRIORITY[category] || 'medium';
  }
  if (description !== undefined) {
    const cleanDesc = String(description).trim();
    if (!cleanDesc) {
      return res.status(400).json({ success: false, message: 'Description cannot be empty.' });
    }
    report.description = cleanDesc.slice(0, 500);
  }
  if (address !== undefined) {
    report.address = String(address).trim().slice(0, 250);
  }

  await report.save();
  const updatedReport = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:updated', updatedReport || report);

  res.json({
    success: true,
    report: sanitizeReportForPublic(updatedReport || report, req.user._id),
  });
};

/**
 * POST /api/reports/:id/reopen (Citizen owner reopens a resolved ticket if work is incomplete)
 */
exports.reopenReport = async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  if (String(report.reporterId) !== String(req.user._id)) {
    return res
      .status(403)
      .json({ success: false, message: 'Only the reporter can reopen this ticket.' });
  }
  if (report.status !== 'resolved') {
    return res.status(400).json({
      success: false,
      message: 'Only resolved tickets can be reopened.',
    });
  }

  const reason = String(req.body?.reason || 'Citizen reported issue still unresolved')
    .trim()
    .slice(0, 250);
  report.status = report.authorityId ? 'assigned' : 'submitted';
  report.resolvedAt = null;
  report.statusHistory.push({
    status: report.status,
    changedBy: req.user._id,
    actor: req.user._id,
    note: `Reopened by citizen: ${reason}`,
  });
  await report.save();

  const updatedReport = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:updated', updatedReport || report);

  res.json({
    success: true,
    report: sanitizeReportForPublic(updatedReport || report, req.user._id),
  });
};

/**
 * PATCH /api/reports/:id/manage (Admin only)
 */
exports.manageReport = async (req, res) => {
  if (!canSupervise(req)) {
    return res.status(403).json({ success: false, message: 'Only an area administrator can change routing or priority.' });
  }
  const { authorityId, municipalityId, priority, note } = req.body;
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  if (!(await assertAdminWardAccess(req, report))) {
    return res.status(403).json({
      success: false,
      message: 'This grievance belongs to a different municipal ward.',
    });
  }

  const changes = [];
  const previousAuthorityId = String(report.authorityId || '');
  const previousMunicipalityId = String(report.municipalityId || '');
  let nextAuthority = null;

  if (authorityId !== undefined || municipalityId !== undefined) {
    report.$where = { authorityId: report.authorityId || null, municipalityId: report.municipalityId || null, status: report.status };
  }

  if (municipalityId !== undefined) {
    if (authorityId !== undefined || typeof municipalityId !== 'string' || !mongoose.isObjectIdOrHexString(municipalityId)) {
      return res.status(400).json({ success: false, message: 'Choose one valid city queue.' });
    }
    const city = await Jurisdiction.findOne({ ...jurisdictionFilter(req.staffScope), _id: municipalityId, type: 'municipality' }).select('name').lean();
    if (!city) return res.status(req.staffScope ? 403 : 404).json({ success: false, message: 'Choose a city in your assigned area.' });
    if (previousAuthorityId || previousMunicipalityId !== String(city._id)) {
      report.authorityId = null;
      report.municipalityId = city._id;
      if (report.status === 'assigned') report.status = 'submitted';
      changes.push(`Moved to the ${city.name} report queue`);
    }
  }

  if (authorityId !== undefined) {
    if (req.staffScope && !(await scopedTeamIds(req)).some((id) => String(id) === authorityId)) {
      return res.status(403).json({ success: false, message: 'Choose a department team in your assigned area.' });
    }
    if (!authorityId) {
      report.authorityId = null;
      changes.push('Unassigned from municipal zone');
    } else {
      if (!mongoose.Types.ObjectId.isValid(authorityId)) {
        return res.status(400).json({ success: false, message: 'Invalid authority ID' });
      }
      const zone = await Authority.findById(authorityId);
      if (!zone) {
        return res.status(404).json({ success: false, message: 'Municipal zone not found' });
      }
      nextAuthority = zone;
      report.authorityId = zone._id;
      const ward = zone.wardId ? await Authority.findById(zone.wardId).select('municipalityId').lean() : zone;
      report.municipalityId = ward?.municipalityId || null;
      if (report.status === 'submitted') {
        report.status = 'assigned';
      }
      changes.push(`Reassigned to ${zone.name} (${zone.department})`);
    }
  }

  if (priority !== undefined) {
    if (!['low', 'medium', 'high'].includes(priority)) {
      return res.status(400).json({ success: false, message: 'Invalid priority' });
    }
    report.priority = priority;
    changes.push(`Priority set to ${priority.toUpperCase()}`);
  }

  if (changes.length > 0) {
    report.statusHistory.push({
      status: report.status,
      changedBy: req.user._id,
      actor: req.user._id,
      note: note ? `${changes.join(' • ')} — ${note}` : changes.join(' • '),
    });
    try {
      await report.save();
    } catch (error) {
      if (error instanceof mongoose.Error.DocumentNotFoundError) {
        return res.status(409).json({ success: false, message: 'This report changed. Refresh before updating its assignment.' });
      }
      throw error;
    }
  }

  const updatedReport = await fetchReportForView(report._id);
  const moved = previousAuthorityId !== String(report.authorityId || '') || previousMunicipalityId !== String(report.municipalityId || '');
  await emitReportEvent(req, 'report:updated', updatedReport || report,
    moved ? { authorityId: previousAuthorityId, municipalityId: previousMunicipalityId } : undefined);
  if (moved) {
    const io = req.app.get('io');
    if (previousAuthorityId && io) emitQueueRoom(io, `admins:ward:${previousAuthorityId}`, report.category, 'report:deleted', { id: String(report._id) });
    notifyOfficersNewReport({ io, report, authority: nextAuthority });
  }

  res.json({ success: true, report: serializeStaffReport(updatedReport || report) });
};

/**
 * POST /api/reports/:id/upvote
 * Atomic vote toggle preventing self-upvotes, vote races, and heavy populate broadcasts.
 */
exports.upvoteReport = async (req, res) => {
  const meta = await Report.findById(req.params.id).select('reporterId authorityId');
  if (!meta) return res.status(404).json({ success: false, message: 'Not found' });

  if (meta.reporterId && String(meta.reporterId) === String(req.user._id)) {
    return res.status(400).json({
      success: false,
      message: 'You can’t vote for your own report.',
    });
  }

  const voter = req.user._id;
  const votes = { $ifNull: ['$upvotes', []] };
  const updated = await Report.findOneAndUpdate(
    { _id: req.params.id },
    [
      { $set: { upvotes: { $cond: [
        { $in: [voter, votes] },
        { $setDifference: [votes, [voter]] },
        { $setUnion: [votes, [voter]] },
      ] } } },
      { $set: { upvoteCount: { $size: '$upvotes' } } },
    ],
    {
      updatePipeline: true,
      returnDocument: 'after',
      projection: { upvoteCount: 1, upvotes: 1, authorityId: 1, municipalityId: 1, reporterId: 1, category: 1 },
    }
  );

  if (!updated) return res.status(404).json({ success: false, message: 'Report not found.' });
  const upvoted = updated.upvotes.some((id) => String(id) === String(voter));
  const finalCount = updated.upvoteCount;
  if (updated.reporterId) {
    await awardPoints(updated.reporterId, upvoted ? 5 : -5);
    if (upvoted) await refreshUserBadges(updated.reporterId);
  }

  const io = req.app.get('io');
  if (io) {
    const wardId = updated.authorityId?._id || updated.authorityId;
    const votePayload = { _id: updated._id, upvoteCount: finalCount };
    io.to('admins:global').emit('report:upvote', votePayload);
    if (wardId) {
      emitQueueRoom(io, `admins:ward:${wardId}`, updated.category, 'report:upvote', votePayload);
    }
    io.to('citizens').emit('report:upvote', votePayload);
    await emitAreaQueueEvent(io, 'report:upvote', votePayload, updated);
  }

  res.json({
    success: true,
    upvoted,
    upvotes: finalCount,
    upvoteCount: finalCount,
  });
};

exports.flagReport = async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  const alreadyFlagged = report.flags.some(
    (f) => String(f.userId) === String(req.user._id)
  );

  if (alreadyFlagged) {
    return res.json({
      success: true,
      alreadyFlagged: true,
      message: 'You have already flagged this report for moderation.',
    });
  }

  const reason = String(req.body?.reason || 'Inappropriate or spam content')
    .trim()
    .slice(0, 200);
  report.flags.push({ userId: req.user._id, reason });
  await report.save();

  const populated = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:updated', populated || report);

  res.json({
    success: true,
    alreadyFlagged: false,
    message: 'Report flagged for municipal moderator review.',
  });
};

exports.clearFlags = async (req, res) => {
  if (!canSupervise(req)) {
    return res.status(403).json({ success: false, message: 'Only an area administrator can clear report flags.' });
  }
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

  if (!(await assertAdminWardAccess(req, report))) {
    return res.status(403).json({
      success: false,
      message: 'This grievance belongs to a different municipal ward.',
    });
  }

  report.flags = [];
  await report.save();

  const populated = await fetchReportForView(report._id);
  emitReportEvent(req, 'report:updated', populated || report);

  res.json({ success: true, report: serializeStaffReport(populated || report) });
};

exports.getReportById = async (req, res) => {
  const report = await fetchReportForView(req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Not found' });

  const isAdmin = req.user.role === 'admin' || Boolean(req.staffScope);
  if (isAdmin && !(await assertAdminWardAccess(req, report))) {
    return res.status(403).json({
      success: false,
      message: 'This grievance belongs to a different municipal ward.',
    });
  }

  res.set('Cache-Control', 'private, no-store').json({
    success: true,
    report: isAdmin ? serializeStaffReport(report) : sanitizeReportForPublic(report, req.user._id),
    ...(canSupervise(req) && { canViewReporterContact: Boolean(report.reporterId && !report.isReporterDeleted) }),
  });
};

exports.revealReporterContact = async (req, res) => {
  if (!canSupervise(req)) return res.status(403).json({ success: false, message: 'A verified official appointment is required.' });
  const { purpose } = req.body || {};
  if (!ReporterAccessLog.purposes.includes(purpose)) {
    return res.status(400).json({ success: false, message: 'Choose a reason to view reporter contact details.' });
  }
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ success: false, message: 'Invalid report ID.' });
  const report = await Report.findById(id).select('reporterId isReporterDeleted authorityId municipalityId').lean();
  if (!report || !(await assertAdminWardAccess(req, report))) {
    return res.status(404).json({ success: false, message: 'Report not found in your assigned area.' });
  }
  const reporter = report.reporterId && !report.isReporterDeleted
    ? await User.findById(report.reporterId).select('name email phone -_id').lean() : null;
  if (reporter) await ReporterAccessLog.create({ actorId: req.user._id, reportId: report._id, purpose });
  res.set('Cache-Control', 'private, no-store').json({ reporter });
};

const geocodeCache = new Map();
const reverseGeocodeCache = new Map();
exports.searchLocations = async (req, res) => {
  if (req.query.autocomplete === 'true') {
    if (process.env.GEOCODER_ALLOW_AUTOCOMPLETE !== 'true' || usesPublicGeocoder) {
      return res.status(400).json({ success: false, message: 'Use Find to search for an address.' });
    }
  }
  const query = typeof req.query.q === 'string' ? req.query.q.trim().replace(/\s+/g, ' ').slice(0, 150) : '';
  if (!query || query.length < 2) {
    return res.json({ success: true, results: [] });
  }

  const language = ['en', 'hi', 'mr'].includes(req.query.lang) ? req.query.lang : 'en';
  const cacheKey = `${language}:${query.toLowerCase()}`;
  if (geocodeCache.has(cacheKey)) {
    return res.json({ success: true, results: geocodeCache.get(cacheKey) });
  }

  try {
    const params = new URLSearchParams({
      format: 'jsonv2', limit: '8', countrycodes: 'in', 'accept-language': language,
    });
    if (/^[1-9]\d{5}$/.test(query)) params.set('postalcode', query);
    else params.set('q', query);
    const data = await fetchGeocoder(`/search?${params}`);
    if (!Array.isArray(data)) throw new Error('Invalid geocoder response');
    const results = data.map((d) => ({
      id: d.osm_type && d.osm_id ? `${d.osm_type}-${d.osm_id}` : d.place_id,
      label: d.display_name,
      lat: parseFloat(d.lat),
      lng: parseFloat(d.lon),
    })).filter(({ id, label, lat, lng }) =>
      id && typeof label === 'string' && label.trim() && Number.isFinite(lat) && Number.isFinite(lng)
      && Math.abs(lat) <= 90 && Math.abs(lng) <= 180);

    if (geocodeCache.size > 100) {
      const firstKey = geocodeCache.keys().next().value;
      geocodeCache.delete(firstKey);
    }
    geocodeCache.set(cacheKey, results);

    res.json({ success: true, results });
  } catch (err) {
    console.error('Geocode search error:', err.message);
    res.status(503).json({ success: false, message: 'Location search is temporarily unavailable. Try again shortly.' });
  }
};

exports.reverseGeocode = async (req, res) => {
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return res.status(400).json({ success: false, message: 'Valid lat and lng are required' });
  }

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    return res.json({ success: true, address: reverseGeocodeCache.get(cacheKey) });
  }

  try {
    const url = `/reverse?format=json&lat=${lat}&lon=${lng}&zoom=17`;
    const data = await fetchGeocoder(url);
    const parts = [
      data?.address?.road,
      data?.address?.neighbourhood || data?.address?.suburb,
      data?.address?.city || data?.address?.town || data?.address?.village,
      data?.address?.state_district,
    ].filter(Boolean);
    const address = parts.length > 0 ? parts.join(', ') : data?.display_name || '';

    if (address) {
      if (reverseGeocodeCache.size > 200) {
        const firstKey = reverseGeocodeCache.keys().next().value;
        reverseGeocodeCache.delete(firstKey);
      }
      reverseGeocodeCache.set(cacheKey, address);
    }

    res.json({ success: true, address });
  } catch (err) {
    console.error('Reverse geocode error:', err.message);
    res.json({ success: true, address: '' });
  }
};

exports.deleteReport = async (req, res) => {
  const supervisor = canSupervise(req);
  if (req.user.role === 'admin' && !supervisor) {
    return res.status(403).json({ success: false, message: 'Only an area administrator can permanently delete reports.' });
  }
  const report = await Report.findById(req.params.id);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Report not found' });
  }

  const isOwner = Boolean(report.reporterId && String(report.reporterId) === String(req.user._id));

  if (supervisor) {
    if (!(await assertAdminWardAccess(req, report))) {
      return res.status(403).json({
        success: false,
        message: 'This grievance belongs to a different municipal ward.',
      });
    }
  } else if (isOwner) {
    if (report.status !== 'submitted') {
      return res.status(400).json({
        success: false,
        message: 'You can only withdraw reports that are still in Submitted status.',
      });
    }
  } else {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }

  const wardId = report.authorityId?._id || report.authorityId;

  // Claw back creation points if a citizen withdraws their own report
  if (!supervisor && isOwner && report.pointsAwardedOnCreate) {
    await awardPoints(req.user._id, -10);
    await refreshUserBadges(req.user._id);
  }

  await Promise.all([
    deleteFromCloudinaryByUrl(report.photoUrl),
    deleteFromCloudinaryByUrl(report.resolvedPhotoUrl),
    deletePrivateVoice(report.voice),
    ...(report.corroborations || []).flatMap((c) => [deleteFromCloudinaryByUrl(c.photoUrl), deletePrivateVoice(c.voice)]),
  ]);

  await report.deleteOne();

  const io = req.app.get('io');
  if (io) {
    io.to('admins:global').emit('report:deleted', { id: req.params.id });
    if (wardId) {
      emitQueueRoom(io, `admins:ward:${wardId}`, report.category, 'report:deleted', { id: req.params.id });
    }
    io.to('citizens').emit('report:deleted', { id: req.params.id });
    await emitAreaQueueEvent(io, 'report:deleted', { id: req.params.id }, report);
  }

  res.json({ success: true, message: 'Report deleted successfully', id: req.params.id });
};
