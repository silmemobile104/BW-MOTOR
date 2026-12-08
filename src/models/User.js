const mongoose = require('mongoose');
const { ROLE_LIST } = require('../config/constants');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, 'กรุณาระบุชื่อผู้ใช้'],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 40,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    fullName: {
      type: String,
      required: [true, 'กรุณาระบุชื่อ-นามสกุล'],
      trim: true,
    },
    role: {
      type: String,
      enum: ROLE_LIST,
      required: [true, 'กรุณาระบุสิทธิ์ฝ่าย'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, collection: 'users' }
);

userSchema.index({ role: 1, isActive: 1 });

module.exports = mongoose.model('User', userSchema);
