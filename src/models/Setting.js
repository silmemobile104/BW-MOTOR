const mongoose = require('mongoose');

const ownerAddressSchema = new mongoose.Schema(
  {
    houseNo: { type: String, trim: true, default: '' },
    moo: { type: String, trim: true, default: '' },
    soi: { type: String, trim: true, default: '' },
    road: { type: String, trim: true, default: '' },
    subDistrict: { type: String, trim: true, default: '' },
    district: { type: String, trim: true, default: '' },
    province: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const ownerPartySchema = new mongoose.Schema(
  {
    prefix: { type: String, trim: true, default: '' },
    fullName: { type: String, trim: true, default: '' },
    age: { type: Number, min: 0, max: 130, default: null },
    nationality: { type: String, trim: true, default: '' },
    idCardNo: { type: String, trim: true, default: '' },
    idCardIssuedBy: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    contractPlace: { type: String, trim: true, default: '' },
    addressDetail: { type: ownerAddressSchema, default: () => ({}) },
  },
  { _id: false }
);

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
    ownerParty: { type: ownerPartySchema, default: () => ({}) },
    agingThresholdDays: { type: Number, default: 45, min: 1 },
    reservationDefaultDays: { type: Number, default: 7, min: 1 },
  },
  { timestamps: true, collection: 'settings' }
);

module.exports = mongoose.model('Setting', settingSchema);
