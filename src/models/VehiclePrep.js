const mongoose = require('mongoose');
const { PREP_TYPES, QC_STATUSES } = require('../config/constants');

const prepChecklistSchema = new mongoose.Schema(
  {
    item: { type: String, required: true },
    checked: { type: Boolean, default: false },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const issuedPartSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, default: '' },
    name: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, default: 0, min: 0 },
    totalCost: { type: Number, default: 0, min: 0 },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    issuedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const externalLaborItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const photoSchema = new mongoose.Schema(
  {
    fileId: { type: String, required: true },
    caption: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const vehiclePrepSchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: true,
    },
    salesDealId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SalesDeal',
    },
    prepType: {
      type: String,
      enum: PREP_TYPES,
      required: true,
    },
    checklistItems: {
      type: [prepChecklistSchema],
      default: [],
    },
    issuedParts: {
      type: [issuedPartSchema],
      default: [],
    },
    externalLaborCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    externalLaborNote: {
      type: String,
      default: '',
    },
    externalLaborItems: {
      type: [externalLaborItemSchema],
      default: [],
    },
    beforePhotos: {
      type: [photoSchema],
      default: [],
    },
    afterPhotos: {
      type: [photoSchema],
      default: [],
    },
    qcStatus: {
      type: String,
      enum: QC_STATUSES,
      default: 'IN_PROGRESS',
    },
    qcNote: {
      type: String,
      default: '',
    },
    inspectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    qcPassedAt: {
      type: Date,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true, collection: 'vehicle_preps' }
);

vehiclePrepSchema.index({ vehicleId: 1, prepType: 1 });
vehiclePrepSchema.index({ qcStatus: 1, createdAt: -1 });

module.exports = mongoose.model('VehiclePrep', vehiclePrepSchema);
