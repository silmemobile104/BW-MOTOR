import { api } from '../api.js';
import { escapeHtml, fmtDate, ROLE_LABELS } from '../utils/format.js';
import { renderPagination, bindLiveSearch, refreshIcons } from '../utils/ui.js';

export async function renderAuditLogs(container) {
  let state = { search: '', entity: '', page: 1, limit: 40 };
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center gap-2">
        <input id="aud-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่เอกสาร, ผู้ใช้งาน, การกระทำ..." class="input-field w-72" />
        <select id="aud-entity" class="input-field w-48">
          <option value="">ทุกโมดูล</option>
          <option value="PurchaseAppraisal">ใบที่ 1 / PO</option>
          <option value="VehiclePrep">ใบที่ 2 (QC/เตรียมรถ)</option>
          <option value="Vehicle">คลังรถ (VIN)</option>
          <option value="SalesDeal">ใบที่ 3 (งานขาย)</option>
          <option value="Delivery">ใบที่ 4 (ส่งมอบ)</option>
          <option value="ServiceJob">ศูนย์บริการ &amp; ใบงานช่าง</option>
          <option value="PartRequisition">ใบเบิกอะไหล่ (REQ)</option>
          <option value="ServiceCatalog">รายการค่าบริการช่าง</option>
          <option value="AccountingDoc">บัญชี/ภาษี/VOID</option>
          <option value="StockMovement">ปรับสต็อก</option>
          <option value="Customer">สมาชิก / ลูกค้า</option>
          <option value="User">จัดการพนักงาน (บัญชีผู้ใช้)</option>
          <option value="RolePermission">จัดการสิทธิ์เมนู</option>
        </select>
      </div>
      <div id="aud-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#aud-results');

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/audit-logs', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>วัน-เวลา</th>
              <th>ผู้ใช้งาน (ฝ่าย)</th>
              <th>การกระทำ (Action)</th>
              <th>โมดูล / เลขเอกสาร</th>
              <th>รายละเอียด / ข้อมูลหลังแก้ไข</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (a) => `
              <tr>
                <td class="text-xs text-slate-500 whitespace-nowrap tabular-nums">${fmtDate(a.timestamp, true)}</td>
                <td class="text-xs">
                  <div class="font-semibold text-slate-800">${escapeHtml(a.userSnapshot?.fullName || '-')}</div>
                  <div class="text-slate-400">${escapeHtml(ROLE_LABELS[a.userSnapshot?.role] || a.userSnapshot?.role || '-')}</div>
                </td>
                <td><span class="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-800">${escapeHtml(a.action)}</span></td>
                <td class="text-xs">
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(a.docNo || '-')}</div>
                  <div class="text-slate-400">${escapeHtml(a.entity)}</div>
                </td>
                <td class="text-xs text-slate-600 max-w-md">
                  ${a.note ? `<div class="font-medium text-slate-800 mb-0.5">${escapeHtml(a.note)}</div>` : ''}
                  ${a.after ? `<code class="text-[11px] bg-slate-50 px-1.5 py-0.5 rounded block truncate">${escapeHtml(JSON.stringify(a.after))}</code>` : ''}
                </td>
              </tr>
            `
                    )
                    .join('')
                : `<tr><td colspan="5" class="text-center py-10 text-slate-400">ไม่พบประวัติการใช้งาน</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
    `;

    resultsBox.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        state.page = Number(b.dataset.page);
        load();
      };
    });
    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#aud-search'), (val) => {
    state.search = val;
    state.page = 1;
    load();
  });
  container.querySelector('#aud-entity').addEventListener('change', (e) => {
    state.entity = e.target.value;
    state.page = 1;
    load();
  });

  await load();
}
