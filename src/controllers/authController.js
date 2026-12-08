const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Setting = require('../models/Setting');
const {
  COOKIE_NAME,
  signToken,
  getCookieOptions,
  getClearCookieOptions,
} = require('../middlewares/auth');
const { DEFAULT_SHOP_PROFILE, ROLE_LABELS_TH } = require('../config/constants');
const { getDriveStatus } = require('../services/driveService');
const { getAllowedMenusForRole } = require('../services/permissionService');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function login(req, res, next) {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      throw createError(400, 'กรุณาระบุชื่อผู้ใช้และรหัสผ่าน');
    }

    const user = await User.findOne({ username: String(username).trim().toLowerCase() }).select(
      '+passwordHash'
    );
    if (!user) {
      throw createError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    if (!user.isActive) {
      throw createError(403, 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน กรุณาติดต่อฝ่ายบริหาร');
    }

    const isMatch = await bcrypt.compare(String(password), user.passwordHash);
    if (!isMatch) {
      throw createError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }

    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

    const token = signToken(user);
    res.cookie(COOKIE_NAME, token, getCookieOptions());

    await logAudit({
      user,
      action: 'LOGIN',
      entity: 'User',
      entityId: user._id,
      note: `เข้าสู่ระบบสำเร็จ (${ROLE_LABELS_TH[user.role]})`,
    });

    const [shopProfile, allowedMenus] = await Promise.all([
      Setting.findOne({ key: 'SHOP_PROFILE' }).lean().then((s) => s || DEFAULT_SHOP_PROFILE),
      getAllowedMenusForRole(user.role),
    ]);

    return res.json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ',
      data: {
        user: {
          _id: user._id,
          username: user.username,
          fullName: user.fullName,
          role: user.role,
          roleLabel: ROLE_LABELS_TH[user.role],
        },
        allowedMenus,
        shopProfile,
        driveStatus: getDriveStatus(),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    if (req.user) {
      await logAudit({
        user: req.user,
        action: 'LOGOUT',
        entity: 'User',
        entityId: req.user._id,
        note: 'ออกจากระบบ',
      });
    }
    res.clearCookie(COOKIE_NAME, getClearCookieOptions());
    return res.json({ success: true, message: 'ออกจากระบบเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
}

async function me(req, res, next) {
  try {
    const [shopProfile, allowedMenus] = await Promise.all([
      Setting.findOne({ key: 'SHOP_PROFILE' }).lean().then((s) => s || DEFAULT_SHOP_PROFILE),
      getAllowedMenusForRole(req.user.role),
    ]);
    return res.json({
      success: true,
      data: {
        user: {
          _id: req.user._id,
          username: req.user.username,
          fullName: req.user.fullName,
          role: req.user.role,
          roleLabel: ROLE_LABELS_TH[req.user.role],
        },
        allowedMenus,
        shopProfile,
        driveStatus: getDriveStatus(),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || String(newPassword).length < 6) {
      throw createError(400, 'กรุณาระบุรหัสผ่านเดิมและรหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร');
    }

    const user = await User.findById(req.user._id).select('+passwordHash');
    const isMatch = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!isMatch) {
      throw createError(400, 'รหัสผ่านเดิมไม่ถูกต้อง');
    }

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    await user.save();

    await logAudit({
      user: req.user,
      action: 'CHANGE_PASSWORD',
      entity: 'User',
      entityId: req.user._id,
      note: 'เปลี่ยนรหัสผ่านบัญชีตนเอง',
    });

    return res.json({ success: true, message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว' });
  } catch (err) {
    next(err);
  }
}

module.exports = { login, logout, me, changePassword };
