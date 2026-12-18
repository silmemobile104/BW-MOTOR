const mongoose = require('mongoose');
const { VEHICLE_CONDITIONS } = require('../config/constants');

const rateTableSchema = new mongoose.Schema(
  {
    condition: {
      type: String,
      enum: VEHICLE_CONDITIONS,
      required: true,
    },
    termMonths: {
      type: Number,
      required: [true, 'กรุณาระบุจำนวนงวด (เดือน)'],
      min: [1, 'จำนวนงวดต้องอย่างน้อย 1 เดือน'],
      max: [120, 'จำนวนงวดต้องไม่เกิน 120 เดือน'],
      validate: {
        validator: Number.isInteger,
        message: 'จำนวนงวดต้องเป็นจำนวนเต็ม (เดือน)',
      },
    },
    flatRateMonthly: {
      type: Number,
      required: true,
      min: 0,
    },
    fee: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { _id: false }
);

const financeCompanySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'กรุณาระบุชื่อบริษัทไฟแนนซ์'],
      trim: true,
      unique: true,
    },
    contactInfo: {
      type: String,
      trim: true,
      default: '',
    },
    taxId: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    rateTables: {
      type: [rateTableSchema],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'finance_companies' }
);

module.exports = mongoose.model('FinanceCompany', financeCompanySchema);
