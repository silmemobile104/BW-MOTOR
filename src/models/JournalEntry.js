const mongoose = require('mongoose');
const { JOURNAL_ENTRY_TYPES, LEDGER_PAYMENT_CHANNELS } = require('../config/constants');
const { round2 } = require('../utils/finance');

const journalLineSchema = new mongoose.Schema(
  {
    accountCode: {
      type: String,
      required: [true, 'กรุณาระบุรหัสบัญชี'],
      trim: true,
      uppercase: true,
    },
    accountName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อบัญชี'],
      trim: true,
    },
    debit: {
      type: Number,
      default: 0,
      min: [0, 'ยอดเดบิตต้องไม่ติดลบ'],
    },
    credit: {
      type: Number,
      default: 0,
      min: [0, 'ยอดเครดิตต้องไม่ติดลบ'],
    },
    memo: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const attachmentSchema = new mongoose.Schema(
  {
    fileId: { type: String, required: true, trim: true },
    fileName: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const journalEntrySchema = new mongoose.Schema(
  {
    entryNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    entryDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    entryType: {
      type: String,
      enum: JOURNAL_ENTRY_TYPES,
      required: true,
    },
    paymentChannel: {
      type: String,
      enum: LEDGER_PAYMENT_CHANNELS,
      default: 'NONE',
    },
    description: {
      type: String,
      required: [true, 'กรุณาระบุคำอธิบายรายการบัญชี'],
      trim: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    refDocType: {
      type: String,
      trim: true,
      default: '',
    },
    refDocId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    refDocNo: {
      type: String,
      trim: true,
      default: '',
    },
    vehicleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vehicle',
      default: null,
    },
    salesDealId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SalesDeal',
      default: null,
    },
    financeCompanyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FinanceCompany',
      default: null,
    },
    partyName: {
      type: String,
      trim: true,
      default: '',
    },
    lines: {
      type: [journalLineSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 2,
        message: 'ใบสำคัญรายวันต้องมีอย่างน้อย 2 บรรทัด (เดบิตและเครดิต)',
      },
    },
    totalDebit: {
      type: Number,
      required: true,
      min: 0,
    },
    totalCredit: {
      type: Number,
      required: true,
      min: 0,
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    status: {
      type: String,
      enum: ['POSTED', 'VOIDED'],
      default: 'POSTED',
    },
    voidReason: {
      type: String,
      trim: true,
      default: '',
    },
    voidedAt: {
      type: Date,
    },
    reversedByEntryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalEntry',
      default: null,
    },
    reversesEntryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'JournalEntry',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    voidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true, collection: 'journal_entries' }
);

journalEntrySchema.pre('validate', function validateDoubleEntry(next) {
  let sumDr = 0;
  let sumCr = 0;
  for (const line of this.lines || []) {
    line.debit = round2(Number(line.debit || 0));
    line.credit = round2(Number(line.credit || 0));
    if (line.debit < 0 || line.credit < 0) {
      return next(new Error('ยอดเดบิตและเครดิตต้องไม่ติดลบ'));
    }
    if (line.debit > 0 && line.credit > 0) {
      return next(new Error(`บรรทัดบัญชี ${line.accountCode} ไม่สามารถมียอดทั้งเดบิตและเครดิตพร้อมกันได้`));
    }
    sumDr += line.debit;
    sumCr += line.credit;
  }
  this.totalDebit = round2(sumDr);
  this.totalCredit = round2(sumCr);

  if (this.totalDebit <= 0 || this.totalCredit <= 0) {
    return next(new Error('ยอดรวมเดบิตและเครดิตต้องมากกว่า 0 บาท'));
  }
  if (Math.abs(this.totalDebit - this.totalCredit) > 0.001) {
    return next(
      new Error(
        `สมการบัญชีไม่สมดุล: เดบิต ${this.totalDebit.toFixed(2)} บาท ≠ เครดิต ${this.totalCredit.toFixed(2)} บาท`
      )
    );
  }
  return next();
});

journalEntrySchema.index({ entryDate: -1, createdAt: -1 });
journalEntrySchema.index({ entryType: 1, entryDate: -1 });
journalEntrySchema.index({ 'lines.accountCode': 1, entryDate: -1 });
journalEntrySchema.index({ refDocType: 1, refDocId: 1 });
journalEntrySchema.index({ salesDealId: 1 });
journalEntrySchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $exists: true, $type: 'string', $gt: '' },
      status: 'POSTED',
    },
  }
);

module.exports = mongoose.model('JournalEntry', journalEntrySchema);
