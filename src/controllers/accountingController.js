const AccountingDoc = require('../models/AccountingDoc');
const SalesDeal = require('../models/SalesDeal');
const Customer = require('../models/Customer');
const Vehicle = require('../models/Vehicle');
const ServiceJob = require('../models/ServiceJob');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const Delivery = require('../models/Delivery');
const { ACCOUNTING_DOC_TYPES, DOC_PREFIXES } = require('../config/constants');
const { generateDocNo } = require('../utils/counter');
const { calculateVAT, round2 } = require('../utils/finance');
const { isCostRestricted, sanitizeForRole } = require('../utils/sanitize');
const { logAudit } = require('../utils/audit');
const {
  isLedgerActive,
  postManualAccountingDoc,
  postDealInvoiceVatReclass,
  postAccountingSettlement,
  voidEntriesByKeys,
} = require('../services/ledgerService');
const { createError } = require('../middlewares/errorHandler');

const TH_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_ONLY_RX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_ONLY_RX = /^\d{4}-\d{2}$/;

function escapeRegex(str) {
  return String(str || '')
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getThailandDateStr(date = new Date()) {
  const th = new Date(date.getTime() + TH_OFFSET_MS);
  return th.toISOString().slice(0, 10);
}

function getThailandMonthStr(date = new Date()) {
  return getThailandDateStr(date).slice(0, 7);
}

function parseThailandDateStart(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (DATE_ONLY_RX.test(s)) return new Date(`${s}T00:00:00+07:00`);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseThailandDateEnd(str) {
  if (!str) return null;
  const s = String(str).trim();
  if (DATE_ONLY_RX.test(s)) return new Date(`${s}T23:59:59.999+07:00`);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(23, 59, 59, 999);
  return d;
}

function parseThailandActionDate(str) {
  if (!str) return new Date();
  const s = String(str).trim();
  if (DATE_ONLY_RX.test(s)) {
    if (s === getThailandDateStr()) return new Date();
    return new Date(`${s}T12:00:00+07:00`);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function getThailandMonthRange(monthStr) {
  const valid = MONTH_ONLY_RX.test(String(monthStr || '').trim())
    ? String(monthStr).trim()
    : getThailandMonthStr();
  const [yStr, mStr] = valid.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || m < 1 || m > 12) {
    return getThailandMonthRange(getThailandMonthStr());
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    month: `${y}-${mm}`,
    start: new Date(`${y}-${mm}-01T00:00:00+07:00`),
    end: new Date(`${y}-${mm}-${dd}T23:59:59.999+07:00`),
  };
}

/**
 * Guard before VOID: prevent voiding an AP_SUPPLIER while active linked Payment Vouchers exist
 */
async function ensureCanVoidDoc(doc) {
  if (doc.docType === 'AR_FINANCE' && doc.refType === 'Delivery') {
    throw createError(
      400,
      'ไม่สามารถยกเลิก (VOID) ลูกหนี้ไฟแนนซ์ที่สร้างอัตโนมัติจากใบส่งมอบรถได้โดยตรง กรุณาใช้ใบสำคัญปรับปรุงรายวัน (JV) เพื่อรักษาความสมดุลบัญชี 1202'
    );
  }
  if (doc.docType === 'AP_SUPPLIER') {
    const activePvs = await AccountingDoc.find({
      docType: 'PAYMENT_VOUCHER',
      refType: 'AccountingDoc',
      refId: doc._id,
      status: { $ne: 'VOID' },
    })
      .select('docNo')
      .lean();
    if (activePvs.length > 0) {
      const list = activePvs.map((p) => p.docNo).join(', ');
      throw createError(
        400,
        `ไม่สามารถยกเลิกเอกสารเจ้าหนี้นี้ได้ เนื่องจากมีใบสำคัญจ่าย (PV) ที่เชื่อมโยงอยู่: ${list} กรุณา VOID ใบสำคัญจ่ายก่อน`
      );
    }
  }
}

/**
 * Synchronize linked documents when an AccountingDoc is finalized as VOID.
 * Shared by both direct voidDoc (MANAGEMENT) and decideVoidDocApproval (Approval Center).
 */
async function applyVoidSideEffects(doc, user) {
  const effects = { reversedApDocNo: null, reopenedJobNo: null };
  const keysToVoid = [
    `AP_RECEIVE:${doc._id}`,
    `POS_SALE:${doc._id}`,
    `JOB_BILL:${doc._id}`,
    `MANUAL_DOC:${doc._id}`,
    `DEAL_VAT_RECLASS:${doc._id}`,
  ];
  for (const p of doc.payments || []) {
    if (p && !p.isVoided && p._id) {
      keysToVoid.push(`SETTLE:${doc._id}:${p._id}`);
    }
  }

  // 1. If a Payment Voucher linked to an AP_SUPPLIER is voided, mark its settlement log voided and restore AP balance
  if (doc.docType === 'PAYMENT_VOUCHER' && doc.refType === 'AccountingDoc' && doc.refId) {
    const apDoc = await AccountingDoc.findById(doc.refId);
    if (apDoc && apDoc.status !== 'VOID') {
      let targetPayment = (apDoc.payments || []).find(
        (p) => !p.isVoided && p.linkedPvId && String(p.linkedPvId) === String(doc._id)
      );

      // Fallback for legacy settlements created before linkedPvId existed
      if (!targetPayment) {
        for (let i = (apDoc.payments || []).length - 1; i >= 0; i -= 1) {
          const p = apDoc.payments[i];
          if (
            !p.isVoided &&
            !p.linkedPvId &&
            Math.abs(Number(p.amount || 0) - Number(doc.grandTotal || 0)) <= 0.01 &&
            (!doc.paymentMethod || p.method === doc.paymentMethod)
          ) {
            targetPayment = p;
            break;
          }
        }
      }

      if (targetPayment) {
        const beforePaid = apDoc.paidAmount;
        const beforeStatus = apDoc.status;
        targetPayment.isVoided = true;
        targetPayment.voidedAt = new Date();
        targetPayment.voidReason = `ยกเลิกตามการ VOID ใบสำคัญจ่าย ${doc.docNo}`;

        const nextPaid = round2(
          (apDoc.payments || [])
            .filter((p) => !p.isVoided)
            .reduce((s, p) => s + Number(p.amount || 0), 0)
        );
        apDoc.paidAmount = nextPaid;
        apDoc.status =
          nextPaid <= 0.009
            ? 'UNPAID'
            : nextPaid + 0.01 >= Number(apDoc.grandTotal || 0)
            ? 'PAID'
            : 'PARTIAL';
        await apDoc.save();
        effects.reversedApDocNo = apDoc.docNo;
        if (targetPayment._id) {
          keysToVoid.push(`SETTLE:${apDoc._id}:${targetPayment._id}`);
        }

        await logAudit({
          user,
          action: 'REVERSE_AP_SETTLEMENT_ON_PV_VOID',
          entity: 'AccountingDoc',
          entityId: apDoc._id,
          docNo: apDoc.docNo,
          before: { paidAmount: beforePaid, status: beforeStatus },
          after: { paidAmount: apDoc.paidAmount, status: apDoc.status, voidedPv: doc.docNo },
          note: `คืนยอดค้างจ่าย ${Number(targetPayment.amount || 0).toLocaleString()} บาท จากการ VOID ${doc.docNo}`,
        });
      }
    }
  }

  // 2. If a ServiceJob bill/AR_CLAIM is voided, clear billedDocId and reopen COMPLETED job back to QC_PASSED
  if (doc.refType === 'ServiceJob' && doc.refId) {
    const job = await ServiceJob.findById(doc.refId);
    if (job && job.billedDocId && String(job.billedDocId) === String(doc._id)) {
      const beforeStatus = job.status;
      job.billedDocId = undefined;
      if (job.status === 'COMPLETED') {
        job.status = 'QC_PASSED';
      }
      await job.save();
      effects.reopenedJobNo = job.jobNo;

      await logAudit({
        user,
        action: 'REOPEN_SERVICE_JOB_ON_DOC_VOID',
        entity: 'ServiceJob',
        entityId: job._id,
        docNo: job.jobNo,
        before: { status: beforeStatus, billedDocId: String(doc._id) },
        after: { status: job.status, billedDocId: null },
        note: `เปิดใบงานกลับเพื่อออกบิลใหม่ได้ หลัง VOID เอกสาร ${doc.docNo}`,
      });
    }
  }

  if (isLedgerActive()) {
    await voidEntriesByKeys(keysToVoid, {
      reason: `VOID เอกสาร ${doc.docNo}${doc.voidReason ? `: ${doc.voidReason}` : ''}`,
      user,
    });
  }

  return effects;
}

function buildDealPaymentMetrics(deal) {
  const bundledTotal = round2(
    (deal.bundledAccessories || []).reduce(
      (s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0),
      0
    )
  );
  const netTotal = round2(
    Number(deal.vehiclePrice || 0) + bundledTotal - Number(deal.discountAmount || 0)
  );
  const tradeInValue = Number(deal.tradeInValue || 0);
  const requiredCustomerPay =
    deal.saleType === 'CASH'
      ? Math.max(0, round2(netTotal - tradeInValue))
      : Math.max(0, Number(deal.financeInfo?.downPayment || 0));
  const totalCustomerPaid = round2(
    (deal.payments || [])
      .filter((p) => p.type !== 'FINANCE_PAYOUT')
      .reduce((s, p) => s + Number(p.amount || 0), 0)
  );
  const remainingCustomerPay = Math.max(0, round2(requiredCustomerPay - totalCustomerPaid));
  const discountBlocked =
    Number(deal.discountAmount || 0) > 0 && deal.discountApprovalStatus !== 'APPROVED';
  const canVerify =
    deal.status === 'ACTIVE' &&
    deal.settlementStatus !== 'PAYMENT_VERIFIED' &&
    !discountBlocked &&
    totalCustomerPaid + 0.01 >= requiredCustomerPay;

  return {
    bundledTotal,
    netTotal,
    requiredCustomerPay,
    totalCustomerPaid,
    remainingCustomerPay,
    financeAmount: Number(deal.financeInfo?.financeAmount || 0),
    discountBlocked,
    canVerify,
  };
}

async function listDocs(req, res, next) {
  try {
    const {
      docType,
      status,
      overdue,
      pendingVoid,
      search,
      dateFrom,
      dateTo,
      page = 1,
      limit = 25,
    } = req.query;

    const isSales = isCostRestricted(req.user.role);
    const filter = {};
    const todayStartTh = parseThailandDateStart(getThailandDateStr());

    if (isSales) {
      filter.docType = 'TAX_INV_RECEIPT';
    } else if (docType) {
      const types = String(docType)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      filter.docType = types.length > 1 ? { $in: types } : types[0];
    }

    if (status) {
      const statuses = String(status)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      filter.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
    }

    if (overdue === '1' || overdue === 'true') {
      filter.status = { $in: ['UNPAID', 'PARTIAL'] };
      filter.dueDate = { $lt: todayStartTh };
    }

    if (pendingVoid === '1' || pendingVoid === 'true') {
      filter['voidRequest.status'] = 'PENDING';
      filter.status = { $ne: 'VOID' };
    }

    if (dateFrom || dateTo) {
      const range = {};
      const start = parseThailandDateStart(dateFrom);
      const end = parseThailandDateEnd(dateTo);
      if (start) range.$gte = start;
      if (end) range.$lte = end;
      if (Object.keys(range).length > 0) filter.issueDate = range;
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { docNo: rx },
        { partyName: rx },
        { partyTaxId: rx },
        { refDocNo: rx },
        { note: rx },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(1000, Math.max(1, Number(limit) || 25));
    const skip = (pageNum - 1) * limitNum;

    const { month: currentMonth, start: monthStart, end: monthEnd } = getThailandMonthRange();

    const queries = [
      AccountingDoc.find(filter)
        .populate('issuedBy', 'fullName')
        .populate('voidedBy', 'fullName')
        .sort({ issueDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      AccountingDoc.countDocuments(filter),
    ];

    if (!isSales && !isCostRestricted(req.user.role)) {
      queries.push(
        AccountingDoc.aggregate([
          {
            $facet: {
              openByType: [
                { $match: { status: { $in: ['UNPAID', 'PARTIAL'] } } },
                {
                  $group: {
                    _id: '$docType',
                    count: { $sum: 1 },
                    outstanding: {
                      $sum: { $max: [0, { $subtract: ['$grandTotal', '$paidAmount'] }] },
                    },
                  },
                },
              ],
              overdue: [
                {
                  $match: {
                    status: { $in: ['UNPAID', 'PARTIAL'] },
                    dueDate: { $lt: todayStartTh },
                  },
                },
                {
                  $group: {
                    _id: null,
                    count: { $sum: 1 },
                    outstanding: {
                      $sum: { $max: [0, { $subtract: ['$grandTotal', '$paidAmount'] }] },
                    },
                  },
                },
              ],
              pendingVoid: [
                { $match: { 'voidRequest.status': 'PENDING', status: { $ne: 'VOID' } } },
                { $count: 'count' },
              ],
              monthlyVat: [
                {
                  $match: {
                    status: { $ne: 'VOID' },
                    docType: { $in: ['TAX_INV_RECEIPT', 'CREDIT_NOTE'] },
                    issueDate: { $gte: monthStart, $lte: monthEnd },
                  },
                },
                {
                  $group: {
                    _id: '$docType',
                    subtotal: { $sum: '$subtotal' },
                    vatAmount: { $sum: '$vatAmount' },
                    grandTotal: { $sum: '$grandTotal' },
                    count: { $sum: 1 },
                  },
                },
              ],
              totalAll: [{ $count: 'count' }],
            },
          },
        ]),
        SalesDeal.countDocuments({
          status: 'ACTIVE',
          settlementStatus: { $ne: 'PAYMENT_VERIFIED' },
        })
      );
    }

    const [items, total, facetArr, pendingDealsVerifyCount] = await Promise.all(queries);

    let summary = { totalDocs: total, currentMonth };
    if (facetArr && facetArr[0]) {
      const f = facetArr[0];
      const byType = new Map((f.openByType || []).map((r) => [r._id, r]));
      const byVat = new Map((f.monthlyVat || []).map((r) => [r._id, r]));
      const invM = byVat.get('TAX_INV_RECEIPT') || { subtotal: 0, vatAmount: 0, grandTotal: 0 };
      const cnM = byVat.get('CREDIT_NOTE') || { subtotal: 0, vatAmount: 0, grandTotal: 0 };
      const ov = (f.overdue && f.overdue[0]) || { count: 0, outstanding: 0 };

      summary = {
        currentMonth,
        totalDocs: f.totalAll?.[0]?.count || 0,
        arFinanceCount: byType.get('AR_FINANCE')?.count || 0,
        arFinanceOutstanding: round2(byType.get('AR_FINANCE')?.outstanding || 0),
        arClaimCount: byType.get('AR_CLAIM')?.count || 0,
        arClaimOutstanding: round2(byType.get('AR_CLAIM')?.outstanding || 0),
        apSupplierCount: byType.get('AP_SUPPLIER')?.count || 0,
        apSupplierOutstanding: round2(byType.get('AP_SUPPLIER')?.outstanding || 0),
        unpaidInvCount: byType.get('TAX_INV_RECEIPT')?.count || 0,
        unpaidInvOutstanding: round2(byType.get('TAX_INV_RECEIPT')?.outstanding || 0),
        overdueCount: ov.count || 0,
        overdueAmount: round2(ov.outstanding || 0),
        pendingVoidCount: f.pendingVoid?.[0]?.count || 0,
        monthlySalesSubtotal: round2(invM.subtotal - cnM.subtotal),
        monthlyVatOutput: round2(invM.vatAmount - cnM.vatAmount),
        monthlyGrandTotal: round2(invM.grandTotal - cnM.grandTotal),
        pendingDealsVerifyCount: Number(pendingDealsVerifyCount || 0),
      };
    }

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
      total,
      page: pageNum,
      limit: limitNum,
      summary,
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
    const isRestricted = isCostRestricted(req.user.role);
    if (isRestricted && doc.docType !== 'TAX_INV_RECEIPT') {
      throw createError(403, 'ตำแหน่งของท่านสามารถดูและพิมพ์ได้เฉพาะใบกำกับภาษี/ใบเสร็จรับเงินเท่านั้น');
    }
    if (req.user.role === 'MECHANIC' && doc.refType !== 'ServiceJob') {
      throw createError(403, 'ฝ่ายช่างสามารถดูได้เฉพาะใบเสร็จรับเงินของใบงานศูนย์บริการเท่านั้น');
    }

    let linkedDocs = [];
    if (!isRestricted) {
      const [children, parent] = await Promise.all([
        AccountingDoc.find({ refType: 'AccountingDoc', refId: doc._id })
          .select('docNo docType status grandTotal paidAmount issueDate')
          .sort({ createdAt: -1 })
          .lean(),
        doc.refType === 'AccountingDoc' && doc.refId
          ? AccountingDoc.findById(doc.refId)
              .select('docNo docType status grandTotal paidAmount issueDate')
              .lean()
          : Promise.resolve(null),
      ]);
      linkedDocs = [
        ...(parent ? [{ ...parent, relation: 'PARENT' }] : []),
        ...children.map((c) => ({ ...c, relation: 'CHILD' })),
      ];
    }

    res.json({
      success: true,
      data: sanitizeForRole({ ...doc, linkedDocs }, req.user.role),
    });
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
      markPaid,
      slipFileId = '',
      referenceNo = '',
      issueDate,
      dueDate,
      note = '',
    } = req.body;

    if (!ACCOUNTING_DOC_TYPES.includes(docType) || !DOC_PREFIXES[docType]) {
      throw createError(400, 'ประเภทเอกสารทางบัญชีไม่ถูกต้อง');
    }
    if (!partyName || !String(partyName).trim()) {
      throw createError(400, 'กรุณาระบุชื่อคู่ค้า / ลูกค้า / บริษัทไฟแนนซ์');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw createError(400, 'กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
    }

    const builtItems = items.map((i, idx) => {
      const description = String(i?.description || '').trim();
      if (!description) {
        throw createError(400, `กรุณาระบุรายละเอียดรายการที่ ${idx + 1}`);
      }
      const qty = Number(i.qty !== undefined && i.qty !== '' ? i.qty : 1);
      const unitPrice = Number(i.unitPrice !== undefined && i.unitPrice !== '' ? i.unitPrice : 0);
      const amount =
        i.amount !== undefined && i.amount !== '' ? Number(i.amount) : round2(qty * unitPrice);
      if (qty < 0 || unitPrice < 0 || amount < 0 || Number.isNaN(amount)) {
        throw createError(400, `จำนวนหรือราคาของรายการที่ ${idx + 1} ต้องไม่ติดลบ`);
      }
      return {
        description,
        qty,
        unitPrice: round2(unitPrice),
        amount: round2(amount),
      };
    });

    const rawTotal = round2(builtItems.reduce((s, i) => s + i.amount, 0));
    const vat = calculateVAT({ amount: rawTotal, vatMode, costBasis });
    const docNo = await generateDocNo(DOC_PREFIXES[docType]);

    // Respect explicit false from caller (fixes PV forced PAID even when markPaid unchecked)
    const isPaidNow = markPaid === undefined ? docType === 'PAYMENT_VOUCHER' : Boolean(markPaid);
    const resolvedIssueDate = parseThailandActionDate(issueDate);
    const resolvedDueDate = dueDate ? parseThailandDateEnd(dueDate) : undefined;
    const isOutDoc = ['PAYMENT_VOUCHER', 'AP_SUPPLIER', 'CREDIT_NOTE'].includes(docType);

    const doc = await AccountingDoc.create({
      docNo,
      docType,
      refType: String(refType || 'MANUAL').trim() || 'MANUAL',
      refId: refId || undefined,
      refDocNo: String(refDocNo || '').trim(),
      partyName: String(partyName).trim(),
      partyTaxId: String(partyTaxId || '').trim(),
      partyAddress: String(partyAddress || '').trim(),
      partyPhone: String(partyPhone || '').trim(),
      items: builtItems,
      vatMode,
      costBasis: Number(costBasis || 0),
      subtotal: vat.subtotal,
      vatAmount: vat.vatAmount,
      grandTotal: vat.grandTotal,
      paidAmount: isPaidNow ? vat.grandTotal : 0,
      paymentMethod: isPaidNow ? paymentMethod : paymentMethod || '',
      slipFileId: isPaidNow ? slipFileId : '',
      payments: isPaidNow
        ? [
            {
              amount: vat.grandTotal,
              method: paymentMethod || 'TRANSFER',
              paidAt: resolvedIssueDate,
              slipFileId: slipFileId || '',
              referenceNo: String(referenceNo || '').trim(),
              note: isOutDoc ? 'จ่ายเงินครบตามเอกสาร' : 'รับชำระเต็มจำนวน',
              recordedBy: req.user._id,
            },
          ]
        : [],
      status: isPaidNow ? 'PAID' : 'UNPAID',
      issueDate: resolvedIssueDate,
      dueDate: resolvedDueDate || undefined,
      note: String(note || '').trim(),
      issuedBy: req.user._id,
    });

    await logAudit({
      user: req.user,
      action: `CREATE_${docType}`,
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      after: {
        docType,
        partyName: doc.partyName,
        grandTotal: doc.grandTotal,
        vatMode,
        status: doc.status,
      },
    });

    if (!req.body.skipLedger) {
      await postManualAccountingDoc({
        doc,
        expenseAccountCode: req.body.expenseAccountCode || '5306',
        revenueAccountCode: req.body.revenueAccountCode || '4302',
        user: req.user,
      });
    }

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
    const {
      salesDealId,
      vatMode,
      paymentMethod = 'TRANSFER',
      issueDate,
      note = '',
    } = req.body;
    const deal = await SalesDeal.findById(salesDealId)
      .populate('customerId')
      .populate('vehicleId')
      .lean();
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status === 'CANCELLED') {
      throw createError(400, 'ไม่สามารถออกใบกำกับภาษีให้ใบขายที่ยกเลิกแล้วได้');
    }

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

    const v = deal.vehicleId || {};
    const items = [
      {
        description: `รถจักรยานยนต์ ${v.condition === 'NEW' ? 'ใหม่' : 'มือ 2'} ${v.brand || ''} ${
          v.modelSnapshot?.modelName || ''
        } ${v.modelSnapshot?.subModel || ''} สี${v.color || '-'} (VIN: ${v.vin || '-'} / เครื่อง: ${
          v.engineNo || '-'
        })`.replace(/\s+/g, ' '),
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
    if (Number(deal.discountAmount || 0) > 0) {
      items.push({
        description: `หัก ส่วนลดพิเศษ (ส่วนลด ${Number(deal.discountAmount).toLocaleString('th-TH', {
          minimumFractionDigits: 2,
        })} บาท — หักในยอดสุทธิแล้ว)`,
        qty: 1,
        unitPrice: 0,
        amount: 0,
      });
    }

    const rawTotal = Math.max(
      0,
      round2(
        Number(deal.vehiclePrice || 0) +
          (deal.bundledAccessories || []).reduce((s, a) => s + a.qty * a.unitPrice, 0) -
          Number(deal.discountAmount || 0)
      )
    );
    const effectiveVatMode =
      vatMode || (v.condition === 'USED' ? 'USED_MARGIN' : 'INCLUSIVE');
    const costBasis = v.condition === 'USED' ? Number(v.costSummary?.purchaseCost || 0) : 0;
    const vat = calculateVAT({ amount: rawTotal, vatMode: effectiveVatMode, costBasis });
    const resolvedIssueDate = parseThailandActionDate(issueDate);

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
          paidAt: resolvedIssueDate,
          note: `ออกใบกำกับภาษีจากใบขาย ${deal.docNo}`,
          recordedBy: req.user._id,
        },
      ],
      status: 'PAID',
      issueDate: resolvedIssueDate,
      note:
        String(note || '').trim() ||
        `อ้างอิงใบขาย ${deal.docNo}${
          effectiveVatMode === 'USED_MARGIN'
            ? ' (คำนวณ VAT รถมือ 2 จากส่วนต่างราคาขาย)'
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

    await postDealInvoiceVatReclass({
      deal,
      accDoc: doc,
      vehicleCondition: v.condition || 'NEW',
      user: req.user,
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
 * Record partial/full payment on AR_FINANCE, AP_SUPPLIER, AR_CLAIM, or UNPAID TAX_INV/PV
 */
async function recordSettlement(req, res, next) {
  try {
    const {
      amount,
      method = 'TRANSFER',
      paidAt,
      slipFileId = '',
      referenceNo = '',
      note = '',
    } = req.body;
    const payAmt = round2(amount || 0);
    if (payAmt <= 0) throw createError(400, 'กรุณาระบุจำนวนเงินรับ/จ่ายมากกว่า 0 บาท');

    const doc = await AccountingDoc.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารทางบัญชี');
    if (doc.status === 'VOID') throw createError(400, 'เอกสารนี้ถูกยกเลิก (VOID) แล้ว');
    if (doc.status === 'PAID') throw createError(400, 'เอกสารนี้ชำระครบถ้วนแล้ว');

    const currentPaid = round2(
      (doc.payments || [])
        .filter((p) => !p.isVoided)
        .reduce((s, p) => s + Number(p.amount || 0), 0)
    );
    const remaining = round2(doc.grandTotal - currentPaid);
    if (payAmt > remaining + 0.01) {
      throw createError(
        400,
        `จำนวนเงินเกินยอดคงค้าง (คงค้าง ${remaining.toLocaleString()} บาท)`
      );
    }

    const resolvedPaidAt = parseThailandActionDate(paidAt);

    // Create linked Payment Voucher first so we can bind its exact _id/docNo onto this payment row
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
            paidAt: resolvedPaidAt,
            slipFileId,
            referenceNo: String(referenceNo || '').trim(),
            note: String(note || '').trim(),
            recordedBy: req.user._id,
          },
        ],
        status: 'PAID',
        issueDate: resolvedPaidAt,
        note: `จ่ายชำระเจ้าหนี้ ${doc.docNo}${note ? ` — ${note}` : ''}`,
        issuedBy: req.user._id,
      });
    }

    doc.payments.push({
      amount: payAmt,
      method,
      paidAt: resolvedPaidAt,
      slipFileId,
      referenceNo: String(referenceNo || '').trim(),
      note: String(note || '').trim(),
      recordedBy: req.user._id,
      ...(createdPv ? { linkedPvId: createdPv._id, linkedPvDocNo: createdPv.docNo } : {}),
    });

    doc.paidAmount = round2(
      (doc.payments || [])
        .filter((p) => !p.isVoided)
        .reduce((s, p) => s + Number(p.amount || 0), 0)
    );
    doc.status = doc.paidAmount + 0.01 >= doc.grandTotal ? 'PAID' : 'PARTIAL';
    if (slipFileId) doc.slipFileId = slipFileId;
    await doc.save();

    await logAudit({
      user: req.user,
      action: 'RECORD_ACCOUNTING_SETTLEMENT',
      entity: 'AccountingDoc',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { payAmt, paidAmount: doc.paidAmount, status: doc.status, pvDocNo: createdPv?.docNo },
    });

    if (isLedgerActive()) {
      let isPartsPurchase = false;
      let linkedSalesDealId = doc.refType === 'SalesDeal' ? doc.refId : null;
      if (doc.docType === 'AP_SUPPLIER' && doc.refType === 'PurchaseAppraisal' && doc.refId) {
        const pa = await PurchaseAppraisal.findById(doc.refId).select('docType').lean();
        isPartsPurchase = pa?.docType === 'PARTS_PO';
      } else if (doc.docType === 'AR_FINANCE' && doc.refType === 'Delivery' && doc.refId) {
        const del = await Delivery.findById(doc.refId).select('salesDealId').lean();
        linkedSalesDealId = del?.salesDealId || null;
      }
      const pushedPay = doc.payments[doc.payments.length - 1];
      if (pushedPay) {
        await postAccountingSettlement({
          doc,
          payment: pushedPay,
          isPartsPurchase,
          salesDealId: linkedSalesDealId,
          commissionAmount: req.body.commissionAmount || 0,
          whtAmount: req.body.whtAmount || 0,
          user: req.user,
        });
      }
    }

    const isOut = ['PAYMENT_VOUCHER', 'AP_SUPPLIER', 'CREDIT_NOTE'].includes(doc.docType);
    res.json({
      success: true,
      message: `บันทึกยอด${isOut ? 'จ่ายเงิน' : 'รับเงิน'} ${payAmt.toLocaleString()} บาท เรียบร้อยแล้ว${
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
 * MANAGEMENT voids directly; ACCOUNTING submits voidRequest to Approval Center.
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

    await ensureCanVoidDoc(doc);

    const beforeStatus = doc.status;

    if (req.user.role === 'MANAGEMENT') {
      doc.status = 'VOID';
      doc.voidReason = String(reason).trim();
      doc.voidedBy = req.user._id;
      doc.voidedAt = new Date();
      doc.voidRequest = { ...(doc.voidRequest || {}), status: 'NONE' };
      await doc.save();

      const effects = await applyVoidSideEffects(doc, req.user);

      await logAudit({
        user: req.user,
        action: 'VOID_ACCOUNTING_DOC',
        entity: 'AccountingDoc',
        entityId: doc._id,
        docNo: doc.docNo,
        before: { status: beforeStatus },
        after: { status: 'VOID', voidReason: doc.voidReason, effects },
        note: doc.voidReason,
      });

      const extraNotes = [];
      if (effects.reversedApDocNo) extraNotes.push(`คืนยอดค้างจ่ายกลับที่ ${effects.reversedApDocNo}`);
      if (effects.reopenedJobNo) extraNotes.push(`เปิดใบงาน ${effects.reopenedJobNo} กลับเป็น QC ผ่าน`);

      return res.json({
        success: true,
        message: `ยกเลิกเอกสาร (VOID) เลขที่ ${doc.docNo} เรียบร้อยแล้ว${
          extraNotes.length ? ` (${extraNotes.join(', ')})` : ''
        }`,
        data: doc,
      });
    }

    if (doc.voidRequest?.status === 'PENDING') {
      throw createError(400, 'เอกสารนี้ส่งคำขออนุมัติ VOID ไปแล้ว กรุณารอฝ่ายบริหารพิจารณา');
    }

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

function blockDeleteDoc(req, res) {
  return res.status(405).json({
    success: false,
    message:
      'ห้ามลบเอกสารทางการเงินออกจากฐานข้อมูล กรุณาใช้ฟังก์ชันยกเลิกเอกสาร (VOID) พร้อมระบุเหตุผล',
  });
}

/**
 * Doc 3 Verification & Tax Invoice Queue (includes both ACTIVE and COMPLETED deals!)
 */
async function listDealsVerification(req, res, next) {
  try {
    const {
      search,
      dealStatus = 'ALL', // 'ALL' | 'ACTIVE' | 'COMPLETED'
      settlementStatus,
      invoiceStatus, // '' | 'ISSUED' | 'NOT_ISSUED'
      saleType,
      page = 1,
      limit = 20,
    } = req.query;

    const invoicedIds = await AccountingDoc.distinct('refId', {
      docType: 'TAX_INV_RECEIPT',
      refType: 'SalesDeal',
      status: { $ne: 'VOID' },
      refId: { $ne: null },
    });

    const filter = {
      status:
        dealStatus === 'ACTIVE' || dealStatus === 'COMPLETED'
          ? dealStatus
          : { $in: ['ACTIVE', 'COMPLETED'] },
    };
    if (settlementStatus) filter.settlementStatus = settlementStatus;
    if (saleType) filter.saleType = saleType;
    if (invoiceStatus === 'ISSUED') filter._id = { $in: invoicedIds };
    else if (invoiceStatus === 'NOT_ISSUED') filter._id = { $nin: invoicedIds };

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(search), 'i');
      const [custIds, vehIds] = await Promise.all([
        Customer.find({ $or: [{ fullName: rx }, { phone: rx }, { idCardOrTaxId: rx }] })
          .select('_id')
          .lean(),
        Vehicle.find({
          $or: [{ vin: rx }, { licensePlate: rx }, { 'modelSnapshot.modelName': rx }],
        })
          .select('_id')
          .lean(),
      ]);
      filter.$or = [
        { docNo: rx },
        { customerId: { $in: custIds.map((c) => c._id) } },
        { vehicleId: { $in: vehIds.map((v) => v._id) } },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [deals, total, allActivePending, verifiedNoInvCount, completedNoInvCount, totalNonCancelled] =
      await Promise.all([
        SalesDeal.find(filter)
          .populate('customerId', 'fullName phone idCardOrTaxId')
          .populate(
            'vehicleId',
            'vin engineNo brand modelSnapshot color condition status licensePlate year costSummary'
          )
          .populate('financeInfo.financeCompanyId', 'name')
          .populate('salesPersonId', 'fullName')
          .populate('verifiedBy', 'fullName')
          .sort({ settlementStatus: 1, createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
        SalesDeal.countDocuments(filter),
        SalesDeal.find({ status: 'ACTIVE', settlementStatus: { $ne: 'PAYMENT_VERIFIED' } })
          .select(
            'saleType vehiclePrice bundledAccessories discountAmount discountApprovalStatus tradeInValue financeInfo.downPayment payments status settlementStatus'
          )
          .lean(),
        SalesDeal.countDocuments({
          status: { $in: ['ACTIVE', 'COMPLETED'] },
          settlementStatus: 'PAYMENT_VERIFIED',
          _id: { $nin: invoicedIds },
        }),
        SalesDeal.countDocuments({
          status: 'COMPLETED',
          _id: { $nin: invoicedIds },
        }),
        SalesDeal.countDocuments({ status: { $in: ['ACTIVE', 'COMPLETED'] } }),
      ]);

    const pageDealIds = deals.map((d) => d._id);
    const invDocs = pageDealIds.length
      ? await AccountingDoc.find({
          docType: 'TAX_INV_RECEIPT',
          refType: 'SalesDeal',
          refId: { $in: pageDealIds },
          status: { $ne: 'VOID' },
        })
          .select('docNo refId issueDate grandTotal vatMode status')
          .lean()
      : [];
    const invMap = new Map(invDocs.map((inv) => [String(inv.refId), inv]));

    const enriched = deals.map((d) => ({
      ...d,
      metrics: buildDealPaymentMetrics(d),
      existingInvoice: invMap.get(String(d._id)) || null,
    }));

    const readyToVerify = allActivePending.filter((d) => buildDealPaymentMetrics(d).canVerify).length;

    res.json({
      success: true,
      data: sanitizeForRole(enriched, req.user.role),
      total,
      page: pageNum,
      limit: limitNum,
      summary: {
        total: totalNonCancelled,
        pendingVerify: allActivePending.length,
        readyToVerify,
        verifiedNoInvoice: verifiedNoInvCount,
        completedNoInvoice: completedNoInvCount,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Daily Cash & Bank Reconciliation Report (Thailand UTC+7 boundaries, exact per-payment deduplication)
 */
async function getDailyReconciliation(req, res, next) {
  try {
    const rawDate = String(req.query.date || '').trim();
    const dateStr = DATE_ONLY_RX.test(rawDate) ? rawDate : getThailandDateStr();
    const startTh = new Date(`${dateStr}T00:00:00+07:00`);
    const endTh = new Date(`${dateStr}T23:59:59.999+07:00`);
    const startMs = startTh.getTime();
    const endMs = endTh.getTime();

    const [accDocs, deals] = await Promise.all([
      AccountingDoc.find({
        status: { $ne: 'VOID' },
        'payments.paidAt': { $gte: startTh, $lte: endTh },
      })
        .select('docNo docType refType refId refDocNo partyName payments')
        .lean(),
      SalesDeal.find({
        status: { $ne: 'CANCELLED' },
        'payments.paidAt': { $gte: startTh, $lte: endTh },
      })
        .populate('customerId', 'fullName')
        .select('docNo customerId payments')
        .lean(),
    ]);

    // Track PV IDs counted today and exact per-payment linkedPvIds across AP_SUPPLIER docs
    const pvDocsToday = accDocs.filter((d) => d.docType === 'PAYMENT_VOUCHER');
    const pvIdsToday = new Set(pvDocsToday.map((d) => String(d._id)));
    const linkedPvIdsOnAp = new Set();
    for (const d of accDocs) {
      if (d.docType !== 'AP_SUPPLIER') continue;
      for (const p of d.payments || []) {
        if (!p.isVoided && p.linkedPvId) linkedPvIdsOnAp.add(String(p.linkedPvId));
      }
    }

    // Pool of legacy PVs (not explicitly linked via linkedPvId) to deduplicate 1-for-1 instead of dropping whole AP doc
    const legacyPvPoolByAp = new Map();
    for (const pv of pvDocsToday) {
      if (pv.refType === 'AccountingDoc' && pv.refId && !linkedPvIdsOnAp.has(String(pv._id))) {
        const key = String(pv.refId);
        if (!legacyPvPoolByAp.has(key)) legacyPvPoolByAp.set(key, []);
        for (const p of pv.payments || []) {
          if (p.isVoided) continue;
          const t = new Date(p.paidAt).getTime();
          if (t >= startMs && t <= endMs) {
            legacyPvPoolByAp.get(key).push({
              amount: Number(p.amount || 0),
              method: p.method || 'TRANSFER',
              used: false,
            });
          }
        }
      }
    }

    // Pool of AR_FINANCE payouts counted today to avoid double-counting against SalesDeal FINANCE_PAYOUT
    const arFinancePool = [];
    for (const d of accDocs) {
      if (d.docType !== 'AR_FINANCE') continue;
      for (const p of d.payments || []) {
        if (p.isVoided) continue;
        const t = new Date(p.paidAt).getTime();
        if (t >= startMs && t <= endMs) {
          arFinancePool.push({
            refDocNo: String(d.refDocNo || ''),
            amount: Number(p.amount || 0),
            used: false,
          });
        }
      }
    }

    const inflows = [];
    const outflows = [];
    const byMethodIn = { CASH: 0, TRANSFER: 0, QR: 0, CARD: 0, CHEQUE: 0 };
    const byMethodOut = { CASH: 0, TRANSFER: 0, QR: 0, CARD: 0, CHEQUE: 0 };

    for (const d of accDocs) {
      // Skip SalesDeal tax invoices because cash receipts live in SalesDeal.payments & AR_FINANCE
      if (d.docType === 'TAX_INV_RECEIPT' && d.refType === 'SalesDeal') continue;

      const isOut = ['PAYMENT_VOUCHER', 'AP_SUPPLIER', 'CREDIT_NOTE'].includes(d.docType);
      const legacyPool = d.docType === 'AP_SUPPLIER' ? legacyPvPoolByAp.get(String(d._id)) : null;

      for (const p of d.payments || []) {
        if (p.isVoided) continue;
        const t = new Date(p.paidAt).getTime();
        if (t < startMs || t > endMs) continue;

        if (d.docType === 'AP_SUPPLIER') {
          if (p.linkedPvId && pvIdsToday.has(String(p.linkedPvId))) continue;
          if (!p.linkedPvId && legacyPool) {
            const match = legacyPool.find(
              (item) =>
                !item.used &&
                Math.abs(item.amount - Number(p.amount || 0)) <= 0.01 &&
                item.method === (p.method || 'TRANSFER')
            );
            if (match) {
              match.used = true;
              continue;
            }
          }
        }

        const entry = {
          kind: 'ACCOUNTING_DOC',
          docId: String(d._id),
          source: d.docType,
          docNo: d.docNo,
          partyName: d.partyName,
          amount: Number(p.amount || 0),
          method: p.method || 'TRANSFER',
          paidAt: p.paidAt,
          referenceNo: p.referenceNo || '',
          slipFileId: p.slipFileId || '',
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

    for (const deal of deals) {
      for (const p of deal.payments || []) {
        const t = new Date(p.paidAt).getTime();
        if (t < startMs || t > endMs) continue;

        // Avoid double-counting FINANCE_PAYOUT if already recorded in AR_FINANCE on the same day
        if (p.type === 'FINANCE_PAYOUT' && deal.docNo) {
          const arMatch = arFinancePool.find(
            (item) =>
              !item.used &&
              item.refDocNo.includes(deal.docNo) &&
              Math.abs(item.amount - Number(p.amount || 0)) <= 0.01
          );
          if (arMatch) {
            arMatch.used = true;
            continue;
          }
        }

        const entry = {
          kind: 'SALES_DEAL',
          docId: String(deal._id),
          source: `DEAL_${p.type}`,
          docNo: deal.docNo,
          partyName: deal.customerId?.fullName || 'ลูกค้า',
          amount: Number(p.amount || 0),
          method: p.method || 'TRANSFER',
          paidAt: p.paidAt,
          referenceNo: p.referenceNo || '',
          slipFileId: p.slipFileId || '',
          note: p.note || '',
        };
        inflows.push(entry);
        byMethodIn[entry.method] = round2((byMethodIn[entry.method] || 0) + entry.amount);
      }
    }

    inflows.sort((a, b) => new Date(a.paidAt) - new Date(b.paidAt));
    outflows.sort((a, b) => new Date(a.paidAt) - new Date(b.paidAt));

    const totalIn = round2(inflows.reduce((s, r) => s + r.amount, 0));
    const totalOut = round2(outflows.reduce((s, r) => s + r.amount, 0));
    const byMethodNet = {};
    for (const k of Object.keys(byMethodIn)) {
      byMethodNet[k] = round2((byMethodIn[k] || 0) - (byMethodOut[k] || 0));
    }

    res.json({
      success: true,
      data: {
        date: dateStr,
        totalIn,
        totalOut,
        netCashflow: round2(totalIn - totalOut),
        byMethodIn,
        byMethodOut,
        byMethodNet,
        inflows,
        outflows,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Monthly Output VAT Report (รายงานภาษีขาย ภ.พ.30)
 */
async function getVatReport(req, res, next) {
  try {
    const { month, includeVoid = '1', includeNoVat = '0' } = req.query;
    const { month: resolvedMonth, start, end } = getThailandMonthRange(month);
    const showVoid = includeVoid !== '0' && includeVoid !== 'false';
    const showNoVat = includeNoVat === '1' || includeNoVat === 'true';

    const docs = await AccountingDoc.find({
      docType: { $in: ['TAX_INV_RECEIPT', 'CREDIT_NOTE'] },
      issueDate: { $gte: start, $lte: end },
    })
      .select(
        'docNo docType refDocNo issueDate partyName partyTaxId vatMode costBasis subtotal vatAmount grandTotal status voidReason note'
      )
      .sort({ issueDate: 1, docNo: 1 })
      .lean();

    const summary = {
      month: resolvedMonth,
      invoiceCount: 0,
      creditNoteCount: 0,
      voidCount: 0,
      usedMarginCount: 0,
      usedMarginVat: 0,
      noVatCount: 0,
      noVatTotal: 0,
      salesSubtotal: 0,
      salesVat: 0,
      salesGrandTotal: 0,
      creditSubtotal: 0,
      creditVat: 0,
      creditGrandTotal: 0,
      netSubtotal: 0,
      netVat: 0,
      netGrandTotal: 0,
    };

    const rows = [];
    for (const d of docs) {
      const isVoid = d.status === 'VOID';
      const isCn = d.docType === 'CREDIT_NOTE';
      const isNoVat = d.vatMode === 'NO_VAT';

      if (isNoVat && !isVoid) {
        summary.noVatCount += 1;
        summary.noVatTotal = round2(summary.noVatTotal + Number(d.grandTotal || 0) * (isCn ? -1 : 1));
      }
      if (isNoVat && !showNoVat) continue;

      if (isVoid) {
        summary.voidCount += 1;
        if (!showVoid) continue;
      } else if (isCn) {
        summary.creditNoteCount += 1;
        summary.creditSubtotal = round2(summary.creditSubtotal + Number(d.subtotal || 0));
        summary.creditVat = round2(summary.creditVat + Number(d.vatAmount || 0));
        summary.creditGrandTotal = round2(summary.creditGrandTotal + Number(d.grandTotal || 0));
      } else {
        summary.invoiceCount += 1;
        summary.salesSubtotal = round2(summary.salesSubtotal + Number(d.subtotal || 0));
        summary.salesVat = round2(summary.salesVat + Number(d.vatAmount || 0));
        summary.salesGrandTotal = round2(summary.salesGrandTotal + Number(d.grandTotal || 0));
        if (d.vatMode === 'USED_MARGIN') {
          summary.usedMarginCount += 1;
          summary.usedMarginVat = round2(summary.usedMarginVat + Number(d.vatAmount || 0));
        }
      }

      const sign = isCn ? -1 : 1;
      rows.push({
        _id: d._id,
        docNo: d.docNo,
        docType: d.docType,
        refDocNo: d.refDocNo || '',
        issueDate: d.issueDate,
        partyName: d.partyName,
        partyTaxId: d.partyTaxId || '',
        vatMode: d.vatMode,
        status: d.status,
        isVoid,
        isCreditNote: isCn,
        subtotal: isVoid ? 0 : round2(Number(d.subtotal || 0) * sign),
        vatAmount: isVoid ? 0 : round2(Number(d.vatAmount || 0) * sign),
        grandTotal: isVoid ? 0 : round2(Number(d.grandTotal || 0) * sign),
        originalGrandTotal: round2(Number(d.grandTotal || 0)),
        voidReason: d.voidReason || '',
        note: d.note || '',
      });
    }

    summary.netSubtotal = round2(summary.salesSubtotal - summary.creditSubtotal);
    summary.netVat = round2(summary.salesVat - summary.creditVat);
    summary.netGrandTotal = round2(summary.salesGrandTotal - summary.creditGrandTotal);

    res.json({
      success: true,
      data: sanitizeForRole({ month: resolvedMonth, rows, summary }, req.user.role),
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
    if (!['MANAGEMENT', 'ACCOUNTING'].includes(req.user.role)) {
      throw createError(403, 'ไม่มีสิทธิ์เข้าถึงรายงานต้นทุนและกำไรสุทธิรายคัน (เฉพาะฝ่ายบริหารและฝ่ายบัญชี)');
    }

    const { search, condition, saleType, dateFrom, dateTo, page = 1, limit = 50 } = req.query;
    const filter = { status: { $ne: 'CANCELLED' } };

    if (saleType) filter.saleType = saleType;
    if (dateFrom || dateTo) {
      const range = {};
      const start = parseThailandDateStart(dateFrom);
      const end = parseThailandDateEnd(dateTo);
      if (start) range.$gte = start;
      if (end) range.$lte = end;
      if (Object.keys(range).length > 0) filter.createdAt = range;
    }

    if (condition) {
      const vehIdsByCond = await Vehicle.find({ condition }).select('_id').lean();
      filter.vehicleId = { $in: vehIdsByCond.map((v) => v._id) };
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(search), 'i');
      const [custIds, vehIds] = await Promise.all([
        Customer.find({ $or: [{ fullName: rx }, { phone: rx }] }).select('_id').lean(),
        Vehicle.find({
          $or: [{ vin: rx }, { licensePlate: rx }, { brand: rx }, { 'modelSnapshot.modelName': rx }],
        })
          .select('_id')
          .lean(),
      ]);
      filter.$or = [
        { docNo: rx },
        { customerId: { $in: custIds.map((c) => c._id) } },
        { vehicleId: { $in: vehIds.map((v) => v._id) } },
      ];
    }

    const allDeals = await SalesDeal.find(filter)
      .populate('customerId', 'fullName')
      .populate(
        'vehicleId',
        'vin brand modelSnapshot color condition costSummary sellingPrice status licensePlate'
      )
      .sort({ createdAt: -1 })
      .lean();

    const allRows = allDeals.map((d) => {
      const purchaseCost = Number(d.costingSnapshot?.purchaseCost || 0);
      const reconCost = round2(
        Number(d.costingSnapshot?.reconPartsCost || 0) +
          Number(d.costingSnapshot?.reconLaborCost || 0)
      );
      const accessoryCost = round2(
        Number(d.costingSnapshot?.accessoryCost || 0) +
          Number(d.costingSnapshot?.bundledAccessoryCost || 0)
      );
      const totalCost = Number(d.costingSnapshot?.totalCost || 0);
      const totalRevenue = Number(d.costingSnapshot?.totalRevenue || 0);
      const netProfit = Number(d.costingSnapshot?.netProfit || 0);
      const marginPct = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;

      return {
        dealId: d._id,
        docNo: d.docNo,
        createdAt: d.createdAt,
        customerName: d.customerId?.fullName || '-',
        vin: d.vehicleId?.vin || '-',
        licensePlate: d.vehicleId?.licensePlate || '',
        vehicleLabel: d.vehicleId
          ? `${d.vehicleId.brand} ${d.vehicleId.modelSnapshot?.modelName || ''}${
              d.vehicleId.modelSnapshot?.subModel ? ' ' + d.vehicleId.modelSnapshot.subModel : ''
            } (${d.vehicleId.color || '-'})`
          : '-',
        condition: d.vehicleId?.condition || '-',
        saleType: d.saleType,
        settlementStatus: d.settlementStatus,
        status: d.status,
        purchaseCost,
        reconCost,
        accessoryCost,
        totalCost,
        totalRevenue,
        netProfit,
        marginPct,
      };
    });

    const totals = allRows.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        newCount: acc.newCount + (r.condition === 'NEW' ? 1 : 0),
        usedCount: acc.usedCount + (r.condition === 'USED' ? 1 : 0),
        lossCount: acc.lossCount + (r.netProfit < 0 ? 1 : 0),
        totalPurchaseCost: round2(acc.totalPurchaseCost + r.purchaseCost),
        totalReconCost: round2(acc.totalReconCost + r.reconCost),
        totalAccessoryCost: round2(acc.totalAccessoryCost + r.accessoryCost),
        totalCost: round2(acc.totalCost + r.totalCost),
        totalRevenue: round2(acc.totalRevenue + r.totalRevenue),
        netProfit: round2(acc.netProfit + r.netProfit),
      }),
      {
        count: 0,
        newCount: 0,
        usedCount: 0,
        lossCount: 0,
        totalPurchaseCost: 0,
        totalReconCost: 0,
        totalAccessoryCost: 0,
        totalCost: 0,
        totalRevenue: 0,
        netProfit: 0,
      }
    );
    totals.avgProfit = totals.count > 0 ? round2(totals.netProfit / totals.count) : 0;
    totals.avgMarginPct =
      totals.totalRevenue > 0 ? round2((totals.netProfit / totals.totalRevenue) * 100) : 0;

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(2000, Math.max(1, Number(limit) || 50));
    const startIdx = (pageNum - 1) * limitNum;
    const rows = allRows.slice(startIdx, startIdx + limitNum);

    res.json({
      success: true,
      data: { rows, totals, total: allRows.length, page: pageNum, limit: limitNum },
    });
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
  listDealsVerification,
  getDailyReconciliation,
  getVatReport,
  getUnitProfitReport,
  ensureCanVoidDoc,
  applyVoidSideEffects,
  getThailandDateStr,
  getThailandMonthStr,
};
