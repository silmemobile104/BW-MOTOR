const mongoose = require('mongoose');
const { ACCOUNT_CATEGORIES, ACCOUNT_SUB_CATEGORIES } = require('../config/constants');

const accountSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'กรุณาระบุรหัสบัญชี'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, 'กรุณาระบุชื่อบัญชี'],
      trim: true,
    },
    category: {
      type: String,
      enum: ACCOUNT_CATEGORIES,
      required: [true, 'กรุณาระบุหมวดบัญชี'],
    },
    subCategory: {
      type: String,
      enum: ACCOUNT_SUB_CATEGORIES,
      required: [true, 'กรุณาระบุหมวดหมู่ย่อยของบัญชี'],
    },
    normalBalance: {
      type: String,
      enum: ['DEBIT', 'CREDIT'],
      required: [true, 'กรุณาระบุฝั่งปกติของบัญชี'],
    },
    isSystemAccount: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true, collection: 'accounts' }
);

accountSchema.index({ category: 1, code: 1 });
accountSchema.index({ subCategory: 1, isActive: 1 });

module.exports = mongoose.model('Account', accountSchema);
