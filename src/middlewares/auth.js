const jwt = require('jsonwebtoken');
const User = require('../models/User');

const COOKIE_NAME = 'bw_motor_token';

function signToken(user) {
  const secret = process.env.JWT_SECRET || 'bw_motor_dev_fallback_secret_change_me';
  const expiresIn = process.env.JWT_EXPIRES_IN || '12h';
  return jwt.sign(
    {
      id: String(user._id),
      username: user.username,
      role: user.role,
    },
    secret,
    { expiresIn }
  );
}

function getCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/',
  };
}

function getClearCookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  };
}

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
      });
    }

    const secret = process.env.JWT_SECRET || 'bw_motor_dev_fallback_secret_change_me';
    const decoded = jwt.verify(token, secret);

    const user = await User.findById(decoded.id).select('_id username fullName role isActive');
    if (!user || !user.isActive) {
      res.clearCookie(COOKIE_NAME, getClearCookieOptions());
      return res.status(401).json({
        success: false,
        message: 'บัญชีผู้ใช้ถูกระงับหรือไม่พบในระบบ กรุณาเข้าสู่ระบบใหม่',
      });
    }

    req.user = user;
    next();
  } catch (err) {
    res.clearCookie(COOKIE_NAME, getClearCookieOptions());
    return res.status(401).json({
      success: false,
      message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
    });
  }
}

module.exports = { COOKIE_NAME, signToken, getCookieOptions, getClearCookieOptions, requireAuth };
