const Announcement = require('../models/Announcement');
const Authority = require('../models/Authority');
const { isObjectIdOrHexString } = require('mongoose');
const { scopedTeamIds } = require('../services/staffScope');
const email = require('../services/emailService');

function emitAdvisory(req, wardId, event, payload) {
  const io = req.app.get('io');
  if (!io) return;
  if (!wardId) io.emit(event, payload);
  else io.to(['citizens', 'admins:global', `admins:ward:${wardId}`]).emit(event, payload);
}

exports.createAnnouncement = async (req, res) => {
  const { title, body, priority, authorityId, expiresAt } = req.body;
  if (!title || !body) {
    return res.status(400).json({ success: false, message: 'Title and body required' });
  }

  // Ward-scoped officers can only publish advisories for their assigned ward
  const requestedAuthorityId = req.user?.authorityId
    ? req.user.authorityId._id || req.user.authorityId
    : authorityId || null;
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
  const emailAlert = Boolean(ward || (authorityId === null && req.body.sendCitywideEmail === true));

  const ann = await Announcement.create({
    title: String(title).trim(),
    body: String(body).trim(),
    priority: priority || 'normal',
    authorityId: targetAuthorityId,
    createdBy: req.user._id,
    expiresAt: expiresAt || null,
    ...(emailAlert ? {
      emailDelivery: { nextAttemptAt: new Date(), wardName: ward?.name, wardId: ward?.wardId || targetAuthorityId },
      emailStatus: { state: 'queued' },
    } : {}),
  });

  const populated = await Announcement.findById(ann._id)
    .populate('createdBy', 'name')
    .populate('authorityId', 'name department');

  const published = populated || ann.toObject({ transform: (_doc, { emailDelivery, emailStatus, ...fields }) => fields });
  emitAdvisory(req, targetAuthorityId, 'announcement:new', published);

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
    filter.authorityId = { $in: authorityId ? scopedTeams.filter((id) => String(id) === authorityId) : scopedTeams };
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
    .sort('-createdAt')
    .limit(50);
  if (isStaff) query.select('+emailStatus');
  const announcements = await query;
  res.json({
    success: true, count: announcements.length, announcements,
    ...(isStaff ? { emailAvailable: email.isEmailGatewayConfigured() } : {}),
  });
};

exports.deleteAnnouncement = async (req, res) => {
  const ann = await Announcement.findById(req.params.id);
  if (!ann) return res.status(404).json({ success: false, message: 'Not found' });

  const userWardId = req.user?.authorityId?._id || req.user?.authorityId;
  const scopedTeams = await scopedTeamIds(req);
  if ((userWardId && String(ann.authorityId || '') !== String(userWardId))
      || (scopedTeams && !scopedTeams.some((id) => String(id) === String(ann.authorityId || '')))) {
    return res.status(403).json({
      success: false,
      message: 'You can only remove advisories issued for your own municipal ward.',
    });
  }

  await ann.deleteOne();

  emitAdvisory(req, ann.authorityId, 'announcement:deleted', { id: req.params.id });

  res.json({ success: true });
};
