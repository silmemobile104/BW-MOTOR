const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const { sanitizeForRole, isCostRestricted } = require('../utils/sanitize');
const { generateDocNo } = require('../utils/counter');
const { postStockAuditAdjust } = require('../services/ledgerService');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

const BUCKET_FIELD = {
  SELLABLE: 'sellableQty',
  CLAIM: 'claimQty',
  DAMAGED: 'damagedQty',
};

async function listProducts(req, res, next) {
  try {
    const { category, lowStock, stockStatus, search, page = 1, limit = 50 } = req.query;
    const filter = { isActive: true };
    if (category) filter.category = category;
    if (stockStatus === 'IN_STOCK') {
      filter.sellableQty = { $gt: 0 };
    } else if (stockStatus === 'OUT_OF_STOCK') {
      filter.sellableQty = { $lte: 0 };
    }
    if (lowStock === 'true') {
      filter.$expr = { $lte: ['$sellableQty', '$reorderPoint'] };
    }
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [{ sku: rx }, { partNumber: rx }, { name: rx }, { compatibleModels: rx }];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Product.find(filter).sort({ category: 1, name: 1 }).skip(skip).limit(Number(limit)).lean(),
      Product.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (err) {
    next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const body = { ...req.body };
    if (typeof body.compatibleModels === 'string') {
      body.compatibleModels = body.compatibleModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
    }
    if (isCostRestricted(req.user.role)) {
      body.avgCost = 0;
    }
    if (req.user.role !== 'MANAGEMENT') {
      // Non-management roles must increase stock via PO Receive or approved Stock Audit Adjustment
      body.sellableQty = 0;
      body.claimQty = 0;
      body.damagedQty = 0;
    }
    const product = await Product.create(body);

    await logAudit({
      user: req.user,
      action: 'CREATE_PRODUCT',
      entity: 'Product',
      entityId: product._id,
      docNo: product.sku,
      after: { sku: product.sku, name: product.name, category: product.category },
    });

    res.status(201).json({
      success: true,
      message: 'เพิ่มรายการสินค้า/อะไหล่เรียบร้อยแล้ว',
      data: sanitizeForRole(product.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) throw createError(404, 'ไม่พบสินค้าในคลัง');

    const body = { ...req.body };
    if (typeof body.compatibleModels === 'string') {
      body.compatibleModels = body.compatibleModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
    }

    // Prevent direct unauthorized overwrite of stock buckets or cost
    delete body.sellableQty;
    delete body.claimQty;
    delete body.damagedQty;
    if (isCostRestricted(req.user.role)) {
      delete body.avgCost;
    }

    Object.assign(product, body);
    await product.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE_PRODUCT',
      entity: 'Product',
      entityId: product._id,
      docNo: product.sku,
      after: { name: product.name, sellingPrice: product.sellingPrice, reorderPoint: product.reorderPoint },
    });

    res.json({
      success: true,
      message: 'อัปเดตข้อมูลสินค้าเรียบร้อยแล้ว',
      data: sanitizeForRole(product.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function moveStockBucket(req, res, next) {
  try {
    const { fromBucket, toBucket, qty, note } = req.body;
    const moveQty = Number(qty);
    if (!BUCKET_FIELD[fromBucket] || !BUCKET_FIELD[toBucket] || fromBucket === toBucket) {
      throw createError(400, 'กรุณาเลือกคลังต้นทางและคลังปลายทางให้ถูกต้องและไม่ซ้ำกัน');
    }
    if (!moveQty || moveQty <= 0) {
      throw createError(400, 'กรุณาระบุจำนวนที่ต้องการโอนย้ายมากกว่า 0');
    }

    const product = await Product.findById(req.params.id);
    if (!product) throw createError(404, 'ไม่พบสินค้าในคลัง');

    const fromField = BUCKET_FIELD[fromBucket];
    const toField = BUCKET_FIELD[toBucket];

    if (product[fromField] < moveQty) {
      throw createError(400, `ยอดคงเหลือในคลังต้นทางไม่เพียงพอ (คงเหลือ ${product[fromField]} ${product.unit})`);
    }

    product[fromField] -= moveQty;
    product[toField] += moveQty;
    await product.save();

    const movement = await StockMovement.create({
      docNo: await generateDocNo('AUD'),
      productId: product._id,
      type: 'CLAIM_MOVE',
      bucket: fromBucket,
      targetBucket: toBucket,
      qtyChange: moveQty,
      unitCost: product.avgCost,
      refDocType: 'BUCKET_TRANSFER',
      performedBy: req.user._id,
      note: note || `โอนย้ายคลัง ${fromBucket} -> ${toBucket}`,
      approvalStatus: 'APPROVED',
    });

    await logAudit({
      user: req.user,
      action: 'STOCK_BUCKET_MOVE',
      entity: 'Product',
      entityId: product._id,
      docNo: product.sku,
      after: { fromBucket, toBucket, qty: moveQty, sellableQty: product.sellableQty, claimQty: product.claimQty, damagedQty: product.damagedQty },
    });

    res.json({
      success: true,
      message: `โอนย้ายสต็อก ${moveQty} ${product.unit} เรียบร้อยแล้ว`,
      data: sanitizeForRole({ product: product.toObject(), movement: movement.toObject() }, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function requestStockAuditAdjust(req, res, next) {
  try {
    const { bucket = 'SELLABLE', qtyChange, note, autoApprove = false } = req.body;
    const change = Number(qtyChange);
    if (!BUCKET_FIELD[bucket]) {
      throw createError(400, 'กรุณาเลือกประเภทคลังสินค้าให้ถูกต้อง');
    }
    if (!change || change === 0) {
      throw createError(400, 'กรุณาระบุจำนวนที่ต้องการปรับเพิ่ม (+) หรือปรับลด (-)');
    }
    if (!note || !String(note).trim()) {
      throw createError(400, 'กรุณาระบุเหตุผลการขอปรับยอดสต็อก');
    }

    const product = await Product.findById(req.params.id);
    if (!product) throw createError(404, 'ไม่พบสินค้าในคลัง');

    const field = BUCKET_FIELD[bucket];
    if (product[field] + change < 0) {
      throw createError(400, `ไม่สามารถปรับยอดให้ติดลบได้ (คงเหลือปัจจุบัน ${product[field]} ${product.unit})`);
    }

    const canAutoApprove = req.user.role === 'MANAGEMENT' && Boolean(autoApprove);
    const docNo = await generateDocNo('AUD');

    const movement = await StockMovement.create({
      docNo,
      productId: product._id,
      type: 'AUDIT_ADJUST',
      bucket,
      qtyChange: change,
      unitCost: product.avgCost,
      refDocType: 'STOCK_AUDIT',
      performedBy: req.user._id,
      note: String(note).trim(),
      approvalStatus: canAutoApprove ? 'APPROVED' : 'PENDING',
      ...(canAutoApprove ? { approvedBy: req.user._id, approvedAt: new Date() } : {}),
    });

    if (canAutoApprove) {
      product[field] += change;
      await product.save();
      await postStockAuditAdjust({ movement, product, user: req.user });
    }

    await logAudit({
      user: req.user,
      action: canAutoApprove ? 'STOCK_AUDIT_ADJUST_APPLIED' : 'STOCK_AUDIT_ADJUST_REQUESTED',
      entity: 'StockMovement',
      entityId: movement._id,
      docNo,
      after: { sku: product.sku, bucket, qtyChange: change, approvalStatus: movement.approvalStatus },
      note: movement.note,
    });

    res.status(201).json({
      success: true,
      message: canAutoApprove
        ? 'ปรับยอดสต็อกเรียบร้อยแล้ว'
        : 'ส่งคำขอปรับยอดสต็อกเข้าศูนย์อนุมัติ (ฝ่ายบริหาร) เรียบร้อยแล้ว',
      data: sanitizeForRole(movement.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function listStockMovements(req, res, next) {
  try {
    const { productId, type, approvalStatus, limit = 60 } = req.query;
    const filter = {};
    if (productId) filter.productId = productId;
    if (type) filter.type = type;
    if (approvalStatus) filter.approvalStatus = approvalStatus;

    const items = await StockMovement.find(filter)
      .populate('productId', 'sku name unit category')
      .populate('performedBy', 'fullName role')
      .populate('approvedBy', 'fullName')
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listProducts,
  createProduct,
  updateProduct,
  moveStockBucket,
  requestStockAuditAdjust,
  listStockMovements,
};
