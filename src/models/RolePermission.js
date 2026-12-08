const mongoose = require('mongoose');
const { ROLE_LIST } = require('../config/constants');

const rolePermissionSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ROLE_LIST,
      required: true,
      unique: true,
    },
    menus: {
      type: [String],
      default: [],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true, collection: 'role_permissions' }
);

module.exports = mongoose.model('RolePermission', rolePermissionSchema);
