const mongoose = require('mongoose');

const purposes = ['clarify_report', 'coordinate_repair', 'verify_resolution'];
const schema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  reportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', required: true, index: true },
  purpose: { type: String, enum: purposes, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.model('ReporterAccessLog', schema);
module.exports.purposes = purposes;
