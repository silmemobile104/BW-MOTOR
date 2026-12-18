const mongoose = require('mongoose');
const { BRANDS, VEHICLE_CONDITIONS, VEHICLE_STATUSES } = require('../config/constants');

const photoItemSchema = new mongoose.Schema(
  {
    fileId: { type: String, required: true },
    caption: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const vehicleSchema = new mongoose.Schema(
  {
    vin: {
      type: String,
      required: [true, 'กรุณาระบุเลขตัวถัง (VIN)'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    engineNo: {
      type: String,
      required: [true, 'กรุณาระบุเลขเครื่องยนต์'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    brand: {
      type: String,
      enum: BRANDS,
      required: true,
    },
    modelId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BikeModel',
    },
    modelSnapshot: {
      modelName: { type: String, required: true, trim: true },
      subModel: { type: String, default: '', trim: true },
      modelCode: { type: String, default: '', trim: true },
      cc: { type: Number, default: 0 },
    },
    color: {
      type: String,
      required: [true, 'กรุณาระบุสีรถ'],
      trim: true,
    },
    year: {
      type: Number,
      required: [true, 'กรุณาระบุปีรถ (ค.ศ.)'],
      min: 1990,
      max: 2100,
    },
    condition: {
      type: String,
      enum: VEHICLE_CONDITIONS,
      required: true,
    },
    mileage: {
      type: Number,
      default: 0,
      min: 0,
    },
    licensePlate: {
      type: String,
      trim: true,
      default: '',
    },
    licenseProvince: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: VEHICLE_STATUSES,
      default: 'WAIT_RECEIVING',
    },
    sourceAppraisalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseAppraisal',
    },
    receivedAt: {
      type: Date,
      default: Date.now,
    },
    docsTracking: {
      registrationStatus: {
        type: String,
        enum: ['PENDING_DOC', 'AT_DLT', 'REGISTERED', 'TRANSFER_IN_PROGRESS', 'COMPLETED'],
        default: 'PENDING_DOC',
      },
      greenBookLocation: {
        type: String,
        enum: ['NOT_RECEIVED', 'IN_SAFE', 'AT_FINANCE', 'AT_DLT', 'HANDED_TO_CUSTOMER'],
        default: 'NOT_RECEIVED',
      },
      prbExpiry: { type: Date },
      theftInsuranceExpiry: { type: Date },
      note: { type: String, default: '' },
    },
    costSummary: {
      purchaseCost: { type: Number, default: 0, min: 0 },
      reconPartsCost: { type: Number, default: 0, min: 0 },
      reconLaborCost: { type: Number, default: 0, min: 0 },
      accessoryCost: { type: Number, default: 0, min: 0 },
      otherCost: { type: Number, default: 0, min: 0 },
      totalCost: { type: Number, default: 0, min: 0 },
    },
    sellingPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    photos: {
      type: [photoItemSchema],
      default: [],
    },
  },
  { timestamps: true, collection: 'vehicles' }
);

vehicleSchema.pre('save', function recalcTotalCost(next) {
  if (this.costSummary) {
    const c = this.costSummary;
    c.totalCost =
      Math.round(
        (Number(c.purchaseCost || 0) +
          Number(c.reconPartsCost || 0) +
          Number(c.reconLaborCost || 0) +
          Number(c.accessoryCost || 0) +
          Number(c.otherCost || 0)) *
          100
      ) / 100;
  }
  next();
});

vehicleSchema.index({ status: 1, brand: 1, condition: 1 });
vehicleSchema.index({ receivedAt: 1 });

module.exports = mongoose.model('Vehicle', vehicleSchema);
