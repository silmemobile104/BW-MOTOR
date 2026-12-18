const mongoose = require('mongoose');
const Account = require('../models/Account');
const JournalEntry = require('../models/JournalEntry');
const AccountingDoc = require('../models/AccountingDoc');
const { generateDocNo } = require('../utils/counter');
const { round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

const TH_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_ONLY_RX = /^\d{4}-\d{2}-\d{2}$/;

let testModeEnabled = false;
function setTestMode(enabled) {
  testModeEnabled = Boolean(enabled);
}

function isLedgerActive() {
  return mongoose.connection.readyState === 1 || testModeEnabled;
}

function getThailandDateStr(date = new Date()) {
  return new Date(new Date(date).getTime() + TH_OFFSET_MS).toISOString().slice(0, 10);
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

// ============================================================================
// Standard 5-Category Chart of Accounts for BW MOTOR (31 System Accounts)
// ============================================================================
const DEFAULT_ACCOUNTS = [
  // 1. ASSET (DEBIT)
  { code: '1101', name: 'เงินสด', category: 'ASSET', subCategory: 'CURRENT_ASSET', normalBalance: 'DEBIT', isSystemAccount: true, description: 'เงินสดหน้าร้าน / ลิ้นชักเก็บเงิน' },
  { code: '1102', name: 'เงินฝากธนาคาร', category: 'ASSET', subCategory: 'CURRENT_ASSET', normalBalance: 'DEBIT', isSystemAccount: true, description: 'รับโอน / จ่ายโอนผ่านบัญชีธนาคารร้าน' },
  { code: '1201', name: 'ลูกหนี้การค้า', category: 'ASSET', subCategory: 'CURRENT_ASSET', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ลูกค้าค้างชำระ (งานซ่อม/ขายเชื่อ/เคลม)' },
  { code: '1202', name: 'ลูกหนี้ไฟแนนซ์', category: 'ASSET', subCategory: 'CURRENT_ASSET', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ยอดจัดไฟแนนซ์รอโอนจากบริษัทไฟแนนซ์' },
  { code: '1301', name: 'สต็อกรถจักรยานยนต์', category: 'ASSET', subCategory: 'INVENTORY', normalBalance: 'DEBIT', isSystemAccount: true, description: 'มูลค่าเงินจมในรถมือ 1 และมือ 2 (รวมต้นทุนเก็บงาน)' },
  { code: '1302', name: 'สต็อกอะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถ', category: 'ASSET', subCategory: 'INVENTORY', normalBalance: 'DEBIT', isSystemAccount: true, description: 'มูลค่าคงเหลือคลัง SKU' },
  { code: '1401', name: 'ภาษีซื้อ (Input VAT)', category: 'ASSET', subCategory: 'CURRENT_ASSET', normalBalance: 'DEBIT', isSystemAccount: true, description: 'VAT 7% จากการซื้อรถ/อะไหล่/ค่าใช้จ่ายที่มีใบกำกับ' },

  // 2. LIABILITY (CREDIT)
  { code: '2101', name: 'เจ้าหนี้ค่ารถ', category: 'LIABILITY', subCategory: 'CURRENT_LIABILITY', normalBalance: 'CREDIT', isSystemAccount: true, description: 'ยอดค้างจ่ายดีลเลอร์/โรงงาน/ผู้ขายรถ' },
  { code: '2102', name: 'เจ้าหนี้ค่าอะไหล่และคู่ค้าอื่น', category: 'LIABILITY', subCategory: 'CURRENT_LIABILITY', normalBalance: 'CREDIT', isSystemAccount: true, description: 'ยอดค้างจ่ายร้านอะไหล่/ชุดแต่ง/ซัพพลายเออร์/ช่างนอก' },
  { code: '2201', name: 'เงินมัดจำรับล่วงหน้า / เงินจองสินค้า', category: 'LIABILITY', subCategory: 'CURRENT_LIABILITY', normalBalance: 'CREDIT', isSystemAccount: true, description: 'ห้ามรับรู้เป็นรายได้จนกว่าจะส่งมอบจริง' },
  { code: '2301', name: 'ภาษีขาย (Output VAT)', category: 'LIABILITY', subCategory: 'CURRENT_LIABILITY', normalBalance: 'CREDIT', isSystemAccount: true, description: 'VAT 7% จากการขายที่ต้องนำส่งสรรพากร' },
  { code: '2302', name: 'ภาษีหัก ณ ที่จ่ายค้างจ่าย (WHT)', category: 'LIABILITY', subCategory: 'CURRENT_LIABILITY', normalBalance: 'CREDIT', isSystemAccount: true, description: 'ภาษีหัก ณ ที่จ่ายจากค่าเช่า/บริการ/นายหน้า' },

  // 3. EQUITY
  { code: '3101', name: 'เงินทุนเจ้าของกิจการ', category: 'EQUITY', subCategory: 'OWNER_CAPITAL', normalBalance: 'CREDIT', isSystemAccount: true, description: 'เงินก้อนแรกที่ลง และเงินที่เจ้าของเติมเข้าร้านระหว่างทาง' },
  { code: '3201', name: 'เงินถอนใช้ส่วนตัวเจ้าของ', category: 'EQUITY', subCategory: 'OWNER_DRAWING', normalBalance: 'DEBIT', isSystemAccount: true, description: 'Contra-Equity: แยกบันทึกทุกครั้งที่เจ้าของดึงเงินร้านใช้ส่วนตัว ห้ามลงเป็นค่าใช้จ่ายร้าน' },

  // 4. REVENUE (CREDIT)
  { code: '4101', name: 'รายได้จากการขายรถจักรยานยนต์ (มือ 1)', category: 'REVENUE', subCategory: 'SALES_REVENUE', normalBalance: 'CREDIT', isSystemAccount: true, description: 'แยกแท็กช่องทางรับเงิน เงินสด/โอน vs ไฟแนนซ์' },
  { code: '4102', name: 'รายได้จากการขายรถจักรยานยนต์ (มือ 2)', category: 'REVENUE', subCategory: 'SALES_REVENUE', normalBalance: 'CREDIT', isSystemAccount: true, description: 'แยกแท็กช่องทางรับเงิน เงินสด/โอน vs ไฟแนนซ์' },
  { code: '4103', name: 'รายได้จากการขายอะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถ', category: 'REVENUE', subCategory: 'SALES_REVENUE', normalBalance: 'CREDIT', isSystemAccount: true, description: 'ทั้งขายหน้าร้าน POS ชุดแต่งพ่วงยอดจัด และอะไหล่ในใบงานซ่อม' },
  { code: '4201', name: 'รายได้ค่าคอมมิชชัน / ค่าจัดไฟแนนซ์', category: 'REVENUE', subCategory: 'FINANCE_INCOME', normalBalance: 'CREDIT', isSystemAccount: true, description: 'รายได้ค่าคอม/ค่าจัดจากบริษัทไฟแนนซ์ (ผูกดีลขายได้)' },
  { code: '4301', name: 'รายได้จากรายการซ่อม', category: 'REVENUE', subCategory: 'SERVICE_REVENUE', normalBalance: 'CREDIT', isSystemAccount: true, description: 'รายได้จากงานซ่อม (ServiceJob / ServiceCatalog หมวด REPAIR)' },
  { code: '4302', name: 'รายได้ค่าบริการ ค่าดำเนินการ และค่าซ่อมบำรุงหน้าร้าน', category: 'REVENUE', subCategory: 'SERVICE_REVENUE', normalBalance: 'CREDIT', isSystemAccount: true, description: 'งานแต่ง (TUNING), เช็กระยะ (MAINTENANCE), ล้าง/ดูแล (CARE), ค่าบริการจดทะเบียน/โอน' },

  // 5. EXPENSE (DEBIT)
  { code: '5101', name: 'ต้นทุนขายรถรายคัน (COGS - รถ)', category: 'EXPENSE', subCategory: 'COGS', normalBalance: 'DEBIT', isSystemAccount: true, description: 'รวม: ราคาทุน + ค่าขนส่ง + ค่าซ่อมบำรุงเก็บงาน + ค่าดำเนินการรายคัน' },
  { code: '5102', name: 'ต้นทุนขายอะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถ (COGS - อะไหล่)', category: 'EXPENSE', subCategory: 'COGS', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ต้นทุนสินค้าที่ตัดขาย POS พ่วงยอดจัด หรือเบิกใช้ในงานซ่อม' },
  { code: '5201', name: 'ค่าใช้จ่ายในการขาย — ค่าโฆษณา / ค่ายิงแอด', category: 'EXPENSE', subCategory: 'SELLING_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'Facebook/TikTok/Google Ads, ป้ายโฆษณา' },
  { code: '5202', name: 'ค่าใช้จ่ายในการขาย — ค่านายหน้า / ค่าคอมมิชชันขาย', category: 'EXPENSE', subCategory: 'SELLING_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ค่าแนะนำลูกค้า, ค่าคอมเซลล์' },
  { code: '5203', name: 'ค่าใช้จ่ายในการขาย — ค่าของแถมส่งเสริมการขาย', category: 'EXPENSE', subCategory: 'SELLING_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'หมวกกันน็อก, กรอบป้าย, ของแถมปิดการขาย (ผูกดีลขายได้)' },
  { code: '5301', name: 'ค่าใช้จ่ายในการบริหาร — ค่าเช่า', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ค่าเช่าร้าน/โชว์รูม/ที่จอด' },
  { code: '5302', name: 'ค่าใช้จ่ายในการบริหาร — ค่าน้ำ / ค่าไฟ', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'สาธารณูปโภค, อินเทอร์เน็ต' },
  { code: '5303', name: 'ค่าใช้จ่ายในการบริหาร — เงินเดือนพนักงาน', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'เงินเดือน, OT, ประกันสังคม' },
  { code: '5304', name: 'ค่าใช้จ่ายในการบริหาร — ค่าแอดมิน / ค่าจ้างบริการ', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ค่าแอดมินเพจ, ค่าทำบัญชี, ค่าบริการภายนอก' },
  { code: '5305', name: 'ค่าใช้จ่ายในการบริหาร — ค่าอุปกรณ์ต่างๆ', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'อุปกรณ์ช่าง, วัสดุสิ้นเปลือง, อุปกรณ์สำนักงาน' },
  { code: '5306', name: 'ค่าใช้จ่ายในการบริหาร — ค่าเบ็ดเตล็ด', category: 'EXPENSE', subCategory: 'ADMIN_EXPENSE', normalBalance: 'DEBIT', isSystemAccount: true, description: 'ค่าใช้จ่ายจิปาถะอื่นๆ' },
];

const DEFAULT_ACCOUNT_MAP = new Map(DEFAULT_ACCOUNTS.map((a) => [a.code, a]));

let accountCache = null;
let accountCacheExpiresAt = 0;

function clearAccountCache() {
  accountCache = null;
  accountCacheExpiresAt = 0;
}

async function ensureDefaultAccounts() {
  for (const acc of DEFAULT_ACCOUNTS) {
    await Account.updateOne(
      { code: acc.code },
      { $setOnInsert: { ...acc, isActive: true } },
      { upsert: true }
    );
  }
  clearAccountCache();
}

async function getAccountMap({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && accountCache && now < accountCacheExpiresAt) {
    return accountCache;
  }
  const map = new Map();
  if (isLedgerActive()) {
    const docs = await Account.find().lean();
    for (const d of docs) {
      map.set(String(d.code).toUpperCase(), d);
    }
  }
  accountCache = map;
  accountCacheExpiresAt = now + 30 * 1000;
  return map;
}

function resolveCashOrBankCode(method) {
  return String(method || '').toUpperCase() === 'CASH' ? '1101' : '1102';
}

function resolvePaymentChannelFromMethod(method) {
  return String(method || '').toUpperCase() === 'CASH' ? 'CASH' : 'BANK_TRANSFER';
}

/**
 * Allocate `target` across non-negative weights proportionally so rounded parts sum to `round2(target)` exactly.
 */
function allocateProportionally(target, weights) {
  const totalTarget = round2(Math.max(0, Number(target || 0)));
  const clean = weights.map((w) => Math.max(0, Number(w || 0)));
  const sumW = clean.reduce((s, w) => s + w, 0);
  if (totalTarget <= 0 || sumW <= 0) {
    return clean.map(() => 0);
  }
  const parts = clean.map((w) => round2((totalTarget * w) / sumW));
  const diff = round2(totalTarget - parts.reduce((s, p) => s + p, 0));
  if (Math.abs(diff) > 0) {
    let maxIdx = 0;
    for (let i = 1; i < clean.length; i += 1) {
      if (clean[i] > clean[maxIdx]) maxIdx = i;
    }
    parts[maxIdx] = round2(Math.max(0, parts[maxIdx] + diff));
  }
  return parts;
}

/**
 * Core Double-Entry Journal Posting (idempotent by idempotencyKey)
 */
async function postJournalEntry({
  entryDate = new Date(),
  entryType,
  paymentChannel = 'NONE',
  description,
  idempotencyKey = '',
  refDocType = '',
  refDocId = null,
  refDocNo = '',
  vehicleId = null,
  salesDealId = null,
  financeCompanyId = null,
  partyName = '',
  lines = [],
  attachments = [],
  user,
  strictAccounts = false,
  reversesEntryId = null,
}) {
  if (!user || !user._id) {
    throw createError(400, 'ไม่พบผู้บันทึกใบสำคัญรายวัน');
  }

  const cleanKey = String(idempotencyKey || '').trim() || undefined;
  if (cleanKey) {
    const existing = await JournalEntry.findOne({ idempotencyKey: cleanKey, status: 'POSTED' });
    if (existing) return existing;
  }

  let accMap = await getAccountMap();
  const builtLines = [];
  for (const raw of lines || []) {
    const dr = round2(Number(raw.debit || 0));
    const cr = round2(Number(raw.credit || 0));
    if (dr < 0 || cr < 0) {
      throw createError(400, 'ยอดเดบิตและเครดิตต้องไม่ติดลบ');
    }
    if (dr === 0 && cr === 0) continue;
    if (dr > 0 && cr > 0) {
      throw createError(400, `บรรทัดบัญชี ${raw.accountCode} ไม่สามารถมียอดทั้งเดบิตและเครดิตพร้อมกันได้`);
    }
    const code = String(raw.accountCode || '').trim().toUpperCase();
    let acc = accMap.get(code);
    if (!acc && !strictAccounts && DEFAULT_ACCOUNT_MAP.has(code)) {
      acc = DEFAULT_ACCOUNT_MAP.get(code);
      if (mongoose.connection.readyState === 1) {
        await Account.updateOne({ code }, { $setOnInsert: { ...acc, isActive: true } }, { upsert: true });
        accMap = await getAccountMap({ forceRefresh: true });
      }
    }
    if (!acc) {
      throw createError(400, `ไม่พบรหัสบัญชี "${code}" ในผังบัญชี`);
    }
    if (strictAccounts && acc.isActive === false) {
      throw createError(400, `บัญชี "${code} - ${acc.name}" ถูกปิดใช้งานอยู่`);
    }
    builtLines.push({
      accountCode: code,
      accountName: acc.name,
      debit: dr,
      credit: cr,
      memo: String(raw.memo || '').trim(),
    });
  }

  if (builtLines.length < 2) {
    throw createError(400, 'ใบสำคัญรายวันต้องมีรายการเดบิตและเครดิตอย่างน้อย 2 บรรทัด');
  }

  const totalDebit = round2(builtLines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(builtLines.reduce((s, l) => s + l.credit, 0));
  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.001) {
    throw createError(
      400,
      `สมการบัญชีไม่สมดุล: เดบิต ${totalDebit.toFixed(2)} บาท ≠ เครดิต ${totalCredit.toFixed(2)} บาท`
    );
  }

  const resolvedDate = entryDate instanceof Date ? entryDate : parseThailandActionDate(entryDate);
  const entryNo = await generateDocNo('JV', resolvedDate);

  try {
    const created = await JournalEntry.create({
      entryNo,
      entryDate: resolvedDate,
      entryType,
      paymentChannel,
      description: String(description || '').trim() || `รายการบัญชี ${entryNo}`,
      idempotencyKey: cleanKey,
      refDocType: String(refDocType || '').trim(),
      refDocId: refDocId || null,
      refDocNo: String(refDocNo || '').trim(),
      vehicleId: vehicleId || null,
      salesDealId: salesDealId || null,
      financeCompanyId: financeCompanyId || null,
      partyName: String(partyName || '').trim(),
      lines: builtLines,
      totalDebit,
      totalCredit,
      attachments: Array.isArray(attachments)
        ? attachments
            .filter((a) => a && a.fileId)
            .map((a) => ({ fileId: String(a.fileId).trim(), fileName: String(a.fileName || '').trim() }))
        : [],
      status: 'POSTED',
      reversesEntryId: reversesEntryId || null,
      createdBy: user._id,
    });

    await logAudit({
      user,
      action: `POST_JV_${entryType}`,
      entity: 'JournalEntry',
      entityId: created._id,
      docNo: created.entryNo,
      after: {
        entryType,
        totalDebit: created.totalDebit,
        totalCredit: created.totalCredit,
        refDocNo: created.refDocNo,
      },
      note: created.description,
    });

    return created;
  } catch (err) {
    if (err && err.code === 11000 && cleanKey) {
      const existing = await JournalEntry.findOne({ idempotencyKey: cleanKey, status: 'POSTED' });
      if (existing) return existing;
    }
    throw err;
  }
}

/**
 * VOID + Reversing Entry (immutable double-entry: original stays VOIDED and paired REVERSAL nets it to 0)
 */
async function voidJournalEntry(entryOrId, { reason, user, reversalDate = null }) {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw createError(400, 'กรุณาระบุเหตุผลการกลับรายการ / ยกเลิก (VOID)');
  }
  const orig =
    entryOrId &&
    typeof entryOrId === 'object' &&
    !(entryOrId instanceof mongoose.Types.ObjectId) &&
    entryOrId._id &&
    Array.isArray(entryOrId.lines)
      ? entryOrId
      : await JournalEntry.findById(entryOrId);
  if (!orig) throw createError(404, 'ไม่พบใบสำคัญรายวัน');
  if (orig.status === 'VOIDED') {
    throw createError(400, `ใบสำคัญรายวัน ${orig.entryNo} ถูกยกเลิก (VOIDED) ไปแล้ว`);
  }
  if (orig.entryType === 'REVERSAL') {
    throw createError(400, 'ไม่สามารถยกเลิกใบสำคัญกลับรายการ (REVERSAL) ซ้ำได้');
  }

  const revDate = reversalDate ? parseThailandActionDate(reversalDate) : new Date();
  const reversedLines = (orig.lines || []).map((l) => ({
    accountCode: l.accountCode,
    debit: round2(Number(l.credit || 0)),
    credit: round2(Number(l.debit || 0)),
    memo: `กลับรายการ ${orig.entryNo}${l.memo ? `: ${l.memo}` : ''}`,
  }));

  const reversal = await postJournalEntry({
    entryDate: revDate,
    entryType: 'REVERSAL',
    paymentChannel: orig.paymentChannel || 'NONE',
    description: `กลับรายการ (VOID) ${orig.entryNo}: ${cleanReason}`,
    idempotencyKey: `REVERSAL:${orig._id}`,
    refDocType: orig.refDocType,
    refDocId: orig.refDocId,
    refDocNo: orig.refDocNo,
    vehicleId: orig.vehicleId,
    salesDealId: orig.salesDealId,
    financeCompanyId: orig.financeCompanyId,
    partyName: orig.partyName,
    lines: reversedLines,
    user,
    reversesEntryId: orig._id,
  });

  orig.status = 'VOIDED';
  orig.voidReason = cleanReason;
  orig.voidedBy = user._id;
  orig.voidedAt = new Date();
  orig.reversedByEntryId = reversal._id;
  await orig.save();

  await logAudit({
    user,
    action: 'VOID_JOURNAL_ENTRY',
    entity: 'JournalEntry',
    entityId: orig._id,
    docNo: orig.entryNo,
    before: { status: 'POSTED' },
    after: { status: 'VOIDED', reversedByEntryNo: reversal.entryNo, voidReason: cleanReason },
    note: cleanReason,
  });

  return { original: orig, reversal };
}

async function runAutoPost(label, fn) {
  if (!isLedgerActive()) return null;
  try {
    return await fn();
  } catch (err) {
    if (testModeEnabled) throw err;
    console.error(`[Ledger Auto-Post Error: ${label}]`, err.message);
    return null;
  }
}

async function voidDealPaymentEntries(dealId, paymentId, { reason, user }) {
  return runAutoPost('voidDealPaymentEntries', async () => {
    const rx = new RegExp(`^DEAL_PAYMENT:${String(dealId)}:${String(paymentId)}(?::|$)`);
    const entries = await JournalEntry.find({
      salesDealId: dealId,
      entryType: 'AUTO_BOOKING',
      idempotencyKey: rx,
      status: 'POSTED',
    });
    const out = [];
    for (const e of entries) {
      out.push(await voidJournalEntry(e, { reason, user }));
    }
    return out;
  });
}

async function voidPrepLaborEntries(prepId, { reason, user }) {
  return runAutoPost('voidPrepLaborEntries', async () => {
    const rx = new RegExp(`^PREP_LABOR_ADD:${String(prepId)}:`);
    const entries = await JournalEntry.find({
      refDocType: 'VehiclePrep',
      refDocId: prepId,
      idempotencyKey: rx,
      status: 'POSTED',
    });
    const out = [];
    for (const e of entries) {
      out.push(await voidJournalEntry(e, { reason, user }));
    }
    return out;
  });
}

async function voidEntriesByKeys(keys = [], { reason, user, reversalDate = null }) {
  return runAutoPost('voidEntriesByKeys', async () => {
    const cleanKeys = keys.filter(Boolean);
    if (!cleanKeys.length) return [];
    const entries = await JournalEntry.find({
      idempotencyKey: { $in: cleanKeys },
      status: 'POSTED',
      entryType: { $ne: 'REVERSAL' },
    });
    const out = [];
    for (const e of entries) {
      out.push(await voidJournalEntry(e, { reason, user, reversalDate }));
    }
    return out;
  });
}

// ============================================================================
// Auto-Posting Hooks (Idempotent, Single Point of Stock Deduction)
// ============================================================================

async function postPurchaseReceive({ purchase, apDoc, apTotal = 0, vehicles = [], user }) {
  return runAutoPost('postPurchaseReceive', async () => {
    const isParts = purchase.docType === 'PARTS_PO';
    const invCode = isParts ? '1302' : '1301';
    const apCode = isParts ? '2102' : '2101';
    const firstVehId = vehicles.length === 1 ? vehicles[0]._id : null;

    if (purchase.isTradeIn) {
      const amt = round2(Number(apTotal || purchase.requestedBuyPrice || 0));
      if (amt <= 0) return null;
      return postJournalEntry({
        entryDate: new Date(),
        entryType: 'AUTO_PURCHASE',
        paymentChannel: 'NONE',
        description: `รับรถตีเทิร์นเข้าสต็อกตาม ${purchase.docNo}`,
        idempotencyKey: `TRADEIN_RECEIVE:${purchase._id}`,
        refDocType: 'PurchaseAppraisal',
        refDocId: purchase._id,
        refDocNo: purchase.docNo,
        vehicleId: firstVehId,
        partyName: purchase.sellerInfo?.name || '',
        lines: [
          { accountCode: '1301', debit: amt, memo: `รับรถตีเทิร์น ${purchase.docNo}` },
          { accountCode: '2201', credit: amt, memo: `เครดิตมูลค่ารถตีเทิร์นรอหักใบขาย` },
        ],
        user,
      });
    }

    if (!apDoc || Number(apDoc.grandTotal || 0) <= 0) return null;
    const subtotal = round2(Number(apDoc.subtotal || 0));
    const vatAmount = round2(Number(apDoc.vatAmount || 0));
    const grandTotal = round2(Number(apDoc.grandTotal || 0));
    const lines = [{ accountCode: invCode, debit: subtotal, memo: `รับเข้าตาม ${purchase.docNo}` }];
    if (vatAmount > 0) {
      lines.push({ accountCode: '1401', debit: vatAmount, memo: `ภาษีซื้อ ${apDoc.docNo}` });
    }
    lines.push({ accountCode: apCode, credit: grandTotal, memo: `ตั้งเจ้าหนี้ ${apDoc.docNo}` });

    return postJournalEntry({
      entryDate: apDoc.issueDate || new Date(),
      entryType: 'AUTO_PURCHASE',
      paymentChannel: 'NONE',
      description: `รับ${isParts ? 'อะไหล่/ชุดแต่ง' : 'รถจักรยานยนต์'}เข้าสต็อกตาม ${purchase.docNo} (${apDoc.docNo})`,
      idempotencyKey: `AP_RECEIVE:${apDoc._id}`,
      refDocType: 'AccountingDoc',
      refDocId: apDoc._id,
      refDocNo: apDoc.docNo,
      vehicleId: firstVehId,
      partyName: apDoc.partyName || '',
      lines,
      user,
    });
  });
}

async function postPartRequisitionIssue({ requisition, prep = null, job = null, user }) {
  return runAutoPost('postPartRequisitionIssue', async () => {
    const totalCost = round2(
      (requisition.items || []).reduce(
        (s, it) => s + Number(it.qty || 0) * Number(it.unitCost || 0),
        0
      )
    );
    if (totalCost <= 0) return null;

    let drCode = '5305';
    let entryType = 'AUTO_PREP_COST';
    let label = 'เบิกอะไหล่ใช้งานทั่วไปแผนกช่าง';
    let vehicleId = null;

    if (prep || requisition.refType === 'VEHICLE_PREP') {
      drCode = '1301';
      entryType = 'AUTO_PREP_COST';
      label = `จ่ายอะไหล่ตามใบเบิก ${requisition.reqNo} เข้าใบเตรียมรถ ${requisition.refDocNo || ''}`.trim();
      vehicleId = prep?.vehicleId || null;
    } else if (job || requisition.refType === 'SERVICE_JOB') {
      drCode = '5102';
      entryType = 'AUTO_SERVICE_JOB';
      label = `จ่ายอะไหล่ตามใบเบิก ${requisition.reqNo} เข้าใบงาน ${requisition.refDocNo || ''}`.trim();
    }

    return postJournalEntry({
      entryDate: requisition.issuedAt || new Date(),
      entryType,
      paymentChannel: 'NONE',
      description: label,
      idempotencyKey: `PART_REQ_ISSUE:${requisition._id}`,
      refDocType: 'PartRequisition',
      refDocId: requisition._id,
      refDocNo: requisition.reqNo,
      vehicleId,
      lines: [
        { accountCode: drCode, debit: totalCost, memo: label },
        { accountCode: '1302', credit: totalCost, memo: `ตัดสต็อกตาม ${requisition.reqNo}` },
      ],
      user,
    });
  });
}

async function postPrepDirectPartIssue({ prep, part, user }) {
  return runAutoPost('postPrepDirectPartIssue', async () => {
    const cost = round2(Number(part.totalCost ?? Number(part.qty || 0) * Number(part.unitCost || 0)));
    if (cost <= 0) return null;
    return postJournalEntry({
      entryDate: part.issuedAt || new Date(),
      entryType: 'AUTO_PREP_COST',
      paymentChannel: 'NONE',
      description: `ตัดเบิกอะไหล่ ${part.name} (x${part.qty}) เข้าใบเตรียมรถ ${prep.docNo}`,
      idempotencyKey: `PREP_PART_ISSUE:${prep._id}:${part._id}`,
      refDocType: 'VehiclePrep',
      refDocId: prep._id,
      refDocNo: prep.docNo,
      vehicleId: prep.vehicleId?._id || prep.vehicleId || null,
      lines: [
        { accountCode: '1301', debit: cost, memo: `เพิ่มต้นทุนรถ: ${part.name} x${part.qty}` },
        { accountCode: '1302', credit: cost, memo: `ตัดสต็อก ${part.sku || part.name}` },
      ],
      user,
    });
  });
}

async function postPrepLaborAdd({ prep, laborItem, creditAccountCode = '2102', vehicleStatus = '', user }) {
  return runAutoPost('postPrepLaborAdd', async () => {
    const amt = round2(Number(laborItem.amount || 0));
    if (amt <= 0) return null;
    const crCode = ['1101', '1102', '2102'].includes(String(creditAccountCode))
      ? String(creditAccountCode)
      : '2102';
    const isDelivered = vehicleStatus === 'DELIVERED';
    const drCode = isDelivered ? '5101' : '1301';
    return postJournalEntry({
      entryDate: laborItem.recordedAt || new Date(),
      entryType: 'AUTO_PREP_COST',
      paymentChannel: crCode === '1101' ? 'CASH' : crCode === '1102' ? 'BANK_TRANSFER' : 'NONE',
      description: `ค่าแรง/ซ่อมภายนอก${isDelivered ? ' (หลังส่งมอบ -> 5101)' : 'เข้าต้นทุนรถ'} (${prep.docNo}): ${laborItem.description}`,
      idempotencyKey: `PREP_LABOR_ADD:${prep._id}:${laborItem._id}`,
      refDocType: 'VehiclePrep',
      refDocId: prep._id,
      refDocNo: prep.docNo,
      vehicleId: prep.vehicleId?._id || prep.vehicleId || null,
      lines: [
        { accountCode: drCode, debit: amt, memo: laborItem.description },
        { accountCode: crCode, credit: amt, memo: `ค่าแรง/ซ่อมภายนอก ${prep.docNo}` },
      ],
      user,
    });
  });
}

async function postJobDirectPartIssue({ job, part, user }) {
  return runAutoPost('postJobDirectPartIssue', async () => {
    const cost = round2(Number(part.qty || 0) * Number(part.unitCost || 0));
    if (cost <= 0) return null;
    return postJournalEntry({
      entryDate: part.issuedAt || new Date(),
      entryType: 'AUTO_SERVICE_JOB',
      paymentChannel: 'NONE',
      description: `เบิกอะไหล่ ${part.name} (x${part.qty}) เข้าใบงาน ${job.jobNo}`,
      idempotencyKey: `JOB_PART_ISSUE:${job._id}:${part._id}`,
      refDocType: 'ServiceJob',
      refDocId: job._id,
      refDocNo: job.jobNo,
      lines: [
        { accountCode: '5102', debit: cost, memo: `ต้นทุนอะไหล่ใบงาน ${job.jobNo}` },
        { accountCode: '1302', credit: cost, memo: `ตัดสต็อก ${part.sku || part.name}` },
      ],
      user,
    });
  });
}

/**
 * Record pre-delivery customer payments (BOOKING / DOWN / CASH) as liability 2201 until delivery.
 * Skips FINANCE_PAYOUT (tracked in AR_FINANCE settlement).
 */
async function postDealPayment({ deal, payment, user, keySuffix = '' }) {
  return runAutoPost('postDealPayment', async () => {
    if (!payment || payment.type === 'FINANCE_PAYOUT') return null;
    const amt = round2(Number(payment.amount || 0));
    if (amt <= 0) return null;
    const cashCode = resolveCashOrBankCode(payment.method);
    const key = keySuffix
      ? `DEAL_PAYMENT:${deal._id}:${payment._id}:${keySuffix}`
      : `DEAL_PAYMENT:${deal._id}:${payment._id}`;
    return postJournalEntry({
      entryDate: payment.paidAt || new Date(),
      entryType: 'AUTO_BOOKING',
      paymentChannel: resolvePaymentChannelFromMethod(payment.method),
      description: `รับ${payment.type === 'BOOKING' ? 'เงินจอง' : payment.type === 'DOWN' ? 'เงินดาวน์' : 'เงินมัดจำค่ารถ'} ตามใบที่ 3 (${deal.docNo})`,
      idempotencyKey: key,
      refDocType: 'SalesDeal',
      refDocId: deal._id,
      refDocNo: deal.docNo,
      vehicleId: deal.vehicleId?._id || deal.vehicleId || null,
      salesDealId: deal._id,
      lines: [
        { accountCode: cashCode, debit: amt, memo: `รับเงิน (${payment.method || 'TRANSFER'}) ${payment.referenceNo || ''}`.trim() },
        { accountCode: '2201', credit: amt, memo: `เงินมัดจำรับล่วงหน้า ${deal.docNo}` },
      ],
      user,
    });
  });
}

async function postDelivery({ delivery, deal, vehicle, deductedBundleCost = 0, user }) {
  return runAutoPost('postDelivery', async () => {
    const bundledGross = round2(
      (deal.bundledAccessories || []).reduce(
        (s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0),
        0
      )
    );
    const vehGross = round2(Number(deal.vehiclePrice || 0));
    const discount = round2(Number(deal.discountAmount || 0));
    const netSale = Math.max(0, round2(vehGross + bundledGross - discount));
    const tradeInValue = round2(Number(deal.tradeInValue || 0));
    const financeAmt = deal.saleType === 'FINANCE' ? round2(Number(deal.financeInfo?.financeAmount || 0)) : 0;

    // Check if an active Tax Invoice already exists for this deal so VAT is recognized accurately
    const existingInv = await AccountingDoc.findOne({
      docType: 'TAX_INV_RECEIPT',
      refType: 'SalesDeal',
      refId: deal._id,
      status: { $ne: 'VOID' },
    })
      .select('vatAmount subtotal grandTotal docNo')
      .lean();
    const vatAmount = existingInv ? Math.min(netSale, round2(Number(existingInv.vatAmount || 0))) : 0;
    const netExVat = round2(netSale - vatAmount);

    // Determine which customer payments were already posted to 2201 vs not yet posted (legacy deals)
    const customerPayments = (deal.payments || []).filter((p) => p.type !== 'FINANCE_PAYOUT');
    const existingDepositEntries = await JournalEntry.find({
      salesDealId: deal._id,
      entryType: 'AUTO_BOOKING',
      status: 'POSTED',
    })
      .select('idempotencyKey totalCredit')
      .lean();

    const postedDepositByPayId = new Set();
    let totalPostedDeposit = 0;
    for (const je of existingDepositEntries) {
      totalPostedDeposit = round2(totalPostedDeposit + Number(je.totalCredit || 0));
      const parts = String(je.idempotencyKey || '').split(':');
      if (parts[0] === 'DEAL_PAYMENT' && parts[2]) postedDepositByPayId.add(parts[2]);
    }

    let dr2201 = round2(totalPostedDeposit + tradeInValue);
    let dr1101 = 0;
    let dr1102 = 0;
    for (const p of customerPayments) {
      if (postedDepositByPayId.has(String(p._id))) continue;
      const amt = round2(Number(p.amount || 0));
      if (resolveCashOrBankCode(p.method) === '1101') dr1101 = round2(dr1101 + amt);
      else dr1102 = round2(dr1102 + amt);
    }

    let dr1202 = financeAmt;
    const sumDr = round2(dr2201 + dr1101 + dr1102 + dr1202);
    let dr1201 = 0;
    let cr2201Excess = 0;
    const diff = round2(netSale - sumDr);
    if (diff > 0.009) {
      dr1201 = diff;
    } else if (diff < -0.009) {
      // If customer overpaid (or deposit slightly exceeds netSale), keep excess in 2201
      const excess = round2(Math.abs(diff));
      if (dr2201 >= excess) dr2201 = round2(dr2201 - excess);
      else cr2201Excess = excess;
    }

    const lines = [];
    if (netSale > 0) {
      if (dr2201 > 0) lines.push({ accountCode: '2201', debit: dr2201, memo: `ล้างเงินมัดจำ/จอง/ตีเทิร์น ${deal.docNo}` });
      if (dr1101 > 0) lines.push({ accountCode: '1101', debit: dr1101, memo: `รับเงินสด ${deal.docNo}` });
      if (dr1102 > 0) lines.push({ accountCode: '1102', debit: dr1102, memo: `รับเงินโอน ${deal.docNo}` });
      if (dr1202 > 0) lines.push({ accountCode: '1202', debit: dr1202, memo: `ตั้งลูกหนี้ไฟแนนซ์ ${delivery.docNo}` });
      if (dr1201 > 0) lines.push({ accountCode: '1201', debit: dr1201, memo: `ยอดค้างรับลูกค้า ${deal.docNo}` });

      const vehRevCode = vehicle.condition === 'NEW' ? '4101' : '4102';
      const [vehRev, accRev] = allocateProportionally(netExVat, [vehGross, bundledGross]);
      if (vehRev > 0) lines.push({ accountCode: vehRevCode, credit: vehRev, memo: `ขายรถ${vehicle.condition === 'NEW' ? 'มือ 1' : 'มือ 2'} ${vehicle.vin}` });
      if (accRev > 0) lines.push({ accountCode: '4103', credit: accRev, memo: `ชุดแต่งพ่วงขาย ${deal.docNo}` });
      if (vatAmount > 0) lines.push({ accountCode: '2301', credit: vatAmount, memo: `ภาษีขาย ${existingInv.docNo}` });
      if (cr2201Excess > 0) lines.push({ accountCode: '2201', credit: cr2201Excess, memo: `เงินรับเกินรอคืน ${deal.docNo}` });
    }

    // COGS — Vehicle (already includes purchaseCost + reconParts + reconLabor + prep-issued accessoryCost)
    const vehCost = round2(Number(vehicle.costSummary?.totalCost || 0));
    if (vehCost > 0) {
      lines.push({ accountCode: '5101', debit: vehCost, memo: `ต้นทุนขายรถ ${vehicle.vin}` });
      lines.push({ accountCode: '1301', credit: vehCost, memo: `ตัดสต็อกรถ ${vehicle.vin}` });
    }

    // COGS — Only bundled accessories physically deducted at delivery (not already issued via ACCESSORY_INSTALL prep)
    const extraBundleCost = round2(Number(deductedBundleCost || 0));
    if (extraBundleCost > 0) {
      lines.push({ accountCode: '5102', debit: extraBundleCost, memo: `ต้นทุนชุดแต่งพ่วงตัดตอนส่งมอบ ${delivery.docNo}` });
      lines.push({ accountCode: '1302', credit: extraBundleCost, memo: `ตัดสต็อกชุดแต่ง ${delivery.docNo}` });
    }

    if (lines.length < 2) return null;

    let paymentChannel = 'FINANCE';
    if (deal.saleType !== 'FINANCE') {
      const hasCash = customerPayments.some((p) => resolveCashOrBankCode(p.method) === '1101');
      const hasBank = customerPayments.some((p) => resolveCashOrBankCode(p.method) === '1102');
      paymentChannel = hasCash && hasBank ? 'MIXED' : hasCash ? 'CASH' : 'BANK_TRANSFER';
    }

    return postJournalEntry({
      entryDate: delivery.deliveryDate || new Date(),
      entryType: 'AUTO_DELIVERY',
      paymentChannel,
      description: `ส่งมอบรถและรับรู้รายได้ ${delivery.docNo} (${deal.docNo} / VIN: ${vehicle.vin})`,
      idempotencyKey: `DELIVERY:${delivery._id}`,
      refDocType: 'Delivery',
      refDocId: delivery._id,
      refDocNo: delivery.docNo,
      vehicleId: vehicle._id,
      salesDealId: deal._id,
      financeCompanyId: deal.financeInfo?.financeCompanyId?._id || deal.financeInfo?.financeCompanyId || null,
      partyName: deal.customerId?.fullName || '',
      lines,
      user,
    });
  });
}

/**
 * When a Tax Invoice is issued AFTER a SalesDeal was already delivered, reclassify VAT from 4101/4102 -> 2301.
 */
async function postDealInvoiceVatReclass({ deal, accDoc, vehicleCondition = 'NEW', user }) {
  return runAutoPost('postDealInvoiceVatReclass', async () => {
    if (deal.status !== 'COMPLETED') return null;
    const vatAmount = round2(Number(accDoc.vatAmount || 0));
    if (vatAmount <= 0) return null;
    const revCode = vehicleCondition === 'NEW' ? '4101' : '4102';
    return postJournalEntry({
      entryDate: accDoc.issueDate || new Date(),
      entryType: 'AUTO_DELIVERY',
      paymentChannel: deal.saleType === 'FINANCE' ? 'FINANCE' : resolvePaymentChannelFromMethod(accDoc.paymentMethod),
      description: `แยกภาษีขาย (VAT 7%) จากใบกำกับภาษีหลังส่งมอบ ${accDoc.docNo} (${deal.docNo})`,
      idempotencyKey: `DEAL_VAT_RECLASS:${accDoc._id}`,
      refDocType: 'AccountingDoc',
      refDocId: accDoc._id,
      refDocNo: accDoc.docNo,
      vehicleId: deal.vehicleId?._id || deal.vehicleId || null,
      salesDealId: deal._id,
      partyName: accDoc.partyName || '',
      lines: [
        { accountCode: revCode, debit: vatAmount, memo: `หักส่วน VAT ออกใบกำกับ ${accDoc.docNo}` },
        { accountCode: '2301', credit: vatAmount, memo: `ภาษีขาย ${accDoc.docNo}` },
      ],
      user,
    });
  });
}

async function postAccountingSettlement({
  doc,
  payment,
  isPartsPurchase = false,
  salesDealId = null,
  commissionAmount = 0,
  whtAmount = 0,
  user,
}) {
  return runAutoPost('postAccountingSettlement', async () => {
    const payAmt = round2(Number(payment.amount || 0));
    if (payAmt <= 0) return null;
    const cashCode = resolveCashOrBankCode(payment.method);
    let channel = resolvePaymentChannelFromMethod(payment.method);
    const lines = [];
    let entryType = 'AUTO_FINANCE_RECEIPT';
    let desc = '';

    if (doc.docType === 'AR_FINANCE') {
      lines.push({ accountCode: cashCode, debit: payAmt, memo: `รับโอนจากไฟแนนซ์ ${doc.docNo}` });
      lines.push({ accountCode: '1202', credit: payAmt, memo: `ตัดลูกหนี้ไฟแนนซ์ ${doc.docNo}` });
      const com = round2(Math.max(0, Number(commissionAmount || 0)));
      if (com > 0) {
        lines.push({ accountCode: cashCode, debit: com, memo: `รับค่าคอม/ค่าจัดไฟแนนซ์ ${doc.docNo}` });
        lines.push({ accountCode: '4201', credit: com, memo: `รายได้ค่าคอมไฟแนนซ์ ${doc.partyName}` });
      }
      entryType = 'AUTO_FINANCE_RECEIPT';
      channel = 'FINANCE';
      desc = `รับเงินจากบริษัทไฟแนนซ์ ${doc.docNo} (${doc.partyName})`;
    } else if (doc.docType === 'AR_CLAIM' || doc.docType === 'TAX_INV_RECEIPT') {
      lines.push({ accountCode: cashCode, debit: payAmt, memo: `รับชำระ ${doc.docNo}` });
      lines.push({ accountCode: '1201', credit: payAmt, memo: `ตัดลูกหนี้ ${doc.docNo}` });
      entryType = 'AUTO_FINANCE_RECEIPT';
      desc = `รับชำระลูกหนี้ ${doc.docNo} (${doc.partyName})`;
    } else if (doc.docType === 'AP_SUPPLIER' || doc.docType === 'PAYMENT_VOUCHER') {
      const apCode = doc.docType === 'AP_SUPPLIER' && !isPartsPurchase && doc.refType === 'PurchaseAppraisal' ? '2101' : '2102';
      const wht = round2(Math.max(0, Math.min(payAmt, Number(whtAmount || 0))));
      const netCash = round2(payAmt - wht);
      lines.push({ accountCode: apCode, debit: payAmt, memo: `ชำระเจ้าหนี้ ${doc.docNo}` });
      if (netCash > 0) lines.push({ accountCode: cashCode, credit: netCash, memo: `จ่ายชำระ ${doc.docNo}` });
      if (wht > 0) lines.push({ accountCode: '2302', credit: wht, memo: `หัก ณ ที่จ่าย ${doc.docNo}` });
      entryType = 'AUTO_PURCHASE';
      desc = `จ่ายชำระเจ้าหนี้ ${doc.docNo} (${doc.partyName})`;
    } else if (doc.docType === 'CREDIT_NOTE') {
      lines.push({ accountCode: '1201', debit: payAmt, memo: `จ่ายคืนตามใบลดหนี้ ${doc.docNo}` });
      lines.push({ accountCode: cashCode, credit: payAmt, memo: `คืนเงิน ${doc.docNo}` });
      entryType = 'MANUAL_ADJUSTMENT';
      desc = `จ่ายคืนเงินตามใบลดหนี้ ${doc.docNo}`;
    } else {
      return null;
    }

    return postJournalEntry({
      entryDate: payment.paidAt || new Date(),
      entryType,
      paymentChannel: channel,
      description: desc,
      idempotencyKey: `SETTLE:${doc._id}:${payment._id}`,
      refDocType: 'AccountingDoc',
      refDocId: doc._id,
      refDocNo: doc.docNo,
      salesDealId: salesDealId || (doc.refType === 'SalesDeal' ? doc.refId : null),
      partyName: doc.partyName || '',
      lines,
      attachments: payment.slipFileId ? [{ fileId: payment.slipFileId, fileName: 'สลิปชำระเงิน' }] : [],
      user,
    });
  });
}

async function postPosSale({ accDoc, totalCost = 0, user }) {
  return runAutoPost('postPosSale', async () => {
    const grandTotal = round2(Number(accDoc.grandTotal || 0));
    const subtotal = round2(Number(accDoc.subtotal || 0));
    const vatAmount = round2(Number(accDoc.vatAmount || 0));
    const cogs = round2(Math.max(0, Number(totalCost || 0)));
    const cashCode = resolveCashOrBankCode(accDoc.paymentMethod);

    const lines = [];
    if (grandTotal > 0) {
      lines.push({ accountCode: cashCode, debit: grandTotal, memo: `รับเงินขายหน้าร้าน ${accDoc.docNo}` });
      if (subtotal > 0) lines.push({ accountCode: '4103', credit: subtotal, memo: `ขายอะไหล่/ชุดแต่ง POS` });
      if (vatAmount > 0) lines.push({ accountCode: '2301', credit: vatAmount, memo: `ภาษีขาย POS ${accDoc.docNo}` });
    }
    if (cogs > 0) {
      lines.push({ accountCode: '5102', debit: cogs, memo: `ต้นทุนขาย POS ${accDoc.docNo}` });
      lines.push({ accountCode: '1302', credit: cogs, memo: `ตัดสต็อก POS ${accDoc.docNo}` });
    }
    if (lines.length < 2) return null;

    return postJournalEntry({
      entryDate: accDoc.issueDate || new Date(),
      entryType: 'AUTO_POS',
      paymentChannel: resolvePaymentChannelFromMethod(accDoc.paymentMethod),
      description: `ขายสินค้าหน้าร้าน POS ${accDoc.docNo}`,
      idempotencyKey: `POS_SALE:${accDoc._id}`,
      refDocType: 'AccountingDoc',
      refDocId: accDoc._id,
      refDocNo: accDoc.docNo,
      partyName: accDoc.partyName || '',
      lines,
      user,
    });
  });
}

/**
 * Post ServiceJob billing revenue & VAT ONLY (COGS 5102/1302 was already posted once at physical part issue — Addendum #2).
 * Splits labor between 4301 (REPAIR) and 4302 (MAINTENANCE/TUNING/CARE/CLAIM/OTHER) using ServiceCatalog category — Addendum #4.
 */
async function postServiceJobBill({ job, accDoc, user }) {
  return runAutoPost('postServiceJobBill', async () => {
    const grandTotal = round2(Number(accDoc.grandTotal || 0));
    const subtotal = round2(Number(accDoc.subtotal || 0));
    const vatAmount = round2(Number(accDoc.vatAmount || 0));
    if (grandTotal <= 0) return null;

    let repairGross = 0;
    let serviceGross = 0;
    for (const l of job.laborItems || []) {
      const amt = Number(l.amount ?? Number(l.qty || 1) * Number(l.unitPrice || 0));
      const cat = String(l.category || '').toUpperCase();
      if (cat === 'REPAIR' || (!cat && job.jobType === 'REPAIR')) {
        repairGross += amt;
      } else {
        serviceGross += amt;
      }
    }
    const partsGross = (job.issuedParts || []).reduce(
      (s, p) => s + Number(p.qty || 0) * Number(p.unitPrice || 0),
      0
    );

    if (repairGross + serviceGross + partsGross <= 0) {
      if (job.jobType === 'REPAIR') repairGross = subtotal;
      else serviceGross = subtotal;
    }

    const [cr4301, cr4302, cr4103] = allocateProportionally(subtotal, [
      repairGross,
      serviceGross,
      partsGross,
    ]);

    const isClaimAr = accDoc.docType === 'AR_CLAIM' || accDoc.status !== 'PAID';
    const drCode = isClaimAr ? '1201' : resolveCashOrBankCode(accDoc.paymentMethod);

    const lines = [
      { accountCode: drCode, debit: grandTotal, memo: isClaimAr ? `ตั้งลูกหนี้งานเคลม ${job.jobNo}` : `รับเงินใบงาน ${job.jobNo}` },
    ];
    if (cr4301 > 0) lines.push({ accountCode: '4301', credit: cr4301, memo: `ค่าซ่อม ${job.jobNo}` });
    if (cr4302 > 0) lines.push({ accountCode: '4302', credit: cr4302, memo: `ค่าบริการ/ซ่อมบำรุง ${job.jobNo}` });
    if (cr4103 > 0) lines.push({ accountCode: '4103', credit: cr4103, memo: `ค่าอะไหล่ในใบงาน ${job.jobNo}` });
    if (vatAmount > 0) lines.push({ accountCode: '2301', credit: vatAmount, memo: `ภาษีขาย ${accDoc.docNo}` });

    return postJournalEntry({
      entryDate: accDoc.issueDate || new Date(),
      entryType: 'AUTO_SERVICE_JOB',
      paymentChannel: isClaimAr ? 'NONE' : resolvePaymentChannelFromMethod(accDoc.paymentMethod),
      description: `ปิดบิลใบงานช่าง ${job.jobNo} (${accDoc.docNo})`,
      idempotencyKey: `JOB_BILL:${accDoc._id}`,
      refDocType: 'AccountingDoc',
      refDocId: accDoc._id,
      refDocNo: accDoc.docNo,
      partyName: accDoc.partyName || '',
      lines,
      user,
    });
  });
}

async function postManualAccountingDoc({ doc, expenseAccountCode = '5306', revenueAccountCode = '4302', user }) {
  return runAutoPost('postManualAccountingDoc', async () => {
    const grandTotal = round2(Number(doc.grandTotal || 0));
    const subtotal = round2(Number(doc.subtotal || 0));
    const vatAmount = round2(Number(doc.vatAmount || 0));
    if (grandTotal <= 0) return null;

    const isPaid = doc.status === 'PAID';
    const cashCode = resolveCashOrBankCode(doc.paymentMethod);
    const lines = [];
    let entryType = 'MANUAL_ADJUSTMENT';

    if (doc.docType === 'TAX_INV_RECEIPT' || doc.docType === 'AR_CLAIM' || doc.docType === 'AR_FINANCE') {
      const drCode = isPaid ? cashCode : doc.docType === 'AR_FINANCE' ? '1202' : '1201';
      lines.push({ accountCode: drCode, debit: grandTotal, memo: `ออกเอกสาร ${doc.docNo}` });
      if (subtotal > 0) lines.push({ accountCode: revenueAccountCode, credit: subtotal, memo: doc.note || doc.docNo });
      if (vatAmount > 0) lines.push({ accountCode: '2301', credit: vatAmount, memo: `ภาษีขาย ${doc.docNo}` });
      entryType = 'MANUAL_ADJUSTMENT';
    } else if (doc.docType === 'PAYMENT_VOUCHER' || doc.docType === 'AP_SUPPLIER') {
      const crCode = isPaid ? cashCode : '2102';
      if (subtotal > 0) lines.push({ accountCode: expenseAccountCode, debit: subtotal, memo: doc.note || doc.docNo });
      if (vatAmount > 0) lines.push({ accountCode: '1401', debit: vatAmount, memo: `ภาษีซื้อ ${doc.docNo}` });
      lines.push({ accountCode: crCode, credit: grandTotal, memo: `ออกเอกสาร ${doc.docNo}` });
      entryType = 'MANUAL_EXPENSE';
    } else if (doc.docType === 'CREDIT_NOTE') {
      const crCode = isPaid ? cashCode : '1201';
      if (subtotal > 0) lines.push({ accountCode: revenueAccountCode, debit: subtotal, memo: `ลดหนี้ ${doc.docNo}` });
      if (vatAmount > 0) lines.push({ accountCode: '2301', debit: vatAmount, memo: `ลดภาษีขาย ${doc.docNo}` });
      lines.push({ accountCode: crCode, credit: grandTotal, memo: `ใบลดหนี้ ${doc.docNo}` });
      entryType = 'MANUAL_ADJUSTMENT';
    } else {
      return null;
    }

    if (lines.length < 2) return null;
    return postJournalEntry({
      entryDate: doc.issueDate || new Date(),
      entryType,
      paymentChannel: isPaid ? resolvePaymentChannelFromMethod(doc.paymentMethod) : 'NONE',
      description: `ออกเอกสารบัญชี ${doc.docNo} (${doc.partyName})`,
      idempotencyKey: `MANUAL_DOC:${doc._id}`,
      refDocType: 'AccountingDoc',
      refDocId: doc._id,
      refDocNo: doc.docNo,
      salesDealId: doc.refType === 'SalesDeal' ? doc.refId : null,
      partyName: doc.partyName || '',
      lines,
      attachments: doc.slipFileId ? [{ fileId: doc.slipFileId, fileName: 'สลิปชำระเงิน' }] : [],
      user,
    });
  });
}

async function postStockAuditAdjust({ movement, product, user }) {
  return runAutoPost('postStockAuditAdjust', async () => {
    const qtyChange = Number(movement.qtyChange || 0);
    const unitCost = Number(movement.unitCost ?? product?.avgCost ?? 0);
    const amt = round2(Math.abs(qtyChange) * unitCost);
    if (!qtyChange || amt <= 0) return null;
    const isGain = qtyChange > 0;
    const skuLabel = product?.sku || product?.name || movement.docNo;
    return postJournalEntry({
      entryDate: movement.approvedAt || movement.createdAt || new Date(),
      entryType: 'MANUAL_ADJUSTMENT',
      paymentChannel: 'NONE',
      description: `ปรับปรุงยอดสต็อก ${movement.docNo} (${skuLabel} ${isGain ? '+' : ''}${qtyChange}): ${movement.note || 'ตรวจนับสต็อก'}`,
      idempotencyKey: `STOCK_AUDIT:${movement._id}`,
      refDocType: 'StockMovement',
      refDocId: movement._id,
      refDocNo: movement.docNo,
      lines: isGain
        ? [
            { accountCode: '1302', debit: amt, memo: `ปรับเพิ่มสต็อก ${skuLabel}` },
            { accountCode: '5306', credit: amt, memo: `ผลต่างตรวจนับสต็อก (เกิน) ${movement.docNo}` },
          ]
        : [
            { accountCode: '5306', debit: amt, memo: `ผลต่างตรวจนับสต็อก (ขาด) ${movement.docNo}` },
            { accountCode: '1302', credit: amt, memo: `ปรับลดสต็อก ${skuLabel}` },
          ],
      user,
    });
  });
}

async function postVehicleOtherCostAdjust({ vehicle, delta, user }) {
  return runAutoPost('postVehicleOtherCostAdjust', async () => {
    const diff = round2(Number(delta || 0));
    if (Math.abs(diff) <= 0.009) return null;
    const isDelivered = vehicle.status === 'DELIVERED';
    const costCode = isDelivered ? '5101' : '1301';
    const absAmt = round2(Math.abs(diff));
    const isIncrease = diff > 0;
    return postJournalEntry({
      entryDate: new Date(),
      entryType: 'AUTO_PREP_COST',
      paymentChannel: 'NONE',
      description: `ปรับต้นทุนดำเนินการอื่นของรถ ${vehicle.vin} (${isIncrease ? '+' : '-'}${absAmt.toLocaleString()} บาท)`,
      idempotencyKey: `VEH_OTHER_COST:${vehicle._id}:${Date.now()}`,
      refDocType: 'Vehicle',
      refDocId: vehicle._id,
      refDocNo: vehicle.vin,
      vehicleId: vehicle._id,
      lines: isIncrease
        ? [
            { accountCode: costCode, debit: absAmt, memo: `ต้นทุนอื่นเพิ่ม ${vehicle.vin}` },
            { accountCode: '2102', credit: absAmt, memo: `ตั้งค้างจ่ายต้นทุนอื่น ${vehicle.vin}` },
          ]
        : [
            { accountCode: '2102', debit: absAmt, memo: `ลดยอดค้างจ่ายต้นทุนอื่น ${vehicle.vin}` },
            { accountCode: costCode, credit: absAmt, memo: `ลดต้นทุนอื่น ${vehicle.vin}` },
          ],
      user,
    });
  });
}

/**
 * Aggregate Debit/Credit per accountCode.
 * Includes BOTH POSTED and VOIDED entries because every VOIDED entry is paired with its exact REVERSAL (net = 0).
 */
async function aggregateAccountTotals({ dateFrom = null, dateTo = null, groupByChannel = false } = {}) {
  const match = {};
  if (dateFrom || dateTo) {
    match.entryDate = {};
    if (dateFrom) match.entryDate.$gte = dateFrom;
    if (dateTo) match.entryDate.$lte = dateTo;
  }

  const pipeline = [];
  if (Object.keys(match).length > 0) pipeline.push({ $match: match });
  pipeline.push({ $unwind: '$lines' });
  pipeline.push({
    $group: {
      _id: groupByChannel
        ? { code: '$lines.accountCode', channel: '$paymentChannel' }
        : '$lines.accountCode',
      debit: { $sum: '$lines.debit' },
      credit: { $sum: '$lines.credit' },
    },
  });

  const rows = await JournalEntry.aggregate(pipeline);
  if (groupByChannel) {
    const byCodeChannel = new Map();
    for (const r of rows) {
      const code = r._id.code;
      const ch = r._id.channel || 'NONE';
      if (!byCodeChannel.has(code)) byCodeChannel.set(code, new Map());
      byCodeChannel.get(code).set(ch, { debit: round2(r.debit), credit: round2(r.credit) });
    }
    return byCodeChannel;
  }

  const byCode = new Map();
  for (const r of rows) {
    byCode.set(r._id, { debit: round2(r.debit), credit: round2(r.credit) });
  }
  return byCode;
}

module.exports = {
  DEFAULT_ACCOUNTS,
  DEFAULT_ACCOUNT_MAP,
  setTestMode,
  isLedgerActive,
  ensureDefaultAccounts,
  getAccountMap,
  clearAccountCache,
  resolveCashOrBankCode,
  resolvePaymentChannelFromMethod,
  allocateProportionally,
  getThailandDateStr,
  getThailandMonthStr,
  parseThailandDateStart,
  parseThailandDateEnd,
  parseThailandActionDate,
  postJournalEntry,
  voidJournalEntry,
  voidEntriesByKeys,
  voidDealPaymentEntries,
  voidPrepLaborEntries,
  postPurchaseReceive,
  postPartRequisitionIssue,
  postPrepDirectPartIssue,
  postPrepLaborAdd,
  postJobDirectPartIssue,
  postDealPayment,
  postDelivery,
  postDealInvoiceVatReclass,
  postAccountingSettlement,
  postPosSale,
  postServiceJobBill,
  postManualAccountingDoc,
  postStockAuditAdjust,
  postVehicleOtherCostAdjust,
  aggregateAccountTotals,
};
