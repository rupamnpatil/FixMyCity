const mongoose = require('mongoose');
const { DEPARTMENTS } = require('../utils/departments');

const boundarySchema = new mongoose.Schema({
  type: { type: String, enum: ['Polygon'], default: 'Polygon' },
  coordinates: { type: [[[Number]]], required: true },
}, { _id: false });

const authoritySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    department: {
      type: String,
      required: true,
      enum: DEPARTMENTS,
    },
    wardId: { type: mongoose.Schema.Types.ObjectId, ref: 'Authority', default: null },
    boundary: { type: boundarySchema, required() { return !this.wardId; } },
  },
  { timestamps: true }
);

authoritySchema.index({ boundary: '2dsphere' });
authoritySchema.index({ wardId: 1, department: 1 }, {
  unique: true, partialFilterExpression: { wardId: { $type: 'objectId' } },
});

module.exports = mongoose.model('Authority', authoritySchema);
