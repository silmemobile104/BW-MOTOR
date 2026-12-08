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
      minlength: [3, 'ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร'],
      maxlength: [40, 'ชื่อผู้ใช้ต้องไม่เกิน 40 ตัวอักษร'],
      match: [/^[a-z0-9._-]+$/, 'ชื่อผู้ใช้ใช้ได้เฉพาะภาษาอังกฤษพิมพ์เล็ก ตัวเลข และ . _ - เท่านั้น'],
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
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true, collection: 'users' }
);

userSchema.index({ role: 1, isActive: 1 });

module.exports = mongoose.model('User', userSchema);
