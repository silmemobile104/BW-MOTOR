const PartRequisition = require('../models/PartRequisition');
const ServiceJob = require('../models/ServiceJob');
const VehiclePrep = require('../models/VehiclePrep');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const User = require('../models/User');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole } = require('../utils/sanitize');
const { recalculateVehicleCost } = require('../services/costingService');
const { postPartRequisitionIssue } = require('../services/ledgerService');
const { round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function listRequisitions(req, res, next) {
  try {
    const { status, refType, serviceJobId, vehiclePrepId, search, page = 1, limit = 40 } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (refType) filter.refType = refType;
    if (serviceJobId) filter.serviceJobId = serviceJobId;
    if (vehiclePrepId) filter.vehiclePrepId = vehiclePrepId;

    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      const matchedUsers = await User.find({ fullName: rx }).select('_id').lean();
      filter.$or = [
        { reqNo: rx },
        { refDocNo: rx },
        { vehicleLabel: rx },
        { purpose: rx },
        { 'items.name': rx },
        { 'items.sku': rx },
        ...(matchedUsers.length ? [{ requestedBy: { $in: matchedUsers.map((u) => u._id) } }] : []),
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total, statusAgg] = await Promise.all([
      PartRequisition.find(filter)
        .populate('serviceJobId', 'jobNo status vehicleInfo')
        .populate('vehiclePrepId', 'docNo prepType qcStatus')
        .populate('requestedBy', 'fullName role')
        .populate('issuedBy', 'fullName role')
        .populate('rejectedBy', 'fullName role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      PartRequisition.countDocuments(filter),
      PartRequisition.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);

    const countsByStatus = {};
    let totalAll = 0;
    for (const row of statusAgg) {
      countsByStatus[row._id] = row.count;
      totalAll += row.count;
    }

    const summary = {
      total: totalAll,
      pending: countsByStatus.PENDING || 0,
      issued: countsByStatus.ISSUED || 0,
      rejected: countsByStatus.REJECTED || 0,
      cancelled: countsByStatus.CANCELLED || 0,
    };

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
      summary,
    });
  } catch (err) {
    next(err);
  }
}

async function getRequisition(req, res, next) {
  try {
    const doc = await PartRequisition.findById(req.params.id)
      .populate({
        path: 'serviceJobId',
        populate: [
          { path: 'customerId', select: 'fullName phone' },
          { path: 'assignedMechanicId', select: 'fullName' },
        ],
      })
      .populate({
        path: 'vehiclePrepId',
        populate: { path: 'vehicleId', select: 'brand modelSnapshot color vin licensePlate' },
      })
      .populate('items.productId', 'sku name unit sellableQty sellingPrice')
      .populate('requestedBy', 'fullName role')
      .populate('issuedBy', 'fullName role')
      .populate('rejectedBy', 'fullName role')
      .lean();
    if (!doc) throw createError(404, 'ไม่พบใบเบิกอะไหล่');

    res.json({
      success: true,
      data: sanitizeForRole(doc, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function createRequisition(req, res, next) {
  try {
    const {
      refType = 'SERVICE_JOB',
      serviceJobId = null,
      vehiclePrepId = null,
      purpose = '',
      note = '',
      items = [],
    } = req.body;

    if (!['SERVICE_JOB', 'VEHICLE_PREP', 'GENERAL'].includes(refType)) {
      throw createError(400, 'ประเภทเอกสารอ้างอิงของใบเบิกอะไหล่ไม่ถูกต้อง');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw createError(400, 'กรุณาเพิ่มรายการอะไหล่/ชุดแต่งอย่างน้อย 1 รายการในใบเบิก');
    }

    let refDocNo = '';
    let vehicleLabel = '';
    let job = null;
    let prep = null;

    if (refType === 'SERVICE_JOB') {
      if (!serviceJobId) {
        throw createError(400, 'กรุณาเลือกใบงานช่างที่ต้องการเบิกอะไหล่');
      }
      job = await ServiceJob.findById(serviceJobId);
      if (!job) throw createError(404, 'ไม่พบใบงานช่างที่อ้างอิง');
      if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
        throw createError(400, 'ไม่สามารถออกใบเบิกอะไหล่ให้ใบงานที่ปิดงานหรือยกเลิกแล้วได้');
      }
      if (job.status === 'QC_PASSED') {
        throw createError(400, 'ใบงานนี้ผ่าน QC แล้ว หากต้องการเบิกอะไหล่เพิ่มกรุณาเปลี่ยนสถานะกลับเป็นกำลังดำเนินการก่อน');
      }
      refDocNo = job.jobNo;
      const vi = job.vehicleInfo || {};
      vehicleLabel = `${vi.brand || ''} ${vi.model || ''} ${vi.licensePlate ? `(${vi.licensePlate})` : ''}`.trim();
    } else if (refType === 'VEHICLE_PREP') {
      if (!vehiclePrepId) {
        throw createError(400, 'กรุณาเลือกใบเตรียมรถ (ใบที่ 2) ที่ต้องการเบิกอะไหล่');
      }
      prep = await VehiclePrep.findById(vehiclePrepId).populate(
        'vehicleId',
        'brand modelSnapshot color licensePlate vin'
      );
      if (!prep) throw createError(404, 'ไม่พบใบเตรียมรถ (ใบที่ 2) ที่อ้างอิง');
      if (prep.qcStatus === 'QC_PASSED') {
        throw createError(400, 'ใบเตรียมรถ (ใบที่ 2) นี้ผ่าน QC แล้ว ไม่สามารถออกใบเบิกอะไหล่เพิ่มได้');
      }
      refDocNo = prep.docNo;
      const v = prep.vehicleId || {};
      vehicleLabel = `${v.brand || ''} ${v.modelSnapshot?.modelName || ''} ${v.licensePlate ? `(${v.licensePlate})` : v.vin ? `(${v.vin})` : ''}`.trim();
    }

    // Merge duplicate productIds first so stock validation checks the true total per product
    const mergedRaw = new Map();
    for (const raw of items) {
      const pid = String(raw?.productId || '').trim();
      const qty = Math.max(0, Number(raw?.qty || 0));
      if (!pid || qty <= 0) {
        throw createError(400, 'กรุณาระบุสินค้าและจำนวนเบิกมากกว่า 0 ทุกรายการ');
      }
      const noteText = String(raw?.note || '').trim();
      if (mergedRaw.has(pid)) {
        const prev = mergedRaw.get(pid);
        prev.qty += qty;
        if (noteText) prev.note = [prev.note, noteText].filter(Boolean).join('; ');
      } else {
        mergedRaw.set(pid, { productId: pid, qty, note: noteText });
      }
    }

    // Validate & snapshot products (must exist and have sellable stock >= total requested qty)
    const builtItems = [];
    for (const raw of mergedRaw.values()) {
      const prod = await Product.findById(raw.productId).lean();
      if (!prod || !prod.isActive) {
        throw createError(404, 'ไม่พบสินค้า/อะไหล่บางรายการในคลัง');
      }
      if (Number(prod.sellableQty || 0) < raw.qty) {
        throw createError(
          400,
          `สินค้า "${prod.name}" มีสต็อกพร้อมขายไม่เพียงพอ (ขอเบิกรวม ${raw.qty}, คงเหลือ ${prod.sellableQty} ${prod.unit || 'ชิ้น'})`
        );
      }
      const unitPrice = Number(prod.sellingPrice || 0);
      builtItems.push({
        productId: prod._id,
        sku: prod.sku || '',
        name: prod.name,
        unit: prod.unit || 'ชิ้น',
        qty: raw.qty,
        unitPrice,
        unitCost: Number(prod.avgCost || 0),
        totalPrice: round2(unitPrice * raw.qty),
        note: raw.note,
      });
    }

    const reqNo = await generateDocNo('REQ');
    const doc = await PartRequisition.create({
      reqNo,
      refType,
      serviceJobId: job?._id || null,
      vehiclePrepId: prep?._id || null,
      refDocNo,
      vehicleLabel,
      items: builtItems,
      purpose: String(purpose || '').trim() || (refDocNo ? `เบิกอะไหล่สำหรับ ${refDocNo}` : 'เบิกอะไหล่ใช้งานแผนกช่าง'),
      status: 'PENDING',
      requestedBy: req.user._id,
      requestedAt: new Date(),
      note: String(note || '').trim(),
    });

    // If linked to an OPEN service job, set status to WAIT_PARTS until Inventory issues parts
    if (job && job.status === 'OPEN') {
      job.status = 'WAIT_PARTS';
      await job.save();
    }

    await logAudit({
      user: req.user,
      action: 'CREATE_PART_REQUISITION',
      entity: 'PartRequisition',
      entityId: doc._id,
      docNo: doc.reqNo,
      note: `ออกใบเบิกอะไหล่ ${doc.reqNo}${refDocNo ? ` อ้างอิง ${refDocNo}` : ''} (${builtItems.length} รายการ)`,
      after: {
        reqNo: doc.reqNo,
        refType,
        refDocNo,
        itemCount: builtItems.length,
        status: doc.status,
      },
    });

    res.status(201).json({
      success: true,
      message: `ออกใบเบิกอะไหล่เลขที่ ${doc.reqNo} เรียบร้อยแล้ว (รอฝ่ายสต็อกอนุมัติจ่าย)`,
      data: sanitizeForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * ฝ่ายสต็อก (INVENTORY) หรือฝ่ายบริหาร (MANAGEMENT) กดอนุมัติจ่ายอะไหล่ตามใบเบิก
 * - ตัดสต็อกจริงจาก Product.sellableQty
 * - บันทึก StockMovement
 * - โอนรายการอะไหล่เข้า ServiceJob.issuedParts หรือ VehiclePrep.issuedParts (+ recalculateVehicleCost) อัตโนมัติ
 */
async function issueRequisition(req, res, next) {
  try {
    if (!['MANAGEMENT', 'INVENTORY'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายสต็อกหรือฝ่ายบริหารเท่านั้นที่สามารถอนุมัติจ่ายอะไหล่และตัดสต็อกได้');
    }

    const doc = await PartRequisition.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบใบเบิกอะไหล่');
    if (doc.status !== 'PENDING') {
      throw createError(400, `ใบเบิกอะไหล่ ${doc.reqNo} ไม่อยู่ในสถานะรอจ่ายแล้ว (สถานะปัจจุบัน: ${doc.status})`);
    }

    let job = null;
    let prep = null;
    if (doc.refType === 'SERVICE_JOB' && doc.serviceJobId) {
      job = await ServiceJob.findById(doc.serviceJobId);
      if (!job) throw createError(404, 'ไม่พบใบงานช่างที่อ้างอิง');
      if (['COMPLETED', 'CANCELLED', 'QC_PASSED'].includes(job.status)) {
        throw createError(400, 'ไม่สามารถจ่ายอะไหล่เข้าใบงานที่ผ่าน QC ปิดงาน หรือยกเลิกแล้วได้');
      }
    } else if (doc.refType === 'VEHICLE_PREP' && doc.vehiclePrepId) {
      prep = await VehiclePrep.findById(doc.vehiclePrepId);
      if (!prep) throw createError(404, 'ไม่พบใบเตรียมรถที่อ้างอิง');
      if (prep.qcStatus === 'QC_PASSED') {
        throw createError(400, 'ไม่สามารถจ่ายอะไหล่เข้าใบเตรียมรถที่ผ่าน QC แล้วได้');
      }
    }

    // 1. Pre-check AGGREGATED stock availability per unique productId before mutating anything
    const productCache = new Map();
    const requiredByProd = new Map();
    for (const item of doc.items) {
      const pid = String(item.productId);
      let prod = productCache.get(pid);
      if (!prod) {
        prod = await Product.findById(item.productId);
        if (!prod) {
          throw createError(404, `ไม่พบสินค้า "${item.name}" (${item.sku}) ในฐานข้อมูลคลัง`);
        }
        productCache.set(pid, prod);
      }
      const nextReq = (requiredByProd.get(pid) || 0) + Number(item.qty || 0);
      requiredByProd.set(pid, nextReq);
    }

    for (const [pid, totalReqQty] of requiredByProd.entries()) {
      const prod = productCache.get(pid);
      if (Number(prod.sellableQty || 0) < totalReqQty) {
        throw createError(
          400,
          `สต็อกพร้อมขายของ "${prod.name}" ไม่เพียงพอ (ขอเบิกรวม ${totalReqQty}, คงเหลือ ${prod.sellableQty} ${prod.unit || 'ชิ้น'})`
        );
      }
    }

    // 2. Deduct stock safely using cached product instances, record movements, and attach to linked job/prep
    const now = new Date();
    const productDocs = doc.items.map((item) => ({ item, prod: productCache.get(String(item.productId)) }));
    for (const { item, prod } of productDocs) {
      const issueQty = Number(item.qty);
      const unitCost = Number(prod.avgCost || 0);
      const unitPrice = Number(item.unitPrice || prod.sellingPrice || 0);

      prod.sellableQty -= issueQty;

      item.unitCost = unitCost;
      item.unitPrice = unitPrice;
      item.totalPrice = round2(unitPrice * issueQty);

      if (job) {
        job.issuedParts.push({
          productId: prod._id,
          sku: prod.sku,
          name: prod.name,
          qty: issueQty,
          unitPrice,
          unitCost,
          totalPrice: round2(unitPrice * issueQty),
          issuedBy: req.user._id,
          issuedAt: now,
          requisitionId: doc._id,
          requisitionNo: doc.reqNo,
        });
      } else if (prep) {
        prep.issuedParts.push({
          productId: prod._id,
          sku: prod.sku,
          name: prod.name,
          qty: issueQty,
          unitCost,
          totalCost: round2(unitCost * issueQty),
          issuedBy: req.user._id,
          issuedAt: now,
        });
      }

      await StockMovement.create({
        docNo: doc.reqNo,
        productId: prod._id,
        type: prep ? 'VEHICLE_PREP_OUT' : 'SERVICE_JOB_OUT',
        bucket: 'SELLABLE',
        qtyChange: -issueQty,
        unitCost,
        refDocType: job ? 'ServiceJob' : prep ? 'VehiclePrep' : 'PartRequisition',
        refDocId: job ? job._id : prep ? prep._id : doc._id,
        refDocNo: doc.refDocNo || doc.reqNo,
        performedBy: req.user._id,
        note: `จ่ายอะไหล่ตามใบเบิก ${doc.reqNo}${doc.refDocNo ? ` (${doc.refDocNo})` : ''}`,
        approvalStatus: 'APPROVED',
      });
    }

    for (const prod of productCache.values()) {
      await prod.save();
    }

    doc.status = 'ISSUED';
    doc.issuedBy = req.user._id;
    doc.issuedAt = now;
    if (req.body?.note) {
      doc.note = [doc.note, String(req.body.note).trim()].filter(Boolean).join(' | ');
    }
    await doc.save();

    if (job) {
      const otherPending = await PartRequisition.countDocuments({
        serviceJobId: job._id,
        status: 'PENDING',
        _id: { $ne: doc._id },
      });
      if (otherPending === 0 && ['OPEN', 'WAIT_PARTS'].includes(job.status)) {
        job.status = 'IN_PROGRESS';
      }
      await job.save();
    } else if (prep) {
      await prep.save();
      await recalculateVehicleCost(prep.vehicleId);
    }

    // Single point of double-entry posting for parts issued via PartRequisition (1302 -> 1301/5102/5305)
    await postPartRequisitionIssue({ requisition: doc, prep, job, user: req.user });

    await logAudit({
      user: req.user,
      action: 'ISSUE_PART_REQUISITION',
      entity: 'PartRequisition',
      entityId: doc._id,
      docNo: doc.reqNo,
      note: `อนุมัติจ่ายอะไหล่ตามใบเบิก ${doc.reqNo} จำนวน ${doc.items.length} รายการ`,
      after: {
        reqNo: doc.reqNo,
        status: doc.status,
        refDocNo: doc.refDocNo,
        itemCount: doc.items.length,
      },
    });

    res.json({
      success: true,
      message: `อนุมัติจ่ายอะไหล่และตัดสต็อกตามใบเบิก ${doc.reqNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function rejectRequisition(req, res, next) {
  try {
    if (!['MANAGEMENT', 'INVENTORY'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายสต็อกหรือฝ่ายบริหารเท่านั้นที่สามารถปฏิเสธใบเบิกอะไหล่ได้');
    }
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      throw createError(400, 'กรุณาระบุเหตุผลในการปฏิเสธใบเบิกอะไหล่');
    }

    const doc = await PartRequisition.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบใบเบิกอะไหล่');
    if (doc.status !== 'PENDING') {
      throw createError(400, 'สามารถปฏิเสธได้เฉพาะใบเบิกที่รอจ่ายเท่านั้น');
    }

    doc.status = 'REJECTED';
    doc.rejectedBy = req.user._id;
    doc.rejectedAt = new Date();
    doc.rejectReason = reason;
    await doc.save();

    // Restore linked ServiceJob status if it was waiting on this requisition and no other PENDING remain
    if (doc.refType === 'SERVICE_JOB' && doc.serviceJobId) {
      const otherPending = await PartRequisition.countDocuments({
        serviceJobId: doc.serviceJobId,
        status: 'PENDING',
        _id: { $ne: doc._id },
      });
      if (otherPending === 0) {
        const job = await ServiceJob.findById(doc.serviceJobId);
        if (job && job.status === 'WAIT_PARTS') {
          job.status = (job.issuedParts || []).length > 0 ? 'IN_PROGRESS' : 'OPEN';
          await job.save();
        }
      }
    }

    await logAudit({
      user: req.user,
      action: 'REJECT_PART_REQUISITION',
      entity: 'PartRequisition',
      entityId: doc._id,
      docNo: doc.reqNo,
      note: reason,
      after: { reqNo: doc.reqNo, status: 'REJECTED', rejectReason: reason },
    });

    res.json({
      success: true,
      message: `ปฏิเสธใบเบิกอะไหล่ ${doc.reqNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function cancelRequisition(req, res, next) {
  try {
    const doc = await PartRequisition.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบใบเบิกอะไหล่');
    if (doc.status !== 'PENDING') {
      throw createError(400, 'สามารถยกเลิกได้เฉพาะใบเบิกที่ยังรอจ่ายเท่านั้น');
    }

    const isOwner = String(doc.requestedBy) === String(req.user._id);
    if (!isOwner && req.user.role !== 'MANAGEMENT') {
      throw createError(403, 'เฉพาะผู้ขอเบิกหรือฝ่ายบริหารเท่านั้นที่สามารถยกเลิกใบเบิกฉบับนี้ได้');
    }

    doc.status = 'CANCELLED';
    doc.rejectReason = String(req.body?.reason || 'ยกเลิกโดยผู้ขอเบิก').trim();
    await doc.save();

    // Restore linked ServiceJob status if it was waiting on this requisition and no other PENDING remain
    if (doc.refType === 'SERVICE_JOB' && doc.serviceJobId) {
      const otherPending = await PartRequisition.countDocuments({
        serviceJobId: doc.serviceJobId,
        status: 'PENDING',
        _id: { $ne: doc._id },
      });
      if (otherPending === 0) {
        const job = await ServiceJob.findById(doc.serviceJobId);
        if (job && job.status === 'WAIT_PARTS') {
          job.status = (job.issuedParts || []).length > 0 ? 'IN_PROGRESS' : 'OPEN';
          await job.save();
        }
      }
    }

    await logAudit({
      user: req.user,
      action: 'CANCEL_PART_REQUISITION',
      entity: 'PartRequisition',
      entityId: doc._id,
      docNo: doc.reqNo,
      note: doc.rejectReason,
      after: { reqNo: doc.reqNo, status: 'CANCELLED' },
    });

    res.json({
      success: true,
      message: `ยกเลิกใบเบิกอะไหล่ ${doc.reqNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listRequisitions,
  getRequisition,
  createRequisition,
  issueRequisition,
  rejectRequisition,
  cancelRequisition,
};
