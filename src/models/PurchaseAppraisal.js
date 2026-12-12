const mongoose = require('mongoose');
const { BRANDS, PURCHASE_DOC_TYPES, APPROVAL_STATUSES } = require('../config/constants');

const checklistRowSchema = new mongoose.Schema(
  {
    category: { type: String, default: 'ทั่วไป' },
    item: { type: String, required: true },
    status: { type: String, enum: ['OK', 'REPAIR', 'REPLACE'], default: 'OK' },
    note: { type: String, default: '' },
    estimatedCost: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const poItemSchema = new mongoose.Schema(
  {
    bikeModelId: { type: mongoose.Schema.Types.ObjectId, ref: 'BikeModel' },
    brand: { type: String, enum: [...BRANDS, ''], default: '' },
    modelSnapshot: { type: String, default: '' },
    color: { type: String, default: '' },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    sku: { type: String, default: '' },
    name: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    receivedQty: { type: Number, default: 0, min: 0 },
    unitCost: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, default: 0, min: 0 },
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

const purchaseAppraisalSchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    docType: {
      type: String,
      enum: PURCHASE_DOC_TYPES,
      required: true,
    },
    supplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
    },
    sellerInfo: {
      customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
      name: { type: String, default: '', trim: true },
      phone: { type: String, default: '', trim: true },
      idCard: { type: String, default: '', trim: true },
      address: { type: String, default: '', trim: true },
      birthdate: { type: String, default: '', trim: true },
    },
    isTradeIn: {
      type: Boolean,
      default: false,
    },
    vehicleInfo: {
      vin: { type: String, default: '', trim: true, uppercase: true },
      engineNo: { type: String, default: '', trim: true, uppercase: true },
      brand: { type: String, enum: [...BRANDS, ''], default: '' },
      modelId: { type: mongoose.Schema.Types.ObjectId, ref: 'BikeModel' },
      modelName: { type: String, default: '', trim: true },
      subModel: { type: String, default: '', trim: true },
      color: { type: String, default: '', trim: true },
      year: { type: Number },
      mileage: { type: Number, default: 0, min: 0 },
      licensePlate: { type: String, default: '', trim: true },
      licenseProvince: { type: String, default: '', trim: true },
      expectedSellingPrice: { type: Number, default: 0, min: 0 },
    },
    items: {
      type: [poItemSchema],
      default: [],
    },
    inspectionChecklist: {
      type: [checklistRowSchema],
      default: [],
    },
    inspectionCompleted: {
      type: Boolean,
      default: false,
    },
    inspectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    inspectedAt: {
      type: Date,
    },
    estimatedReconCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    marketComparePrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    requestedBuyPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxBuyPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    photos: {
      type: [photoSchema],
      default: [],
    },
    approvalStatus: {
      type: String,
      enum: APPROVAL_STATUSES,
      default: 'PENDING',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    approvedAt: {
      type: Date,
    },
    approvalNote: {
      type: String,
      default: '',
    },
    receivedStatus: {
      type: String,
      enum: ['NOT_RECEIVED', 'PARTIAL', 'RECEIVED'],
      default: 'NOT_RECEIVED',
    },
    linkedVehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
    },
    note: {
      type: String,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true, collection: 'purchase_appraisals' }
);

purchaseAppraisalSchema.index({ docType: 1, approvalStatus: 1, createdAt: -1 });
purchaseAppraisalSchema.index({ receivedStatus: 1 });

module.exports = mongoose.model('PurchaseAppraisal', purchaseAppraisalSchema);
