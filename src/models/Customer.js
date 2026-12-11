const mongoose = require('mongoose');

const REFERRAL_SOURCES = [
  '',
  'พนักงานแนะนำ',
  'TIKTOK',
  'FACEBOOK',
  'INSTAGRAMS',
  'คนรู้จักแนะนำ',
  'เคยซื้อแล้ว',
  'อื่นๆ',
];

const customerSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อ-นามสกุล หรือชื่อนิติบุคคล'],
      trim: true,
    },
    idCardOrTaxId: {
      type: String,
      required: [true, 'กรุณาระบุเลขบัตรประชาชน / เลขผู้เสียภาษี'],
      trim: true,
    },
    phone: {
      type: String,
      required: [true, 'กรุณาระบุเบอร์โทรศัพท์'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    customerType: {
      type: String,
      enum: ['INDIVIDUAL', 'COMPANY'],
      default: 'INDIVIDUAL',
    },
    referralSource: {
      type: String,
      enum: REFERRAL_SOURCES,
      default: '',
    },
    referralNote: {
      type: String,
      trim: true,
      default: '',
    },
    fullNameEn: {
      type: String,
      trim: true,
      default: '',
    },
    birthdate: {
      type: String,
      trim: true,
      default: '',
    },
    gender: {
      type: String,
      enum: ['', 'ชาย', 'หญิง', 'ไม่ระบุ'],
      default: '',
    },
    cardIssueDate: {
      type: String,
      trim: true,
      default: '',
    },
    cardExpiryDate: {
      type: String,
      trim: true,
      default: '',
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true, collection: 'customers' }
);

customerSchema.index({ fullName: 1 });
customerSchema.index({ phone: 1 });
customerSchema.index({ idCardOrTaxId: 1 });
customerSchema.index({ referralSource: 1 });

module.exports = mongoose.model('Customer', customerSchema);
