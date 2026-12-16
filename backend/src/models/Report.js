const mongoose = require('mongoose');

const voiceSchema = new mongoose.Schema({
  publicId: { type: String, required: true },
  format: { type: String, required: true },
}, { _id: false });

const reportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isReporterDeleted: { type: Boolean, default: false },
    category: {
      type: String,
      required: true,
      enum: [
        'pothole',
        'streetlight',
        'sanitation',
        'water',
        'drainage',
        'tree',
        'traffic_signal',
        'stray_animals',
        'vandalism',
        'other',
      ],
    },
    description: { type: String, required: true, maxlength: 500 },
    photoUrl: { type: String, default: '' },
    voice: { type: voiceSchema, default: undefined },
    resolvedPhotoUrl: { type: String, default: '' },
    resolvedAt: { type: Date, default: null },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (coords) =>
            Array.isArray(coords) &&
            coords.length === 2 &&
            coords[0] >= -180 &&
            coords[0] <= 180 &&
            coords[1] >= -90 &&
            coords[1] <= 90,
          message: 'Coordinates must be valid [longitude (-180 to 180), latitude (-90 to 90)]',
        },
      },
    },
    address: { type: String, default: '' },
    status: {
      type: String,
      enum: ['submitted', 'assigned', 'in_progress', 'resolved', 'rejected'],
      default: 'submitted',
    },
    authorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Authority',
      default: null,
    },
    municipalityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Jurisdiction', default: null },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    upvotes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    upvoteCount: { type: Number, default: 0, min: 0 },
    pointsAwardedOnCreate: { type: Boolean, default: false },
    resolvedPointsAwarded: { type: Boolean, default: false },
    staffRecognitionAwarded: { type: Boolean, default: false },
    corroborations: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        description: { type: String, maxlength: 500 },
        photoUrl: { type: String, default: '' },
        voice: { type: voiceSchema, default: undefined },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    flags: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        reason: { type: String, default: 'Inappropriate or spam content', maxlength: 200 },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    statusHistory: [
      {
        status: String,
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        note: String,
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

reportSchema.index({ location: '2dsphere' });
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ category: 1, status: 1, _id: -1 });
reportSchema.index({ authorityId: 1, createdAt: -1 });
reportSchema.index({ municipalityId: 1, authorityId: 1, createdAt: -1 });
reportSchema.index({ reporterId: 1, createdAt: -1 });
reportSchema.index({ upvoteCount: -1, createdAt: -1 });
reportSchema.index({ upvotes: 1 });
reportSchema.index({ 'corroborations.userId': 1 });
reportSchema.index({ 'flags.userId': 1 });

module.exports = mongoose.model('Report', reportSchema);
