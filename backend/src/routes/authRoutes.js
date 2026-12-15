const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const {
  register,
  login,
  me,
  logoutAll,
  sendEmailOtp,
  verifyEmailOtp,
  forgotPassword,
  resetPassword,
  sendOtp,
  verifyOtp,
} = require('../controllers/authController');
const { protect, protectScoped } = require('../middleware/auth');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many verification requests. Please wait 15 minutes and try again.',
  },
});

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/forgot-password', otpLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
router.get('/me', protectScoped, me);
router.post('/logout-all', protectScoped, logoutAll);
router.post('/send-email-otp', protect, otpLimiter, sendEmailOtp);
router.post('/verify-email-otp', protect, otpLimiter, verifyEmailOtp);
router.post('/send-otp', protect, otpLimiter, sendOtp);
router.post('/verify-otp', protect, otpLimiter, verifyOtp);

module.exports = router;
