const mongoose = require('mongoose');

const supplierSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'กรุณาระบุชื่อคู่ค้า / ผู้จำหน่าย'],
      trim: true,
    },
    taxId: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      required: [true, 'กรุณาระบุเบอร์โทรศัพท์คู่ค้า'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      enum: ['BIKE_DEALER', 'PARTS', 'USED_SELLER'],
      required: [true, 'กรุณาระบุประเภทคู่ค้า'],
    },
    contactPerson: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'suppliers' }
);

supplierSchema.index({ category: 1, name: 1 });

module.exports = mongoose.model('Supplier', supplierSchema);
