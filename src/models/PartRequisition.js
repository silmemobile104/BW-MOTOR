const mongoose = require('mongoose');
const { PART_REQ_STATUSES, PART_REQ_REF_TYPES } = require('../config/constants');

const requisitionItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    sku: { type: String, trim: true, default: '' },
    name: { type: String, trim: true, required: true },
    unit: { type: String, trim: true, default: 'ชิ้น' },
    qty: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, default: 0, min: 0 },
    unitCost: { type: Number, default: 0, min: 0 },
    totalPrice: { type: Number, default: 0, min: 0 },
    note: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const partRequisitionSchema = new mongoose.Schema(
  {
    reqNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    refType: {
      type: String,
      enum: PART_REQ_REF_TYPES,
      default: 'SERVICE_JOB',
    },
    serviceJobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceJob',
      default: null,
    },
    vehiclePrepId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VehiclePrep',
      default: null,
    },
    refDocNo: {
      type: String,
      trim: true,
      default: '',
    },
    vehicleLabel: {
      type: String,
      trim: true,
      default: '',
    },
    items: {
      type: [requisitionItemSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'กรุณาเพิ่มรายการอะไหล่/ชุดแต่งอย่างน้อย 1 รายการในใบเบิก',
      },
    },
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    purpose: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: PART_REQ_STATUSES,
      default: 'PENDING',
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestedAt: {
      type: Date,
      default: Date.now,
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    issuedAt: {
      type: Date,
      default: null,
    },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectReason: {
      type: String,
      trim: true,
      default: '',
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true, collection: 'part_requisitions' }
);

partRequisitionSchema.pre('save', function recalcReqTotal(next) {
  let total = 0;
  for (const item of this.items || []) {
    item.totalPrice = Math.round(Number(item.qty || 0) * Number(item.unitPrice || 0) * 100) / 100;
    total += item.totalPrice;
  }
  this.totalAmount = Math.round(total * 100) / 100;
  next();
});

partRequisitionSchema.index({ status: 1, createdAt: -1 });
partRequisitionSchema.index({ serviceJobId: 1 });
partRequisitionSchema.index({ vehiclePrepId: 1 });
partRequisitionSchema.index({ requestedBy: 1 });

module.exports = mongoose.model('PartRequisition', partRequisitionSchema);
