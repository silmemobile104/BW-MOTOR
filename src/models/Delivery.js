const mongoose = require('mongoose');

const handoverChecklistSchema = new mongoose.Schema(
  {
    item: { type: String, required: true },
    checked: { type: Boolean, default: false },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const photoSchema = new mongoose.Schema(
  {
    fileId: { type: String, required: true },
    caption: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const deliverySchema = new mongoose.Schema(
  {
    docNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    salesDealId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SalesDeal',
      required: true,
      unique: true,
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      required: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
    },
    deliveryDate: {
      type: Date,
      default: Date.now,
    },
    receiverName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อผู้รับรถ'],
      trim: true,
    },
    receiverIdCard: {
      type: String,
      required: [true, 'กรุณาระบุเลขบัตรประชาชนผู้รับรถ'],
      trim: true,
    },
    deliveryMileage: {
      type: Number,
      default: 0,
      min: 0,
    },
    handoverChecklist: {
      type: [handoverChecklistSchema],
      default: [],
    },
    handoverPhotos: {
      type: [photoSchema],
      default: [],
    },
    deliveredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    qcReleasedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    confirmed: {
      type: Boolean,
      default: false,
    },
    confirmedAt: {
      type: Date,
    },
    note: {
      type: String,
      default: '',
    },
  },
  { timestamps: true, collection: 'deliveries' }
);

deliverySchema.index({ vehicleId: 1 });
deliverySchema.index({ deliveryDate: -1 });

module.exports = mongoose.model('Delivery', deliverySchema);
