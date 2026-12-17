const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Jurisdiction = require('../models/Jurisdiction');
const { readResidence } = require('../services/residenceService');
const { isSmsGatewayConfigured, normalizeIndianMobile, sendSmsOtp } = require('../services/smsService');
const { isEmailGatewayConfigured, sendEmailOtp } = require('../services/emailService');
const disconnectUser = require('../sockets/disconnectUser');
const { reportCategoryAccess } = require('../services/staffScope');

const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCK_MS = 15 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
const RESET_SENT_MESSAGE = 'If an account exists for this email, a reset code has been sent.';
const resetCodeFields = {
  resetPasswordOtp: null,
  resetPasswordExpires: null,
  resetOtpAttempts: 0,
  resetOtpLockedUntil: null,
};
const isValidNewPassword = (password) => typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password, 'utf8') <= 72;
const PASSWORD_LENGTH_MESSAGE = 'Password must be at least 8 characters and at most 72 UTF-8 bytes.';
const smsVerificationAvailable = () => process.env.ENABLE_SMS_OTP === 'true' && isSmsGatewayConfigured();

const verifyTurnstileToken = async (token, remoteIp) => {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || process.env.NODE_ENV === 'test') return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: String(token) });
    if (remoteIp) body.set('remoteip', String(remoteIp));
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data = await resp.json();
    return Boolean(data?.success);
  } catch {
    return false;
  }
};

const signToken = (user) =>
  jwt.sign(
    { id: user._id, tv: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0 },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: ['admin', 'regional_admin'].includes(user.role) ? '8h' : process.env.JWT_EXPIRES_IN || '24h' }
  );

const hashOtp = (otp) =>
  crypto
    .createHash('sha256')
    .update(String(otp).trim())
    .digest('hex');

const verifyHashedOtp = (storedHash, inputOtp) => {
  if (!storedHash || !inputOtp) return false;
  const candidateHash = hashOtp(inputOtp);
  const a = Buffer.from(storedHash, 'hex');
  const b = Buffer.from(candidateHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const serializeUser = (user, area = null) => ({
  id: user._id,
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  isPhoneVerified: Boolean(user.isPhoneVerified),
  isEmailVerified: Boolean(user.isEmailVerified),
  smsVerificationAvailable: smsVerificationAvailable(),
  role: user.role === 'regional_admin' ? 'admin' : user.role,
  authorityId: user.authorityId || null,
  jurisdictionId: user.jurisdictionId?._id || user.jurisdictionId || null,
  jurisdiction: area ? { name: area.name, type: area.type } : null,
  isAreaOfficial: Boolean(area && user.isAreaOfficial === true),
  ...(user.role !== 'citizen' && { reportCategories: reportCategoryAccess(user) }),
  points: Math.max(0, user.points || 0),
  badges: user.badges || [],
});

const generateSixDigitOtp = () => crypto.randomInt(100000, 1000000).toString();

exports.signToken = signToken;
exports.hashOtp = hashOtp;
exports.verifyHashedOtp = verifyHashedOtp;
exports.serializeUser = serializeUser;
exports.resetCodeFields = resetCodeFields;
exports.isValidNewPassword = isValidNewPassword;
exports.PASSWORD_LENGTH_MESSAGE = PASSWORD_LENGTH_MESSAGE;

exports.register = async (req, res) => {
  const { name, email, password, phone, cfTurnstileToken } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ success: false, message: 'Enter a name of up to 100 characters.' });
  }
  if (typeof email !== 'string' || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
  }
  if (phone != null && phone !== '' && !normalizeIndianMobile(phone)) {
    return res.status(400).json({ success: false, message: 'Enter a valid Indian mobile number or leave it blank.' });
  }

  const turnstileOk = await verifyTurnstileToken(cfTurnstileToken, req.ip);
  if (!turnstileOk) {
    return res.status(400).json({
      success: false,
      message: 'Please complete the human verification challenge and try again.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  if (!isValidNewPassword(password)) {
    return res.status(400).json({
      success: false,
      message: PASSWORD_LENGTH_MESSAGE,
    });
  }

  const exists = await User.findOne({ email: normalizedEmail });
  if (exists) {
    return res.status(409).json({ success: false, message: 'Email already registered' });
  }

  const residence = await readResidence(req.body.residence);
  if (residence.error) return res.status(400).json({ success: false, message: residence.error });

  // Public registration always creates a citizen account; admins are provisioned internally.
  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    phone: normalizeIndianMobile(phone),
    role: 'citizen',
    authorityId: null,
    ...(residence.value ? { residence: residence.value } : {}),
  });

  const token = signToken(user);
  res.status(201).json({
    success: true,
    token,
    user: serializeUser(user),
  });
};

exports.login = async (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return res.status(400).json({ success: false, message: 'Missing credentials' });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail })
    .select('+password')
    .populate('authorityId', 'name department');

  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  }

  if (user.isSuspended) {
    return res.status(403).json({
      success: false,
      message: 'Your account has been suspended. Please contact support.',
    });
  }

  const token = signToken(user);
  const area = user.jurisdictionId ? await Jurisdiction.findById(user.jurisdictionId).select('name type').lean() : null;
  res.json({
    success: true,
    token,
    user: serializeUser(user, area),
  });
};

exports.me = async (req, res) => {
  res.json({ success: true, user: serializeUser(req.user, req.staffScope) });
};

exports.logoutAll = async (req, res) => {
  await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
  disconnectUser(req, req.user._id);
  res.json({
    success: true,
    message: 'Signed out from all active sessions.',
  });
};

exports.sendEmailOtp = async (req, res) => {
  const turnstileOk = await verifyTurnstileToken(req.body?.cfTurnstileToken, req.ip);
  if (!turnstileOk) {
    return res.status(400).json({
      success: false,
      message: 'Please complete the human verification challenge and try again.',
    });
  }

  const user = await User.findById(req.user._id).select(
    '+emailOtpLockedUntil +emailOtpLastSentAt'
  );
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  if (user.emailOtpLockedUntil && user.emailOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed verification attempts. Please wait 15 minutes before retrying.',
    });
  }

  if (
    user.emailOtpLastSentAt &&
    Date.now() - new Date(user.emailOtpLastSentAt).getTime() < OTP_RESEND_COOLDOWN_MS
  ) {
    return res.status(429).json({
      success: false,
      message: 'Please wait 45 seconds before requesting another verification code.',
    });
  }

  if (!isEmailGatewayConfigured()) {
    return res.status(503).json({ success: false, message: 'Email verification is currently unavailable. Try again later.' });
  }

  const otp = generateSixDigitOtp();
  user.emailOtp = hashOtp(otp);
  user.emailOtpExpires = new Date(Date.now() + 10 * 60 * 1000);
  user.emailOtpAttempts = 0;
  user.emailOtpLockedUntil = null;
  user.emailOtpLastSentAt = new Date();
  await user.save();

  const emailResult = await sendEmailOtp(user.email, otp, user.name);
  if (!emailResult.success) {
    return res.status(503).json({
      success: false,
      message: emailResult.message || 'Unable to send verification email right now.',
    });
  }

  res.json({
    success: true,
    message: `Verification code sent to ${user.email}`,
  });
};

exports.verifyEmailOtp = async (req, res) => {
  const { otp } = req.body;
  if (!otp) {
    return res.status(400).json({ success: false, message: 'Enter the 6-digit code.' });
  }

  const user = await User.findById(req.user._id)
    .select('+emailOtp +emailOtpAttempts +emailOtpLockedUntil')
    .populate('authorityId', 'name department');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  if (user.emailOtpLockedUntil && user.emailOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed attempts. Please wait 15 minutes and request a new code.',
    });
  }

  const isExpired = !user.emailOtpExpires || user.emailOtpExpires <= new Date();
  const isMatch = !isExpired && verifyHashedOtp(user.emailOtp, otp);

  if (!isMatch) {
    user.emailOtpAttempts = (user.emailOtpAttempts || 0) + 1;
    if (user.emailOtpAttempts >= MAX_OTP_ATTEMPTS) {
      user.emailOtp = null;
      user.emailOtpExpires = null;
      user.emailOtpLockedUntil = new Date(Date.now() + OTP_LOCK_MS);
    }
    await user.save();
    return res.status(user.emailOtpAttempts >= MAX_OTP_ATTEMPTS ? 429 : 400).json({
      success: false,
      message:
        user.emailOtpAttempts >= MAX_OTP_ATTEMPTS
          ? 'Too many invalid codes. Verification locked for 15 minutes.'
          : 'That code is wrong or has expired.',
    });
  }

  user.isEmailVerified = true;
  user.emailOtp = null;
  user.emailOtpExpires = null;
  user.emailOtpAttempts = 0;
  user.emailOtpLockedUntil = null;
  await user.save();

  res.json({
    success: true,
    message: 'Email verified successfully!',
    user: serializeUser(user),
  });
};

exports.forgotPassword = async (req, res) => {
  const { email, cfTurnstileToken } = req.body;
  if (typeof email !== 'string' || !email.trim()) {
    return res.status(400).json({ success: false, message: 'Email address is required.' });
  }

  const turnstileOk = await verifyTurnstileToken(cfTurnstileToken, req.ip);
  if (!turnstileOk) {
    return res.status(400).json({
      success: false,
      message: 'Please complete the human verification challenge and try again.',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!isEmailGatewayConfigured()) {
    return res.status(503).json({ success: false, message: 'Password reset email is currently unavailable. Try again later.' });
  }
  const now = new Date();
  const otp = generateSixDigitOtp();
  const resetPasswordOtp = hashOtp(otp);
  const user = await User.findOneAndUpdate({
    email: normalizedEmail,
    isSuspended: { $ne: true },
    $and: [
      { $or: [{ resetOtpLockedUntil: null }, { resetOtpLockedUntil: { $lte: now } }] },
      { $or: [{ resetOtpLastSentAt: null }, { resetOtpLastSentAt: { $lte: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS) } }] },
    ],
  }, {
    $set: { ...resetCodeFields, resetPasswordOtp, resetPasswordExpires: new Date(now.getTime() + 10 * 60 * 1000), resetOtpLastSentAt: now },
  }, { projection: { email: 1, name: 1 } });

  if (user) {
    const emailResult = await sendEmailOtp(user.email, otp, user.name, 'password_reset');
    if (!emailResult.success) {
      await User.updateOne({ _id: user._id, resetPasswordOtp, resetOtpLastSentAt: now }, { $set: resetCodeFields });
    }
  }

  res.json({ success: true, message: RESET_SENT_MESSAGE });
};

exports.resetPassword = async (req, res) => {
  const { email, otp, newPassword } = req.body;
  if (typeof email !== 'string' || !email.trim() || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim()) || typeof newPassword !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Email, reset code, and new password are required.',
    });
  }
  if (!isValidNewPassword(newPassword)) {
    return res.status(400).json({
      success: false,
      message: PASSWORD_LENGTH_MESSAGE,
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    '+resetPasswordOtp +resetOtpAttempts +resetOtpLockedUntil'
  );

  const now = new Date();
  if (user?.resetOtpLockedUntil > now) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed reset attempts. Please wait 15 minutes and request a new code.',
    });
  }

  const invalidCode = { success: false, message: 'Invalid or expired reset code.' };
  if (!user?.resetPasswordOtp || !(user.resetPasswordExpires > now) || user.isSuspended) {
    return res.status(400).json(invalidCode);
  }

  const currentCode = () => ({
    _id: user._id,
    resetPasswordOtp: user.resetPasswordOtp,
    resetPasswordExpires: { $eq: user.resetPasswordExpires, $gt: new Date() },
    isSuspended: { $ne: true },
    $or: [{ resetOtpLockedUntil: null }, { resetOtpLockedUntil: { $lte: new Date() } }],
  });

  if (!verifyHashedOtp(user.resetPasswordOtp, otp)) {
    const reachedLimit = { $gte: ['$resetOtpAttempts', MAX_OTP_ATTEMPTS] };
    const attempt = await User.findOneAndUpdate(currentCode(), [
      { $set: { resetOtpAttempts: { $add: [{ $ifNull: ['$resetOtpAttempts', 0] }, 1] } } },
      { $set: {
        resetPasswordOtp: { $cond: [reachedLimit, null, '$resetPasswordOtp'] },
        resetPasswordExpires: { $cond: [reachedLimit, null, '$resetPasswordExpires'] },
        resetOtpLockedUntil: { $cond: [reachedLimit, new Date(now.getTime() + OTP_LOCK_MS), '$resetOtpLockedUntil'] },
      } },
    ], { new: true, updatePipeline: true, projection: { resetOtpAttempts: 1 } });
    if (attempt?.resetOtpAttempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({ success: false, message: 'Too many invalid codes. Reset locked for 15 minutes.' });
    }
    return res.status(400).json(invalidCode);
  }

  const password = await bcrypt.hash(newPassword, 10);
  const updated = await User.updateOne(currentCode(), { $set: { ...resetCodeFields, password }, $inc: { tokenVersion: 1 } });
  if (!updated.modifiedCount) return res.status(400).json(invalidCode);
  disconnectUser(req, user._id);

  res.json({
    success: true,
    message: 'Password reset successfully. Please sign in with your new password.',
  });
};

exports.sendOtp = async (req, res) => {
  // SMS pumping guard: require explicit enablement to send paid SMS OTPs
  if (process.env.ENABLE_SMS_OTP !== 'true') {
    return res.status(403).json({
      success: false,
      message: 'Text message codes are unavailable. Confirm your email instead.',
    });
  }

  if (!smsVerificationAvailable()) {
    return res.status(503).json({ success: false, message: 'SMS verification is unavailable. Please use email.' });
  }

  if (!(await verifyTurnstileToken(req.body?.cfTurnstileToken, req.ip))) {
    return res.status(400).json({ success: false, message: 'Please complete the human verification challenge and try again.' });
  }

  const user = await User.findById(req.user._id).select('+phoneOtpLockedUntil +phoneOtpLastSentAt');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });
  const cleanPhone = normalizeIndianMobile(user.phone);
  if (!cleanPhone || (req.body?.phone && normalizeIndianMobile(req.body.phone) !== cleanPhone)) {
    return res.status(400).json({ success: false, message: 'Save a valid Indian mobile number in your profile first.' });
  }
  if (user.isPhoneVerified) {
    return res.status(409).json({ success: false, message: 'This phone number is already verified.' });
  }

  if (user.phoneOtpLockedUntil && user.phoneOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many tries. Wait 15 minutes before asking for a new code.',
    });
  }

  const otp = generateSixDigitOtp();
  const requestedAt = new Date();
  const otpHash = hashOtp(otp);
  const claim = await User.updateOne({
    _id: user._id,
    phone: user.phone,
    isPhoneVerified: { $ne: true },
    $or: [
      { phoneOtpLastSentAt: null },
      { phoneOtpLastSentAt: { $lte: new Date(requestedAt.getTime() - OTP_RESEND_COOLDOWN_MS) } },
    ],
  }, {
    $set: {
      phoneOtp: otpHash,
      phoneOtpExpires: new Date(requestedAt.getTime() + 10 * 60 * 1000),
      phoneOtpAttempts: 0,
      phoneOtpLockedUntil: null,
      phoneOtpLastSentAt: requestedAt,
    },
  });
  if (!claim.modifiedCount) {
    return res.status(429).json({ success: false, message: 'Please wait 45 seconds before requesting another verification code.' });
  }

  const smsResult = await sendSmsOtp(cleanPhone, otp);
  if (!smsResult.success) {
    await User.updateOne({ _id: user._id, phoneOtp: otpHash }, { $set: { phoneOtp: null, phoneOtpExpires: null } });
    return res.status(503).json({
      success: false,
      message: 'Could not send the text message. Try again or use email.',
    });
  }

  res.json({ success: true, message: `Verification code sent to +91 ${cleanPhone}` });
};

exports.verifyOtp = async (req, res) => {
  const { otp } = req.body;
  if (!otp) {
    return res.status(400).json({ success: false, message: 'Enter the 6-digit code.' });
  }

  const user = await User.findById(req.user._id)
    .select('+phoneOtp +phoneOtpAttempts +phoneOtpLockedUntil')
    .populate('authorityId', 'name department');
  if (!user) return res.status(404).json({ success: false, message: 'User not found' });

  if (user.phoneOtpLockedUntil && user.phoneOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed attempts. Please wait 15 minutes and request a new code.',
    });
  }

  const isExpired = !user.phoneOtpExpires || user.phoneOtpExpires <= new Date();
  const isMatch = !isExpired && verifyHashedOtp(user.phoneOtp, otp);

  if (!isMatch) {
    user.phoneOtpAttempts = (user.phoneOtpAttempts || 0) + 1;
    if (user.phoneOtpAttempts >= MAX_OTP_ATTEMPTS) {
      user.phoneOtp = null;
      user.phoneOtpExpires = null;
      user.phoneOtpLockedUntil = new Date(Date.now() + OTP_LOCK_MS);
    }
    await user.save();
    return res.status(400).json({
      success: false,
      message:
        user.phoneOtpAttempts >= MAX_OTP_ATTEMPTS
          ? 'Too many invalid codes. Verification locked for 15 minutes.'
          : 'That code is wrong or has expired.',
    });
  }

  const verified = await User.updateOne({
    _id: user._id,
    phone: user.phone,
    phoneOtp: user.phoneOtp,
    phoneOtpExpires: { $gt: new Date() },
  }, {
    $set: {
      isPhoneVerified: true,
      phoneOtp: null,
      phoneOtpExpires: null,
      phoneOtpAttempts: 0,
      phoneOtpLockedUntil: null,
    },
  });
  if (!verified.modifiedCount) {
    return res.status(400).json({ success: false, message: 'That code is wrong or has expired.' });
  }
  user.isPhoneVerified = true;

  res.json({
    success: true,
    message: 'Phone number verified successfully!',
    user: serializeUser(user),
  });
};
