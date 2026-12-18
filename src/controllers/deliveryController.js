const Delivery = require('../models/Delivery');
const SalesDeal = require('../models/SalesDeal');
const Vehicle = require('../models/Vehicle');
const VehiclePrep = require('../models/VehiclePrep');
const Product = require('../models/Product');
const FinanceCompany = require('../models/FinanceCompany');
const StockMovement = require('../models/StockMovement');
const AccountingDoc = require('../models/AccountingDoc');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole } = require('../utils/sanitize');
const { logAudit } = require('../utils/audit');
const { postDelivery } = require('../services/ledgerService');
const { createError } = require('../middlewares/errorHandler');

/**
 * HARD LOCK #3 Validation Engine:
 * A vehicle CANNOT be released / Doc 4 (Delivery) CANNOT be confirmed unless ALL conditions pass:
 * 1. Finance approved (for FINANCE deals) or CASH deal (+ special discount approved if any)
 * 2. Vehicle Prep QC_PASSED (both main PDI/Recon AND Accessory Install if bundledAccessories exist)
 * 3. Doc 3 Settlement verified by Accounting (settlementStatus === 'PAYMENT_VERIFIED')
 */
async function evaluateDeliveryLocks(salesDealId) {
  const deal = await SalesDeal.findById(salesDealId)
    .populate('vehicleId')
    .populate('customerId')
    .populate('financeInfo.financeCompanyId');

  if (!deal) {
    throw createError(404, 'ไม่พบใบจอง/รายการขายที่ระบุ');
  }

  const reasons = [];

  // Lock 1: Finance / Cash & Discount
  const financePassed =
    deal.saleType === 'CASH' || deal.financeInfo?.financeStatus === 'APPROVED';
  if (!financePassed) {
    reasons.push(
      `[เงื่อนไขที่ 1 - ไฟแนนซ์] เคสผ่อนชำระยังไม่ผ่านการอนุมัติไฟแนนซ์ (สถานะปัจจุบัน: ${
        deal.financeInfo?.financeStatus || 'NONE'
      })`
    );
  }

  const discountPassed =
    !(deal.discountAmount > 0) || deal.discountApprovalStatus === 'APPROVED';
  if (!discountPassed) {
    reasons.push(
      `[เงื่อนไขส่วนลด] มีส่วนลดพิเศษ ${Number(deal.discountAmount).toLocaleString()} บาท แต่ยังไม่ได้รับอนุมัติจากฝ่ายบริหาร`
    );
  }

  if (!deal.vehicleId) {
    throw createError(404, 'ไม่พบข้อมูลรถที่เชื่อมโยงกับใบขายนี้');
  }

  // Lock 2: QC Check on Doc 2 (Base PDI/Recon + Bundled Accessory Install if applicable)
  const preps = await VehiclePrep.find({ vehicleId: deal.vehicleId._id }).lean();
  const basePrepPassed = preps.some(
    (p) => ['NEW_PDI', 'USED_RECON'].includes(p.prepType) && p.qcStatus === 'QC_PASSED'
  );
  const hasBundledAccessories = (deal.bundledAccessories || []).length > 0;
  const accessoryPrepPassed =
    !hasBundledAccessories ||
    preps.some(
      (p) =>
        p.prepType === 'ACCESSORY_INSTALL' &&
        p.qcStatus === 'QC_PASSED' &&
        (!p.salesDealId || String(p.salesDealId) === String(deal._id))
    );
  const hasFailedPrep = preps.some(
    (p) =>
      p.qcStatus === 'QC_FAILED' &&
      (!p.salesDealId || String(p.salesDealId) === String(deal._id))
  );

  const qcPassed = basePrepPassed && accessoryPrepPassed && !hasFailedPrep;
  if (!basePrepPassed) {
    reasons.push('[เงื่อนไขที่ 2 - QC ใบที่ 2] รถคันนี้ยังไม่ผ่านการตรวจ QC (PDI / เก็บงานเตรียมรถ)');
  }
  if (hasBundledAccessories && !accessoryPrepPassed) {
    reasons.push(
      '[เงื่อนไขที่ 2 - QC ชุดแต่ง] มีชุดแต่งพ่วงยอดขายแต่ใบติดตั้งชุดแต่ง (ACCESSORY_INSTALL) ยังไม่ผ่าน QC_PASSED'
    );
  }
  if (hasFailedPrep) {
    reasons.push('[เงื่อนไขที่ 2 - QC ใบที่ 2] มีใบเตรียมรถสถานะ QC_FAILED ค้างแก้ไข');
  }

  // Lock 3: Accounting Settlement (Doc 3)
  const settlementPassed = deal.settlementStatus === 'PAYMENT_VERIFIED';
  if (!settlementPassed) {
    reasons.push(
      '[เงื่อนไขที่ 3 - บัญชีใบที่ 3] ฝ่ายบัญชียังไม่กดยืนยันรับเงินครบถ้วน (PAYMENT_VERIFIED)'
    );
  }

  const alreadyDelivered = deal.status === 'COMPLETED' || deal.vehicleId?.status === 'DELIVERED';
  if (alreadyDelivered) {
    reasons.push('รายการขายนี้ได้ทำการส่งมอบรถเรียบร้อยแล้ว');
  }

  const isCancelled = deal.status === 'CANCELLED';
  if (isCancelled) {
    reasons.push('รายการขายนี้ถูกยกเลิกแล้ว ไม่สามารถส่งมอบได้');
  }

  return {
    eligible:
      financePassed &&
      discountPassed &&
      qcPassed &&
      settlementPassed &&
      !alreadyDelivered &&
      !isCancelled,
    checks: {
      financePassed,
      discountPassed,
      qcPassed,
      basePrepPassed,
      accessoryPrepPassed,
      settlementPassed,
      alreadyDelivered,
      isCancelled,
    },
    reasons,
    deal,
  };
}

async function checkDealEligibility(req, res, next) {
  try {
    const result = await evaluateDeliveryLocks(req.params.dealId);
    res.json({
      success: true,
      data: {
        eligible: result.eligible,
        checks: result.checks,
        reasons: result.reasons,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function listDeliveries(req, res, next) {
  try {
    const { search, page = 1, limit = 30 } = req.query;
    const filter = {};
    if (search) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [{ docNo: rx }, { receiverName: rx }, { receiverIdCard: rx }];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Delivery.find(filter)
        .populate('salesDealId', 'docNo saleType vehiclePrice financeInfo.financeAmount')
        .populate('vehicleId', 'vin engineNo brand modelSnapshot color licensePlate condition')
        .populate('customerId', 'fullName phone')
        .populate('deliveredBy', 'fullName')
        .populate('qcReleasedBy', 'fullName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      Delivery.countDocuments(filter),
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

async function getDelivery(req, res, next) {
  try {
    const delivery = await Delivery.findById(req.params.id)
      .populate({
        path: 'salesDealId',
        populate: { path: 'financeInfo.financeCompanyId', select: 'name' },
      })
      .populate('vehicleId')
      .populate('customerId')
      .populate('deliveredBy', 'fullName role')
      .populate('qcReleasedBy', 'fullName role')
      .lean();
    if (!delivery) throw createError(404, 'ไม่พบเอกสารใบส่งมอบรถ (ใบที่ 4)');

    res.json({
      success: true,
      data: sanitizeForRole(delivery, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Create & Confirm Doc 4 (Delivery)
 * Enforces HARD LOCK #3 (all 3 locks required) and executes HARD LOCK #4:
 * - Vehicle -> DELIVERED
 * - Permanently deduct bundled accessories stock (SALES_BUNDLE_OUT)
 * - Auto-create AR_FINANCE in accounting_docs for finance deals
 */
async function createDelivery(req, res, next) {
  try {
    const {
      salesDealId,
      deliveryDate,
      receiverName,
      receiverIdCard,
      deliveryMileage,
      handoverChecklist = [],
      handoverPhotos = [],
      qcReleasedBy,
      note = '',
    } = req.body;

    // HARD LOCK #3
    const lockResult = await evaluateDeliveryLocks(salesDealId);
    if (!lockResult.eligible) {
      throw createError(
        400,
        `ไม่สามารถปล่อยรถและออกใบส่งมอบ (ใบที่ 4) ได้ เนื่องจากเงื่อนไขยังไม่ครบ:\n• ${lockResult.reasons.join(
          '\n• '
        )}`,
        { checks: lockResult.checks, reasons: lockResult.reasons }
      );
    }

    const deal = lockResult.deal;
    const vehicle = await Vehicle.findById(deal.vehicleId._id);
    if (!vehicle) {
      throw createError(404, 'ไม่พบข้อมูลรถที่เชื่อมโยงกับใบขายนี้');
    }

    const existing = await Delivery.findOne({ salesDealId: deal._id });
    if (existing) {
      throw createError(409, `รายการขายนี้มีใบส่งมอบเลขที่ ${existing.docNo} แล้ว`);
    }

    const docNo = await generateDocNo('DEL');
    const delivery = await Delivery.create({
      docNo,
      salesDealId: deal._id,
      vehicleId: vehicle._id,
      customerId: deal.customerId._id,
      deliveryDate: deliveryDate ? new Date(deliveryDate) : new Date(),
      receiverName: receiverName || deal.customerId.fullName,
      receiverIdCard: receiverIdCard || deal.customerId.idCardOrTaxId,
      deliveryMileage: Number(deliveryMileage ?? vehicle.mileage ?? 0),
      handoverChecklist:
        Array.isArray(handoverChecklist) && handoverChecklist.length
          ? handoverChecklist
          : [
              { item: 'สภาพตัวรถรอบคัน สี และอุปกรณ์มาตรฐาน', checked: true },
              { item: 'กุญแจรถครบ 2 ชุด (หรือ Smart Key + รหัส)', checked: true },
              { item: 'คู่มือผู้ใช้ สมุดรับประกัน และเครื่องมือประจำรถ', checked: true },
              { item: 'ชุดแต่งพ่วงยอดขายและของแถมครบตามใบจอง', checked: true },
              { item: 'ป้ายทะเบียน/ชุดจดทะเบียน และกรมธรรม์ พ.ร.บ.', checked: true },
            ],
      handoverPhotos,
      deliveredBy: req.user._id,
      qcReleasedBy: qcReleasedBy || undefined,
      confirmed: true,
      confirmedAt: new Date(),
      note,
    });

    // HARD LOCK #4 Step 1: Vehicle -> DELIVERED
    vehicle.status = 'DELIVERED';
    vehicle.mileage = Number(deliveryMileage ?? vehicle.mileage ?? 0);
    await vehicle.save();

    // HARD LOCK #4 Step 2: Permanently deduct bundled accessories stock if not yet deducted
    // Subtract any qty already issued via linked ACCESSORY_INSTALL VehiclePrep to prevent double deduction
    let deductedBundleCost = 0;
    if (!deal.accessoriesStockDeducted && (deal.bundledAccessories || []).length > 0) {
      const issuedOnPrepByProd = new Map();
      const linkedPreps = await VehiclePrep.find({
        vehicleId: vehicle._id,
        prepType: 'ACCESSORY_INSTALL',
        $or: [{ salesDealId: deal._id }, { salesDealId: null }, { salesDealId: { $exists: false } }],
      })
        .select('issuedParts')
        .lean();
      for (const lp of linkedPreps) {
        for (const ip of lp.issuedParts || []) {
          const pid = String(ip.productId);
          issuedOnPrepByProd.set(pid, (issuedOnPrepByProd.get(pid) || 0) + Number(ip.qty || 0));
        }
      }

      for (const acc of deal.bundledAccessories) {
        const pid = String(acc.productId);
        const alreadyIssued = issuedOnPrepByProd.get(pid) || 0;
        const needToDeduct = Math.max(0, Number(acc.qty || 0) - alreadyIssued);
        if (alreadyIssued > 0) {
          issuedOnPrepByProd.set(pid, Math.max(0, alreadyIssued - Number(acc.qty || 0)));
        }
        if (needToDeduct <= 0) continue;

        const prod = await Product.findById(acc.productId);
        if (prod) {
          const available = Math.max(0, Number(prod.sellableQty || 0));
          const actualDeduct = Math.min(available, needToDeduct);
          if (actualDeduct <= 0) continue;
          prod.sellableQty = available - actualDeduct;
          await prod.save();
          const unitCost = Number(prod.avgCost > 0 ? prod.avgCost : acc.unitCost || 0);
          deductedBundleCost = Math.round((deductedBundleCost + actualDeduct * unitCost) * 100) / 100;

          await StockMovement.create({
            docNo,
            productId: prod._id,
            type: 'SALES_BUNDLE_OUT',
            bucket: 'SELLABLE',
            qtyChange: -actualDeduct,
            unitCost,
            refDocType: 'Delivery',
            refDocId: delivery._id,
            refDocNo: docNo,
            performedBy: req.user._id,
            note: `ตัดสต็อกชุดแต่งพ่วงยอดขายตามใบส่งมอบ ${docNo} (${deal.docNo})`,
            approvalStatus: 'APPROVED',
          });
        }
      }
      deal.accessoriesStockDeducted = true;
    }

    deal.status = 'COMPLETED';
    await deal.save();

    // HARD LOCK #4 Step 3: Auto-create AR_FINANCE for finance deals
    let createdArDoc = null;
    if (deal.saleType === 'FINANCE' && Number(deal.financeInfo?.financeAmount || 0) > 0) {
      const fc = deal.financeInfo.financeCompanyId?.name
        ? deal.financeInfo.financeCompanyId
        : await FinanceCompany.findById(deal.financeInfo.financeCompanyId).lean();
      const financeAmt = Number(deal.financeInfo.financeAmount);

      createdArDoc = await AccountingDoc.create({
        docNo: await generateDocNo('ARF'),
        docType: 'AR_FINANCE',
        refType: 'Delivery',
        refId: delivery._id,
        refDocNo: `${deal.docNo} / ${docNo}`,
        partyName: fc?.name || 'บริษัทไฟแนนซ์ภายนอก',
        partyTaxId: fc?.taxId || '',
        partyAddress: fc?.address || '',
        partyPhone: fc?.contactInfo || '',
        items: [
          {
            description: `ยอดจัดไฟแนนซ์ตั้งเบิก: ${vehicle.brand} ${vehicle.modelSnapshot.modelName} VIN: ${vehicle.vin} (ลูกค้า: ${deal.customerId.fullName})`,
            qty: 1,
            unitPrice: financeAmt,
            amount: financeAmt,
          },
        ],
        vatMode: 'NO_VAT',
        subtotal: financeAmt,
        vatAmount: 0,
        grandTotal: financeAmt,
        paidAmount: 0,
        status: 'UNPAID',
        issueDate: new Date(),
        dueDate: new Date(Date.now() + 14 * 86400000),
        note: `สร้างลูกหนี้ไฟแนนซ์อัตโนมัติหลังยืนยันใบส่งมอบ ${docNo}`,
        issuedBy: req.user._id,
      });
    }

    await logAudit({
      user: req.user,
      action: 'CONFIRM_DELIVERY',
      entity: 'Delivery',
      entityId: delivery._id,
      docNo: delivery.docNo,
      after: {
        salesDealNo: deal.docNo,
        vehicleVin: vehicle.vin,
        vehicleStatus: 'DELIVERED',
        arFinanceDocNo: createdArDoc?.docNo || null,
      },
    });

    await postDelivery({
      delivery,
      deal,
      vehicle,
      deductedBundleCost,
      user: req.user,
    });

    res.status(201).json({
      success: true,
      message: `ยืนยันส่งมอบรถเลขที่ ${docNo} เรียบร้อยแล้ว${
        createdArDoc ? ` (สร้างลูกหนี้ไฟแนนซ์ ${createdArDoc.docNo} อัตโนมัติ)` : ''
      }`,
      data: sanitizeForRole(
        { delivery: delivery.toObject(), arFinanceDocNo: createdArDoc?.docNo || null },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  evaluateDeliveryLocks,
  checkDealEligibility,
  listDeliveries,
  getDelivery,
  createDelivery,
};
