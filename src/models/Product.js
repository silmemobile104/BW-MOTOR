const mongoose = require('mongoose');
const { PRODUCT_CATEGORIES } = require('../config/constants');

const productSchema = new mongoose.Schema(
  {
    sku: {
      type: String,
      required: [true, 'กรุณาระบุรหัสสินค้า (SKU)'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    partNumber: {
      type: String,
      trim: true,
      default: '',
    },
    name: {
      type: String,
      required: [true, 'กรุณาระบุชื่อสินค้า/อะไหล่'],
      trim: true,
    },
    category: {
      type: String,
      enum: PRODUCT_CATEGORIES,
      required: [true, 'กรุณาระบุหมวดหมู่สินค้า'],
    },
    compatibleModels: {
      type: [String],
      default: [],
    },
    avgCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    sellingPrice: {
      type: Number,
      required: [true, 'กรุณาระบุราคาขาย'],
      min: 0,
    },
    reorderPoint: {
      type: Number,
      default: 5,
      min: 0,
    },
    sellableQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    claimQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    damagedQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    unit: {
      type: String,
      default: 'ชิ้น',
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'products' }
);

productSchema.index({ category: 1, name: 1 });
productSchema.index({ sellableQty: 1, reorderPoint: 1 });

module.exports = mongoose.model('Product', productSchema);
