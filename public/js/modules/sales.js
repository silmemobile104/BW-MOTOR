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
  openBlankTransferPrintModal,
  confirmDialog,
  renderPagination,
  bindLiveSearch,
  renderInStockProductPicker,
  bindInStockProductPickers,
  renderSearchableSelect,
  bindSearchableSelect,
  refreshIcons,
} from '../utils/ui.js';
import {
  readThaiIdCard,
  openCustomerFormModal,
  formatThaiId,
  formatThaiBeDate,
  calcAgeFromIso,
  isCardExpired,
  getSmartCardAgentUrl,
  REFERRAL_SOURCES,
} from '../utils/smartcard.js';
import { renderVehicleLink } from '../components/tableKit.js';
import { renderEmptyState } from '../components/uiKit.js';

const FINANCE_TERMS = [12, 24, 36, 48, 60];
const REFERRAL_DETAIL_SOURCES = new Set(['พนักงานแนะนำ', 'คนรู้จักแนะนำ', 'อื่นๆ']);
const QUICK_FREEBIES = [
  'หมวกกันน็อกเต็มใบ',
  'กรอบป้ายทะเบียน',
  'เสื้อแจ็คเก็ต',
  'พวงกุญแจ',
  'ค่าจดทะเบียน / พ.ร.บ.',
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function calcFinanceLocal({
  vehiclePrice = 0,
  accTotal = 0,
  discount = 0,
  downPayment = 0,
  tradeIn = 0,
  flatRate = 0,
  termMonths = 36,
  fee = 0,
}) {
  const grossPrice = Math.max(0, Number(vehiclePrice || 0) + Number(accTotal || 0));
  const netPrice = Math.max(0, grossPrice - Math.max(0, Number(discount || 0)));
  const down = Math.max(0, Number(downPayment || 0));
  const trade = Math.max(0, Number(tradeIn || 0));
  const totalDownCredit = round2(down + trade);
  const financeAmount = Math.max(0, round2(netPrice - totalDownCredit));
  const terms = Math.max(1, Number(termMonths) || 36);
  const rate = Math.max(0, Number(flatRate || 0));
  const feeAmt = Math.max(0, Number(fee || 0));
  const totalInterest = round2(financeAmount * (rate / 100) * terms);
  const totalPayable = round2(financeAmount + totalInterest);
  const monthlyPayment = financeAmount > 0 ? Math.ceil(totalPayable / terms) : 0;

  return {
    grossPrice: round2(grossPrice),
    netPrice: round2(netPrice),
    downPayment: round2(down),
    tradeIn: round2(trade),
    totalDownCredit,
    financeAmount,
    termMonths: terms,
    flatRate: rate,
    fee: round2(feeAmt),
    totalInterest,
    totalPayable,
    monthlyPayment,
  };
}

function lookupFinanceRate(financeCompany, condition = 'NEW', termMonths = 36) {
  if (!financeCompany || !Array.isArray(financeCompany.rateTables)) return null;
  return (
    financeCompany.rateTables.find(
      (r) => r.condition === condition && Number(r.termMonths) === Number(termMonths)
    ) || null
  );
}

function getCompanyTerms(financeCompany, condition = 'NEW') {
  const list = (financeCompany?.rateTables || [])
    .filter((r) => r.condition === condition && Number.isInteger(Number(r.termMonths)) && Number(r.termMonths) > 0)
    .map((r) => Number(r.termMonths));
  const unique = Array.from(new Set(list)).sort((a, b) => a - b);
  return unique.length ? unique : FINANCE_TERMS;
}

function getAllAvailableTerms(companies = [], condition = 'NEW', extraTerm = null) {
  const set = new Set();
  for (const fc of companies) {
    for (const r of fc?.rateTables || []) {
      if (r.condition === condition && Number(r.termMonths) > 0) {
        set.add(Number(r.termMonths));
      }
    }
  }
  if (extraTerm && Number(extraTerm) > 0) set.add(Number(extraTerm));
  const unique = Array.from(set).sort((a, b) => a - b);
  return unique.length ? unique : FINANCE_TERMS;
}

async function copyShareText(text, successMsg = 'คัดลอกตารางผ่อนเรียบร้อย — นำไปวางส่ง LINE ลูกค้าได้ทันที') {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(successMsg);
  } catch {
    toast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกด้วยตนเอง', 'warning');
  }
}

export async function renderSales(container, { user, allowedMenus = [], canSeeCosts, routeParams = {} }) {
  let state = {
    search: routeParams.search || '',
    saleType: '',
    financeStatus: '',
    settlementStatus: '',
    page: 1,
    limit: 30,
  };
  let activeKpi = 'ALL'; // 'ALL' | 'FIN_PENDING' | 'STL_PENDING' | 'VERIFIED'

  const canCreate =
    ['MANAGEMENT', 'SALES'].includes(user.role) ||
    (allowedMenus.includes('sales') && user.role !== 'ACCOUNTING');
  const canVerifyAcc =
    ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('accounting');

  const [customersRes, financeRes, modelsRes] = await Promise.all([
    api.get('/api/customers', { limit: 200 }),
    api.get('/api/finance-companies'),
    api.get('/api/bike-models').catch(() => ({ data: [] })),
  ]);

  let customers = customersRes.data || [];
  const financeCompanies = (financeRes.data || []).filter((f) => f.isActive !== false);
  const bikeModels = modelsRes.data || [];
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- KPI Filter Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button type="button" data-skpi="FIN_PENDING" class="card p-4 text-left hover:border-amber-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-amber-700">รอผลไฟแนนซ์</span>
            <i data-lucide="clock" class="w-4 h-4 text-amber-500"></i>
          </div>
          <div id="sal-kpi-fin" class="font-display text-2xl font-bold text-amber-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-skpi="STL_PENDING" class="card p-4 text-left hover:border-blue-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-[#1D4ED8]">รอบัญชียืนยัน (ใบที่ 3)</span>
            <i data-lucide="wallet" class="w-4 h-4 text-[#1D4ED8]"></i>
          </div>
          <div id="sal-kpi-stl" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-skpi="VERIFIED" class="card p-4 text-left hover:border-emerald-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-emerald-700">ยืนยันรับเงินแล้ว (รอปล่อยรถ)</span>
            <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
          </div>
          <div id="sal-kpi-ver" class="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-skpi="ALL" class="card p-4 text-left hover:border-slate-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-600">ใบขายทั้งหมด</span>
            <i data-lucide="file-spreadsheet" class="w-4 h-4 text-slate-400"></i>
          </div>
          <div id="sal-kpi-total" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
      </div>

      <!-- Instant Filter Bar (No Search Button) -->
      <div class="card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input id="sal-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่ใบขาย, ชื่อ/เบอร์ลูกค้า, VIN, ทะเบียน..." class="input-field w-72 max-w-full" />
          <select id="sal-type" class="input-field w-36">
            <option value="">เงินสด &amp; ผ่อน</option>
            <option value="CASH">เงินสด</option>
            <option value="FINANCE">ผ่อนไฟแนนซ์</option>
          </select>
          <select id="sal-fin" class="input-field w-40">
            <option value="">ทุกสถานะไฟแนนซ์</option>
            <option value="SUBMITTED">ยื่นไฟแนนซ์แล้ว</option>
            <option value="APPROVED">อนุมัติแล้ว</option>
            <option value="REJECTED">ไม่อนุมัติ</option>
          </select>
          <select id="sal-stl" class="input-field w-44">
            <option value="">ทุกสถานะบัญชี (ใบที่ 3)</option>
            <option value="PENDING">รอบัญชียืนยันรับเงิน</option>
            <option value="PAYMENT_VERIFIED">ยืนยันรับเงินครบแล้ว</option>
          </select>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="btn-fin-sim" class="btn-secondary">
            <i data-lucide="calculator" class="w-4 h-4"></i> คำนวณตารางผ่อน
          </button>
          ${
            canCreate
              ? `<button type="button" id="btn-new-deal" class="btn-primary">
                  <i data-lucide="plus" class="w-4 h-4"></i> เปิดใบจอง / ใบขาย (ใบที่ 3)
                </button>`
              : ''
          }
        </div>
      </div>

      <div id="sal-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#sal-results');

  function syncActiveKpi() {
    container.querySelectorAll('[data-skpi]').forEach((btn) => {
      const active = btn.dataset.skpi === activeKpi;
      btn.classList.toggle('ring-2', active);
      btn.classList.toggle('ring-[#1D4ED8]', active);
      btn.classList.toggle('bg-blue-50/30', active);
    });
  }

  async function load() {
    const seq = ++reqSeq;
    syncActiveKpi();
    const res = await api.get('/api/sales', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];
    const sum = res.summary || {};

    container.querySelector('#sal-kpi-fin').textContent = fmtInt(sum.financePending || 0);
    container.querySelector('#sal-kpi-stl').textContent = fmtInt(sum.settlementPending || 0);
    container.querySelector('#sal-kpi-ver').textContent = fmtInt(sum.verifiedReady || 0);
    container.querySelector('#sal-kpi-total').textContent = fmtInt(sum.total || 0);

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่ใบขาย (ใบที่ 3)</th>
              <th>ลูกค้า / รถ</th>
              <th>ประเภท / ไฟแนนซ์</th>
              <th class="text-right">ยอดขาย / ค่างวด</th>
              <th>ไฟแนนซ์ / บัญชี (ใบที่ 3)</th>
              ${canSeeCosts ? '<th class="text-right">กำไรสุทธิ</th>' : ''}
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((d) => {
                      const accSum = (d.bundledAccessories || []).reduce(
                        (s, a) => s + a.qty * a.unitPrice,
                        0
                      );
                      return `
              <tr class="${d.status === 'CANCELLED' ? 'opacity-60 bg-slate-50/70' : ''}">
                <td class="whitespace-nowrap">
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(d.docNo)}</div>
                  <div class="text-[11px] text-slate-400">${fmtDate(d.createdAt)}</div>
                </td>
                <td>
                  <div class="font-semibold text-slate-900">${escapeHtml(d.customerId?.fullName)}</div>
                  ${d.vehicleId ? renderVehicleLink(d.vehicleId, { showCondition: false }) : ''}
                  ${d.discountAmount > 0 ? `<div class="text-[11px] text-rose-600 mt-0.5">ลด ฿${fmtMoney(d.discountAmount)} (${escapeHtml(statusLabel(d.discountApprovalStatus))})</div>` : ''}
                </td>
                <td class="text-xs">
                  <div class="font-semibold text-slate-800">${DOC_TYPE_LABELS[d.saleType]}</div>
                  <div class="text-slate-500">${escapeHtml(d.financeInfo?.financeCompanyId?.name || '-')}</div>
                </td>
                <td class="text-right tabular-nums text-xs whitespace-nowrap">
                  ${
                    d.saleType === 'FINANCE'
                      ? `<div class="font-semibold text-slate-900">จัด ฿${fmtMoney(d.financeInfo?.financeAmount)}</div><div class="text-slate-500">฿${fmtInt(d.financeInfo?.monthlyPayment)} × ${d.financeInfo?.termMonths} งวด</div>`
                      : `<div class="font-semibold text-slate-900">฿${fmtMoney(d.vehiclePrice + accSum - d.discountAmount)}</div><div class="text-slate-400">ชำระสด</div>`
                  }
                  ${accSum > 0 ? `<div class="text-[11px] text-[#1D4ED8]">+ชุดแต่ง ฿${fmtMoney(accSum)} (${d.bundledAccessories.length})</div>` : ''}
                </td>
                <td>
                  <div class="flex flex-wrap items-center gap-1">
                    ${d.saleType === 'CASH' ? '' : statusBadge(d.financeInfo?.financeStatus)}
                    ${statusBadge(d.settlementStatus)}
                  </div>
                </td>
                ${
                  canSeeCosts
                    ? `<td class="text-right tabular-nums font-bold whitespace-nowrap ${(d.costingSnapshot?.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(d.costingSnapshot?.netProfit)}</td>`
                    : ''
                }
                <td class="text-right whitespace-nowrap space-x-1">
                  <button type="button" data-open-deal="${d._id}" class="btn-primary btn-sm">จัดการดีล</button>
                  <button type="button" data-print-deal="${d._id}" class="btn-secondary btn-sm" title="พิมพ์ใบที่ 3 (A4)"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                </td>
              </tr>
            `;
                    })
                    .join('')
                : `<tr><td colspan="${canSeeCosts ? 7 : 6}" class="p-0">${renderEmptyState({ icon: 'badge-dollar-sign', title: 'ไม่พบรายการขายตามเงื่อนไข', compact: true })}</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
    `;

    resultsBox.querySelectorAll('[data-open-deal]').forEach((b) => {
      b.onclick = () => openDealDetailModal(b.dataset.openDeal);
    });
    resultsBox.querySelectorAll('[data-print-deal]').forEach((b) => {
      b.onclick = () => openPrintWindow('SETTLEMENT', b.dataset.printDeal);
    });
    resultsBox.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        state.page = Number(b.dataset.page);
        load();
      };
    });
    refreshIcons();
  }

  container.querySelectorAll('[data-skpi]').forEach((btn) => {
    btn.onclick = () => {
      activeKpi = btn.dataset.skpi;
      state.page = 1;
      if (activeKpi === 'FIN_PENDING') {
        state.saleType = 'FINANCE';
        state.financeStatus = 'SUBMITTED';
        state.settlementStatus = '';
      } else if (activeKpi === 'STL_PENDING') {
        state.saleType = '';
        state.financeStatus = '';
        state.settlementStatus = 'PENDING';
      } else if (activeKpi === 'VERIFIED') {
        state.saleType = '';
        state.financeStatus = '';
        state.settlementStatus = 'PAYMENT_VERIFIED';
      } else {
        state.saleType = '';
        state.financeStatus = '';
        state.settlementStatus = '';
      }
      container.querySelector('#sal-type').value = state.saleType;
      container.querySelector('#sal-fin').value = state.financeStatus;
      container.querySelector('#sal-stl').value = state.settlementStatus;
      load();
    };
  });

  bindLiveSearch(container.querySelector('#sal-search'), (val) => {
    state.search = val;
    state.page = 1;
    load();
  });
  container.querySelector('#sal-type').addEventListener('change', (e) => {
    state.saleType = e.target.value;
    activeKpi = 'ALL';
    state.page = 1;
    load();
  });
  container.querySelector('#sal-fin').addEventListener('change', (e) => {
    state.financeStatus = e.target.value;
    activeKpi = 'ALL';
    state.page = 1;
    load();
  });
  container.querySelector('#sal-stl').addEventListener('change', (e) => {
    state.settlementStatus = e.target.value;
    activeKpi = 'ALL';
    state.page = 1;
    load();
  });
  container.querySelector('#btn-fin-sim')?.addEventListener('click', () => openFinanceCalculatorModal());
  container.querySelector('#btn-new-deal')?.addEventListener('click', () => openNewDealModal());

  /**
   * เครื่องคำนวณตารางผ่อนไฟแนนซ์ (จำลองราคาหน้าร้าน — เปิดใช้ได้ตลอดแม้ยังไม่มีรถในสต็อก)
   * รองรับเทียบทุกงวด (12-60 งวด) และเทียบทุกบริษัทไฟแนนซ์ + คัดลอกส่ง LINE ลูกค้า + นำไปเปิดใบจองจริง
   */
  function openFinanceCalculatorModal() {
    let simCondition = 'NEW';
    let simMode = 'BY_COMPANY'; // 'BY_COMPANY' | 'COMPARE_ALL'
    let simCompanyId = financeCompanies[0]?._id || '';
    let simTerm = 36;
    let simModelLabel = '';

    const modelOptions = bikeModels.map((m) => ({
      value: m._id,
      label: `${m.brand} ${m.modelName}${m.subModel ? ` — ${m.subModel}` : ''}`,
      sublabel: `${m.cc ? `${m.cc} cc` : ''} ${m.modelCode ? `• ${m.modelCode}` : ''}`.trim(),
      badge: `฿${fmtInt(m.standardPrice || 0)}`,
      searchText: `${m.brand} ${m.modelName} ${m.subModel || ''} ${m.modelCode || ''}`,
      raw: m,
    }));

    const finCoOptions = financeCompanies.map((f) => ({
      value: f._id,
      label: f.name,
      sublabel: f.contactInfo || '',
      searchText: `${f.name} ${f.contactInfo || ''}`,
      raw: f,
    }));

    const { overlay, close } = openModal({
      title: 'เครื่องคำนวณตารางผ่อนไฟแนนซ์ (BW MOTOR)',
      subtitle: 'เปรียบเทียบค่างวดครบ 12–60 งวด หรือเทียบทุกบริษัทไฟแนนซ์ พร้อมคัดลอกส่ง LINE ให้ลูกค้าได้ทันที',
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <!-- Model & Price Row -->
          <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div class="md:col-span-2">
                <label class="form-label text-xs">ค้นหารุ่นรถจากฐานข้อมูล (เพื่อดึงราคากลาง หรือพิมพ์ราคารถเองด้านขวา)</label>
                ${renderSearchableSelect({
                  id: 'sim-model-ss',
                  value: '',
                  label: '',
                  placeholder: 'พิมพ์ค้นหารุ่นรถ เช่น PCX 160, Wave 125i, NMAX...',
                  inputClass: 'bg-white text-xs',
                })}
              </div>
              <div>
                <label class="form-label text-xs">สภาพรถ</label>
                <div class="grid grid-cols-2 gap-1.5">
                  <button type="button" data-sim-cond="NEW" class="px-2.5 py-2 rounded-lg border text-xs font-semibold transition">รถมือ 1</button>
                  <button type="button" data-sim-cond="USED" class="px-2.5 py-2 rounded-lg border text-xs font-semibold transition">รถมือ 2</button>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label class="form-label text-xs">ราคารถ (บาท) *</label>
                <input type="number" id="sim-price" min="0" value="" placeholder="เช่น 95000" class="input-field bg-white text-xs tabular-nums font-bold" />
              </div>
              <div>
                <label class="form-label text-xs">บวกชุดแต่งพ่วง (บาท)</label>
                <input type="number" id="sim-acc" min="0" value="" placeholder="0" class="input-field bg-white text-xs tabular-nums" />
              </div>
              <div>
                <label class="form-label text-xs">หักส่วนลด (บาท)</label>
                <input type="number" id="sim-disc" min="0" value="" placeholder="0" class="input-field bg-white text-xs tabular-nums" />
              </div>
              <div>
                <label class="form-label text-xs">เงินดาวน์ (บาท)</label>
                <input type="number" id="sim-down" min="0" value="" placeholder="0" class="input-field bg-white text-xs tabular-nums font-semibold text-[#1D4ED8]" />
              </div>
              <div>
                <label class="form-label text-xs">รถตีเทิร์น (บาท)</label>
                <input type="number" id="sim-trade" min="0" value="" placeholder="0" class="input-field bg-white text-xs tabular-nums" />
              </div>
            </div>
          </div>

          <!-- View Mode & Company Selector -->
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div class="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
              <button type="button" data-sim-mode="BY_COMPANY" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition">เทียบทุกงวด (12–60 งวด)</button>
              <button type="button" data-sim-mode="COMPARE_ALL" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition">เทียบทุกบริษัทไฟแนนซ์</button>
            </div>
            <div id="sim-co-wrap" class="w-72 max-w-full">
              <label class="text-[11px] font-semibold text-slate-600 block mb-1">บริษัทไฟแนนซ์</label>
              ${renderSearchableSelect({
                id: 'sim-finco-ss',
                value: simCompanyId,
                label: financeCompanies[0]?.name || '',
                placeholder: 'ค้นหาบริษัทไฟแนนซ์...',
                inputClass: 'bg-white text-xs',
              })}
            </div>
            <div id="sim-term-wrap" class="hidden">
              <label class="text-[11px] font-semibold text-slate-600 block mb-1">เลือกงวดที่ต้องการเทียบ</label>
              <div id="sim-term-pills" class="flex flex-wrap gap-1"></div>
            </div>
          </div>

          <!-- Comparison Table -->
          <div id="sim-table-box" class="border border-slate-200 rounded-xl overflow-hidden bg-white"></div>

          <!-- Live Summary Banner -->
          <div id="sim-summary-bar" class="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#0F172A] text-white text-xs tabular-nums"></div>
        </div>
      `,
      footerHtml: `
        <button type="button" id="sim-copy-line" class="btn-secondary mr-auto">
          <i data-lucide="copy" class="w-4 h-4"></i> คัดลอกตารางผ่อนส่ง LINE
        </button>
        ${
          canCreate
            ? `<button type="button" id="sim-go-booking" class="btn-emerald">
                <i data-lucide="arrow-right" class="w-4 h-4"></i> นำตัวเลขนี้ไปเปิดใบจองจริง
              </button>`
            : ''
        }
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
    });

    const priceInp = overlay.querySelector('#sim-price');
    const accInp = overlay.querySelector('#sim-acc');
    const discInp = overlay.querySelector('#sim-disc');
    const downInp = overlay.querySelector('#sim-down');
    const tradeInp = overlay.querySelector('#sim-trade');
    const tableBox = overlay.querySelector('#sim-table-box');
    const sumBar = overlay.querySelector('#sim-summary-bar');

    bindSearchableSelect(overlay.querySelector('#sim-model-ss'), {
      options: modelOptions,
      value: '',
      emptyText: 'ไม่พบรุ่นรถที่ค้นหา',
      onSelect: (_val, opt) => {
        if (opt?.raw) {
          simModelLabel = `${opt.raw.brand} ${opt.raw.modelName}${opt.raw.subModel ? ' ' + opt.raw.subModel : ''}`;
          priceInp.value = String(opt.raw.standardPrice || '');
          renderSim();
        } else {
          simModelLabel = '';
        }
      },
    });

    bindSearchableSelect(overlay.querySelector('#sim-finco-ss'), {
      options: finCoOptions,
      value: simCompanyId,
      emptyText: 'ไม่พบบริษัทไฟแนนซ์',
      onSelect: (val) => {
        simCompanyId = val;
        renderSim();
      },
    });

    function getSimNumbers() {
      return {
        vehiclePrice: Number(priceInp.value || 0),
        accTotal: Number(accInp.value || 0),
        discount: Number(discInp.value || 0),
        downPayment: Number(downInp.value || 0),
        tradeIn: Number(tradeInp.value || 0),
      };
    }

    function renderSim() {
      overlay.querySelectorAll('[data-sim-cond]').forEach((b) => {
        const active = b.dataset.simCond === simCondition;
        b.className = `px-2.5 py-2 rounded-lg border text-xs font-semibold transition ${
          active
            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
        }`;
      });
      overlay.querySelectorAll('[data-sim-mode]').forEach((b) => {
        const active = b.dataset.simMode === simMode;
        b.className = `px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
          active ? 'bg-[#1D4ED8] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'
        }`;
      });
      overlay.querySelector('#sim-co-wrap').classList.toggle('hidden', simMode !== 'BY_COMPANY');
      overlay.querySelector('#sim-term-wrap').classList.toggle('hidden', simMode !== 'COMPARE_ALL');

      const nums = getSimNumbers();
      const fc = financeCompanies.find((f) => f._id === simCompanyId) || financeCompanies[0] || null;
      const companyTerms = getCompanyTerms(fc, simCondition);
      const allTerms = getAllAvailableTerms(financeCompanies, simCondition);
      const activeTerms = simMode === 'BY_COMPANY' ? companyTerms : allTerms;
      if (!activeTerms.includes(simTerm)) {
        simTerm = activeTerms[0] || 36;
      }

      const simTermPillsBox = overlay.querySelector('#sim-term-pills');
      if (simTermPillsBox) {
        simTermPillsBox.innerHTML = allTerms
          .map((t) => {
            const active = t === simTerm;
            return `<button type="button" data-sim-term="${t}" class="px-2.5 py-1.5 rounded-lg border text-xs font-semibold tabular-nums transition ${
              active
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
            }">${t} งวด</button>`;
          })
          .join('');
        simTermPillsBox.querySelectorAll('[data-sim-term]').forEach((b) => {
          b.onclick = () => {
            simTerm = Number(b.dataset.simTerm);
            renderSim();
          };
        });
      }

      const activeRateObj = lookupFinanceRate(fc, simCondition, simTerm) || { flatRateMonthly: 1.5, fee: 0 };
      const activeCalc = calcFinanceLocal({
        ...nums,
        flatRate: activeRateObj.flatRateMonthly,
        termMonths: simTerm,
        fee: activeRateObj.fee,
      });

      sumBar.innerHTML = `
        <div>
          <span class="text-slate-400 block">ราคารถ + ชุดแต่งสุทธิ</span>
          <strong class="text-base">฿${fmtMoney(activeCalc.netPrice)}</strong>
        </div>
        <div>
          <span class="text-slate-400 block">ยอดจัดไฟแนนซ์ (หักดาวน์+ตีเทิร์น)</span>
          <strong class="text-base text-sky-300">฿${fmtMoney(activeCalc.financeAmount)}</strong>
        </div>
        <div>
          <span class="text-slate-400 block">วันออกรถ (ดาวน์ + ค่าธรรมเนียม)</span>
          <strong class="text-base text-amber-300">฿${fmtMoney(activeCalc.downPayment + activeCalc.fee)}</strong>
        </div>
        <div class="text-right">
          <span class="text-slate-300 block">ค่างวด (${simTerm} งวด • ${activeCalc.flatRate}%/ด.)</span>
          <strong class="text-lg font-display text-emerald-400">฿${fmtInt(activeCalc.monthlyPayment)} / เดือน</strong>
        </div>
      `;

      if (nums.vehiclePrice <= 0 && nums.accTotal <= 0) {
        tableBox.innerHTML = `<div class="py-8 text-center text-xs text-slate-400">กรุณาเลือกรุ่นรถหรือกรอก <strong>ราคารถ (บาท)</strong> เพื่อแสดงตารางคำนวณค่างวดทันที</div>`;
        return;
      }

      if (simMode === 'BY_COMPANY') {
        if (!fc) {
          tableBox.innerHTML = `<div class="py-8 text-center text-xs text-slate-400">ยังไม่มีข้อมูลบริษัทไฟแนนซ์ในระบบ</div>`;
          return;
        }
        tableBox.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>จำนวนงวด</th>
                <th class="text-right">ดอกเบี้ย %/เดือน</th>
                <th class="text-right">ค่าธรรมเนียม</th>
                <th class="text-right">ยอดจัด</th>
                <th class="text-right">ดอกเบี้ยรวม</th>
                <th class="text-right">ค่างวด / เดือน</th>
              </tr>
            </thead>
            <tbody>
              ${companyTerms.map((t) => {
                const rt = lookupFinanceRate(fc, simCondition, t);
                const c = calcFinanceLocal({
                  ...nums,
                  flatRate: rt ? rt.flatRateMonthly : 1.5,
                  termMonths: t,
                  fee: rt ? rt.fee : 0,
                });
                const isSel = t === simTerm;
                return `
                  <tr data-pick-sim-term="${t}" class="cursor-pointer transition ${
                    isSel ? 'bg-blue-50 font-semibold' : 'hover:bg-slate-50'
                  }">
                    <td class="whitespace-nowrap">
                      <span class="inline-flex items-center gap-1.5">
                        <span class="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] ${
                          isSel ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white' : 'border-slate-300'
                        }">${isSel ? '✓' : ''}</span>
                        <span class="font-bold text-slate-900">${t} งวด</span>
                      </span>
                    </td>
                    <td class="text-right tabular-nums">${c.flatRate.toFixed(2)}%${rt ? '' : ' <span class="text-[10px] text-slate-400">(ค่ากลาง)</span>'}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(c.fee)}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(c.financeAmount)}</td>
                    <td class="text-right tabular-nums text-slate-600">฿${fmtMoney(c.totalInterest)}</td>
                    <td class="text-right tabular-nums text-base font-bold text-[#1D4ED8]">฿${fmtInt(c.monthlyPayment)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        `;
        tableBox.querySelectorAll('[data-pick-sim-term]').forEach((row) => {
          row.onclick = () => {
            simTerm = Number(row.dataset.pickSimTerm);
            renderSim();
          };
        });
      } else {
        const rows = financeCompanies
          .map((f) => {
            const rt = lookupFinanceRate(f, simCondition, simTerm);
            const c = calcFinanceLocal({
              ...nums,
              flatRate: rt ? rt.flatRateMonthly : 1.5,
              termMonths: simTerm,
              fee: rt ? rt.fee : 0,
            });
            return { f, rt, c };
          })
          .sort((a, b) => a.c.monthlyPayment - b.c.monthlyPayment);

        tableBox.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                <th>บริษัทไฟแนนซ์ (เรียงค่างวดต่ำ → สูง • ${simTerm} งวด)</th>
                <th class="text-right">ดอกเบี้ย %/เดือน</th>
                <th class="text-right">ค่าธรรมเนียม</th>
                <th class="text-right">ยอดจัด</th>
                <th class="text-right">ค่างวด / เดือน</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(({ f, rt, c }) => {
                  const isSel = f._id === simCompanyId;
                  return `
                  <tr data-pick-sim-co="${f._id}" class="cursor-pointer transition ${
                    isSel ? 'bg-blue-50 font-semibold' : 'hover:bg-slate-50'
                  }">
                    <td class="font-semibold text-slate-900">
                      ${isSel ? '<span class="text-[#1D4ED8] mr-1">✓</span>' : ''}${escapeHtml(f.name)}
                    </td>
                    <td class="text-right tabular-nums">${c.flatRate.toFixed(2)}%${rt ? '' : ' <span class="text-[10px] text-slate-400">(ค่ากลาง)</span>'}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(c.fee)}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(c.financeAmount)}</td>
                    <td class="text-right tabular-nums text-base font-bold text-[#1D4ED8]">฿${fmtInt(c.monthlyPayment)}</td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
        `;
        tableBox.querySelectorAll('[data-pick-sim-co]').forEach((row) => {
          row.onclick = () => {
            simCompanyId = row.dataset.pickSimCo;
            renderSim();
          };
        });
      }
    }

    overlay.querySelectorAll('[data-sim-cond]').forEach((b) => {
      b.onclick = () => {
        simCondition = b.dataset.simCond;
        renderSim();
      };
    });
    overlay.querySelectorAll('[data-sim-mode]').forEach((b) => {
      b.onclick = () => {
        simMode = b.dataset.simMode;
        renderSim();
      };
    });
    overlay.querySelectorAll('[data-sim-term]').forEach((b) => {
      b.onclick = () => {
        simTerm = Number(b.dataset.simTerm);
        renderSim();
      };
    });
    [priceInp, accInp, discInp, downInp, tradeInp].forEach((inp) => inp.addEventListener('input', renderSim));

    overlay.querySelector('#sim-copy-line')?.addEventListener('click', () => {
      const nums = getSimNumbers();
      if (nums.vehiclePrice <= 0) {
        toast('กรุณากรอกราคารถก่อนคัดลอกตารางผ่อน', 'warning');
        return;
      }
      const fc = financeCompanies.find((f) => f._id === simCompanyId) || financeCompanies[0];
      const lines = [
        `🏍️ ตารางประมาณการผ่อนชำระ — BW MOTOR`,
        simModelLabel ? `รุ่นรถ: ${simModelLabel} (${simCondition === 'NEW' ? 'มือ 1' : 'มือ 2'})` : `สภาพรถ: ${simCondition === 'NEW' ? 'มือ 1' : 'มือ 2'}`,
        `ราคารถ: ฿${fmtInt(nums.vehiclePrice)}${nums.accTotal > 0 ? ` + ชุดแต่ง ฿${fmtInt(nums.accTotal)}` : ''}${nums.discount > 0 ? ` − ส่วนลด ฿${fmtInt(nums.discount)}` : ''}`,
        `เงินดาวน์: ฿${fmtInt(nums.downPayment)}${nums.tradeIn > 0 ? ` + ตีเทิร์น ฿${fmtInt(nums.tradeIn)}` : ''}`,
        `ไฟแนนซ์: ${fc?.name || '-'}`,
        `--------------------`,
        ...getCompanyTerms(fc, simCondition).map((t) => {
          const rt = lookupFinanceRate(fc, simCondition, t);
          const c = calcFinanceLocal({
            ...nums,
            flatRate: rt ? rt.flatRateMonthly : 1.5,
            termMonths: t,
            fee: rt ? rt.fee : 0,
          });
          return `• ${t} งวด: ฿${fmtInt(c.monthlyPayment)} / เดือน (ดอกเบี้ย ${c.flatRate.toFixed(2)}%/ด.)`;
        }),
        `--------------------`,
        `*ค่างวดเป็นการประมาณการ ขึ้นอยู่กับการพิจารณาของบริษัทไฟแนนซ์`,
      ];
      copyShareText(lines.join('\n'));
    });

    overlay.querySelector('#sim-go-booking')?.addEventListener('click', () => {
      const nums = getSimNumbers();
      close();
      openNewDealModal({
        saleType: 'FINANCE',
        financeCompanyId: simCompanyId,
        downPayment: nums.downPayment > 0 ? nums.downPayment : '',
        discountAmount: nums.discount > 0 ? nums.discount : '',
        tradeInValue: nums.tradeIn > 0 ? nums.tradeIn : '',
        termMonths: simTerm,
      });
    });

    renderSim();
    refreshIcons();
  }

  /**
   * POP-UP เปิดใบจอง / ใบขาย (ใบที่ 3) — 4 ขั้นตอนชัดเจน, ทุก DropBox ค้นหาได้, ค่าเริ่มต้นว่าง,
   * อ่านบัตรประชาชนตรงหน้าฟอร์ม, พ่วงชุดแต่ง 1 คลิก, ตารางผ่อนเทียบครบ 12-60 งวด, แนบสลิปเงินจองได้ทันที!
   */
  async function openNewDealModal(prefill = null) {
    const [readyVehRes, freshCustRes, freshTradeRes] = await Promise.all([
      api.get('/api/vehicles', { status: 'READY_FOR_SALE', limit: 200 }),
      api.get('/api/customers', { limit: 200 }),
      api.get('/api/purchases', { docType: 'USED_APPRAISAL', limit: 100 }).catch(() => ({ data: [] })),
    ]);

    customers = freshCustRes.data || [];
    const readyVehicles = readyVehRes.data || [];
    const tradeInAppraisals = (freshTradeRes.data || []).filter(
      (a) => a.isTradeIn || a.approvalStatus === 'APPROVED'
    );

    if (!readyVehicles.length) {
      toast('ขณะนี้ไม่มีรถสถานะ "พร้อมขาย (READY_FOR_SALE)" ที่ผ่าน QC แล้ว — สามารถใช้ปุ่ม "คำนวณตารางผ่อน" จำลองราคาแทนได้', 'warning');
      return;
    }

    const vehicleOptions = readyVehicles.map((v) => {
      const modelTitle = `${v.brand} ${v.modelSnapshot?.modelName || ''}${
        v.modelSnapshot?.subModel ? ` ${v.modelSnapshot.subModel}` : ''
      }`.trim();
      return {
        value: v._id,
        label: `${modelTitle} (${v.color || '-'})`,
        sublabel: `[${DOC_TYPE_LABELS[v.condition] || v.condition}] • VIN: ${v.vin || '-'}${
          v.licensePlate ? ` • ทะเบียน ${v.licensePlate}` : ''
        }`,
        badge: `฿${fmtInt(v.sellingPrice || 0)}`,
        searchText: `${v.brand} ${v.modelSnapshot?.modelName || ''} ${v.modelSnapshot?.subModel || ''} ${
          v.color || ''
        } ${v.vin || ''} ${v.licensePlate || ''}`,
        raw: v,
      };
    });

    const finCoOptions = financeCompanies.map((f) => ({
      value: f._id,
      label: f.name,
      sublabel: f.contactInfo || '',
      searchText: `${f.name} ${f.contactInfo || ''}`,
      raw: f,
    }));

    const tradeInOptions = tradeInAppraisals.map((a) => ({
      value: a._id,
      label: `${a.docNo} — ${a.vehicleInfo?.brand || ''} ${a.vehicleInfo?.modelName || ''}`,
      sublabel: `ทะเบียน ${a.vehicleInfo?.licensePlate || '-'} • ผู้ขาย: ${a.sellerInfo?.name || '-'}`,
      badge: a.requestedBuyPrice ? `฿${fmtInt(a.requestedBuyPrice)}` : '',
      searchText: `${a.docNo} ${a.vehicleInfo?.brand || ''} ${a.vehicleInfo?.modelName || ''} ${
        a.vehicleInfo?.licensePlate || ''
      } ${a.sellerInfo?.name || ''}`,
      raw: a,
    }));

    let selectedVehicle = null;
    let selectedCustomer = null;
    let selectedSaleType = prefill?.saleType || 'FINANCE';
    let selectedFinanceCompanyId = prefill?.financeCompanyId || '';
    let selectedTerm = Number(prefill?.termMonths || 36);
    let selectedTradeInId = '';
    let accCategoryMode = 'ACCESSORY'; // 'ACCESSORY' | 'ALL'
    let selectedBundle = [];
    let cardExtras = {
      fullNameEn: '',
      gender: '',
      birthdate: '',
      cardIssueDate: '',
      cardExpiryDate: '',
    };

    const prefillFinCo = selectedFinanceCompanyId
      ? financeCompanies.find((f) => f._id === selectedFinanceCompanyId)
      : null;

    const { overlay, close } = openModal({
      title: 'เปิดใบจอง / คำนวณตารางผ่อนไฟแนนซ์ (ใบที่ 3)',
      subtitle: 'เลือกเฉพาะรถพร้อมขาย (ผ่าน QC แล้ว) • ค้นหาได้ทุกช่อง • รองรับอ่านบัตรประชาชนและบวกชุดแต่งพ่วงยอดจัด',
      size: 'full',
      bodyHtml: `
        <form id="new-deal-form" class="space-y-4 text-sm">
          <!-- ขั้นที่ 1: รถพร้อมขาย & ลูกค้า (อ่านบัตรประชาชนได้ทันที) -->
          <div class="rounded-xl border border-blue-200 bg-blue-50/35 p-4 space-y-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">1</span>
                <span class="font-display font-semibold text-slate-900">เลือกรถพร้อมขาย &amp; ข้อมูลลูกค้า</span>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button type="button" id="nd-btn-read-sc" class="btn-primary btn-sm">
                  <i data-lucide="scan-line" class="w-4 h-4"></i> อ่านบัตรประชาชนลูกค้า
                </button>
                <button type="button" id="nd-quick-add-cust" class="btn-secondary btn-sm">
                  <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> หน้าเพิ่มสมาชิกเต็ม
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <!-- Vehicle Searchable Picker -->
              <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                <label class="form-label text-xs">เลือกรถพร้อมขาย (ผ่าน QC แล้ว • มี ${readyVehicles.length} คัน) *</label>
                ${renderSearchableSelect({
                  id: 'nd-vehicle-ss',
                  name: 'vehicleId',
                  value: '',
                  label: '',
                  placeholder: 'พิมพ์ค้นหารุ่นรถ, สี, VIN หรือทะเบียน...',
                  inputClass: 'text-xs',
                })}
                <div id="nd-veh-chip" class="hidden rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700"></div>
              </div>

              <!-- Customer Search + SmartCard -->
              <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-2">
                <div class="flex items-center justify-between">
                  <label class="form-label text-xs !mb-0">ค้นหาสมาชิกเดิม หรืออ่านบัตรประชาชนด้านบน *</label>
                  <span id="nd-sc-status" class="text-[11px] text-slate-400 truncate max-w-[230px]">${escapeHtml(getSmartCardAgentUrl())}</span>
                </div>
                <div class="relative">
                  <input
                    type="text"
                    id="nd-cust-search"
                    autocomplete="off"
                    placeholder="พิมพ์ชื่อลูกค้า, เบอร์โทร หรือเลขบัตร 13 หลัก..."
                    class="input-field text-xs pr-8"
                  />
                  <button type="button" id="nd-cust-clear" class="hidden absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700">&times;</button>
                  <div id="nd-cust-menu" class="hidden absolute left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl z-50 py-1 text-xs"></div>
                </div>
                <div id="nd-sc-preview" class="hidden rounded-lg bg-blue-50/50 border border-blue-200 p-2 flex items-center gap-2.5 text-xs">
                  <div id="nd-sc-photo" class="w-11 h-13 rounded bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    <i data-lucide="user" class="w-5 h-5 text-slate-300"></i>
                  </div>
                  <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between gap-2">
                      <strong id="nd-sc-name" class="text-slate-900 truncate"></strong>
                      <span id="nd-sc-exp" class="px-1.5 py-0.5 rounded-full text-[10px] font-semibold"></span>
                    </div>
                    <div class="text-[11px] text-slate-600 tabular-nums"><span id="nd-sc-cid"></span> • <span id="nd-sc-birth"></span></div>
                    <div id="nd-sc-member-note" class="text-[10px] text-emerald-700 font-medium"></div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Compact 3 Primary Customer Fields -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white p-3 rounded-xl border border-slate-200">
              <div>
                <label class="form-label text-xs">ชื่อ-นามสกุลลูกค้า *</label>
                <input name="custFullName" required class="input-field text-xs" placeholder="เช่น นายสมชาย ใจดี" />
              </div>
              <div>
                <label class="form-label text-xs">เบอร์โทรศัพท์ *</label>
                <input name="custPhone" required class="input-field text-xs tabular-nums" placeholder="08x-xxx-xxxx" />
              </div>
              <div>
                <label class="form-label text-xs">เลขบัตรประชาชน / ผู้เสียภาษี *</label>
                <input name="custIdCard" required class="input-field text-xs tabular-nums" placeholder="13 หลัก (อ่านบัตรเติมอัตโนมัติ)" />
              </div>
              <details class="sm:col-span-3 pt-1">
                <summary class="text-xs text-slate-500 cursor-pointer hover:text-[#1D4ED8] select-none font-medium">
                  + ที่อยู่ลูกค้า / ช่องทางรู้จักร้าน (เติมอัตโนมัติเมื่ออ่านบัตรหรือเลือกสมาชิก)
                </summary>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-2 pt-2 border-t border-slate-100">
                  <div class="sm:col-span-2">
                    <label class="form-label text-xs">ที่อยู่ลูกค้า</label>
                    <input name="custAddress" class="input-field text-xs" placeholder="ที่อยู่ตามบัตรประชาชน" />
                  </div>
                  <div>
                    <label class="form-label text-xs">รู้จักร้านจากช่องทางไหน</label>
                    <select id="nd-ref-src" name="custReferralSource" class="input-field text-xs">
                      <option value="">-- ไม่ระบุ --</option>
                      ${REFERRAL_SOURCES.map((src) => `<option value="${escapeHtml(src)}">${escapeHtml(src)}</option>`).join('')}
                    </select>
                  </div>
                  <div id="nd-ref-note-wrap" class="hidden sm:col-span-3">
                    <label class="form-label text-xs">รายละเอียดผู้แนะนำ / ช่องทางเพิ่มเติม</label>
                    <input name="custReferralNote" class="input-field text-xs" placeholder="ระบุรายละเอียด..." />
                  </div>
                </div>
              </details>
            </div>
          </div>

          <!-- ขั้นที่ 2: ประเภทการขาย, ราคา, ชุดแต่งพ่วง (1-Click) & รถตีเทิร์น -->
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">2</span>
                <span class="font-display font-semibold text-slate-900">ประเภทการขาย, ราคา &amp; ชุดแต่งพ่วงยอดจัด</span>
              </div>
              <div class="inline-flex rounded-xl bg-slate-100 p-1 gap-1" id="nd-saletype-pills">
                <button type="button" data-st="FINANCE" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
                  <i data-lucide="landmark" class="w-3.5 h-3.5"></i> ผ่อนไฟแนนซ์ภายนอก
                </button>
                <button type="button" data-st="CASH" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
                  <i data-lucide="banknote" class="w-3.5 h-3.5"></i> ซื้อเงินสด
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="form-label text-xs">ราคาขายรถ (บาท) *</label>
                <input type="number" name="vehiclePrice" id="nd-price" min="0" value="" required placeholder="เลือกรถเพื่อดึงราคา หรือกรอกเอง" class="input-field tabular-nums font-bold" />
              </div>
              <div>
                <label class="form-label text-xs">ส่วนลดพิเศษ (บาท)</label>
                <input type="number" name="discountAmount" id="nd-discount" value="${escapeHtml(prefill?.discountAmount ?? '')}" min="0" placeholder="0" class="input-field tabular-nums" />
              </div>
              <div id="nd-disc-reason-wrap" class="${Number(prefill?.discountAmount || 0) > 0 ? '' : 'hidden'}">
                <label class="form-label text-xs text-amber-800">เหตุผลขอส่วนลด (ต้องรอฝ่ายบริหารอนุมัติ) *</label>
                <input name="discountReason" id="nd-disc-reason" class="input-field border-amber-300 bg-amber-50/40" placeholder="ระบุเหตุผลการขอส่วนลด..." />
              </div>
            </div>

            <!-- 1-Click Bundled Accessories -->
            <div class="rounded-xl border border-blue-200 bg-blue-50/35 p-3 space-y-2.5 overflow-visible">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="font-display font-semibold text-slate-900 text-xs">ชุดแต่ง / สินค้าพ่วงยอดขาย (คลิกเลือกเพื่อเพิ่มทันที • ปรับจำนวนและราคาได้)</div>
                <div class="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 text-[11px]">
                  <button type="button" data-acc-cat="ACCESSORY" class="px-2 py-0.5 rounded font-semibold transition">เฉพาะชุดแต่ง</button>
                  <button type="button" data-acc-cat="ALL" class="px-2 py-0.5 rounded font-semibold transition">สินค้ามีสต็อกทั้งหมด</button>
                </div>
              </div>
              <div id="nd-acc-picker-host"></div>
              <div id="nd-bundle-list"></div>
            </div>

            <!-- Optional Trade-In Toggle -->
            <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 overflow-visible">
              <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input type="checkbox" id="nd-has-tradein" ${Number(prefill?.tradeInValue || 0) > 0 ? 'checked' : ''} class="rounded border-slate-300 text-[#1D4ED8]" />
                <span>มีรถตีเทิร์น (Trade-In) นำมาหักเป็นเครดิตเงินดาวน์ / ลดยอดชำระ</span>
              </label>
              <div id="nd-tradein-wrap" class="${Number(prefill?.tradeInValue || 0) > 0 ? '' : 'hidden'} grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label class="form-label text-xs">ค้นหาใบประเมินรถตีเทิร์น (ใบที่ 1 - ถ้ามี)</label>
                  ${renderSearchableSelect({
                    id: 'nd-tradein-ss',
                    name: 'tradeInAppraisalId',
                    value: '',
                    label: '',
                    placeholder: 'พิมพ์ค้นหาเลขใบที่ 1, รุ่นรถ, ทะเบียน, ชื่อผู้ขาย...',
                    inputClass: 'bg-white text-xs',
                  })}
                </div>
                <div>
                  <label class="form-label text-xs">มูลค่ารถตีเทิร์นที่หักให้ลูกค้า (บาท)</label>
                  <input type="number" name="tradeInValue" id="nd-tradein-val" value="${escapeHtml(prefill?.tradeInValue ?? '')}" min="0" placeholder="0" class="input-field bg-white text-xs tabular-nums font-semibold" />
                </div>
              </div>
            </div>
          </div>

          <!-- ขั้นที่ 3: ตารางคำนวณไฟแนนซ์ครบทุกงวด (12-60 งวด) + แถบสรุปยอดถาวร -->
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">3</span>
                <span id="nd-step3-title" class="font-display font-semibold text-slate-900">ตารางคำนวณผ่อนไฟแนนซ์ (คลิกเลือกงวดจากตารางได้ทันที)</span>
              </div>
              <button type="button" id="nd-copy-quote" class="btn-secondary btn-sm">
                <i data-lucide="copy" class="w-3.5 h-3.5"></i> คัดลอกสรุปยอดส่ง LINE
              </button>
            </div>

            <!-- Finance Controls + 5-Term Comparison Table (Hidden when CASH) -->
            <div id="nd-finance-box" class="space-y-3 overflow-visible">
              <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div class="sm:col-span-2">
                  <label class="form-label text-xs">บริษัทไฟแนนซ์ภายนอก *</label>
                  ${renderSearchableSelect({
                    id: 'nd-finco-ss',
                    name: 'financeCompanyId',
                    value: selectedFinanceCompanyId,
                    label: prefillFinCo?.name || '',
                    placeholder: 'พิมพ์ค้นหาและเลือกบริษัทไฟแนนซ์...',
                    inputClass: 'bg-white text-xs',
                  })}
                </div>
                <div>
                  <label class="form-label text-xs">เงินดาวน์ที่ลูกค้าจ่าย (บาท)</label>
                  <input type="number" name="downPayment" id="nd-down" value="${escapeHtml(prefill?.downPayment ?? '')}" min="0" placeholder="0" class="input-field text-xs tabular-nums font-semibold" />
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label class="form-label text-xs">ดอกเบี้ย %/ด.</label>
                    <input type="number" step="0.01" min="0" name="flatRate" id="nd-rate" value="" placeholder="อัตโนมัติ" class="input-field text-xs tabular-nums" />
                  </div>
                  <div>
                    <label class="form-label text-xs">ค่าธรรมเนียม</label>
                    <input type="number" min="0" name="fee" id="nd-fee" value="" placeholder="0" class="input-field text-xs tabular-nums" />
                  </div>
                </div>
              </div>

              <!-- 5-Term Interactive Installment Table -->
              <div id="nd-term-table" class="border border-slate-200 rounded-xl overflow-hidden"></div>

              <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" name="submitImmediately" checked class="rounded border-slate-300 text-[#1D4ED8]" />
                ส่งเรื่องยื่นไฟแนนซ์ทันทีหลังเปิดใบจอง (เปลี่ยนสถานะรถเป็น "รอผลไฟแนนซ์")
              </label>
            </div>

            <!-- Always-Visible Financial Summary Strip (BOTH CASH & FINANCE!) -->
            <div id="nd-calc-summary" class="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#0F172A] text-white text-xs tabular-nums"></div>
          </div>

          <!-- ขั้นที่ 4: รับเงินจองวันนี้ (แนบสลิปได้ทันที) & ของแถม -->
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">4</span>
              <span class="font-display font-semibold text-slate-900">รับเงินจองวันนี้ (ไม่บังคับ) &amp; ของแถม</span>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label class="form-label text-xs">รับเงินจอง / ชำระวันนี้ (บาท)</label>
                <input type="number" id="nd-booking-amt" name="initialBookingAmount" value="" min="0" placeholder="0 (เว้นว่างถ้ายังไม่รับเงิน)" class="input-field text-xs tabular-nums font-semibold" />
              </div>
              <div id="nd-booking-extra-1" class="hidden">
                <label class="form-label text-xs">ช่องทางรับเงิน</label>
                <select name="initialPaymentMethod" class="input-field text-xs">
                  <option value="TRANSFER">โอนเงินธนาคาร</option>
                  <option value="QR">สแกน QR PromptPay</option>
                  <option value="CASH">เงินสด</option>
                  <option value="CARD">บัตรเครดิต/เดบิต</option>
                </select>
              </div>
              <div id="nd-booking-extra-2" class="hidden">
                <label class="form-label text-xs">เลขอ้างอิง (Ref)</label>
                <input name="initialPaymentRef" class="input-field text-xs" placeholder="เลขสลิป / อ้างอิง..." />
              </div>
              <div id="nd-booking-extra-3" class="hidden">
                <label class="form-label text-xs">แนบสลิปรับเงินจอง</label>
                <input type="file" id="nd-booking-slip" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div class="space-y-1.5">
                <label class="form-label text-xs">ของแถม (คั่นด้วยลูกน้ำ — หรือแตะเลือกด้านล่าง)</label>
                <input id="nd-freebies" name="freebiesText" class="input-field text-xs" value="" placeholder="พิมพ์รายการของแถม หรือแตะปุ่มด้านล่าง..." />
                <div class="flex flex-wrap gap-1">
                  ${QUICK_FREEBIES.map(
                    (fb) => `<button type="button" data-qfb="${escapeHtml(fb)}" class="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 hover:bg-blue-50 hover:text-[#1D4ED8] text-slate-600 border border-slate-200 transition">+ ${escapeHtml(fb)}</button>`
                  ).join('')}
                </div>
              </div>
              <div>
                <label class="form-label text-xs">หมายเหตุการขาย</label>
                <input name="note" class="input-field text-xs" placeholder="รายละเอียดเพิ่มเติม (เช่น นัดวันรับรถ)..." />
              </div>
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="new-deal-form" id="nd-submit-btn" class="btn-primary">
          <i data-lucide="check-circle" class="w-4 h-4"></i> ยืนยันเปิดใบจอง / ใบที่ 3
        </button>
      `,
    });

    const form = overlay.querySelector('#new-deal-form');
    const priceInp = overlay.querySelector('#nd-price');
    const discInp = overlay.querySelector('#nd-discount');
    const discReasonWrap = overlay.querySelector('#nd-disc-reason-wrap');
    const discReasonInp = overlay.querySelector('#nd-disc-reason');
    const tradeChk = overlay.querySelector('#nd-has-tradein');
    const tradeWrap = overlay.querySelector('#nd-tradein-wrap');
    const tradeValInp = overlay.querySelector('#nd-tradein-val');
    const finBox = overlay.querySelector('#nd-finance-box');
    const step3Title = overlay.querySelector('#nd-step3-title');
    const downInp = overlay.querySelector('#nd-down');
    const rateInp = overlay.querySelector('#nd-rate');
    const feeInp = overlay.querySelector('#nd-fee');
    const termTableBox = overlay.querySelector('#nd-term-table');
    const summaryBox = overlay.querySelector('#nd-calc-summary');
    const bookingAmtInp = overlay.querySelector('#nd-booking-amt');
    const freebiesInp = overlay.querySelector('#nd-freebies');

    const custSearchInp = overlay.querySelector('#nd-cust-search');
    const custClearBtn = overlay.querySelector('#nd-cust-clear');
    const custMenu = overlay.querySelector('#nd-cust-menu');
    const readBtn = overlay.querySelector('#nd-btn-read-sc');
    const scStatusEl = overlay.querySelector('#nd-sc-status');
    const scPreviewBox = overlay.querySelector('#nd-sc-preview');
    const scPhotoWrap = overlay.querySelector('#nd-sc-photo');
    const scMemberNoteEl = overlay.querySelector('#nd-sc-member-note');
    const refSel = overlay.querySelector('#nd-ref-src');
    const refNoteWrap = overlay.querySelector('#nd-ref-note-wrap');
    const vehChip = overlay.querySelector('#nd-veh-chip');

    const setField = (name, val) => {
      const el = form.querySelector(`[name="${name}"]`);
      if (el && val !== undefined && val !== null) el.value = val;
    };

    function syncRefNote() {
      refNoteWrap.classList.toggle('hidden', !REFERRAL_DETAIL_SOURCES.has(refSel.value));
    }
    refSel?.addEventListener('change', syncRefNote);

    // 1. Vehicle Searchable Picker
    bindSearchableSelect(overlay.querySelector('#nd-vehicle-ss'), {
      options: vehicleOptions,
      value: '',
      emptyText: 'ไม่พบรถพร้อมขายที่ค้นหา',
      onSelect: (_val, opt) => {
        selectedVehicle = opt?.raw || null;
        if (selectedVehicle) {
          const v = selectedVehicle;
          priceInp.value = v.sellingPrice ? String(v.sellingPrice) : '';
          vehChip.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong class="text-slate-900">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')} ${escapeHtml(v.modelSnapshot?.subModel || '')}</strong>
                <span class="ml-1 text-slate-500">สี${escapeHtml(v.color || '-')} • ${DOC_TYPE_LABELS[v.condition] || ''}</span>
              </div>
              <span class="tabular-nums text-[11px] text-slate-500">VIN: ${escapeHtml(v.vin || '-')}${v.licensePlate ? ` • ${escapeHtml(v.licensePlate)}` : ''}</span>
            </div>
            ${!v.sellingPrice ? `<div class="text-amber-700 font-medium mt-1">รถคันนี้ยังไม่ได้ตั้งราคาขายกลาง กรุณาระบุราคาขายในช่องด้านล่าง</div>` : ''}
          `;
          vehChip.classList.remove('hidden');
        } else {
          vehChip.classList.add('hidden');
          vehChip.innerHTML = '';
        }
        syncRateFromCompany();
        recalcAll();
      },
    });

    // 2. Customer Searchable Picker + SmartCard Reader
    function resetCardExtras() {
      cardExtras = { fullNameEn: '', gender: '', birthdate: '', cardIssueDate: '', cardExpiryDate: '' };
    }

    function applyCustomer(cust, { hidePreview = true } = {}) {
      if (hidePreview) scPreviewBox.classList.add('hidden');
      selectedCustomer = cust || null;
      if (!cust) {
        resetCardExtras();
        return;
      }
      custSearchInp.value = `${cust.fullName} • ${cust.phone}`;
      custClearBtn.classList.remove('hidden');
      setField('custFullName', cust.fullName || '');
      setField('custPhone', cust.phone || '');
      setField('custIdCard', cust.idCardOrTaxId || '');
      setField('custAddress', cust.address || '');
      setField('custReferralSource', cust.referralSource || '');
      setField('custReferralNote', cust.referralNote || '');
      syncRefNote();
      cardExtras = {
        fullNameEn: cust.fullNameEn || '',
        gender: cust.gender || '',
        birthdate: cust.birthdate || '',
        cardIssueDate: cust.cardIssueDate || '',
        cardExpiryDate: cust.cardExpiryDate || '',
      };
    }

    let custMenuOpen = false;
    function renderCustMenu(q = '') {
      const clean = q.trim().toLowerCase();
      const list = customers
        .filter((c) => {
          if (!clean) return true;
          const hay = `${c.fullName || ''} ${c.phone || ''} ${c.idCardOrTaxId || ''}`.toLowerCase();
          return hay.includes(clean);
        })
        .slice(0, 25);

      if (!list.length) {
        custMenu.innerHTML = `<div class="px-3 py-2.5 text-center text-slate-400">ไม่พบสมาชิกเดิม — กรอกข้อมูลลูกค้าด้านล่างหรือกด "อ่านบัตรประชาชน"</div>`;
      } else {
        custMenu.innerHTML = list
          .map(
            (c) => `
          <button type="button" data-pick-cust="${c._id}" class="w-full text-left px-3 py-2 hover:bg-blue-50 flex items-center justify-between gap-2 border-b border-slate-100 last:border-b-0">
            <div>
              <div class="font-semibold text-slate-900">${escapeHtml(c.fullName)}</div>
              <div class="text-[11px] text-slate-500 tabular-nums">${escapeHtml(c.phone)} • บัตร ${escapeHtml(c.idCardOrTaxId || '-')}</div>
            </div>
            <span class="text-[11px] text-[#1D4ED8] font-semibold">เลือก</span>
          </button>
        `
          )
          .join('');
        custMenu.querySelectorAll('[data-pick-cust]').forEach((b) => {
          b.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const found = customers.find((x) => x._id === b.dataset.pickCust);
            if (found) applyCustomer(found, { hidePreview: true });
            custMenu.classList.add('hidden');
            custMenuOpen = false;
          });
        });
      }
      custMenu.classList.remove('hidden');
      custMenuOpen = true;
    }

    custSearchInp.addEventListener('focus', () => renderCustMenu(selectedCustomer ? '' : custSearchInp.value));
    custSearchInp.addEventListener('input', () => {
      selectedCustomer = null;
      resetCardExtras();
      scPreviewBox.classList.add('hidden');
      custClearBtn.classList.toggle('hidden', !custSearchInp.value.trim());
      renderCustMenu(custSearchInp.value);
    });
    custSearchInp.addEventListener('blur', () => {
      setTimeout(() => {
        if (custMenuOpen) {
          custMenu.classList.add('hidden');
          custMenuOpen = false;
        }
      }, 150);
    });
    custClearBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      custSearchInp.value = '';
      custClearBtn.classList.add('hidden');
      applyCustomer(null, { hidePreview: true });
      setField('custFullName', '');
      setField('custPhone', '');
      setField('custIdCard', '');
      setField('custAddress', '');
      custSearchInp.focus();
    });

    overlay.querySelector('#nd-quick-add-cust')?.addEventListener('click', () => {
      openCustomerFormModal({
        onSaved: (saved) => {
          if (!saved?._id) return;
          const idx = customers.findIndex((c) => c._id === saved._id);
          if (idx >= 0) customers[idx] = saved;
          else customers.unshift(saved);
          applyCustomer(saved, { hidePreview: true });
        },
        onSelectExisting: (existing) => {
          if (!existing?._id) return;
          if (customers.findIndex((c) => c._id === existing._id) < 0) customers.unshift(existing);
          applyCustomer(existing, { hidePreview: true });
        },
      });
    });

    readBtn?.addEventListener('click', async () => {
      readBtn.disabled = true;
      readBtn.innerHTML = `<span class="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span><span>กำลังอ่านบัตร...</span>`;
      scStatusEl.textContent = 'กำลังอ่านข้อมูลจากบัตร...';
      scStatusEl.className = 'text-[11px] text-[#1D4ED8] font-medium';
      try {
        const card = await readThaiIdCard();
        if (card.fullName) setField('custFullName', card.fullName);
        if (card.citizenId) setField('custIdCard', card.citizenId);
        if (card.address) setField('custAddress', card.address);
        cardExtras = {
          fullNameEn: card.fullNameEn || '',
          gender: card.gender || '',
          birthdate: card.birthdate || '',
          cardIssueDate: card.cardIssueDate || '',
          cardExpiryDate: card.cardExpiryDate || '',
        };
        scPhotoWrap.innerHTML = card.photo
          ? `<img src="${card.photo}" alt="รูปบัตร" class="w-full h-full object-cover" />`
          : `<i data-lucide="user" class="w-5 h-5 text-slate-300"></i>`;
        overlay.querySelector('#nd-sc-name').textContent = card.fullName || '-';
        overlay.querySelector('#nd-sc-cid').textContent = formatThaiId(card.citizenId) || '-';
        const age = calcAgeFromIso(card.birthdate);
        overlay.querySelector('#nd-sc-birth').textContent = `${card.gender || '-'} • ${formatThaiBeDate(card.birthdate)}${age !== null ? ` (${age} ปี)` : ''}`;
        const expBadge = overlay.querySelector('#nd-sc-exp');
        if (card.cardExpiryDate) {
          const expired = isCardExpired(card.cardExpiryDate);
          expBadge.textContent = expired
            ? `หมดอายุ (${formatThaiBeDate(card.cardExpiryDate)})`
            : `ใช้ได้ถึง ${formatThaiBeDate(card.cardExpiryDate)}`;
          expBadge.className = expired
            ? 'px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700'
            : 'px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700';
        } else {
          expBadge.textContent = 'อ่านบัตรสำเร็จ';
          expBadge.className = 'px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700';
        }
        scPreviewBox.classList.remove('hidden');

        selectedCustomer = null;
        scMemberNoteEl.textContent = 'ลูกค้าใหม่ — บันทึกเป็นสมาชิกให้อัตโนมัติเมื่อเปิดใบจอง';
        if (card.citizenId) {
          try {
            const existRes = await api.get('/api/customers', { search: card.citizenId, limit: 5 });
            const cleanCid = card.citizenId.replace(/\D/g, '');
            const matched = (existRes.data || []).find(
              (x) => String(x.idCardOrTaxId || '').replace(/\D/g, '') === cleanCid
            );
            if (matched) {
              selectedCustomer = matched;
              if (customers.findIndex((c) => c._id === matched._id) < 0) customers.unshift(matched);
              custSearchInp.value = `${matched.fullName} • ${matched.phone}`;
              custClearBtn.classList.remove('hidden');
              if (!form.querySelector('[name="custPhone"]').value.trim() && matched.phone) {
                setField('custPhone', matched.phone);
              }
              if (!form.querySelector('[name="custReferralSource"]').value && matched.referralSource) {
                setField('custReferralSource', matched.referralSource);
                setField('custReferralNote', matched.referralNote || '');
                syncRefNote();
              }
              scMemberNoteEl.textContent = `พบเป็นสมาชิกเดิม (${matched.fullName}) — อัปเดตข้อมูลอัตโนมัติ`;
            }
          } catch {
            // ignore
          }
        }
        scStatusEl.textContent = 'อ่านบัตรประชาชนสำเร็จ';
        scStatusEl.className = 'text-[11px] text-emerald-700 font-semibold';
        toast('อ่านบัตรประชาชนลูกค้าสำเร็จ', 'success');
        const phoneInp = form.querySelector('[name="custPhone"]');
        if (phoneInp && !phoneInp.value.trim()) phoneInp.focus();
      } catch (err) {
        scStatusEl.textContent = err.message || 'อ่านบัตรไม่สำเร็จ';
        scStatusEl.className = 'text-[11px] text-rose-700 font-medium';
        toast(err.message || 'ไม่สามารถอ่านบัตรประชาชนได้', 'error');
      } finally {
        readBtn.disabled = false;
        readBtn.innerHTML = `<i data-lucide="scan-line" class="w-4 h-4"></i> อ่านบัตรประชาชนลูกค้า`;
        refreshIcons();
      }
    });

    // 3. Sale Type Pills
    function renderSaleTypePills() {
      overlay.querySelectorAll('[data-st]').forEach((btn) => {
        const active = btn.dataset.st === selectedSaleType;
        btn.className = `px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
          active ? 'bg-[#1D4ED8] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-200'
        }`;
      });
      finBox.classList.toggle('hidden', selectedSaleType === 'CASH');
      step3Title.textContent =
        selectedSaleType === 'CASH'
          ? 'สรุปยอดชำระเงินสดสุทธิ'
          : 'ตารางคำนวณผ่อนไฟแนนซ์ (คลิกเลือกงวดจากตารางได้ทันที)';
      recalcAll();
    }
    overlay.querySelectorAll('[data-st]').forEach((btn) => {
      btn.onclick = () => {
        selectedSaleType = btn.dataset.st;
        renderSaleTypePills();
      };
    });

    // 4. Bundled Accessories (1-Click Add + Category Switch + Qty/Price Edit)
    let accPickerCtrl = null;
    function mountAccPicker() {
      const host = overlay.querySelector('#nd-acc-picker-host');
      host.innerHTML = renderInStockProductPicker({
        id: 'nd-acc-picker',
        name: 'accPickId',
        category: accCategoryMode === 'ACCESSORY' ? 'ACCESSORY' : '',
        showPrice: true,
        placeholder:
          accCategoryMode === 'ACCESSORY'
            ? 'พิมพ์ค้นหาชุดแต่งที่มีในสต็อก แล้วคลิกเลือกเพื่อพ่วงทันที...'
            : 'พิมพ์ค้นหาสินค้า/อะไหล่/ชุดแต่งที่มีในสต็อกทุกหมวด...',
        inputClass: 'bg-white text-xs',
      });
      overlay.querySelectorAll('[data-acc-cat]').forEach((b) => {
        const active = b.dataset.accCat === accCategoryMode;
        b.className = `px-2 py-0.5 rounded font-semibold transition ${
          active ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'
        }`;
      });
      const ctrls = bindInStockProductPickers(host, {
        onSelect: (prod) => {
          if (!prod) return;
          const maxStock = Number(prod.sellableQty || 0);
          if (maxStock <= 0) {
            toast('สินค้านี้หมดสต็อกแล้ว', 'warning');
            return;
          }
          const existing = selectedBundle.find((x) => x.productId === prod._id);
          if (existing) {
            if (existing.qty >= maxStock) {
              toast(`สต็อก "${prod.name}" คงเหลือสูงสุด ${maxStock} ${prod.unit || 'ชิ้น'}`, 'warning');
              return;
            }
            existing.qty += 1;
          } else {
            selectedBundle.push({
              productId: prod._id,
              sku: prod.sku || '',
              name: prod.name,
              unit: prod.unit || 'ชิ้น',
              maxStock,
              qty: 1,
              unitPrice: Number(prod.sellingPrice || 0),
            });
          }
          setTimeout(() => accPickerCtrl?.clear(), 0);
          renderBundleList();
        },
      });
      accPickerCtrl = ctrls.get('nd-acc-picker');
      refreshIcons();
    }
    overlay.querySelectorAll('[data-acc-cat]').forEach((b) => {
      b.onclick = () => {
        accCategoryMode = b.dataset.accCat;
        mountAccPicker();
      };
    });
    mountAccPicker();

    function renderBundleList() {
      const box = overlay.querySelector('#nd-bundle-list');
      if (!selectedBundle.length) {
        box.innerHTML = `<div class="text-xs text-slate-400 text-center py-2">ยังไม่ได้เลือกชุดแต่งพ่วง — คลิกเลือกสินค้าด้านบนเพื่อพ่วงเข้ายอดขายทันที</div>`;
        recalcAll();
        return;
      }
      const accTotal = selectedBundle.reduce((s, a) => s + a.qty * a.unitPrice, 0);
      box.innerHTML = `
        <div class="overflow-x-auto bg-white rounded-lg border border-blue-200">
          <table class="data-table">
            <thead>
              <tr>
                <th>รายการชุดแต่งพ่วง (${selectedBundle.length})</th>
                <th class="text-center w-32">จำนวน</th>
                <th class="text-right w-28">ราคาขาย/หน่วย</th>
                <th class="text-right w-28">รวม</th>
                <th class="w-8"></th>
              </tr>
            </thead>
            <tbody>
              ${selectedBundle
                .map(
                  (a, idx) => `
                <tr>
                  <td>
                    <div class="font-semibold text-slate-900 text-xs">${escapeHtml(a.name)}</div>
                    <div class="text-[10px] text-slate-400 tabular-nums">${escapeHtml(a.sku)} • เหลือคลัง ${fmtInt(a.maxStock)} ${escapeHtml(a.unit)}</div>
                  </td>
                  <td class="text-center">
                    <div class="inline-flex items-center gap-1">
                      <button type="button" data-acc-dec="${idx}" class="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 font-bold">-</button>
                      <span class="w-7 text-center tabular-nums text-xs font-bold">${fmtInt(a.qty)}</span>
                      <button type="button" data-acc-inc="${idx}" class="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 font-bold">+</button>
                    </div>
                  </td>
                  <td>
                    <input type="number" min="0" data-acc-price="${idx}" value="${a.unitPrice}" class="input-field py-1 text-right text-xs tabular-nums" />
                  </td>
                  <td class="text-right tabular-nums font-semibold text-xs whitespace-nowrap">฿${fmtMoney(a.qty * a.unitPrice)}</td>
                  <td class="text-right">
                    <button type="button" data-rm-acc="${idx}" class="p-1 text-rose-600 hover:bg-rose-50 rounded">&times;</button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
            <tfoot>
              <tr class="bg-blue-50/60 font-bold text-xs">
                <td colspan="3" class="text-right text-slate-700">รวมค่าชุดแต่งพ่วงทั้งหมด</td>
                <td id="nd-acc-foot-total" class="text-right tabular-nums text-[#1D4ED8]">+฿${fmtMoney(accTotal)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;

      box.querySelectorAll('[data-acc-dec]').forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.accDec);
          if (selectedBundle[i].qty > 1) {
            selectedBundle[i].qty -= 1;
            renderBundleList();
          }
        };
      });
      box.querySelectorAll('[data-acc-inc]').forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.accInc);
          if (selectedBundle[i].qty >= selectedBundle[i].maxStock) {
            toast(`สต็อก "${selectedBundle[i].name}" คงเหลือสูงสุด ${selectedBundle[i].maxStock}`, 'warning');
            return;
          }
          selectedBundle[i].qty += 1;
          renderBundleList();
        };
      });
      box.querySelectorAll('[data-acc-price]').forEach((inp) => {
        inp.oninput = () => {
          const i = Number(inp.dataset.accPrice);
          selectedBundle[i].unitPrice = Math.max(0, Number(inp.value || 0));
          const cell = inp.closest('tr')?.children[3];
          if (cell) cell.textContent = `฿${fmtMoney(selectedBundle[i].qty * selectedBundle[i].unitPrice)}`;
          const footEl = box.querySelector('#nd-acc-foot-total');
          if (footEl) {
            const nextSum = selectedBundle.reduce((s, a) => s + a.qty * a.unitPrice, 0);
            footEl.textContent = `+฿${fmtMoney(nextSum)}`;
          }
          recalcAll();
        };
      });
      box.querySelectorAll('[data-rm-acc]').forEach((b) => {
        b.onclick = () => {
          selectedBundle.splice(Number(b.dataset.rmAcc), 1);
          renderBundleList();
        };
      });
      recalcAll();
    }

    // 5. Trade-In Toggle & Searchable Appraisal Picker
    bindSearchableSelect(overlay.querySelector('#nd-tradein-ss'), {
      options: tradeInOptions,
      value: '',
      emptyText: 'ไม่พบใบประเมินรถตีเทิร์น',
      onSelect: (val, opt) => {
        selectedTradeInId = val;
        if (opt?.raw?.requestedBuyPrice) {
          tradeValInp.value = String(opt.raw.requestedBuyPrice);
        }
        recalcAll();
      },
    });
    tradeChk.addEventListener('change', () => {
      tradeWrap.classList.toggle('hidden', !tradeChk.checked);
      if (!tradeChk.checked) {
        selectedTradeInId = '';
        tradeValInp.value = '';
      }
      recalcAll();
    });

    // 6. Finance Company Searchable Picker & Auto-Rate Sync
    function syncRateFromCompany() {
      const fc = financeCompanies.find((f) => f._id === selectedFinanceCompanyId);
      if (!fc) return;
      const cond = selectedVehicle?.condition || 'NEW';
      const terms = getCompanyTerms(fc, cond);
      if (!terms.includes(selectedTerm)) {
        selectedTerm = terms[0] || 36;
      }
      const rt = lookupFinanceRate(fc, cond, selectedTerm);
      if (rt) {
        rateInp.value = String(rt.flatRateMonthly);
        feeInp.value = String(rt.fee || 0);
      } else {
        rateInp.value = '';
        feeInp.value = '';
      }
    }

    bindSearchableSelect(overlay.querySelector('#nd-finco-ss'), {
      options: finCoOptions,
      value: selectedFinanceCompanyId,
      emptyText: 'ไม่พบบริษัทไฟแนนซ์ที่ค้นหา',
      onSelect: (val) => {
        selectedFinanceCompanyId = val;
        if (val) syncRateFromCompany();
        else {
          rateInp.value = '';
          feeInp.value = '';
        }
        recalcAll();
      },
    });

    // 7. Booking Payment Extra Fields Visibility & Freebies Quick Chips
    function syncBookingExtras() {
      const hasBooking = Number(bookingAmtInp.value || 0) > 0;
      ['#nd-booking-extra-1', '#nd-booking-extra-2', '#nd-booking-extra-3'].forEach((sel) => {
        overlay.querySelector(sel)?.classList.toggle('hidden', !hasBooking);
      });
    }
    bookingAmtInp.addEventListener('input', () => {
      syncBookingExtras();
      recalcAll();
    });

    discInp.addEventListener('input', () => {
      const hasDisc = Number(discInp.value || 0) > 0;
      discReasonWrap.classList.toggle('hidden', !hasDisc);
      if (discReasonInp) discReasonInp.required = hasDisc;
      recalcAll();
    });

    overlay.querySelectorAll('[data-qfb]').forEach((btn) => {
      btn.onclick = () => {
        const item = btn.dataset.qfb;
        const list = freebiesInp.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (!list.includes(item)) {
          list.push(item);
          freebiesInp.value = list.join(', ');
        }
      };
    });

    [priceInp, tradeValInp, downInp, rateInp, feeInp].forEach((inp) =>
      inp.addEventListener('input', recalcAll)
    );

    // 8. Live Multi-Term Finance Table & Always-Visible Summary Bar
    function recalcAll() {
      const vPrice = Number(priceInp.value || 0);
      const accTotal = selectedBundle.reduce((s, a) => s + a.qty * a.unitPrice, 0);
      const disc = Math.max(0, Number(discInp.value || 0));
      const tradeIn = tradeChk.checked ? Math.max(0, Number(tradeValInp.value || 0)) : 0;
      const down = Math.max(0, Number(downInp.value || 0));
      const bookingToday = Math.max(0, Number(bookingAmtInp.value || 0));
      const fc = financeCompanies.find((f) => f._id === selectedFinanceCompanyId) || null;
      const cond = selectedVehicle?.condition || 'NEW';
      const availableTerms = fc ? getCompanyTerms(fc, cond) : FINANCE_TERMS;
      if (fc && !availableTerms.includes(selectedTerm)) {
        selectedTerm = availableTerms[0] || 36;
        const snappedRt = lookupFinanceRate(fc, cond, selectedTerm);
        if (snappedRt) {
          rateInp.value = String(snappedRt.flatRateMonthly);
          feeInp.value = String(snappedRt.fee || 0);
        }
      }
      const activeRt = lookupFinanceRate(fc, cond, selectedTerm);
      const effectiveRate =
        rateInp.value !== '' ? Number(rateInp.value) : activeRt ? activeRt.flatRateMonthly : fc ? 1.5 : 0;
      const effectiveFee = feeInp.value !== '' ? Number(feeInp.value) : activeRt ? activeRt.fee : 0;

      const calc = calcFinanceLocal({
        vehiclePrice: vPrice,
        accTotal,
        discount: disc,
        downPayment: down,
        tradeIn,
        flatRate: effectiveRate,
        termMonths: selectedTerm,
        fee: effectiveFee,
      });

      if (selectedSaleType === 'FINANCE') {
        if (!fc) {
          termTableBox.innerHTML = `<div class="py-4 px-3 text-center text-xs text-slate-400 bg-slate-50/70">เลือก <strong>บริษัทไฟแนนซ์ภายนอก</strong> ด้านบน เพื่อแสดงตารางเปรียบเทียบค่างวดตามที่ตั้งค่าไว้</div>`;
        } else {
          termTableBox.innerHTML = `
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลือกงวดผ่อน (${escapeHtml(fc.name)} • ${cond === 'NEW' ? 'มือ 1' : 'มือ 2'})</th>
                  <th class="text-right">ดอกเบี้ย %/ด.</th>
                  <th class="text-right">ค่าธรรมเนียม</th>
                  <th class="text-right">ดอกเบี้ยรวม</th>
                  <th class="text-right">ค่างวด / เดือน</th>
                </tr>
              </thead>
              <tbody>
                ${availableTerms.map((t) => {
                  const isSel = t === selectedTerm;
                  const rt = lookupFinanceRate(fc, cond, t);
                  const rowRate = isSel && rateInp.value !== '' ? Number(rateInp.value) : rt ? rt.flatRateMonthly : 1.5;
                  const rowFee = isSel && feeInp.value !== '' ? Number(feeInp.value) : rt ? rt.fee : 0;
                  const rowCalc = calcFinanceLocal({
                    vehiclePrice: vPrice,
                    accTotal,
                    discount: disc,
                    downPayment: down,
                    tradeIn,
                    flatRate: rowRate,
                    termMonths: t,
                    fee: rowFee,
                  });
                  return `
                    <tr data-pick-term="${t}" class="cursor-pointer transition ${
                      isSel ? 'bg-blue-50 font-semibold' : 'hover:bg-slate-50'
                    }">
                      <td class="whitespace-nowrap">
                        <span class="inline-flex items-center gap-1.5">
                          <span class="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] ${
                            isSel ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white' : 'border-slate-300'
                          }">${isSel ? '✓' : ''}</span>
                          <span class="font-bold text-slate-900">${t} งวด</span>
                        </span>
                      </td>
                      <td class="text-right tabular-nums">${rowCalc.flatRate.toFixed(2)}%</td>
                      <td class="text-right tabular-nums">฿${fmtMoney(rowCalc.fee)}</td>
                      <td class="text-right tabular-nums text-slate-600">฿${fmtMoney(rowCalc.totalInterest)}</td>
                      <td class="text-right tabular-nums font-bold text-[#1D4ED8] text-sm">฿${fmtInt(rowCalc.monthlyPayment)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `;
          termTableBox.querySelectorAll('[data-pick-term]').forEach((row) => {
            row.onclick = () => {
              selectedTerm = Number(row.dataset.pickTerm);
              syncRateFromCompany();
              recalcAll();
            };
          });
        }

        const remainDown = Math.max(0, calc.downPayment - bookingToday);
        summaryBox.innerHTML = `
          <div>
            <span class="text-slate-400 block">ราคารถ + ชุดแต่งสุทธิ</span>
            <strong class="text-base">฿${fmtMoney(calc.netPrice)}</strong>
            ${accTotal > 0 ? `<div class="text-[10px] text-sky-300">รวมชุดแต่ง +฿${fmtMoney(accTotal)}</div>` : ''}
          </div>
          <div>
            <span class="text-slate-400 block">ยอดจัดไฟแนนซ์</span>
            <strong class="text-base text-sky-300">฿${fmtMoney(calc.financeAmount)}</strong>
            <div class="text-[10px] text-slate-400">หักดาวน์+ตีเทิร์น ฿${fmtMoney(calc.totalDownCredit)}</div>
          </div>
          <div>
            <span class="text-slate-400 block">เงินดาวน์คงเหลือวันรับรถ</span>
            <strong class="text-base text-amber-300">฿${fmtMoney(remainDown)}</strong>
            <div class="text-[10px] text-slate-400">ดาวน์ ฿${fmtInt(calc.downPayment)} − จองวันนี้ ฿${fmtInt(bookingToday)}</div>
          </div>
          <div class="text-right">
            <span class="text-slate-300 block">ค่างวดประมาณ (${selectedTerm} งวด)</span>
            <strong class="text-lg font-display text-emerald-400">฿${fmtInt(calc.monthlyPayment)} / เดือน</strong>
            ${calc.monthlyPayment > 0 ? `<div class="text-[10px] text-slate-300 truncate">(${bahtText(calc.monthlyPayment)})</div>` : ''}
          </div>
        `;
      } else {
        const netPayable = Math.max(0, calc.netPrice - tradeIn);
        const remainCash = Math.max(0, netPayable - bookingToday);
        summaryBox.innerHTML = `
          <div>
            <span class="text-slate-400 block">ราคารถ + ชุดแต่งสุทธิ</span>
            <strong class="text-base">฿${fmtMoney(calc.netPrice)}</strong>
            ${accTotal > 0 ? `<div class="text-[10px] text-sky-300">รวมชุดแต่ง +฿${fmtMoney(accTotal)}</div>` : ''}
          </div>
          <div>
            <span class="text-slate-400 block">หักรถตีเทิร์น</span>
            <strong class="text-base text-amber-300">-฿${fmtMoney(tradeIn)}</strong>
          </div>
          <div>
            <span class="text-slate-400 block">ยอดชำระสุทธิ (เงินสด)</span>
            <strong class="text-base text-emerald-400">฿${fmtMoney(netPayable)}</strong>
            ${netPayable > 0 ? `<div class="text-[10px] text-slate-300 truncate">(${bahtText(netPayable)})</div>` : ''}
          </div>
          <div class="text-right">
            <span class="text-slate-300 block">คงเหลือจ่ายวันรับรถ</span>
            <strong class="text-lg font-display text-emerald-400">฿${fmtMoney(remainCash)}</strong>
            <div class="text-[10px] text-slate-400">หักเงินจองวันนี้ ฿${fmtInt(bookingToday)}</div>
          </div>
        `;
      }
    }

    overlay.querySelector('#nd-copy-quote')?.addEventListener('click', () => {
      const vPrice = Number(priceInp.value || 0);
      if (vPrice <= 0) {
        toast('กรุณาเลือกรถหรือกรอกราคารถก่อนคัดลอกสรุป', 'warning');
        return;
      }
      const accTotal = selectedBundle.reduce((s, a) => s + a.qty * a.unitPrice, 0);
      const disc = Math.max(0, Number(discInp.value || 0));
      const tradeIn = tradeChk.checked ? Math.max(0, Number(tradeValInp.value || 0)) : 0;
      const down = Math.max(0, Number(downInp.value || 0));
      const vehName = selectedVehicle
        ? `${selectedVehicle.brand} ${selectedVehicle.modelSnapshot?.modelName || ''} ${selectedVehicle.color || ''}`.trim()
        : 'รถจักรยานยนต์';

      if (selectedSaleType === 'CASH') {
        const netPay = Math.max(0, vPrice + accTotal - disc - tradeIn);
        copyShareText(
          [
            `🏍️ สรุปราคาซื้อเงินสด — BW MOTOR`,
            `รถ: ${vehName}`,
            `ราคารถ: ฿${fmtInt(vPrice)}`,
            accTotal > 0 ? `ชุดแต่งพ่วง (${selectedBundle.length} รายการ): +฿${fmtInt(accTotal)}` : '',
            disc > 0 ? `ส่วนลดพิเศษ: -฿${fmtInt(disc)}` : '',
            tradeIn > 0 ? `หักรถตีเทิร์น: -฿${fmtInt(tradeIn)}` : '',
            `ยอดสุทธิ: ฿${fmtInt(netPay)} (${bahtText(netPay)})`,
          ]
            .filter(Boolean)
            .join('\n'),
          'คัดลอกสรุปราคาเงินสดส่ง LINE แล้ว'
        );
      } else {
        const fc = financeCompanies.find((f) => f._id === selectedFinanceCompanyId);
        const cond = selectedVehicle?.condition || 'NEW';
        const lines = [
          `🏍️ สรุปตารางผ่อนชำระ — BW MOTOR`,
          `รถ: ${vehName}`,
          `ราคารถ: ฿${fmtInt(vPrice)}${accTotal > 0 ? ` + ชุดแต่ง ฿${fmtInt(accTotal)}` : ''}${disc > 0 ? ` − ส่วนลด ฿${fmtInt(disc)}` : ''}`,
          `เงินดาวน์: ฿${fmtInt(down)}${tradeIn > 0 ? ` + ตีเทิร์น ฿${fmtInt(tradeIn)}` : ''}`,
          fc ? `ไฟแนนซ์: ${fc.name}` : '',
          `--------------------`,
          ...getCompanyTerms(fc, cond).map((t) => {
            const rt = lookupFinanceRate(fc, cond, t);
            const r = t === selectedTerm && rateInp.value !== '' ? Number(rateInp.value) : rt ? rt.flatRateMonthly : 1.5;
            const c = calcFinanceLocal({ vehiclePrice: vPrice, accTotal, discount: disc, downPayment: down, tradeIn, flatRate: r, termMonths: t });
            return `• ${t} งวด: ฿${fmtInt(c.monthlyPayment)} / เดือน (${c.flatRate.toFixed(2)}%/ด.)`;
          }),
        ].filter(Boolean);
        copyShareText(lines.join('\n'));
      }
    });

    if (selectedFinanceCompanyId) syncRateFromCompany();
    if (discReasonInp) discReasonInp.required = Number(discInp.value || 0) > 0;
    renderSaleTypePills();
    renderBundleList();
    syncBookingExtras();
    refreshIcons();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!selectedVehicle?._id) {
        toast('กรุณาค้นหาและเลือกรถพร้อมขายก่อนเปิดใบจอง', 'warning');
        return;
      }
      if (selectedSaleType === 'FINANCE' && !selectedFinanceCompanyId) {
        toast('กรุณาค้นหาและเลือกบริษัทไฟแนนซ์ภายนอกสำหรับการขายเงินผ่อน', 'warning');
        return;
      }

      const fd = new FormData(e.target);
      const custFullName = String(fd.get('custFullName') || '').trim();
      const custPhone = String(fd.get('custPhone') || '').trim();
      const custIdCard = String(fd.get('custIdCard') || '').trim();
      const custAddress = String(fd.get('custAddress') || '').trim();
      const custRefSrc = String(fd.get('custReferralSource') || '').trim();
      const custRefNote = REFERRAL_DETAIL_SOURCES.has(custRefSrc)
        ? String(fd.get('custReferralNote') || '').trim()
        : '';

      if (!custFullName || !custPhone || !custIdCard) {
        toast('กรุณากรอกข้อมูลลูกค้า (ชื่อ, เบอร์โทร, เลขบัตรประชาชน) ให้ครบถ้วน', 'warning');
        return;
      }

      const submitBtn = overlay.querySelector('#nd-submit-btn');
      if (submitBtn) submitBtn.disabled = true;

      try {
        // 1. Auto-save / update customer member record
        let targetCust = selectedCustomer;
        if (!targetCust && custIdCard) {
          try {
            const chk = await api.get('/api/customers', { search: custIdCard, limit: 5 });
            const cleanId = custIdCard.replace(/\D/g, '');
            targetCust =
              (chk.data || []).find(
                (x) =>
                  String(x.idCardOrTaxId || '').replace(/\D/g, '') === cleanId ||
                  String(x.idCardOrTaxId || '').trim() === custIdCard
              ) || null;
          } catch {
            targetCust = null;
          }
        }

        const custPayload = {
          fullName: custFullName,
          customerType: targetCust?.customerType || 'INDIVIDUAL',
          idCardOrTaxId: custIdCard,
          phone: custPhone,
          address: custAddress || targetCust?.address || '',
          referralSource: custRefSrc || targetCust?.referralSource || '',
          referralNote: custRefSrc ? custRefNote : targetCust?.referralNote || '',
          fullNameEn: cardExtras.fullNameEn || targetCust?.fullNameEn || '',
          gender: cardExtras.gender || targetCust?.gender || '',
          birthdate: cardExtras.birthdate || targetCust?.birthdate || '',
          cardIssueDate: cardExtras.cardIssueDate || targetCust?.cardIssueDate || '',
          cardExpiryDate: cardExtras.cardExpiryDate || targetCust?.cardExpiryDate || '',
          note: targetCust?.note || 'ลูกค้าซื้อรถโชว์รูม',
        };

        const savedCustRes = targetCust?._id
          ? await api.put(`/api/customers/${targetCust._id}`, custPayload)
          : await api.post('/api/customers', custPayload);
        const customerId = savedCustRes.data?._id;
        if (!customerId) throw new Error('ไม่สามารถบันทึกข้อมูลลูกค้าได้');

        // 2. Upload booking slip if provided
        const bookingAmount = Math.max(0, Number(fd.get('initialBookingAmount') || 0));
        let initialSlipFileId = '';
        const slipInput = overlay.querySelector('#nd-booking-slip');
        if (bookingAmount > 0 && slipInput?.files?.length) {
          const up = await api.upload(
            slipInput.files,
            'ACCOUNTING',
            selectedVehicle.vin || 'BOOKING',
            'สลิปรับเงินจอง',
            'สลิปรับเงินจอง'
          );
          initialSlipFileId = up.data[0]?.fileId || '';
        }

        // 3. Submit Deal
        const freebies = String(fd.get('freebiesText') || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name, qty: 1 }));

        const payload = {
          customerId,
          vehicleId: selectedVehicle._id,
          saleType: selectedSaleType,
          vehiclePrice: Number(fd.get('vehiclePrice') || 0),
          bundledAccessories: selectedBundle.map(({ productId, qty, unitPrice }) => ({
            productId,
            qty,
            unitPrice,
          })),
          freebies,
          discountAmount: Math.max(0, Number(fd.get('discountAmount') || 0)),
          discountReason: String(fd.get('discountReason') || '').trim(),
          tradeInAppraisalId: tradeChk.checked && selectedTradeInId ? selectedTradeInId : undefined,
          tradeInValue: tradeChk.checked ? Math.max(0, Number(fd.get('tradeInValue') || 0)) : 0,
          initialBookingAmount: bookingAmount,
          initialPaymentMethod: bookingAmount > 0 ? fd.get('initialPaymentMethod') || 'TRANSFER' : 'TRANSFER',
          initialPaymentRef: bookingAmount > 0 ? String(fd.get('initialPaymentRef') || '').trim() : '',
          initialSlipFileId,
          note: String(fd.get('note') || '').trim(),
          financeInfo:
            selectedSaleType === 'FINANCE'
              ? {
                  financeCompanyId: selectedFinanceCompanyId,
                  downPayment: Math.max(0, Number(fd.get('downPayment') || 0)),
                  termMonths: selectedTerm,
                  flatRate: rateInp.value !== '' ? Number(rateInp.value) : undefined,
                  fee: feeInp.value !== '' ? Number(feeInp.value) : undefined,
                  submitImmediately: fd.get('submitImmediately') === 'on',
                }
              : {},
        };

        const r = await api.post('/api/sales', payload);
        const createdDeal = r.data?.deal || r.data || {};
        toast(r.message);
        close();
        load();
        openBlankTransferPrintModal({
          title: `บันทึกการขายสำเร็จ — ${createdDeal.docNo || ''}`,
          subtitle: 'ระบบกรอกข้อมูลเจ้าของโชว์รูม ลูกค้า ข้อมูลรถ ราคา และไฟแนนซ์ลงแบบฟอร์มให้อัตโนมัติ',
          source: 'SALE',
          sourceId: createdDeal._id || '',
          primaryPrint: createdDeal._id
            ? { type: 'SETTLEMENT', id: createdDeal._id, label: 'พิมพ์ใบขาย / สรุปยอด (ใบที่ 3)' }
            : null,
        });
      } catch (err) {
        toast(err.message, 'error');
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  /**
   * POP-UP รายละเอียดใบขาย & การรับเงิน (ใบที่ 3)
   * แสดงสถานะเงื่อนไขปลดล็อกใบที่ 4, ความคืบหน้าการรับเงิน, แก้ไขข้อมูลไฟแนนซ์ และจัดการรับเงินครบวงจร
   */
  async function openDealDetailModal(id) {
    const res = await api.get(`/api/sales/${id}`);
    const d = res.data;
    const accSum = (d.bundledAccessories || []).reduce((s, a) => s + a.qty * a.unitPrice, 0);
    const netTotal = round2(Number(d.vehiclePrice || 0) + accSum - Number(d.discountAmount || 0));
    const requiredCustomerPay =
      d.saleType === 'CASH'
        ? Math.max(0, round2(netTotal - Number(d.tradeInValue || 0)))
        : Math.max(0, Number(d.financeInfo?.downPayment || 0));
    const totalCustomerPaid = (d.payments || [])
      .filter((p) => p.type !== 'FINANCE_PAYOUT')
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const remainingCustomerPay = Math.max(0, round2(requiredCustomerPay - totalCustomerPaid));
    const canManagePayments =
      d.status === 'ACTIVE' && (d.settlementStatus !== 'PAYMENT_VERIFIED' || canVerifyAcc);
    const canEditFinTerms =
      d.saleType === 'FINANCE' && d.status === 'ACTIVE' && d.settlementStatus !== 'PAYMENT_VERIFIED';

    // Delivery readiness checklist preview
    const finLockOk = d.saleType === 'CASH' || d.financeInfo?.financeStatus === 'APPROVED';
    const discLockOk = !(d.discountAmount > 0) || d.discountApprovalStatus === 'APPROVED';
    const hasBundle = (d.bundledAccessories || []).length > 0;
    const accQcOk =
      !hasBundle ||
      (d.relatedPreps || []).some(
        (p) => p.prepType === 'ACCESSORY_INSTALL' && p.qcStatus === 'QC_PASSED'
      );
    const accVerifyOk = d.settlementStatus === 'PAYMENT_VERIFIED';

    const lockPill = (ok, label) =>
      `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
        ok
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-amber-50 text-amber-800 border-amber-200'
      }">${ok ? '✓' : '○'} ${escapeHtml(label)}</span>`;

    const { overlay, close } = openModal({
      title: `รายละเอียดใบขาย & การรับเงิน (ใบที่ 3) — ${d.docNo}`,
      subtitle: `${d.customerId?.fullName} (${d.customerId?.phone || '-'}) • ${d.vehicleId?.brand} ${d.vehicleId?.modelSnapshot?.modelName} (${d.vehicleId?.vin})`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <!-- Top Status & Print Actions -->
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div class="flex flex-wrap items-center gap-1.5">
              ${statusBadge(d.status)}
              ${d.saleType === 'FINANCE' ? statusBadge(d.financeInfo?.financeStatus) : '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700">ซื้อเงินสด</span>'}
              ${statusBadge(d.settlementStatus)}
              ${d.discountAmount > 0 ? `<span class="text-xs">ส่วนลด: ${statusBadge(d.discountApprovalStatus)}</span>` : ''}
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" id="dl-print" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบที่ 3</button>
              <button type="button" id="dl-print-blank-contract" class="btn-secondary btn-sm"><i data-lucide="file-text" class="w-4 h-4"></i> สัญญาซื้อขาย</button>
              <button type="button" id="dl-print-blank-dlt" class="btn-secondary btn-sm"><i data-lucide="files" class="w-4 h-4"></i> คำขอโอน ขส.บ.10</button>
            </div>
          </div>

          <!-- Delivery 3-Lock Readiness Bar -->
          ${
            d.status === 'ACTIVE'
              ? `
          <div class="p-3 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold text-slate-700">ความพร้อมปล่อยรถ (ใบที่ 4):</span>
            <div class="flex flex-wrap items-center gap-1.5">
              ${lockPill(finLockOk, d.saleType === 'CASH' ? 'ขายเงินสด' : 'ไฟแนนซ์อนุมัติ')}
              ${d.discountAmount > 0 ? lockPill(discLockOk, 'อนุมัติส่วนลด') : ''}
              ${hasBundle ? lockPill(accQcOk, 'QC ติดตั้งชุดแต่ง') : ''}
              ${lockPill(accVerifyOk, 'บัญชียืนยันรับเงิน')}
            </div>
          </div>
          `
              : ''
          }

          <!-- Price & Customer Payment Progress -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-200 rounded-xl p-3.5 tabular-nums bg-white">
            <div><span class="text-xs text-slate-500 block">ราคารถ</span><strong>฿${fmtMoney(d.vehiclePrice)}</strong></div>
            <div><span class="text-xs text-slate-500 block">ชุดแต่งพ่วง (${(d.bundledAccessories || []).length})</span><strong class="text-[#1D4ED8]">+฿${fmtMoney(accSum)}</strong></div>
            <div><span class="text-xs text-slate-500 block">ส่วนลด / ตีเทิร์น</span><strong class="text-rose-600">-฿${fmtMoney((d.discountAmount || 0) + (d.tradeInValue || 0))}</strong></div>
            <div>
              <span class="text-xs text-slate-500 block">ยอดขายสุทธิ</span>
              <strong class="text-slate-900 text-base">฿${fmtMoney(netTotal)}</strong>
              ${netTotal > 0 ? `<div class="text-[10px] text-slate-400 truncate">(${bahtText(netTotal)})</div>` : ''}
            </div>
          </div>

          <!-- Customer Pay Requirement Strip -->
          <div class="grid grid-cols-3 gap-3 p-3 rounded-xl ${remainingCustomerPay > 0 ? 'bg-amber-50 border border-amber-200' : 'bg-emerald-50 border border-emerald-200'} text-xs tabular-nums">
            <div>
              <span class="text-slate-600 block">${d.saleType === 'CASH' ? 'ลูกค้าต้องชำระสุทธิ (สด)' : 'เงินดาวน์ที่ลูกค้าต้องชำระ'}</span>
              <strong class="text-sm text-slate-900">฿${fmtMoney(requiredCustomerPay)}</strong>
            </div>
            <div>
              <span class="text-slate-600 block">รับเงินจากลูกค้าแล้ว</span>
              <strong class="text-sm text-emerald-700">฿${fmtMoney(totalCustomerPaid)}</strong>
            </div>
            <div class="text-right">
              <span class="text-slate-600 block">คงเหลือที่ต้องรับเพิ่ม</span>
              <strong class="text-sm ${remainingCustomerPay > 0 ? 'text-rose-700' : 'text-emerald-700'}">${remainingCustomerPay > 0 ? `฿${fmtMoney(remainingCustomerPay)}` : 'ครบถ้วนแล้ว ✓'}</strong>
            </div>
          </div>

          ${
            canSeeCosts && d.costingSnapshot
              ? `
          <div class="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 grid grid-cols-3 gap-3 tabular-nums">
            <div><span class="text-xs text-slate-600 block">ต้นทุนรวม (รถ + ปรับสภาพ + ชุดแต่ง)</span><strong class="text-slate-900">฿${fmtMoney(d.costingSnapshot.totalCost)}</strong></div>
            <div><span class="text-xs text-slate-600 block">รายได้รวมสุทธิ</span><strong class="text-slate-900">฿${fmtMoney(d.costingSnapshot.totalRevenue)}</strong></div>
            <div><span class="text-xs text-emerald-700 block">กำไรสุทธิคันนี้ (Net Profit)</span><strong class="text-lg text-emerald-700">฿${fmtMoney(d.costingSnapshot.netProfit)}</strong></div>
          </div>
          `
              : ''
          }

          ${
            d.saleType === 'FINANCE' && d.status === 'ACTIVE'
              ? `
          <form id="dl-fin-form" class="border border-slate-200 rounded-xl p-3.5 space-y-3 bg-white">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-display font-semibold text-slate-800">อัปเดตผลพิจารณา &amp; เงื่อนไขไฟแนนซ์ (${escapeHtml(d.financeInfo?.financeCompanyId?.name || '')})</div>
              <span class="text-xs text-[#1D4ED8] font-semibold tabular-nums">ยอดจัด: ฿${fmtMoney(d.financeInfo?.financeAmount)} • ผ่อน ฿${fmtInt(d.financeInfo?.monthlyPayment)} × ${d.financeInfo?.termMonths} งวด (${d.financeInfo?.flatRate || 0}%/ด.)</span>
            </div>
            ${
              canEditFinTerms
                ? `
            <div class="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
              <div class="sm:col-span-2">
                <label class="text-xs font-semibold text-slate-600">บริษัทไฟแนนซ์ (สลับบริษัทได้หากไม่ผ่าน)</label>
                <select name="financeCompanyId" class="input-field text-xs">
                  ${financeCompanies
                    .map(
                      (fc) =>
                        `<option value="${fc._id}" ${String(fc._id) === String(d.financeInfo?.financeCompanyId?._id || d.financeInfo?.financeCompanyId || '') ? 'selected' : ''}>${escapeHtml(fc.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-600">เงินดาวน์ (บาท)</label>
                <input type="number" name="downPayment" min="0" value="${Number(d.financeInfo?.downPayment || 0)}" class="input-field text-xs tabular-nums" />
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-600">งวด (เดือน)</label>
                <select name="termMonths" class="input-field text-xs tabular-nums">
                  ${getAllAvailableTerms(
                    financeCompanies,
                    d.vehicleId?.condition || 'NEW',
                    Number(d.financeInfo?.termMonths || 0)
                  )
                    .map((t) => `<option value="${t}" ${Number(d.financeInfo?.termMonths) === t ? 'selected' : ''}>${t} งวด</option>`)
                    .join('')}
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-600">ดอกเบี้ย %/ด.</label>
                <input type="number" step="0.01" min="0" name="flatRate" value="${Number(d.financeInfo?.flatRate || 0)}" class="input-field text-xs tabular-nums" />
              </div>
            </div>
            `
                : '<div class="text-xs text-slate-500">ยืนยันรับเงินใบที่ 3 แล้ว — ล็อกการแก้เงื่อนไขบริษัท/เงินดาวน์/งวด</div>'
            }
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <div>
                <label class="text-xs font-semibold text-slate-600">สถานะไฟแนนซ์</label>
                <select name="financeStatus" class="input-field text-xs">
                  <option value="NONE" ${d.financeInfo?.financeStatus === 'NONE' ? 'selected' : ''}>ยังไม่ยื่น</option>
                  <option value="SUBMITTED" ${d.financeInfo?.financeStatus === 'SUBMITTED' ? 'selected' : ''}>ยื่นไฟแนนซ์แล้ว</option>
                  <option value="APPROVED" ${d.financeInfo?.financeStatus === 'APPROVED' ? 'selected' : ''}>อนุมัติแล้ว (APPROVED)</option>
                  <option value="REJECTED" ${d.financeInfo?.financeStatus === 'REJECTED' ? 'selected' : ''}>ไม่อนุมัติ (REJECTED)</option>
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="text-xs font-semibold text-slate-600">บันทึกผลไฟแนนซ์</label>
                <input name="financeNote" value="${escapeHtml(d.financeInfo?.financeNote || '')}" class="input-field text-xs" placeholder="เช่น อนุมัติวงเงิน 90,000 บาท..." />
              </div>
              <button type="submit" class="btn-primary">บันทึกผลไฟแนนซ์</button>
            </div>
          </form>
          `
              : ''
          }

          <!-- Payments History & Add Payment -->
          <div class="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="font-display font-semibold text-slate-800">รายการรับเงิน (จอง / ดาวน์ / สด) — รวมรับแล้ว ฿${fmtMoney(totalCustomerPaid)}</span>
            </div>
            <div class="p-3 space-y-3">
              <table class="data-table">
                <thead><tr><th>วันที่</th><th>ประเภท</th><th>ช่องทาง</th><th>เลขอ้างอิง/สลิป</th><th class="text-right">จำนวนเงิน</th><th>ตรวจรับเงิน</th>${canManagePayments ? '<th class="text-right">จัดการ</th>' : ''}</tr></thead>
                <tbody>
                  ${
                    (d.payments || []).length
                      ? d.payments
                          .map(
                            (p) => `
                    <tr>
                      <td class="text-xs whitespace-nowrap">${fmtDate(p.paidAt, true)}</td>
                      <td class="text-xs font-semibold whitespace-nowrap">${escapeHtml(PAYMENT_TYPE_LABELS[p.type] || p.type)}</td>
                      <td class="text-xs whitespace-nowrap">${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
                      <td class="text-xs">
                        <div>
                          ${escapeHtml(p.referenceNo || '-')}
                          ${p.slipFileId ? `<a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" class="ml-1 text-[#1D4ED8] underline">ดูสลิป</a>` : ''}
                        </div>
                        ${p.note ? `<div class="text-[11px] text-slate-400">${escapeHtml(p.note)}</div>` : ''}
                      </td>
                      <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(p.amount)}</td>
                      <td class="text-xs whitespace-nowrap">${p.verifiedBy ? `<span class="text-emerald-700 font-semibold">ตรวจแล้ว (${escapeHtml(p.verifiedBy.fullName)})</span>` : '<span class="text-amber-600">รอบัญชีตรวจ</span>'}</td>
                      ${
                        canManagePayments
                          ? `<td class="text-right whitespace-nowrap">
                              <div class="inline-flex items-center gap-1">
                                <button type="button" data-edit-pay="${p._id}" class="btn-secondary btn-sm">แก้ไข</button>
                                <button type="button" data-del-pay="${p._id}" class="btn-secondary btn-sm text-rose-700 hover:bg-rose-50">ลบ</button>
                              </div>
                            </td>`
                          : ''
                      }
                    </tr>
                  `
                          )
                          .join('')
                      : `<tr><td colspan="${canManagePayments ? 7 : 6}" class="text-center py-4 text-slate-400">ยังไม่มีรายการรับเงิน</td></tr>`
                  }
                </tbody>
              </table>

              ${
                d.status === 'ACTIVE'
                  ? `
              <form id="dl-pay-form" class="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                <div>
                  <label class="text-xs font-semibold text-slate-600">ประเภทรายการ</label>
                  <select name="type" class="input-field text-xs">
                    <option value="BOOKING">เงินจอง (BOOKING)</option>
                    <option value="DOWN" ${d.saleType === 'FINANCE' ? 'selected' : ''}>เงินดาวน์ (DOWN)</option>
                    <option value="CASH" ${d.saleType === 'CASH' ? 'selected' : ''}>ชำระเงินสด (CASH)</option>
                  </select>
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">จำนวนเงิน (บาท)</label>
                  <input type="number" name="amount" min="1" required value="${remainingCustomerPay > 0 ? remainingCustomerPay : ''}" placeholder="ระบุจำนวน" class="input-field text-xs tabular-nums" />
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">ช่องทาง</label>
                  <select name="method" class="input-field text-xs">
                    <option value="TRANSFER">โอนธนาคาร</option>
                    <option value="QR">QR</option>
                    <option value="CASH">เงินสด</option>
                    <option value="CARD">บัตรเครดิต</option>
                  </select>
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">เลขอ้างอิง</label>
                  <input name="referenceNo" class="input-field text-xs" placeholder="Ref..." />
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">แนบสลิปรับเงิน</label>
                  <input type="file" id="dl-slip-file" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
                </div>
                <button type="submit" class="btn-primary">บันทึกรับเงิน</button>
              </form>
              `
                  : ''
              }
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        ${
          d.status === 'ACTIVE' && canCreate
            ? `<button type="button" id="dl-cancel-btn" class="btn-rose mr-auto">ยกเลิกใบจอง</button>`
            : ''
        }
        ${
          d.status === 'ACTIVE' && canVerifyAcc && d.settlementStatus !== 'PAYMENT_VERIFIED'
            ? `<button type="button" id="dl-verify-btn" class="btn-emerald"><i data-lucide="check-check" class="w-4 h-4"></i> ยืนยันรับเงินครบแล้ว (PAYMENT_VERIFIED)</button>`
            : ''
        }
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
    });

    overlay.querySelector('#dl-print').onclick = () => openPrintWindow('SETTLEMENT', d._id);
    overlay.querySelector('#dl-print-blank-contract').onclick = () =>
      openPrintWindow('BLANK_SALE_CONTRACT', d._id, 'source=SALE');
    overlay.querySelector('#dl-print-blank-dlt').onclick = () =>
      openPrintWindow('BLANK_DLT_TRANSFER', d._id, 'source=SALE');

    overlay.querySelector('#dl-fin-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = {
        financeStatus: fd.get('financeStatus'),
        financeNote: fd.get('financeNote'),
      };
      if (canEditFinTerms) {
        if (fd.get('financeCompanyId')) body.financeCompanyId = fd.get('financeCompanyId');
        if (fd.get('downPayment') !== null) body.downPayment = Number(fd.get('downPayment') || 0);
        if (fd.get('termMonths') !== null) body.termMonths = Number(fd.get('termMonths') || 36);
        if (fd.get('flatRate') !== null) body.flatRate = Number(fd.get('flatRate') || 0);
      }
      try {
        const r = await api.put(`/api/sales/${d._id}/finance`, body);
        toast(r.message);
        close();
        load();
        openDealDetailModal(d._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#dl-pay-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const slipInput = overlay.querySelector('#dl-slip-file');
      let slipFileId = '';
      try {
        if (slipInput.files.length) {
          const up = await api.upload(slipInput.files, 'ACCOUNTING', d.docNo, 'สลิปรับเงิน', 'สลิปรับเงิน');
          slipFileId = up.data[0]?.fileId || '';
        }
        const r = await api.post(`/api/sales/${d._id}/payments`, {
          type: fd.get('type'),
          amount: Number(fd.get('amount')),
          method: fd.get('method'),
          referenceNo: fd.get('referenceNo') || '',
          slipFileId,
          verifyNow: canVerifyAcc,
        });
        toast(r.message);
        close();
        load();
        openDealDetailModal(d._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    function openEditPaymentModal(p) {
      openModal({
        title: `แก้ไขรายการรับเงิน — ${d.docNo}`,
        subtitle: `บันทึกเมื่อ ${fmtDate(p.paidAt, true)}`,
        size: 'md',
        bodyHtml: `
          <form id="edit-pay-form" class="space-y-3 text-sm">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="form-label">ประเภทรายการ *</label>
                <select name="type" class="input-field">
                  <option value="BOOKING" ${p.type === 'BOOKING' ? 'selected' : ''}>เงินจอง (BOOKING)</option>
                  <option value="DOWN" ${p.type === 'DOWN' ? 'selected' : ''}>เงินดาวน์ (DOWN)</option>
                  <option value="CASH" ${p.type === 'CASH' ? 'selected' : ''}>ชำระเงินสด (CASH)</option>
                  <option value="FINANCE_PAYOUT" ${p.type === 'FINANCE_PAYOUT' ? 'selected' : ''}>ยอดโอนจากไฟแนนซ์ (FINANCE_PAYOUT)</option>
                </select>
              </div>
              <div>
                <label class="form-label">จำนวนเงิน (บาท) *</label>
                <input type="number" name="amount" min="1" step="any" required value="${Number(p.amount || 0)}" class="input-field tabular-nums font-semibold" />
              </div>
              <div>
                <label class="form-label">ช่องทางชำระเงิน *</label>
                <select name="method" class="input-field">
                  <option value="TRANSFER" ${p.method === 'TRANSFER' ? 'selected' : ''}>โอนธนาคาร</option>
                  <option value="QR" ${p.method === 'QR' ? 'selected' : ''}>QR</option>
                  <option value="CASH" ${p.method === 'CASH' ? 'selected' : ''}>เงินสด</option>
                  <option value="CARD" ${p.method === 'CARD' ? 'selected' : ''}>บัตรเครดิต</option>
                </select>
              </div>
              <div>
                <label class="form-label">เลขอ้างอิง</label>
                <input name="referenceNo" value="${escapeHtml(p.referenceNo || '')}" class="input-field" placeholder="Ref..." />
              </div>
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" value="${escapeHtml(p.note || '')}" class="input-field" placeholder="หมายเหตุเพิ่มเติม (ถ้ามี)" />
            </div>
            <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-semibold text-slate-700">สลิปรับเงิน</span>
                ${
                  p.slipFileId
                    ? `<div class="flex items-center gap-3">
                        <a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" class="text-[#1D4ED8] underline font-semibold">ดูสลิปเดิม</a>
                        <label class="inline-flex items-center gap-1 text-rose-700 cursor-pointer">
                          <input type="checkbox" id="ep-clear-slip" class="rounded border-rose-300" />
                          ลบสลิปเดิม
                        </label>
                      </div>`
                    : `<span class="text-slate-400">ยังไม่มีสลิปแนบ</span>`
                }
              </div>
              <input type="file" id="ep-slip-file" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="edit-pay-form" class="btn-primary">บันทึกการแก้ไข</button>
        `,
        onMount(epOv, closeEdit) {
          epOv.querySelector('#edit-pay-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.target);
            const slipInput = epOv.querySelector('#ep-slip-file');
            const clearSlip = epOv.querySelector('#ep-clear-slip')?.checked || false;
            let nextSlipFileId = clearSlip ? '' : p.slipFileId || '';
            try {
              if (slipInput.files.length) {
                const up = await api.upload(slipInput.files, 'ACCOUNTING', d.docNo, 'สลิปรับเงิน', 'สลิปรับเงิน');
                nextSlipFileId = up.data[0]?.fileId || nextSlipFileId;
              }
              const r = await api.put(`/api/sales/${d._id}/payments/${p._id}`, {
                type: fd.get('type'),
                amount: Number(fd.get('amount')),
                method: fd.get('method'),
                referenceNo: fd.get('referenceNo') || '',
                note: fd.get('note') || '',
                slipFileId: nextSlipFileId,
                verifyNow: canVerifyAcc,
              });
              toast(r.message);
              closeEdit();
              close();
              load();
              openDealDetailModal(d._id);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      });
    }

    overlay.querySelectorAll('[data-edit-pay]').forEach((btn) => {
      btn.onclick = () => {
        const pay = (d.payments || []).find((x) => x._id === btn.dataset.editPay);
        if (pay) openEditPaymentModal(pay);
      };
    });

    overlay.querySelectorAll('[data-del-pay]').forEach((btn) => {
      btn.onclick = async () => {
        const pay = (d.payments || []).find((x) => x._id === btn.dataset.delPay);
        if (!pay) return;
        const ok = await confirmDialog({
          title: 'ยืนยันลบรายการรับเงิน',
          message: `ต้องการลบรายการ "${PAYMENT_TYPE_LABELS[pay.type] || pay.type}" จำนวน ฿${fmtMoney(pay.amount)} (${PAYMENT_METHOD_LABELS[pay.method] || pay.method}) ออกจากใบขาย ${d.docNo} ใช่หรือไม่?${
            d.settlementStatus === 'PAYMENT_VERIFIED'
              ? '\n\nหมายเหตุ: หากยอดรวมหลังลบต่ำกว่ายอดที่ลูกค้าต้องชำระ สถานะยืนยันรับเงินจะถูกปรับกลับเป็นรอดำเนินการโดยอัตโนมัติ'
              : ''
          }`,
          confirmText: 'ยืนยันลบรายการ',
          tone: 'rose',
        });
        if (!ok) return;
        try {
          const r = await api.delete(`/api/sales/${d._id}/payments/${pay._id}`);
          toast(r.message, 'warning');
          close();
          load();
          openDealDetailModal(d._id);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    overlay.querySelector('#dl-verify-btn')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'ยืนยันรับเงินและตรวจต้นทุน (ใบที่ 3)',
        message: `ยืนยันว่าได้รับเงินจอง/เงินดาวน์/เงินสดครบถ้วนสำหรับใบขาย ${d.docNo} แล้วใช่หรือไม่? (จะปลดล็อกเงื่อนไขบัญชีสำหรับการปล่อยรถในใบที่ 4)`,
        confirmText: 'ยืนยัน PAYMENT_VERIFIED',
        tone: 'emerald',
      });
      if (!ok) return;
      try {
        const r = await api.put(`/api/sales/${d._id}/verify-settlement`);
        toast(r.message);
        close();
        load();
        openBlankTransferPrintModal({
          title: `ยืนยันรับเงินใบที่ 3 สำเร็จ — ${d.docNo}`,
          subtitle: 'ระบบกรอกข้อมูลเจ้าของโชว์รูม ลูกค้า ข้อมูลรถ ราคา และไฟแนนซ์ลงแบบฟอร์มให้อัตโนมัติ',
          source: 'SALE',
          sourceId: d._id,
          primaryPrint: { type: 'SETTLEMENT', id: d._id, label: 'พิมพ์ใบขาย / สรุปยอด (ใบที่ 3)' },
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#dl-cancel-btn')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'ยืนยันยกเลิกใบจอง',
        message: `ต้องการยกเลิกใบขาย ${d.docNo} และคืนสถานะรถกลับเป็น "พร้อมขาย" ใช่หรือไม่?`,
        confirmText: 'ยืนยันยกเลิก',
        tone: 'rose',
      });
      if (!ok) return;
      try {
        const r = await api.put(`/api/sales/${d._id}/cancel`, { reason: 'ลูกค้ายกเลิกการจอง' });
        toast(r.message, 'warning');
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    refreshIcons();
  }

  await load();
}
