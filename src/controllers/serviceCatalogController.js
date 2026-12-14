const ServiceCatalog = require('../models/ServiceCatalog');
const { DEFAULT_SERVICE_CATALOG } = require('../config/constants');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function ensureDefaultServiceCatalog() {
  const count = await ServiceCatalog.countDocuments();
  if (count > 0) return;
  for (const item of DEFAULT_SERVICE_CATALOG) {
    await ServiceCatalog.updateOne(
      { code: item.code },
      { $setOnInsert: item },
      { upsert: true }
    );
  }
}

async function listServiceCatalog(req, res, next) {
  try {
    await ensureDefaultServiceCatalog();
    const { category, search, activeOnly } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (activeOnly === 'true') filter.isActive = true;
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [{ code: rx }, { name: rx }, { description: rx }];
    }

    const items = await ServiceCatalog.find(filter)
      .sort({ isActive: -1, category: 1, code: 1 })
      .lean();

    res.json({ success: true, data: items, total: items.length });
  } catch (err) {
    next(err);
  }
}

async function createServiceCatalogItem(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบริหาร ฝ่ายบัญชี หรือฝ่ายจัดซื้อเท่านั้นที่สามารถเพิ่มรายการค่าบริการมาตรฐานได้');
    }
    const {
      code = '',
      name = '',
      category = 'MAINTENANCE',
      standardPrice = 0,
      estimatedMinutes = 30,
      description = '',
      isActive = true,
    } = req.body;

    const cleanCode = String(code).trim().toUpperCase();
    const cleanName = String(name).trim();
    if (!cleanCode || !cleanName) {
      throw createError(400, 'กรุณาระบุรหัสบริการและชื่อรายการบริการ');
    }

    const dup = await ServiceCatalog.findOne({ code: cleanCode }).select('_id').lean();
    if (dup) {
      throw createError(409, `รหัสบริการ "${cleanCode}" มีอยู่ในระบบแล้ว`);
    }

    const item = await ServiceCatalog.create({
      code: cleanCode,
      name: cleanName,
      category,
      standardPrice: Math.max(0, Number(standardPrice || 0)),
      estimatedMinutes: Math.max(0, Number(estimatedMinutes || 0)),
      description: String(description || '').trim(),
      isActive: Boolean(isActive),
    });

    await logAudit({
      user: req.user,
      action: 'CREATE_SERVICE_CATALOG',
      entity: 'ServiceCatalog',
      entityId: item._id,
      docNo: item.code,
      after: { code: item.code, name: item.name, standardPrice: item.standardPrice },
    });

    res.status(201).json({
      success: true,
      message: `เพิ่มรายการค่าบริการ "${item.name}" เรียบร้อยแล้ว`,
      data: item,
    });
  } catch (err) {
    next(err);
  }
}

async function updateServiceCatalogItem(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบริหาร ฝ่ายบัญชี หรือฝ่ายจัดซื้อเท่านั้นที่สามารถแก้ไขรายการค่าบริการมาตรฐานได้');
    }
    const item = await ServiceCatalog.findById(req.params.id);
    if (!item) throw createError(404, 'ไม่พบรายการค่าบริการมาตรฐาน');

    const before = { name: item.name, standardPrice: item.standardPrice, isActive: item.isActive };
    const { code, name, category, standardPrice, estimatedMinutes, description, isActive } = req.body;

    if (code !== undefined && String(code).trim()) {
      const nextCode = String(code).trim().toUpperCase();
      if (nextCode !== item.code) {
        const dup = await ServiceCatalog.findOne({ code: nextCode, _id: { $ne: item._id } }).lean();
        if (dup) throw createError(409, `รหัสบริการ "${nextCode}" ซ้ำกับรายการอื่นในระบบ`);
        item.code = nextCode;
      }
    }
    if (name !== undefined) item.name = String(name).trim();
    if (category !== undefined) item.category = category;
    if (standardPrice !== undefined) item.standardPrice = Math.max(0, Number(standardPrice || 0));
    if (estimatedMinutes !== undefined) item.estimatedMinutes = Math.max(0, Number(estimatedMinutes || 0));
    if (description !== undefined) item.description = String(description || '').trim();
    if (isActive !== undefined) item.isActive = Boolean(isActive);

    await item.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE_SERVICE_CATALOG',
      entity: 'ServiceCatalog',
      entityId: item._id,
      docNo: item.code,
      before,
      after: { name: item.name, standardPrice: item.standardPrice, isActive: item.isActive },
    });

    res.json({
      success: true,
      message: `อัปเดตรายการค่าบริการ "${item.name}" เรียบร้อยแล้ว`,
      data: item,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  ensureDefaultServiceCatalog,
  listServiceCatalog,
  createServiceCatalogItem,
  updateServiceCatalogItem,
};
