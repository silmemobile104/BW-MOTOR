const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'SHOP_PROFILE',
    },
    shopName: { type: String, required: true },
    branchName: { type: String, default: 'สำนักงานใหญ่' },
    taxId: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    agingThresholdDays: { type: Number, default: 45, min: 1 },
    reservationDefaultDays: { type: Number, default: 7, min: 1 },
  },
  { timestamps: true, collection: 'settings' }
);

module.exports = mongoose.model('Setting', settingSchema);
