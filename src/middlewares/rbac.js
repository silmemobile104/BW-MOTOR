const { ROLE_LABELS_TH } = require('../config/constants');
const { hasAnyMenuPermission, MENU_DEFINITIONS } = require('../services/permissionService');

const MENU_LABEL_MAP = Object.fromEntries(MENU_DEFINITIONS.map((m) => [m.id, m.label]));

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      const allowedTh = allowedRoles.map((r) => ROLE_LABELS_TH[r] || r).join(', ');
      return res.status(403).json({
        success: false,
        message: `สิทธิ์การใช้งานไม่เพียงพอ (อนุญาตเฉพาะ: ${allowedTh})`,
      });
    }

    next();
  };
}

/**
 * Dynamic menu-level RBAC middleware backed by RolePermission in MongoDB.
 * Grants access if the user's role currently has permission for ANY of the listed menu IDs.
 */
function authorizeMenus(...requiredMenus) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
        });
      }

      const ok = await hasAnyMenuPermission(req.user.role, requiredMenus);
      if (!ok) {
        const menuLabels = requiredMenus.map((id) => MENU_LABEL_MAP[id] || id).join(' หรือ ');
        return res.status(403).json({
          success: false,
          message: `ตำแหน่งของท่านยังไม่ได้รับสิทธิ์เข้าถึงเมนู "${menuLabels}" (กรุณาติดต่อฝ่ายบริหาร)`,
        });
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { authorizeRoles, authorizeMenus };
