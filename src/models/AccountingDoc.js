const mongoose = require('mongoose');
const {
  ACCOUNTING_DOC_TYPES,
  VAT_MODES,
  ACCOUNTING_STATUSES,
  PAYMENT_METHODS,
} = require('../config/constants');

const accItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    qty: { type: Number, default: 1, min: 0 },
    unitPrice: { type: Number, default: 0, min: 0 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const settlementLogSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: PAYMENT_METHODS, default: 'TRANSFER' },
    paidAt: { type: Date, default: Date.now },
    slipFileId: { type: String, default: '' },
    referenceNo: { type: String, default: '' },
    note: { type: String, default: '' },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    linkedPvId: { type: mongoose.Schema.Types.ObjectId, ref: 'AccountingDoc' },
    linkedPvDocNo: { type: String, default: '' },
    isVoided: { type: Boolean, default: false },
    voidedAt: { type: Date },
    voidReason: { type: String, default: '' },
  },
  { _id: true }
);

const accountingDocSchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    docType: {
      type: String,
      enum: ACCOUNTING_DOC_TYPES,
      required: true,
    },
    refType: {
      type: String,
      default: '',
    },
    refId: {
      type: mongoose.Schema.Types.ObjectId,
    },
    refDocNo: {
      type: String,
      default: '',
    },
    partyName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อคู่ค้า / ลูกค้า / บริษัทไฟแนนซ์'],
      trim: true,
    },
    partyTaxId: {
      type: String,
      default: '',
      trim: true,
    },
    partyAddress: {
      type: String,
      default: '',
      trim: true,
    },
    partyPhone: {
      type: String,
      default: '',
      trim: true,
    },
    items: {
      type: [accItemSchema],
      default: [],
    },
    vatMode: {
      type: String,
      enum: VAT_MODES,
      default: 'INCLUSIVE',
    },
    costBasis: {
      type: Number,
      default: 0,
      min: 0,
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    vatAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    grandTotal: {
      type: Number,
      required: true,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: [...PAYMENT_METHODS, ''],
      default: 'TRANSFER',
    },
    slipFileId: {
      type: String,
      default: '',
    },
    payments: {
      type: [settlementLogSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ACCOUNTING_STATUSES,
      default: 'UNPAID',
    },
    voidReason: {
      type: String,
      default: '',
    },
    voidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    voidedAt: {
      type: Date,
    },
    voidRequest: {
      status: { type: String, enum: ['NONE', 'PENDING', 'REJECTED'], default: 'NONE' },
      reason: { type: String, default: '' },
      requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      requestedAt: { type: Date },
    },
    issueDate: {
      type: Date,
      default: Date.now,
    },
    dueDate: {
      type: Date,
    },
    note: {
      type: String,
      default: '',
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true, collection: 'accounting_docs' }
);

accountingDocSchema.index({ docType: 1, status: 1, issueDate: -1 });
accountingDocSchema.index({ 'voidRequest.status': 1 });
accountingDocSchema.index({ refType: 1, refId: 1, docType: 1 });
accountingDocSchema.index({ dueDate: 1, status: 1 });

module.exports = mongoose.model('AccountingDoc', accountingDocSchema);
