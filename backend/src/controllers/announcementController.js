const Announcement = require('../models/Announcement');
const Authority = require('../models/Authority');
const { isObjectIdOrHexString } = require('mongoose');
const { canSupervise, scopedTeamIds } = require('../services/staffScope');
const email = require('../services/emailService');
const { queueAreas } = require('../sockets/areaQueueEvents');

async function emitAdvisory(req, wardId, event, payload) {
  const io = req.app.get('io');
  if (!io) return;
  if (!wardId) return io.emit(event, payload);
  const rooms = ['citizens', 'admins:global', `alerts:ward:${wardId}`];
  try {
    const areas = await queueAreas({ authorityId: wardId });
    rooms.push(...areas.map((id) => `alerts:area:${id}`));
  } catch (error) {
    console.warn('Area alert notification unavailable.', { type: error.name });
  }
  io.to(rooms).emit(event, payload);
}

exports.createAnnouncement = async (req, res) => {
  if (!canSupervise(req)) return res.status(403).json({ success: false, message: 'Only an area administrator can publish alerts.' });
  const { title, body, priority, authorityId, expiresAt, sendCitywideEmail } = req.body || {};
  if (typeof title !== 'string' || !title.trim() || typeof body !== 'string' || !body.trim()) {
    return res.status(400).json({ success: false, message: 'Enter a title and message.' });
  }
  let expiry = null;
  if (expiresAt != null && expiresAt !== '') {
    const zonedDate = typeof expiresAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:[0-5]\d)$/.test(expiresAt);
    const timestamp = zonedDate ? Date.parse(expiresAt) : NaN;
    if (!Number.isFinite(timestamp) || new Date(expiresAt.slice(0, 10)).toISOString().slice(0, 10) !== expiresAt.slice(0, 10)) {
      return res.status(400).json({ success: false, message: 'Enter a valid alert expiry date and time.' });
    }
    expiry = new Date(timestamp);
  }

  const requestedAuthorityId = authorityId || null;
  if (requestedAuthorityId && !isObjectIdOrHexString(requestedAuthorityId)) {
    return res.status(400).json({ success: false, message: 'Choose a valid ward.' });
  }
  const targetAuthorityId = requestedAuthorityId ? String(requestedAuthorityId) : null;
  const scopedTeams = await scopedTeamIds(req);
  if (scopedTeams && !scopedTeams.some((id) => String(id) === targetAuthorityId)) {
    return res.status(403).json({ success: false, message: 'Select a ward or team in your area for this alert.' });
  }
  const ward = targetAuthorityId ? await Authority.findById(targetAuthorityId).select('name wardId').lean() : null;
  if (targetAuthorityId && !ward) {
    return res.status(404).json({ success: false, message: 'Municipal ward not found.' });
  }
  if (expiry && expiry <= new Date()) {
    return res.status(400).json({ success: false, message: 'Alert expiry must be in the future.' });
  }
  const emailAlert = Boolean(ward || (authorityId === null && sendCitywideEmail === true));

  const ann = await Announcement.create({
    title: title.trim(),
    body: body.trim(),
    priority: priority || 'normal',
    authorityId: targetAuthorityId,
    createdBy: req.user._id,
    expiresAt: expiry,
    ...(emailAlert ? {
      emailDelivery: { nextAttemptAt: new Date(), wardName: ward?.name, wardId: ward?.wardId || targetAuthorityId },
      emailStatus: { state: 'queued' },
    } : {}),
  });

  const populated = await Announcement.findById(ann._id)
    .populate('createdBy', 'name')
    .populate('authorityId', 'name department');

  const published = populated || ann.toObject({ transform: (_doc, { emailDelivery, emailStatus, ...fields }) => fields });
  await emitAdvisory(req, targetAuthorityId, 'announcement:new', published);

  res.status(201).json({ success: true, announcement: published });
};

exports.getAnnouncements = async (req, res) => {
  const now = new Date();
  const { authorityId } = req.query;
  const filter = {
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
  const ward = req.user?.role === 'admin' ? req.user.authorityId?._id || req.user.authorityId : null;
  const scopedTeams = await scopedTeamIds(req);
  if (scopedTeams) {
    if (authorityId && !isObjectIdOrHexString(authorityId)) return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
    filter.authorityId = { $in: authorityId ? scopedTeams.filter((id) => String(id) === authorityId) : [null, ...scopedTeams] };
  } else if (ward) {
    filter.authorityId = { $in: [ward, null] };
  } else if (authorityId) {
    if (!isObjectIdOrHexString(authorityId)) return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
    filter.authorityId = authorityId;
  }

  const isStaff = req.user?.role === 'admin' || Boolean(req.staffScope);
  const query = Announcement.find(filter)
    .populate('createdBy', 'name')
    .populate('authorityId', 'name department')
    .sort({ createdAt: -1, _id: -1 })
    .limit(50);
  if (isStaff) query.select('+emailStatus');
  const announcements = await query;
  res.json({
    success: true, count: announcements.length, announcements,
    ...(isStaff ? { emailAvailable: email.isEmailGatewayConfigured() } : {}),
  });
};

exports.deleteAnnouncement = async (req, res) => {
  if (!canSupervise(req)) return res.status(403).json({ success: false, message: 'Only an area administrator can remove alerts.' });
  const ann = await Announcement.findById(req.params.id);
  if (!ann) return res.status(404).json({ success: false, message: 'Not found' });

  const scopedTeams = await scopedTeamIds(req);
  if (scopedTeams && !scopedTeams.some((id) => String(id) === String(ann.authorityId || ''))) {
    return res.status(403).json({
      success: false,
      message: 'You can only remove advisories issued for your own municipal ward.',
    });
  }

  await ann.deleteOne();

  await emitAdvisory(req, ann.authorityId, 'announcement:deleted', { id: req.params.id });

  res.json({ success: true });
};
