const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isSmsGatewayConfigured, normalizeIndianMobile, sendSmsOtp } = require('../services/smsService');
const { isEmailGatewayConfigured, sendEmailOtp } = require('../services/emailService');
const disconnectUser = require('../sockets/disconnectUser');

const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCK_MS = 15 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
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
    { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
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

const serializeUser = (user) => ({
  id: user._id,
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  isPhoneVerified: Boolean(user.isPhoneVerified),
  isEmailVerified: Boolean(user.isEmailVerified),
  smsVerificationAvailable: smsVerificationAvailable(),
  role: user.role,
  authorityId: user.authorityId || null,
  points: Math.max(0, user.points || 0),
  badges: user.badges || [],
});

const generateSixDigitOtp = () => crypto.randomInt(100000, 1000000).toString();

exports.signToken = signToken;
exports.hashOtp = hashOtp;
exports.verifyHashedOtp = verifyHashedOtp;
exports.serializeUser = serializeUser;

exports.register = async (req, res) => {
  const { name, email, password, phone, cfTurnstileToken } = req.body;
  if (!name || !email || !password) {
    return res
      .status(400)
      .json({ success: false, message: 'Please fill in all required fields' });
  }

  const turnstileOk = await verifyTurnstileToken(cfTurnstileToken, req.ip);
  if (!turnstileOk) {
    return res.status(400).json({
      success: false,
      message: 'Please complete the human verification challenge and try again.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  if (String(password).length < 8) {
    return res.status(400).json({
      success: false,
      message: 'Password must be at least 8 characters long',
    });
  }

  const exists = await User.findOne({ email: normalizedEmail });
  if (exists) {
    return res.status(409).json({ success: false, message: 'Email already registered' });
  }

  // Public registration always creates a citizen account; admins are provisioned internally.
  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    phone: phone ? String(phone).trim() : '',
    role: 'citizen',
    authorityId: null,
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
  if (!email || !password) {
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
  res.json({
    success: true,
    token,
    user: serializeUser(user),
  });
};

exports.me = async (req, res) => {
  res.json({ success: true, user: serializeUser(req.user) });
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
    return res.status(503).json({ success: false, message: 'Email verification is unavailable. Please contact support.' });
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
    return res.status(400).json({ success: false, message: 'Please enter the 6-digit OTP' });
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
          : 'Invalid or expired OTP',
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
  if (!email) {
    return res.status(400).json({ success: false, message: 'Email address is required.' });
  }

  const turnstileOk = await verifyTurnstileToken(cfTurnstileToken, req.ip);
  if (!turnstileOk) {
    return res.status(400).json({
      success: false,
      message: 'Please complete the human verification challenge and try again.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (!isEmailGatewayConfigured()) {
    return res.status(503).json({ success: false, message: 'Password reset email is unavailable. Please contact support.' });
  }
  const user = await User.findOne({ email: normalizedEmail }).select(
    '+resetOtpLockedUntil +resetOtpLastSentAt'
  );

  // Generic success response prevents account enumeration
  if (!user) {
    return res.json({
      success: true,
      message: 'If an account exists for this email, a reset code has been sent.',
    });
  }

  if (user.isSuspended) {
    return res.status(403).json({
      success: false,
      message: 'Your account has been suspended. Please contact support.',
    });
  }

  if (user.resetOtpLockedUntil && user.resetOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many reset attempts. Please wait 15 minutes and try again.',
    });
  }

  if (
    user.resetOtpLastSentAt &&
    Date.now() - new Date(user.resetOtpLastSentAt).getTime() < OTP_RESEND_COOLDOWN_MS
  ) {
    return res.status(429).json({
      success: false,
      message: 'Please wait 45 seconds before requesting another reset code.',
    });
  }

  const otp = generateSixDigitOtp();
  user.resetPasswordOtp = hashOtp(otp);
  user.resetPasswordExpires = new Date(Date.now() + 10 * 60 * 1000);
  user.resetOtpAttempts = 0;
  user.resetOtpLockedUntil = null;
  user.resetOtpLastSentAt = new Date();
  await user.save();

  const emailResult = await sendEmailOtp(user.email, otp, user.name, 'password_reset');
  if (!emailResult.success) {
    return res.status(503).json({
      success: false,
      message: emailResult.message || 'Unable to send reset email right now.',
    });
  }

  res.json({
    success: true,
    message: 'If an account exists for this email, a reset code has been sent.',
  });
};

exports.resetPassword = async (req, res) => {
  const { email, otp, newPassword } = req.body;
  if (!email || !otp || !newPassword) {
    return res.status(400).json({
      success: false,
      message: 'Email, reset code, and new password are required.',
    });
  }
  if (String(newPassword).length < 8) {
    return res.status(400).json({
      success: false,
      message: 'New password must be at least 8 characters long.',
    });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    '+resetPasswordOtp +resetOtpAttempts +resetOtpLockedUntil'
  );

  if (user?.resetOtpLockedUntil && user.resetOtpLockedUntil > new Date()) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed reset attempts. Please wait 15 minutes and request a new code.',
    });
  }

  const isExpired = !user?.resetPasswordExpires || user.resetPasswordExpires <= new Date();
  const isMatch = Boolean(user && !isExpired && verifyHashedOtp(user.resetPasswordOtp, otp));

  if (!isMatch) {
    if (user) {
      user.resetOtpAttempts = (user.resetOtpAttempts || 0) + 1;
      if (user.resetOtpAttempts >= MAX_OTP_ATTEMPTS) {
        user.resetPasswordOtp = null;
        user.resetPasswordExpires = null;
        user.resetOtpLockedUntil = new Date(Date.now() + OTP_LOCK_MS);
      }
      await user.save();
    }
    const locked = user && user.resetOtpAttempts >= MAX_OTP_ATTEMPTS;
    return res.status(locked ? 429 : 400).json({
      success: false,
      message: locked ? 'Too many invalid codes. Reset locked for 15 minutes.' : 'Invalid or expired reset code.',
    });
  }

  user.password = newPassword;
  user.resetPasswordOtp = null;
  user.resetPasswordExpires = null;
  user.resetOtpAttempts = 0;
  user.resetOtpLockedUntil = null;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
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
      message: 'SMS OTP is disabled on this server. Please verify using your email address.',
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
      message: 'Too many failed attempts. Please wait 15 minutes before requesting a new OTP.',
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
    return res.status(400).json({ success: false, message: 'Please enter the 6-digit OTP' });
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
          : 'Invalid or expired OTP',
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
    return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
  }
  user.isPhoneVerified = true;

  res.json({
    success: true,
    message: 'Phone number verified successfully!',
    user: serializeUser(user),
  });
};
