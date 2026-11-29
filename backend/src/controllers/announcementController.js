const Announcement = require('../models/Announcement');
const { isObjectIdOrHexString } = require('mongoose');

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
  const targetAuthorityId = req.user?.authorityId
    ? req.user.authorityId._id || req.user.authorityId
    : authorityId || null;

  const ann = await Announcement.create({
    title: String(title).trim(),
    body: String(body).trim(),
    priority: priority || 'normal',
    authorityId: targetAuthorityId,
    createdBy: req.user._id,
    expiresAt: expiresAt || null,
  });

  const populated = await Announcement.findById(ann._id)
    .populate('createdBy', 'name')
    .populate('authorityId', 'name department');

  emitAdvisory(req, targetAuthorityId, 'announcement:new', populated || ann);

  res.status(201).json({ success: true, announcement: populated || ann });
};

exports.getAnnouncements = async (req, res) => {
  const now = new Date();
  const { authorityId } = req.query;
  const filter = {
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  };
  const ward = req.user?.role === 'admin' ? req.user.authorityId?._id || req.user.authorityId : null;
  if (ward) {
    filter.authorityId = { $in: [ward, null] };
  } else if (authorityId) {
    if (!isObjectIdOrHexString(authorityId)) return res.status(400).json({ success: false, message: 'Invalid authority ID.' });
    filter.authorityId = authorityId;
  }

  const announcements = await Announcement.find(filter)
    .populate('createdBy', 'name')
    .populate('authorityId', 'name department')
    .sort('-createdAt')
    .limit(50);

  res.json({ success: true, count: announcements.length, announcements });
};

exports.deleteAnnouncement = async (req, res) => {
  const ann = await Announcement.findById(req.params.id);
  if (!ann) return res.status(404).json({ success: false, message: 'Not found' });

  const userWardId = req.user?.authorityId?._id || req.user?.authorityId;
  if (userWardId && String(ann.authorityId || '') !== String(userWardId)) {
    return res.status(403).json({
      success: false,
      message: 'You can only remove advisories issued for your own municipal ward.',
    });
  }

  await ann.deleteOne();

  emitAdvisory(req, ann.authorityId, 'announcement:deleted', { id: req.params.id });

  res.json({ success: true });
};
