const AuditLog = require('../models/AuditLog');

async function logAudit({
  user,
  action,
  entity,
  entityId = '',
  docNo = '',
  before = null,
  after = null,
  note = '',
}) {
  try {
    if (!user || !user._id) return;
    await AuditLog.create({
      userId: user._id,
      userSnapshot: {
        username: user.username,
        fullName: user.fullName,
        role: user.role,
      },
      action,
      entity,
      entityId: entityId ? String(entityId) : '',
      docNo: docNo || '',
      before,
      after,
      note,
      timestamp: new Date(),
    });
  } catch (err) {
    console.error('[AuditLog] บันทึกประวัติไม่สำเร็จ:', err.message);
  }
}

module.exports = { logAudit };
