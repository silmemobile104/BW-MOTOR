const mongoose = require('mongoose');
const { SERVICE_CATEGORIES } = require('../config/constants');

const serviceCatalogSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'กรุณาระบุรหัสรายการบริการ'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, 'กรุณาระบุชื่อรายการบริการ'],
      trim: true,
    },
    category: {
      type: String,
      enum: SERVICE_CATEGORIES,
      default: 'MAINTENANCE',
    },
    standardPrice: {
      type: Number,
      required: [true, 'กรุณาระบุราคาค่าบริการมาตรฐาน'],
      min: 0,
    },
    estimatedMinutes: {
      type: Number,
      default: 30,
      min: 0,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'service_catalog' }
);

serviceCatalogSchema.index({ category: 1, isActive: 1, name: 1 });

module.exports = mongoose.model('ServiceCatalog', serviceCatalogSchema);
