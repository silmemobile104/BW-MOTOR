const mongoose = require('mongoose');
const { BRANDS } = require('../config/constants');

const bikeModelSchema = new mongoose.Schema(
  {
    brand: {
      type: String,
      enum: BRANDS,
      required: [true, 'กรุณาระบุยี่ห้อรถ (HONDA หรือ YAMAHA)'],
    },
    modelName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อรุ่นรถ'],
      trim: true,
    },
    subModel: {
      type: String,
      trim: true,
      default: '',
    },
    modelCode: {
      type: String,
      required: [true, 'กรุณาระบุรหัสรุ่นรถ'],
      trim: true,
      uppercase: true,
    },
    cc: {
      type: Number,
      required: [true, 'กรุณาระบุขนาดเครื่องยนต์ (ซีซี)'],
      min: 50,
    },
    colors: {
      type: [String],
      default: [],
    },
    standardPrice: {
      type: Number,
      required: [true, 'กรุณาระบุราคามาตรฐาน'],
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'bike_models' }
);

bikeModelSchema.index({ brand: 1, modelName: 1 });
bikeModelSchema.index({ modelCode: 1 }, { unique: true });

module.exports = mongoose.model('BikeModel', bikeModelSchema);
