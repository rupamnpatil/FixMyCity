const mongoose = require('mongoose');

const parentTypes = { state: null, district: 'state', municipality: 'district' };
const jurisdictionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  nameKey: { type: String, required: true, immutable: true },
  type: { type: String, enum: Object.keys(parentTypes), required: true, immutable: true },
  parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Jurisdiction', default: null, immutable: true },
  ancestorIds: { type: [mongoose.Schema.Types.ObjectId], default: [], immutable: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  locationRef: String,
  locationKey: String,
  locationLabel: String,
  coverageRef: String,
  coverageLabel: String,
  coverageSource: String,
  coverageSourceCode: String,
  coverageConfirmedAt: Date,
  coverageConfirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  coverageBoundary: {
    type: new mongoose.Schema({ type: { type: String, enum: ['Polygon', 'MultiPolygon'] }, coordinates: mongoose.Schema.Types.Mixed }, { _id: false }),
    select: false,
  },
}, { timestamps: true });

jurisdictionSchema.index({ parentId: 1, nameKey: 1 }, { unique: true });
jurisdictionSchema.index({ ancestorIds: 1, type: 1 });
jurisdictionSchema.index({ coverageBoundary: '2dsphere' });
jurisdictionSchema.index({ coverageRef: 1 }, { unique: true, sparse: true });
jurisdictionSchema.index({ locationRef: 1 }, { unique: true, sparse: true });
jurisdictionSchema.index({ locationKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Jurisdiction', jurisdictionSchema);
module.exports.parentTypes = parentTypes;
