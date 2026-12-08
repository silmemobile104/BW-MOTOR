const AccountingDoc = require('../models/AccountingDoc');
const SalesDeal = require('../models/SalesDeal');
const Vehicle = require('../models/Vehicle');
const { DOC_PREFIXES } = require('../config/constants');
const { generateDocNo } = require('../utils/counter');
const { calculateVAT, round2 } = require('../utils/finance');
const { sanitizeForRole } = require('../utils/sanitize');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function listDocs(req, res, next) {
  try {
    const { docType, status, search, dateFrom, dateTo, page = 1, limit = 40 } = req.query;
    const filter = {};
    if (req.user.role === 'SALES') {
      filter.docType = 'TAX_INV_RECEIPT';
    } else if (docType) {
      filter.docType = docType.includes(',') ? { $in: docType.split(',') } : docType;
    }
    if (status) filter.status = status;
    if (dateFrom || dateTo) {
      filter.issueDate = {};
      if (dateFrom) filter.issueDate.$gte = new Date(dateFrom);
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        filter.issueDate.$lte = end;
      }
    }
    if (search) {
      const rx = new RegExp(String(search).trim(), 'i');
      filter.$or = [{ docNo: rx }, { partyName: rx }, { refDocNo: rx }, { note: rx }];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      AccountingDoc.find(filter)
        .populate('issuedBy', 'fullName')
        .populate('voidedBy', 'fullName')
        .sort({ issueDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      AccountingDoc.countDocuments(filter),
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

async function getDoc(req, res, next) {
  try {
    const doc = await AccountingDoc.findById(req.params.id)
      .populate('issuedBy', 'fullName role')
      .populate('voidedBy', 'fullName role')
      .populate('voidRequest.requestedBy', 'fullName')
      .populate('payments.recordedBy', 'fullName')
      .lean();
    if (!doc) throw createError(404, 'ไม่พบเอกสารทางการเงิน');
    if (req.user.role === 'SALES' && doc.docType !== 'TAX_INV_RECEIPT') {
      throw createError(403, 'ฝ่ายขายสามารถดูและพิมพ์ได้เฉพาะใบกำกับภาษี/ใบเสร็จรับเงินเท่านั้น');
    }

    res.json({ success: true, data: sanitizeForRole(doc, req.user.role) });
  } catch (err) {
    next(err);
  }
}

async function createDoc(req, res, next) {
  try {
    const {
      docType,
      refType = 'MANUAL',
      refId,
      refDocNo = '',
      partyName,
      partyTaxId = '',
      partyAddress = '',
      partyPhone = '',
      items = [],
      vatMode = 'INCLUSIVE',
      costBasis = 0,
      paymentMethod = 'TRANSFER',
      markPaid = false,
      slipFileId = '',
      issueDate,
      dueDate,
      note = '',
    } = req.body;

    if (!DOC_PREFIXES[docType]) {
      throw createError(400, 'ประเภทเอกสารทางบัญชีไม่ถูกต้อง');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw createError(400, 'กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
    }

    const builtItems = items.map((i) => {
      const qty = Number(i.qty || 1);
      const unitPrice = Number(i.unitPrice || 0);
      const amount = i.amount !== undefined ? Number(i.amount) : round2(qty * unitPrice);
      return {
        description: i.description,
        qty,
        unitPrice,
        amount: round2(amount),
      };
    });

    const rawTotal = builtItems.reduce((s, i) => s + i.amount, 0);
    const vat = calculateVAT({ amount: rawTotal, vatMode, costBasis });
    const docNo = await generateDocNo(DOC_PREFIXES[docType]);
    const isPaidNow = Boolean(markPaid) || docType === 'PAYMENT_VOUCHER';

    const doc = await AccountingDoc.create({
      docNo,
      docType,
      refType,
      refId: refId || undefined,
      refDocNo,
      partyName,
      partyTaxId,
      partyAddress,
      partyPhone,
      items: builtItems,
      vatMode,
      costBasis: Number(costBasis || 0),
      subtotal: vat.subtotal,
      vatAmount: vat.vatAmount,
      grandTotal: vat.grandTotal,
      paidAmount: isPaidNow ? vat.grandTotal : 0,
      paymentMethod,
      slipFileId,
      payments: isPaidNow
        ? [
            {
              amount: vat.grandTotal,
              method: paymentMethod,
              paidAt: issueDate ? new Date(issueDate) : new Date(),
              slipFileId,
              note: docType === 'PAYMENT_VOUCHER' ? 'จ่ายเงินตามใบสำคัญจ่าย' : 'รับชำระเต็มจำนวน',
              recordedBy: req.user._id,
            },
          ]
        : [],
      status: isPaidNow ? 'PAID' : 'UNPAID',
      issueDate: issueDate ? new Date(issueDate) : new Date(),
      dueDate: dueDate ? new Date(dueDate) : undefined,
      note,
      issuedBy: req.user._id,
    });

    await logAudit({
      user: req.user,
      action: `CREATE_${docType}`,
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { docType, partyName, grandTotal: doc.grandTotal, vatMode, status: doc.status },
    });

    res.status(201).json({
      success: true,
      message: `ออกเอกสารบัญชีเลขที่ ${doc.docNo} เรียบร้อยแล้ว`,
      data: doc,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Convenience: Issue Tax Invoice / Receipt directly from SalesDeal (with VAT 7% or Used Margin VAT)
 */
async function issueInvoiceFromDeal(req, res, next) {
  try {
    const { salesDealId, vatMode = 'INCLUSIVE', paymentMethod = 'TRANSFER', note = '' } = req.body;
    const deal = await SalesDeal.findById(salesDealId)
      .populate('customerId')
      .populate('vehicleId')
      .lean();
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');

    const existingInv = await AccountingDoc.findOne({
      docType: 'TAX_INV_RECEIPT',
      refType: 'SalesDeal',
      refId: deal._id,
      status: { $ne: 'VOID' },
    }).lean();
    if (existingInv) {
      throw createError(
        409,
        `ใบขายนี้มีการออกใบกำกับภาษีเลขที่ ${existingInv.docNo} แล้ว (หากต้องการออกใหม่กรุณาทำ VOID ใบเดิมก่อน)`
      );
    }

    const v = deal.vehicleId;
    const items = [
      {
        description: `รถจักรยานยนต์ ${v.condition === 'NEW' ? 'ใหม่' : 'มือ 2'} ${v.brand} ${
          v.modelSnapshot?.modelName
        } ${v.modelSnapshot?.subModel || ''} สี${v.color} (VIN: ${v.vin} / เครื่อง: ${v.engineNo})`,
        qty: 1,
        unitPrice: deal.vehiclePrice,
        amount: deal.vehiclePrice,
      },
      ...(deal.bundledAccessories || []).map((a) => ({
        description: `ชุดแต่งพ่วงขาย: ${a.name}`,
        qty: a.qty,
        unitPrice: a.unitPrice,
        amount: round2(a.qty * a.unitPrice),
      })),
    ];
    if (deal.discountAmount > 0) {
      items.push({
        description: `หัก ส่วนลดพิเศษ (ส่วนลด ${Number(deal.discountAmount).toLocaleString('th-TH', {
          minimumFractionDigits: 2,
        })} บาท — หักในยอดสุทธิแล้ว)`,
        qty: 1,
        unitPrice: 0,
        amount: 0,
      });
    }

    const rawTotal = round2(
      deal.vehiclePrice +
        (deal.bundledAccessories || []).reduce((s, a) => s + a.qty * a.unitPrice, 0) -
        Number(deal.discountAmount || 0)
    );
    const effectiveVatMode =
      vatMode || (v.condition === 'USED' ? 'USED_MARGIN' : 'INCLUSIVE');
    const costBasis = v.condition === 'USED' ? Number(v.costSummary?.purchaseCost || 0) : 0;
    const vat = calculateVAT({ amount: rawTotal, vatMode: effectiveVatMode, costBasis });

    const docNo = await generateDocNo('INV');
    const doc = await AccountingDoc.create({
      docNo,
      docType: 'TAX_INV_RECEIPT',
      refType: 'SalesDeal',
      refId: deal._id,
      refDocNo: deal.docNo,
      partyName: deal.customerId?.fullName || 'ลูกค้า',
      partyTaxId: deal.customerId?.idCardOrTaxId || '',
      partyAddress: deal.customerId?.address || '',
      partyPhone: deal.customerId?.phone || '',
      items,
      vatMode: effectiveVatMode,
      costBasis,
      subtotal: vat.subtotal,
      vatAmount: vat.vatAmount,
      grandTotal: vat.grandTotal,
      paidAmount: vat.grandTotal,
      paymentMethod,
      payments: [
        {
          amount: vat.grandTotal,
          method: paymentMethod,
          paidAt: new Date(),
          note: `ออกใบกำกับภาษีจากใบขาย ${deal.docNo}`,
          recordedBy: req.user._id,
        },
      ],
      status: 'PAID',
      issueDate: new Date(),
      note:
        note ||
        `อ้างอิงใบขาย ${deal.docNo}${
          effectiveVatMode === 'USED_MARGIN'
            ? ` (คำนวณ VAT รถมือ 2 จากส่วนต่าง ต้นทุนซื้อ ${costBasis.toLocaleString()} บาท)`
            : ''
        }`,
      issuedBy: req.user._id,
    });

    await logAudit({
      user: req.user,
      action: 'ISSUE_DEAL_TAX_INVOICE',
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { salesDealNo: deal.docNo, vatMode: effectiveVatMode, grandTotal: doc.grandTotal },
    });

    res.status(201).json({
      success: true,
      message: `ออกใบกำกับภาษี/ใบเสร็จเลขที่ ${docNo} เรียบร้อยแล้ว`,
      data: doc,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Record partial/full payment on AR_FINANCE, AP_SUPPLIER, AR_CLAIM, or UNPAID TAX_INV
 */
async function recordSettlement(req, res, next) {
  try {
    const { amount, method = 'TRANSFER', paidAt, slipFileId = '', referenceNo = '', note = '' } =
      req.body;
    const payAmt = Number(amount || 0);
    if (payAmt <= 0) throw createError(400, 'กรุณาระบุจำนวนเงินรับ/จ่ายมากกว่า 0 บาท');

    const doc = await AccountingDoc.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารทางบัญชี');
    if (doc.status === 'VOID') throw createError(400, 'เอกสารนี้ถูกยกเลิก (VOID) แล้ว');
    if (doc.status === 'PAID') throw createError(400, 'เอกสารนี้ชำระครบถ้วนแล้ว');

    const remaining = round2(doc.grandTotal - doc.paidAmount);
    if (payAmt > remaining + 0.01) {
      throw createError(
        400,
        `จำนวนเงินเกินยอดคงค้าง (คงค้าง ${remaining.toLocaleString()} บาท)`
      );
    }

    doc.payments.push({
      amount: payAmt,
      method,
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      slipFileId,
      referenceNo,
      note,
      recordedBy: req.user._id,
    });
    doc.paidAmount = round2(doc.paidAmount + payAmt);
    doc.status = doc.paidAmount + 0.01 >= doc.grandTotal ? 'PAID' : 'PARTIAL';
    if (slipFileId) doc.slipFileId = slipFileId;
    await doc.save();

    // If AP_SUPPLIER was paid, also auto-issue a linked Payment Voucher (PV) if requested
    let createdPv = null;
    if (doc.docType === 'AP_SUPPLIER' && req.body.createPaymentVoucher) {
      createdPv = await AccountingDoc.create({
        docNo: await generateDocNo('PV'),
        docType: 'PAYMENT_VOUCHER',
        refType: 'AccountingDoc',
        refId: doc._id,
        refDocNo: doc.docNo,
        partyName: doc.partyName,
        partyTaxId: doc.partyTaxId,
        partyAddress: doc.partyAddress,
        partyPhone: doc.partyPhone,
        items: [
          {
            description: `ชำระหนี้คู่ค้าตามเอกสาร ${doc.docNo} (${doc.refDocNo || '-'})`,
            qty: 1,
            unitPrice: payAmt,
            amount: payAmt,
          },
        ],
        vatMode: 'NO_VAT',
        subtotal: payAmt,
        vatAmount: 0,
        grandTotal: payAmt,
        paidAmount: payAmt,
        paymentMethod: method,
        slipFileId,
        payments: [
          {
            amount: payAmt,
            method,
            paidAt: paidAt ? new Date(paidAt) : new Date(),
            slipFileId,
            referenceNo,
            note,
            recordedBy: req.user._id,
          },
        ],
        status: 'PAID',
        issueDate: paidAt ? new Date(paidAt) : new Date(),
        note: `จ่ายชำระเจ้าหนี้ ${doc.docNo}`,
        issuedBy: req.user._id,
      });
    }

    await logAudit({
      user: req.user,
      action: 'RECORD_ACCOUNTING_SETTLEMENT',
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { payAmt, paidAmount: doc.paidAmount, status: doc.status, pvDocNo: createdPv?.docNo },
    });

    res.json({
      success: true,
      message: `บันทึกยอดรับ/จ่าย ${payAmt.toLocaleString()} บาท เรียบร้อยแล้ว${
        createdPv ? ` (ออกใบสำคัญจ่าย ${createdPv.docNo} อัตโนมัติ)` : ''
      }`,
      data: { doc, createdPv },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * HARD LOCK #5: Financial documents can NEVER be deleted — ONLY VOIDED with reason + audit log.
 * MANAGEMENT voids directly; ACCOUNTING submits voidRequest to Approval Center (or MANAGEMENT approves).
 */
async function voidDoc(req, res, next) {
  try {
    const { reason } = req.body;
    if (!reason || !String(reason).trim()) {
      throw createError(400, 'กรุณาระบุเหตุผลการยกเลิกเอกสาร (VOID)');
    }

    const doc = await AccountingDoc.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารทางบัญชี');
    if (doc.status === 'VOID') {
      throw createError(400, 'เอกสารนี้ถูกยกเลิก (VOID) ไปแล้ว');
    }

    const beforeStatus = doc.status;

    if (req.user.role === 'MANAGEMENT') {
      doc.status = 'VOID';
      doc.voidReason = String(reason).trim();
      doc.voidedBy = req.user._id;
      doc.voidedAt = new Date();
      doc.voidRequest.status = 'NONE';
      await doc.save();

      await logAudit({
        user: req.user,
        action: 'VOID_ACCOUNTING_DOC',
        entity: 'AccountingDoc',
        entityId: doc._id,
        docNo: doc.docNo,
        before: { status: beforeStatus },
        after: { status: 'VOID', voidReason: doc.voidReason },
        note: doc.voidReason,
      });

      return res.json({
        success: true,
        message: `ยกเลิกเอกสาร (VOID) เลขที่ ${doc.docNo} เรียบร้อยแล้ว`,
        data: doc,
      });
    }

    // Accounting submits void request for Management Approval
    doc.voidRequest = {
      status: 'PENDING',
      reason: String(reason).trim(),
      requestedBy: req.user._id,
      requestedAt: new Date(),
    };
    await doc.save();

    await logAudit({
      user: req.user,
      action: 'REQUEST_VOID_ACCOUNTING_DOC',
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      note: doc.voidRequest.reason,
    });

    return res.json({
      success: true,
      message: `ส่งคำขอยกเลิกเอกสาร (VOID) เลขที่ ${doc.docNo} ให้ฝ่ายบริหารอนุมัติเรียบร้อยแล้ว`,
      data: doc,
    });
  } catch (err) {
    next(err);
  }
}

async function blockDeleteDoc(req, res) {
  return res.status(405).json({
    success: false,
    message: 'ห้ามลบเอกสารทางการเงินออกจากฐานข้อมูล กรุณาใช้ฟังก์ชันยกเลิกเอกสาร (VOID) พร้อมระบุเหตุผล',
  });
}

/**
 * Daily Cash & Bank Reconciliation Report
 */
async function getDailyReconciliation(req, res, next) {
  try {
    const dateStr = req.query.date || new Date().toISOString().slice(0, 10);
    // Thailand UTC+7 day boundary
    const startTh = new Date(`${dateStr}T00:00:00+07:00`);
    const endTh = new Date(`${dateStr}T23:59:59.999+07:00`);

    const [accDocs, deals] = await Promise.all([
      AccountingDoc.find({
        status: { $ne: 'VOID' },
        'payments.paidAt': { $gte: startTh, $lte: endTh },
      })
        .select('docNo docType refType refId partyName payments')
        .lean(),
      SalesDeal.find({
        status: { $ne: 'CANCELLED' },
        'payments.paidAt': { $gte: startTh, $lte: endTh },
      })
        .populate('customerId', 'fullName')
        .select('docNo customerId payments')
        .lean(),
    ]);

    // Identify AP_SUPPLIER docs that already spawned a linked PAYMENT_VOUCHER so outflows are never double-counted
    const apIdsWithPv = new Set(
      accDocs
        .filter((d) => d.docType === 'PAYMENT_VOUCHER' && d.refType === 'AccountingDoc' && d.refId)
        .map((d) => String(d.refId))
    );

    const inflows = [];
    const outflows = [];
    const byMethodIn = { CASH: 0, TRANSFER: 0, QR: 0, CARD: 0, CHEQUE: 0 };
    const byMethodOut = { CASH: 0, TRANSFER: 0, QR: 0, CARD: 0, CHEQUE: 0 };

    for (const d of accDocs) {
      // Skip SalesDeal tax invoices from cashflow because actual cash/down/finance receipts are tracked in SalesDeal.payments & AR_FINANCE
      if (d.docType === 'TAX_INV_RECEIPT' && d.refType === 'SalesDeal') continue;
      // Skip AP_SUPPLIER when an auto-linked PV is already counted in outflows
      if (d.docType === 'AP_SUPPLIER' && apIdsWithPv.has(String(d._id))) continue;

      const isOut = ['PAYMENT_VOUCHER', 'AP_SUPPLIER', 'CREDIT_NOTE'].includes(d.docType);
      for (const p of d.payments || []) {
        const t = new Date(p.paidAt).getTime();
        if (t >= startTh.getTime() && t <= endTh.getTime()) {
          const entry = {
            source: d.docType,
            docNo: d.docNo,
            partyName: d.partyName,
            amount: Number(p.amount || 0),
            method: p.method || 'TRANSFER',
            paidAt: p.paidAt,
            referenceNo: p.referenceNo || '',
            note: p.note || '',
          };
          if (isOut) {
            outflows.push(entry);
            byMethodOut[entry.method] = round2((byMethodOut[entry.method] || 0) + entry.amount);
          } else {
            inflows.push(entry);
            byMethodIn[entry.method] = round2((byMethodIn[entry.method] || 0) + entry.amount);
          }
        }
      }
    }

    for (const deal of deals) {
      for (const p of deal.payments || []) {
        const t = new Date(p.paidAt).getTime();
        if (t >= startTh.getTime() && t <= endTh.getTime()) {
          const entry = {
            source: `DEAL_${p.type}`,
            docNo: deal.docNo,
            partyName: deal.customerId?.fullName || 'ลูกค้า',
            amount: Number(p.amount || 0),
            method: p.method || 'TRANSFER',
            paidAt: p.paidAt,
            referenceNo: p.referenceNo || '',
            note: p.note || '',
          };
          inflows.push(entry);
          byMethodIn[entry.method] = round2((byMethodIn[entry.method] || 0) + entry.amount);
        }
      }
    }

    const totalIn = round2(inflows.reduce((s, r) => s + r.amount, 0));
    const totalOut = round2(outflows.reduce((s, r) => s + r.amount, 0));

    res.json({
      success: true,
      data: {
        date: dateStr,
        totalIn,
        totalOut,
        netCashflow: round2(totalIn - totalOut),
        byMethodIn,
        byMethodOut,
        inflows,
        outflows,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Unit Costing & Net Profit Report (ACCOUNTING / MANAGEMENT ONLY)
 */
async function getUnitProfitReport(req, res, next) {
  try {
    const deals = await SalesDeal.find({ status: { $ne: 'CANCELLED' } })
      .populate('customerId', 'fullName')
      .populate('vehicleId', 'vin brand modelSnapshot color condition costSummary sellingPrice status')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const rows = deals.map((d) => ({
      dealId: d._id,
      docNo: d.docNo,
      createdAt: d.createdAt,
      customerName: d.customerId?.fullName || '-',
      vin: d.vehicleId?.vin || '-',
      vehicleLabel: d.vehicleId
        ? `${d.vehicleId.brand} ${d.vehicleId.modelSnapshot?.modelName || ''} (${d.vehicleId.color})`
        : '-',
      condition: d.vehicleId?.condition || '-',
      saleType: d.saleType,
      settlementStatus: d.settlementStatus,
      status: d.status,
      purchaseCost: d.costingSnapshot?.purchaseCost || 0,
      reconCost:
        Number(d.costingSnapshot?.reconPartsCost || 0) +
        Number(d.costingSnapshot?.reconLaborCost || 0),
      accessoryCost:
        Number(d.costingSnapshot?.accessoryCost || 0) +
        Number(d.costingSnapshot?.bundledAccessoryCost || 0),
      totalCost: d.costingSnapshot?.totalCost || 0,
      totalRevenue: d.costingSnapshot?.totalRevenue || 0,
      netProfit: d.costingSnapshot?.netProfit || 0,
    }));

    const totals = rows.reduce(
      (acc, r) => ({
        totalCost: round2(acc.totalCost + r.totalCost),
        totalRevenue: round2(acc.totalRevenue + r.totalRevenue),
        netProfit: round2(acc.netProfit + r.netProfit),
      }),
      { totalCost: 0, totalRevenue: 0, netProfit: 0 }
    );

    res.json({ success: true, data: { rows, totals } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listDocs,
  getDoc,
  createDoc,
  issueInvoiceFromDeal,
  recordSettlement,
  voidDoc,
  blockDeleteDoc,
  getDailyReconciliation,
  getUnitProfitReport,
};
