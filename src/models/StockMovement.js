const mongoose = require('mongoose');
const { STOCK_MOVEMENT_TYPES } = require('../config/constants');

const stockMovementSchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      trim: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    type: {
      type: String,
      enum: STOCK_MOVEMENT_TYPES,
      required: true,
    },
    bucket: {
      type: String,
      enum: ['SELLABLE', 'CLAIM', 'DAMAGED'],
      default: 'SELLABLE',
    },
    targetBucket: {
      type: String,
      enum: ['SELLABLE', 'CLAIM', 'DAMAGED', null],
      default: null,
    },
    qtyChange: {
      type: Number,
      required: true,
    },
    unitCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    refDocType: {
      type: String,
      default: '',
    },
    refDocId: {
      type: mongoose.Schema.Types.ObjectId,
    },
    refDocNo: {
      type: String,
      default: '',
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    note: {
      type: String,
      default: '',
      trim: true,
    },
    approvalStatus: {
      type: String,
      enum: ['APPROVED', 'PENDING', 'REJECTED'],
      default: 'APPROVED',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: {
      type: Date,
    },
    rejectionReason: {
      type: String,
      default: '',
    },
  },
  { timestamps: true, collection: 'stock_movements' }
);

stockMovementSchema.index({ productId: 1, createdAt: -1 });
stockMovementSchema.index({ type: 1, approvalStatus: 1 });

module.exports = mongoose.model('StockMovement', stockMovementSchema);
