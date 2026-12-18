const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const SalesDeal = require('../models/SalesDeal');
const StockMovement = require('../models/StockMovement');
const Product = require('../models/Product');
const AccountingDoc = require('../models/AccountingDoc');
const { ensureCanVoidDoc, applyVoidSideEffects } = require('./accountingController');
const { refreshDealCostingSnapshot } = require('../services/costingService');
const { postStockAuditAdjust } = require('../services/ledgerService');
const { calculateFinance } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

const BUCKET_FIELD = {
  SELLABLE: 'sellableQty',
  CLAIM: 'claimQty',
  DAMAGED: 'damagedQty',
};

async function getPendingApprovals(req, res, next) {
  try {
    const [purchases, discounts, stockAdjusts, voidRequests] = await Promise.all([
      PurchaseAppraisal.find({ approvalStatus: 'PENDING' })
        .populate('supplierId', 'name')
        .populate('createdBy', 'fullName role')
        .populate('inspectedBy', 'fullName')
        .sort({ createdAt: -1 })
        .lean(),
      SalesDeal.find({ status: 'ACTIVE', discountApprovalStatus: 'PENDING' })
        .populate('customerId', 'fullName phone')
        .populate('vehicleId', 'vin brand modelSnapshot color condition costSummary')
        .populate('salesPersonId', 'fullName')
        .sort({ createdAt: -1 })
        .lean(),
      StockMovement.find({ type: 'AUDIT_ADJUST', approvalStatus: 'PENDING' })
        .populate('productId', 'sku name unit sellableQty claimQty damagedQty avgCost')
        .populate('performedBy', 'fullName')
        .sort({ createdAt: -1 })
        .lean(),
      AccountingDoc.find({ 'voidRequest.status': 'PENDING', status: { $ne: 'VOID' } })
        .populate('voidRequest.requestedBy', 'fullName')
        .populate('issuedBy', 'fullName')
        .sort({ 'voidRequest.requestedAt': -1 })
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        purchases,
        discounts,
        stockAdjusts,
        voidRequests,
        totalPending:
          purchases.length + discounts.length + stockAdjusts.length + voidRequests.length,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function decidePurchaseApproval(req, res, next) {
  try {
    const { decision, note = '', approvedPrice } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw createError(400, 'กรุณาระบุผลการอนุมัติ (APPROVED หรือ REJECTED)');
    }

    const doc = await PurchaseAppraisal.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารใบประเมิน/PO');
    if (doc.approvalStatus !== 'PENDING') {
      throw createError(400, 'เอกสารนี้ได้รับการพิจารณาไปแล้ว');
    }

    if (decision === 'APPROVED' && doc.docType === 'USED_APPRAISAL' && approvedPrice !== undefined) {
      doc.requestedBuyPrice = Number(approvedPrice);
      doc.totalAmount = Number(approvedPrice);
    }

    doc.approvalStatus = decision;
    doc.approvedBy = req.user._id;
    doc.approvedAt = new Date();
    doc.approvalNote = note;
    await doc.save();

    await logAudit({
      user: req.user,
      action: `PURCHASE_${decision}`,
      entity: 'PurchaseAppraisal',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { approvalStatus: decision, totalAmount: doc.totalAmount, note },
    });

    res.json({
      success: true,
      message:
        decision === 'APPROVED'
          ? `อนุมัติเอกสาร ${doc.docNo} เรียบร้อยแล้ว (ฝ่ายสต็อกสามารถรับเข้าคลังได้ทันที)`
          : `ไม่อนุมัติเอกสาร ${doc.docNo} เรียบร้อยแล้ว`,
      data: doc,
    });
  } catch (err) {
    next(err);
  }
}

async function decideDiscountApproval(req, res, next) {
  try {
    const { decision, note = '' } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw createError(400, 'กรุณาระบุผลการอนุมัติ (APPROVED หรือ REJECTED)');
    }

    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.discountApprovalStatus !== 'PENDING') {
      throw createError(400, 'รายการส่วนลดนี้ได้รับการพิจารณาไปแล้ว');
    }

    deal.discountApprovalStatus = decision;
    deal.discountApprovedBy = req.user._id;
    deal.discountApprovedAt = new Date();
    if (decision === 'REJECTED') {
      deal.discountAmount = 0;
      deal.note = `${deal.note ? deal.note + ' | ' : ''}ฝ่ายบริหารไม่อนุมัติส่วนลด: ${note}`;
      // Recalculate finance amount & monthly installment since discount returned to 0
      if (deal.saleType === 'FINANCE') {
        const bundledTotal = (deal.bundledAccessories || []).reduce(
          (s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0),
          0
        );
        const calc = calculateFinance({
          vehiclePrice: deal.vehiclePrice,
          bundledAccessoriesTotal: bundledTotal,
          discountAmount: 0,
          downPayment: deal.financeInfo?.downPayment || 0,
          tradeInValue: deal.tradeInValue || 0,
          flatRateMonthly: deal.financeInfo?.flatRate || 0,
          termMonths: deal.financeInfo?.termMonths || 36,
          fee: deal.financeInfo?.fee || 0,
        });
        deal.financeInfo.financeAmount = calc.financeAmount;
        deal.financeInfo.monthlyPayment = calc.monthlyPayment;
      }
    } else if (note) {
      deal.note = `${deal.note ? deal.note + ' | ' : ''}อนุมัติส่วนลด: ${note}`;
    }

    await refreshDealCostingSnapshot(deal);
    await deal.save();

    await logAudit({
      user: req.user,
      action: `DISCOUNT_${decision}`,
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      after: { discountApprovalStatus: decision, discountAmount: deal.discountAmount, note },
    });

    res.json({
      success: true,
      message:
        decision === 'APPROVED'
          ? `อนุมัติส่วนลดพิเศษรายการ ${deal.docNo} เรียบร้อยแล้ว`
          : `ไม่อนุมัติส่วนลดรายการ ${deal.docNo} (ปรับส่วนลดเป็น 0 บาท)`,
      data: deal,
    });
  } catch (err) {
    next(err);
  }
}

async function decideStockAdjustApproval(req, res, next) {
  try {
    const { decision, note = '' } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw createError(400, 'กรุณาระบุผลการอนุมัติ (APPROVED หรือ REJECTED)');
    }

    const mv = await StockMovement.findById(req.params.id);
    if (!mv) throw createError(404, 'ไม่พบคำขอปรับยอดสต็อก');
    if (mv.approvalStatus !== 'PENDING') {
      throw createError(400, 'คำขอปรับยอดสต็อกนี้ได้รับการพิจารณาไปแล้ว');
    }

    if (decision === 'APPROVED') {
      const product = await Product.findById(mv.productId);
      if (!product) throw createError(404, 'ไม่พบสินค้าในคลัง');
      const field = BUCKET_FIELD[mv.bucket] || 'sellableQty';
      if (product[field] + mv.qtyChange < 0) {
        throw createError(
          400,
          `ไม่สามารถอนุมัติได้ เนื่องจากยอดคงเหลือปัจจุบัน (${product[field]}) ไม่เพียงพอให้หัก ${mv.qtyChange}`
        );
      }
      product[field] += mv.qtyChange;
      await product.save();
      await postStockAuditAdjust({ movement: mv, product, user: req.user });
    } else {
      mv.rejectionReason = note;
    }

    mv.approvalStatus = decision;
    mv.approvedBy = req.user._id;
    mv.approvedAt = new Date();
    await mv.save();

    await logAudit({
      user: req.user,
      action: `STOCK_ADJUST_${decision}`,
      entity: 'StockMovement',
      entityId: mv._id,
      docNo: mv.docNo,
      after: { approvalStatus: decision, qtyChange: mv.qtyChange, bucket: mv.bucket, note },
    });

    res.json({
      success: true,
      message:
        decision === 'APPROVED'
          ? `อนุมัติปรับยอดสต็อก ${mv.docNo} และอัปเดตยอดคงเหลือเรียบร้อยแล้ว`
          : `ไม่อนุมัติคำขอปรับยอดสต็อก ${mv.docNo}`,
      data: mv,
    });
  } catch (err) {
    next(err);
  }
}

async function decideVoidDocApproval(req, res, next) {
  try {
    const { decision, note = '' } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw createError(400, 'กรุณาระบุผลการอนุมัติ (APPROVED หรือ REJECTED)');
    }

    const doc = await AccountingDoc.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารทางบัญชี');
    if (doc.voidRequest?.status !== 'PENDING') {
      throw createError(400, 'เอกสารนี้ไม่มีคำขอยกเลิกค้างพิจารณา');
    }

    const beforeStatus = doc.status;
    let effects = null;
    if (decision === 'APPROVED') {
      await ensureCanVoidDoc(doc);
      doc.status = 'VOID';
      doc.voidReason = doc.voidRequest.reason + (note ? ` (หมายเหตุอนุมัติ: ${note})` : '');
      doc.voidedBy = req.user._id;
      doc.voidedAt = new Date();
      doc.voidRequest.status = 'NONE';
    } else {
      doc.voidRequest.status = 'REJECTED';
    }
    await doc.save();

    if (decision === 'APPROVED') {
      effects = await applyVoidSideEffects(doc, req.user);
    }

    await logAudit({
      user: req.user,
      action: `VOID_REQUEST_${decision}`,
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      before: { status: beforeStatus },
      after: { status: doc.status, voidReason: doc.voidReason, note, effects },
    });

    const extraNotes = [];
    if (effects?.reversedApDocNo) extraNotes.push(`คืนยอดค้างจ่ายกลับที่ ${effects.reversedApDocNo}`);
    if (effects?.reopenedJobNo) extraNotes.push(`เปิดใบงาน ${effects.reopenedJobNo} กลับเป็น QC ผ่าน`);

    res.json({
      success: true,
      message:
        decision === 'APPROVED'
          ? `อนุมัติยกเลิกเอกสาร (VOID) เลขที่ ${doc.docNo} เรียบร้อยแล้ว${
              extraNotes.length ? ` (${extraNotes.join(', ')})` : ''
            }`
          : `ปฏิเสธคำขอยกเลิกเอกสารเลขที่ ${doc.docNo}`,
      data: doc,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getPendingApprovals,
  decidePurchaseApproval,
  decideDiscountApproval,
  decideStockAdjustApproval,
  decideVoidDocApproval,
};
