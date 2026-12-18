const Account = require('../models/Account');
const JournalEntry = require('../models/JournalEntry');
const AccountingDoc = require('../models/AccountingDoc');
const Vehicle = require('../models/Vehicle');
const Product = require('../models/Product');
const SalesDeal = require('../models/SalesDeal');
const Delivery = require('../models/Delivery');
const FinanceCompany = require('../models/FinanceCompany');
const Setting = require('../models/Setting');
const {
  ACCOUNT_CATEGORIES,
  ACCOUNT_SUB_CATEGORIES,
  DEFAULT_SHOP_PROFILE,
} = require('../config/constants');
const { calculateVAT, round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');
const {
  ensureDefaultAccounts,
  clearAccountCache,
  getThailandDateStr,
  getThailandMonthStr,
  parseThailandDateStart,
  parseThailandDateEnd,
  parseThailandActionDate,
  postJournalEntry,
  voidJournalEntry,
  aggregateAccountTotals,
} = require('../services/ledgerService');

function escapeRegex(str) {
  return String(str || '')
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getNormalBalanceForCategory(category, subCategory) {
  if (category === 'ASSET' || category === 'EXPENSE') return 'DEBIT';
  if (category === 'EQUITY' && subCategory === 'OWNER_DRAWING') return 'DEBIT';
  return 'CREDIT';
}

function calcSignedBalance(normalBalance, debit, credit) {
  return normalBalance === 'DEBIT'
    ? round2(Number(debit || 0) - Number(credit || 0))
    : round2(Number(credit || 0) - Number(debit || 0));
}

function resolvePeriodRange({ dateFrom, dateTo, month, year }) {
  if (year && /^\d{4}$/.test(String(year).trim())) {
    const y = String(year).trim();
    return {
      dateFrom: `${y}-01-01`,
      dateTo: `${y}-12-31`,
      start: parseThailandDateStart(`${y}-01-01`),
      end: parseThailandDateEnd(`${y}-12-31`),
    };
  }
  if (month && /^\d{4}-\d{2}$/.test(String(month).trim())) {
    const [y, m] = String(month).trim().split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    const dd = String(lastDay).padStart(2, '0');
    return {
      dateFrom: `${y}-${mm}-01`,
      dateTo: `${y}-${mm}-${dd}`,
      start: parseThailandDateStart(`${y}-${mm}-01`),
      end: parseThailandDateEnd(`${y}-${mm}-${dd}`),
    };
  }
  const fromStr = dateFrom ? String(dateFrom).trim() : `${getThailandMonthStr()}-01`;
  const toStr = dateTo ? String(dateTo).trim() : getThailandDateStr();
  return {
    dateFrom: fromStr,
    dateTo: toStr,
    start: parseThailandDateStart(fromStr),
    end: parseThailandDateEnd(toStr),
  };
}

// ============================================================================
// 1. Chart of Accounts (ผังบัญชี 5 หมวด)
// ============================================================================
async function listAccounts(req, res, next) {
  try {
    const { category, subCategory, search, includeInactive = '0', asOf } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (subCategory) filter.subCategory = subCategory;
    if (includeInactive !== '1' && includeInactive !== 'true') filter.isActive = true;
    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ code: rx }, { name: rx }, { description: rx }];
    }

    const asOfEnd = asOf ? parseThailandDateEnd(asOf) : null;
    const [accounts, totalsByCode, allAccounts] = await Promise.all([
      Account.find(filter).sort({ code: 1 }).lean(),
      aggregateAccountTotals({ dateTo: asOfEnd }),
      Account.find().select('code category subCategory normalBalance').lean(),
    ]);

    const enriched = accounts.map((a) => {
      const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
      return {
        ...a,
        totalDebit: t.debit,
        totalCredit: t.credit,
        balance: calcSignedBalance(a.normalBalance, t.debit, t.credit),
      };
    });

    const summary = {
      count: enriched.length,
      asset: 0,
      liability: 0,
      ownerCapital: 0,
      ownerDrawing: 0,
      revenue: 0,
      expense: 0,
      totalDebit: 0,
      totalCredit: 0,
    };
    for (const a of allAccounts) {
      const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
      const bal = calcSignedBalance(a.normalBalance, t.debit, t.credit);
      summary.totalDebit = round2(summary.totalDebit + t.debit);
      summary.totalCredit = round2(summary.totalCredit + t.credit);
      if (a.category === 'ASSET') summary.asset = round2(summary.asset + bal);
      else if (a.category === 'LIABILITY') summary.liability = round2(summary.liability + bal);
      else if (a.category === 'EQUITY') {
        if (a.normalBalance === 'DEBIT') summary.ownerDrawing = round2(summary.ownerDrawing + bal);
        else summary.ownerCapital = round2(summary.ownerCapital + bal);
      } else if (a.category === 'REVENUE') summary.revenue = round2(summary.revenue + bal);
      else if (a.category === 'EXPENSE') summary.expense = round2(summary.expense + bal);
    }
    summary.netProfit = round2(summary.revenue - summary.expense);
    summary.equityNet = round2(summary.ownerCapital - summary.ownerDrawing + summary.netProfit);

    res.json({ success: true, data: enriched, summary });
  } catch (err) {
    next(err);
  }
}

async function createAccount(req, res, next) {
  try {
    const { code, name, category, subCategory, normalBalance, description = '' } = req.body;
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || '').trim();
    if (!/^[0-9A-Z-]{3,16}$/.test(cleanCode)) {
      throw createError(400, 'รหัสบัญชีต้องยาว 3–16 ตัวอักษร (ใช้ตัวเลข/ตัวอักษรภาษาอังกฤษเท่านั้น เช่น 5307 หรือ 1102-1)');
    }
    if (!cleanName) throw createError(400, 'กรุณาระบุชื่อบัญชี');
    if (!ACCOUNT_CATEGORIES.includes(category)) throw createError(400, 'หมวดบัญชีไม่ถูกต้อง');
    if (!ACCOUNT_SUB_CATEGORIES.includes(subCategory)) throw createError(400, 'หมวดหมู่ย่อยของบัญชีไม่ถูกต้อง');

    const exists = await Account.exists({ code: cleanCode });
    if (exists) throw createError(409, `รหัสบัญชี "${cleanCode}" มีอยู่ในผังบัญชีแล้ว`);

    const resolvedNormal =
      normalBalance === 'DEBIT' || normalBalance === 'CREDIT'
        ? normalBalance
        : getNormalBalanceForCategory(category, subCategory);

    const acc = await Account.create({
      code: cleanCode,
      name: cleanName,
      category,
      subCategory,
      normalBalance: resolvedNormal,
      isSystemAccount: false,
      isActive: true,
      description: String(description || '').trim(),
    });
    clearAccountCache();

    await logAudit({
      user: req.user,
      action: 'CREATE_ACCOUNT',
      entity: 'Account',
      entityId: acc._id,
      docNo: acc.code,
      after: { code: acc.code, name: acc.name, category: acc.category, subCategory: acc.subCategory },
    });

    res.status(201).json({
      success: true,
      message: `เพิ่มบัญชี ${acc.code} - ${acc.name} เรียบร้อยแล้ว`,
      data: acc,
    });
  } catch (err) {
    next(err);
  }
}

async function updateAccount(req, res, next) {
  try {
    const acc = await Account.findById(req.params.id);
    if (!acc) throw createError(404, 'ไม่พบบัญชีที่ต้องการแก้ไข');

    const { name, description, isActive } = req.body;
    if (acc.isSystemAccount && isActive === false) {
      throw createError(400, 'ไม่สามารถปิดใช้งานบัญชีระบบหลักของผังบัญชีได้');
    }

    const before = { name: acc.name, description: acc.description, isActive: acc.isActive };
    if (name !== undefined && String(name).trim()) acc.name = String(name).trim();
    if (description !== undefined) acc.description = String(description || '').trim();
    if (!acc.isSystemAccount && isActive !== undefined) acc.isActive = Boolean(isActive);
    await acc.save();
    clearAccountCache();

    await logAudit({
      user: req.user,
      action: 'UPDATE_ACCOUNT',
      entity: 'Account',
      entityId: acc._id,
      docNo: acc.code,
      before,
      after: { name: acc.name, description: acc.description, isActive: acc.isActive },
    });

    res.json({ success: true, message: `อัปเดตบัญชี ${acc.code} เรียบร้อยแล้ว`, data: acc });
  } catch (err) {
    next(err);
  }
}

async function deleteAccount(req, res, next) {
  try {
    const acc = await Account.findById(req.params.id);
    if (!acc) throw createError(404, 'ไม่พบบัญชี');
    if (acc.isSystemAccount) {
      throw createError(400, 'ห้ามลบบัญชีระบบหลักของผังบัญชี BW MOTOR');
    }
    const used = await JournalEntry.exists({ 'lines.accountCode': acc.code });
    if (used) {
      throw createError(400, 'บัญชีนี้มีรายการบันทึกในสมุดรายวันแล้ว ไม่สามารถลบได้ (แนะนำให้ปิดใช้งานแทน)');
    }
    await acc.deleteOne();
    clearAccountCache();

    await logAudit({
      user: req.user,
      action: 'DELETE_ACCOUNT',
      entity: 'Account',
      entityId: acc._id,
      docNo: acc.code,
      before: { code: acc.code, name: acc.name },
    });

    res.json({ success: true, message: `ลบบัญชีย่อย ${acc.code} เรียบร้อยแล้ว` });
  } catch (err) {
    next(err);
  }
}

async function seedAccountsEndpoint(req, res, next) {
  try {
    await ensureDefaultAccounts();
    res.json({ success: true, message: 'ตรวจสอบและสร้างผังบัญชีมาตรฐาน 5 หมวดครบถ้วนแล้ว' });
  } catch (err) {
    next(err);
  }
}

/**
 * General Ledger Drill-Down for a specific account code
 */
async function getAccountLedger(req, res, next) {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const account = await Account.findOne({ code }).lean();
    if (!account) throw createError(404, `ไม่พบรหัสบัญชี ${code}`);

    const { dateFrom, dateTo } = req.query;
    const start = parseThailandDateStart(dateFrom);
    const end = parseThailandDateEnd(dateTo);

    let openingBalance = 0;
    if (start) {
      const openTotals = await aggregateAccountTotals({ dateTo: new Date(start.getTime() - 1) });
      const ot = openTotals.get(code) || { debit: 0, credit: 0 };
      openingBalance = calcSignedBalance(account.normalBalance, ot.debit, ot.credit);
    }

    const filter = { 'lines.accountCode': code };
    if (start || end) {
      filter.entryDate = {};
      if (start) filter.entryDate.$gte = start;
      if (end) filter.entryDate.$lte = end;
    }

    const entries = await JournalEntry.find(filter)
      .populate('createdBy', 'fullName')
      .sort({ entryDate: 1, createdAt: 1 })
      .lean();

    let running = openingBalance;
    let periodDebit = 0;
    let periodCredit = 0;
    const rows = [];

    for (const e of entries) {
      for (const l of e.lines || []) {
        if (l.accountCode !== code) continue;
        const dr = round2(l.debit || 0);
        const cr = round2(l.credit || 0);
        periodDebit = round2(periodDebit + dr);
        periodCredit = round2(periodCredit + cr);
        running =
          account.normalBalance === 'DEBIT'
            ? round2(running + dr - cr)
            : round2(running + cr - dr);
        rows.push({
          entryId: e._id,
          entryNo: e.entryNo,
          entryDate: e.entryDate,
          entryType: e.entryType,
          status: e.status,
          refDocNo: e.refDocNo,
          partyName: e.partyName,
          description: l.memo || e.description,
          debit: dr,
          credit: cr,
          runningBalance: running,
          createdBy: e.createdBy?.fullName || '-',
        });
      }
    }

    res.json({
      success: true,
      data: {
        account,
        dateFrom: dateFrom || '',
        dateTo: dateTo || '',
        openingBalance,
        periodDebit,
        periodCredit,
        closingBalance: running,
        rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// 2. Journal Entries & Manual Recording (สมุดรายวัน / ค่าใช้จ่าย / ค่าคอม / เงินทุน)
// ============================================================================
async function listEntries(req, res, next) {
  try {
    const {
      search,
      entryType,
      accountCode,
      paymentChannel,
      status,
      dateFrom,
      dateTo,
      page = 1,
      limit = 30,
    } = req.query;

    const filter = {};
    if (entryType) filter.entryType = entryType;
    if (paymentChannel) filter.paymentChannel = paymentChannel;
    if (status) filter.status = status;
    if (accountCode) filter['lines.accountCode'] = String(accountCode).trim().toUpperCase();
    if (dateFrom || dateTo) {
      filter.entryDate = {};
      const s = parseThailandDateStart(dateFrom);
      const e = parseThailandDateEnd(dateTo);
      if (s) filter.entryDate.$gte = s;
      if (e) filter.entryDate.$lte = e;
    }
    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { entryNo: rx },
        { description: rx },
        { refDocNo: rx },
        { partyName: rx },
        { 'lines.accountName': rx },
        { 'lines.accountCode': rx },
      ];
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(200, Math.max(1, Number(limit) || 30));
    const skip = (pageNum - 1) * limitNum;

    const [items, total, agg] = await Promise.all([
      JournalEntry.find(filter)
        .populate('createdBy', 'fullName')
        .populate('voidedBy', 'fullName')
        .populate('salesDealId', 'docNo')
        .populate('vehicleId', 'vin brand modelSnapshot')
        .populate('reversedByEntryId', 'entryNo')
        .populate('reversesEntryId', 'entryNo')
        .sort({ entryDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      JournalEntry.countDocuments(filter),
      JournalEntry.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            sumDebit: { $sum: { $cond: [{ $eq: ['$status', 'POSTED'] }, '$totalDebit', 0] } },
            sumCredit: { $sum: { $cond: [{ $eq: ['$status', 'POSTED'] }, '$totalCredit', 0] } },
            postedCount: { $sum: { $cond: [{ $eq: ['$status', 'POSTED'] }, 1, 0] } },
            voidedCount: { $sum: { $cond: [{ $eq: ['$status', 'VOIDED'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const s = agg[0] || { sumDebit: 0, sumCredit: 0, postedCount: 0, voidedCount: 0 };
    res.json({
      success: true,
      data: items,
      total,
      page: pageNum,
      limit: limitNum,
      summary: {
        totalCount: total,
        postedCount: s.postedCount,
        voidedCount: s.voidedCount,
        sumDebit: round2(s.sumDebit),
        sumCredit: round2(s.sumCredit),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getEntry(req, res, next) {
  try {
    const entry = await JournalEntry.findById(req.params.id)
      .populate('createdBy', 'fullName role')
      .populate('voidedBy', 'fullName role')
      .populate('salesDealId', 'docNo saleType')
      .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
      .populate('financeCompanyId', 'name')
      .populate('reversedByEntryId', 'entryNo entryDate')
      .populate('reversesEntryId', 'entryNo entryDate')
      .lean();
    if (!entry) throw createError(404, 'ไม่พบใบสำคัญรายวัน');
    res.json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
}

async function createManualEntry(req, res, next) {
  try {
    const {
      entryDate,
      entryType = 'MANUAL_ADJUSTMENT',
      paymentChannel = 'NONE',
      description,
      refDocNo = '',
      partyName = '',
      salesDealId = null,
      vehicleId = null,
      lines = [],
      attachments = [],
    } = req.body;

    if (!description || !String(description).trim()) {
      throw createError(400, 'กรุณาระบุคำอธิบายรายการบัญชี');
    }

    const allowedManualTypes = [
      'MANUAL_ADJUSTMENT',
      'MANUAL_EXPENSE',
      'MANUAL_EQUITY',
      'MANUAL_FINANCE_COM',
    ];
    const finalType = allowedManualTypes.includes(entryType) ? entryType : 'MANUAL_ADJUSTMENT';

    const entry = await postJournalEntry({
      entryDate: entryDate ? parseThailandActionDate(entryDate) : new Date(),
      entryType: finalType,
      paymentChannel,
      description,
      refDocType: 'MANUAL',
      refDocNo,
      partyName,
      salesDealId: salesDealId || null,
      vehicleId: vehicleId || null,
      lines,
      attachments,
      user: req.user,
      strictAccounts: true,
    });

    res.status(201).json({
      success: true,
      message: `บันทึกใบสำคัญรายวัน ${entry.entryNo} เรียบร้อยแล้ว`,
      data: entry,
    });
  } catch (err) {
    next(err);
  }
}

async function recordExpense(req, res, next) {
  try {
    const {
      expenseAccountCode,
      paymentAccountCode = '1102',
      amount,
      vatMode = 'NO_VAT',
      whtRate = 0,
      whtAmount,
      entryDate,
      partyName = '',
      description,
      refDocNo = '',
      salesDealId = null,
      vehicleId = null,
      attachments = [],
    } = req.body;

    const amt = round2(Number(amount || 0));
    if (amt <= 0) throw createError(400, 'กรุณาระบุจำนวนเงินค่าใช้จ่ายมากกว่า 0 บาท');
    if (!description || !String(description).trim()) {
      throw createError(400, 'กรุณาระบุรายละเอียดค่าใช้จ่าย');
    }

    const expAcc = await Account.findOne({ code: String(expenseAccountCode || '').trim().toUpperCase(), isActive: true }).lean();
    if (!expAcc || expAcc.category !== 'EXPENSE') {
      throw createError(400, 'กรุณาเลือกหมวดบัญชีค่าใช้จ่าย (หมวด 5) ที่ถูกต้อง');
    }
    const payCode = String(paymentAccountCode || '1102').trim().toUpperCase();
    if (!['1101', '1102', '2102', '2101'].includes(payCode)) {
      throw createError(400, 'ช่องทางจ่ายต้องเป็นเงินสด (1101), เงินฝากธนาคาร (1102) หรือตั้งค้างจ่าย (2102)');
    }

    const vat = calculateVAT({ amount: amt, vatMode });
    const wht =
      whtAmount !== undefined && whtAmount !== '' && whtAmount !== null
        ? round2(Math.max(0, Number(whtAmount)))
        : Number(whtRate || 0) > 0
        ? round2(vat.subtotal * (Number(whtRate) / 100))
        : 0;
    if (wht > vat.grandTotal) {
      throw createError(400, 'ยอดภาษีหัก ณ ที่จ่ายต้องไม่เกินยอดรวมค่าใช้จ่าย');
    }
    const netPayable = round2(vat.grandTotal - wht);

    const lines = [{ accountCode: expAcc.code, debit: vat.subtotal, memo: String(description).trim() }];
    if (vat.vatAmount > 0) {
      lines.push({ accountCode: '1401', debit: vat.vatAmount, memo: `ภาษีซื้อ ${refDocNo || expAcc.name}`.trim() });
    }
    if (netPayable > 0) {
      lines.push({ accountCode: payCode, credit: netPayable, memo: partyName ? `จ่ายให้ ${partyName}` : 'จ่ายค่าใช้จ่าย' });
    }
    if (wht > 0) {
      lines.push({ accountCode: '2302', credit: wht, memo: `ภาษีหัก ณ ที่จ่าย ${Number(whtRate || 0) > 0 ? `${whtRate}%` : ''}`.trim() });
    }

    const paymentChannel = payCode === '1101' ? 'CASH' : payCode === '1102' ? 'BANK_TRANSFER' : 'NONE';

    const entry = await postJournalEntry({
      entryDate: entryDate ? parseThailandActionDate(entryDate) : new Date(),
      entryType: 'MANUAL_EXPENSE',
      paymentChannel,
      description: `${expAcc.name}: ${String(description).trim()}`,
      refDocType: salesDealId ? 'SalesDeal' : 'MANUAL_EXPENSE',
      refDocId: salesDealId || null,
      refDocNo,
      partyName,
      salesDealId: salesDealId || null,
      vehicleId: vehicleId || null,
      lines,
      attachments,
      user: req.user,
      strictAccounts: true,
    });

    res.status(201).json({
      success: true,
      message: `บันทึกค่าใช้จ่าย (${entry.entryNo}) ยอดสุทธิ ฿${netPayable.toLocaleString('th-TH', { minimumFractionDigits: 2 })} เรียบร้อยแล้ว`,
      data: entry,
    });
  } catch (err) {
    next(err);
  }
}

async function recordFinanceCommission(req, res, next) {
  try {
    const {
      financeCompanyId = null,
      salesDealId = null,
      amount,
      vatMode = 'NO_VAT',
      paymentAccountCode = '1102',
      entryDate,
      description = '',
      refDocNo = '',
      attachments = [],
    } = req.body;

    const amt = round2(Number(amount || 0));
    if (amt <= 0) throw createError(400, 'กรุณาระบุจำนวนเงินค่าคอม/ค่าจัดไฟแนนซ์มากกว่า 0 บาท');

    const payCode = String(paymentAccountCode || '1102').trim().toUpperCase();
    if (!['1101', '1102', '1202'].includes(payCode)) {
      throw createError(400, 'ช่องทางรับเงินต้องเป็นเงินสด (1101), เงินฝากธนาคาร (1102) หรือลูกหนี้ไฟแนนซ์ (1202)');
    }

    let partyName = String(req.body.partyName || '').trim();
    if (financeCompanyId && !partyName) {
      const fc = await FinanceCompany.findById(financeCompanyId).select('name').lean();
      if (fc) partyName = fc.name;
    }

    let dealDocNo = refDocNo;
    let vehicleId = null;
    if (salesDealId) {
      const deal = await SalesDeal.findById(salesDealId).select('docNo vehicleId').lean();
      if (deal) {
        if (!dealDocNo) dealDocNo = deal.docNo;
        vehicleId = deal.vehicleId;
      }
    }

    const vat = calculateVAT({ amount: amt, vatMode });
    const lines = [
      { accountCode: payCode, debit: vat.grandTotal, memo: `รับค่าคอมไฟแนนซ์ ${partyName}`.trim() },
      { accountCode: '4201', credit: vat.subtotal, memo: String(description || `รายได้ค่าคอม/ค่าจัดไฟแนนซ์ ${dealDocNo || ''}`).trim() },
    ];
    if (vat.vatAmount > 0) {
      lines.push({ accountCode: '2301', credit: vat.vatAmount, memo: `ภาษีขายค่าคอมไฟแนนซ์` });
    }

    const entry = await postJournalEntry({
      entryDate: entryDate ? parseThailandActionDate(entryDate) : new Date(),
      entryType: 'MANUAL_FINANCE_COM',
      paymentChannel: 'FINANCE',
      description: String(description || '').trim() || `รายได้ค่าคอม/ค่าจัดไฟแนนซ์ — ${partyName || 'บริษัทไฟแนนซ์'}${dealDocNo ? ` (${dealDocNo})` : ''}`,
      refDocType: salesDealId ? 'SalesDeal' : 'FINANCE_COM',
      refDocId: salesDealId || null,
      refDocNo: dealDocNo,
      financeCompanyId: financeCompanyId || null,
      salesDealId: salesDealId || null,
      vehicleId,
      partyName,
      lines,
      attachments,
      user: req.user,
      strictAccounts: true,
    });

    res.status(201).json({
      success: true,
      message: `บันทึกรายได้ค่าคอมไฟแนนซ์ (${entry.entryNo}) เรียบร้อยแล้ว`,
      data: entry,
    });
  } catch (err) {
    next(err);
  }
}

async function recordEquity(req, res, next) {
  try {
    const {
      action, // 'CAPITAL_IN' | 'OWNER_DRAWING'
      amount,
      paymentAccountCode = '1102',
      entryDate,
      description,
      refDocNo = '',
      attachments = [],
    } = req.body;

    if (!['CAPITAL_IN', 'OWNER_DRAWING'].includes(action)) {
      throw createError(400, 'กรุณาระบุประเภทรายการ (CAPITAL_IN เติมทุน หรือ OWNER_DRAWING ถอนใช้ส่วนตัว)');
    }
    const amt = round2(Number(amount || 0));
    if (amt <= 0) throw createError(400, 'กรุณาระบุจำนวนเงินมากกว่า 0 บาท');
    if (!description || !String(description).trim()) {
      throw createError(400, 'กรุณาระบุคำอธิบายรายการ');
    }

    const payCode = String(paymentAccountCode || '1102').trim().toUpperCase();
    if (!['1101', '1102'].includes(payCode)) {
      throw createError(400, 'ช่องทางรับ/จ่ายต้องเป็นเงินสด (1101) หรือเงินฝากธนาคาร (1102)');
    }

    const isCapitalIn = action === 'CAPITAL_IN';
    const lines = isCapitalIn
      ? [
          { accountCode: payCode, debit: amt, memo: 'รับเงินเติมทุนเจ้าของ' },
          { accountCode: '3101', credit: amt, memo: String(description).trim() },
        ]
      : [
          { accountCode: '3201', debit: amt, memo: String(description).trim() },
          { accountCode: payCode, credit: amt, memo: 'จ่ายเงินถอนใช้ส่วนตัวเจ้าของ' },
        ];

    const entry = await postJournalEntry({
      entryDate: entryDate ? parseThailandActionDate(entryDate) : new Date(),
      entryType: 'MANUAL_EQUITY',
      paymentChannel: payCode === '1101' ? 'CASH' : 'BANK_TRANSFER',
      description: `${isCapitalIn ? 'เติมทุนเข้าร้าน' : 'ถอนเงินใช้ส่วนตัวเจ้าของ'}: ${String(description).trim()}`,
      refDocType: action,
      refDocNo,
      partyName: 'เจ้าของกิจการ',
      lines,
      attachments,
      user: req.user,
      strictAccounts: true,
    });

    res.status(201).json({
      success: true,
      message: `บันทึก${isCapitalIn ? 'เติมทุนเข้าร้าน' : 'เงินถอนใช้ส่วนตัว'} (${entry.entryNo}) เรียบร้อยแล้ว`,
      data: entry,
    });
  } catch (err) {
    next(err);
  }
}

async function voidEntry(req, res, next) {
  try {
    const { reason } = req.body;
    const result = await voidJournalEntry(req.params.id, { reason, user: req.user });
    res.json({
      success: true,
      message: `ยกเลิก ${result.original.entryNo} และสร้างใบสำคัญกลับรายการ ${result.reversal.entryNo} เรียบร้อยแล้ว`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

function blockDeleteEntry(req, res) {
  return res.status(405).json({
    success: false,
    message: 'ห้ามลบรายการสมุดรายวันออกจากฐานข้อมูล กรุณาใช้ฟังก์ชันกลับรายการ/ยกเลิก (VOID) พร้อมระบุเหตุผล',
  });
}

// ============================================================================
// 3. Financial Statements (งบกำไรขาดทุน P&L & งบดุลย่อ Balance Sheet)
// ============================================================================
async function getProfitAndLoss(req, res, next) {
  try {
    const period = resolvePeriodRange(req.query);
    const [accounts, totalsByCode, byCodeChannel, cumulative2201] = await Promise.all([
      Account.find().sort({ code: 1 }).lean(),
      aggregateAccountTotals({ dateFrom: period.start, dateTo: period.end }),
      aggregateAccountTotals({ dateFrom: period.start, dateTo: period.end, groupByChannel: true }),
      aggregateAccountTotals({ dateTo: period.end }),
    ]);

    const mapLines = (list) =>
      list.map((a) => {
        const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
        return {
          code: a.code,
          name: a.name,
          subCategory: a.subCategory,
          amount: calcSignedBalance(a.normalBalance, t.debit, t.credit),
        };
      });

    const revAccounts = accounts.filter((a) => a.category === 'REVENUE');
    const expAccounts = accounts.filter((a) => a.category === 'EXPENSE');

    const salesRevenue = mapLines(revAccounts.filter((a) => a.subCategory === 'SALES_REVENUE'));
    const financeIncome = mapLines(revAccounts.filter((a) => a.subCategory === 'FINANCE_INCOME'));
    const serviceRevenue = mapLines(revAccounts.filter((a) => a.subCategory === 'SERVICE_REVENUE'));
    const totalSalesRevenue = round2(salesRevenue.reduce((s, r) => s + r.amount, 0));
    const totalFinanceIncome = round2(financeIncome.reduce((s, r) => s + r.amount, 0));
    const totalServiceRevenue = round2(serviceRevenue.reduce((s, r) => s + r.amount, 0));
    const totalRevenue = round2(totalSalesRevenue + totalFinanceIncome + totalServiceRevenue);

    // Channel breakdown (Cash/Bank vs Finance) for vehicle & parts sales (41xx) + total revenue
    const channelTotals = {
      cashAndBank: { newBikes: 0, usedBikes: 0, parts: 0, total: 0 },
      finance: { newBikes: 0, usedBikes: 0, parts: 0, total: 0 },
      other: { newBikes: 0, usedBikes: 0, parts: 0, total: 0 },
    };
    for (const a of revAccounts) {
      const chMap = byCodeChannel.get(a.code);
      if (!chMap) continue;
      for (const [ch, t] of chMap.entries()) {
        const amt = round2(t.credit - t.debit);
        const bucket =
          ch === 'FINANCE'
            ? channelTotals.finance
            : ['CASH', 'BANK_TRANSFER', 'MIXED'].includes(ch)
            ? channelTotals.cashAndBank
            : channelTotals.other;
        if (a.code === '4101') bucket.newBikes = round2(bucket.newBikes + amt);
        else if (a.code === '4102') bucket.usedBikes = round2(bucket.usedBikes + amt);
        else if (a.code === '4103') bucket.parts = round2(bucket.parts + amt);
        bucket.total = round2(bucket.total + amt);
      }
    }

    const cogs = mapLines(expAccounts.filter((a) => a.subCategory === 'COGS'));
    const sellingExpenses = mapLines(expAccounts.filter((a) => a.subCategory === 'SELLING_EXPENSE'));
    const adminExpenses = mapLines(expAccounts.filter((a) => a.subCategory === 'ADMIN_EXPENSE'));
    const otherExpenses = mapLines(
      expAccounts.filter((a) => !['COGS', 'SELLING_EXPENSE', 'ADMIN_EXPENSE'].includes(a.subCategory))
    );

    const totalCogs = round2(cogs.reduce((s, r) => s + r.amount, 0));
    const grossProfit = round2(totalRevenue - totalCogs);
    const grossMarginPct = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;

    const totalSellingExpenses = round2(sellingExpenses.reduce((s, r) => s + r.amount, 0));
    const totalAdminExpenses = round2(
      adminExpenses.reduce((s, r) => s + r.amount, 0) + otherExpenses.reduce((s, r) => s + r.amount, 0)
    );
    const totalOperatingExpenses = round2(totalSellingExpenses + totalAdminExpenses);

    // Net Profit strictly EXCLUDES owner drawings (3201) and unearned booking deposits (2201)
    const netProfit = round2(grossProfit - totalOperatingExpenses);
    const netMarginPct = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;

    // Separate memo items for owner transparency (NOT deducted from P&L)
    const drawingAccounts = accounts.filter((a) => a.category === 'EQUITY' && a.normalBalance === 'DEBIT');
    const memoOwnerDrawings = round2(
      drawingAccounts.reduce((s, a) => {
        const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
        return s + (t.debit - t.credit);
      }, 0)
    );
    const t2201 = cumulative2201.get('2201') || { debit: 0, credit: 0 };
    const memoDepositsLiability = round2(t2201.credit - t2201.debit);

    res.json({
      success: true,
      data: {
        period: { dateFrom: period.dateFrom, dateTo: period.dateTo },
        revenue: {
          salesRevenue,
          financeIncome,
          serviceRevenue,
          totalSalesRevenue,
          totalFinanceIncome,
          totalServiceRevenue,
          totalRevenue,
          channelTotals,
        },
        cogs: { items: cogs, totalCogs },
        grossProfit,
        grossMarginPct,
        expenses: {
          sellingExpenses,
          adminExpenses: [...adminExpenses, ...otherExpenses],
          totalSellingExpenses,
          totalAdminExpenses,
          totalOperatingExpenses,
        },
        netProfit,
        netMarginPct,
        memo: {
          ownerDrawingsInPeriod: memoOwnerDrawings,
          unearnedDepositsBalance: memoDepositsLiability,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getBalanceSheet(req, res, next) {
  try {
    const asOfStr = req.query.asOf ? String(req.query.asOf).trim() : getThailandDateStr();
    const asOfEnd = parseThailandDateEnd(asOfStr);

    const [accounts, totalsByCode] = await Promise.all([
      Account.find().sort({ code: 1 }).lean(),
      aggregateAccountTotals({ dateTo: asOfEnd }),
    ]);

    const toRow = (a) => {
      const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
      return {
        code: a.code,
        name: a.name,
        subCategory: a.subCategory,
        normalBalance: a.normalBalance,
        amount: calcSignedBalance(a.normalBalance, t.debit, t.credit),
      };
    };

    const assetRows = accounts.filter((a) => a.category === 'ASSET').map(toRow);
    const currentAssets = assetRows.filter((a) => a.subCategory !== 'INVENTORY');
    const inventoryAssets = assetRows.filter((a) => a.subCategory === 'INVENTORY');
    const totalCurrentAssets = round2(currentAssets.reduce((s, r) => s + r.amount, 0));
    const totalInventory = round2(inventoryAssets.reduce((s, r) => s + r.amount, 0));
    const totalAssets = round2(totalCurrentAssets + totalInventory);

    const liabilityRows = accounts.filter((a) => a.category === 'LIABILITY').map(toRow);
    const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.amount, 0));

    const capitalRows = accounts
      .filter((a) => a.category === 'EQUITY' && a.normalBalance === 'CREDIT')
      .map(toRow);
    const drawingRows = accounts
      .filter((a) => a.category === 'EQUITY' && a.normalBalance === 'DEBIT')
      .map(toRow);
    const totalCapital = round2(capitalRows.reduce((s, r) => s + r.amount, 0));
    const totalDrawings = round2(drawingRows.reduce((s, r) => s + r.amount, 0));

    // Cumulative Retained Earnings = All Revenue - All Expense up to asOf
    const cumRevenue = accounts
      .filter((a) => a.category === 'REVENUE')
      .reduce((s, a) => {
        const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
        return s + (t.credit - t.debit);
      }, 0);
    const cumExpense = accounts
      .filter((a) => a.category === 'EXPENSE')
      .reduce((s, a) => {
        const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
        return s + (t.debit - t.credit);
      }, 0);
    const retainedEarnings = round2(cumRevenue - cumExpense);
    const totalEquity = round2(totalCapital - totalDrawings + retainedEarnings);
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const difference = round2(totalAssets - totalLiabilitiesAndEquity);

    const getBal = (code, nb = 'DEBIT') => {
      const t = totalsByCode.get(code) || { debit: 0, credit: 0 };
      return calcSignedBalance(nb, t.debit, t.credit);
    };
    const cash1101 = getBal('1101', 'DEBIT');
    const bank1102 = getBal('1102', 'DEBIT');
    const deposits2201 = getBal('2201', 'CREDIT');

    res.json({
      success: true,
      data: {
        asOf: asOfStr,
        assets: {
          currentAssets,
          inventoryAssets,
          totalCurrentAssets,
          totalInventory,
          totalAssets,
        },
        liabilities: {
          items: liabilityRows,
          totalLiabilities,
        },
        equity: {
          capitalRows,
          drawingRows,
          totalCapital,
          totalDrawings,
          retainedEarnings,
          totalEquity,
        },
        totalLiabilitiesAndEquity,
        difference,
        isBalanced: Math.abs(difference) <= 0.01,
        cashSummary: {
          cash1101,
          bank1102,
          totalCashAndBank: round2(cash1101 + bank1102),
          deposits2201,
          freeCashAfterDeposits: round2(cash1101 + bank1102 - deposits2201),
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

async function getTrialBalance(req, res, next) {
  try {
    const asOfStr = req.query.asOf ? String(req.query.asOf).trim() : getThailandDateStr();
    const asOfEnd = parseThailandDateEnd(asOfStr);

    const [accounts, totalsByCode] = await Promise.all([
      Account.find().sort({ code: 1 }).lean(),
      aggregateAccountTotals({ dateTo: asOfEnd }),
    ]);

    let totalDebit = 0;
    let totalCredit = 0;
    let totalClosingDebit = 0;
    let totalClosingCredit = 0;

    const rows = accounts.map((a) => {
      const t = totalsByCode.get(a.code) || { debit: 0, credit: 0 };
      const debit = round2(t.debit);
      const credit = round2(t.credit);
      const net = round2(debit - credit);
      const closingDebit = net > 0 ? net : 0;
      const closingCredit = net < 0 ? round2(Math.abs(net)) : 0;
      totalDebit = round2(totalDebit + debit);
      totalCredit = round2(totalCredit + credit);
      totalClosingDebit = round2(totalClosingDebit + closingDebit);
      totalClosingCredit = round2(totalClosingCredit + closingCredit);
      return {
        code: a.code,
        name: a.name,
        category: a.category,
        subCategory: a.subCategory,
        normalBalance: a.normalBalance,
        debit,
        credit,
        closingDebit,
        closingCredit,
        balance: calcSignedBalance(a.normalBalance, debit, credit),
      };
    });

    const difference = round2(totalDebit - totalCredit);
    const closingDifference = round2(totalClosingDebit - totalClosingCredit);

    res.json({
      success: true,
      data: {
        asOf: asOfStr,
        rows,
        totalDebit,
        totalCredit,
        difference,
        totalClosingDebit,
        totalClosingCredit,
        closingDifference,
        isBalanced: Math.abs(difference) <= 0.01 && Math.abs(closingDifference) <= 0.01,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// 4. Executive Operations Reports (5 ชุดสำคัญ)
// ============================================================================
async function getExecutiveReports(req, res, next) {
  try {
    const {
      dateFrom,
      dateTo,
      condition,
      saleType,
      statusFilter = 'ALL', // for unitProfit: ALL | COMPLETED | ACTIVE
      search,
    } = req.query;

    const now = Date.now();
    const settings =
      (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    const todayStr = getThailandDateStr();
    const monthStart = parseThailandDateStart(`${getThailandMonthStr()}-01`);

    const [
      stockVehicles,
      activeProducts,
      arFinanceDocs,
      deliveredVehicles,
      deliveries,
      prbVehicles,
      allBalances,
      monthBalances,
      recentEquity,
    ] = await Promise.all([
      Vehicle.find({
        status: { $nin: ['DELIVERED', 'CANCELLED', 'DRAFT_APPRAISAL'] },
      })
        .select('vin engineNo brand modelSnapshot color condition year status licensePlate receivedAt costSummary sellingPrice')
        .sort({ receivedAt: 1 })
        .lean(),
      Product.find({ isActive: true })
        .select('sku name category sellableQty claimQty damagedQty avgCost unit')
        .lean(),
      AccountingDoc.find({
        docType: 'AR_FINANCE',
        status: { $in: ['UNPAID', 'PARTIAL'] },
      })
        .select('docNo refDocNo partyName partyPhone issueDate dueDate grandTotal paidAmount status note')
        .sort({ issueDate: 1 })
        .lean(),
      Vehicle.find({ status: 'DELIVERED' })
        .select('vin brand modelSnapshot color condition licensePlate licenseProvince docsTracking updatedAt')
        .lean(),
      Delivery.find()
        .populate('customerId', 'fullName phone')
        .populate('salesDealId', 'docNo')
        .select('docNo vehicleId customerId salesDealId deliveryDate receiverName')
        .lean(),
      Vehicle.find({
        status: { $ne: 'CANCELLED' },
        $or: [
          { 'docsTracking.prbExpiry': { $lte: new Date(now + 30 * 86400000) } },
          { 'docsTracking.theftInsuranceExpiry': { $lte: new Date(now + 30 * 86400000) } },
        ],
      })
        .select('vin brand modelSnapshot color licensePlate status docsTracking')
        .lean(),
      aggregateAccountTotals(),
      aggregateAccountTotals({ dateFrom: monthStart }),
      JournalEntry.find({ entryType: 'MANUAL_EQUITY' })
        .populate('createdBy', 'fullName')
        .sort({ entryDate: -1, createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    // --- Report 1: Aging Stock & Capital Tied-Up ---
    const agingRows = stockVehicles.map((v) => {
      const days = Math.max(0, Math.floor((now - new Date(v.receivedAt || now).getTime()) / 86400000));
      const totalCost = round2(Number(v.costSummary?.totalCost || 0));
      const bucket = days > 90 ? '90+' : days > 60 ? '61-90' : days > 30 ? '31-60' : '0-30';
      return {
        vehicleId: v._id,
        vin: v.vin,
        label: `${v.brand} ${v.modelSnapshot?.modelName || ''}${v.modelSnapshot?.subModel ? ' ' + v.modelSnapshot.subModel : ''} (${v.color || '-'})`,
        condition: v.condition,
        year: v.year,
        status: v.status,
        licensePlate: v.licensePlate || '',
        receivedAt: v.receivedAt,
        agingDays: days,
        bucket,
        purchaseCost: round2(Number(v.costSummary?.purchaseCost || 0)),
        reconCost: round2(Number(v.costSummary?.reconPartsCost || 0) + Number(v.costSummary?.reconLaborCost || 0) + Number(v.costSummary?.accessoryCost || 0)),
        totalCost,
        sellingPrice: round2(Number(v.sellingPrice || 0)),
      };
    });
    const partsCapitalTiedUp = round2(
      activeProducts.reduce((s, p) => s + Math.max(0, Number(p.sellableQty || 0) + Number(p.claimQty || 0)) * Number(p.avgCost || 0), 0)
    );
    const damagedCapitalTiedUp = round2(
      activeProducts.reduce((s, p) => s + Math.max(0, Number(p.damagedQty || 0)) * Number(p.avgCost || 0), 0)
    );
    const vehicleCapitalTiedUp = round2(agingRows.reduce((s, r) => s + r.totalCost, 0));
    const t1301 = allBalances.get('1301') || { debit: 0, credit: 0 };
    const t1302 = allBalances.get('1302') || { debit: 0, credit: 0 };
    const gl1301 = calcSignedBalance('DEBIT', t1301.debit, t1301.credit);
    const gl1302 = calcSignedBalance('DEBIT', t1302.debit, t1302.credit);
    const glTotalInventory = round2(gl1301 + gl1302);
    const totalCapitalTiedUp = round2(vehicleCapitalTiedUp + partsCapitalTiedUp);
    const agingStock = {
      thresholdDays: settings.agingThresholdDays || 45,
      rows: agingRows,
      totals: {
        vehicleCount: agingRows.length,
        newCount: agingRows.filter((r) => r.condition === 'NEW').length,
        usedCount: agingRows.filter((r) => r.condition === 'USED').length,
        vehicleCapitalTiedUp,
        partsSkuCount: activeProducts.length,
        partsCapitalTiedUp,
        damagedCapitalTiedUp,
        totalCapitalTiedUp,
        gl1301,
        gl1302,
        glTotalInventory,
        inventoryDiff: round2(totalCapitalTiedUp + damagedCapitalTiedUp - glTotalInventory),
        over30Count: agingRows.filter((r) => r.agingDays > 30).length,
        over60Count: agingRows.filter((r) => r.agingDays > 60).length,
        over90Count: agingRows.filter((r) => r.agingDays > 90).length,
        over30Capital: round2(agingRows.filter((r) => r.agingDays > 30).reduce((s, r) => s + r.totalCost, 0)),
      },
    };

    // --- Report 2: Unit Profit (includes linked 4201 finance commission, 5203 freebies, 5202 sales commission) ---
    const dealFilter = {
      status:
        statusFilter === 'COMPLETED' || statusFilter === 'ACTIVE'
          ? statusFilter
          : { $ne: 'CANCELLED' },
    };
    if (saleType) dealFilter.saleType = saleType;
    if (dateFrom || dateTo) {
      dealFilter.createdAt = {};
      const s = parseThailandDateStart(dateFrom);
      const e = parseThailandDateEnd(dateTo);
      if (s) dealFilter.createdAt.$gte = s;
      if (e) dealFilter.createdAt.$lte = e;
    }
    const deals = await SalesDeal.find(dealFilter)
      .populate('customerId', 'fullName')
      .populate('vehicleId', 'vin brand modelSnapshot color condition licensePlate costSummary')
      .populate('financeInfo.financeCompanyId', 'name')
      .sort({ createdAt: -1 })
      .lean();

    const searchLower = String(search || '').trim().toLowerCase();
    const filteredDeals = deals.filter((d) => {
      if (condition && d.vehicleId?.condition !== condition) return false;
      if (searchLower) {
        const hay = `${d.docNo || ''} ${d.customerId?.fullName || ''} ${d.vehicleId?.vin || ''} ${d.vehicleId?.brand || ''} ${d.vehicleId?.modelSnapshot?.modelName || ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

    const dealIds = filteredDeals.map((d) => d._id);
    const dealJvAgg = dealIds.length
      ? await JournalEntry.aggregate([
          { $match: { salesDealId: { $in: dealIds } } },
          { $unwind: '$lines' },
          { $match: { 'lines.accountCode': { $in: ['4201', '5202', '5203'] } } },
          {
            $group: {
              _id: { dealId: '$salesDealId', code: '$lines.accountCode' },
              debit: { $sum: '$lines.debit' },
              credit: { $sum: '$lines.credit' },
            },
          },
        ])
      : [];

    const dealExtraMap = new Map();
    for (const row of dealJvAgg) {
      const k = String(row._id.dealId);
      if (!dealExtraMap.has(k)) dealExtraMap.set(k, { com4201: 0, salesCom5202: 0, freebie5203: 0 });
      const obj = dealExtraMap.get(k);
      if (row._id.code === '4201') obj.com4201 = round2(row.credit - row.debit);
      else if (row._id.code === '5202') obj.salesCom5202 = round2(row.debit - row.credit);
      else if (row._id.code === '5203') obj.freebie5203 = round2(row.debit - row.credit);
    }

    const unitProfitRows = filteredDeals.map((d) => {
      const cs = d.costingSnapshot || {};
      const extra = dealExtraMap.get(String(d._id)) || { com4201: 0, salesCom5202: 0, freebie5203: 0 };
      const purchaseCost = round2(cs.purchaseCost || 0);
      const reconCost = round2(Number(cs.reconPartsCost || 0) + Number(cs.reconLaborCost || 0));
      const accessoryCost = round2(Number(cs.accessoryCost || 0) + Number(cs.bundledAccessoryCost || 0));
      const otherCost = round2(cs.otherCost || 0);
      const baseCost = round2(cs.totalCost || purchaseCost + reconCost + accessoryCost + otherCost);
      const freebieCost = extra.freebie5203;
      const salesCommCost = extra.salesCom5202;
      const totalCostAll = round2(baseCost + freebieCost + salesCommCost);
      const saleRevenue = round2(cs.totalRevenue || 0);
      const financeCommission = extra.com4201;
      const totalIncome = round2(saleRevenue + financeCommission);
      const netProfit = round2(totalIncome - totalCostAll);
      const marginPct = totalIncome > 0 ? round2((netProfit / totalIncome) * 100) : 0;

      return {
        dealId: d._id,
        docNo: d.docNo,
        createdAt: d.createdAt,
        status: d.status,
        saleType: d.saleType,
        financeCompany: d.financeInfo?.financeCompanyId?.name || '',
        customerName: d.customerId?.fullName || '-',
        vin: d.vehicleId?.vin || '-',
        condition: d.vehicleId?.condition || '-',
        vehicleLabel: d.vehicleId
          ? `${d.vehicleId.brand} ${d.vehicleId.modelSnapshot?.modelName || ''} (${d.vehicleId.color || '-'})`
          : '-',
        purchaseCost,
        reconCost,
        accessoryCost,
        otherCost,
        freebieCost,
        salesCommCost,
        totalCostAll,
        saleRevenue,
        financeCommission,
        totalIncome,
        netProfit,
        marginPct,
      };
    });
    const upTotals = unitProfitRows.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        saleRevenue: round2(acc.saleRevenue + r.saleRevenue),
        financeCommission: round2(acc.financeCommission + r.financeCommission),
        totalIncome: round2(acc.totalIncome + r.totalIncome),
        totalCostAll: round2(acc.totalCostAll + r.totalCostAll),
        freebieCost: round2(acc.freebieCost + r.freebieCost),
        salesCommCost: round2(acc.salesCommCost + r.salesCommCost),
        netProfit: round2(acc.netProfit + r.netProfit),
        lossCount: acc.lossCount + (r.netProfit < 0 ? 1 : 0),
      }),
      { count: 0, saleRevenue: 0, financeCommission: 0, totalIncome: 0, totalCostAll: 0, freebieCost: 0, salesCommCost: 0, netProfit: 0, lossCount: 0 }
    );
    upTotals.avgProfit = upTotals.count > 0 ? round2(upTotals.netProfit / upTotals.count) : 0;
    upTotals.avgMarginPct = upTotals.totalIncome > 0 ? round2((upTotals.netProfit / upTotals.totalIncome) * 100) : 0;

    // --- Report 3: Finance AR Aging ---
    const companyMap = new Map();
    const arRows = arFinanceDocs.map((d) => {
      const remaining = Math.max(0, round2(Number(d.grandTotal || 0) - Number(d.paidAmount || 0)));
      const daysWaiting = Math.max(0, Math.floor((now - new Date(d.issueDate || now).getTime()) / 86400000));
      const daysOverdue = d.dueDate
        ? Math.max(0, Math.floor((now - new Date(d.dueDate).getTime()) / 86400000))
        : 0;
      const bucket = daysWaiting > 30 ? '30+' : daysWaiting > 14 ? '15-30' : daysWaiting > 7 ? '8-14' : '0-7';
      const comp = d.partyName || 'ไม่ระบุบริษัทไฟแนนซ์';
      if (!companyMap.has(comp)) companyMap.set(comp, { company: comp, count: 0, outstanding: 0, overdueCount: 0 });
      const cg = companyMap.get(comp);
      cg.count += 1;
      cg.outstanding = round2(cg.outstanding + remaining);
      if (daysOverdue > 0) cg.overdueCount += 1;

      return {
        docId: d._id,
        docNo: d.docNo,
        refDocNo: d.refDocNo,
        partyName: comp,
        issueDate: d.issueDate,
        dueDate: d.dueDate,
        grandTotal: round2(d.grandTotal),
        paidAmount: round2(d.paidAmount),
        remaining,
        daysWaiting,
        daysOverdue,
        bucket,
        status: d.status,
      };
    });
    const t1202 = allBalances.get('1202') || { debit: 0, credit: 0 };
    const gl1202 = calcSignedBalance('DEBIT', t1202.debit, t1202.credit);
    const totalArOutstanding = round2(arRows.reduce((s, r) => s + r.remaining, 0));
    const financeArAging = {
      rows: arRows,
      byCompany: Array.from(companyMap.values()).sort((a, b) => b.outstanding - a.outstanding),
      totals: {
        count: arRows.length,
        totalOutstanding: totalArOutstanding,
        gl1202,
        arDiff: round2(totalArOutstanding - gl1202),
        overdueCount: arRows.filter((r) => r.daysOverdue > 0).length,
        overdueAmount: round2(arRows.filter((r) => r.daysOverdue > 0).reduce((s, r) => s + r.remaining, 0)),
        over14Count: arRows.filter((r) => r.daysWaiting > 14).length,
      },
    };

    // --- Report 4: Overdue Registration, Green Book & PRB ---
    const deliveryByVeh = new Map(deliveries.map((del) => [String(del.vehicleId), del]));
    const regPendingRows = [];
    for (const v of deliveredVehicles) {
      const dt = v.docsTracking || {};
      const regDone = dt.registrationStatus === 'COMPLETED' || dt.registrationStatus === 'REGISTERED';
      const gbDone =
        dt.greenBookLocation === 'HANDED_TO_CUSTOMER' ||
        (regDone && dt.greenBookLocation === 'AT_FINANCE');
      if (regDone && gbDone) continue;
      const del = deliveryByVeh.get(String(v._id));
      const delDate = del?.deliveryDate || v.updatedAt;
      const daysSinceDelivery = Math.max(0, Math.floor((now - new Date(delDate || now).getTime()) / 86400000));
      const severity = daysSinceDelivery > 30 ? 'HIGH' : daysSinceDelivery >= 15 ? 'MEDIUM' : 'NORMAL';
      regPendingRows.push({
        vehicleId: v._id,
        vin: v.vin,
        vehicleLabel: `${v.brand} ${v.modelSnapshot?.modelName || ''} (${v.color || '-'})`,
        condition: v.condition,
        licensePlate: v.licensePlate || 'รอป้าย',
        customerName: del?.customerId?.fullName || del?.receiverName || '-',
        customerPhone: del?.customerId?.phone || '',
        deliveryDocNo: del?.docNo || '-',
        dealDocNo: del?.salesDealId?.docNo || '-',
        deliveryDate: delDate,
        daysSinceDelivery,
        registrationStatus: dt.registrationStatus || 'PENDING_DOC',
        greenBookLocation: dt.greenBookLocation || 'NOT_RECEIVED',
        severity,
      });
    }
    regPendingRows.sort((a, b) => b.daysSinceDelivery - a.daysSinceDelivery);

    const expiryRows = prbVehicles.map((v) => {
      const dt = v.docsTracking || {};
      const prbDaysLeft = dt.prbExpiry ? Math.floor((new Date(dt.prbExpiry).getTime() - now) / 86400000) : null;
      const theftDaysLeft = dt.theftInsuranceExpiry ? Math.floor((new Date(dt.theftInsuranceExpiry).getTime() - now) / 86400000) : null;
      return {
        vehicleId: v._id,
        vin: v.vin,
        vehicleLabel: `${v.brand} ${v.modelSnapshot?.modelName || ''} (${v.color || '-'})`,
        licensePlate: v.licensePlate || '-',
        status: v.status,
        prbExpiry: dt.prbExpiry || null,
        prbDaysLeft,
        theftInsuranceExpiry: dt.theftInsuranceExpiry || null,
        theftDaysLeft,
      };
    });

    const overdueDocs = {
      pendingTransfers: regPendingRows,
      expiringPolicies: expiryRows,
      totals: {
        pendingCount: regPendingRows.length,
        over30Count: regPendingRows.filter((r) => r.daysSinceDelivery > 30).length,
        over15Count: regPendingRows.filter((r) => r.daysSinceDelivery >= 15 && r.daysSinceDelivery <= 30).length,
        expiringPrbCount: expiryRows.length,
      },
    };

    // --- Report 5: Cash & Owner Drawings Summary ---
    const getB = (map, code, nb = 'DEBIT') => {
      const t = map.get(code) || { debit: 0, credit: 0 };
      return calcSignedBalance(nb, t.debit, t.credit);
    };
    const cash1101 = getB(allBalances, '1101', 'DEBIT');
    const bank1102 = getB(allBalances, '1102', 'DEBIT');
    const totalCash = round2(cash1101 + bank1102);
    const deposits2201 = getB(allBalances, '2201', 'CREDIT');
    const outputVat2301 = getB(allBalances, '2301', 'CREDIT');
    const inputVat1401 = getB(allBalances, '1401', 'DEBIT');
    const wht2302 = getB(allBalances, '2302', 'CREDIT');
    const ownerCapital3101 = getB(allBalances, '3101', 'CREDIT');
    const ownerDrawings3201 = getB(allBalances, '3201', 'DEBIT');
    const monthDrawings3201 = getB(monthBalances, '3201', 'DEBIT');

    const cashAndDrawings = {
      asOf: todayStr,
      cash1101,
      bank1102,
      totalCash,
      deposits2201,
      freeCashAfterDeposits: round2(totalCash - deposits2201),
      inputVat1401,
      outputVat2301,
      netVatPayable: round2(outputVat2301 - inputVat1401),
      wht2302,
      ownerCapital3101,
      ownerDrawings3201,
      monthDrawings3201,
      recentEquityEntries: recentEquity,
    };

    res.json({
      success: true,
      data: {
        asOf: todayStr,
        agingStock,
        unitProfit: { rows: unitProfitRows, totals: upTotals },
        financeArAging,
        overdueDocs,
        cashAndDrawings,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  seedAccountsEndpoint,
  getAccountLedger,
  listEntries,
  getEntry,
  createManualEntry,
  recordExpense,
  recordFinanceCommission,
  recordEquity,
  voidEntry,
  blockDeleteEntry,
  getProfitAndLoss,
  getBalanceSheet,
  getTrialBalance,
  getExecutiveReports,
};
