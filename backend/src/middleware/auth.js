const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Jurisdiction = require('../models/Jurisdiction');
const { isNationalAdmin } = require('../services/staffScope');

const protect = (allowScopedStaff) => async (req, res, next) => {
  try {
    let token;
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      token = req.headers.authorization.split(' ')[1];
    }
    if (!token) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof decoded.exp !== 'number') {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }
    const user = await User.findById(decoded.id)
      .select('-password -phoneOtp -emailOtp -resetPasswordOtp')
      .populate('authorityId', 'name department');
    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    // Verify JWT tokenVersion so password changes / logout-all / suspensions revoke prior tokens
    const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;
    const userTv = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
    if (tokenTv !== userTv) {
      return res.status(401).json({
        success: false,
        message: 'Session has been invalidated. Please sign in again.',
      });
    }
    if (user.isSuspended) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been suspended. Please contact support.',
      });
    }
    if (user.role === 'admin' && !user.authorityId && user.populated?.('authorityId')) {
      return res.status(403).json({
        success: false,
        message: 'Your assigned ward is unavailable. Please contact a super administrator.',
      });
    }
    if (user.jurisdictionId || user.role === 'regional_admin') {
      if (!allowScopedStaff || user.role !== 'regional_admin' || !user.jurisdictionId || user.authorityId) {
        return res.status(403).json({ success: false, message: 'This action is outside your staff access.' });
      }
      req.staffScope = await Jurisdiction.findById(user.jurisdictionId).lean();
      if (!req.staffScope) return res.status(403).json({ success: false, message: 'Your assigned area is unavailable.' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }
};

exports.protect = protect(false);
exports.protectScoped = protect(true);

exports.authorize = (...roles) => (req, res, next) => {
  const role = req.staffScope && req.user.role === 'regional_admin' ? 'admin' : req.user.role;
  if (!roles.includes(role)) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  next();
};

exports.requireSuperAdmin = (req, res, next) => {
  if (!isNationalAdmin(req.user)) {
    return res.status(403).json({
      success: false,
      message: 'Super Administrator access is required for city-wide configuration.',
    });
  }
  next();
};
