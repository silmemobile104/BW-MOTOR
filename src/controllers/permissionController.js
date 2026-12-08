const {
  getPermissionsMatrix,
  savePermissionsMatrix,
  resetPermissionsToDefault,
  getPermissionMetadata,
} = require('../services/permissionService');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function getPermissions(req, res, next) {
  try {
    const matrix = await getPermissionsMatrix({ forceRefresh: true });
    return res.json({
      success: true,
      data: {
        matrix,
        ...getPermissionMetadata(),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function updatePermissions(req, res, next) {
  try {
    const { matrix } = req.body || {};
    if (!matrix || typeof matrix !== 'object') {
      throw createError(400, 'กรุณาส่งข้อมูลตารางสิทธิ์เมนู (matrix)');
    }

    const before = await getPermissionsMatrix({ forceRefresh: true });
    const updated = await savePermissionsMatrix(matrix, req.user._id);

    await logAudit({
      user: req.user,
      action: 'UPDATE_ROLE_PERMISSIONS',
      entity: 'RolePermission',
      before,
      after: updated,
      note: 'ปรับปรุงสิทธิ์การเข้าถึงเมนูของตำแหน่ง/ฝ่ายต่างๆ',
    });

    return res.json({
      success: true,
      message: 'บันทึกสิทธิ์การเข้าถึงเมนูเรียบร้อยแล้ว (มีผลทันทีทั้งหน้าจอและ API)',
      data: {
        matrix: updated,
        allowedMenus: updated[req.user.role] || [],
        ...getPermissionMetadata(),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function resetPermissions(req, res, next) {
  try {
    const before = await getPermissionsMatrix({ forceRefresh: true });
    const resetMatrix = await resetPermissionsToDefault(req.user._id);

    await logAudit({
      user: req.user,
      action: 'RESET_ROLE_PERMISSIONS',
      entity: 'RolePermission',
      before,
      after: resetMatrix,
      note: 'คืนค่าสิทธิ์การเข้าถึงเมนูกลับเป็นค่ามาตรฐานเริ่มต้น',
    });

    return res.json({
      success: true,
      message: 'คืนค่าสิทธิ์เมนูเป็นค่ามาตรฐานเริ่มต้นเรียบร้อยแล้ว',
      data: {
        matrix: resetMatrix,
        allowedMenus: resetMatrix[req.user.role] || [],
        ...getPermissionMetadata(),
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getPermissions,
  updatePermissions,
  resetPermissions,
};
