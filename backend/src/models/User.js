const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const residenceSchema = new mongoose.Schema({
  address: { type: String, required: true, trim: true, maxlength: 250 },
  wardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Authority', default: null },
  emailAlerts: { type: Boolean, default: false },
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ['citizen', 'admin', 'regional_admin'], default: 'citizen' },
    phone: { type: String, trim: true, default: '' },
    isPhoneVerified: { type: Boolean, default: false },
    phoneOtp: { type: String, default: null, select: false },
    phoneOtpExpires: { type: Date, default: null },
    phoneOtpAttempts: { type: Number, default: 0, select: false },
    phoneOtpLockedUntil: { type: Date, default: null, select: false },
    phoneOtpLastSentAt: { type: Date, default: null, select: false },
    isEmailVerified: { type: Boolean, default: false },
    emailOtp: { type: String, default: null, select: false },
    emailOtpExpires: { type: Date, default: null },
    emailOtpAttempts: { type: Number, default: 0, select: false },
    emailOtpLockedUntil: { type: Date, default: null, select: false },
    emailOtpLastSentAt: { type: Date, default: null, select: false },
    resetPasswordOtp: { type: String, default: null, select: false },
    resetPasswordExpires: { type: Date, default: null },
    resetOtpAttempts: { type: Number, default: 0, select: false },
    resetOtpLockedUntil: { type: Date, default: null, select: false },
    resetOtpLastSentAt: { type: Date, default: null, select: false },
    tokenVersion: { type: Number, default: 0 },
    isSuspended: { type: Boolean, default: false },
    representativeWardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Authority', default: null, index: true },
    authorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Authority',
      default: null,
    },
    jurisdictionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Jurisdiction', default: null },
    isAreaOfficial: { type: Boolean, default: false },
    reportCategories: { type: [String], default: undefined },
    appointedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    staffActions: { type: [{ actorId: mongoose.Schema.Types.ObjectId, action: String, at: Date, reportCategories: { type: [String], default: undefined } }], select: false, default: undefined },
    fcmToken: { type: String, default: null },
    residence: { type: residenceSchema, select: false },
    // Gamification
    points: { type: Number, default: 0, min: 0 },
    badges: { type: [String], default: [] },
  },
  { timestamps: true }
);

userSchema.index({ 'residence.wardId': 1, 'residence.emailAlerts': 1, role: 1, isEmailVerified: 1, _id: 1 });
userSchema.index({ jurisdictionId: 1, role: 1 });

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.comparePassword = function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model('User', userSchema);
