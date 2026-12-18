import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  bahtText,
  statusBadge,
  statusLabel,
  DOC_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  confirmDialog,
  renderPagination,
  loadingState,
  bindLiveSearch,
  renderSearchableSelect,
  bindSearchableSelect,
  refreshIcons,
} from '../utils/ui.js';
import { renderAccountingCoa } from './accountingCoa.js';
import { renderInfoTooltip } from '../components/uiKit.js';
import { renderFinancialReports } from './financialReports.js';

const TH_OFFSET_MS = 7 * 60 * 60 * 1000;
const OUTFLOW_TYPES = new Set(['PAYMENT_VOUCHER', 'AP_SUPPLIER', 'CREDIT_NOTE']);
const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const RECON_SOURCE_LABELS = {
  DEAL_BOOKING: 'เงินจองรถ (ใบที่ 3)',
  DEAL_DOWN: 'เงินดาวน์รถ (ใบที่ 3)',
  DEAL_CASH: 'ชำระเงินสดค่ารถ (ใบที่ 3)',
  DEAL_FINANCE_PAYOUT: 'ไฟแนนซ์โอนจ่าย (ใบที่ 3)',
  TAX_INV_RECEIPT: 'ใบกำกับภาษี / ใบเสร็จ',
  PAYMENT_VOUCHER: 'ใบสำคัญจ่าย (PV)',
  AR_FINANCE: 'รับชำระลูกหนี้ไฟแนนซ์',
  AP_SUPPLIER: 'จ่ายชำระเจ้าหนี้คู่ค้า',
  AR_CLAIM: 'รับชำระลูกหนี้งานเคลม',
  CREDIT_NOTE: 'ใบลดหนี้ (CN)',
};

const QUICK_VOID_REASONS = [
  'ออกชื่อหรือที่อยู่ลูกค้า/คู่ค้าผิด',
  'จำนวนเงินหรือโหมด VAT ไม่ถูกต้อง',
  'ออกเอกสารซ้ำซ้อน',
  'ยกเลิกรายการ / ออกเอกสารใหม่แทน',
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getTodayTh() {
  return new Date(Date.now() + TH_OFFSET_MS).toISOString().slice(0, 10);
}

function getCurrentMonthTh() {
  return getTodayTh().slice(0, 7);
}

function shiftDateStr(dateStr, deltaDays) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : getTodayTh();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function shiftMonthStr(monthStr, deltaMonths) {
  const base = /^\d{4}-\d{2}$/.test(monthStr) ? monthStr : getCurrentMonthTh();
  const [y, m] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return dt.toISOString().slice(0, 7);
}

function formatThaiMonth(monthStr) {
  const [y, m] = String(monthStr || '').split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthStr || '-';
  return `${THAI_MONTHS[m - 1]} ${y + 543}`;
}

function fmtTimeTh(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  });
}

function fmtDateIsoTh(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + TH_OFFSET_MS).toISOString().slice(0, 10);
}

function getOverdueDays(dueDate, status) {
  if (!dueDate || !['UNPAID', 'PARTIAL'].includes(status)) return 0;
  const dueStr = fmtDateIsoTh(dueDate);
  const todayStr = getTodayTh();
  if (!dueStr || dueStr >= todayStr) return 0;
  const dueMs = new Date(`${dueStr}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((todayMs - dueMs) / 86400000));
}

function calcVatLocal({ amount = 0, vatMode = 'INCLUSIVE', costBasis = 0 }) {
  const val = Math.max(0, Number(amount) || 0);
  const cost = Math.max(0, Number(costBasis) || 0);
  switch (vatMode) {
    case 'INCLUSIVE': {
      const subtotal = round2(val / 1.07);
      return { subtotal, vatAmount: round2(val - subtotal), grandTotal: round2(val), margin: 0 };
    }
    case 'EXCLUSIVE': {
      const subtotal = round2(val);
      const vatAmount = round2(subtotal * 0.07);
      return { subtotal, vatAmount, grandTotal: round2(subtotal + vatAmount), margin: 0 };
    }
    case 'USED_MARGIN': {
      const margin = Math.max(0, round2(val - cost));
      const vatAmount = round2((margin * 7) / 107);
      return { subtotal: round2(val - vatAmount), vatAmount, grandTotal: round2(val), margin };
    }
    case 'NO_VAT':
    default:
      return { subtotal: round2(val), vatAmount: 0, grandTotal: round2(val), margin: 0 };
  }
}

function getPrintType(docType) {
  if (docType === 'TAX_INV_RECEIPT') return 'TAX_INVOICE';
  if (docType === 'PAYMENT_VOUCHER') return 'PAYMENT_VOUCHER';
  if (docType === 'CREDIT_NOTE') return 'CREDIT_NOTE';
  return 'ACCOUNTING_DOC';
}

function getSettleVerb(docType) {
  return OUTFLOW_TYPES.has(docType) ? 'จ่ายเงิน' : 'รับเงิน';
}

function getDocTypeBadge(docType) {
  const map = {
    TAX_INV_RECEIPT: ['INV', 'bg-blue-50 text-[#1D4ED8] border-blue-200'],
    PAYMENT_VOUCHER: ['PV', 'bg-rose-50 text-rose-700 border-rose-200'],
    AR_FINANCE: ['AR ไฟแนนซ์', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
    AR_CLAIM: ['AR เคลม', 'bg-teal-50 text-teal-700 border-teal-200'],
    AP_SUPPLIER: ['AP เจ้าหนี้', 'bg-amber-50 text-amber-800 border-amber-200'],
    CREDIT_NOTE: ['CN ลดหนี้', 'bg-purple-50 text-purple-700 border-purple-200'],
  };
  const [short, cls] = map[docType] || [docType, 'bg-slate-100 text-slate-700 border-slate-200'];
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap ${cls}">${escapeHtml(short)}</span>`;
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindPaginationButtons(rootEl, onPage) {
  rootEl.querySelectorAll('[data-page]').forEach((btn) => {
    btn.onclick = () => {
      const next = Number(btn.dataset.page);
      if (next >= 1 && !btn.disabled) onPage(next);
    };
  });
}

function renderMethodOptions(selected = 'TRANSFER') {
  return Object.entries(PAYMENT_METHOD_LABELS)
    .map(
      ([k, lbl]) =>
        `<option value="${k}" ${k === selected ? 'selected' : ''}>${escapeHtml(lbl)}</option>`
    )
    .join('');
}

export async function renderAccounting(container, { user, navigate, canSeeCosts = true, routeParams = {} }) {
  const isSales = user.role === 'SALES';
  const isMgmt = user.role === 'MANAGEMENT';
  const canUseLedger = ['MANAGEMENT', 'ACCOUNTING'].includes(user.role);
  const showFull = !isSales && canSeeCosts !== false;

  const TAB_ALIAS = { verify: 'deals_verify', 'ar-ap': 'docs', ledger: 'coa' };
  const reqTab = TAB_ALIAS[routeParams.initialTab] || routeParams.initialTab;
  let tab = reqTab || 'docs'; // 'docs' | 'deals_verify' | 'recon' | 'vat_report' | 'coa' | 'reports' | 'profit'
  let reqSeq = 0;

  let docFilter = {
    docType: '',
    status: '',
    overdue: '',
    pendingVoid: '',
    search: tab === 'docs' && routeParams.search ? routeParams.search : '',
    dateFrom: '',
    dateTo: '',
    page: 1,
    limit: 25,
  };
  let activeQuickPill = 'ALL';

  let dealFilter = {
    search: tab === 'deals_verify' && routeParams.search ? routeParams.search : '',
    dealStatus: 'ALL',
    settlementStatus: '',
    invoiceStatus: '',
    saleType: '',
    page: 1,
    limit: 20,
  };

  let reconDate = getTodayTh();

  let vatFilter = {
    month: getCurrentMonthTh(),
    includeVoid: '1',
    includeNoVat: '0',
  };

  let profitFilter = {
    search: '',
    condition: '',
    saleType: '',
    dateFrom: '',
    dateTo: '',
    page: 1,
    limit: 50,
  };

  let latestSummary = null;
  let latestVatData = null;
  let partyCache = null;

  async function loadPartyDirectory() {
    if (partyCache) return partyCache;
    if (isSales) {
      partyCache = { customers: [], suppliers: [], financeCompanies: [] };
      return partyCache;
    }
    const [custRes, supRes, finRes] = await Promise.all([
      api.get('/api/customers', { limit: 300 }).catch(() => ({ data: [] })),
      api.get('/api/suppliers').catch(() => ({ data: [] })),
      api.get('/api/finance-companies').catch(() => ({ data: [] })),
    ]);
    partyCache = {
      customers: custRes.data || [],
      suppliers: supRes.data || [],
      financeCompanies: finRes.data || [],
    };
    return partyCache;
  }

  function buildPartyOptions(dir, group = 'ALL') {
    const out = [];
    if (group === 'ALL' || group === 'CUSTOMER') {
      for (const c of dir.customers) {
        out.push({
          value: `CUSTOMER:${c._id}`,
          label: c.fullName || '-',
          sublabel: [c.phone, c.idCardOrTaxId].filter(Boolean).join(' • ') || 'สมาชิก/ลูกค้า',
          badge: c.customerType === 'COMPANY' ? 'นิติบุคคล' : 'ลูกค้า',
          searchText: `${c.fullNameEn || ''} ${c.address || ''}`,
          meta: {
            partyName: c.fullName || '',
            partyTaxId: c.idCardOrTaxId || '',
            partyPhone: c.phone || '',
            partyAddress: c.address || '',
          },
        });
      }
    }
    if (group === 'ALL' || group === 'SUPPLIER') {
      for (const s of dir.suppliers) {
        out.push({
          value: `SUPPLIER:${s._id}`,
          label: s.name || '-',
          sublabel: [s.phone, s.taxId].filter(Boolean).join(' • ') || 'คู่ค้า',
          badge: 'คู่ค้า',
          searchText: `${s.contactPerson || ''} ${s.address || ''}`,
          meta: {
            partyName: s.name || '',
            partyTaxId: s.taxId || '',
            partyPhone: s.phone || '',
            partyAddress: s.address || '',
          },
        });
      }
    }
    if (group === 'ALL' || group === 'FINANCE') {
      for (const f of dir.financeCompanies) {
        out.push({
          value: `FINANCE:${f._id}`,
          label: f.name || '-',
          sublabel: [f.contactInfo, f.taxId].filter(Boolean).join(' • ') || 'บริษัทไฟแนนซ์',
          badge: 'ไฟแนนซ์',
          searchText: `${f.address || ''}`,
          meta: {
            partyName: f.name || '',
            partyTaxId: f.taxId || '',
            partyPhone: f.contactInfo || '',
            partyAddress: f.address || '',
          },
        });
      }
    }
    return out;
  }

  async function refreshTopSummary() {
    if (!showFull) return;
    try {
      const res = await api.get('/api/accounting', { limit: 1, page: 1 });
      if (res.summary) {
        latestSummary = res.summary;
        updateKpiDom();
      }
    } catch {
      // ignore passive KPI refresh failure
    }
  }

  function updateKpiDom() {
    if (!showFull || !latestSummary) return;
    const s = latestSummary;
    const set = (id, text) => {
      const el = container.querySelector(`#${id}`);
      if (el) el.textContent = text;
    };
    set('acc-kpi-arf', `฿${fmtMoney(s.arFinanceOutstanding || 0)}`);
    set('acc-kpi-arf-cnt', `${fmtInt(s.arFinanceCount || 0)} ใบค้างรับ`);
    set('acc-kpi-arc', `฿${fmtMoney(s.arClaimOutstanding || 0)}`);
    set('acc-kpi-arc-cnt', `${fmtInt(s.arClaimCount || 0)} ใบค้างรับ`);
    set('acc-kpi-ap', `฿${fmtMoney(s.apSupplierOutstanding || 0)}`);
    set('acc-kpi-ap-cnt', `${fmtInt(s.apSupplierCount || 0)} ใบค้างจ่าย`);
    set('acc-kpi-ov', `฿${fmtMoney(s.overdueAmount || 0)}`);
    set('acc-kpi-ov-cnt', `${fmtInt(s.overdueCount || 0)} ใบเกินกำหนด`);
    set('acc-kpi-vat', `฿${fmtMoney(s.monthlyVatOutput || 0)}`);
    set('acc-kpi-vat-sub', `เดือน ${formatThaiMonth(s.currentMonth || getCurrentMonthTh())}`);

    const ovCard = container.querySelector('[data-akpi="OVERDUE"]');
    if (ovCard) {
      ovCard.classList.toggle('border-rose-300', (s.overdueCount || 0) > 0);
      ovCard.classList.toggle('bg-rose-50/40', (s.overdueCount || 0) > 0);
    }

    const badgeDeals = container.querySelector('#acc-tab-badge-deals');
    if (badgeDeals) {
      const cnt = Number(s.pendingDealsVerifyCount || 0);
      badgeDeals.textContent = cnt > 99 ? '99+' : String(cnt);
      badgeDeals.classList.toggle('hidden', cnt <= 0);
    }

    const voidBanner = container.querySelector('#acc-void-banner');
    if (voidBanner) {
      const vCnt = Number(s.pendingVoidCount || 0);
      voidBanner.classList.toggle('hidden', vCnt <= 0);
      const vTxt = container.querySelector('#acc-void-banner-count');
      if (vTxt) vTxt.textContent = fmtInt(vCnt);
    }
  }

  function applyQuickDocPill(pillKey) {
    activeQuickPill = pillKey;
    docFilter = {
      ...docFilter,
      docType: '',
      status: '',
      overdue: '',
      pendingVoid: '',
      page: 1,
    };
    if (pillKey === 'AR_OPEN') {
      docFilter.docType = 'AR_FINANCE,AR_CLAIM';
      docFilter.status = 'UNPAID,PARTIAL';
    } else if (pillKey === 'ARF_OPEN') {
      docFilter.docType = 'AR_FINANCE';
      docFilter.status = 'UNPAID,PARTIAL';
    } else if (pillKey === 'ARC_OPEN') {
      docFilter.docType = 'AR_CLAIM';
      docFilter.status = 'UNPAID,PARTIAL';
    } else if (pillKey === 'AP_OPEN') {
      docFilter.docType = 'AP_SUPPLIER';
      docFilter.status = 'UNPAID,PARTIAL';
    } else if (pillKey === 'OVERDUE') {
      docFilter.overdue = '1';
    } else if (pillKey === 'INV') {
      docFilter.docType = 'TAX_INV_RECEIPT';
    } else if (pillKey === 'PV') {
      docFilter.docType = 'PAYMENT_VOUCHER';
    } else if (pillKey === 'CN') {
      docFilter.docType = 'CREDIT_NOTE';
    } else if (pillKey === 'PENDING_VOID') {
      docFilter.pendingVoid = '1';
    }
  }

  function renderKpiSection() {
    if (!showFull) return '';
    return `
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button type="button" data-akpi="ARF_OPEN" class="card p-3.5 text-left hover:border-emerald-400 transition group">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-emerald-700">ลูกหนี้ไฟแนนซ์ค้างรับ</span>
            <i data-lucide="landmark" class="w-4 h-4 text-emerald-500 shrink-0"></i>
          </div>
          <div id="acc-kpi-arf" class="font-display text-lg font-bold text-slate-900 mt-1 tabular-nums">-</div>
          <div id="acc-kpi-arf-cnt" class="text-[11px] text-slate-500 mt-0.5">-</div>
        </button>
        <button type="button" data-akpi="ARC_OPEN" class="card p-3.5 text-left hover:border-teal-400 transition group">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-teal-700">ลูกหนี้งานเคลม</span>
            <i data-lucide="shield-alert" class="w-4 h-4 text-teal-500 shrink-0"></i>
          </div>
          <div id="acc-kpi-arc" class="font-display text-lg font-bold text-slate-900 mt-1 tabular-nums">-</div>
          <div id="acc-kpi-arc-cnt" class="text-[11px] text-slate-500 mt-0.5">-</div>
        </button>
        <button type="button" data-akpi="AP_OPEN" class="card p-3.5 text-left hover:border-amber-400 transition group">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-amber-700">เจ้าหนี้คู่ค้าค้างจ่าย</span>
            <i data-lucide="receipt" class="w-4 h-4 text-amber-500 shrink-0"></i>
          </div>
          <div id="acc-kpi-ap" class="font-display text-lg font-bold text-slate-900 mt-1 tabular-nums">-</div>
          <div id="acc-kpi-ap-cnt" class="text-[11px] text-slate-500 mt-0.5">-</div>
        </button>
        <button type="button" data-akpi="OVERDUE" class="card p-3.5 text-left hover:border-rose-400 transition group">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-rose-700">เกินกำหนดชำระ</span>
            <i data-lucide="alert-triangle" class="w-4 h-4 text-rose-500 shrink-0"></i>
          </div>
          <div id="acc-kpi-ov" class="font-display text-lg font-bold text-rose-700 mt-1 tabular-nums">-</div>
          <div id="acc-kpi-ov-cnt" class="text-[11px] text-slate-500 mt-0.5">-</div>
        </button>
        <button type="button" data-akpi="VAT_MONTH" class="card p-3.5 text-left hover:border-blue-400 transition col-span-2 lg:col-span-1 border-l-4 border-l-[#1D4ED8]">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-[#1D4ED8]">VAT ขายสุทธิเดือนนี้</span>
            <i data-lucide="file-spreadsheet" class="w-4 h-4 text-[#1D4ED8] shrink-0"></i>
          </div>
          <div id="acc-kpi-vat" class="font-display text-lg font-bold text-[#1D4ED8] mt-1 tabular-nums">-</div>
          <div id="acc-kpi-vat-sub" class="text-[11px] text-slate-500 mt-0.5">-</div>
        </button>
      </div>

      <div id="acc-void-banner" class="hidden rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
        <div class="flex items-center gap-2 font-medium">
          <i data-lucide="clock" class="w-4 h-4 text-amber-600 shrink-0"></i>
          <span>มีเอกสารการเงินส่งคำขอยกเลิก (VOID) รอฝ่ายบริหารอนุมัติจำนวน <strong id="acc-void-banner-count" class="tabular-nums">0</strong> รายการ</span>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" id="btn-filter-pending-void" class="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-800 font-semibold hover:bg-amber-100">ดูรายการที่รอ</button>
          ${
            isMgmt && typeof navigate === 'function'
              ? `<button type="button" id="btn-goto-approvals" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700">ไปศูนย์อนุมัติ</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderControlsHtml() {
    if (tab === 'docs') {
      const hasDocFilters = Boolean(
        docFilter.search ||
          docFilter.docType ||
          docFilter.status ||
          docFilter.overdue ||
          docFilter.pendingVoid ||
          docFilter.dateFrom ||
          docFilter.dateTo
      );
      const pills = showFull
        ? [
            ['ALL', 'ทั้งหมด'],
            ['AR_OPEN', 'ค้างรับ (AR)'],
            ['AP_OPEN', 'ค้างจ่าย (AP)'],
            ['OVERDUE', 'เกินกำหนด'],
            ['INV', 'ใบกำกับภาษี'],
            ['PV', 'ใบสำคัญจ่าย'],
            ['CN', 'ใบลดหนี้'],
            ['PENDING_VOID', 'รออนุมัติ VOID'],
          ]
        : [['ALL', 'ใบกำกับภาษี/ใบเสร็จทั้งหมด']];

      return `
        <div class="card p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex flex-wrap items-center gap-1.5">
              ${pills
                .map(
                  ([key, label]) => `
                <button type="button" data-qpill="${key}" class="px-3 py-1 rounded-full text-xs font-semibold border transition ${
                  activeQuickPill === key
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                    : key === 'OVERDUE'
                    ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }">${label}</button>
              `
                )
                .join('')}
            </div>
            ${
              showFull
                ? `
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" id="btn-export-docs" class="btn-secondary btn-sm" title="ส่งออก CSV เปิดใน Excel">
                  <i data-lucide="download" class="w-3.5 h-3.5"></i> Excel
                </button>
                <button type="button" id="btn-new-cn" class="btn-secondary btn-sm">+ ใบลดหนี้ (CN)</button>
                <button type="button" id="btn-new-pv" class="btn-secondary btn-sm">+ ใบสำคัญจ่าย (PV)</button>
                <button type="button" id="btn-new-inv" class="btn-primary btn-sm">+ ออกใบกำกับภาษี</button>
              </div>
            `
                : ''
            }
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <input id="acc-search" type="search" value="${escapeHtml(docFilter.search)}" placeholder="ค้นหาเลขเอกสาร, ชื่อลูกค้า/คู่ค้า, เลขภาษี, เอกสารอ้างอิง..." class="input-field w-72 max-w-full" />
            ${
              showFull
                ? `
              <select id="acc-type" class="input-field w-48">
                <option value="">ทุกประเภทเอกสาร</option>
                <option value="TAX_INV_RECEIPT" ${docFilter.docType === 'TAX_INV_RECEIPT' ? 'selected' : ''}>ใบกำกับภาษี/ใบเสร็จ (INV)</option>
                <option value="PAYMENT_VOUCHER" ${docFilter.docType === 'PAYMENT_VOUCHER' ? 'selected' : ''}>ใบสำคัญจ่าย (PV)</option>
                <option value="AR_FINANCE" ${docFilter.docType === 'AR_FINANCE' ? 'selected' : ''}>ลูกหนี้ไฟแนนซ์ (AR)</option>
                <option value="AP_SUPPLIER" ${docFilter.docType === 'AP_SUPPLIER' ? 'selected' : ''}>เจ้าหนี้คู่ค้า (AP)</option>
                <option value="AR_CLAIM" ${docFilter.docType === 'AR_CLAIM' ? 'selected' : ''}>ลูกหนี้งานเคลม (ARC)</option>
                <option value="CREDIT_NOTE" ${docFilter.docType === 'CREDIT_NOTE' ? 'selected' : ''}>ใบลดหนี้ (CN)</option>
              </select>
            `
                : ''
            }
            <select id="acc-status" class="input-field w-40">
              <option value="">ทุกสถานะ</option>
              <option value="UNPAID,PARTIAL" ${docFilter.status === 'UNPAID,PARTIAL' ? 'selected' : ''}>ยังไม่ครบ (ค้าง/บางส่วน)</option>
              <option value="UNPAID" ${docFilter.status === 'UNPAID' ? 'selected' : ''}>ค้างรับ/ค้างจ่าย</option>
              <option value="PARTIAL" ${docFilter.status === 'PARTIAL' ? 'selected' : ''}>ชำระบางส่วน</option>
              <option value="PAID" ${docFilter.status === 'PAID' ? 'selected' : ''}>ชำระครบแล้ว</option>
              <option value="VOID" ${docFilter.status === 'VOID' ? 'selected' : ''}>ยกเลิก (VOID)</option>
            </select>
            <div class="flex items-center gap-1.5 text-xs text-slate-500">
              <span>ตั้งแต่</span>
              <input id="acc-date-from" type="date" value="${escapeHtml(docFilter.dateFrom)}" class="input-field w-36 text-xs" />
              <span>ถึง</span>
              <input id="acc-date-to" type="date" value="${escapeHtml(docFilter.dateTo)}" class="input-field w-36 text-xs" />
            </div>
            <button type="button" id="acc-reset-filter" class="${hasDocFilters ? '' : 'hidden'} text-xs font-semibold text-rose-600 hover:underline px-2 py-1">ล้างตัวกรอง</button>
          </div>
        </div>
      `;
    }

    if (tab === 'deals_verify') {
      return `
        <div class="space-y-3">
          <div id="dv-kpi-strip" class="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button type="button" data-dvkpi="PENDING" class="card p-3 text-left hover:border-amber-400 transition">
              <div class="text-xs font-semibold text-amber-700">รอบัญชียืนยันรับเงิน</div>
              <div id="dv-kpi-pending" class="font-display text-xl font-bold text-slate-900 mt-0.5 tabular-nums">-</div>
            </button>
            <button type="button" data-dvkpi="READY" class="card p-3 text-left hover:border-emerald-400 transition">
              <div class="text-xs font-semibold text-emerald-700">จ่ายครบแล้ว (พร้อมกดยืนยัน)</div>
              <div id="dv-kpi-ready" class="font-display text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">-</div>
            </button>
            <button type="button" data-dvkpi="VER_NO_INV" class="card p-3 text-left hover:border-blue-400 transition">
              <div class="text-xs font-semibold text-[#1D4ED8]">ยืนยันแล้ว / ยังไม่ออก VAT</div>
              <div id="dv-kpi-vernoinv" class="font-display text-xl font-bold text-[#1D4ED8] mt-0.5 tabular-nums">-</div>
            </button>
            <button type="button" data-dvkpi="COMP_NO_INV" class="card p-3 text-left hover:border-rose-400 transition">
              <div class="text-xs font-semibold text-rose-700">ส่งมอบแล้ว / ยังไม่ออก VAT</div>
              <div id="dv-kpi-compnoinv" class="font-display text-xl font-bold text-rose-700 mt-0.5 tabular-nums">-</div>
            </button>
          </div>
          <div class="card p-3.5 flex flex-wrap items-center gap-2">
            <input id="dv-search" type="search" value="${escapeHtml(dealFilter.search)}" placeholder="ค้นหาเลขที่ใบที่ 3, ชื่อ/เบอร์ลูกค้า, VIN, ทะเบียน..." class="input-field w-72 max-w-full" />
            <select id="dv-deal-status" class="input-field w-44">
              <option value="ALL" ${dealFilter.dealStatus === 'ALL' ? 'selected' : ''}>กำลังขาย + ส่งมอบแล้ว</option>
              <option value="ACTIVE" ${dealFilter.dealStatus === 'ACTIVE' ? 'selected' : ''}>เฉพาะกำลังดำเนินการ</option>
              <option value="COMPLETED" ${dealFilter.dealStatus === 'COMPLETED' ? 'selected' : ''}>เฉพาะส่งมอบแล้ว</option>
            </select>
            <select id="dv-stl" class="input-field w-44">
              <option value="">ทุกสถานะรับเงิน</option>
              <option value="PENDING" ${dealFilter.settlementStatus === 'PENDING' ? 'selected' : ''}>รอบัญชียืนยัน</option>
              <option value="PAYMENT_VERIFIED" ${dealFilter.settlementStatus === 'PAYMENT_VERIFIED' ? 'selected' : ''}>ยืนยันรับเงินครบแล้ว</option>
            </select>
            <select id="dv-inv" class="input-field w-40">
              <option value="">ทุกสถานะ VAT</option>
              <option value="NOT_ISSUED" ${dealFilter.invoiceStatus === 'NOT_ISSUED' ? 'selected' : ''}>ยังไม่ออก VAT</option>
              <option value="ISSUED" ${dealFilter.invoiceStatus === 'ISSUED' ? 'selected' : ''}>ออก VAT แล้ว</option>
            </select>
            <select id="dv-type" class="input-field w-32">
              <option value="">สด &amp; ผ่อน</option>
              <option value="CASH" ${dealFilter.saleType === 'CASH' ? 'selected' : ''}>เงินสด</option>
              <option value="FINANCE" ${dealFilter.saleType === 'FINANCE' ? 'selected' : ''}>ผ่อนไฟแนนซ์</option>
            </select>
            <button type="button" id="dv-reset" class="${
              dealFilter.search || dealFilter.dealStatus !== 'ALL' || dealFilter.settlementStatus || dealFilter.invoiceStatus || dealFilter.saleType
                ? ''
                : 'hidden'
            } text-xs font-semibold text-rose-600 hover:underline px-2">ล้างตัวกรอง</button>
          </div>
        </div>
      `;
    }

    if (tab === 'recon') {
      const isToday = reconDate === getTodayTh();
      return `
        <div class="card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-semibold text-slate-700">วันที่กระทบยอด:</span>
            <button type="button" id="recon-prev" class="btn-secondary btn-sm" title="วันก่อนหน้า"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <input type="date" id="recon-date" value="${escapeHtml(reconDate)}" class="input-field w-40" />
            <button type="button" id="recon-next" class="btn-secondary btn-sm" title="วันถัดไป"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
            <button type="button" id="recon-today" class="btn-secondary btn-sm ${isToday ? 'opacity-50' : ''}">วันนี้</button>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" id="recon-print" class="btn-primary btn-sm">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ใบกระทบยอด A4
            </button>
          </div>
        </div>
      `;
    }

    if (tab === 'vat_report') {
      return `
        <div class="card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2.5">
            <span class="text-sm font-semibold text-slate-700">เดือนภาษี:</span>
            <button type="button" id="vat-prev" class="btn-secondary btn-sm" title="เดือนก่อน"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
            <input type="month" id="vat-month" value="${escapeHtml(vatFilter.month)}" class="input-field w-44" />
            <button type="button" id="vat-next" class="btn-secondary btn-sm" title="เดือนถัดไป"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
            <button type="button" id="vat-this-month" class="btn-secondary btn-sm">เดือนนี้</button>
            <label class="inline-flex items-center gap-1.5 text-xs text-slate-700 ml-1 cursor-pointer">
              <input type="checkbox" id="vat-inc-void" ${vatFilter.includeVoid === '1' ? 'checked' : ''} /> แสดงเอกสาร VOID (ยอด 0)
            </label>
            <label class="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input type="checkbox" id="vat-inc-novat" ${vatFilter.includeNoVat === '1' ? 'checked' : ''} /> รวมบิลไม่มี VAT
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="vat-export-csv" class="btn-secondary btn-sm">
              <i data-lucide="download" class="w-3.5 h-3.5"></i> Export Excel (CSV)
            </button>
            <button type="button" id="vat-print" class="btn-primary btn-sm">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ ภ.พ.30 (A4)
            </button>
          </div>
        </div>
      `;
    }

    if (tab === 'profit') {
      const hasPf = Boolean(
        profitFilter.search ||
          profitFilter.condition ||
          profitFilter.saleType ||
          profitFilter.dateFrom ||
          profitFilter.dateTo
      );
      return `
        <div class="card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <input id="pf-search" type="search" value="${escapeHtml(profitFilter.search)}" placeholder="ค้นหาใบขาย, ลูกค้า, รุ่นรถ, VIN..." class="input-field w-64 max-w-full" />
            <select id="pf-cond" class="input-field w-32">
              <option value="">มือ 1 &amp; มือ 2</option>
              <option value="NEW" ${profitFilter.condition === 'NEW' ? 'selected' : ''}>รถมือ 1</option>
              <option value="USED" ${profitFilter.condition === 'USED' ? 'selected' : ''}>รถมือ 2</option>
            </select>
            <select id="pf-type" class="input-field w-32">
              <option value="">สด &amp; ผ่อน</option>
              <option value="CASH" ${profitFilter.saleType === 'CASH' ? 'selected' : ''}>เงินสด</option>
              <option value="FINANCE" ${profitFilter.saleType === 'FINANCE' ? 'selected' : ''}>ผ่อนไฟแนนซ์</option>
            </select>
            <div class="flex items-center gap-1.5 text-xs text-slate-500">
              <span>ตั้งแต่</span>
              <input id="pf-date-from" type="date" value="${escapeHtml(profitFilter.dateFrom)}" class="input-field w-36 text-xs" />
              <span>ถึง</span>
              <input id="pf-date-to" type="date" value="${escapeHtml(profitFilter.dateTo)}" class="input-field w-36 text-xs" />
            </div>
            <button type="button" id="pf-reset" class="${hasPf ? '' : 'hidden'} text-xs font-semibold text-rose-600 hover:underline px-2">ล้างตัวกรอง</button>
          </div>
          <button type="button" id="pf-export-csv" class="btn-secondary btn-sm">
            <i data-lucide="download" class="w-3.5 h-3.5"></i> Export Excel (CSV)
          </button>
        </div>
      `;
    }

    return '';
  }

  function renderShell() {
    const tabs = showFull
      ? [
          { id: 'docs', label: 'เอกสารการเงิน & AR/AP', icon: 'file-text' },
          { id: 'deals_verify', label: 'ตรวจรับเงินใบที่ 3 & ออก VAT', icon: 'check-square', badgeId: 'acc-tab-badge-deals' },
          { id: 'recon', label: 'กระทบยอดรายวัน', icon: 'scale' },
          { id: 'vat_report', label: 'รายงานภาษีขาย (ภ.พ.30)', icon: 'file-spreadsheet' },
          ...(canUseLedger
            ? [
                { id: 'coa', label: 'ผังบัญชี & รายวัน', icon: 'book-open' },
                { id: 'reports', label: 'งบการเงิน & รายงาน', icon: 'bar-chart-3' },
              ]
            : [{ id: 'profit', label: 'กำไรสุทธิรายคัน', icon: 'trending-up' }]),
        ]
      : [{ id: 'docs', label: 'ใบกำกับภาษี / ใบเสร็จรับเงิน', icon: 'file-text' }];

    if (!tabs.some((t) => t.id === tab)) tab = 'docs';

    container.innerHTML = `
      <div class="space-y-4">
        ${renderKpiSection()}

        <div class="card p-2 flex flex-wrap items-center gap-1">
          ${showFull ? '<span class="text-[11px] font-bold text-slate-400 uppercase px-2 hidden sm:inline">งานประจำวัน:</span>' : ''}
          ${tabs
            .map((t, idx) => {
              const showDivider = canUseLedger && t.id === 'coa';
              return `
            ${showDivider ? '<span class="h-5 w-px bg-slate-200 mx-1 hidden sm:inline-block"></span><span class="text-[11px] font-bold text-slate-400 uppercase px-2 hidden sm:inline">บัญชี 5 หมวด:</span>' : ''}
            <button type="button" data-acc-tab="${t.id}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition ${
                tab === t.id ? (['coa', 'reports'].includes(t.id) ? 'bg-[#0F172A] text-white' : 'bg-[#1D4ED8] text-white shadow-sm') : 'text-slate-600 hover:bg-slate-100'
              }">
              <i data-lucide="${t.icon}" class="w-4 h-4"></i>
              <span>${t.label}</span>
              ${
                t.badgeId
                  ? `<span id="${t.badgeId}" class="hidden ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      tab === t.id ? 'bg-white text-[#1D4ED8]' : 'bg-rose-600 text-white'
                    }">0</span>`
                  : ''
              }
            </button>
          `;
            })
            .join('')}
        </div>

        ${renderControlsHtml()}
        <div id="acc-results"></div>
      </div>
    `;

    updateKpiDom();

    container.querySelectorAll('[data-acc-tab]').forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.accTab;
        renderShell();
        load();
      };
    });

    container.querySelectorAll('[data-akpi]').forEach((card) => {
      card.onclick = () => {
        const key = card.dataset.akpi;
        if (key === 'VAT_MONTH') {
          tab = 'vat_report';
          vatFilter.month = getCurrentMonthTh();
          renderShell();
          load();
          return;
        }
        tab = 'docs';
        docFilter.search = '';
        docFilter.dateFrom = '';
        docFilter.dateTo = '';
        applyQuickDocPill(key);
        renderShell();
        load();
      };
    });

    container.querySelector('#btn-filter-pending-void')?.addEventListener('click', () => {
      tab = 'docs';
      applyQuickDocPill('PENDING_VOID');
      renderShell();
      load();
    });
    container.querySelector('#btn-goto-approvals')?.addEventListener('click', () => {
      if (typeof navigate === 'function') navigate('approvals');
    });

    if (tab === 'docs') {
      container.querySelectorAll('[data-qpill]').forEach((btn) => {
        btn.onclick = () => {
          applyQuickDocPill(btn.dataset.qpill);
          renderShell();
          load();
        };
      });
      const syncDocReset = () => {
        const has = Boolean(
          docFilter.search ||
            docFilter.docType ||
            docFilter.status ||
            docFilter.overdue ||
            docFilter.pendingVoid ||
            docFilter.dateFrom ||
            docFilter.dateTo
        );
        container.querySelector('#acc-reset-filter')?.classList.toggle('hidden', !has);
      };
      bindLiveSearch(container.querySelector('#acc-search'), (val) => {
        docFilter.search = val;
        docFilter.page = 1;
        syncDocReset();
        load();
      });
      container.querySelector('#acc-type')?.addEventListener('change', (e) => {
        docFilter.docType = e.target.value;
        docFilter.overdue = '';
        docFilter.pendingVoid = '';
        activeQuickPill = '';
        docFilter.page = 1;
        renderShell();
        load();
      });
      container.querySelector('#acc-status')?.addEventListener('change', (e) => {
        docFilter.status = e.target.value;
        docFilter.overdue = '';
        activeQuickPill = '';
        docFilter.page = 1;
        renderShell();
        load();
      });
      container.querySelector('#acc-date-from')?.addEventListener('change', (e) => {
        docFilter.dateFrom = e.target.value;
        docFilter.page = 1;
        syncDocReset();
        load();
      });
      container.querySelector('#acc-date-to')?.addEventListener('change', (e) => {
        docFilter.dateTo = e.target.value;
        docFilter.page = 1;
        syncDocReset();
        load();
      });
      container.querySelector('#acc-reset-filter')?.addEventListener('click', () => {
        docFilter = {
          docType: '',
          status: '',
          overdue: '',
          pendingVoid: '',
          search: '',
          dateFrom: '',
          dateTo: '',
          page: 1,
          limit: 25,
        };
        activeQuickPill = 'ALL';
        renderShell();
        load();
      });
      container.querySelector('#btn-new-inv')?.addEventListener('click', () => openCreateDocModal('TAX_INV_RECEIPT'));
      container.querySelector('#btn-new-pv')?.addEventListener('click', () => openCreateDocModal('PAYMENT_VOUCHER'));
      container.querySelector('#btn-new-cn')?.addEventListener('click', () => openCreateDocModal('CREDIT_NOTE'));
      container.querySelector('#btn-export-docs')?.addEventListener('click', exportDocsCsv);
    } else if (tab === 'deals_verify') {
      const syncDvReset = () => {
        const has = Boolean(
          dealFilter.search ||
            dealFilter.dealStatus !== 'ALL' ||
            dealFilter.settlementStatus ||
            dealFilter.invoiceStatus ||
            dealFilter.saleType
        );
        container.querySelector('#dv-reset')?.classList.toggle('hidden', !has);
      };
      bindLiveSearch(container.querySelector('#dv-search'), (val) => {
        dealFilter.search = val;
        dealFilter.page = 1;
        syncDvReset();
        load();
      });
      container.querySelector('#dv-deal-status')?.addEventListener('change', (e) => {
        dealFilter.dealStatus = e.target.value;
        dealFilter.page = 1;
        syncDvReset();
        load();
      });
      container.querySelector('#dv-stl')?.addEventListener('change', (e) => {
        dealFilter.settlementStatus = e.target.value;
        dealFilter.page = 1;
        syncDvReset();
        load();
      });
      container.querySelector('#dv-inv')?.addEventListener('change', (e) => {
        dealFilter.invoiceStatus = e.target.value;
        dealFilter.page = 1;
        syncDvReset();
        load();
      });
      container.querySelector('#dv-type')?.addEventListener('change', (e) => {
        dealFilter.saleType = e.target.value;
        dealFilter.page = 1;
        syncDvReset();
        load();
      });
      container.querySelector('#dv-reset')?.addEventListener('click', () => {
        dealFilter = {
          search: '',
          dealStatus: 'ALL',
          settlementStatus: '',
          invoiceStatus: '',
          saleType: '',
          page: 1,
          limit: 20,
        };
        renderShell();
        load();
      });
      container.querySelectorAll('[data-dvkpi]').forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.dvkpi;
          dealFilter.page = 1;
          dealFilter.search = '';
          dealFilter.saleType = '';
          if (k === 'PENDING' || k === 'READY') {
            dealFilter.dealStatus = 'ACTIVE';
            dealFilter.settlementStatus = 'PENDING';
            dealFilter.invoiceStatus = '';
          } else if (k === 'VER_NO_INV') {
            dealFilter.dealStatus = 'ALL';
            dealFilter.settlementStatus = 'PAYMENT_VERIFIED';
            dealFilter.invoiceStatus = 'NOT_ISSUED';
          } else if (k === 'COMP_NO_INV') {
            dealFilter.dealStatus = 'COMPLETED';
            dealFilter.settlementStatus = '';
            dealFilter.invoiceStatus = 'NOT_ISSUED';
          }
          renderShell();
          load();
        };
      });
    } else if (tab === 'recon') {
      const syncDate = (next) => {
        reconDate = next;
        const inp = container.querySelector('#recon-date');
        if (inp) inp.value = next;
        const todayBtn = container.querySelector('#recon-today');
        if (todayBtn) todayBtn.classList.toggle('opacity-50', next === getTodayTh());
        load();
      };
      container.querySelector('#recon-date')?.addEventListener('change', (e) => syncDate(e.target.value || getTodayTh()));
      container.querySelector('#recon-prev')?.addEventListener('click', () => syncDate(shiftDateStr(reconDate, -1)));
      container.querySelector('#recon-next')?.addEventListener('click', () => syncDate(shiftDateStr(reconDate, 1)));
      container.querySelector('#recon-today')?.addEventListener('click', () => syncDate(getTodayTh()));
      container.querySelector('#recon-print')?.addEventListener('click', () => {
        openPrintWindow('DAILY_RECON', '', `date=${encodeURIComponent(reconDate)}`);
      });
    } else if (tab === 'vat_report') {
      const syncMonth = (next) => {
        vatFilter.month = next || getCurrentMonthTh();
        const inp = container.querySelector('#vat-month');
        if (inp) inp.value = vatFilter.month;
        load();
      };
      container.querySelector('#vat-month')?.addEventListener('change', (e) => syncMonth(e.target.value));
      container.querySelector('#vat-prev')?.addEventListener('click', () => syncMonth(shiftMonthStr(vatFilter.month, -1)));
      container.querySelector('#vat-next')?.addEventListener('click', () => syncMonth(shiftMonthStr(vatFilter.month, 1)));
      container.querySelector('#vat-this-month')?.addEventListener('click', () => syncMonth(getCurrentMonthTh()));
      container.querySelector('#vat-inc-void')?.addEventListener('change', (e) => {
        vatFilter.includeVoid = e.target.checked ? '1' : '0';
        load();
      });
      container.querySelector('#vat-inc-novat')?.addEventListener('change', (e) => {
        vatFilter.includeNoVat = e.target.checked ? '1' : '0';
        load();
      });
      container.querySelector('#vat-export-csv')?.addEventListener('click', exportVatCsv);
      container.querySelector('#vat-print')?.addEventListener('click', () => {
        openPrintWindow(
          'VAT_REPORT',
          '',
          `month=${encodeURIComponent(vatFilter.month)}&includeVoid=${vatFilter.includeVoid}&includeNoVat=${vatFilter.includeNoVat}`
        );
      });
    } else if (tab === 'profit') {
      const syncPfReset = () => {
        const has = Boolean(
          profitFilter.search ||
            profitFilter.condition ||
            profitFilter.saleType ||
            profitFilter.dateFrom ||
            profitFilter.dateTo
        );
        container.querySelector('#pf-reset')?.classList.toggle('hidden', !has);
      };
      bindLiveSearch(container.querySelector('#pf-search'), (val) => {
        profitFilter.search = val;
        profitFilter.page = 1;
        syncPfReset();
        load();
      });
      container.querySelector('#pf-cond')?.addEventListener('change', (e) => {
        profitFilter.condition = e.target.value;
        profitFilter.page = 1;
        syncPfReset();
        load();
      });
      container.querySelector('#pf-type')?.addEventListener('change', (e) => {
        profitFilter.saleType = e.target.value;
        profitFilter.page = 1;
        syncPfReset();
        load();
      });
      container.querySelector('#pf-date-from')?.addEventListener('change', (e) => {
        profitFilter.dateFrom = e.target.value;
        profitFilter.page = 1;
        syncPfReset();
        load();
      });
      container.querySelector('#pf-date-to')?.addEventListener('change', (e) => {
        profitFilter.dateTo = e.target.value;
        profitFilter.page = 1;
        syncPfReset();
        load();
      });
      container.querySelector('#pf-reset')?.addEventListener('click', () => {
        profitFilter = { search: '', condition: '', saleType: '', dateFrom: '', dateTo: '', page: 1, limit: 50 };
        renderShell();
        load();
      });
      container.querySelector('#pf-export-csv')?.addEventListener('click', exportProfitCsv);
    }

    refreshIcons();
  }

  async function load() {
    const seq = ++reqSeq;
    const resultsBox = container.querySelector('#acc-results');
    if (!resultsBox) return;

    if (!resultsBox.innerHTML.trim()) {
      resultsBox.innerHTML = `<div class="card">${loadingState('กำลังโหลดข้อมูลบัญชี...')}</div>`;
    }

    try {
      if (tab === 'docs') {
        await loadDocsTab(seq, resultsBox);
      } else if (tab === 'deals_verify') {
        await loadDealsVerifyTab(seq, resultsBox);
      } else if (tab === 'recon') {
        await loadReconTab(seq, resultsBox);
      } else if (tab === 'vat_report') {
        await loadVatReportTab(seq, resultsBox);
      } else if (tab === 'coa' && canUseLedger) {
        await renderAccountingCoa(resultsBox, { onChanged: refreshTopSummary });
      } else if (tab === 'reports' && canUseLedger) {
        await renderFinancialReports(resultsBox);
      } else if (tab === 'profit') {
        await loadProfitTab(seq, resultsBox);
      }
      if (seq === reqSeq) refreshIcons();
    } catch (err) {
      if (seq !== reqSeq) return;
      resultsBox.innerHTML = `
        <div class="card p-8 text-center">
          <div class="text-rose-600 font-semibold">โหลดข้อมูลไม่สำเร็จ</div>
          <div class="text-xs text-slate-500 mt-1">${escapeHtml(err.message)}</div>
        </div>
      `;
    }
  }

  async function loadDocsTab(seq, resultsBox) {
    const res = await api.get('/api/accounting', docFilter);
    if (seq !== reqSeq || tab !== 'docs') return;
    if (res.summary) {
      latestSummary = res.summary;
      updateKpiDom();
    }
    const rows = res.data || [];
    const total = Number(res.total || rows.length);

    resultsBox.innerHTML = `
      <div class="card overflow-hidden">
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>เลขที่เอกสาร / วันที่</th>
                <th>ประเภท / โหมด VAT</th>
                <th>ชื่อลูกค้า / คู่ค้า / ไฟแนนซ์</th>
                <th class="text-right">ฐานภาษี</th>
                <th class="text-right">VAT 7%</th>
                <th class="text-right">ยอดรวมสุทธิ</th>
                <th class="text-right">รับ-จ่ายแล้ว / คงเหลือ</th>
                <th>สถานะ</th>
                <th class="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length
                  ? rows
                      .map((d) => {
                        const rem = Math.max(0, round2(Number(d.grandTotal || 0) - Number(d.paidAmount || 0)));
                        const overdueDays = getOverdueDays(d.dueDate, d.status);
                        const verb = getSettleVerb(d.docType);
                        const isOut = OUTFLOW_TYPES.has(d.docType);
                        return `
                  <tr class="${d.status === 'VOID' ? 'opacity-60 bg-rose-50/30' : overdueDays > 0 ? 'bg-rose-50/20' : ''}">
                    <td>
                      <button type="button" data-view-doc="${d._id}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums text-left">
                        ${escapeHtml(d.docNo)}
                      </button>
                      <div class="text-[11px] text-slate-500 flex flex-wrap items-center gap-1">
                        <span>${fmtDate(d.issueDate)}</span>
                        ${d.refDocNo ? `<span>• ${escapeHtml(d.refDocNo)}</span>` : ''}
                      </div>
                      ${
                        d.dueDate && ['UNPAID', 'PARTIAL'].includes(d.status)
                          ? `<div class="text-[11px] mt-0.5 ${
                              overdueDays > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500'
                            }">ครบกำหนด ${fmtDate(d.dueDate)}${overdueDays > 0 ? ` (เกิน ${overdueDays} วัน)` : ''}</div>`
                          : ''
                      }
                    </td>
                    <td class="text-xs">
                      <div>${getDocTypeBadge(d.docType)}</div>
                      <div class="text-slate-500 mt-0.5">${escapeHtml(DOC_TYPE_LABELS[d.vatMode] || d.vatMode)}</div>
                    </td>
                    <td>
                      <div class="text-sm font-medium text-slate-800">${escapeHtml(d.partyName)}</div>
                      ${d.partyTaxId ? `<div class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(d.partyTaxId)}</div>` : ''}
                    </td>
                    <td class="text-right tabular-nums text-xs text-slate-600">฿${fmtMoney(d.subtotal)}</td>
                    <td class="text-right tabular-nums text-xs text-slate-600">฿${fmtMoney(d.vatAmount)}</td>
                    <td class="text-right tabular-nums font-bold text-slate-900">฿${fmtMoney(d.grandTotal)}</td>
                    <td class="text-right tabular-nums text-xs">
                      <div class="${isOut ? 'text-slate-700' : 'text-emerald-700'} font-semibold">฿${fmtMoney(d.paidAmount)}</div>
                      ${
                        rem > 0.01 && d.status !== 'VOID'
                          ? `<div class="text-[11px] ${isOut ? 'text-amber-700' : 'text-rose-600'} font-semibold">ค้าง ฿${fmtMoney(rem)}</div>`
                          : ''
                      }
                    </td>
                    <td>
                      ${statusBadge(d.status)}
                      ${
                        d.voidRequest?.status === 'PENDING'
                          ? '<div class="text-[10px] text-amber-700 font-semibold mt-0.5">รออนุมัติ VOID</div>'
                          : ''
                      }
                    </td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      ${
                        showFull && ['UNPAID', 'PARTIAL'].includes(d.status)
                          ? `<button type="button" data-settle="${d._id}" class="${
                              isOut ? 'btn-secondary text-amber-800 border-amber-300 hover:bg-amber-50' : 'btn-emerald'
                            } btn-sm">${verb}</button>`
                          : ''
                      }
                      <button type="button" data-print-acc="${d._id}" data-ptype="${getPrintType(d.docType)}" class="btn-secondary btn-sm" title="พิมพ์ A4">
                        <i data-lucide="printer" class="w-3.5 h-3.5"></i>
                      </button>
                      <button type="button" data-view-doc="${d._id}" class="btn-secondary btn-sm" title="ดูรายละเอียดและสลิป">
                        <i data-lucide="eye" class="w-3.5 h-3.5"></i>
                      </button>
                      ${
                        showFull && d.status !== 'VOID'
                          ? `<button type="button" data-void="${d._id}" data-docno="${escapeHtml(d.docNo)}" data-doctype="${d.docType}" class="btn-secondary btn-sm text-rose-600 hover:bg-rose-50" title="ยกเลิกเอกสาร (VOID)">VOID</button>`
                          : ''
                      }
                    </td>
                  </tr>
                `;
                      })
                      .join('')
                  : `<tr><td colspan="9" class="text-center py-12 text-slate-400">ไม่พบเอกสารทางการเงินตามเงื่อนไขที่เลือก</td></tr>`
              }
            </tbody>
          </table>
        </div>
        ${renderPagination({ page: docFilter.page, limit: docFilter.limit, total })}
      </div>
    `;

    bindPaginationButtons(resultsBox, (nextPage) => {
      docFilter.page = nextPage;
      load();
    });
    resultsBox.querySelectorAll('[data-view-doc]').forEach((b) => {
      b.onclick = () => openDocDetailModal(b.dataset.viewDoc);
    });
    resultsBox.querySelectorAll('[data-print-acc]').forEach((b) => {
      b.onclick = () => openPrintWindow(b.dataset.ptype, b.dataset.printAcc);
    });
    resultsBox.querySelectorAll('[data-settle]').forEach((b) => {
      b.onclick = () => openSettleModal(b.dataset.settle);
    });
    resultsBox.querySelectorAll('[data-void]').forEach((b) => {
      b.onclick = () => openVoidModal(b.dataset.void, b.dataset.docno, b.dataset.doctype);
    });
  }

  async function loadDealsVerifyTab(seq, resultsBox) {
    const res = await api.get('/api/accounting/deals-verification', dealFilter);
    if (seq !== reqSeq || tab !== 'deals_verify') return;
    const deals = res.data || [];
    const total = Number(res.total || deals.length);
    const s = res.summary || {};

    const set = (id, v) => {
      const el = container.querySelector(`#${id}`);
      if (el) el.textContent = fmtInt(v || 0);
    };
    set('dv-kpi-pending', s.pendingVerify);
    set('dv-kpi-ready', s.readyToVerify);
    set('dv-kpi-vernoinv', s.verifiedNoInvoice);
    set('dv-kpi-compnoinv', s.completedNoInvoice);

    if (latestSummary) {
      latestSummary.pendingDealsVerifyCount = Number(s.pendingVerify || 0);
      updateKpiDom();
    }

    const dealMap = new Map(deals.map((d) => [String(d._id), d]));

    resultsBox.innerHTML = `
      <div class="card overflow-hidden">
        <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display text-sm font-semibold text-slate-900">ใบสรุปต้นทุนและรับเงิน (ใบที่ 3) — ยืนยันรับเงินและออกใบกำกับภาษีรถ</h3>
          <span class="text-xs text-slate-500">แสดงทั้งดีลที่กำลังดำเนินการและส่งมอบแล้ว (${fmtInt(total)} รายการ)</span>
        </div>
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>เลขที่ใบที่ 3</th>
                <th>ลูกค้า / รถ</th>
                <th>ประเภท</th>
                <th class="text-right">ยอดขาย / กำไรสุทธิ</th>
                <th>ความคืบหน้าการรับเงินลูกค้า</th>
                <th>สถานะบัญชี / VAT</th>
                <th class="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                deals.length
                  ? deals
                      .map((d) => {
                        const m = d.metrics || {};
                        const pct =
                          m.requiredCustomerPay > 0
                            ? Math.min(100, Math.round((m.totalCustomerPaid / m.requiredCustomerPay) * 100))
                            : 100;
                        const inv = d.existingInvoice;
                        const isDone = d.status === 'COMPLETED';
                        const netProfit = d.costingSnapshot?.netProfit;
                        return `
                  <tr>
                    <td>
                      <button type="button" data-view-deal="${d._id}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums">${escapeHtml(d.docNo)}</button>
                      <div class="text-[11px] text-slate-500 mt-0.5">${fmtDate(d.createdAt)}</div>
                      <div class="mt-0.5">${statusBadge(d.status, isDone ? 'ส่งมอบแล้ว' : 'กำลังดำเนินการ')}</div>
                    </td>
                    <td>
                      <div class="font-semibold text-slate-900">${escapeHtml(d.customerId?.fullName || '-')}</div>
                      <div class="text-xs text-slate-500">
                        ${escapeHtml(d.vehicleId?.brand || '')} ${escapeHtml(d.vehicleId?.modelSnapshot?.modelName || '')}
                        <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">${escapeHtml(DOC_TYPE_LABELS[d.vehicleId?.condition] || '-')}</span>
                      </div>
                      <div class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(d.vehicleId?.vin || '')}</div>
                    </td>
                    <td class="text-xs">
                      <div class="font-semibold text-slate-800">${escapeHtml(DOC_TYPE_LABELS[d.saleType] || d.saleType)}</div>
                      ${
                        d.saleType === 'FINANCE'
                          ? `<div class="text-slate-500 truncate max-w-[140px]">${escapeHtml(d.financeInfo?.financeCompanyId?.name || '-')}</div>
                             <div class="text-[11px] text-slate-400 tabular-nums">จัด ฿${fmtMoney(m.financeAmount)}</div>`
                          : ''
                      }
                    </td>
                    <td class="text-right tabular-nums text-xs">
                      <div class="font-bold text-slate-900">฿${fmtMoney(m.netTotal)}</div>
                      ${
                        netProfit !== undefined
                          ? `<div class="font-semibold ${netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">กำไร ฿${fmtMoney(netProfit)}</div>`
                          : ''
                      }
                    </td>
                    <td class="min-w-[190px]">
                      <div class="flex items-center justify-between text-xs tabular-nums">
                        <span class="font-semibold text-slate-800">฿${fmtMoney(m.totalCustomerPaid)}</span>
                        <span class="text-slate-500">/ ฿${fmtMoney(m.requiredCustomerPay)}</span>
                      </div>
                      <div class="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden mt-1">
                        <div class="h-full rounded-full ${m.remainingCustomerPay <= 0.01 ? 'bg-emerald-500' : 'bg-amber-500'}" style="width:${pct}%"></div>
                      </div>
                      <div class="text-[11px] mt-0.5 tabular-nums">
                        ${
                          m.discountBlocked
                            ? '<span class="text-amber-700 font-semibold">⚠ ส่วนลดรออนุมัติฝ่ายบริหาร</span>'
                            : m.remainingCustomerPay <= 0.01
                            ? '<span class="text-emerald-700 font-semibold">✓ ลูกค้าจ่ายครบแล้ว</span>'
                            : `<span class="text-rose-600 font-semibold">ขาดอีก ฿${fmtMoney(m.remainingCustomerPay)}</span>`
                        }
                      </div>
                    </td>
                    <td class="space-y-1">
                      <div>${statusBadge(d.settlementStatus)}</div>
                      <div>
                        ${
                          inv
                            ? `<button type="button" data-view-doc="${inv._id}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 tabular-nums">
                                 <i data-lucide="check" class="w-3 h-3"></i> ${escapeHtml(inv.docNo)}
                               </button>`
                            : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                isDone
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }">ยังไม่ออก VAT</span>`
                        }
                      </div>
                    </td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-view-deal="${d._id}" class="btn-secondary btn-sm" title="ดูรายละเอียดและประวัติรับเงิน">ตรวจสลิป</button>
                      ${
                        d.status === 'ACTIVE' && d.settlementStatus !== 'PAYMENT_VERIFIED'
                          ? `<button type="button" data-verify-deal="${d._id}" ${
                              m.canVerify ? '' : 'disabled'
                            } title="${
                              m.canVerify
                                ? 'ยืนยันรับเงินครบเพื่อปลดล็อกใบส่งมอบ'
                                : m.discountBlocked
                                ? 'ต้องอนุมัติส่วนลดพิเศษก่อน'
                                : `ลูกค้ายังจ่ายไม่ครบ (ขาด ฿${fmtMoney(m.remainingCustomerPay)})`
                            }" class="btn-emerald btn-sm ${m.canVerify ? '' : 'opacity-45 cursor-not-allowed'}">ยืนยันรับเงินครบ</button>`
                          : ''
                      }
                      ${
                        inv
                          ? `<button type="button" data-print-inv="${inv._id}" class="btn-secondary btn-sm" title="พิมพ์ใบกำกับภาษี"><i data-lucide="printer" class="w-3.5 h-3.5"></i> VAT</button>`
                          : `<button type="button" data-issue-inv="${d._id}" class="btn-primary btn-sm">ออก VAT</button>`
                      }
                    </td>
                  </tr>
                `;
                      })
                      .join('')
                  : `<tr><td colspan="7" class="text-center py-10 text-slate-400">ไม่พบรายการขายตามเงื่อนไขที่เลือก</td></tr>`
              }
            </tbody>
          </table>
        </div>
        ${renderPagination({ page: dealFilter.page, limit: dealFilter.limit, total })}
      </div>
    `;

    bindPaginationButtons(resultsBox, (nextPage) => {
      dealFilter.page = nextPage;
      load();
    });
    resultsBox.querySelectorAll('[data-view-deal]').forEach((b) => {
      b.onclick = () => openDealVerifyModal(b.dataset.viewDeal, dealMap.get(b.dataset.viewDeal)?.existingInvoice);
    });
    resultsBox.querySelectorAll('[data-view-doc]').forEach((b) => {
      b.onclick = () => openDocDetailModal(b.dataset.viewDoc);
    });
    resultsBox.querySelectorAll('[data-print-inv]').forEach((b) => {
      b.onclick = () => openPrintWindow('TAX_INVOICE', b.dataset.printInv);
    });
    resultsBox.querySelectorAll('[data-issue-inv]').forEach((b) => {
      b.onclick = () => openDealInvoiceModal(dealMap.get(b.dataset.issueInv));
    });
    resultsBox.querySelectorAll('[data-verify-deal]').forEach((b) => {
      b.onclick = () => handleVerifyDeal(dealMap.get(b.dataset.verifyDeal));
    });
  }

  async function handleVerifyDeal(deal, onDone = null) {
    if (!deal) return;
    const m = deal.metrics || {};
    const ok = await confirmDialog({
      title: `ยืนยันรับเงินครบ — ${deal.docNo}`,
      message:
        `ลูกค้า: ${deal.customerId?.fullName || '-'}\n` +
        `ยอดที่รับจากลูกค้าแล้ว: ฿${fmtMoney(m.totalCustomerPaid ?? 0)} / ฿${fmtMoney(m.requiredCustomerPay ?? 0)}\n\n` +
        `เมื่อยืนยันแล้ว ระบบจะทำเครื่องหมาย "บัญชีรับเงินครบแล้ว" และปลดล็อกให้ฝ่ายขายออกใบส่งมอบรถ (ใบที่ 4) ได้`,
      confirmText: 'ยืนยันรับเงินครบ',
      tone: 'emerald',
    });
    if (!ok) return;
    try {
      const r = await api.put(`/api/sales/${deal._id}/verify-settlement`);
      toast(r.message);
      if (typeof onDone === 'function') onDone();
      await Promise.all([load(), refreshTopSummary()]);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function loadReconTab(seq, resultsBox) {
    const res = await api.get('/api/accounting/reconciliation', { date: reconDate });
    if (seq !== reqSeq || tab !== 'recon') return;
    const r = res.data;

    const renderRow = (item, isOut) => `
      <tr>
        <td class="text-xs text-slate-500 tabular-nums whitespace-nowrap">${fmtTimeTh(item.paidAt)}</td>
        <td>
          <button type="button" data-recon-open="${item.docId}" data-recon-kind="${item.kind}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums text-xs">
            ${escapeHtml(item.docNo)}
          </button>
          <div class="text-[11px] text-slate-500">${escapeHtml(RECON_SOURCE_LABELS[item.source] || item.source)}</div>
        </td>
        <td class="text-xs">
          <div class="font-medium text-slate-800">${escapeHtml(item.partyName)}</div>
          ${item.referenceNo ? `<div class="text-[11px] text-slate-400 tabular-nums">Ref: ${escapeHtml(item.referenceNo)}</div>` : ''}
        </td>
        <td class="text-xs whitespace-nowrap">${escapeHtml(PAYMENT_METHOD_LABELS[item.method] || item.method)}</td>
        <td class="text-right tabular-nums font-semibold whitespace-nowrap ${isOut ? 'text-rose-700' : 'text-emerald-700'}">
          ${isOut ? '-' : '+'}฿${fmtMoney(item.amount)}
          ${
            item.slipFileId
              ? `<a href="/api/files/${escapeHtml(item.slipFileId)}" target="_blank" rel="noopener" class="inline-flex ml-1 text-[#1D4ED8] hover:text-blue-900 align-middle" title="ดูสลิป"><i data-lucide="paperclip" class="w-3.5 h-3.5"></i></a>`
              : ''
          }
        </td>
      </tr>
    `;

    resultsBox.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="card p-4 border-l-4 border-l-emerald-500">
            <div class="text-xs font-semibold text-emerald-700">รายรับรวม (${fmtInt(r.inflows.length)} รายการ)</div>
            <div class="font-display text-2xl font-bold text-emerald-700 tabular-nums mt-1">+฿${fmtMoney(r.totalIn)}</div>
          </div>
          <div class="card p-4 border-l-4 border-l-rose-500">
            <div class="text-xs font-semibold text-rose-700">รายจ่ายรวม (${fmtInt(r.outflows.length)} รายการ)</div>
            <div class="font-display text-2xl font-bold text-rose-700 tabular-nums mt-1">-฿${fmtMoney(r.totalOut)}</div>
          </div>
          <div class="card p-4 border-l-4 border-l-[#1D4ED8]">
            <div class="text-xs font-semibold text-[#1D4ED8]">กระแสเงินสดสุทธิประจำวัน</div>
            <div class="font-display text-2xl font-bold ${r.netCashflow >= 0 ? 'text-[#1D4ED8]' : 'text-rose-700'} tabular-nums mt-1">฿${fmtMoney(r.netCashflow)}</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
          ${Object.entries(PAYMENT_METHOD_LABELS)
            .map(([k, lbl]) => {
              const inc = r.byMethodIn?.[k] || 0;
              const out = r.byMethodOut?.[k] || 0;
              const net = r.byMethodNet?.[k] ?? round2(inc - out);
              return `
            <div class="card p-3">
              <div class="text-slate-600 font-semibold">${escapeHtml(lbl)}</div>
              <div class="mt-1.5 flex justify-between text-emerald-700"><span>รับ</span><span class="font-semibold">+฿${fmtMoney(inc)}</span></div>
              <div class="flex justify-between text-rose-700"><span>จ่าย</span><span>-฿${fmtMoney(out)}</span></div>
              <div class="mt-1 pt-1 border-t border-slate-100 flex justify-between font-bold text-slate-900"><span>สุทธิ</span><span>฿${fmtMoney(net)}</span></div>
            </div>
          `;
            })
            .join('')}
        </div>

        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div class="card overflow-hidden">
            <div class="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
              <span class="font-display font-semibold text-sm text-emerald-900">รายการรับเงินเข้า (${fmtInt(r.inflows.length)})</span>
              <span class="text-xs font-bold text-emerald-700 tabular-nums">+฿${fmtMoney(r.totalIn)}</span>
            </div>
            <div class="overflow-x-auto">
              <table class="data-table">
                <thead><tr><th>เวลา</th><th>เอกสาร / แหล่งที่มา</th><th>ผู้จ่าย</th><th>ช่องทาง</th><th class="text-right">จำนวนเงิน</th></tr></thead>
                <tbody>
                  ${
                    r.inflows.length
                      ? r.inflows.map((i) => renderRow(i, false)).join('')
                      : '<tr><td colspan="5" class="text-center py-8 text-slate-400">ไม่มีรายรับในวันที่เลือก</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="card overflow-hidden">
            <div class="px-4 py-3 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
              <span class="font-display font-semibold text-sm text-rose-900">รายการจ่ายเงินออก (${fmtInt(r.outflows.length)})</span>
              <span class="text-xs font-bold text-rose-700 tabular-nums">-฿${fmtMoney(r.totalOut)}</span>
            </div>
            <div class="overflow-x-auto">
              <table class="data-table">
                <thead><tr><th>เวลา</th><th>เอกสาร / ประเภท</th><th>ผู้รับเงิน</th><th>ช่องทาง</th><th class="text-right">จำนวนเงิน</th></tr></thead>
                <tbody>
                  ${
                    r.outflows.length
                      ? r.outflows.map((o) => renderRow(o, true)).join('')
                      : '<tr><td colspan="5" class="text-center py-8 text-slate-400">ไม่มีรายจ่ายในวันที่เลือก</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    resultsBox.querySelectorAll('[data-recon-open]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.reconKind === 'SALES_DEAL') openDealVerifyModal(b.dataset.reconOpen);
        else openDocDetailModal(b.dataset.reconOpen);
      };
    });
  }

  async function loadVatReportTab(seq, resultsBox) {
    const res = await api.get('/api/accounting/vat-report', vatFilter);
    if (seq !== reqSeq || tab !== 'vat_report') return;
    latestVatData = res.data;
    const { month, rows = [], summary: s = {} } = latestVatData;

    resultsBox.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="card p-4">
            <div class="text-xs text-slate-500">มูลค่าสินค้า/บริการสุทธิ</div>
            <div class="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">฿${fmtMoney(s.netSubtotal)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">ใบกำกับ ${fmtInt(s.invoiceCount)} ฉบับ</div>
          </div>
          <div class="card p-4 border-l-4 border-l-[#1D4ED8]">
            <div class="text-xs font-semibold text-[#1D4ED8]">ภาษีขายสุทธิ (นำส่ง ภ.พ.30)</div>
            <div class="font-display text-xl font-bold text-[#1D4ED8] tabular-nums mt-1">฿${fmtMoney(s.netVat)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">${formatThaiMonth(month)}</div>
          </div>
          <div class="card p-4">
            <div class="text-xs text-slate-500">ยอดรวมทั้งสิ้นสุทธิ</div>
            <div class="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">฿${fmtMoney(s.netGrandTotal)}</div>
            ${
              s.noVatCount > 0 && vatFilter.includeNoVat === '0'
                ? `<div class="text-[11px] text-slate-500 mt-0.5">ไม่รวมบิล NO VAT ${fmtInt(s.noVatCount)} ใบ (฿${fmtMoney(s.noVatTotal)})</div>`
                : '<div class="text-[11px] text-slate-500 mt-0.5">หักใบลดหนี้และ VOID แล้ว</div>'
            }
          </div>
          <div class="card p-4">
            <div class="text-xs text-slate-500">ใบลดหนี้ / ยกเลิก (VOID)</div>
            <div class="font-display text-xl font-bold text-amber-700 tabular-nums mt-1">${fmtInt(s.creditNoteCount)} / ${fmtInt(s.voidCount)} ใบ</div>
            <div class="text-[11px] text-slate-500 mt-0.5">VAT มือ 2 ส่วนต่าง: ฿${fmtMoney(s.usedMarginVat)}</div>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="text-center w-12">ลำดับ</th>
                  <th>วันที่</th>
                  <th>เลขที่เอกสาร</th>
                  <th>ชื่อผู้ซื้อสินค้า / ผู้รับบริการ</th>
                  <th>เลขผู้เสียภาษี</th>
                  <th>โหมด VAT</th>
                  <th class="text-right">มูลค่าก่อนภาษี</th>
                  <th class="text-right">VAT 7%</th>
                  <th class="text-right">รวมทั้งสิ้น</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length
                    ? rows
                        .map(
                          (r, idx) => `
                  <tr class="${r.isVoid ? 'bg-rose-50/50 text-slate-400 line-through' : r.isCreditNote ? 'bg-amber-50/30' : ''}">
                    <td class="text-center tabular-nums text-xs">${idx + 1}</td>
                    <td class="tabular-nums text-xs whitespace-nowrap">${fmtDate(r.issueDate)}</td>
                    <td class="whitespace-nowrap">
                      <button type="button" data-view-doc="${r._id}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums text-xs no-underline">${escapeHtml(r.docNo)}</button>
                      ${r.isVoid ? '<span class="ml-1 text-[10px] font-bold text-rose-600 no-underline inline-block">VOID</span>' : ''}
                      ${r.isCreditNote && !r.isVoid ? '<span class="ml-1 text-[10px] font-bold text-purple-700">ลดหนี้</span>' : ''}
                    </td>
                    <td class="text-sm">${escapeHtml(r.partyName)}</td>
                    <td class="tabular-nums text-xs text-slate-600">${escapeHtml(r.partyTaxId || '-')}</td>
                    <td class="text-xs text-slate-500">${escapeHtml(DOC_TYPE_LABELS[r.vatMode] || r.vatMode)}</td>
                    <td class="text-right tabular-nums text-xs ${r.isCreditNote && !r.isVoid ? 'text-rose-700' : ''}">฿${fmtMoney(r.subtotal)}</td>
                    <td class="text-right tabular-nums text-xs font-semibold ${r.isCreditNote && !r.isVoid ? 'text-rose-700' : ''}">฿${fmtMoney(r.vatAmount)}</td>
                    <td class="text-right tabular-nums font-bold ${r.isCreditNote && !r.isVoid ? 'text-rose-700' : 'text-slate-900'}">฿${fmtMoney(r.grandTotal)}</td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="9" class="text-center py-10 text-slate-400">ไม่มีรายการภาษีขายในเดือน ${formatThaiMonth(month)}</td></tr>`
                }
              </tbody>
              ${
                rows.length
                  ? `
                <tfoot>
                  <tr class="bg-slate-50 font-bold border-t-2 border-slate-200">
                    <td colspan="6" class="text-right px-4 py-3 text-sm">รวมสุทธิเดือน ${formatThaiMonth(month)}</td>
                    <td class="text-right px-4 py-3 tabular-nums">฿${fmtMoney(s.netSubtotal)}</td>
                    <td class="text-right px-4 py-3 tabular-nums text-[#1D4ED8]">฿${fmtMoney(s.netVat)}</td>
                    <td class="text-right px-4 py-3 tabular-nums">฿${fmtMoney(s.netGrandTotal)}</td>
                  </tr>
                </tfoot>
              `
                  : ''
              }
            </table>
          </div>
        </div>
      </div>
    `;

    resultsBox.querySelectorAll('[data-view-doc]').forEach((b) => {
      b.onclick = () => openDocDetailModal(b.dataset.viewDoc);
    });
  }

  async function loadProfitTab(seq, resultsBox) {
    const res = await api.get('/api/accounting/unit-profit', profitFilter);
    if (seq !== reqSeq || tab !== 'profit') return;
    const { rows = [], totals: t = {}, total = 0 } = res.data || {};

    resultsBox.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="card p-4">
            <div class="text-xs text-slate-500">รายได้ขายรถรวม (${fmtInt(t.count)} คัน)</div>
            <div class="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">฿${fmtMoney(t.totalRevenue)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">มือ 1: ${fmtInt(t.newCount)} • มือ 2: ${fmtInt(t.usedCount)}</div>
          </div>
          <div class="card p-4">
            <div class="text-xs text-slate-500">ต้นทุนรวมทั้งหมด</div>
            <div class="font-display text-xl font-bold text-slate-700 tabular-nums mt-1">฿${fmtMoney(t.totalCost)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">เฉลี่ยกำไร/คัน ฿${fmtMoney(t.avgProfit)}</div>
          </div>
          <div class="card p-4 border-l-4 ${t.netProfit >= 0 ? 'border-l-emerald-600' : 'border-l-rose-600'}">
            <div class="text-xs font-semibold ${t.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">กำไรสุทธิรวม (Net Profit)</div>
            <div class="font-display text-xl font-bold ${t.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'} tabular-nums mt-1">฿${fmtMoney(t.netProfit)}</div>
            ${t.lossCount > 0 ? `<div class="text-[11px] text-rose-600 font-semibold mt-0.5">⚠ ขาดทุน ${fmtInt(t.lossCount)} คัน</div>` : '<div class="text-[11px] text-emerald-600 mt-0.5">ไม่มีรายการขาดทุน</div>'}
          </div>
          <div class="card p-4">
            <div class="text-xs text-slate-500">อัตรากำไรสุทธิเฉลี่ย</div>
            <div class="font-display text-xl font-bold ${(t.avgMarginPct || 0) >= 0 ? 'text-[#1D4ED8]' : 'text-rose-700'} tabular-nums mt-1">${Number(t.avgMarginPct || 0).toFixed(2)}%</div>
            <div class="text-[11px] text-slate-500 mt-0.5">คำนวณจากยอดทั้งหมดที่กรอง</div>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่ใบที่ 3 / วันที่</th>
                  <th>ลูกค้า / รุ่นรถ</th>
                  <th class="text-right">ต้นทุนซื้อ</th>
                  <th class="text-right">ปรับสภาพ</th>
                  <th class="text-right">ชุดแต่ง</th>
                  <th class="text-right">ต้นทุนรวม</th>
                  <th class="text-right">รายได้สุทธิ</th>
                  <th class="text-right">กำไรสุทธิ</th>
                  <th class="text-right">% กำไร</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length
                    ? rows
                        .map(
                          (r) => `
                  <tr class="${r.netProfit < 0 ? 'bg-rose-50/30' : ''}">
                    <td>
                      <button type="button" data-view-deal="${r.dealId}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums">${escapeHtml(r.docNo)}</button>
                      <div class="text-[11px] text-slate-500">${fmtDate(r.createdAt)} • ${escapeHtml(DOC_TYPE_LABELS[r.saleType] || r.saleType)}</div>
                    </td>
                    <td>
                      <div class="font-semibold text-slate-900">
                        ${escapeHtml(r.vehicleLabel)}
                        <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          r.condition === 'NEW' ? 'bg-blue-50 text-[#1D4ED8]' : 'bg-amber-50 text-amber-800'
                        }">${escapeHtml(DOC_TYPE_LABELS[r.condition] || r.condition)}</span>
                      </div>
                      <div class="text-xs text-slate-500">${escapeHtml(r.customerName)} • ${escapeHtml(r.vin)}</div>
                    </td>
                    <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.purchaseCost)}</td>
                    <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.reconCost)}</td>
                    <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.accessoryCost)}</td>
                    <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.totalCost)}</td>
                    <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.totalRevenue)}</td>
                    <td class="text-right tabular-nums font-bold ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(r.netProfit)}</td>
                    <td class="text-right tabular-nums text-xs font-bold ${r.marginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${Number(r.marginPct || 0).toFixed(1)}%</td>
                  </tr>
                `
                        )
                        .join('')
                    : '<tr><td colspan="9" class="text-center py-10 text-slate-400">ไม่พบข้อมูลกำไรรายคันตามเงื่อนไขที่เลือก</td></tr>'
                }
              </tbody>
            </table>
          </div>
          ${renderPagination({ page: profitFilter.page, limit: profitFilter.limit, total })}
        </div>
      </div>
    `;

    bindPaginationButtons(resultsBox, (nextPage) => {
      profitFilter.page = nextPage;
      load();
    });
    resultsBox.querySelectorAll('[data-view-deal]').forEach((b) => {
      b.onclick = () => openDealVerifyModal(b.dataset.viewDeal);
    });
  }

  async function exportDocsCsv() {
    try {
      const res = await api.get('/api/accounting', { ...docFilter, page: 1, limit: 1000 });
      const rows = res.data || [];
      if (!rows.length) {
        toast('ไม่มีข้อมูลสำหรับส่งออก', 'warning');
        return;
      }
      downloadCsv(
        `BW_MOTOR_Accounting_${getTodayTh()}.csv`,
        ['เลขที่เอกสาร', 'วันที่', 'ประเภท', 'โหมด VAT', 'ชื่อคู่ค้า/ลูกค้า', 'เลขผู้เสียภาษี', 'อ้างอิง', 'ฐานภาษี', 'VAT 7%', 'ยอดรวมสุทธิ', 'รับ/จ่ายแล้ว', 'คงเหลือ', 'ครบกำหนด', 'สถานะ', 'หมายเหตุ'],
        rows.map((d) => [
          d.docNo,
          fmtDateIsoTh(d.issueDate),
          DOC_TYPE_LABELS[d.docType] || d.docType,
          DOC_TYPE_LABELS[d.vatMode] || d.vatMode,
          d.partyName,
          d.partyTaxId || '',
          d.refDocNo || '',
          Number(d.subtotal || 0).toFixed(2),
          Number(d.vatAmount || 0).toFixed(2),
          Number(d.grandTotal || 0).toFixed(2),
          Number(d.paidAmount || 0).toFixed(2),
          Math.max(0, round2(Number(d.grandTotal || 0) - Number(d.paidAmount || 0))).toFixed(2),
          fmtDateIsoTh(d.dueDate),
          statusLabel(d.status),
          d.note || '',
        ])
      );
      toast(`ส่งออกรายการเอกสาร ${rows.length} แถวเรียบร้อยแล้ว`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function exportVatCsv() {
    const data = latestVatData;
    if (!data || !(data.rows || []).length) {
      toast('ไม่มีรายการภาษีขายสำหรับส่งออก', 'warning');
      return;
    }
    const { month, rows, summary: s } = data;
    downloadCsv(
      `BW_MOTOR_VAT_Report_${month}.csv`,
      ['ลำดับ', 'วันที่', 'เลขที่เอกสาร', 'ประเภท', 'ชื่อผู้ซื้อ', 'เลขประจำตัวผู้เสียภาษี', 'โหมด VAT', 'มูลค่าก่อนภาษี', 'VAT 7%', 'รวมทั้งสิ้น', 'สถานะ', 'หมายเหตุ'],
      [
        ...rows.map((r, i) => [
          i + 1,
          fmtDateIsoTh(r.issueDate),
          r.docNo,
          r.isCreditNote ? 'ใบลดหนี้' : 'ใบกำกับภาษี',
          r.partyName,
          r.partyTaxId || '',
          DOC_TYPE_LABELS[r.vatMode] || r.vatMode,
          Number(r.subtotal || 0).toFixed(2),
          Number(r.vatAmount || 0).toFixed(2),
          Number(r.grandTotal || 0).toFixed(2),
          r.isVoid ? 'VOID' : 'ปกติ',
          r.isVoid ? r.voidReason || 'ยกเลิก' : r.note || '',
        ]),
        ['', '', '', '', 'รวมสุทธิ', '', '', Number(s.netSubtotal || 0).toFixed(2), Number(s.netVat || 0).toFixed(2), Number(s.netGrandTotal || 0).toFixed(2), '', ''],
      ]
    );
    toast(`ส่งออกรายงานภาษีขายเดือน ${month} เรียบร้อยแล้ว`);
  }

  async function exportProfitCsv() {
    try {
      const res = await api.get('/api/accounting/unit-profit', { ...profitFilter, page: 1, limit: 2000 });
      const rows = res.data?.rows || [];
      if (!rows.length) {
        toast('ไม่มีข้อมูลกำไรรายคันสำหรับส่งออก', 'warning');
        return;
      }
      downloadCsv(
        `BW_MOTOR_Unit_Profit_${getTodayTh()}.csv`,
        ['เลขที่ใบที่ 3', 'วันที่', 'ลูกค้า', 'รุ่นรถ', 'สภาพ', 'VIN', 'ประเภทขาย', 'ต้นทุนซื้อ', 'ปรับสภาพ', 'ชุดแต่ง', 'ต้นทุนรวม', 'รายได้สุทธิ', 'กำไรสุทธิ', '% กำไร'],
        rows.map((r) => [
          r.docNo,
          fmtDateIsoTh(r.createdAt),
          r.customerName,
          r.vehicleLabel,
          DOC_TYPE_LABELS[r.condition] || r.condition,
          r.vin,
          DOC_TYPE_LABELS[r.saleType] || r.saleType,
          r.purchaseCost.toFixed(2),
          r.reconCost.toFixed(2),
          r.accessoryCost.toFixed(2),
          r.totalCost.toFixed(2),
          r.totalRevenue.toFixed(2),
          r.netProfit.toFixed(2),
          `${Number(r.marginPct || 0).toFixed(2)}%`,
        ])
      );
      toast(`ส่งออกข้อมูลกำไรรายคัน ${rows.length} คันเรียบร้อยแล้ว`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function openDocDetailModal(id) {
    try {
      const res = await api.get(`/api/accounting/${id}`);
      const d = res.data;
      const isOut = OUTFLOW_TYPES.has(d.docType);
      const verb = getSettleVerb(d.docType);
      const rem = Math.max(0, round2(Number(d.grandTotal || 0) - Number(d.paidAmount || 0)));
      const pct = d.grandTotal > 0 ? Math.min(100, Math.round((Number(d.paidAmount || 0) / Number(d.grandTotal)) * 100)) : 100;
      const overdueDays = getOverdueDays(d.dueDate, d.status);
      const payments = d.payments || [];
      const linked = d.linkedDocs || [];

      openModal({
        title: `รายละเอียดเอกสาร — ${d.docNo}`,
        subtitle: `${DOC_TYPE_LABELS[d.docType] || d.docType} • ออกโดย ${d.issuedBy?.fullName || '-'}`,
        size: 'xl',
        bodyHtml: `
          <div class="space-y-4 text-sm">
            ${
              d.status === 'VOID'
                ? `<div class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-800">
                     <div class="font-bold">เอกสารนี้ถูกยกเลิก (VOID) แล้ว</div>
                     <div class="text-xs mt-0.5">เหตุผล: ${escapeHtml(d.voidReason || '-')} • โดย ${escapeHtml(d.voidedBy?.fullName || '-')} (${fmtDate(d.voidedAt, true)})</div>
                   </div>`
                : d.voidRequest?.status === 'PENDING'
                ? `<div class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 flex flex-wrap items-center justify-between gap-2">
                     <div>
                       <div class="font-bold">อยู่ระหว่างรออนุมัติยกเลิก (VOID)</div>
                       <div class="text-xs mt-0.5">เหตุผล: ${escapeHtml(d.voidRequest.reason || '-')} • ขอโดย ${escapeHtml(d.voidRequest.requestedBy?.fullName || '-')}</div>
                     </div>
                     ${isMgmt ? `<button type="button" id="dd-goto-app" class="btn-secondary btn-sm">ไปศูนย์อนุมัติ</button>` : ''}
                   </div>`
                : ''
            }

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
                <div class="text-xs font-bold text-slate-500 uppercase">${isOut ? 'ข้อมูลผู้รับเงิน / เจ้าหนี้' : 'ข้อมูลลูกค้า / ลูกหนี้'}</div>
                <div class="font-semibold text-slate-900 text-base">${escapeHtml(d.partyName)}</div>
                <div class="text-xs text-slate-600 tabular-nums">เลขผู้เสียภาษี/บัตร: ${escapeHtml(d.partyTaxId || '-')}</div>
                <div class="text-xs text-slate-600">โทร: ${escapeHtml(d.partyPhone || '-')}</div>
                <div class="text-xs text-slate-600">ที่อยู่: ${escapeHtml(d.partyAddress || '-')}</div>
              </div>
              <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5 text-xs">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-slate-500 uppercase">ข้อมูลเอกสาร</span>
                  <div class="flex items-center gap-1.5">${getDocTypeBadge(d.docType)} ${statusBadge(d.status)}</div>
                </div>
                <div class="flex justify-between"><span class="text-slate-500">วันที่เอกสาร:</span><span class="font-semibold">${fmtDate(d.issueDate, true)}</span></div>
                <div class="flex justify-between">
                  <span class="text-slate-500">วันครบกำหนด:</span>
                  <span class="${overdueDays > 0 ? 'text-rose-600 font-bold' : 'font-semibold'}">${d.dueDate ? fmtDate(d.dueDate) : '-'}${overdueDays > 0 ? ` (เกิน ${overdueDays} วัน)` : ''}</span>
                </div>
                <div class="flex justify-between"><span class="text-slate-500">โหมด VAT:</span><span class="font-semibold">${escapeHtml(DOC_TYPE_LABELS[d.vatMode] || d.vatMode)}</span></div>
                <div class="flex justify-between"><span class="text-slate-500">เอกสารอ้างอิง:</span><span class="font-semibold tabular-nums">${escapeHtml(d.refDocNo || '-')}</span></div>
                ${d.costBasis > 0 ? `<div class="flex justify-between"><span class="text-slate-500">ต้นทุนฐานรถมือ 2:</span><span class="font-semibold tabular-nums">฿${fmtMoney(d.costBasis)}</span></div>` : ''}
                ${d.note ? `<div class="pt-1 border-t border-slate-200 text-slate-700"><strong>หมายเหตุ:</strong> ${escapeHtml(d.note)}</div>` : ''}
              </div>
            </div>

            ${
              linked.length
                ? `<div class="flex flex-wrap items-center gap-2 text-xs">
                     <span class="font-semibold text-slate-500">เอกสารที่เชื่อมโยง:</span>
                     ${linked
                       .map(
                         (lk) => `
                       <button type="button" data-jump-doc="${lk._id}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50">
                         <span class="text-slate-400">${lk.relation === 'PARENT' ? 'อ้างอิงถึง' : 'ออกต่อเนื่อง'}:</span>
                         <strong class="text-[#1D4ED8] tabular-nums">${escapeHtml(lk.docNo)}</strong>
                         <span class="text-slate-600 tabular-nums">(฿${fmtMoney(lk.grandTotal)})</span>
                         ${lk.status === 'VOID' ? '<span class="text-rose-600 font-bold">VOID</span>' : ''}
                       </button>
                     `
                       )
                       .join('')}
                   </div>`
                : ''
            }

            <div class="rounded-xl border border-slate-200 overflow-hidden">
              <div class="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">รายการสินค้า / บริการ (${(d.items || []).length} รายการ)</div>
              <div class="overflow-x-auto">
                <table class="data-table text-xs">
                  <thead>
                    <tr><th class="w-10 text-center">#</th><th>รายละเอียด</th><th class="text-right w-20">จำนวน</th><th class="text-right w-28">ราคา/หน่วย</th><th class="text-right w-32">รวม (บาท)</th></tr>
                  </thead>
                  <tbody>
                    ${(d.items || [])
                      .map(
                        (it, idx) => `
                      <tr>
                        <td class="text-center tabular-nums text-slate-400">${idx + 1}</td>
                        <td>${escapeHtml(it.description)}</td>
                        <td class="text-right tabular-nums">${fmtInt(it.qty)}</td>
                        <td class="text-right tabular-nums">฿${fmtMoney(it.unitPrice)}</td>
                        <td class="text-right tabular-nums font-semibold">฿${fmtMoney(it.amount)}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
              <div class="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-semibold text-slate-600">ความคืบหน้าการ${verb}</span>
                  <span class="font-bold tabular-nums">${pct}%</span>
                </div>
                <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div class="h-full rounded-full ${rem <= 0.01 ? 'bg-emerald-500' : 'bg-[#1D4ED8]'}" style="width:${pct}%"></div>
                </div>
                <div class="flex justify-between text-xs tabular-nums">
                  <span class="text-emerald-700 font-semibold">${verb}แล้ว: ฿${fmtMoney(d.paidAmount)}</span>
                  <span class="${rem > 0.01 ? 'text-rose-600 font-bold' : 'text-slate-400'}">คงค้าง: ฿${fmtMoney(rem)}</span>
                </div>
                <div class="text-xs text-slate-600 pt-1 border-t border-slate-100">
                  <strong>ตัวอักษร:</strong> (${escapeHtml(bahtText(d.grandTotal))})
                </div>
              </div>
              <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1 text-xs tabular-nums">
                <div class="flex justify-between"><span class="text-slate-600">มูลค่าก่อนภาษี (Subtotal)</span><span>฿${fmtMoney(d.subtotal)}</span></div>
                <div class="flex justify-between"><span class="text-slate-600">ภาษีมูลค่าเพิ่ม (VAT 7%)</span><span>฿${fmtMoney(d.vatAmount)}</span></div>
                <div class="flex justify-between pt-1.5 border-t border-slate-300 text-base font-bold text-slate-900">
                  <span>ยอดรวมทั้งสิ้น</span><span>฿${fmtMoney(d.grandTotal)}</span>
                </div>
              </div>
            </div>

            <div class="rounded-xl border border-slate-200 overflow-hidden">
              <div class="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">ประวัติการ${verb}และหลักฐานสลิป (${payments.length} รายการ)</div>
              <div class="overflow-x-auto">
                <table class="data-table text-xs">
                  <thead>
                    <tr><th>วันที่/เวลา</th><th>ช่องทาง</th><th>เลขอ้างอิง / PV</th><th>ผู้บันทึก / หมายเหตุ</th><th class="text-right">จำนวนเงิน</th><th class="text-center">สลิป</th></tr>
                  </thead>
                  <tbody>
                    ${
                      payments.length
                        ? payments
                            .map(
                              (p) => `
                      <tr class="${p.isVoided ? 'bg-rose-50/50 text-slate-400 line-through' : ''}">
                        <td class="tabular-nums whitespace-nowrap">${fmtDate(p.paidAt, true)}</td>
                        <td class="whitespace-nowrap">${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
                        <td class="tabular-nums">
                          <div>${escapeHtml(p.referenceNo || '-')}</div>
                          ${
                            p.linkedPvId
                              ? `<button type="button" data-jump-doc="${p.linkedPvId}" class="text-[11px] text-[#1D4ED8] hover:underline font-semibold no-underline inline-block">${escapeHtml(p.linkedPvDocNo || 'ดู PV')}</button>`
                              : ''
                          }
                        </td>
                        <td>
                          <div>${escapeHtml(p.recordedBy?.fullName || '-')}</div>
                          <div class="text-[11px] text-slate-500">${escapeHtml(p.isVoided ? p.voidReason || 'ยกเลิกแล้ว' : p.note || '')}</div>
                        </td>
                        <td class="text-right tabular-nums font-bold ${p.isVoided ? '' : 'text-slate-900'}">฿${fmtMoney(p.amount)}</td>
                        <td class="text-center">
                          ${
                            p.slipFileId
                              ? `<a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#1D4ED8] font-semibold hover:bg-blue-100 no-underline"><i data-lucide="image" class="w-3 h-3"></i> ดูสลิป</a>`
                              : '<span class="text-slate-300">-</span>'
                          }
                        </td>
                      </tr>
                    `
                            )
                            .join('')
                        : `<tr><td colspan="6" class="text-center py-6 text-slate-400">ยังไม่มีรายการบันทึกการ${verb}</td></tr>`
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `,
        footerHtml: `
          <div class="flex flex-wrap items-center justify-between gap-2 w-full">
            <div class="flex flex-wrap gap-2">
              ${
                showFull && d.status !== 'VOID'
                  ? `<button type="button" id="dd-void" class="btn-secondary text-rose-600 hover:bg-rose-50">VOID เอกสาร</button>`
                  : ''
              }
              ${
                showFull && d.docType === 'TAX_INV_RECEIPT' && d.status !== 'VOID'
                  ? `<button type="button" id="dd-issue-cn" class="btn-secondary">ออกใบลดหนี้ (CN)</button>`
                  : ''
              }
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="dd-print" class="btn-secondary"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ A4</button>
              ${
                showFull && ['UNPAID', 'PARTIAL'].includes(d.status)
                  ? `<button type="button" id="dd-settle" class="btn-emerald">บันทึก${verb}</button>`
                  : ''
              }
              <button type="button" data-close-modal class="btn-primary">ปิด</button>
            </div>
          </div>
        `,
        onMount(overlay, close) {
          overlay.querySelector('#dd-print').onclick = () => openPrintWindow(getPrintType(d.docType), d._id);
          overlay.querySelector('#dd-settle')?.addEventListener('click', () => {
            close();
            openSettleModal(d._id);
          });
          overlay.querySelector('#dd-void')?.addEventListener('click', () => {
            close();
            openVoidModal(d._id, d.docNo, d.docType);
          });
          overlay.querySelector('#dd-goto-app')?.addEventListener('click', () => {
            close();
            if (typeof navigate === 'function') navigate('approvals');
          });
          overlay.querySelector('#dd-issue-cn')?.addEventListener('click', () => {
            close();
            openCreateDocModal('CREDIT_NOTE', {
              refType: 'AccountingDoc',
              refId: d._id,
              refDocNo: d.docNo,
              vatMode: d.vatMode,
              partyName: d.partyName,
              partyTaxId: d.partyTaxId,
              partyPhone: d.partyPhone,
              partyAddress: d.partyAddress,
              note: `อ้างอิงใบกำกับภาษีเดิมเลขที่ ${d.docNo}`,
            });
          });
          overlay.querySelectorAll('[data-jump-doc]').forEach((btn) => {
            btn.onclick = () => {
              close();
              openDocDetailModal(btn.dataset.jumpDoc);
            };
          });
        },
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function openCreateDocModal(defaultType = 'TAX_INV_RECEIPT', prefill = {}) {
    const dir = await loadPartyDirectory();
    const today = getTodayTh();

    const defaultGroupFor = (dt) => {
      if (dt === 'TAX_INV_RECEIPT' || dt === 'CREDIT_NOTE') return 'CUSTOMER';
      if (dt === 'PAYMENT_VOUCHER' || dt === 'AP_SUPPLIER') return 'SUPPLIER';
      if (dt === 'AR_FINANCE') return 'FINANCE';
      return 'ALL';
    };

    const initialVat =
      prefill.vatMode ||
      (['PAYMENT_VOUCHER', 'AR_FINANCE', 'AR_CLAIM'].includes(defaultType) ? 'NO_VAT' : 'INCLUSIVE');
    const initialMarkPaid = ['TAX_INV_RECEIPT', 'PAYMENT_VOUCHER', 'CREDIT_NOTE'].includes(defaultType);
    let partyGroup = defaultGroupFor(defaultType);
    let userTouchedVat = Boolean(prefill.vatMode);

    let lineItems =
      Array.isArray(prefill.items) && prefill.items.length
        ? prefill.items.map((x) => ({
            description: x.description || '',
            qty: x.qty ?? 1,
            unitPrice: x.unitPrice ?? '',
          }))
        : [{ description: '', qty: 1, unitPrice: '' }];

    const titleMap = {
      TAX_INV_RECEIPT: 'ออกใบกำกับภาษี / ใบเสร็จรับเงิน',
      PAYMENT_VOUCHER: 'ออกใบสำคัญจ่าย (Payment Voucher)',
      CREDIT_NOTE: 'ออกใบลดหนี้ (Credit Note)',
      AR_FINANCE: 'สร้างใบตั้งลูกหนี้ไฟแนนซ์ (AR)',
      AR_CLAIM: 'สร้างใบตั้งลูกหนี้งานเคลม (AR Claim)',
      AP_SUPPLIER: 'สร้างใบตั้งเจ้าหนี้คู่ค้า (AP)',
    };

    openModal({
      title: titleMap[defaultType] || 'ออกเอกสารทางบัญชี',
      subtitle: 'เลือกคู่ค้า/ลูกค้าได้ทันที เพิ่มได้หลายรายการ และดูยอด VAT 7% สดก่อนบันทึก',
      size: 'xl',
      bodyHtml: `
        <form id="acc-new-form" class="space-y-4 text-sm">
          <!-- 1. Doc Type, Dates & VAT -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div class="text-xs font-bold text-slate-600 uppercase">1. ประเภทเอกสารและวันที่</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label class="form-label">ประเภทเอกสาร *</label>
                <select name="docType" id="nc-doc-type" class="input-field">
                  <option value="TAX_INV_RECEIPT" ${defaultType === 'TAX_INV_RECEIPT' ? 'selected' : ''}>ใบกำกับภาษี/ใบเสร็จ (INV)</option>
                  <option value="PAYMENT_VOUCHER" ${defaultType === 'PAYMENT_VOUCHER' ? 'selected' : ''}>ใบสำคัญจ่าย (PV)</option>
                  <option value="CREDIT_NOTE" ${defaultType === 'CREDIT_NOTE' ? 'selected' : ''}>ใบลดหนี้ (CN)</option>
                  <option value="AR_FINANCE" ${defaultType === 'AR_FINANCE' ? 'selected' : ''}>ลูกหนี้ไฟแนนซ์ (AR)</option>
                  <option value="AR_CLAIM" ${defaultType === 'AR_CLAIM' ? 'selected' : ''}>ลูกหนี้งานเคลม (ARC)</option>
                  <option value="AP_SUPPLIER" ${defaultType === 'AP_SUPPLIER' ? 'selected' : ''}>เจ้าหนี้คู่ค้า (AP)</option>
                </select>
              </div>
              <div>
                <label class="form-label">โหมดภาษี VAT ${renderInfoTooltip('รวม VAT 7%: ราคารวมภาษีแล้ว (หาร 1.07) • แยก VAT 7%: บวกภาษีเพิ่ม 7% • รถมือ 2 (ส่วนต่าง): คิด VAT 7% เฉพาะกำไรส่วนต่างจากราคาซื้อเข้า • ไม่มี VAT: ไม่คิดภาษี')}</label>
                <select name="vatMode" id="nc-vat-mode" class="input-field">
                  <option value="INCLUSIVE" ${initialVat === 'INCLUSIVE' ? 'selected' : ''}>รวม VAT 7% (Inclusive)</option>
                  <option value="EXCLUSIVE" ${initialVat === 'EXCLUSIVE' ? 'selected' : ''}>แยก VAT 7% (Exclusive)</option>
                  <option value="USED_MARGIN" ${initialVat === 'USED_MARGIN' ? 'selected' : ''}>VAT รถมือ 2 (จากส่วนต่าง)</option>
                  <option value="NO_VAT" ${initialVat === 'NO_VAT' ? 'selected' : ''}>ไม่มี VAT</option>
                </select>
              </div>
              <div>
                <label class="form-label">วันที่ออกเอกสาร *</label>
                <input type="date" name="issueDate" id="nc-issue-date" value="${today}" required class="input-field" />
              </div>
              <div>
                <label class="form-label flex items-center justify-between">
                  <span>วันครบกำหนด (ถ้ามี)</span>
                  <span class="space-x-1 text-[10px] font-semibold">
                    <button type="button" data-due-days="7" class="text-[#1D4ED8] hover:underline">+7วัน</button>
                    <button type="button" data-due-days="14" class="text-[#1D4ED8] hover:underline">+14วัน</button>
                    <button type="button" data-due-days="30" class="text-[#1D4ED8] hover:underline">+30วัน</button>
                  </span>
                </label>
                <input type="date" name="dueDate" id="nc-due-date" value="" class="input-field" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="form-label">อ้างอิงเลขเอกสารเดิม (ถ้ามี)</label>
                <input name="refDocNo" value="${escapeHtml(prefill.refDocNo || '')}" placeholder="เช่น INV-6912-0001 หรือ PO-..." class="input-field tabular-nums" />
              </div>
              <div id="nc-costbasis-wrap" class="${initialVat === 'USED_MARGIN' ? '' : 'hidden'}">
                <label class="form-label text-amber-800">ต้นทุนรับซื้อรถมือ 2 (Cost Basis — บาท)</label>
                <input type="number" name="costBasis" id="nc-costbasis" min="0" step="0.01" placeholder="0.00" class="input-field tabular-nums border-amber-300 bg-amber-50/40" />
              </div>
            </div>
          </div>

          <!-- 2. Party Picker -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-white space-y-3 overflow-visible">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="text-xs font-bold text-slate-600 uppercase">2. ข้อมูลลูกค้า / คู่ค้า / ผู้รับเงิน</div>
              <div class="flex items-center gap-1" id="nc-party-groups">
                ${[
                  ['ALL', 'ทั้งหมด'],
                  ['CUSTOMER', 'ลูกค้า'],
                  ['SUPPLIER', 'คู่ค้า'],
                  ['FINANCE', 'ไฟแนนซ์'],
                ]
                  .map(
                    ([g, lbl]) => `
                  <button type="button" data-pgroup="${g}" class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    partyGroup === g ? 'bg-slate-800 text-white border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }">${lbl}</button>
                `
                  )
                  .join('')}
              </div>
            </div>
            <div>
              <label class="form-label text-xs text-slate-500">เลือกจากฐานข้อมูล (หรือพิมพ์กรอกเองในช่องด้านล่างได้)</label>
              ${renderSearchableSelect({
                id: 'nc-party-picker',
                placeholder: 'พิมพ์ค้นหาชื่อ, เบอร์โทร หรือเลขผู้เสียภาษี...',
              })}
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="sm:col-span-2">
                <label class="form-label">ชื่อลูกค้า / ผู้รับเงิน / คู่ค้า *</label>
                <input name="partyName" id="nc-party-name" required value="${escapeHtml(prefill.partyName || '')}" class="input-field" placeholder="กรอกชื่อ-นามสกุล หรือชื่อบริษัท" />
              </div>
              <div>
                <label class="form-label">เลขผู้เสียภาษี / บัตรประชาชน</label>
                <input name="partyTaxId" id="nc-party-tax" value="${escapeHtml(prefill.partyTaxId || '')}" class="input-field tabular-nums" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="form-label">เบอร์โทรศัพท์</label>
                <input name="partyPhone" id="nc-party-phone" value="${escapeHtml(prefill.partyPhone || '')}" class="input-field tabular-nums" />
              </div>
              <div class="sm:col-span-2">
                <label class="form-label">ที่อยู่</label>
                <input name="partyAddress" id="nc-party-addr" value="${escapeHtml(prefill.partyAddress || '')}" class="input-field" />
              </div>
            </div>
          </div>

          <!-- 3. Multi-line Items + Live VAT Preview -->
          <div class="rounded-xl border border-slate-200 overflow-hidden">
            <div class="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="text-xs font-bold text-slate-600 uppercase">3. รายการสินค้า / บริการ</span>
              <button type="button" id="nc-add-row" class="btn-secondary btn-sm">+ เพิ่มรายการ</button>
            </div>
            <div class="p-3 space-y-2" id="nc-items-wrap"></div>
            <div id="nc-vat-preview" class="px-4 py-3 bg-blue-50/60 border-t border-blue-100 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums"></div>
          </div>

          <!-- 4. Payment & Slip -->
          <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 cursor-pointer">
                <input type="checkbox" name="markPaid" id="nc-mark-paid" ${initialMarkPaid ? 'checked' : ''} />
                <span id="nc-mark-paid-label">บันทึกสถานะ${getSettleVerb(defaultType)}ครบแล้วทันที</span>
              </label>
              <label class="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input type="checkbox" id="nc-print-after" ${['TAX_INV_RECEIPT', 'PAYMENT_VOUCHER', 'CREDIT_NOTE'].includes(defaultType) ? 'checked' : ''} />
                เปิดหน้าพิมพ์ A4 ทันทีหลังบันทึก
              </label>
            </div>
            <div id="nc-pay-fields" class="${initialMarkPaid ? '' : 'hidden'} grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
              <div>
                <label class="form-label">ช่องทางชำระเงิน</label>
                <select name="paymentMethod" class="input-field">${renderMethodOptions('TRANSFER')}</select>
              </div>
              <div>
                <label class="form-label">เลขอ้างอิงสลิป / เลขเช็ค</label>
                <input name="referenceNo" class="input-field" placeholder="ถ้ามี" />
              </div>
              <div>
                <label class="form-label">แนบสลิปหลักฐานชำระเงิน</label>
                <input type="file" id="nc-slip-file" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
              </div>
            </div>
            <div>
              <label class="form-label">หมายเหตุ / สาเหตุ (แสดงท้ายเอกสาร)</label>
              <input name="note" value="${escapeHtml(prefill.note || '')}" class="input-field" placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)" />
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="acc-new-form" id="nc-submit-btn" class="btn-primary">บันทึกและออกเอกสาร</button>
      `,
      onMount(overlay, close) {
        const docTypeSel = overlay.querySelector('#nc-doc-type');
        const vatSel = overlay.querySelector('#nc-vat-mode');
        const cbWrap = overlay.querySelector('#nc-costbasis-wrap');
        const cbInput = overlay.querySelector('#nc-costbasis');
        const issueInp = overlay.querySelector('#nc-issue-date');
        const dueInp = overlay.querySelector('#nc-due-date');
        const markPaidChk = overlay.querySelector('#nc-mark-paid');
        const markPaidLbl = overlay.querySelector('#nc-mark-paid-label');
        const payFields = overlay.querySelector('#nc-pay-fields');
        const itemsWrap = overlay.querySelector('#nc-items-wrap');
        const previewBox = overlay.querySelector('#nc-vat-preview');
        const partyPickerCtrl = bindSearchableSelect(overlay.querySelector('#nc-party-picker'), {
          options: buildPartyOptions(dir, partyGroup),
          value: '',
          placeholder: 'พิมพ์ค้นหาชื่อ...',
          onSelect: (_val, opt) => {
            if (!opt?.meta) return;
            overlay.querySelector('#nc-party-name').value = opt.meta.partyName;
            overlay.querySelector('#nc-party-tax').value = opt.meta.partyTaxId;
            overlay.querySelector('#nc-party-phone').value = opt.meta.partyPhone;
            overlay.querySelector('#nc-party-addr').value = opt.meta.partyAddress;
          },
        });

        function syncGroupButtons() {
          overlay.querySelectorAll('[data-pgroup]').forEach((b) => {
            const active = b.dataset.pgroup === partyGroup;
            b.className = `px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
              active ? 'bg-slate-800 text-white border-slate-800' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`;
          });
          partyPickerCtrl?.setOptions(buildPartyOptions(dir, partyGroup), '');
        }

        overlay.querySelectorAll('[data-pgroup]').forEach((b) => {
          b.onclick = () => {
            partyGroup = b.dataset.pgroup;
            syncGroupButtons();
          };
        });

        overlay.querySelectorAll('[data-due-days]').forEach((b) => {
          b.onclick = () => {
            dueInp.value = shiftDateStr(issueInp.value || today, Number(b.dataset.dueDays));
          };
        });

        function updatePreview() {
          const rawTotal = round2(
            lineItems.reduce((s, r) => s + Math.max(0, Number(r.qty || 0)) * Math.max(0, Number(r.unitPrice || 0)), 0)
          );
          const vat = calcVatLocal({
            amount: rawTotal,
            vatMode: vatSel.value,
            costBasis: Number(cbInput.value || 0),
          });
          previewBox.innerHTML = `
            <div class="text-slate-600">
              <strong>ตัวอักษร:</strong> (${escapeHtml(bahtText(vat.grandTotal))})
              ${
                vatSel.value === 'USED_MARGIN'
                  ? `<span class="ml-2 text-amber-800 font-semibold">• ส่วนต่างกำไร: ฿${fmtMoney(vat.margin)}</span>`
                  : ''
              }
            </div>
            <div class="flex flex-wrap items-center gap-4">
              <div>ก่อนภาษี: <strong>฿${fmtMoney(vat.subtotal)}</strong></div>
              <div>VAT 7%: <strong class="text-[#1D4ED8]">฿${fmtMoney(vat.vatAmount)}</strong></div>
              <div class="text-sm font-bold text-slate-900">รวมสุทธิ: ฿${fmtMoney(vat.grandTotal)}</div>
            </div>
          `;
        }

        function renderRows() {
          itemsWrap.innerHTML = lineItems
            .map((row, idx) => {
              const lineSum = round2(Math.max(0, Number(row.qty || 0)) * Math.max(0, Number(row.unitPrice || 0)));
              return `
              <div class="grid grid-cols-12 gap-2 items-center" data-row-idx="${idx}">
                <div class="col-span-12 sm:col-span-6">
                  <input type="text" data-field="description" value="${escapeHtml(row.description)}" required placeholder="รายละเอียดรายการที่ ${idx + 1} *" class="input-field text-xs" />
                </div>
                <div class="col-span-3 sm:col-span-2">
                  <input type="number" data-field="qty" value="${row.qty}" min="0.01" step="0.01" required placeholder="จำนวน" class="input-field text-xs text-right tabular-nums" />
                </div>
                <div class="col-span-5 sm:col-span-2">
                  <input type="number" data-field="unitPrice" value="${row.unitPrice}" min="0" step="0.01" required placeholder="ราคา/หน่วย" class="input-field text-xs text-right tabular-nums" />
                </div>
                <div class="col-span-3 sm:col-span-1 text-right text-xs font-bold tabular-nums text-slate-800" data-row-sum>
                  ${fmtMoney(lineSum)}
                </div>
                <div class="col-span-1 text-right">
                  <button type="button" data-del-row="${idx}" ${lineItems.length <= 1 ? 'disabled' : ''} class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30" title="ลบรายการ">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                  </button>
                </div>
              </div>
            `;
            })
            .join('');

          itemsWrap.querySelectorAll('[data-row-idx]').forEach((rowEl) => {
            const idx = Number(rowEl.dataset.rowIdx);
            const sumEl = rowEl.querySelector('[data-row-sum]');
            rowEl.querySelectorAll('[data-field]').forEach((inp) => {
              inp.addEventListener('input', () => {
                lineItems[idx][inp.dataset.field] = inp.value;
                const lineSum = round2(
                  Math.max(0, Number(lineItems[idx].qty || 0)) * Math.max(0, Number(lineItems[idx].unitPrice || 0))
                );
                if (sumEl) sumEl.textContent = fmtMoney(lineSum);
                updatePreview();
              });
            });
          });
          itemsWrap.querySelectorAll('[data-del-row]').forEach((btn) => {
            btn.onclick = () => {
              if (lineItems.length <= 1) return;
              lineItems.splice(Number(btn.dataset.delRow), 1);
              renderRows();
            };
          });
          refreshIcons();
          updatePreview();
        }

        overlay.querySelector('#nc-add-row').onclick = () => {
          lineItems.push({ description: '', qty: 1, unitPrice: '' });
          renderRows();
          const inputs = itemsWrap.querySelectorAll('[data-field="description"]');
          inputs[inputs.length - 1]?.focus();
        };

        docTypeSel.onchange = () => {
          const dt = docTypeSel.value;
          markPaidLbl.textContent = `บันทึกสถานะ${getSettleVerb(dt)}ครบแล้วทันที`;
          const isOpenArAp = ['AR_FINANCE', 'AR_CLAIM', 'AP_SUPPLIER'].includes(dt);
          markPaidChk.checked = !isOpenArAp;
          payFields.classList.toggle('hidden', !markPaidChk.checked);
          if (!userTouchedVat) {
            vatSel.value = ['PAYMENT_VOUCHER', 'AR_FINANCE', 'AR_CLAIM'].includes(dt) ? 'NO_VAT' : 'INCLUSIVE';
            cbWrap.classList.toggle('hidden', vatSel.value !== 'USED_MARGIN');
          }
          partyGroup = defaultGroupFor(dt);
          syncGroupButtons();
          updatePreview();
        };

        vatSel.onchange = () => {
          userTouchedVat = true;
          cbWrap.classList.toggle('hidden', vatSel.value !== 'USED_MARGIN');
          updatePreview();
        };
        cbInput.addEventListener('input', updatePreview);
        markPaidChk.onchange = () => payFields.classList.toggle('hidden', !markPaidChk.checked);

        renderRows();

        overlay.querySelector('#acc-new-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#nc-submit-btn');
          const fd = new FormData(e.target);
          const cleanItems = lineItems.map((r) => {
            const qty = Number(r.qty || 1);
            const unitPrice = Number(r.unitPrice || 0);
            return {
              description: String(r.description || '').trim(),
              qty,
              unitPrice,
              amount: round2(qty * unitPrice),
            };
          });
          if (cleanItems.some((x) => !x.description)) {
            toast('กรุณากรอกรายละเอียดให้ครบทุกรายการ', 'warning');
            return;
          }

          btn.disabled = true;
          btn.textContent = 'กำลังบันทึก...';
          try {
            let slipFileId = '';
            const slipInput = overlay.querySelector('#nc-slip-file');
            if (markPaidChk.checked && slipInput?.files?.length) {
              const up = await api.upload(
                slipInput.files,
                'ACCOUNTING',
                String(fd.get('docType') || 'DOC'),
                'สลิปหลักฐานชำระเงิน',
                'สลิปหลักฐานชำระเงิน'
              );
              slipFileId = up.data?.[0]?.fileId || '';
            }

            const r = await api.post('/api/accounting', {
              docType: fd.get('docType'),
              refType: prefill.refType || 'MANUAL',
              refId: prefill.refId || undefined,
              refDocNo: fd.get('refDocNo'),
              vatMode: fd.get('vatMode'),
              costBasis: Number(fd.get('costBasis') || 0),
              issueDate: fd.get('issueDate'),
              dueDate: fd.get('dueDate') || undefined,
              partyName: fd.get('partyName'),
              partyTaxId: fd.get('partyTaxId'),
              partyPhone: fd.get('partyPhone'),
              partyAddress: fd.get('partyAddress'),
              paymentMethod: fd.get('paymentMethod'),
              referenceNo: fd.get('referenceNo'),
              slipFileId,
              markPaid: markPaidChk.checked,
              note: fd.get('note'),
              items: cleanItems,
            });
            toast(r.message);
            const shouldPrint = overlay.querySelector('#nc-print-after')?.checked;
            close();
            await Promise.all([load(), refreshTopSummary()]);
            if (shouldPrint && r.data?._id) {
              openPrintWindow(getPrintType(r.data.docType), r.data._id);
            }
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
            btn.textContent = 'บันทึกและออกเอกสาร';
          }
        });
      },
    });
  }

  async function openDealVerifyModal(dealId, knownInvoice = null) {
    try {
      const res = await api.get(`/api/sales/${dealId}`);
      const d = res.data;
      let existingInv = knownInvoice;
      if (!existingInv && showFull) {
        const dv = await api.get('/api/accounting/deals-verification', { search: d.docNo, limit: 5 }).catch(() => null);
        existingInv = (dv?.data || []).find((x) => String(x._id) === String(dealId))?.existingInvoice || null;
      }

      const bundledTotal = round2(
        (d.bundledAccessories || []).reduce((s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0), 0)
      );
      const netTotal = round2(Number(d.vehiclePrice || 0) + bundledTotal - Number(d.discountAmount || 0));
      const requiredCustomerPay =
        d.saleType === 'CASH'
          ? Math.max(0, round2(netTotal - Number(d.tradeInValue || 0)))
          : Math.max(0, Number(d.financeInfo?.downPayment || 0));
      const totalCustomerPaid = round2(
        (d.payments || []).filter((p) => p.type !== 'FINANCE_PAYOUT').reduce((s, p) => s + Number(p.amount || 0), 0)
      );
      const remaining = Math.max(0, round2(requiredCustomerPay - totalCustomerPaid));
      const discountBlocked = Number(d.discountAmount || 0) > 0 && d.discountApprovalStatus !== 'APPROVED';
      const canVerify =
        d.status === 'ACTIVE' && d.settlementStatus !== 'PAYMENT_VERIFIED' && !discountBlocked && remaining <= 0.01;
      const pct = requiredCustomerPay > 0 ? Math.min(100, Math.round((totalCustomerPaid / requiredCustomerPay) * 100)) : 100;
      const cs = d.costingSnapshot;

      openModal({
        title: `ตรวจรับเงินใบที่ 3 — ${d.docNo}`,
        subtitle: `${d.customerId?.fullName || '-'} • ${d.vehicleId?.brand || ''} ${d.vehicleId?.modelSnapshot?.modelName || ''} (${DOC_TYPE_LABELS[d.vehicleId?.condition] || '-'})`,
        size: 'xl',
        bodyHtml: `
          <div class="space-y-4 text-sm">
            ${
              discountBlocked
                ? `<div class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 font-semibold">
                     ⚠ ดีลนี้มีส่วนลดพิเศษ ฿${fmtMoney(d.discountAmount)} ที่ยังรอฝ่ายบริหารอนุมัติ จึงยังไม่สามารถกดยืนยันรับเงินครบได้
                   </div>`
                : ''
            }

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                <div class="font-bold text-slate-500 uppercase">สรุปราคาขาย (${escapeHtml(DOC_TYPE_LABELS[d.saleType] || d.saleType)})</div>
                <div class="flex justify-between tabular-nums"><span>ราคารถจักรยานยนต์</span><span>฿${fmtMoney(d.vehiclePrice)}</span></div>
                ${bundledTotal > 0 ? `<div class="flex justify-between tabular-nums"><span>ชุดแต่งพ่วง (${(d.bundledAccessories || []).length} รายการ)</span><span>฿${fmtMoney(bundledTotal)}</span></div>` : ''}
                ${Number(d.discountAmount || 0) > 0 ? `<div class="flex justify-between tabular-nums text-rose-700"><span>หัก ส่วนลดพิเศษ</span><span>-฿${fmtMoney(d.discountAmount)}</span></div>` : ''}
                <div class="flex justify-between tabular-nums font-bold text-sm pt-1 border-t border-slate-200"><span>ยอดขายสุทธิ</span><span>฿${fmtMoney(netTotal)}</span></div>
                ${Number(d.tradeInValue || 0) > 0 ? `<div class="flex justify-between tabular-nums text-slate-600"><span>หัก รถตีเทิร์น</span><span>-฿${fmtMoney(d.tradeInValue)}</span></div>` : ''}
                ${d.saleType === 'FINANCE' ? `<div class="flex justify-between tabular-nums text-slate-600"><span>ยอดจัดไฟแนนซ์ (${escapeHtml(d.financeInfo?.financeCompanyId?.name || '-')})</span><span>฿${fmtMoney(d.financeInfo?.financeAmount)}</span></div>` : ''}
              </div>
              <div class="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-slate-500 uppercase">สถานะการชำระของลูกค้า</span>
                  ${statusBadge(d.settlementStatus)}
                </div>
                <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div class="h-full rounded-full ${remaining <= 0.01 ? 'bg-emerald-500' : 'bg-amber-500'}" style="width:${pct}%"></div>
                </div>
                <div class="flex justify-between tabular-nums">
                  <span>ต้องรับจากลูกค้า: <strong>฿${fmtMoney(requiredCustomerPay)}</strong></span>
                  <span class="${remaining <= 0.01 ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}">
                    ${remaining <= 0.01 ? 'ครบแล้ว' : `ขาดอีก ฿${fmtMoney(remaining)}`}
                  </span>
                </div>
                ${
                  cs
                    ? `<div class="pt-2 border-t border-slate-100 flex justify-between tabular-nums">
                         <span class="text-slate-500">ต้นทุนรวม ฿${fmtMoney(cs.totalCost)}</span>
                         <span class="font-bold ${cs.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">กำไรสุทธิ ฿${fmtMoney(cs.netProfit)}</span>
                       </div>`
                    : ''
                }
                <div class="pt-1 text-[11px] text-slate-500">
                  ใบกำกับภาษี: ${
                    existingInv
                      ? `<button type="button" id="dm-open-inv" class="text-emerald-700 font-bold hover:underline tabular-nums">${escapeHtml(existingInv.docNo)}</button>`
                      : '<span class="text-rose-600 font-semibold">ยังไม่ได้ออกใบกำกับภาษี</span>'
                  }
                </div>
              </div>
            </div>

            <div class="rounded-xl border border-slate-200 overflow-hidden">
              <div class="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">ประวัติการรับเงิน (${(d.payments || []).length} รายการ — รวมลูกค้าจ่าย ฿${fmtMoney(totalCustomerPaid)})</div>
              <div class="overflow-x-auto">
                <table class="data-table text-xs">
                  <thead><tr><th>วันที่</th><th>ประเภท</th><th>ช่องทาง</th><th>เลขอ้างอิง</th><th class="text-right">จำนวนเงิน</th><th>ตรวจโดย</th><th class="text-center">สลิป</th></tr></thead>
                  <tbody>
                    ${
                      (d.payments || []).length
                        ? d.payments
                            .map(
                              (p) => `
                      <tr>
                        <td class="tabular-nums whitespace-nowrap">${fmtDate(p.paidAt, true)}</td>
                        <td>${escapeHtml(PAYMENT_TYPE_LABELS[p.type] || p.type)}</td>
                        <td>${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
                        <td class="tabular-nums">${escapeHtml(p.referenceNo || '-')}</td>
                        <td class="text-right tabular-nums font-bold">฿${fmtMoney(p.amount)}</td>
                        <td>${escapeHtml(p.verifiedBy?.fullName || 'รอตรวจ')}</td>
                        <td class="text-center">
                          ${
                            p.slipFileId
                              ? `<a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#1D4ED8] font-semibold hover:bg-blue-100"><i data-lucide="image" class="w-3 h-3"></i> ดูสลิป</a>`
                              : '<span class="text-slate-300">-</span>'
                          }
                        </td>
                      </tr>
                    `
                            )
                            .join('')
                        : '<tr><td colspan="7" class="text-center py-5 text-slate-400">ยังไม่มีรายการรับเงิน</td></tr>'
                    }
                  </tbody>
                </table>
              </div>
            </div>

            ${
              showFull && d.status !== 'CANCELLED' && remaining > 0.01
                ? `<form id="dm-add-pay" class="p-3.5 rounded-xl border border-blue-200 bg-blue-50/40 space-y-2.5 text-xs">
                     <div class="font-bold text-[#1D4ED8]">+ บันทึกรับเงินลูกค้าเพิ่มเติม (คงขาด ฿${fmtMoney(remaining)})</div>
                     <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                       <select name="type" class="input-field text-xs">
                         <option value="${d.saleType === 'CASH' ? 'CASH' : 'DOWN'}">${d.saleType === 'CASH' ? 'ชำระเงินสดค่ารถ' : 'เงินดาวน์'}</option>
                         <option value="BOOKING">เงินจองรถ</option>
                       </select>
                       <input type="number" name="amount" value="${remaining}" min="0.01" step="0.01" required placeholder="จำนวนเงิน *" class="input-field text-xs tabular-nums" />
                       <select name="method" class="input-field text-xs">${renderMethodOptions('TRANSFER')}</select>
                       <input name="referenceNo" placeholder="เลขอ้างอิงสลิป" class="input-field text-xs" />
                     </div>
                     <div class="flex flex-wrap items-center justify-between gap-2">
                       <input type="file" id="dm-pay-slip" accept="image/*,application/pdf" class="input-field text-xs py-1 w-64 max-w-full" />
                       <button type="submit" id="dm-pay-btn" class="btn-primary btn-sm">บันทึกรับเงิน</button>
                     </div>
                   </form>`
                : ''
            }
          </div>
        `,
        footerHtml: `
          <button type="button" id="dm-print-stl" class="btn-secondary"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบที่ 3</button>
          ${
            showFull && !existingInv && d.status !== 'CANCELLED'
              ? `<button type="button" id="dm-issue-inv" class="btn-secondary text-[#1D4ED8] border-blue-300">ออกใบกำกับภาษี (VAT)</button>`
              : ''
          }
          ${
            showFull && d.status === 'ACTIVE' && d.settlementStatus !== 'PAYMENT_VERIFIED'
              ? `<button type="button" id="dm-verify" ${canVerify ? '' : 'disabled'} class="btn-emerald ${canVerify ? '' : 'opacity-45 cursor-not-allowed'}">ยืนยันรับเงินครบ</button>`
              : ''
          }
          <button type="button" data-close-modal class="btn-primary">ปิด</button>
        `,
        onMount(overlay, close) {
          overlay.querySelector('#dm-print-stl').onclick = () => openPrintWindow('SETTLEMENT', d._id);
          overlay.querySelector('#dm-open-inv')?.addEventListener('click', () => {
            close();
            openDocDetailModal(existingInv._id);
          });
          overlay.querySelector('#dm-issue-inv')?.addEventListener('click', () => {
            close();
            openDealInvoiceModal({ ...d, metrics: { netTotal } });
          });
          overlay.querySelector('#dm-verify')?.addEventListener('click', () => {
            handleVerifyDeal({ ...d, metrics: { totalCustomerPaid, requiredCustomerPay } }, close);
          });
          overlay.querySelector('#dm-add-pay')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = overlay.querySelector('#dm-pay-btn');
            const fd = new FormData(e.target);
            btn.disabled = true;
            try {
              let slipFileId = '';
              const slipInput = overlay.querySelector('#dm-pay-slip');
              if (slipInput?.files?.length) {
                const up = await api.upload(
                  slipInput.files,
                  'SALES',
                  d.docNo,
                  'สลิปหลักฐานชำระเงิน',
                  'สลิปหลักฐานชำระเงิน'
                );
                slipFileId = up.data?.[0]?.fileId || '';
              }
              await api.post(`/api/sales/${d._id}/payments`, {
                type: fd.get('type'),
                amount: Number(fd.get('amount')),
                method: fd.get('method'),
                referenceNo: fd.get('referenceNo'),
                slipFileId,
                verifyNow: true,
              });
              toast('บันทึกรับเงินเรียบร้อยแล้ว');
              close();
              await Promise.all([load(), refreshTopSummary()]);
              openDealVerifyModal(d._id, existingInv);
            } catch (err) {
              toast(err.message, 'error');
              btn.disabled = false;
            }
          });
        },
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openDealInvoiceModal(deal) {
    if (!deal) return;
    const cond = deal.vehicleId?.condition || 'NEW';
    const defaultVat = cond === 'USED' ? 'USED_MARGIN' : 'INCLUSIVE';
    const netTotal =
      deal.metrics?.netTotal ??
      round2(
        Number(deal.vehiclePrice || 0) +
          (deal.bundledAccessories || []).reduce((s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0), 0) -
          Number(deal.discountAmount || 0)
      );
    const costBasis = cond === 'USED' ? Number(deal.vehicleId?.costSummary?.purchaseCost || 0) : 0;

    openModal({
      title: `ออกใบกำกับภาษี — ${deal.docNo}`,
      subtitle: `${deal.customerId?.fullName || '-'} • ${deal.vehicleId?.brand || ''} ${deal.vehicleId?.modelSnapshot?.modelName || ''} (${DOC_TYPE_LABELS[cond] || cond})`,
      size: 'md',
      bodyHtml: `
        <form id="deal-inv-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">โหมดการคำนวณ VAT 7%</label>
              <select name="vatMode" id="di-vat-mode" class="input-field">
                <option value="INCLUSIVE" ${defaultVat === 'INCLUSIVE' ? 'selected' : ''}>รวม VAT 7% (รถมือ 1 / มาตรฐาน)</option>
                <option value="USED_MARGIN" ${defaultVat === 'USED_MARGIN' ? 'selected' : ''}>VAT รถมือ 2 (คิดจากส่วนต่างกำไร)</option>
                <option value="EXCLUSIVE">แยก VAT 7% เพิ่ม</option>
                <option value="NO_VAT">ไม่มี VAT (ใบเสร็จอย่างเดียว)</option>
              </select>
            </div>
            <div>
              <label class="form-label">วันที่ออกใบกำกับภาษี</label>
              <input type="date" name="issueDate" value="${getTodayTh()}" class="input-field" />
            </div>
          </div>
          <div>
            <label class="form-label">ช่องทางชำระเงิน</label>
            <select name="paymentMethod" class="input-field">${renderMethodOptions('TRANSFER')}</select>
          </div>
          <div id="di-preview" class="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1 tabular-nums"></div>
          <div>
            <label class="form-label">หมายเหตุเพิ่มเติม (ถ้ามี)</label>
            <input name="note" class="input-field" placeholder="เว้นว่างเพื่อใช้ข้อความอ้างอิงอัตโนมัติ" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="deal-inv-form" id="di-submit" class="btn-primary">ออกใบกำกับภาษี A4</button>
      `,
      onMount(overlay, close) {
        const vatSel = overlay.querySelector('#di-vat-mode');
        const preview = overlay.querySelector('#di-preview');
        const renderPreview = () => {
          const mode = vatSel.value;
          const v = calcVatLocal({ amount: netTotal, vatMode: mode, costBasis });
          preview.innerHTML = `
            <div class="flex justify-between"><span class="text-slate-600">ยอดขายสุทธิตามใบที่ 3</span><span>฿${fmtMoney(netTotal)}</span></div>
            ${
              mode === 'USED_MARGIN'
                ? `<div class="flex justify-between text-amber-800"><span>ต้นทุนรับซื้อ / ส่วนต่างกำไร</span><span>฿${fmtMoney(costBasis)} / <strong>฿${fmtMoney(v.margin)}</strong></span></div>`
                : ''
            }
            <div class="flex justify-between"><span class="text-slate-600">มูลค่าก่อนภาษี</span><span>฿${fmtMoney(v.subtotal)}</span></div>
            <div class="flex justify-between font-semibold text-[#1D4ED8]"><span>ภาษีมูลค่าเพิ่ม (VAT 7%)</span><span>฿${fmtMoney(v.vatAmount)}</span></div>
            <div class="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-blue-200"><span>ยอดรวมในใบกำกับ</span><span>฿${fmtMoney(v.grandTotal)}</span></div>
          `;
        };
        vatSel.onchange = renderPreview;
        renderPreview();

        overlay.querySelector('#deal-inv-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#di-submit');
          const fd = new FormData(e.target);
          btn.disabled = true;
          try {
            const r = await api.post('/api/accounting/from-deal', {
              salesDealId: deal._id,
              vatMode: fd.get('vatMode'),
              issueDate: fd.get('issueDate'),
              paymentMethod: fd.get('paymentMethod'),
              note: fd.get('note'),
            });
            toast(r.message);
            close();
            await Promise.all([load(), refreshTopSummary()]);
            openPrintWindow('TAX_INVOICE', r.data._id);
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  async function openSettleModal(id) {
    try {
      const res = await api.get(`/api/accounting/${id}`);
      const d = res.data;
      const rem = Math.max(0, round2(Number(d.grandTotal || 0) - Number(d.paidAmount || 0)));
      const verb = getSettleVerb(d.docType);
      const isAp = d.docType === 'AP_SUPPLIER';
      const isArFin = d.docType === 'AR_FINANCE';

      openModal({
        title: `บันทึก${verb} — ${d.docNo}`,
        subtitle: `${DOC_TYPE_LABELS[d.docType]} • ${d.partyName}`,
        size: 'md',
        bodyHtml: `
          <form id="settle-form" class="space-y-3 text-sm">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
              <div><div class="text-slate-500">ยอดรวม</div><div class="font-bold text-slate-900">฿${fmtMoney(d.grandTotal)}</div></div>
              <div><div class="text-slate-500">${verb}แล้ว</div><div class="font-bold text-emerald-700">฿${fmtMoney(d.paidAmount)}</div></div>
              <div><div class="text-slate-500">คงค้าง</div><div class="font-bold text-rose-600">฿${fmtMoney(rem)}</div></div>
            </div>
            <div>
              <label class="form-label flex items-center justify-between">
                <span>จำนวนเงินที่${verb} (บาท) *</span>
                <span class="space-x-2 text-[11px] font-semibold">
                  <button type="button" id="stl-half" class="text-[#1D4ED8] hover:underline">50%</button>
                  <button type="button" id="stl-full" class="text-emerald-700 hover:underline">เต็มจำนวน</button>
                </span>
              </label>
              <input type="number" name="amount" id="stl-amount" value="${rem}" max="${rem}" min="0.01" step="0.01" required class="input-field tabular-nums font-bold" />
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="form-label">ช่องทางชำระเงิน</label>
                <select name="method" class="input-field">${renderMethodOptions('TRANSFER')}</select>
              </div>
              <div>
                <label class="form-label">วันที่${verb}</label>
                <input type="date" name="paidAt" value="${getTodayTh()}" class="input-field" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label class="form-label">เลขอ้างอิงสลิป / เช็ค</label><input name="referenceNo" class="input-field" /></div>
              <div><label class="form-label">หมายเหตุ</label><input name="note" class="input-field" /></div>
            </div>
            ${
              isArFin && canUseLedger
                ? `<div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                     <label class="form-label text-emerald-800">ค่าคอม / ค่าจัดไฟแนนซ์ที่โอนมาพร้อมกัน (บาท — บัญชี 4201)</label>
                     <input type="number" name="commissionAmount" value="0" min="0" step="0.01" class="input-field tabular-nums bg-white" />
                     <div class="text-[11px] text-emerald-700">หากไฟแนนซ์โอนค่าคอมแยกงวด สามารถปล่อย 0 แล้วบันทึกภายหลังได้ที่แท็บผังบัญชี &amp; รายวัน</div>
                   </div>`
                : ''
            }
            ${
              isAp && canUseLedger
                ? `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                     <label class="form-label text-amber-800">ภาษีหัก ณ ที่จ่าย (WHT — บาท — บัญชี 2302)</label>
                     <input type="number" name="whtAmount" value="0" min="0" step="0.01" class="input-field tabular-nums bg-white" />
                     <div class="text-[11px] text-amber-700">ยอดจ่ายเงินสด/โอนจริงจะถูกหักออกด้วย WHT (หากไม่มีให้ปล่อย 0)</div>
                   </div>`
                : ''
            }
            <div>
              <label class="form-label">แนบสลิปหลักฐานชำระเงิน (ถ้ามี)</label>
              <input type="file" id="stl-slip" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
            </div>
            ${
              isAp
                ? `<div class="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5 text-xs">
                     <label class="flex items-center gap-2 font-semibold text-[#1D4ED8] cursor-pointer">
                       <input type="checkbox" name="createPaymentVoucher" id="stl-mk-pv" checked /> ออกใบสำคัญจ่าย (PV) อัตโนมัติพร้อมกัน
                     </label>
                     <label class="flex items-center gap-2 text-slate-600 cursor-pointer ml-5">
                       <input type="checkbox" id="stl-print-pv" checked /> เปิดหน้าพิมพ์ใบสำคัญจ่าย (PV) หลังบันทึก
                     </label>
                   </div>`
                : ''
            }
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="settle-form" id="stl-submit" class="btn-emerald">ยืนยัน${verb}</button>
        `,
        onMount(overlay, close) {
          const amtInp = overlay.querySelector('#stl-amount');
          overlay.querySelector('#stl-full').onclick = () => (amtInp.value = rem);
          overlay.querySelector('#stl-half').onclick = () => (amtInp.value = round2(rem / 2));
          const mkPvChk = overlay.querySelector('#stl-mk-pv');
          const printPvChk = overlay.querySelector('#stl-print-pv');
          if (mkPvChk && printPvChk) {
            mkPvChk.onchange = () => {
              printPvChk.disabled = !mkPvChk.checked;
              if (!mkPvChk.checked) printPvChk.checked = false;
            };
          }

          overlay.querySelector('#settle-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = overlay.querySelector('#stl-submit');
            const fd = new FormData(e.target);
            btn.disabled = true;
            btn.textContent = 'กำลังบันทึก...';
            try {
              let slipFileId = '';
              const slipInput = overlay.querySelector('#stl-slip');
              if (slipInput.files.length) {
                const up = await api.upload(
                  slipInput.files,
                  'ACCOUNTING',
                  d.docNo,
                  'สลิปหลักฐานชำระเงิน',
                  'สลิปหลักฐานชำระเงิน'
                );
                slipFileId = up.data?.[0]?.fileId || '';
              }
              const r = await api.post(`/api/accounting/${id}/settlement`, {
                amount: Number(fd.get('amount')),
                method: fd.get('method'),
                paidAt: fd.get('paidAt'),
                referenceNo: fd.get('referenceNo'),
                note: fd.get('note'),
                slipFileId,
                commissionAmount: Number(fd.get('commissionAmount') || 0),
                whtAmount: Number(fd.get('whtAmount') || 0),
                createPaymentVoucher: fd.get('createPaymentVoucher') === 'on',
              });
              toast(r.message);
              const createdPvId = r.data?.createdPv?._id;
              const printPv = overlay.querySelector('#stl-print-pv')?.checked;
              close();
              await Promise.all([load(), refreshTopSummary()]);
              if (createdPvId && printPv) {
                openPrintWindow('PAYMENT_VOUCHER', createdPvId);
              }
            } catch (err) {
              toast(err.message, 'error');
              btn.disabled = false;
              btn.textContent = `ยืนยัน${verb}`;
            }
          });
        },
      });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openVoidModal(id, docNo, docType = '') {
    const hint =
      docType === 'PAYMENT_VOUCHER'
        ? 'หากใบสำคัญจ่ายนี้ผูกกับเอกสารเจ้าหนี้ (AP) ระบบจะคืนยอดค้างจ่ายกลับไปที่ AP อัตโนมัติ'
        : docType === 'AP_SUPPLIER'
        ? 'หากมีใบสำคัญจ่าย (PV) ที่เชื่อมโยงอยู่ ต้องทำการ VOID ใบ PV ก่อน'
        : 'หากเป็นบิลที่ออกจากใบงานซ่อม ระบบจะเปิดใบงานกลับเป็น QC ผ่านเพื่อให้ออกบิลใหม่ได้';

    openModal({
      title: `ยกเลิกเอกสารทางการเงิน (VOID) — ${docNo}`,
      subtitle: isMgmt
        ? 'เอกสารจะไม่ถูกลบออกจากฐานข้อมูล แต่จะถูกประทับสถานะ VOID พร้อมบันทึก Audit Log'
        : 'คำขอยกเลิกเอกสารจะถูกส่งไปยังศูนย์อนุมัติฝ่ายบริหารเพื่อพิจารณา',
      size: 'sm',
      bodyHtml: `
        <form id="void-form" class="space-y-3 text-sm">
          <div class="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">${escapeHtml(hint)}</div>
          <div>
            <label class="form-label">เลือกเหตุผลด่วน</label>
            <div class="flex flex-wrap gap-1.5">
              ${QUICK_VOID_REASONS.map(
                (rs) =>
                  `<button type="button" data-vreason="${escapeHtml(rs)}" class="px-2 py-1 rounded-lg text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700">${escapeHtml(rs)}</button>`
              ).join('')}
            </div>
          </div>
          <div>
            <label class="form-label">เหตุผลการยกเลิกเอกสาร (VOID) *</label>
            <textarea name="reason" id="void-reason" rows="3" required class="input-field" placeholder="ระบุเหตุผลการยกเลิก..."></textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
        <button type="submit" form="void-form" id="void-submit" class="btn-rose">${isMgmt ? 'ยืนยัน VOID ทันที' : 'ส่งคำขออนุมัติ VOID'}</button>
      `,
      onMount(overlay, close) {
        const ta = overlay.querySelector('#void-reason');
        overlay.querySelectorAll('[data-vreason]').forEach((b) => {
          b.onclick = () => {
            ta.value = b.dataset.vreason;
            ta.focus();
          };
        });
        overlay.querySelector('#void-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#void-submit');
          btn.disabled = true;
          try {
            const r = await api.put(`/api/accounting/${id}/void`, { reason: ta.value });
            toast(r.message, 'warning');
            close();
            await Promise.all([load(), refreshTopSummary()]);
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  renderShell();
  await load();
}
