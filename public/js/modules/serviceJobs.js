import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  bahtText,
  statusBadge,
  DOC_TYPE_LABELS,
  SERVICE_CATEGORY_LABELS,
  PART_REQ_STATUS_LABELS,
  ROLE_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  renderPhotoGallery,
  renderPagination,
  bindLiveSearch,
  renderProvincePicker,
  bindProvincePickers,
  renderInStockProductPicker,
  bindInStockProductPickers,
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
import { openPartRequisitionModal, openRequisitionDetailModal } from './partRequisitions.js';

const CLAIM_LABELS = {
  NONE: '-',
  OEM_HONDA_YAMAHA: 'เคลมศูนย์ (Honda/Yamaha)',
  INSURANCE: 'เคลมประกันภัย',
  SHOP_WARRANTY: 'รับประกันร้าน BW MOTOR',
};

const REFERRAL_DETAIL_SOURCES = new Set(['พนักงานแนะนำ', 'คนรู้จักแนะนำ', 'อื่นๆ']);

const QUICK_SYMPTOMS = [
  'เช็กระยะ / เปลี่ยนถ่ายน้ำมันเครื่อง',
  'เปลี่ยนยาง / ปะยาง',
  'ตรวจเช็กเบรก / โซ่สเตอร์',
  'ติดตั้งชุดแต่ง / อะไหล่แต่ง',
  'ตรวจเช็กระบบไฟ / สตาร์ทไม่ติด',
];

/**
 * Reusable interactive Service Catalog selector + pricing table with +/- qty controls
 */
function mountServiceSelector({
  container,
  catalog = [],
  laborItems,
  disabled = false,
  onChange = null,
}) {
  let filterCat = '';
  let filterText = '';

  function recalc() {
    if (typeof onChange === 'function') onChange();
  }

  function addCatalogService(found) {
    if (!found) return;
    const existing = laborItems.find(
      (l) => l.serviceCatalogId && String(l.serviceCatalogId) === String(found._id)
    );
    if (existing) {
      existing.qty = Number(existing.qty || 1) + 1;
      existing.amount = Math.round(existing.qty * Number(existing.unitPrice || 0) * 100) / 100;
    } else {
      laborItems.push({
        serviceCatalogId: found._id,
        code: found.code || '',
        category: found.category || '',
        description: found.name,
        qty: 1,
        unitPrice: Number(found.standardPrice || 0),
        amount: Number(found.standardPrice || 0),
      });
    }
    renderSelectedTable();
    recalc();
  }

  function renderCatalogPicker() {
    const pickBox = container.querySelector('[data-srv-catalog-list]');
    if (!pickBox) return;
    const q = filterText.trim().toLowerCase();
    const list = catalog.filter((c) => {
      if (c.isActive === false) return false;
      if (filterCat && c.category !== filterCat) return false;
      if (q) {
        const hay = `${c.code} ${c.name} ${c.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!list.length) {
      pickBox.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">ไม่พบรายการบริการที่ค้นหา</div>`;
      return;
    }

    pickBox.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto pr-1">
        ${list
          .map((s) => {
            const picked = laborItems.find(
              (l) => l.serviceCatalogId && String(l.serviceCatalogId) === String(s._id)
            );
            return `
          <button
            type="button"
            data-add-srv="${s._id}"
            class="text-left px-2.5 py-2 rounded-lg border transition flex items-center justify-between gap-2 text-xs ${
              picked
                ? 'border-[#1D4ED8] bg-blue-50/80'
                : 'border-slate-200 bg-white hover:border-[#1D4ED8] hover:bg-blue-50/40'
            }"
          >
            <div class="min-w-0">
              <div class="font-semibold text-slate-800 truncate">${escapeHtml(s.name)}</div>
              <div class="text-[10px] text-slate-400 truncate">${escapeHtml(
                SERVICE_CATEGORY_LABELS[s.category] || s.category
              )}</div>
            </div>
            <div class="shrink-0 text-right tabular-nums whitespace-nowrap">
              <div class="font-bold text-[#1D4ED8]">+ ฿${fmtInt(s.standardPrice)}</div>
              ${picked ? `<div class="text-[10px] text-emerald-700 font-semibold">เลือกแล้ว ×${picked.qty}</div>` : ''}
            </div>
          </button>
        `;
          })
          .join('')}
      </div>
    `;

    pickBox.querySelectorAll('[data-add-srv]').forEach((btn) => {
      btn.onclick = () => {
        const found = catalog.find((x) => x._id === btn.dataset.addSrv);
        addCatalogService(found);
        renderCatalogPicker();
      };
    });
  }

  function renderSelectedTable() {
    const tblBox = container.querySelector('[data-srv-selected-list]');
    if (!tblBox) return;
    if (!laborItems.length) {
      tblBox.innerHTML = `<div class="text-xs text-slate-400 py-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">ยังไม่ได้เลือกรายการให้บริการ — แตะเลือกบริการด้านบน หรือกด "+ เพิ่มรายการบริการเอง"</div>`;
      return;
    }

    tblBox.innerHTML = `
      <div class="overflow-x-auto border border-slate-200 rounded-lg bg-white">
        <table class="data-table">
          <thead>
            <tr>
              <th>รายการที่ให้บริการ (${laborItems.length})</th>
              <th class="text-center w-32">จำนวน</th>
              <th class="text-right w-28">ราคา/หน่วย</th>
              <th class="text-right w-28">รวม (บาท)</th>
              ${!disabled ? '<th class="w-10"></th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${laborItems
              .map(
                (l, i) => `
              <tr>
                <td>
                  <input
                    data-li="${i}"
                    data-lf="description"
                    value="${escapeHtml(l.description)}"
                    ${disabled ? 'disabled' : ''}
                    class="input-field py-1 text-xs"
                    placeholder="ระบุรายละเอียดงานบริการ"
                  />
                </td>
                <td class="text-center">
                  ${
                    disabled
                      ? `<span class="tabular-nums font-semibold">${fmtInt(l.qty || 1)}</span>`
                      : `
                    <div class="inline-flex items-center gap-1">
                      <button type="button" data-ldec="${i}" class="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700">-</button>
                      <input
                        type="number"
                        min="1"
                        data-li="${i}"
                        data-lf="qty"
                        value="${l.qty || 1}"
                        class="input-field py-1 px-1 text-center text-xs tabular-nums w-12 font-semibold"
                      />
                      <button type="button" data-linc="${i}" class="w-6 h-6 rounded border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700">+</button>
                    </div>
                  `
                  }
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    data-li="${i}"
                    data-lf="unitPrice"
                    value="${l.unitPrice ?? l.amount ?? 0}"
                    ${disabled ? 'disabled' : ''}
                    class="input-field py-1 text-right text-xs tabular-nums"
                  />
                </td>
                <td class="text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                  ฿${fmtMoney(l.amount)}
                </td>
                ${
                  !disabled
                    ? `<td class="text-right"><button type="button" data-ldel="${i}" title="ลบรายการ" class="p-1 text-rose-600 hover:bg-rose-50 rounded">&times;</button></td>`
                    : ''
                }
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    tblBox.querySelectorAll('[data-ldec]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.ldec);
        if ((laborItems[i].qty || 1) > 1) {
          laborItems[i].qty -= 1;
          laborItems[i].amount = Math.round(laborItems[i].qty * Number(laborItems[i].unitPrice || 0) * 100) / 100;
          renderSelectedTable();
          if (!disabled) renderCatalogPicker();
          recalc();
        }
      };
    });
    tblBox.querySelectorAll('[data-linc]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.linc);
        laborItems[i].qty = Number(laborItems[i].qty || 1) + 1;
        laborItems[i].amount = Math.round(laborItems[i].qty * Number(laborItems[i].unitPrice || 0) * 100) / 100;
        renderSelectedTable();
        if (!disabled) renderCatalogPicker();
        recalc();
      };
    });

    tblBox.querySelectorAll('[data-lf]').forEach((inp) => {
      inp.oninput = () => {
        const i = Number(inp.dataset.li);
        const f = inp.dataset.lf;
        if (f === 'description') {
          laborItems[i].description = inp.value;
          recalc();
        } else if (f === 'qty') {
          laborItems[i].qty = Math.max(1, Number(inp.value || 1));
          laborItems[i].amount = Math.round(laborItems[i].qty * Number(laborItems[i].unitPrice || 0) * 100) / 100;
          const totalCell = inp.closest('tr')?.children[3];
          if (totalCell) totalCell.textContent = `฿${fmtMoney(laborItems[i].amount)}`;
          recalc();
        } else if (f === 'unitPrice') {
          laborItems[i].unitPrice = Math.max(0, Number(inp.value || 0));
          laborItems[i].amount = Math.round(Number(laborItems[i].qty || 1) * laborItems[i].unitPrice * 100) / 100;
          const totalCell = inp.closest('tr')?.children[3];
          if (totalCell) totalCell.textContent = `฿${fmtMoney(laborItems[i].amount)}`;
          recalc();
        }
      };
    });

    tblBox.querySelectorAll('[data-ldel]').forEach((btn) => {
      btn.onclick = () => {
        laborItems.splice(Number(btn.dataset.ldel), 1);
        renderSelectedTable();
        if (!disabled) renderCatalogPicker();
        recalc();
      };
    });
  }

  container.innerHTML = `
    <div class="space-y-2.5">
      ${
        !disabled
          ? `
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5 flex-1">
              <input type="search" data-srv-search placeholder="พิมพ์ค้นหาบริการ เช่น น้ำมันเครื่อง, ผ้าเบรก, ยาง..." class="input-field bg-white py-1.5 text-xs w-60 max-w-full" />
              <select data-srv-cat class="input-field bg-white py-1.5 text-xs w-44">
                <option value="">ทุกหมวดงานบริการ</option>
                ${Object.entries(SERVICE_CATEGORY_LABELS)
                  .map(([k, lbl]) => `<option value="${k}">${escapeHtml(lbl)}</option>`)
                  .join('')}
              </select>
            </div>
            <button type="button" data-srv-custom class="btn-secondary btn-sm shrink-0">+ เพิ่มรายการบริการเอง</button>
          </div>
          <div data-srv-catalog-list></div>
        </div>
      `
          : ''
      }
      <div data-srv-selected-list></div>
    </div>
  `;

  if (!disabled) {
    bindLiveSearch(
      container.querySelector('[data-srv-search]'),
      (val) => {
        filterText = val;
        renderCatalogPicker();
      },
      120
    );
    container.querySelector('[data-srv-cat]')?.addEventListener('change', (e) => {
      filterCat = e.target.value;
      renderCatalogPicker();
    });
    container.querySelector('[data-srv-custom]')?.addEventListener('click', () => {
      laborItems.push({
        serviceCatalogId: null,
        code: '',
        category: 'OTHER',
        description: '',
        qty: 1,
        unitPrice: 0,
        amount: 0,
      });
      renderSelectedTable();
      recalc();
    });
    renderCatalogPicker();
  }
  renderSelectedTable();
}

function renderJobStepper(job, pendingReqCount) {
  if (job.status === 'CANCELLED') {
    return `<div class="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">ใบงานนี้ถูกยกเลิกแล้ว</div>`;
  }
  const hasParts = (job.issuedParts || []).length > 0;
  let activeIdx = 0;
  if (job.status === 'COMPLETED') activeIdx = 5;
  else if (job.status === 'QC_PASSED') activeIdx = 4;
  else if (job.status === 'IN_PROGRESS') activeIdx = 2;
  else if (job.status === 'WAIT_PARTS' || pendingReqCount > 0) activeIdx = 1;
  else if (hasParts) activeIdx = 2;
  else activeIdx = 0;

  const steps = [
    { label: '1. เปิดใบงาน', sub: 'รับรถ' },
    { label: '2. เบิกอะไหล่', sub: pendingReqCount > 0 ? `รอจ่าย ${pendingReqCount}` : 'REQ → สต็อก' },
    { label: '3. ดำเนินการซ่อม', sub: 'ลงรายการบริการ' },
    { label: '4. ตรวจ QC', sub: 'ตรวจสอบงาน' },
    { label: '5. ออกบิลปิดงาน', sub: 'รับเงิน/เคลม' },
  ];

  return `
    <div class="grid grid-cols-5 gap-1.5">
      ${steps
        .map((st, idx) => {
          const done = idx < activeIdx;
          const current = idx === activeIdx;
          const cls = done
            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
            : current
            ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white shadow-sm'
            : 'bg-white border-slate-200 text-slate-400';
          return `
            <div class="rounded-lg border px-2 py-1.5 text-center transition ${cls}">
              <div class="text-[11px] font-bold truncate">${done ? '✓ ' : ''}${st.label}</div>
              <div class="text-[10px] truncate ${current ? 'text-blue-100' : 'opacity-75'}">${st.sub}</div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

export async function renderServiceJobs(container, { user, allowedMenus = [], routeParams = {} }) {
  let state = {
    jobType: '',
    status: '',
    statusGroup: '',
    assignedMechanicId: '',
    search: routeParams.search || '',
    page: 1,
    limit: 30,
  };
  let activeKpi = 'ALL'; // 'ACTIVE' | 'WAIT_PARTS' | 'QC_PASSED' | 'ALL'

  const canCreate =
    ['MANAGEMENT', 'MECHANIC', 'SALES', 'INSPECTION'].includes(user.role) ||
    allowedMenus.includes('service-jobs');
  const canDirectIssue = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  const canCreateRequisition =
    ['MANAGEMENT', 'MECHANIC', 'INSPECTION', 'INVENTORY'].includes(user.role) ||
    allowedMenus.includes('part-requisitions');
  const canQC = ['MANAGEMENT', 'INSPECTION'].includes(user.role);
  const canBill = ['MANAGEMENT', 'ACCOUNTING', 'SALES'].includes(user.role);

  const [custRes, catRes, mechRes] = await Promise.all([
    api.get('/api/customers', { limit: 200 }),
    api.get('/api/service-catalog', { activeOnly: 'true' }).catch(() => ({ data: [] })),
    api.get('/api/users/mechanics').catch(() => ({ data: [] })),
  ]);
  let customers = custRes.data || [];
  let serviceCatalog = catRes.data || [];
  let mechanics = mechRes.data || [];
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- KPI Quick-Filter Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button type="button" data-jkpi="ACTIVE" class="card p-4 text-left hover:border-blue-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-[#1D4ED8]">กำลังซ่อม / เปิดใหม่</span>
            <i data-lucide="wrench" class="w-4 h-4 text-[#1D4ED8]"></i>
          </div>
          <div id="jb-kpi-active" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-jkpi="WAIT_PARTS" class="card p-4 text-left hover:border-amber-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-amber-700">รออะไหล่ (ตามใบเบิก)</span>
            <i data-lucide="package-search" class="w-4 h-4 text-amber-500"></i>
          </div>
          <div id="jb-kpi-wait" class="font-display text-2xl font-bold text-amber-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-jkpi="QC_PASSED" class="card p-4 text-left hover:border-emerald-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-emerald-700">ผ่าน QC (รอออกบิล)</span>
            <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
          </div>
          <div id="jb-kpi-qc" class="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-jkpi="ALL" class="card p-4 text-left hover:border-slate-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-600">ใบงานทั้งหมด</span>
            <i data-lucide="clipboard-list" class="w-4 h-4 text-slate-400"></i>
          </div>
          <div id="jb-kpi-total" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
      </div>

      <!-- Status Stage Filter Pills -->
      <div id="job-stage-pills" class="flex flex-wrap items-center gap-1.5">
        ${[
          { v: '', l: 'ทั้งหมด' },
          { v: 'OPEN', l: 'รับรถใหม่' },
          { v: 'IN_PROGRESS', l: 'กำลังซ่อม/แต่ง' },
          { v: 'WAIT_PARTS', l: 'รออะไหล่' },
          { v: 'WAIT_CLAIM_APPROVAL', l: 'รอผลเคลม' },
          { v: 'QC_PASSED', l: 'ผ่าน QC / รอออกบิล' },
          { v: 'COMPLETED', l: 'ปิดงานแล้ว' },
        ]
          .map(
            (p) =>
              `<button type="button" data-jstage="${p.v}" class="filter-pill ${state.status === p.v ? 'active' : ''}">${p.l}</button>`
          )
          .join('')}
      </div>

      <!-- Instant Filter Bar (Zero Search Button) -->
      <div class="card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input id="job-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขใบงาน, ทะเบียน, ชื่อลูกค้า, เบอร์โทร, รุ่นรถ..." class="input-field w-72 max-w-full" />
          <select id="job-type" class="input-field w-36">
            <option value="">ทุกประเภทงาน</option>
            <option value="REPAIR">งานซ่อม</option>
            <option value="TUNING">งานแต่งรถ</option>
            <option value="CLAIM">งานเคลม</option>
          </select>
          <select id="job-status" class="input-field w-44">
            <option value="">ทุกสถานะ</option>
            <option value="OPEN">เปิดใบงาน</option>
            <option value="IN_PROGRESS">กำลังดำเนินการ</option>
            <option value="WAIT_PARTS">รออะไหล่</option>
            <option value="WAIT_CLAIM_APPROVAL">รอผลเคลม</option>
            <option value="QC_PASSED">QC ผ่าน (รอออกบิล)</option>
            <option value="COMPLETED">ปิดงานแล้ว</option>
          </select>
          <select id="job-mech" class="input-field w-44">
            <option value="">ช่างทุกคน</option>
            ${mechanics
              .map(
                (m) =>
                  `<option value="${m._id}">${escapeHtml(m.fullName)} (${escapeHtml(ROLE_LABELS[m.role] || m.role)})</option>`
              )
              .join('')}
          </select>
          ${
            ['MECHANIC', 'INSPECTION'].includes(user.role)
              ? `<button type="button" id="btn-my-jobs" class="btn-secondary btn-sm">เฉพาะงานของฉัน (<span id="jb-my-count">0</span>)</button>`
              : ''
          }
        </div>
        ${
          canCreate
            ? `<button type="button" id="btn-new-job" class="btn-primary">
                <i data-lucide="plus" class="w-4 h-4"></i> เปิดใบงานช่างใหม่
              </button>`
            : ''
        }
      </div>

      <div id="job-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#job-results');

  function syncActiveKpi() {
    container.querySelectorAll('[data-jstage]').forEach((b) => {
      b.classList.toggle('active', b.dataset.jstage === state.status && !state.statusGroup);
    });
    container.querySelectorAll('[data-jkpi]').forEach((btn) => {
      const active = btn.dataset.jkpi === activeKpi;
      btn.classList.toggle('ring-2', active);
      btn.classList.toggle('ring-[#1D4ED8]', active);
      btn.classList.toggle('bg-blue-50/30', active);
    });
    const myBtn = container.querySelector('#btn-my-jobs');
    if (myBtn) {
      const mine = state.assignedMechanicId === user._id;
      myBtn.classList.toggle('!bg-[#1D4ED8]', mine);
      myBtn.classList.toggle('!text-white', mine);
      myBtn.classList.toggle('!border-[#1D4ED8]', mine);
    }
  }

  async function load() {
    const seq = ++reqSeq;
    syncActiveKpi();
    const res = await api.get('/api/service-jobs', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];
    const sum = res.summary || {};

    container.querySelector('#jb-kpi-active').textContent = fmtInt(sum.active || 0);
    container.querySelector('#jb-kpi-wait').textContent = fmtInt(sum.waitParts || 0);
    container.querySelector('#jb-kpi-qc').textContent = fmtInt(sum.qcPassed || 0);
    container.querySelector('#jb-kpi-total').textContent = fmtInt(sum.total || 0);
    const myCnt = container.querySelector('#jb-my-count');
    if (myCnt) myCnt.textContent = fmtInt(sum.myActive || 0);

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่ใบงาน</th>
              <th>ลูกค้า / รถ</th>
              <th>ประเภท / ช่าง</th>
              <th>งานบริการ &amp; ใบเบิกอะไหล่</th>
              <th class="text-right">ยอดสุทธิ</th>
              <th>สถานะ</th>
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((j) => {
                      const rs = j.requisitionSummary || { pending: 0, issued: 0, total: 0 };
                      const ctaLabel =
                        j.status === 'QC_PASSED' && canBill
                          ? 'ออกบิลปิดงาน'
                          : canQC && !['COMPLETED', 'CANCELLED', 'QC_PASSED'].includes(j.status) && rs.pending === 0
                          ? 'เปิด / ตรวจ QC'
                          : 'จัดการใบงาน';
                      const ctaCls =
                        j.status === 'QC_PASSED' && canBill ? 'btn-emerald' : 'btn-primary';
                      return `
              <tr class="${j.status === 'WAIT_PARTS' ? 'bg-amber-50/25' : ''}">
                <td class="whitespace-nowrap">
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(j.jobNo)}</div>
                  <div class="text-[11px] text-slate-500">${fmtDate(j.createdAt)}</div>
                </td>
                <td>
                  <div class="font-semibold text-slate-900">${escapeHtml(j.customerId?.fullName)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(j.vehicleInfo?.brand)} ${escapeHtml(j.vehicleInfo?.model)} • <strong>${escapeHtml(j.vehicleInfo?.licensePlate || '-')}</strong>${j.vehicleInfo?.licenseProvince ? ` (${escapeHtml(j.vehicleInfo.licenseProvince)})` : ''}</div>
                </td>
                <td class="text-xs whitespace-nowrap">
                  <div class="font-semibold">${DOC_TYPE_LABELS[j.jobType]}</div>
                  ${j.jobType === 'CLAIM' ? `<div class="text-amber-700">${escapeHtml(CLAIM_LABELS[j.claimCategory] || '')}</div>` : ''}
                  <div class="text-slate-500 mt-0.5">ช่าง: <span class="font-medium text-slate-700">${escapeHtml(j.assignedMechanicId?.fullName || 'ยังไม่ระบุ')}</span></div>
                </td>
                <td class="text-xs text-slate-700 max-w-xs">
                  <div class="truncate">${escapeHtml(j.symptomOrRequest)}</div>
                  <div class="flex flex-wrap items-center gap-1 mt-1">
                    ${
                      (j.laborItems || []).length
                        ? `<span class="px-1.5 py-0.5 rounded bg-blue-50 text-[#1D4ED8] border border-blue-200 text-[10px] font-semibold">บริการ ${j.laborItems.length} รายการ</span>`
                        : ''
                    }
                    ${
                      rs.pending > 0
                        ? `<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">ใบเบิกรอจ่าย ${rs.pending}</span>`
                        : ''
                    }
                    ${
                      rs.issued > 0
                        ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">เบิกแล้ว ${rs.issued}</span>`
                        : ''
                    }
                  </div>
                </td>
                <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(j.totalAmount)}</td>
                <td class="whitespace-nowrap">${statusBadge(j.status)}</td>
                <td class="text-right whitespace-nowrap space-x-1">
                  <button type="button" data-open-job="${j._id}" class="${ctaCls} btn-sm">${ctaLabel}</button>
                  <button type="button" data-print-job="${j._id}" class="btn-secondary btn-sm" title="พิมพ์ใบงานช่าง A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                </td>
              </tr>
            `;
                    })
                    .join('')
                : `<tr><td colspan="7" class="text-center py-10 text-slate-400">ไม่พบใบงานศูนย์บริการตามเงื่อนไขที่เลือก</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
    `;

    resultsBox.querySelectorAll('[data-open-job]').forEach((b) => {
      b.onclick = () => openJobDetailModal(b.dataset.openJob);
    });
    resultsBox.querySelectorAll('[data-print-job]').forEach((b) => {
      b.onclick = () => openPrintWindow('SERVICE_JOB', b.dataset.printJob);
    });
    resultsBox.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        state.page = Number(b.dataset.page);
        load();
      };
    });
    refreshIcons();
  }

  container.querySelectorAll('[data-jstage]').forEach((btn) => {
    btn.onclick = () => {
      state.status = btn.dataset.jstage;
      state.statusGroup = '';
      state.page = 1;
      activeKpi = state.status === 'WAIT_PARTS' || state.status === 'QC_PASSED' ? state.status : 'ALL';
      const sel = container.querySelector('#job-status');
      if (sel) sel.value = state.status;
      load();
    };
  });

  container.querySelectorAll('[data-jkpi]').forEach((btn) => {
    btn.onclick = () => {
      activeKpi = btn.dataset.jkpi;
      state.page = 1;
      if (activeKpi === 'ACTIVE') {
        state.status = '';
        state.statusGroup = 'ACTIVE';
        container.querySelector('#job-status').value = '';
      } else if (activeKpi === 'WAIT_PARTS' || activeKpi === 'QC_PASSED') {
        state.status = activeKpi;
        state.statusGroup = '';
        container.querySelector('#job-status').value = activeKpi;
      } else {
        state.status = '';
        state.statusGroup = '';
        container.querySelector('#job-status').value = '';
      }
      load();
    };
  });

  bindLiveSearch(container.querySelector('#job-search'), (val) => {
    state.search = val;
    state.page = 1;
    load();
  });
  container.querySelector('#job-type').addEventListener('change', (e) => {
    state.jobType = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#job-status').addEventListener('change', (e) => {
    state.status = e.target.value;
    state.statusGroup = '';
    activeKpi = state.status === 'WAIT_PARTS' || state.status === 'QC_PASSED' ? state.status : 'ALL';
    state.page = 1;
    load();
  });
  container.querySelector('#job-mech').addEventListener('change', (e) => {
    state.assignedMechanicId = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#btn-my-jobs')?.addEventListener('click', () => {
    state.assignedMechanicId = state.assignedMechanicId === user._id ? '' : user._id;
    container.querySelector('#job-mech').value = state.assignedMechanicId;
    state.page = 1;
    load();
  });
  container.querySelector('#btn-new-job')?.addEventListener('click', openNewJobModal);

  /**
   * POP-UP เปิดใบงานช่างใหม่ (3 ขั้นตอนสั้นกระชับ + ค้นหาลูกค้าแบบพิมพ์ทันที + ปุ่มเปิดแล้วออกใบเบิกอะไหล่ต่อทันที)
   */
  async function openNewJobModal() {
    try {
      const [freshCust, freshCat, freshMech] = await Promise.all([
        api.get('/api/customers', { limit: 200 }),
        api.get('/api/service-catalog', { activeOnly: 'true' }),
        api.get('/api/users/mechanics'),
      ]);
      customers = freshCust.data || [];
      serviceCatalog = freshCat.data || [];
      mechanics = freshMech.data || mechanics;
    } catch {
      // keep cache
    }

    let selectedCustomer = null;
    let selectedJobType = 'REPAIR';
    let cardExtras = {
      fullNameEn: '',
      gender: '',
      birthdate: '',
      cardIssueDate: '',
      cardExpiryDate: '',
    };
    const draftLaborItems = [];
    const defaultMechId = user.role === 'MECHANIC' ? user._id : '';

    openModal({
      title: 'เปิดใบงานช่างใหม่ (Job Card)',
      subtitle: 'ทำตาม 3 ขั้นตอน: 1) ข้อมูลลูกค้า/อ่านบัตร  2) ข้อมูลรถและอาการ  3) เลือกรายการบริการพร้อมราคา',
      size: 'xl',
      bodyHtml: `
        <form id="new-job-form" class="space-y-4 text-sm">
          <!-- ขั้นที่ 1: ลูกค้า & อ่านบัตรประชาชน -->
          <div class="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">1</span>
                <div>
                  <div class="font-display font-semibold text-slate-900">ข้อมูลลูกค้า</div>
                  <div id="nj-sc-status" class="text-[11px] text-slate-500">เสียบบัตรประชาชนแล้วกดอ่านบัตร หรือพิมพ์ค้นหาสมาชิกเดิม (${escapeHtml(getSmartCardAgentUrl())})</div>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button type="button" id="nj-btn-read-sc" class="btn-primary btn-sm">
                  <i data-lucide="scan-line" class="w-4 h-4"></i> อ่านบัตรประชาชน
                </button>
                <button type="button" id="nj-quick-add-cust" class="btn-secondary btn-sm">
                  <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> เพิ่มสมาชิกเต็ม
                </button>
              </div>
            </div>

            <!-- Live Searchable Member Picker -->
            <div class="relative">
              <input
                type="text"
                id="nj-cust-search"
                autocomplete="off"
                placeholder="พิมพ์ค้นหาสมาชิกเดิมด้วยชื่อ, เบอร์โทร หรือเลขบัตร 13 หลัก..."
                class="input-field bg-white text-xs pr-8"
              />
              <button type="button" id="nj-cust-clear" class="hidden absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700">&times;</button>
              <div id="nj-cust-menu" class="hidden absolute left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl z-50 py-1 text-xs"></div>
            </div>

            <!-- SmartCard Preview -->
            <div id="nj-sc-preview" class="hidden rounded-lg bg-white border border-blue-200 p-2.5 flex flex-wrap sm:flex-nowrap items-start gap-3">
              <div id="nj-sc-photo" class="w-14 h-16 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                <i data-lucide="user" class="w-6 h-6 text-slate-300"></i>
              </div>
              <div class="flex-1 min-w-0 space-y-0.5 text-xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div id="nj-sc-name" class="font-display font-bold text-slate-900 truncate"></div>
                  <span id="nj-sc-exp" class="px-2 py-0.5 rounded-full text-[10px] font-semibold"></span>
                </div>
                <div class="text-slate-600 tabular-nums">
                  เลขบัตร: <strong id="nj-sc-cid"></strong> • <span id="nj-sc-birth"></span>
                </div>
                <div id="nj-sc-member-note" class="text-[11px] text-emerald-700 font-medium"></div>
              </div>
            </div>

            <!-- Primary 3 Customer Inputs -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white p-3 rounded-lg border border-slate-200">
              <div>
                <label class="form-label text-xs">ชื่อ-นามสกุลลูกค้า *</label>
                <input name="custFullName" required class="input-field text-xs" placeholder="เช่น นายสมชาย ใจดี" />
              </div>
              <div>
                <label class="form-label text-xs">เบอร์โทรศัพท์ *</label>
                <input name="custPhone" required class="input-field text-xs tabular-nums" placeholder="08x-xxx-xxxx" />
              </div>
              <div>
                <label class="form-label text-xs">เลขบัตรประชาชน *</label>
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
                    <select id="nj-ref-src" name="custReferralSource" class="input-field text-xs">
                      <option value="">-- ไม่ระบุ --</option>
                      ${REFERRAL_SOURCES.map((src) => `<option value="${escapeHtml(src)}">${escapeHtml(src)}</option>`).join('')}
                    </select>
                  </div>
                  <div id="nj-ref-note-wrap" class="hidden sm:col-span-3">
                    <label class="form-label text-xs">รายละเอียดผู้แนะนำ / ช่องทางเพิ่มเติม</label>
                    <input name="custReferralNote" class="input-field text-xs" placeholder="ระบุรายละเอียด..." />
                  </div>
                </div>
              </details>
            </div>

            <!-- Previous Vehicle Quick-Fill (appears when existing customer has prior jobs) -->
            <div id="nj-prev-vehicles" class="hidden flex flex-wrap items-center gap-1.5 text-xs"></div>
          </div>

          <!-- ขั้นที่ 2: ประเภทงาน & ข้อมูลรถ -->
          <div class="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">2</span>
                <span class="font-display font-semibold text-slate-900">ประเภทงาน &amp; ข้อมูลรถ</span>
              </div>
              <div class="flex items-center gap-2">
                <span class="text-xs text-slate-500">ช่างผู้รับผิดชอบ:</span>
                <select name="assignedMechanicId" class="input-field py-1 text-xs w-48">
                  <option value="">-- เลือกช่าง --</option>
                  ${mechanics
                    .map(
                      (m) =>
                        `<option value="${m._id}" ${String(m._id) === String(defaultMechId) ? 'selected' : ''}>${escapeHtml(m.fullName)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>

            <!-- Job Type 3 Big Pills -->
            <div class="grid grid-cols-3 gap-2" id="nj-type-pills">
              <button type="button" data-jtype="REPAIR" class="px-3 py-2 rounded-lg border text-xs font-semibold transition flex items-center justify-center gap-1.5">
                <i data-lucide="wrench" class="w-4 h-4"></i> งานซ่อม / เช็กระยะ
              </button>
              <button type="button" data-jtype="TUNING" class="px-3 py-2 rounded-lg border text-xs font-semibold transition flex items-center justify-center gap-1.5">
                <i data-lucide="sparkles" class="w-4 h-4"></i> งานแต่ง / ชุดแต่ง
              </button>
              <button type="button" data-jtype="CLAIM" class="px-3 py-2 rounded-lg border text-xs font-semibold transition flex items-center justify-center gap-1.5">
                <i data-lucide="shield-check" class="w-4 h-4"></i> งานเคลม
              </button>
            </div>

            <!-- Claim Extra Fields (shown ONLY when CLAIM is selected) -->
            <div id="nj-claim-wrap" class="hidden grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-amber-50/70 border border-amber-200">
              <div>
                <label class="form-label text-xs">หมวดงานเคลม *</label>
                <select name="claimCategory" class="input-field bg-white text-xs">
                  <option value="OEM_HONDA_YAMAHA">เคลมศูนย์ Honda / Yamaha</option>
                  <option value="INSURANCE">เคลมบริษัทประกันภัย</option>
                  <option value="SHOP_WARRANTY">รับประกันร้าน BW MOTOR</option>
                </select>
              </div>
              <div>
                <label class="form-label text-xs">เลขที่อ้างอิงเคลม (ถ้ามี)</label>
                <input name="claimReferenceNo" class="input-field bg-white text-xs" placeholder="เลขใบเคลมประกัน / ศูนย์" />
              </div>
            </div>

            <!-- Vehicle Info Compact Grid -->
            <div class="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              <div>
                <label class="form-label text-xs">ยี่ห้อ *</label>
                <select name="brand" class="input-field text-xs">
                  <option value="HONDA">HONDA</option>
                  <option value="YAMAHA">YAMAHA</option>
                  <option value="OTHER">ยี่ห้ออื่น</option>
                </select>
              </div>
              <div class="col-span-2">
                <label class="form-label text-xs">รุ่นรถ *</label>
                <input name="model" required class="input-field text-xs" placeholder="เช่น PCX 160, Wave 125i, NMAX" />
              </div>
              <div>
                <label class="form-label text-xs">ทะเบียนรถ</label>
                <input name="licensePlate" class="input-field text-xs" placeholder="1กข 1234" />
              </div>
              <div class="col-span-2">
                <label class="form-label text-xs">จังหวัดป้ายทะเบียน</label>
                ${renderProvincePicker({ name: 'licenseProvince', placeholder: 'เลือก/ค้นหาจังหวัด...' })}
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
              <div class="sm:col-span-4 space-y-1.5">
                <label class="form-label text-xs">อาการแจ้งซ่อม / ความต้องการของลูกค้า *</label>
                <input id="nj-symptom" name="symptomOrRequest" required class="input-field text-xs" placeholder="พิมพ์อาการ หรือแตะปุ่มลัดด้านล่าง..." />
                <div class="flex flex-wrap gap-1">
                  ${QUICK_SYMPTOMS.map(
                    (sym) =>
                      `<button type="button" data-qsym="${escapeHtml(sym)}" class="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 hover:bg-blue-50 hover:text-[#1D4ED8] text-slate-600 border border-slate-200 transition">+ ${escapeHtml(sym)}</button>`
                  ).join('')}
                </div>
              </div>
              <div>
                <label class="form-label text-xs">เลขไมล์ (กม.)</label>
                <input type="number" name="mileage" value="0" min="0" class="input-field text-xs tabular-nums" />
              </div>
              <div>
                <label class="form-label text-xs">VIN (ไม่บังคับ)</label>
                <input name="vin" class="input-field text-xs uppercase tabular-nums" placeholder="ถ้ามี" />
              </div>
            </div>
          </div>

          <!-- ขั้นที่ 3: รายการบริการ & ราคา -->
          <div class="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">3</span>
                <span class="font-display font-semibold text-slate-900">รายการที่ให้บริการ &amp; ระบบราคาค่าบริการ</span>
              </div>
              <span class="text-[11px] text-slate-500">แตะเลือกบริการเพื่อดึงราคาอัตโนมัติ (เพิ่ม/แก้ไขภายหลังได้)</span>
            </div>
            <div id="nj-service-selector"></div>
            <div class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#0F172A] text-white text-xs tabular-nums">
              <div class="flex items-center gap-2">
                <span>ส่วนลดค่าบริการ (บาท):</span>
                <input type="number" id="nj-discount" name="discountAmount" min="0" value="0" class="w-24 px-2 py-1 rounded bg-white text-slate-900 text-right font-semibold" />
              </div>
              <div class="text-right">
                <div class="text-slate-300">ยอดค่าบริการสุทธิ (ไม่รวมอะไหล่เบิกเพิ่ม)</div>
                <div id="nj-price-total" class="text-lg font-display font-bold text-emerald-400">฿0.00</div>
                <div id="nj-price-baht" class="text-[11px] text-slate-300"></div>
              </div>
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        ${
          canCreateRequisition
            ? `<button type="submit" form="new-job-form" id="nj-submit-and-req" class="btn-emerald">
                <i data-lucide="clipboard-plus" class="w-4 h-4"></i> เปิดใบงาน + ออกใบเบิกอะไหล่ต่อทันที
              </button>`
            : ''
        }
        <button type="submit" form="new-job-form" id="nj-submit-btn" class="btn-primary">
          <i data-lucide="wrench" class="w-4 h-4"></i> เปิดใบงานช่าง
        </button>
      `,
      onMount(overlay, close) {
        bindProvincePickers(overlay);
        const form = overlay.querySelector('#new-job-form');
        const custSearchInp = overlay.querySelector('#nj-cust-search');
        const custClearBtn = overlay.querySelector('#nj-cust-clear');
        const custMenu = overlay.querySelector('#nj-cust-menu');
        const prevVehBox = overlay.querySelector('#nj-prev-vehicles');
        const readBtn = overlay.querySelector('#nj-btn-read-sc');
        const statusEl = overlay.querySelector('#nj-sc-status');
        const previewBox = overlay.querySelector('#nj-sc-preview');
        const photoWrap = overlay.querySelector('#nj-sc-photo');
        const memberNoteEl = overlay.querySelector('#nj-sc-member-note');
        const refSel = overlay.querySelector('#nj-ref-src');
        const refNoteWrap = overlay.querySelector('#nj-ref-note-wrap');
        const claimWrap = overlay.querySelector('#nj-claim-wrap');
        const discountInp = overlay.querySelector('#nj-discount');
        const symptomInp = overlay.querySelector('#nj-symptom');

        const setField = (name, val) => {
          const el = form.querySelector(`[name="${name}"]`);
          if (el && val !== undefined && val !== null) el.value = val;
        };

        function syncRefNote() {
          refNoteWrap.classList.toggle('hidden', !REFERRAL_DETAIL_SOURCES.has(refSel.value));
        }
        refSel.addEventListener('change', syncRefNote);

        // Job Type Pills
        function renderJobTypePills() {
          overlay.querySelectorAll('[data-jtype]').forEach((btn) => {
            const active = btn.dataset.jtype === selectedJobType;
            btn.className = `px-3 py-2 rounded-lg border text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              active
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
            }`;
          });
          claimWrap.classList.toggle('hidden', selectedJobType !== 'CLAIM');
        }
        overlay.querySelectorAll('[data-jtype]').forEach((btn) => {
          btn.onclick = () => {
            selectedJobType = btn.dataset.jtype;
            renderJobTypePills();
          };
        });
        renderJobTypePills();

        // Quick Symptom Chips
        overlay.querySelectorAll('[data-qsym]').forEach((btn) => {
          btn.onclick = () => {
            const txt = btn.dataset.qsym;
            const cur = symptomInp.value.trim();
            if (!cur) symptomInp.value = txt;
            else if (!cur.includes(txt)) symptomInp.value = `${cur}, ${txt}`;
            symptomInp.focus();
          };
        });

        // Previous vehicle quick-fill for returning customer
        async function loadCustomerPrevVehicles(custId) {
          prevVehBox.classList.add('hidden');
          prevVehBox.innerHTML = '';
          if (!custId) return;
          try {
            const res = await api.get('/api/service-jobs', { customerId: custId, limit: 5 });
            const seen = new Set();
            const uniqueVehs = [];
            for (const j of res.data || []) {
              const v = j.vehicleInfo || {};
              const key = `${v.brand}|${v.model}|${v.licensePlate}`.toUpperCase();
              if (!v.model || seen.has(key)) continue;
              seen.add(key);
              uniqueVehs.push(v);
              if (uniqueVehs.length >= 3) break;
            }
            if (!uniqueVehs.length) return;
            prevVehBox.innerHTML = `
              <span class="text-slate-500 font-medium">รถเดิมของลูกค้า:</span>
              ${uniqueVehs
                .map(
                  (v, idx) => `
                <button type="button" data-prev-veh="${idx}" class="px-2.5 py-1 rounded-full bg-white border border-blue-200 text-[#1D4ED8] hover:bg-blue-50 font-semibold transition">
                  ใช้ ${escapeHtml(v.brand)} ${escapeHtml(v.model)}${v.licensePlate ? ` (${escapeHtml(v.licensePlate)})` : ''}
                </button>
              `
                )
                .join('')}
            `;
            prevVehBox.classList.remove('hidden');
            prevVehBox.querySelectorAll('[data-prev-veh]').forEach((b) => {
              b.onclick = () => {
                const v = uniqueVehs[Number(b.dataset.prevVeh)];
                if (!v) return;
                setField('brand', v.brand || 'HONDA');
                setField('model', v.model || '');
                setField('licensePlate', v.licensePlate || '');
                setField('licenseProvince', v.licenseProvince || '');
                setField('vin', v.vin || '');
                toast(`ดึงข้อมูลรถ ${v.brand} ${v.model} เรียบร้อยแล้ว`);
              };
            });
          } catch {
            // ignore
          }
        }

        function resetCardExtras() {
          cardExtras = {
            fullNameEn: '',
            gender: '',
            birthdate: '',
            cardIssueDate: '',
            cardExpiryDate: '',
          };
        }

        function applyCustomer(cust, { hideCardPreview = true } = {}) {
          if (hideCardPreview) previewBox.classList.add('hidden');
          selectedCustomer = cust || null;
          if (!cust) {
            resetCardExtras();
            prevVehBox.classList.add('hidden');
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
          loadCustomerPrevVehicles(cust._id);
        }

        // Live searchable member dropdown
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
            custMenu.innerHTML = `<div class="px-3 py-2.5 text-center text-slate-400">ไม่พบสมาชิกเดิม — กรอกข้อมูลด้านล่างหรือกดอ่านบัตรประชาชนเพื่อสร้างใหม่</div>`;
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
                if (found) applyCustomer(found, { hideCardPreview: true });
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
          previewBox.classList.add('hidden');
          prevVehBox.classList.add('hidden');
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
          applyCustomer(null, { hideCardPreview: true });
          setField('custFullName', '');
          setField('custPhone', '');
          setField('custIdCard', '');
          setField('custAddress', '');
          custSearchInp.focus();
        });

        overlay.querySelector('#nj-quick-add-cust')?.addEventListener('click', () => {
          openCustomerFormModal({
            onSaved: (saved) => {
              if (!saved?._id) return;
              const idx = customers.findIndex((c) => c._id === saved._id);
              if (idx >= 0) customers[idx] = saved;
              else customers.unshift(saved);
              applyCustomer(saved, { hideCardPreview: true });
            },
            onSelectExisting: (existing) => {
              if (!existing?._id) return;
              if (customers.findIndex((c) => c._id === existing._id) < 0) customers.unshift(existing);
              applyCustomer(existing, { hideCardPreview: true });
            },
          });
        });

        readBtn?.addEventListener('click', async () => {
          readBtn.disabled = true;
          readBtn.innerHTML = `<span class="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span><span>กำลังอ่านบัตร...</span>`;
          statusEl.textContent = 'กำลังอ่านข้อมูลจากบัตรประชาชนลูกค้า (ห้ามดึงบัตรออก)...';
          statusEl.className = 'text-[11px] text-[#1D4ED8] font-medium';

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

            if (card.photo) {
              photoWrap.innerHTML = `<img src="${card.photo}" alt="รูปถ่ายบัตรประชาชน" class="w-full h-full object-cover" />`;
            } else {
              photoWrap.innerHTML = `<i data-lucide="user" class="w-6 h-6 text-slate-300"></i>`;
            }
            overlay.querySelector('#nj-sc-name').textContent = card.fullName || '-';
            overlay.querySelector('#nj-sc-cid').textContent = formatThaiId(card.citizenId) || '-';
            const age = calcAgeFromIso(card.birthdate);
            overlay.querySelector('#nj-sc-birth').textContent = `${card.gender || '-'} • ${formatThaiBeDate(card.birthdate)}${age !== null ? ` (${age} ปี)` : ''}`;

            const expBadge = overlay.querySelector('#nj-sc-exp');
            if (card.cardExpiryDate) {
              const expired = isCardExpired(card.cardExpiryDate);
              expBadge.textContent = expired
                ? `บัตรหมดอายุ (${formatThaiBeDate(card.cardExpiryDate)})`
                : `หมดอายุ ${formatThaiBeDate(card.cardExpiryDate)}`;
              expBadge.className = expired
                ? 'px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 border border-rose-200'
                : 'px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200';
            } else {
              expBadge.textContent = 'อ่านบัตรสำเร็จ';
              expBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700';
            }
            previewBox.classList.remove('hidden');

            selectedCustomer = null;
            memberNoteEl.textContent = 'ลูกค้าใหม่ — ระบบจะบันทึกเป็นสมาชิกให้อัตโนมัติเมื่อเปิดใบงานช่าง';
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
                  memberNoteEl.textContent = `พบเป็นสมาชิกเดิมแล้ว (${matched.fullName}) — อัปเดตข้อมูลตามบัตรให้อัตโนมัติ`;
                  loadCustomerPrevVehicles(matched._id);
                }
              } catch {
                // ignore
              }
            }

            statusEl.textContent = 'อ่านบัตรประชาชนสำเร็จ — ตรวจสอบและกรอกเบอร์โทรศัพท์ลูกค้า';
            statusEl.className = 'text-[11px] text-emerald-700 font-semibold';
            toast('อ่านบัตรประชาชนลูกค้าสำเร็จ', 'success');

            const phoneInp = form.querySelector('[name="custPhone"]');
            if (phoneInp && !phoneInp.value.trim()) phoneInp.focus();
          } catch (err) {
            statusEl.textContent = err.message || 'ไม่สามารถอ่านบัตรประชาชนได้';
            statusEl.className = 'text-[11px] text-rose-700 font-medium';
            toast(err.message || 'ไม่สามารถอ่านบัตรประชาชนได้', 'error');
          } finally {
            readBtn.disabled = false;
            readBtn.innerHTML = `<i data-lucide="scan-line" class="w-4 h-4"></i> อ่านบัตรประชาชน`;
            refreshIcons();
          }
        });

        function updatePriceSummary() {
          const sum = draftLaborItems.reduce((s, l) => s + Number(l.amount || 0), 0);
          const disc = Math.max(0, Number(discountInp.value || 0));
          const net = Math.max(0, sum - disc);
          overlay.querySelector('#nj-price-total').textContent = `฿${fmtMoney(net)}`;
          overlay.querySelector('#nj-price-baht').textContent = net > 0 ? `(${bahtText(net)})` : '';
        }

        mountServiceSelector({
          container: overlay.querySelector('#nj-service-selector'),
          catalog: serviceCatalog,
          laborItems: draftLaborItems,
          disabled: false,
          onChange: updatePriceSummary,
        });
        discountInp.addEventListener('input', updatePriceSummary);
        updatePriceSummary();

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const openReqAfter = e.submitter?.id === 'nj-submit-and-req';
          const fd = new FormData(e.target);
          const custFullName = String(fd.get('custFullName') || '').trim();
          const custPhone = String(fd.get('custPhone') || '').trim();
          const custIdCard = String(fd.get('custIdCard') || '').trim();
          const custAddress = String(fd.get('custAddress') || '').trim();
          const custRefSrc = String(fd.get('custReferralSource') || '').trim();
          const custRefNote = REFERRAL_DETAIL_SOURCES.has(custRefSrc)
            ? String(fd.get('custReferralNote') || '').trim()
            : '';

          const submitBtn = overlay.querySelector('#nj-submit-btn');
          const submitReqBtn = overlay.querySelector('#nj-submit-and-req');
          if (submitBtn) submitBtn.disabled = true;
          if (submitReqBtn) submitReqBtn.disabled = true;

          try {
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
              note: targetCust?.note || 'ลูกค้าศูนย์บริการ / ซ่อมรถ',
            };

            const savedCustRes = targetCust?._id
              ? await api.put(`/api/customers/${targetCust._id}`, custPayload)
              : await api.post('/api/customers', custPayload);
            const customerId = savedCustRes.data?._id;
            if (!customerId) throw new Error('ไม่สามารถบันทึกข้อมูลลูกค้าได้');

            const cleanLabor = draftLaborItems.filter((l) => String(l.description || '').trim());
            const r = await api.post('/api/service-jobs', {
              jobType: selectedJobType,
              claimCategory: selectedJobType === 'CLAIM' ? fd.get('claimCategory') || 'OEM_HONDA_YAMAHA' : 'NONE',
              claimReferenceNo: selectedJobType === 'CLAIM' ? fd.get('claimReferenceNo') || '' : '',
              customerId,
              assignedMechanicId: fd.get('assignedMechanicId') || null,
              vehicleInfo: {
                brand: fd.get('brand'),
                model: fd.get('model'),
                licensePlate: fd.get('licensePlate'),
                licenseProvince: String(fd.get('licenseProvince') || '').trim(),
                vin: fd.get('vin'),
                mileage: Number(fd.get('mileage') || 0),
              },
              symptomOrRequest: fd.get('symptomOrRequest'),
              laborItems: cleanLabor,
              discountAmount: Number(fd.get('discountAmount') || 0),
            });
            toast(r.message);
            close();
            load();
            const createdJob = r.data;
            if (createdJob?._id) {
              if (openReqAfter) {
                const vLabel = `${createdJob.vehicleInfo?.brand || ''} ${createdJob.vehicleInfo?.model || ''} ${
                  createdJob.vehicleInfo?.licensePlate ? `(${createdJob.vehicleInfo.licensePlate})` : ''
                }`.trim();
                openPartRequisitionModal({
                  refType: 'SERVICE_JOB',
                  serviceJobId: createdJob._id,
                  refDocNo: createdJob.jobNo,
                  vehicleLabel: vLabel,
                  lockRef: true,
                  onSaved: () => {
                    load();
                    openJobDetailModal(createdJob._id, 'parts');
                  },
                });
              } else {
                openJobDetailModal(createdJob._id);
              }
            }
          } catch (err) {
            toast(err.message, 'error');
            if (submitBtn) submitBtn.disabled = false;
            if (submitReqBtn) submitReqBtn.disabled = false;
          }
        });
      },
    });
  }

  /**
   * POP-UP จัดการใบงานช่าง (5-Step Stepper + แท็บ 3 หมวด ไม่ต้อง Scroll ยาว + แถบสรุปราคาถาวร)
   */
  async function openJobDetailModal(id, initialTab = null) {
    const [res, catRes, freshMech] = await Promise.all([
      api.get(`/api/service-jobs/${id}`),
      api.get('/api/service-catalog', { activeOnly: 'true' }).catch(() => ({ data: serviceCatalog })),
      api.get('/api/users/mechanics').catch(() => ({ data: mechanics })),
    ]);
    const j = res.data;
    serviceCatalog = catRes.data || serviceCatalog;
    mechanics = freshMech.data || mechanics;
    const isClosed = ['COMPLETED', 'CANCELLED'].includes(j.status);
    let beforePhotos = [...(j.beforePhotos || [])];
    let afterPhotos = [...(j.afterPhotos || [])];
    let laborItems = (j.laborItems || []).map((l) => ({
      serviceCatalogId: l.serviceCatalogId || null,
      code: l.code || '',
      category: l.category || '',
      description: l.description,
      qty: l.qty || 1,
      unitPrice: l.unitPrice !== undefined && l.unitPrice > 0 ? l.unitPrice : l.amount,
      amount: l.amount,
    }));
    const requisitions = j.requisitions || [];
    const pendingReqCount = requisitions.filter((r) => r.status === 'PENDING').length;
    const vehicleLabel = `${j.vehicleInfo?.brand || ''} ${j.vehicleInfo?.model || ''} ${
      j.vehicleInfo?.licensePlate ? `(${j.vehicleInfo.licensePlate}${j.vehicleInfo?.licenseProvince ? ' ' + j.vehicleInfo.licenseProvince : ''})` : ''
    }`.trim();

    // Pick smartest default tab for the user's role & current state
    let activeTab =
      initialTab ||
      (canDirectIssue && pendingReqCount > 0 ? 'parts' : 'services');
    let isDirty = false;

    const { overlay, close } = openModal({
      title: `ใบงานช่าง — ${j.jobNo}`,
      subtitle: `${DOC_TYPE_LABELS[j.jobType]} • ${j.customerId?.fullName || '-'} (${j.customerId?.phone || '-'}) • ${vehicleLabel}`,
      size: 'full',
      bodyHtml: `
        <div class="space-y-3.5 text-sm">
          <!-- 5-Step Workflow Progress Bar -->
          ${renderJobStepper(j, pendingReqCount)}

          <!-- Smart Next-Action & Quick Tools Bar -->
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200">
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span>${statusBadge(j.status)}</span>
              ${
                pendingReqCount > 0
                  ? `<span class="px-2.5 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-800 border border-amber-300">มีใบเบิกอะไหล่รอจ่าย ${pendingReqCount} ใบ</span>`
                  : ''
              }
              ${j.billedDocId ? `<span class="text-emerald-700 font-semibold">ออกบิลแล้ว: ${escapeHtml(j.billedDocId.docNo)}</span>` : ''}
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              ${
                !isClosed && j.status !== 'QC_PASSED' && canCreateRequisition
                  ? `<button type="button" id="jb-new-req" class="btn-primary btn-sm"><i data-lucide="clipboard-plus" class="w-4 h-4"></i> ออกใบเบิกอะไหล่ (REQ)</button>`
                  : ''
              }
              <button type="button" id="jb-print" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบงาน A4</button>
              ${j.billedDocId && j.billedDocId.docType === 'TAX_INV_RECEIPT' ? `<button type="button" id="jb-print-bill" class="btn-secondary btn-sm">พิมพ์ใบเสร็จ</button>` : ''}
            </div>
          </div>

          <!-- Billing Banner (immediately visible at top when QC_PASSED!) -->
          ${
            j.status === 'QC_PASSED' && canBill
              ? `
          <form id="jb-bill-form" class="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-display font-semibold text-emerald-900 flex items-center gap-1.5">
                <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
                ผ่าน QC แล้ว — พร้อมออกบิลปิดใบงาน (ยอดรวม ฿${fmtMoney(j.totalAmount)})
              </div>
              <span class="text-[11px] text-emerald-700">หากแก้ไขบริการหรือส่วนลดด้านล่าง กรุณากด "บันทึกใบงานช่าง" ก่อนออกบิล</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <div>
                <label class="text-xs font-semibold text-slate-700">ออกเอกสารเป็น</label>
                <select name="billAs" class="input-field bg-white text-xs">
                  <option value="TAX_INV_RECEIPT">ใบกำกับภาษี/ใบเสร็จรับเงิน</option>
                  ${j.jobType === 'CLAIM' && ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) ? '<option value="AR_CLAIM">ตั้งลูกหนี้เคลม (AR_CLAIM)</option>' : ''}
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-700">ช่องทางชำระ</label>
                <select name="paymentMethod" class="input-field bg-white text-xs">
                  <option value="CASH">เงินสด</option>
                  <option value="QR">QR PromptPay</option>
                  <option value="TRANSFER">โอนธนาคาร</option>
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-700">โหมด VAT</label>
                <select name="vatMode" class="input-field bg-white text-xs">
                  <option value="INCLUSIVE">รวม VAT 7%</option>
                  <option value="NO_VAT">ไม่มี VAT</option>
                </select>
              </div>
              <button type="submit" class="btn-emerald">ออกบิลและปิดใบงาน</button>
            </div>
          </form>
          `
              : ''
          }

          <!-- Always-Visible Compact Price Summary Strip -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 px-4 py-2.5 rounded-xl bg-[#0F172A] text-white text-xs tabular-nums items-center">
            <div>
              <span class="text-slate-400 block text-[11px]">ค่าอะไหล่ (${(j.issuedParts || []).length} รายการ)</span>
              <strong class="text-sm">฿${fmtMoney(j.totalPartsAmount)}</strong>
            </div>
            <div>
              <span class="text-slate-400 block text-[11px]">ค่าบริการช่าง</span>
              <strong id="jb-sum-labor" class="text-sm text-sky-300">฿${fmtMoney(j.totalLaborAmount)}</strong>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-slate-400 text-[11px] shrink-0">ส่วนลด:</span>
              <input type="number" id="jb-discount" min="0" value="${j.discountAmount || 0}" ${isClosed || !canCreate ? 'disabled' : ''} class="w-24 px-2 py-1 rounded bg-white text-slate-900 text-right font-semibold text-xs" />
            </div>
            <div class="text-right">
              <span class="text-slate-300 block text-[11px]">ยอดรวมสุทธิทั้งสิ้น</span>
              <strong id="jb-sum-grand" class="text-base font-display text-emerald-400">฿${fmtMoney(j.totalAmount)}</strong>
              <div id="jb-sum-baht" class="text-[10px] text-slate-300 truncate"></div>
            </div>
          </div>

          <!-- 3 Clean Tabs (Eliminates Long Scrolling!) -->
          <div class="flex flex-wrap gap-1 border-b border-slate-200 pb-2" id="jb-tabs">
            <button type="button" data-jtab="services" class="px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
              <i data-lucide="wrench" class="w-3.5 h-3.5"></i> บริการ &amp; บันทึกช่าง (${laborItems.length})
            </button>
            <button type="button" data-jtab="parts" class="px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
              <i data-lucide="package" class="w-3.5 h-3.5"></i> อะไหล่ &amp; ใบเบิก REQ
              ${
                pendingReqCount > 0
                  ? `<span class="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500 text-white font-bold">${pendingReqCount} รอจ่าย</span>`
                  : `<span class="opacity-75">(${(j.issuedParts || []).length})</span>`
              }
            </button>
            <button type="button" data-jtab="info" class="px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5">
              <i data-lucide="camera" class="w-3.5 h-3.5"></i> ข้อมูลรถ / ลูกค้า &amp; รูปถ่าย (${beforePhotos.length + afterPhotos.length})
            </button>
          </div>

          <!-- TAB 1: บริการ & บันทึกช่าง -->
          <div data-jpanel="services" class="space-y-3">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label class="form-label text-xs">อาการแจ้ง / รายละเอียดงาน</label><textarea id="jb-symptom" rows="2" ${isClosed || !canCreate ? 'disabled' : ''} class="input-field text-xs">${escapeHtml(j.symptomOrRequest)}</textarea></div>
              <div><label class="form-label text-xs">บันทึกช่าง / ผลการตรวจวิเคราะห์</label><textarea id="jb-note" rows="2" ${isClosed || !canCreate ? 'disabled' : ''} class="input-field text-xs" placeholder="บันทึกรายละเอียดการซ่อมหรือข้อแนะนำให้ลูกค้า...">${escapeHtml(j.mechanicNote || '')}</textarea></div>
            </div>
            <div class="border border-slate-200 rounded-xl p-3 space-y-2.5 bg-white">
              <div class="font-display font-semibold text-slate-800 text-xs">รายการที่ให้บริการ &amp; ระบบราคาค่าบริการ</div>
              <div id="jb-service-selector"></div>
            </div>
          </div>

          <!-- TAB 2: อะไหล่ & ใบเบิก REQ -->
          <div data-jpanel="parts" class="hidden space-y-3.5">
            <!-- Linked Part Requisitions -->
            <div class="border border-blue-200 rounded-xl p-3.5 space-y-2.5 bg-blue-50/30">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="font-display font-semibold text-slate-900">ใบเบิกอะไหล่ (REQ) ของใบงานนี้ (${requisitions.length} ใบ)</div>
                  <div class="text-xs text-slate-500">ฝ่ายช่างออกใบเบิก → ฝ่ายสต็อกกดอนุมัติจ่ายตัดสต็อกเข้าใบงานนี้อัตโนมัติ</div>
                </div>
                ${
                  !isClosed && j.status !== 'QC_PASSED' && canCreateRequisition
                    ? `<button type="button" id="jb-new-req-2" class="btn-primary btn-sm"><i data-lucide="plus" class="w-3.5 h-3.5"></i> ออกใบเบิกอะไหล่เพิ่ม</button>`
                    : ''
                }
              </div>
              ${
                requisitions.length
                  ? `
                <div class="overflow-x-auto bg-white rounded-lg border border-slate-200">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>เลขที่ใบเบิก</th>
                        <th>รายการที่ขอเบิก</th>
                        <th>ผู้ขอเบิก</th>
                        <th>สถานะ</th>
                        <th class="text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${requisitions
                        .map(
                          (req) => `
                        <tr class="${req.status === 'PENDING' ? 'bg-amber-50/40' : ''}">
                          <td class="font-semibold text-[#1D4ED8] tabular-nums whitespace-nowrap">${escapeHtml(req.reqNo)}</td>
                          <td class="text-xs">${escapeHtml((req.items || []).map((i) => `${i.name} ×${i.qty}`).join(', '))}</td>
                          <td class="text-xs whitespace-nowrap">${escapeHtml(req.requestedBy?.fullName || '-')}</td>
                          <td class="whitespace-nowrap">${statusBadge(req.status, PART_REQ_STATUS_LABELS[req.status])}</td>
                          <td class="text-right whitespace-nowrap space-x-1">
                            <button type="button" data-open-req="${req._id}" class="${
                              canDirectIssue && req.status === 'PENDING' ? 'btn-emerald' : 'btn-secondary'
                            } btn-sm">${canDirectIssue && req.status === 'PENDING' ? 'อนุมัติจ่ายอะไหล่' : 'เปิดดู'}</button>
                            <button type="button" data-print-req="${req._id}" class="btn-secondary btn-sm" title="พิมพ์ใบเบิก A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                          </td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
                  : `<div class="text-xs text-slate-500 bg-white rounded-lg border border-dashed border-slate-300 py-4 px-4 text-center">ยังไม่มีใบเบิกอะไหล่ — กดปุ่ม "ออกใบเบิกอะไหล่เพิ่ม" เพื่อขอเบิกจากฝ่ายสต็อก</div>`
              }
            </div>

            <!-- Parts Already Issued -->
            <div class="border border-slate-200 rounded-xl p-3.5 space-y-2.5 bg-white">
              <div class="font-display font-semibold text-slate-800">อะไหล่ที่ฝ่ายสต็อกจ่ายเข้าใบงานแล้ว (รวม ฿${fmtMoney(j.totalPartsAmount)})</div>
              <table class="data-table">
                <thead><tr><th>รายการ / เลขใบเบิก</th><th class="text-right">จำนวน</th><th class="text-right">ราคา/หน่วย</th><th class="text-right">รวม</th></tr></thead>
                <tbody>
                  ${
                    (j.issuedParts || []).length
                      ? j.issuedParts
                          .map(
                            (p) => `<tr>
                              <td>
                                <span class="font-medium">${escapeHtml(p.name)}</span>
                                <span class="text-xs text-slate-400">(${escapeHtml(p.sku)})</span>
                                ${p.requisitionNo ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono text-slate-600">${escapeHtml(p.requisitionNo)}</span>` : ''}
                              </td>
                              <td class="text-right tabular-nums">${fmtInt(p.qty)}</td>
                              <td class="text-right tabular-nums">฿${fmtMoney(p.unitPrice)}</td>
                              <td class="text-right tabular-nums font-semibold">฿${fmtMoney(p.totalPrice)}</td>
                            </tr>`
                          )
                          .join('')
                      : '<tr><td colspan="4" class="text-center py-3 text-slate-400">ยังไม่มีรายการอะไหล่ที่จ่ายเข้าใบงาน</td></tr>'
                  }
                </tbody>
              </table>
              ${
                !isClosed && j.status !== 'QC_PASSED' && canDirectIssue
                  ? `<form id="jb-issue-form" class="flex flex-wrap gap-2 items-end pt-2 border-t border-slate-200">
                       <div class="flex-1 min-w-[260px]">
                         <label class="text-xs font-semibold text-slate-600 block mb-1">ฝ่ายสต็อกตัดเบิกด่วน (เฉพาะสินค้าที่มีในสต็อก)</label>
                         ${renderInStockProductPicker({
                           name: 'productId',
                           showPrice: true,
                           placeholder: 'พิมพ์ค้นหา SKU, ชื่ออะไหล่/ชุดแต่ง, รุ่นรถ...',
                         })}
                       </div>
                       <div class="w-24">
                         <label class="text-xs font-semibold text-slate-600 block mb-1">จำนวน</label>
                         <input type="number" name="qty" min="1" value="1" required class="input-field tabular-nums" />
                       </div>
                       <button type="submit" class="btn-secondary">ฝ่ายสต็อกตัดเบิกตรง</button>
                     </form>`
                  : ''
              }
            </div>
          </div>

          <!-- TAB 3: ข้อมูลรถ / ลูกค้า & รูปถ่าย -->
          <div data-jpanel="info" class="hidden space-y-3.5">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 border border-slate-200 rounded-xl p-3.5 bg-white text-xs">
              <div>
                <div class="text-slate-500">ข้อมูลลูกค้า</div>
                <div class="font-semibold text-slate-900 text-sm">${escapeHtml(j.customerId?.fullName || '-')}</div>
                <div class="text-slate-600 tabular-nums">โทร. ${escapeHtml(j.customerId?.phone || '-')} • บัตร ${escapeHtml(j.customerId?.idCardOrTaxId || '-')}</div>
                ${j.customerId?.address ? `<div class="text-slate-500 mt-0.5">${escapeHtml(j.customerId.address)}</div>` : ''}
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-600 block mb-1">ช่างผู้รับผิดชอบ</label>
                <select id="jb-mech-sel" ${isClosed || !canCreate ? 'disabled' : ''} class="input-field text-xs">
                  <option value="">-- ยังไม่ระบุช่าง --</option>
                  ${mechanics
                    .map(
                      (m) =>
                        `<option value="${m._id}" ${String(m._id) === String(j.assignedMechanicId?._id || j.assignedMechanicId || '') ? 'selected' : ''}>${escapeHtml(m.fullName)} (${escapeHtml(ROLE_LABELS[m.role] || m.role)})</option>`
                    )
                    .join('')}
                </select>
                <div class="text-[11px] text-slate-500 mt-2">
                  รถ: <strong>${escapeHtml(vehicleLabel)}</strong> • ไมล์ ${fmtInt(j.vehicleInfo?.mileage)} กม.
                </div>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-600 block mb-1">อัปเดตสถานะงาน</label>
                <select id="jb-status-sel" ${isClosed || !canCreate ? 'disabled' : ''} class="input-field text-xs">
                  <option value="OPEN" ${j.status === 'OPEN' ? 'selected' : ''}>เปิดใบงาน</option>
                  <option value="IN_PROGRESS" ${j.status === 'IN_PROGRESS' ? 'selected' : ''}>กำลังดำเนินการ</option>
                  <option value="WAIT_PARTS" ${j.status === 'WAIT_PARTS' ? 'selected' : ''}>รออะไหล่ (ตามใบเบิก)</option>
                  <option value="WAIT_CLAIM_APPROVAL" ${j.status === 'WAIT_CLAIM_APPROVAL' ? 'selected' : ''}>รอผลอนุมัติเคลม</option>
                  ${j.status === 'QC_PASSED' ? '<option value="QC_PASSED" selected>QC ผ่าน (รอออกบิล)</option>' : ''}
                  ${j.status === 'COMPLETED' ? '<option value="COMPLETED" selected>ปิดงานแล้ว</option>' : ''}
                  ${j.status === 'CANCELLED' ? '<option value="CANCELLED" selected>ยกเลิกแล้ว</option>' : ''}
                </select>
              </div>
            </div>

            <!-- Photos Before / After -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div class="border border-slate-200 rounded-xl p-3 space-y-2 bg-white">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-700">รูปก่อนซ่อม/แต่ง (Before)</span>
                  ${!isClosed && canCreate ? `<label class="btn-secondary btn-sm cursor-pointer">+ รูปก่อนทำ<input type="file" id="jb-up-before" accept="image/*" multiple class="hidden" /></label>` : ''}
                </div>
                <div id="jb-gal-before">${renderPhotoGallery(beforePhotos)}</div>
              </div>
              <div class="border border-slate-200 rounded-xl p-3 space-y-2 bg-white">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-700">รูปหลังซ่อม/QC (After)</span>
                  ${!isClosed && canCreate ? `<label class="btn-secondary btn-sm cursor-pointer">+ รูปหลังทำ<input type="file" id="jb-up-after" accept="image/*" multiple class="hidden" /></label>` : ''}
                </div>
                <div id="jb-gal-after">${renderPhotoGallery(afterPhotos)}</div>
              </div>
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        <span id="jb-dirty-badge" class="hidden mr-auto text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">มีการแก้ไขที่ยังไม่ได้บันทึก</span>
        ${!isClosed && canCreate ? `<button type="button" id="jb-save" class="btn-primary"><i data-lucide="save" class="w-4 h-4"></i> บันทึกใบงานช่าง</button>` : ''}
        ${!isClosed && canQC ? `<button type="button" id="jb-qc-fail" class="btn-rose">ไม่ผ่าน QC (ส่งกลับแก้ไข)</button>` : ''}
        ${!isClosed && canQC && j.status !== 'QC_PASSED' ? `<button type="button" id="jb-qc-pass" class="btn-emerald"><i data-lucide="check-circle" class="w-4 h-4"></i> ตรวจ QC ผ่าน</button>` : ''}
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
    });

    function markDirty() {
      if (isDirty) return;
      isDirty = true;
      overlay.querySelector('#jb-dirty-badge')?.classList.remove('hidden');
    }

    function switchTab(tabId) {
      activeTab = tabId;
      overlay.querySelectorAll('[data-jtab]').forEach((btn) => {
        const active = btn.dataset.jtab === activeTab;
        btn.className = `px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
          active ? 'bg-[#1D4ED8] text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
        }`;
      });
      overlay.querySelectorAll('[data-jpanel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.jpanel !== activeTab);
      });
    }
    overlay.querySelectorAll('[data-jtab]').forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.jtab);
    });
    switchTab(activeTab);

    const discountInp = overlay.querySelector('#jb-discount');
    function updateDetailPricing(changed = false) {
      if (changed) markDirty();
      const laborSum = laborItems.reduce((s, l) => s + Number(l.amount || 0), 0);
      const disc = Math.max(0, Number(discountInp?.value || 0));
      const grand = Math.max(0, Number(j.totalPartsAmount || 0) + laborSum - disc);
      overlay.querySelector('#jb-sum-labor').textContent = `฿${fmtMoney(laborSum)}`;
      overlay.querySelector('#jb-sum-grand').textContent = `฿${fmtMoney(grand)}`;
      overlay.querySelector('#jb-sum-baht').textContent = grand > 0 ? `(${bahtText(grand)})` : '';
    }

    mountServiceSelector({
      container: overlay.querySelector('#jb-service-selector'),
      catalog: serviceCatalog,
      laborItems,
      disabled: isClosed || !canCreate,
      onChange: () => updateDetailPricing(true),
    });
    discountInp?.addEventListener('input', () => updateDetailPricing(true));
    overlay.querySelector('#jb-symptom')?.addEventListener('input', markDirty);
    overlay.querySelector('#jb-note')?.addEventListener('input', markDirty);
    overlay.querySelector('#jb-mech-sel')?.addEventListener('change', markDirty);
    overlay.querySelector('#jb-status-sel')?.addEventListener('change', markDirty);
    updateDetailPricing(false);

    const triggerNewReq = () => {
      openPartRequisitionModal({
        refType: 'SERVICE_JOB',
        serviceJobId: j._id,
        refDocNo: j.jobNo,
        vehicleLabel,
        lockRef: true,
        onSaved: () => {
          close();
          load();
          openJobDetailModal(j._id, 'parts');
        },
      });
    };
    overlay.querySelector('#jb-new-req')?.addEventListener('click', triggerNewReq);
    overlay.querySelector('#jb-new-req-2')?.addEventListener('click', triggerNewReq);

    overlay.querySelectorAll('[data-open-req]').forEach((b) => {
      b.onclick = () =>
        openRequisitionDetailModal(b.dataset.openReq, {
          user,
          onChanged: () => {
            close();
            load();
            openJobDetailModal(j._id, 'parts');
          },
        });
    });
    overlay.querySelectorAll('[data-print-req]').forEach((b) => {
      b.onclick = () => openPrintWindow('PART_REQUISITION', b.dataset.printReq);
    });

    overlay.querySelector('#jb-print').onclick = () => openPrintWindow('SERVICE_JOB', j._id);
    overlay.querySelector('#jb-print-bill')?.addEventListener('click', () => {
      openPrintWindow('TAX_INVOICE', j.billedDocId._id);
    });

    overlay.querySelector('#jb-up-before')?.addEventListener('change', async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(e.target.files, 'JOBS', j.jobNo, 'รูปก่อนซ่อม-แต่ง', 'รูปก่อนซ่อม-แต่ง');
        beforePhotos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปก่อนซ่อม-แต่ง' })));
        overlay.querySelector('#jb-gal-before').innerHTML = renderPhotoGallery(beforePhotos);
        markDirty();
        toast('อัปโหลดรูปก่อนซ่อม/แต่งสำเร็จ (กดบันทึกใบงานเพื่อยืนยัน)');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    overlay.querySelector('#jb-up-after')?.addEventListener('change', async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(e.target.files, 'JOBS', j.jobNo, 'รูปหลังซ่อม-QC', 'รูปหลังซ่อม-QC');
        afterPhotos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปหลังซ่อม-QC' })));
        overlay.querySelector('#jb-gal-after').innerHTML = renderPhotoGallery(afterPhotos);
        markDirty();
        toast('อัปโหลดรูปหลังซ่อม/QC สำเร็จ (กดบันทึกใบงานเพื่อยืนยัน)');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    bindInStockProductPickers(overlay);

    overlay.querySelector('#jb-issue-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const productId = String(fd.get('productId') || '').trim();
      if (!productId) {
        toast('กรุณาค้นหาและเลือกรายการอะไหล่/ชุดแต่งที่มีในสต็อกก่อนตัดเบิก', 'warning');
        return;
      }
      try {
        const r = await api.post(`/api/service-jobs/${j._id}/issue-part`, {
          productId,
          qty: Number(fd.get('qty')),
        });
        toast(r.message);
        close();
        load();
        openJobDetailModal(j._id, 'parts');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-save')?.addEventListener('click', async () => {
      try {
        const nextStatus = overlay.querySelector('#jb-status-sel')?.value || j.status;
        const payload = {
          assignedMechanicId: overlay.querySelector('#jb-mech-sel')?.value || null,
          symptomOrRequest: overlay.querySelector('#jb-symptom').value,
          mechanicNote: overlay.querySelector('#jb-note').value,
          laborItems: laborItems.filter((l) => String(l.description || '').trim()),
          discountAmount: Number(discountInp?.value || 0),
          beforePhotos,
          afterPhotos,
        };
        if (nextStatus !== 'QC_PASSED') {
          payload.status = nextStatus;
        }
        const r = await api.put(`/api/service-jobs/${j._id}`, payload);
        toast(r.message);
        close();
        load();
        if (nextStatus === 'QC_PASSED') {
          openJobDetailModal(j._id, activeTab);
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-qc-fail')?.addEventListener('click', async () => {
      try {
        const r = await api.put(`/api/service-jobs/${j._id}/qc`, {
          passed: false,
          qcNote: overlay.querySelector('#jb-note')?.value || 'ส่งกลับช่างเพื่อตรวจสอบแก้ไขเพิ่มเติม',
        });
        toast(r.message, 'warning');
        close();
        load();
        openJobDetailModal(j._id, 'services');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-qc-pass')?.addEventListener('click', async () => {
      try {
        await api.put(`/api/service-jobs/${j._id}`, {
          assignedMechanicId: overlay.querySelector('#jb-mech-sel')?.value || null,
          symptomOrRequest: overlay.querySelector('#jb-symptom').value,
          mechanicNote: overlay.querySelector('#jb-note').value,
          laborItems: laborItems.filter((l) => String(l.description || '').trim()),
          discountAmount: Number(discountInp?.value || 0),
          beforePhotos,
          afterPhotos,
        });
        const r = await api.put(`/api/service-jobs/${j._id}/qc`, {
          passed: true,
          qcNote: 'ตรวจ QC งานบริการผ่านเรียบร้อย',
        });
        toast(r.message);
        close();
        load();
        openJobDetailModal(j._id, 'services');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-bill-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isDirty) {
        toast('มีการแก้ไขข้อมูลที่ยังไม่ได้บันทึก กรุณากด "บันทึกใบงานช่าง" ก่อนออกบิล', 'warning');
        return;
      }
      const fd = new FormData(e.target);
      try {
        const r = await api.post(`/api/service-jobs/${j._id}/bill`, {
          billAs: fd.get('billAs'),
          paymentMethod: fd.get('paymentMethod'),
          vatMode: fd.get('vatMode'),
        });
        toast(r.message);
        close();
        load();
        if (r.data.accountingDoc.docType === 'TAX_INV_RECEIPT') {
          openPrintWindow('TAX_INVOICE', r.data.accountingDoc._id);
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    refreshIcons();
  }

  await load();
}
