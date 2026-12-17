const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { readResidence } = require('../services/residenceService');
const { normalizeIndianMobile } = require('../services/smsService');
const Report = require('../models/Report');
const ReportCapture = require('../models/ReportCapture');
const Notification = require('../models/Notification');
const Authority = require('../models/Authority');
const { refreshUserBadges, BADGE_RULES } = require('../services/gamificationService');
const { signToken, serializeUser, resetCodeFields, isValidNewPassword, PASSWORD_LENGTH_MESSAGE } = require('./authController');
const { sanitizeReportForPublic } = require('./reportController');
const disconnectUser = require('../sockets/disconnectUser');
const { isNationalAdmin } = require('../services/staffScope');
const { deletePrivateVoice } = require('../config/cloudinary');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.escapeRegex = escapeRegex;
const STAFF_USER_FIELDS = 'name email phone role authorityId representativeWardId jurisdictionId isSuspended isEmailVerified isPhoneVerified points';

/**
 * Anonymize user civic records while removing all personal PII and indexed vote/flag links.
 * Preserves public infrastructure history without full-collection scans.
 */
const anonymizeUserReportsAndInteractions = async (userId) => {
  const voiceReports = await Report.find({ $or: [
    { reporterId: userId, 'voice.publicId': { $exists: true } },
    { corroborations: { $elemMatch: { userId, 'voice.publicId': { $exists: true } } } },
  ] }).select('reporterId voice corroborations.userId corroborations.voice').lean();
  const owned = (id) => String(id) === String(userId);
  await Promise.all([
    ReportCapture.deleteMany({ userId }),
    Report.updateMany(
      { reporterId: userId },
      { $set: { reporterId: null, isReporterDeleted: true }, $unset: { voice: 1 } }
    ),
    Report.updateMany(
      { 'corroborations.userId': userId },
      { $set: { 'corroborations.$[elem].userId': null }, $unset: { 'corroborations.$[elem].voice': 1 } },
      { arrayFilters: [{ 'elem.userId': userId }] }
    ),
    Report.updateMany(
      { upvotes: userId },
      { $pull: { upvotes: userId } }
    ),
    Report.updateMany(
      { 'flags.userId': userId },
      { $pull: { flags: { userId } } }
    ),
  ]);
  for (const report of voiceReports) {
    if (owned(report.reporterId)) await deletePrivateVoice(report.voice);
    for (const evidence of report.corroborations) {
      if (owned(evidence.userId)) await deletePrivateVoice(evidence.voice);
    }
  }

  // Synchronize upvoteCount accurately for reports that had this user's vote
  await Report.updateMany(
    {
      upvoteCount: { $gt: 0 },
      $expr: { $ne: ['$upvoteCount', { $size: { $ifNull: ['$upvotes', []] } }] },
    },
    [{ $set: { upvoteCount: { $size: { $ifNull: ['$upvotes', []] } } } }],
    { updatePipeline: true }
  );
};

const removeAccountData = (userId) => Promise.all([
  anonymizeUserReportsAndInteractions(userId), Notification.deleteMany({ userId }),
]);

exports.removeAccount = async (req, filter) => {
  const deleted = await User.findOneAndDelete(filter);
  if (!deleted) return false;
  disconnectUser(req, deleted._id);
  await removeAccountData(deleted._id);
  return true;
};

exports.getMyStats = async (req, res) => {
  const userId = req.user._id;
  const [data, reports, votesGiven, photoCounts] = await Promise.all([
    refreshUserBadges(userId),
    Report.find({ reporterId: userId }).sort('-createdAt').limit(5),
    Report.countDocuments({ upvotes: userId }),
    Report.aggregate([
      { $match: { 'corroborations.userId': userId } },
      { $unwind: '$corroborations' },
      { $match: { 'corroborations.userId': userId, 'corroborations.photoUrl': { $gt: '' } } },
      { $count: 'total' },
    ]),
  ]);
  if (!data) return res.status(404).json({ success: false, message: 'Account not found.' });

  res.json({
    success: true,
    points: data.points,
    badges: data.badges,
    stats: { ...data.stats, votesGiven, photosAdded: photoCounts[0]?.total ?? 0 },
    allBadges: BADGE_RULES.map((b) => ({ id: b.id, label: b.label })),
    recentReports: reports.map((report) => sanitizeReportForPublic(report, req.user._id)),
  });
};

exports.getLeaderboard = async (req, res) => {
  const users = await User.find({ role: 'citizen', isSuspended: { $ne: true } })
    .sort('-points')
    .limit(10)
    .select('points badges');

  res.json({ success: true, leaderboard: users.map((user, index) => ({
    _id: `rank-${index + 1}`, name: `Citizen ${index + 1}`,
    points: user.points, badges: user.badges, isMe: String(user._id) === String(req.user._id),
  })) });
};

exports.getUserById = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) ||
      (!isNationalAdmin(req.user) && String(req.params.id) !== String(req.user._id))) {
    return res.status(404).json({ success: false, message: 'User not found' });
  }
  const user = await User.findById(req.params.id).select('name points badges createdAt');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });
  res.json({ success: true, user });
};

exports.getMyResidence = async (req, res) => {
  const user = await User.findOne({ _id: req.user._id, role: 'citizen', isSuspended: { $ne: true } }).select('residence').lean();
  if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
  res.json({ success: true, residence: user.residence ?? null });
};

exports.updateMyResidence = async (req, res) => {
  if (req.body?.residence === undefined) return res.status(400).json({ success: false, message: 'Provide or clear your residence address.' });
  const { value, error } = await readResidence(req.body.residence);
  if (error) return res.status(400).json({ success: false, message: error });
  const change = value ? { $set: { residence: value } } : { $unset: { residence: 1 } };
  const user = await User.findOneAndUpdate(
    { _id: req.user._id, role: 'citizen', isSuspended: { $ne: true } }, change, { new: true, runValidators: true },
  ).select('residence').lean();
  if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
  res.json({ success: true, residence: user.residence ?? null });
};

exports.updateMe = async (req, res) => {
  const { name, phone } = req.body;
  const user = await User.findById(req.user._id).populate('authorityId', 'name department');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  if (name !== undefined) {
    const cleanName = typeof name === 'string' && name.trim();
    if (!cleanName || cleanName.length > 100) {
      return res.status(400).json({ success: false, message: 'Enter a name of up to 100 characters.' });
    }
    user.name = cleanName;
  }

  if (phone !== undefined) {
    const cleanPhone = normalizeIndianMobile(phone);
    if (!cleanPhone && phone !== '' && phone !== null) {
      return res.status(400).json({ success: false, message: 'Enter a valid Indian mobile number or leave it blank.' });
    }
    if (cleanPhone !== (user.phone || '')) {
      if (!cleanPhone || normalizeIndianMobile(user.phone) !== cleanPhone) user.isPhoneVerified = false;
      user.phone = cleanPhone;
      user.phoneOtp = null;
      user.phoneOtpExpires = null;
    }
  }

  await user.save();
  res.json({
    success: true,
    user: serializeUser(user),
  });
};

exports.registerPushToken = async (req, res) => {
  const { token } = req.body;
  if (!token || typeof token !== 'string' || token.length > 256) {
    return res.status(400).json({ success: false, message: 'Valid push token is required.' });
  }
  await User.findByIdAndUpdate(req.user._id, { fcmToken: token.trim() });
  res.json({ success: true, message: 'Push token registered.' });
};

exports.changeMyPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string') {
    return res
      .status(400)
      .json({ success: false, message: 'Current and new password are required.' });
  }
  if (!isValidNewPassword(newPassword)) {
    return res
      .status(400)
      .json({ success: false, message: PASSWORD_LENGTH_MESSAGE });
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
  }

  const password = await bcrypt.hash(newPassword, 10);
  const updated = await User.findOneAndUpdate({ _id: user._id, password: user.password, isSuspended: { $ne: true } }, {
    $set: { ...resetCodeFields, password },
    $inc: { tokenVersion: 1 },
  }, { new: true, projection: { role: 1, tokenVersion: 1 } });
  if (!updated) return res.status(401).json({ success: false, message: 'Please sign in again and retry the password change.' });
  disconnectUser(req, user._id);

  res.json({
    success: true,
    message: 'Password updated successfully. All other sessions have been signed out.',
    token: signToken(updated),
  });
};

/**
 * DELETE /api/users/me
 * Requires password confirmation and anonymizes public civic history rather than erasing ward records.
 */
exports.deleteMyAccount = async (req, res) => {
  const password = req.body?.password;
  if (!password) {
    return res.status(400).json({
      success: false,
      message: 'Please enter your current password to confirm account deletion.',
    });
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(String(password)))) {
    return res.status(401).json({
      success: false,
      message: 'Incorrect password. Account was not deleted.',
    });
  }

  if (isNationalAdmin(req.user)) {
    const adminCount = await User.countDocuments({ role: 'admin', authorityId: null, jurisdictionId: null, isSuspended: { $ne: true } });
    if (adminCount <= 1) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete the only active administrator account.',
      });
    }
  }

  const userId = req.user._id;
  await removeAccountData(userId);
  await User.findByIdAndDelete(userId);
  disconnectUser(req, userId);

  res.json({
    success: true,
    message: 'Your personal account has been deleted and your civic history anonymized.',
  });
};

/**
 * GET /api/users (Super Admin only)
 */
exports.getAllUsers = async (req, res) => {
  const { role, search, status } = req.query;
  const filter = {};

  if (role === 'citizen') filter.role = role;
  if (role === 'admin') filter.role = { $in: ['admin', 'regional_admin'] };
  if (status === 'suspended') {
    filter.isSuspended = true;
  } else if (status === 'active') {
    filter.isSuspended = { $ne: true };
  }
  if (search && String(search).trim()) {
    const safePattern = escapeRegex(String(search).trim().slice(0, 64));
    const regex = new RegExp(safePattern, 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  const [users, reportCounts] = await Promise.all([
    User.find(filter)
      .populate('authorityId', 'name department')
      .select(STAFF_USER_FIELDS)
      .sort('-createdAt')
      .limit(200)
      .lean(),
    Report.aggregate([
      { $match: { reporterId: { $ne: null } } },
      { $group: { _id: '$reporterId', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(reportCounts.map((r) => [String(r._id), r.count]));
  const enriched = users.map((u) => ({
    ...u,
    role: u.role === 'regional_admin' ? 'admin' : u.role,
    reportCount: countMap.get(String(u._id)) || 0,
  }));

  res.json({ success: true, count: enriched.length, users: enriched });
};

/**
 * POST /api/users/admin (Super Admin only)
 */
exports.createOfficer = async (req, res) => {
  const { name, email, password, authorityId } = req.body;
  if (!name || !email || !password) {
    return res
      .status(400)
      .json({ success: false, message: 'Name, email, and password are required.' });
  }
  if (!isValidNewPassword(password)) {
    return res
      .status(400)
      .json({ success: false, message: PASSWORD_LENGTH_MESSAGE });
  }

  if (authorityId !== null && (typeof authorityId !== 'string' || !mongoose.isObjectIdOrHexString(authorityId))) {
    return res.status(400).json({ success: false, message: 'Choose a ward and department team, or explicitly select citywide access.' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const exists = await User.findOne({ email: normalizedEmail });
  if (exists) {
    return res.status(409).json({ success: false, message: 'Email is already registered.' });
  }

  let validAuthorityId = null;
  if (authorityId) {
    const authExists = await Authority.findById(authorityId);
    if (!authExists) {
      return res.status(404).json({ success: false, message: 'Selected ward and department team not found.' });
    }
    validAuthorityId = authorityId;
  }

  const officer = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: 'admin',
    authorityId: validAuthorityId,
    isEmailVerified: true,
  });

  const populated = await User.findById(officer._id)
    .populate('authorityId', 'name department')
    .select(STAFF_USER_FIELDS);

  res.status(201).json({ success: true, user: populated });
};

/**
 * PATCH /api/users/:id/status (Super Admin only)
 */
exports.updateUserByAdmin = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid user ID.' });
  }

  if (String(id) === String(req.user._id)) {
    return res
      .status(400)
      .json({ success: false, message: 'You cannot suspend or demote your own account.' });
  }

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (user.jurisdictionId || user.role === 'regional_admin') return res.status(400).json({ success: false, message: 'Manage delegated administrators in Areas and staff.' });

  const { isSuspended, role, authorityId, representativeWardId } = req.body;
  let revokeTokens = false;

  if (typeof isSuspended === 'boolean' && isSuspended !== user.isSuspended) {
    user.isSuspended = isSuspended;
    if (isSuspended) revokeTokens = true;
  }
  if ((role === 'citizen' || role === 'admin') && role !== user.role) {
    user.role = role;
    user.representativeWardId = null;
    revokeTokens = true;
  }
  if (authorityId !== undefined && String(authorityId || '') !== String(user.authorityId || '')) {
    if (authorityId && (!mongoose.Types.ObjectId.isValid(authorityId) || !(await Authority.exists({ _id: authorityId })))) {
      return res.status(400).json({ success: false, message: 'Choose an existing municipal ward.' });
    }
    user.authorityId = authorityId || null;
    revokeTokens = true;
  }

  if (representativeWardId !== undefined) {
    if (representativeWardId && (
      user.role !== 'citizen' || user.isSuspended || !(user.isEmailVerified || user.isPhoneVerified) ||
      !mongoose.isValidObjectId(representativeWardId) ||
      !(await Authority.exists({ _id: representativeWardId, wardId: null }))
    )) {
      return res.status(400).json({ success: false, message: 'Choose an existing ward and an active, verified citizen account.' });
    }
    user.representativeWardId = representativeWardId || null;
  }

  if (revokeTokens) {
    user.tokenVersion = (user.tokenVersion || 0) + 1;
  }

  await user.save();
  if (revokeTokens) disconnectUser(req, user._id);

  const populated = await User.findById(user._id)
    .populate('authorityId', 'name department')
    .select(STAFF_USER_FIELDS);

  res.json({ success: true, user: populated });
};

/**
 * DELETE /api/users/:id (Super Admin only)
 */
exports.deleteUserByAdmin = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid user ID.' });
  }
  if (String(id) === String(req.user._id)) {
    return res
      .status(400)
      .json({ success: false, message: 'You cannot delete your own admin account here.' });
  }

  if (!(await exports.removeAccount(req, { _id: id, jurisdictionId: null }))) {
    return res.status(404).json({ success: false, message: 'User not found.' });
  }

  res.json({ success: true, message: 'User deleted and civic records anonymized.', id });
};
