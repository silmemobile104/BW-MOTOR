const mongoose = require('mongoose');
const {
  SALE_TYPES,
  FINANCE_STATUSES,
  PAYMENT_TYPES,
  PAYMENT_METHODS,
  SETTLEMENT_STATUSES,
} = require('../config/constants');

const bundledAccessorySchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, default: '' },
    name: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    unitCost: { type: Number, default: 0, min: 0 },
  },
  { _id: true }
);

const freebieSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    qty: { type: Number, default: 1, min: 1 },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: PAYMENT_TYPES, required: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: PAYMENT_METHODS, default: 'TRANSFER' },
    paidAt: { type: Date, default: Date.now },
    slipFileId: { type: String, default: '' },
    referenceNo: { type: String, default: '' },
    note: { type: String, default: '' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
  },
  { _id: true }
);

const salesDealSchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: [true, 'กรุณาเลือกลูกค้า'],
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: [true, 'กรุณาเลือกรถที่ต้องการขาย'],
    },
    saleType: {
      type: String,
      enum: SALE_TYPES,
      required: true,
    },
    vehiclePrice: {
      type: Number,
      required: true,
      min: 0,
    },
    bundledAccessories: {
      type: [bundledAccessorySchema],
      default: [],
    },
    accessoriesStockDeducted: {
      type: Boolean,
      default: false,
    },
    freebies: {
      type: [freebieSchema],
      default: [],
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountReason: {
      type: String,
      default: '',
    },
    discountApprovalStatus: {
      type: String,
      enum: ['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'NOT_REQUIRED',
    },
    discountApprovedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    discountApprovedAt: {
      type: Date,
    },
    tradeInAppraisalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseAppraisal',
    },
    tradeInValue: {
      type: Number,
      default: 0,
      min: 0,
    },
    financeInfo: {
      financeCompanyId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinanceCompany' },
      downPayment: { type: Number, default: 0, min: 0 },
      financeAmount: { type: Number, default: 0, min: 0 },
      flatRate: { type: Number, default: 0, min: 0 },
      fee: { type: Number, default: 0, min: 0 },
      termMonths: { type: Number, default: 0 },
      monthlyPayment: { type: Number, default: 0, min: 0 },
      financeStatus: { type: String, enum: FINANCE_STATUSES, default: 'NONE' },
      submittedAt: { type: Date },
      approvedAt: { type: Date },
      financeNote: { type: String, default: '' },
    },
    payments: {
      type: [paymentSchema],
      default: [],
    },
    costingSnapshot: {
      purchaseCost: { type: Number, default: 0 },
      reconPartsCost: { type: Number, default: 0 },
      reconLaborCost: { type: Number, default: 0 },
      accessoryCost: { type: Number, default: 0 },
      otherCost: { type: Number, default: 0 },
      bundledAccessoryCost: { type: Number, default: 0 },
      totalCost: { type: Number, default: 0 },
      totalRevenue: { type: Number, default: 0 },
      netProfit: { type: Number, default: 0 },
    },
    settlementStatus: {
      type: String,
      enum: SETTLEMENT_STATUSES,
      default: 'PENDING',
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedAt: {
      type: Date,
    },
    reservationExpiresAt: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'CANCELLED'],
      default: 'ACTIVE',
    },
    salesPersonId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    note: {
      type: String,
      default: '',
    },
  },
  { timestamps: true, collection: 'sales_deals' }
);

salesDealSchema.index({ status: 1, settlementStatus: 1, createdAt: -1 });
salesDealSchema.index({ vehicleId: 1 });
salesDealSchema.index({ customerId: 1 });

module.exports = mongoose.model('SalesDeal', salesDealSchema);
