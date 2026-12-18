import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  fmtDateInput,
  statusBadge,
  DOC_TYPE_LABELS,
} from '../utils/format.js';
import { toast, openModal, renderPhotoGallery, renderPagination, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import { renderEmptyState, renderSkeletonRows } from '../components/uiKit.js';
import { renderStatusPills, renderActionMenu, onActionMenu, renderVehicleLink } from '../components/tableKit.js';

const REG_LABELS = {
  PENDING_DOC: 'รอชุดจดทะเบียน',
  AT_DLT: 'ยื่นขนส่งแล้ว',
  REGISTERED: 'จดทะเบียนแล้ว',
  TRANSFER_IN_PROGRESS: 'กำลังดำเนินการโอน',
  COMPLETED: 'เรียบร้อย',
};

const GREENBOOK_LABELS = {
  NOT_RECEIVED: 'ยังไม่ได้รับเล่ม',
  IN_SAFE: 'อยู่ในตู้เซฟโชว์รูม',
  AT_FINANCE: 'ส่งบริษัทไฟแนนซ์แล้ว',
  AT_DLT: 'อยู่ที่กรมการขนส่งฯ',
  HANDED_TO_CUSTOMER: 'ส่งมอบให้ลูกค้าแล้ว',
};

export async function renderVehicles(container, { user, canSeeCosts, routeParams = {} }) {
  let state = {
    search: routeParams.search || '',
    brand: '',
    condition: '',
    status: routeParams.status || '',
    agingOnly: false,
    viewMode: 'table', // 'table' | 'card'
    page: 1,
    limit: 20,
  };
  const canEditDocs = ['MANAGEMENT', 'INVENTORY', 'SALES', 'ACCOUNTING'].includes(user.role);
  const canEditPrice = ['MANAGEMENT', 'PURCHASING', 'ACCOUNTING'].includes(user.role);
  const canUploadPhoto = ['MANAGEMENT', 'INSPECTION', 'INVENTORY', 'PURCHASING'].includes(user.role);
  let reqSeq = 0;

  const STATUS_PILLS = [
    { value: '', label: 'ทั้งหมด' },
    { value: 'READY_FOR_SALE', label: 'พร้อมขาย' },
    { value: 'IN_PREP', label: 'กำลังเตรียมรถ' },
    { value: 'RESERVED', label: 'ติดจอง' },
    { value: 'FINANCE_PENDING', label: 'รอไฟแนนซ์' },
    { value: 'READY_FOR_DELIVERY', label: 'พร้อมส่งมอบ' },
    { value: 'DELIVERED', label: 'ส่งมอบแล้ว' },
    { value: '__AGING__', label: 'ค้างสต็อก' },
  ];

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 space-y-3">
        <div id="veh-status-pills"></div>
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <input id="veh-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหา VIN, เลขเครื่อง, ทะเบียน, รุ่นรถ..." class="input-field w-64" />
            <select id="veh-brand" class="input-field w-32">
              <option value="">ทุกยี่ห้อ</option>
              <option value="HONDA">Honda</option>
              <option value="YAMAHA">Yamaha</option>
            </select>
            <select id="veh-cond" class="input-field w-28">
              <option value="">มือ 1 &amp; 2</option>
              <option value="NEW">มือ 1</option>
              <option value="USED">มือ 2</option>
            </select>
            <button type="button" id="veh-reset" class="btn-ghost btn-sm text-xs hidden">ล้างตัวกรอง</button>
          </div>
          <div class="flex items-center gap-3">
            <div class="text-xs text-slate-500">ทั้งหมด <strong id="veh-total" class="text-slate-900 tabular-nums">0</strong> คัน</div>
            <div class="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button type="button" data-veh-view="table" title="มุมมองตาราง" class="px-2.5 py-1 rounded-md text-xs font-medium bg-white text-slate-900 shadow-sm inline-flex items-center gap-1">
                <i data-lucide="list" class="w-3.5 h-3.5"></i>ตาราง
              </button>
              <button type="button" data-veh-view="card" title="มุมมองการ์ดโชว์รูม" class="px-2.5 py-1 rounded-md text-xs font-medium text-slate-500 hover:text-slate-800 inline-flex items-center gap-1">
                <i data-lucide="layout-grid" class="w-3.5 h-3.5"></i>การ์ด
              </button>
            </div>
          </div>
        </div>
      </div>
      <div id="veh-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#veh-results');

  function syncPills() {
    const activeVal = state.agingOnly ? '__AGING__' : state.status;
    container.querySelector('#veh-status-pills').innerHTML = renderStatusPills(STATUS_PILLS, activeVal, 'data-veh-pill');
    container.querySelectorAll('[data-veh-pill]').forEach((b) => {
      b.onclick = () => {
        const val = b.dataset.vehPill;
        if (val === '__AGING__') {
          state.agingOnly = true;
          state.status = '';
        } else {
          state.agingOnly = false;
          state.status = val;
        }
        state.page = 1;
        syncPills();
        load();
      };
    });
    const hasFilter = Boolean(state.search || state.brand || state.condition || state.status || state.agingOnly);
    container.querySelector('#veh-reset')?.classList.toggle('hidden', !hasFilter);
  }

  function resetFilters() {
    state.search = '';
    state.brand = '';
    state.condition = '';
    state.status = '';
    state.agingOnly = false;
    state.page = 1;
    container.querySelector('#veh-search').value = '';
    container.querySelector('#veh-brand').value = '';
    container.querySelector('#veh-cond').value = '';
    syncPills();
    load();
  }

  function renderAgingBadge(v) {
    if (v.status === 'DELIVERED' || v.status === 'CANCELLED') {
      return '<span class="text-xs text-slate-400">-</span>';
    }
    if (v.isAging || v.agingDays >= 60) {
      return `<span class="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">${v.agingDays} วัน</span>`;
    }
    if (v.agingDays >= 30) {
      return `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">${v.agingDays} วัน</span>`;
    }
    return `<span class="text-xs text-slate-600">${v.agingDays} วัน</span>`;
  }

  onActionMenu(container, (ds) => {
    if (ds.editVeh) openVehicleModal(ds.editVeh);
  });

  async function load() {
    const seq = ++reqSeq;
    if (state.viewMode === 'table') {
      resultsBox.className = 'card overflow-hidden';
      resultsBox.innerHTML = `<table class="data-table"><tbody>${renderSkeletonRows(canSeeCosts ? 7 : 6, 6)}</tbody></table>`;
    } else {
      resultsBox.className = '';
      resultsBox.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">${Array.from({ length: 8 }).map(() => '<div class="card p-3 space-y-2.5"><div class="skeleton h-36 rounded-lg"></div><div class="skeleton h-4 w-3/4"></div><div class="skeleton h-3 w-1/2"></div></div>').join('')}</div>`;
    }

    const res = await api.get('/api/vehicles', {
      search: state.search,
      brand: state.brand,
      condition: state.condition,
      status: state.status,
      page: state.page,
      limit: state.limit,
      agingOnly: state.agingOnly ? 'true' : '',
    });
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    container.querySelector('#veh-total').textContent = fmtInt(res.total);

    const emptyHtml = renderEmptyState({
      icon: 'bike',
      title: 'ไม่พบรถจักรยานยนต์ตามเงื่อนไข',
      subtitle: 'ลองเปลี่ยนคำค้นหาหรือล้างตัวกรองสถานะเพื่อดูรถทั้งหมดในสต็อก',
      actionHtml: `<button type="button" data-veh-clear class="btn-secondary btn-sm">ล้างตัวกรองทั้งหมด</button>`,
    });

    if (!rows.length) {
      resultsBox.className = 'card overflow-hidden';
      resultsBox.innerHTML = emptyHtml;
      resultsBox.querySelector('[data-veh-clear]')?.addEventListener('click', resetFilters);
      refreshIcons();
      return;
    }

    if (state.viewMode === 'card') {
      resultsBox.className = 'space-y-4';
      resultsBox.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          ${rows
            .map((v) => {
              const cover = v.photos?.[0]?.fileId;
              const title = `${v.brand} ${v.modelSnapshot?.modelName || ''}`.trim();
              return `
                <div class="card overflow-hidden flex flex-col hover:border-blue-300 hover:shadow-sm transition">
                  <button type="button" data-veh360="${v._id}" class="relative h-40 bg-slate-100 flex items-center justify-center overflow-hidden group text-left">
                    ${
                      cover
                        ? `<img src="/api/files/${encodeURIComponent(cover)}" alt="${escapeHtml(title)}" class="w-full h-full object-cover group-hover:scale-105 transition" />`
                        : `<i data-lucide="bike" class="w-10 h-10 text-slate-300"></i>`
                    }
                    <span class="absolute top-2.5 left-2.5">${statusBadge(v.status)}</span>
                    <span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white/90 text-slate-700 border border-slate-200">${DOC_TYPE_LABELS[v.condition]}</span>
                  </button>
                  <div class="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <button type="button" data-veh360="${v._id}" class="veh-link font-display font-semibold text-sm text-slate-900 truncate block w-full">${escapeHtml(title)}</button>
                      <div class="text-xs text-slate-500 truncate">${escapeHtml(v.modelSnapshot?.subModel || '')} สี${escapeHtml(v.color)} • ปี ${v.year}</div>
                      <div class="text-[11px] text-slate-400 truncate mt-1 font-mono">${escapeHtml(v.licensePlate || 'ไม่มีทะเบียน')} • ...${escapeHtml(String(v.vin || '').slice(-6))}</div>
                    </div>
                    <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <div class="font-display font-bold text-slate-900 text-sm tabular-nums">${v.sellingPrice > 0 ? `฿${fmtMoney(v.sellingPrice)}` : '-'}</div>
                        <div class="text-[11px] text-slate-400">${renderAgingBadge(v)}</div>
                      </div>
                      <button type="button" data-open-veh="${v._id}" class="btn-secondary btn-sm text-xs">เล่ม / แก้ไข</button>
                    </div>
                  </div>
                </div>`;
            })
            .join('')}
        </div>
        <div class="card overflow-hidden">${renderPagination({ page: state.page, limit: state.limit, total: res.total })}</div>
      `;
    } else {
      resultsBox.className = 'card overflow-hidden';
      resultsBox.innerHTML = `
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>รถ / ทะเบียน / VIN</th>
                <th>สี / ปี</th>
                <th>สถานะรถ</th>
                <th>เล่มเขียว / ทะเบียน</th>
                <th class="text-right">อายุสต็อก</th>
                ${canSeeCosts ? '<th class="text-right">ต้นทุนรวม</th>' : ''}
                <th class="text-right">ราคาขาย</th>
                <th class="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (v) => `
                <tr>
                  <td>${renderVehicleLink(v)}</td>
                  <td class="text-xs text-slate-600 whitespace-nowrap">
                    <div class="font-medium text-slate-800">${escapeHtml(v.color || '-')}</div>
                    <div class="text-slate-400">ปี ${v.year} • ${fmtInt(v.mileage)} กม.</div>
                  </td>
                  <td>${statusBadge(v.status)}</td>
                  <td class="text-xs">
                    <div class="font-medium text-slate-700">${escapeHtml(GREENBOOK_LABELS[v.docsTracking?.greenBookLocation] || '-')}</div>
                    <div class="text-slate-400">${escapeHtml(REG_LABELS[v.docsTracking?.registrationStatus] || '-')}</div>
                  </td>
                  <td class="text-right tabular-nums">${renderAgingBadge(v)}</td>
                  ${canSeeCosts ? `<td class="text-right tabular-nums text-slate-600">฿${fmtMoney(v.costSummary?.totalCost)}</td>` : ''}
                  <td class="text-right tabular-nums font-bold text-slate-900">${v.sellingPrice > 0 ? `฿${fmtMoney(v.sellingPrice)}` : '-'}</td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      <button type="button" data-veh360="${v._id}" class="btn-secondary btn-sm">ดู 360°</button>
                      ${renderActionMenu([
                        { label: 'แก้ไขข้อมูล / เล่มเขียว', icon: 'edit-3', attrs: `data-edit-veh="${v._id}"` },
                      ])}
                    </div>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
      `;
    }

    resultsBox.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        state.page = Number(b.dataset.page);
        load();
      };
    });
    resultsBox.querySelectorAll('[data-open-veh]').forEach((b) => {
      b.onclick = () => openVehicleModal(b.dataset.openVeh);
    });

    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#veh-search'), (val) => {
    state.search = val;
    state.page = 1;
    syncPills();
    load();
  });
  container.querySelector('#veh-brand').addEventListener('change', (e) => {
    state.brand = e.target.value;
    state.page = 1;
    syncPills();
    load();
  });
  container.querySelector('#veh-cond').addEventListener('change', (e) => {
    state.condition = e.target.value;
    state.page = 1;
    syncPills();
    load();
  });
  container.querySelector('#veh-reset').addEventListener('click', resetFilters);
  container.querySelectorAll('[data-veh-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.vehView;
      container.querySelectorAll('[data-veh-view]').forEach((b) => {
        const active = b.dataset.vehView === state.viewMode;
        b.classList.toggle('bg-white', active);
        b.classList.toggle('text-slate-900', active);
        b.classList.toggle('shadow-sm', active);
        b.classList.toggle('text-slate-500', !active);
      });
      load();
    });
  });

  syncPills();

  async function openVehicleModal(id) {
    const res = await api.get(`/api/vehicles/${id}`);
    const { vehicle: v, preps, deals, delivery } = res.data;
    const docs = v.docsTracking || {};
    const c = v.costSummary || null;

    openModal({
      title: `${v.brand} ${v.modelSnapshot?.modelName} (${v.color})`,
      subtitle: `VIN: ${v.vin} • เลขเครื่อง: ${v.engineNo}`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-5 text-sm">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
            <div><span class="text-xs text-slate-500 block">สถานะรถ</span>${statusBadge(v.status)}</div>
            <div><span class="text-xs text-slate-500 block">สภาพ / ปี / ไมล์</span><strong>${DOC_TYPE_LABELS[v.condition]}</strong> • ${v.year} • ${fmtInt(v.mileage)} กม.</div>
            <div><span class="text-xs text-slate-500 block">ราคาตั้งขาย</span><strong class="text-[#1D4ED8] tabular-nums">฿${fmtMoney(v.sellingPrice)}</strong></div>
            <div><span class="text-xs text-slate-500 block">วันที่รับเข้า</span>${fmtDate(v.receivedAt)}</div>
          </div>

          ${
            canSeeCosts && c
              ? `
          <div class="border border-blue-200 bg-blue-50/40 rounded-lg p-3.5">
            <div class="font-display font-semibold text-xs text-[#1D4ED8] mb-2">สรุปต้นทุนรายคันอัตโนมัติ (Auto Unit Costing)</div>
            <div class="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs tabular-nums">
              <div><span class="text-slate-500 block">ต้นทุนซื้อเข้า</span><strong>฿${fmtMoney(c.purchaseCost)}</strong></div>
              <div><span class="text-slate-500 block">อะไหล่ปรับสภาพ</span><strong>฿${fmtMoney(c.reconPartsCost)}</strong></div>
              <div><span class="text-slate-500 block">ค่าแรงซ่อม/สี</span><strong>฿${fmtMoney(c.reconLaborCost)}</strong></div>
              <div><span class="text-slate-500 block">ชุดแต่งติดตั้ง</span><strong>฿${fmtMoney(c.accessoryCost)}</strong></div>
              <div><span class="text-slate-500 block">ค่าใช้จ่ายอื่น</span><strong>฿${fmtMoney(c.otherCost)}</strong></div>
              <div class="bg-white rounded p-1.5 border border-blue-200"><span class="text-slate-500 block">ต้นทุนรวมสุทธิ</span><strong class="text-slate-900 text-sm">฿${fmtMoney(c.totalCost)}</strong></div>
            </div>
          </div>
          `
              : ''
          }

          <!-- Docs Tracking & Editable Fields -->
          <form id="veh-edit-form" class="border border-slate-200 rounded-lg p-4 space-y-3">
            <h4 class="font-display font-semibold text-slate-800">ติดตามเอกสารรถ (เล่มเขียว / จดทะเบียน / พ.ร.บ. / ประกันรถหาย)</h4>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="form-label">ทะเบียนรถ</label>
                <input name="licensePlate" value="${escapeHtml(v.licensePlate || '')}" ${!canEditDocs ? 'disabled' : ''} class="input-field" />
              </div>
              <div>
                <label class="form-label">สถานะจดทะเบียน</label>
                <select name="registrationStatus" ${!canEditDocs ? 'disabled' : ''} class="input-field">
                  ${Object.entries(REG_LABELS)
                    .map(
                      ([k, lbl]) =>
                        `<option value="${k}" ${docs.registrationStatus === k ? 'selected' : ''}>${lbl}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="form-label">ที่เก็บเล่มเขียว</label>
                <select name="greenBookLocation" ${!canEditDocs ? 'disabled' : ''} class="input-field">
                  ${Object.entries(GREENBOOK_LABELS)
                    .map(
                      ([k, lbl]) =>
                        `<option value="${k}" ${docs.greenBookLocation === k ? 'selected' : ''}>${lbl}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="form-label">วันหมดอายุ พ.ร.บ.</label>
                <input type="date" name="prbExpiry" value="${fmtDateInput(docs.prbExpiry)}" ${!canEditDocs ? 'disabled' : ''} class="input-field" />
              </div>
              <div>
                <label class="form-label">วันหมดอายุประกันรถหาย</label>
                <input type="date" name="theftInsuranceExpiry" value="${fmtDateInput(docs.theftInsuranceExpiry)}" ${!canEditDocs ? 'disabled' : ''} class="input-field" />
              </div>
              ${
                canEditPrice
                  ? `<div><label class="form-label">ราคาตั้งขาย (บาท)</label><input type="number" name="sellingPrice" value="${v.sellingPrice || 0}" class="input-field tabular-nums" /></div>`
                  : ''
              }
              ${
                canSeeCosts
                  ? `<div><label class="form-label">ต้นทุนอื่นเพิ่มเติม (บาท)</label><input type="number" name="otherCost" value="${c?.otherCost || 0}" class="input-field tabular-nums" /></div>`
                  : ''
              }
              <div class="sm:col-span-2">
                <label class="form-label">หมายเหตุเอกสารทะเบียน</label>
                <input name="docsNote" value="${escapeHtml(docs.note || '')}" ${!canEditDocs ? 'disabled' : ''} class="input-field" />
              </div>
            </div>
            ${canEditDocs || canEditPrice ? `<div class="text-right"><button type="submit" class="btn-primary btn-sm">บันทึกข้อมูลรถและเล่มทะเบียน</button></div>` : ''}
          </form>

          <!-- Photos -->
          <div class="border border-slate-200 rounded-lg p-4 space-y-2">
            <div class="flex items-center justify-between">
              <h4 class="font-display font-semibold text-slate-800">รูปถ่ายรถ (จัดเก็บอัตโนมัติในโฟลเดอร์ BW_MOTOR/คลังรถ/${escapeHtml(v.vin)}/รูปถ่ายรถ)</h4>
              ${
                canUploadPhoto
                  ? `<label class="btn-secondary btn-sm cursor-pointer">
                + อัปโหลดรูปรถ
                <input type="file" id="veh-upload-photo" accept="image/*" multiple class="hidden" />
              </label>`
                  : ''
              }
            </div>
            <div id="veh-photo-gallery">${renderPhotoGallery(v.photos)}</div>
          </div>

          <!-- Linked Preps & Deals -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div class="border border-slate-200 rounded-lg p-3">
              <div class="font-semibold text-slate-800 mb-2">ประวัติใบเตรียมรถ / QC (ใบที่ 2)</div>
              ${
                (preps || []).length
                  ? preps
                      .map(
                        (p) => `<div class="flex items-center justify-between py-1.5 border-b border-slate-100"><span><strong>${escapeHtml(p.docNo)}</strong> (${DOC_TYPE_LABELS[p.prepType]})</span>${statusBadge(p.qcStatus)}</div>`
                      )
                      .join('')
                  : '<div class="text-slate-400">ยังไม่มีใบเตรียมรถ</div>'
              }
            </div>
            <div class="border border-slate-200 rounded-lg p-3">
              <div class="font-semibold text-slate-800 mb-2">ประวัติการจอง/ขาย (ใบที่ 3) &amp; ส่งมอบ (ใบที่ 4)</div>
              ${
                (deals || []).length
                  ? deals
                      .map(
                        (dl) => `<div class="flex items-center justify-between py-1.5 border-b border-slate-100"><span><strong>${escapeHtml(dl.docNo)}</strong> — ${escapeHtml(dl.customerId?.fullName)}</span>${statusBadge(dl.settlementStatus)}</div>`
                      )
                      .join('')
                  : '<div class="text-slate-400">ยังไม่มีรายการขาย</div>'
              }
              ${
                delivery
                  ? `<div class="mt-2 p-2 bg-emerald-50 border border-emerald-200 rounded text-emerald-800">ส่งมอบแล้ว: <strong>${escapeHtml(delivery.docNo)}</strong> เมื่อ ${fmtDate(delivery.deliveryDate)}</div>`
                  : ''
              }
            </div>
          </div>
        </div>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#veh-edit-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const payload = {
            licensePlate: fd.get('licensePlate'),
            docsTracking: {
              registrationStatus: fd.get('registrationStatus'),
              greenBookLocation: fd.get('greenBookLocation'),
              prbExpiry: fd.get('prbExpiry') || null,
              theftInsuranceExpiry: fd.get('theftInsuranceExpiry') || null,
              note: fd.get('docsNote') || '',
            },
          };
          if (fd.get('sellingPrice') !== null) payload.sellingPrice = Number(fd.get('sellingPrice'));
          if (fd.get('otherCost') !== null) payload.otherCost = Number(fd.get('otherCost'));
          try {
            const r = await api.put(`/api/vehicles/${v._id}`, payload);
            toast(r.message);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        });

        overlay.querySelector('#veh-upload-photo')?.addEventListener('change', async (e) => {
          if (!e.target.files.length) return;
          try {
            const up = await api.upload(e.target.files, 'VEHICLES', v.vin, 'รูปถ่ายรถ', 'รูปถ่ายรถ');
            const r = await api.post(`/api/vehicles/${v._id}/photos`, {
              photos: up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปถ่ายรถ' })),
            });
            overlay.querySelector('#veh-photo-gallery').innerHTML = renderPhotoGallery(r.data.photos);
            toast('อัปโหลดและบันทึกรูปรถสำเร็จ');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  await load();
}
