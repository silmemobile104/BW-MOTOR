const mongoose = require('mongoose');
const {
  BRANDS,
  SERVICE_JOB_TYPES,
  CLAIM_CATEGORIES,
  SERVICE_JOB_STATUSES,
} = require('../config/constants');

const jobPartSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, default: '' },
    name: { type: String, required: true },
    qty: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    unitCost: { type: Number, default: 0, min: 0 },
    totalPrice: { type: Number, default: 0, min: 0 },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    issuedAt: { type: Date, default: Date.now },
    requisitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'PartRequisition', default: null },
    requisitionNo: { type: String, trim: true, default: '' },
  },
  { _id: true }
);

const laborItemSchema = new mongoose.Schema(
  {
    serviceCatalogId: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceCatalog', default: null },
    code: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    description: { type: String, required: true, trim: true },
    qty: { type: Number, default: 1, min: 1 },
    unitPrice: { type: Number, default: 0, min: 0 },
    amount: { type: Number, default: 0, min: 0 },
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

const serviceJobSchema = new mongoose.Schema(
  {
    jobNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    jobType: {
      type: String,
      enum: SERVICE_JOB_TYPES,
      required: true,
    },
    claimCategory: {
      type: String,
      enum: CLAIM_CATEGORIES,
      default: 'NONE',
    },
    claimReferenceNo: {
      type: String,
      default: '',
      trim: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: [true, 'กรุณาเลือกลูกค้า'],
    },
    vehicleInfo: {
      brand: { type: String, enum: [...BRANDS, 'OTHER'], default: 'HONDA' },
      model: { type: String, required: [true, 'กรุณาระบุรุ่นรถ'], trim: true },
      licensePlate: { type: String, default: '', trim: true },
      licenseProvince: { type: String, default: '', trim: true },
      vin: { type: String, default: '', trim: true, uppercase: true },
      mileage: { type: Number, default: 0, min: 0 },
      color: { type: String, default: '', trim: true },
    },
    assignedMechanicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    symptomOrRequest: {
      type: String,
      required: [true, 'กรุณาระบุอาการแจ้งซ่อม / รายละเอียดงาน'],
      trim: true,
    },
    mechanicNote: {
      type: String,
      default: '',
      trim: true,
    },
    beforePhotos: {
      type: [photoSchema],
      default: [],
    },
    afterPhotos: {
      type: [photoSchema],
      default: [],
    },
    issuedParts: {
      type: [jobPartSchema],
      default: [],
    },
    laborItems: {
      type: [laborItemSchema],
      default: [],
    },
    totalPartsAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalLaborAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: SERVICE_JOB_STATUSES,
      default: 'OPEN',
    },
    qcBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    qcAt: {
      type: Date,
    },
    qcNote: {
      type: String,
      default: '',
    },
    billedDocId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AccountingDoc',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true, collection: 'service_jobs' }
);

serviceJobSchema.pre('save', function recalcJobTotals(next) {
  this.totalPartsAmount = (this.issuedParts || []).reduce(
    (sum, p) => sum + Number(p.qty || 0) * Number(p.unitPrice || 0),
    0
  );
  for (const l of this.laborItems || []) {
    const qty = Math.max(1, Number(l.qty || 1));
    l.qty = qty;
    if (l.unitPrice !== undefined && l.unitPrice !== null) {
      const up = Math.max(0, Number(l.unitPrice || 0));
      l.unitPrice = up;
      if (up > 0 || !l.amount) {
        l.amount = Math.round(qty * up * 100) / 100;
      } else if (l.amount > 0) {
        l.unitPrice = Math.round((Number(l.amount) / qty) * 100) / 100;
      }
    } else if (l.amount > 0) {
      l.unitPrice = Math.round((Number(l.amount) / qty) * 100) / 100;
    } else {
      l.unitPrice = 0;
      l.amount = 0;
    }
  }
  this.totalLaborAmount = (this.laborItems || []).reduce(
    (sum, l) => sum + Number(l.amount || 0),
    0
  );
  const disc = Math.max(0, Number(this.discountAmount || 0));
  this.totalAmount = Math.max(0, this.totalPartsAmount + this.totalLaborAmount - disc);
  next();
});

serviceJobSchema.index({ status: 1, jobType: 1, createdAt: -1 });
serviceJobSchema.index({ customerId: 1 });

module.exports = mongoose.model('ServiceJob', serviceJobSchema);
