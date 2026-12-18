const AuditLog = require('../models/AuditLog');

async function listAuditLogs(req, res, next) {
  try {
    const { entity, action, search, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (entity) filter.entity = entity;
    const esc = (s) => String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (action) filter.action = new RegExp(esc(action), 'i');
    if (search) {
      const rx = new RegExp(esc(search), 'i');
      filter.$or = [
        { docNo: rx },
        { action: rx },
        { note: rx },
        { 'userSnapshot.fullName': rx },
        { 'userSnapshot.username': rx },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ timestamp: -1 }).skip(skip).limit(Number(limit)).lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { listAuditLogs };
