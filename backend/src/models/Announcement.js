const mongoose = require('mongoose');

const emailDeliverySchema = new mongoose.Schema({
  nextAttemptAt: { type: Date, required: true },
  wardName: String,
  wardId: mongoose.Schema.Types.ObjectId,
  lease: String,
  cursor: mongoose.Schema.Types.ObjectId,
  retryRecipient: mongoose.Schema.Types.ObjectId,
  attempts: { type: Number, default: 0 },
}, { _id: false });

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 1000 },
    priority: {
      type: String,
      enum: ['normal', 'important', 'urgent'],
      default: 'normal',
    },
    authorityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Authority',
      default: null, // null = city-wide
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    expiresAt: { type: Date, default: null },
    emailDelivery: { type: emailDeliverySchema, select: false },
    emailStatus: {
      type: new mongoose.Schema({
        state: { type: String, enum: ['queued', 'complete', 'expired'], required: true },
        accepted: { type: Number, default: 0 },
        failed: { type: Number, default: 0 },
      }, { _id: false }),
      select: false,
    },
  },
  { timestamps: true }
);

announcementSchema.index({ 'emailDelivery.nextAttemptAt': 1 }, { sparse: true });

module.exports = mongoose.model('Announcement', announcementSchema);
