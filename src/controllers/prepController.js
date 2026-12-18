const VehiclePrep = require('../models/VehiclePrep');
const PartRequisition = require('../models/PartRequisition');
const Vehicle = require('../models/Vehicle');
const Product = require('../models/Product');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const SalesDeal = require('../models/SalesDeal');
const StockMovement = require('../models/StockMovement');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole } = require('../utils/sanitize');
const { recalculateVehicleCost } = require('../services/costingService');
const {
  postPrepDirectPartIssue,
  postPrepLaborAdd,
  voidEntriesByKeys,
  voidPrepLaborEntries,
} = require('../services/ledgerService');
const { round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

const DEFAULT_PREP_CHECKLISTS = {
  NEW_PDI: [
    { item: 'ตรวจเช็กเลขตัวถังและเลขเครื่องตรงใบคุมรถ', checked: false },
    { item: 'ตรวจสภาพสีภายนอกรอบคัน ไม่มีรอยขีดข่วน', checked: false },
    { item: 'เติมประจุแบตเตอรี่และตรวจระบบไฟ/กุญแจ 2 ชุด', checked: false },
    { item: 'ตรวจลมยาง ระบบเบรก และทดสอบสตาร์ท (PDI)', checked: false },
  ],
  USED_RECON: [
    { item: 'ตรวจเช็กเลขตัวถัง/เลขเครื่องตรงเล่มทะเบียน', checked: false },
    { item: 'เปลี่ยนถ่ายน้ำมันเครื่อง ไส้กรอง และเช็กระยะ', checked: false },
    { item: 'ตรวจซ่อมช่วงล่าง ระบบเบรก และระบบไฟ', checked: false },
    { item: 'ล้างขัดสีทำความสะอาดและทดสอบขับขี่ QC', checked: false },
  ],
  ACCESSORY_INSTALL: [
    { item: 'ตรวจรายการชุดแต่งตรงตามใบจอง/สัญญาขาย', checked: false },
    { item: 'ติดตั้งชุดแต่งและขันแน่นตามมาตรฐานความปลอดภัย', checked: false },
    { item: 'ตรวจสอบความเรียบร้อยรอบคันและทดสอบใช้งานหลังติดตั้ง', checked: false },
  ],
};

async function listPreps(req, res, next) {
  try {
    const { qcStatus, prepType, vehicleId, search, page = 1, limit = 30 } = req.query;
    const filter = {};
    if (qcStatus) filter.qcStatus = qcStatus;
    if (prepType) filter.prepType = prepType;
    if (vehicleId) filter.vehicleId = vehicleId;
    if (search) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      const matchedVehicles = await Vehicle.find({
        $or: [{ vin: rx }, { licensePlate: rx }, { 'modelSnapshot.modelName': rx }],
      })
        .select('_id')
        .lean();
      filter.$or = [{ docNo: rx }, { vehicleId: { $in: matchedVehicles.map((v) => v._id) } }];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      VehiclePrep.find(filter)
        .populate('vehicleId', 'vin engineNo brand modelSnapshot color condition status licensePlate year')
        .populate('salesDealId', 'docNo')
        .populate('inspectedBy', 'fullName')
        .populate('createdBy', 'fullName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      VehiclePrep.countDocuments(filter),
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

async function getPrep(req, res, next) {
  try {
    const prep = await VehiclePrep.findById(req.params.id)
      .populate('vehicleId')
      .populate('salesDealId', 'docNo saleType bundledAccessories')
      .populate('issuedParts.productId', 'sku name unit')
      .populate('issuedParts.issuedBy', 'fullName')
      .populate('externalLaborItems.recordedBy', 'fullName')
      .populate('inspectedBy', 'fullName')
      .populate('createdBy', 'fullName')
      .lean();
    if (!prep) throw createError(404, 'ไม่พบเอกสารใบตรวจรับและเตรียมรถ (ใบที่ 2)');

    res.json({
      success: true,
      data: sanitizeForRole(prep, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function createPrep(req, res, next) {
  try {
    const { vehicleId, salesDealId, prepType, checklistItems, qcNote = '' } = req.body;
    const vehicle = await Vehicle.findById(vehicleId);
    if (!vehicle) throw createError(404, 'ไม่พบข้อมูลรถที่เลือก');

    const docNo = await generateDocNo('PRP');
    const prep = await VehiclePrep.create({
      docNo,
      vehicleId: vehicle._id,
      salesDealId: salesDealId || undefined,
      prepType,
      checklistItems:
        Array.isArray(checklistItems) && checklistItems.length
          ? checklistItems
          : DEFAULT_PREP_CHECKLISTS[prepType] || [],
      qcStatus: 'IN_PROGRESS',
      qcNote,
      createdBy: req.user._id,
    });

    if (['NEW_PDI', 'USED_RECON'].includes(prepType) && vehicle.status === 'WAIT_RECEIVING') {
      vehicle.status = 'IN_PREP';
      await vehicle.save();
    }

    await logAudit({
      user: req.user,
      action: 'CREATE_VEHICLE_PREP',
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      after: { vehicleVin: vehicle.vin, prepType },
    });

    res.status(201).json({
      success: true,
      message: `เปิดใบตรวจรับและเตรียมรถเลขที่ ${prep.docNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(prep.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function updatePrep(req, res, next) {
  try {
    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');

    const { checklistItems, beforePhotos, afterPhotos, qcNote } = req.body;
    if (Array.isArray(checklistItems)) prep.checklistItems = checklistItems;
    if (Array.isArray(beforePhotos)) prep.beforePhotos = beforePhotos;
    if (Array.isArray(afterPhotos)) prep.afterPhotos = afterPhotos;
    if (qcNote !== undefined) prep.qcNote = qcNote;

    await prep.save();

    res.json({
      success: true,
      message: 'บันทึกข้อมูลใบเตรียมรถเรียบร้อยแล้ว',
      data: sanitizeForRole(prep.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Issue parts/accessories from Inventory into VehiclePrep (Doc 2)
 * Triggers HARD LOCK #1: Auto Unit Costing on Vehicle immediately!
 */
async function issuePartToPrep(req, res, next) {
  try {
    if (!['MANAGEMENT', 'INVENTORY'].includes(req.user.role)) {
      throw createError(
        403,
        'เฉพาะฝ่ายสต็อกหรือฝ่ายบริหารเท่านั้นที่ตัดสต็อกอะไหล่ได้ ฝ่ายช่างกรุณาออก "ใบเบิกอะไหล่" เพื่อให้ฝ่ายสต็อกจ่ายอะไหล่'
      );
    }
    const { productId, qty } = req.body;
    const issueQty = Number(qty || 0);
    if (!productId || issueQty <= 0) {
      throw createError(400, 'กรุณาเลือกสินค้าและระบุจำนวนเบิกมากกว่า 0');
    }

    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');
    if (prep.qcStatus === 'QC_PASSED') {
      throw createError(400, 'ใบเตรียมรถ (ใบที่ 2) นี้ผ่าน QC แล้ว ไม่สามารถเบิกอะไหล่เพิ่มได้');
    }

    const product = await Product.findById(productId);
    if (!product) throw createError(404, 'ไม่พบอะไหล่/ชุดแต่งในคลัง');
    if (product.sellableQty < issueQty) {
      throw createError(
        400,
        `สต็อกพร้อมขายของ ${product.name} ไม่เพียงพอ (คงเหลือ ${product.sellableQty} ${product.unit})`
      );
    }

    product.sellableQty -= issueQty;
    await product.save();

    const unitCost = Number(product.avgCost || 0);
    const totalCost = round2(unitCost * issueQty);

    prep.issuedParts.push({
      productId: product._id,
      sku: product.sku,
      name: product.name,
      qty: issueQty,
      unitCost,
      totalCost,
      issuedBy: req.user._id,
      issuedAt: new Date(),
    });
    await prep.save();

    await StockMovement.create({
      docNo: prep.docNo,
      productId: product._id,
      type: 'VEHICLE_PREP_OUT',
      bucket: 'SELLABLE',
      qtyChange: -issueQty,
      unitCost,
      refDocType: 'VehiclePrep',
      refDocId: prep._id,
      refDocNo: prep.docNo,
      performedBy: req.user._id,
      note: `เบิกอะไหล่/ชุดแต่งเข้าใบเตรียมรถ ${prep.docNo}`,
      approvalStatus: 'APPROVED',
    });

    // HARD LOCK #1: Automatically recalculate vehicle unit cost!
    await recalculateVehicleCost(prep.vehicleId);

    const pushedPart = prep.issuedParts[prep.issuedParts.length - 1];
    if (pushedPart) {
      await postPrepDirectPartIssue({ prep, part: pushedPart, user: req.user });
    }

    await logAudit({
      user: req.user,
      action: 'ISSUE_PART_TO_PREP',
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      after: { sku: product.sku, qty: issueQty },
    });

    res.json({
      success: true,
      message: `ตัดเบิก ${product.name} จำนวน ${issueQty} ${product.unit} เข้าใบเตรียมรถ และอัปเดตต้นทุนรายคันอัตโนมัติแล้ว`,
      data: sanitizeForRole(prep.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

function syncExternalLaborTotals(prep) {
  const items = prep.externalLaborItems || [];
  prep.externalLaborCost = round2(items.reduce((s, i) => s + Number(i.amount || 0), 0));
  prep.externalLaborNote = items
    .map((i) => String(i.description || '').trim())
    .filter(Boolean)
    .join(', ');
}

function materializeLegacyLaborIfNeeded(prep) {
  if ((prep.externalLaborItems || []).length === 0 && Number(prep.externalLaborCost || 0) > 0) {
    prep.externalLaborItems.push({
      description: String(prep.externalLaborNote || '').trim() || 'ค่าแรง/ค่าซ่อมภายนอก (รายการเดิม)',
      amount: round2(prep.externalLaborCost),
      recordedAt: prep.updatedAt || prep.createdAt || new Date(),
    });
  }
}

/**
 * Record external labor/recon cost on Doc 2 (Accounting / Management / Purchasing)
 * Kept for backwards compatibility; prefer POST/DELETE /labor-items for itemized entries.
 */
async function updatePrepLaborCost(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบริหาร ฝ่ายบัญชี หรือฝ่ายจัดซื้อเท่านั้นที่สามารถบันทึกค่าแรง/ค่าซ่อมภายนอกได้');
    }
    const { externalLaborCost, externalLaborNote = '' } = req.body;
    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');

    const amt = Math.max(0, round2(externalLaborCost || 0));
    const note = String(externalLaborNote || '').trim();
    prep.externalLaborItems =
      amt > 0
        ? [
            {
              description: note || 'ค่าแรง/ค่าซ่อมภายนอก',
              amount: amt,
              recordedBy: req.user._id,
              recordedAt: new Date(),
            },
          ]
        : [];
    syncExternalLaborTotals(prep);
    await prep.save();

    const updatedVehicle = await recalculateVehicleCost(prep.vehicleId);
    await prep.populate('externalLaborItems.recordedBy', 'fullName');

    await voidPrepLaborEntries(prep._id, {
      reason: `แก้ไขยอดรวมค่าแรงภายนอก ${prep.docNo}`,
      user: req.user,
    });
    if (prep.externalLaborItems.length > 0) {
      await postPrepLaborAdd({
        prep,
        laborItem: prep.externalLaborItems[0],
        creditAccountCode: req.body.creditAccountCode || '2102',
        vehicleStatus: updatedVehicle?.status || '',
        user: req.user,
      });
    }

    await logAudit({
      user: req.user,
      action: 'UPDATE_PREP_LABOR_COST',
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      after: {
        externalLaborCost: prep.externalLaborCost,
        vehicleTotalCost: updatedVehicle?.costSummary?.totalCost,
      },
    });

    res.json({
      success: true,
      message: 'บันทึกค่าแรง/ค่าซ่อมภายนอก และอัปเดตต้นทุนรวมรายคันอัตโนมัติแล้ว',
      data: sanitizeForRole(
        { ...prep.toObject(), vehicleCostSummary: updatedVehicle?.costSummary || null },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Append a new itemized external labor/repair cost entry (preserves existing/legacy entries)
 */
async function addPrepLaborItem(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบริหาร ฝ่ายบัญชี หรือฝ่ายจัดซื้อเท่านั้นที่สามารถบันทึกค่าแรง/ค่าซ่อมภายนอกได้');
    }
    const description = String(req.body.description || '').trim();
    const amount = round2(req.body.amount || 0);
    if (!description) {
      throw createError(400, 'กรุณาระบุรายละเอียดค่าแรง/ค่าซ่อมภายนอก');
    }
    if (amount <= 0 || Number.isNaN(amount)) {
      throw createError(400, 'กรุณาระบุจำนวนเงินค่าแรง/ค่าซ่อมมากกว่า 0 บาท');
    }

    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');

    materializeLegacyLaborIfNeeded(prep);
    prep.externalLaborItems.push({
      description,
      amount,
      recordedBy: req.user._id,
      recordedAt: new Date(),
    });
    syncExternalLaborTotals(prep);
    await prep.save();

    const updatedVehicle = await recalculateVehicleCost(prep.vehicleId);
    await prep.populate('externalLaborItems.recordedBy', 'fullName');

    await logAudit({
      user: req.user,
      action: 'ADD_PREP_LABOR_ITEM',
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      after: {
        description,
        amount,
        externalLaborCost: prep.externalLaborCost,
        vehicleTotalCost: updatedVehicle?.costSummary?.totalCost,
      },
    });

    const addedLabor = prep.externalLaborItems[prep.externalLaborItems.length - 1];
    if (addedLabor) {
      await postPrepLaborAdd({
        prep,
        laborItem: addedLabor,
        creditAccountCode: req.body.creditAccountCode || '2102',
        vehicleStatus: updatedVehicle?.status || '',
        user: req.user,
      });
    }

    res.status(201).json({
      success: true,
      message: `เพิ่ม "${description}" (฿${amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}) เข้าต้นทุนรถเรียบร้อยแล้ว`,
      data: sanitizeForRole(
        { ...prep.toObject(), vehicleCostSummary: updatedVehicle?.costSummary || null },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Remove an itemized external labor/repair cost entry (also supports deleting a legacy single-value entry)
 */
async function deletePrepLaborItem(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบริหาร ฝ่ายบัญชี หรือฝ่ายจัดซื้อเท่านั้นที่สามารถลบรายการค่าแรง/ค่าซ่อมภายนอกได้');
    }
    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');

    const { itemId } = req.params;
    let removed = null;

    if (itemId === 'legacy' && (prep.externalLaborItems || []).length === 0 && Number(prep.externalLaborCost || 0) > 0) {
      removed = {
        description: prep.externalLaborNote || 'ค่าแรง/ค่าซ่อมภายนอก (รายการเดิม)',
        amount: prep.externalLaborCost,
      };
      prep.externalLaborItems = [];
      prep.externalLaborCost = 0;
      prep.externalLaborNote = '';
    } else {
      const target = prep.externalLaborItems.id(itemId);
      if (!target) throw createError(404, 'ไม่พบรายการค่าแรง/ค่าซ่อมที่ต้องการลบ');
      removed = { description: target.description, amount: target.amount };
      target.deleteOne();
      syncExternalLaborTotals(prep);
    }

    await prep.save();
    const updatedVehicle = await recalculateVehicleCost(prep.vehicleId);
    await prep.populate('externalLaborItems.recordedBy', 'fullName');

    await logAudit({
      user: req.user,
      action: 'DELETE_PREP_LABOR_ITEM',
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      before: removed,
      after: {
        externalLaborCost: prep.externalLaborCost,
        vehicleTotalCost: updatedVehicle?.costSummary?.totalCost,
      },
    });

    if (itemId !== 'legacy') {
      await voidEntriesByKeys([`PREP_LABOR_ADD:${prep._id}:${itemId}`], {
        reason: `ลบรายการค่าแรง ${removed.description} (${prep.docNo})`,
        user: req.user,
      });
    }

    res.json({
      success: true,
      message: `ลบรายการ "${removed.description}" และอัปเดตต้นทุนรถเรียบร้อยแล้ว`,
      data: sanitizeForRole(
        { ...prep.toObject(), vehicleCostSummary: updatedVehicle?.costSummary || null },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Submit QC Result (INSPECTION / MANAGEMENT)
 * HARD LOCK #2: Transitions vehicle to READY_FOR_SALE only if Doc 1 APPROVED & QC_PASSED
 */
async function submitQC(req, res, next) {
  try {
    if (!['MANAGEMENT', 'INSPECTION'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายตรวจสอบรถ (QC) หรือฝ่ายบริหารเท่านั้นที่สามารถอนุมัติผลตรวจ QC ได้');
    }
    const { qcStatus, qcNote = '', checklistItems } = req.body;
    if (!['QC_PASSED', 'QC_FAILED', 'IN_PROGRESS'].includes(qcStatus)) {
      throw createError(400, 'สถานะ QC ไม่ถูกต้อง');
    }

    const prep = await VehiclePrep.findById(req.params.id);
    if (!prep) throw createError(404, 'ไม่พบใบตรวจรับและเตรียมรถ');

    if (Array.isArray(checklistItems)) {
      prep.checklistItems = checklistItems;
    }

    const vehicle = await Vehicle.findById(prep.vehicleId);
    if (!vehicle) throw createError(404, 'ไม่พบรถที่เชื่อมโยงกับใบเตรียมรถนี้');

    if (qcStatus === 'QC_PASSED') {
      const pendingReqs = await PartRequisition.countDocuments({
        vehiclePrepId: prep._id,
        status: 'PENDING',
      });
      if (pendingReqs > 0) {
        throw createError(
          400,
          `ยังมีใบเบิกอะไหล่ค้างรอฝ่ายสต็อกจ่ายจำนวน ${pendingReqs} ใบ กรุณาให้ฝ่ายสต็อกจ่ายหรือยกเลิกใบเบิกก่อนอนุมัติผ่าน QC`
        );
      }

      // HARD LOCK #2: Check Doc 1 Approval before marking READY_FOR_SALE
      if (['NEW_PDI', 'USED_RECON'].includes(prep.prepType) && vehicle.sourceAppraisalId) {
        const doc1 = await PurchaseAppraisal.findById(vehicle.sourceAppraisalId);
        if (!doc1 || doc1.approvalStatus !== 'APPROVED') {
          throw createError(
            400,
            'ไม่สามารถอนุมัติผ่าน QC เพื่อเปิดขายได้ เนื่องจากใบที่ 1 (ใบประเมิน/PO) ยังไม่ได้รับอนุมัติ'
          );
        }
      }

      prep.qcStatus = 'QC_PASSED';
      prep.qcPassedAt = new Date();
      prep.inspectedBy = req.user._id;
      prep.qcNote = qcNote;
      await prep.save();

      if (
        ['NEW_PDI', 'USED_RECON'].includes(prep.prepType) &&
        ['WAIT_RECEIVING', 'IN_PREP'].includes(vehicle.status)
      ) {
        vehicle.status = 'READY_FOR_SALE';
        await vehicle.save();
      } else if (prep.prepType === 'ACCESSORY_INSTALL' && prep.salesDealId) {
        const deal = await SalesDeal.findById(prep.salesDealId);
        if (deal && deal.status === 'ACTIVE') {
          const financeOk =
            deal.saleType === 'CASH' || deal.financeInfo?.financeStatus === 'APPROVED';
          const discountOk =
            !(deal.discountAmount > 0) || deal.discountApprovalStatus === 'APPROVED';
          const settlementOk = deal.settlementStatus === 'PAYMENT_VERIFIED';
          if (financeOk && discountOk && settlementOk && vehicle.status !== 'DELIVERED') {
            vehicle.status = 'READY_FOR_DELIVERY';
            await vehicle.save();
          }
        }
      }
    } else {
      prep.qcStatus = qcStatus;
      prep.inspectedBy = req.user._id;
      prep.qcNote = qcNote;
      await prep.save();
    }

    await logAudit({
      user: req.user,
      action: `PREP_${qcStatus}`,
      entity: 'VehiclePrep',
      entityId: prep._id,
      docNo: prep.docNo,
      after: { qcStatus, vehicleStatus: vehicle.status, qcNote },
    });

    res.json({
      success: true,
      message:
        qcStatus === 'QC_PASSED'
          ? `บันทึกผล QC ผ่านเรียบร้อยแล้ว (สถานะรถปัจจุบัน: ${vehicle.status})`
          : 'บันทึกสถานะ QC เรียบร้อยแล้ว',
      data: sanitizeForRole(
        { prep: prep.toObject(), vehicleStatus: vehicle.status },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPreps,
  getPrep,
  createPrep,
  updatePrep,
  issuePartToPrep,
  updatePrepLaborCost,
  addPrepLaborItem,
  deletePrepLaborItem,
  submitQC,
};
