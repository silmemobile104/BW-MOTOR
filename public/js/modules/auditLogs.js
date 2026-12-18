import { api } from '../api.js';
import { escapeHtml, fmtDate, ROLE_LABELS } from '../utils/format.js';
import { renderPagination, bindLiveSearch, openModal, refreshIcons } from '../utils/ui.js';
import { renderEmptyState } from '../components/uiKit.js';

const ACTION_LABELS = {
  CREATE_PURCHASE: 'สร้างเอกสารจัดซื้อ / ใบประเมิน (ใบที่ 1)',
  SUBMIT_INSPECTION: 'บันทึกผลตรวจสภาพรถมือ 2',
  SUBMIT_PRICING: 'เสนอราคาขอซื้อส่งอนุมัติ',
  RECEIVE_PURCHASE: 'รับรถ / อะไหล่เข้าคลังตามเอกสาร',
  APPROVE_PURCHASE: 'อนุมัติใบประเมิน / ใบสั่งซื้อ PO',
  REJECT_PURCHASE: 'ไม่อนุมัติใบประเมิน / ใบสั่งซื้อ PO',
  DECIDE_PURCHASE: 'พิจารณาอนุมัติใบจัดซื้อ (ใบที่ 1)',
  CREATE_PREP: 'เปิดใบเตรียมรถ / QC (ใบที่ 2)',
  UPDATE_PREP: 'อัปเดตรายการตรวจใบเตรียมรถ',
  ISSUE_PART_PREP: 'เบิกอะไหล่เข้าใบเตรียมรถ',
  UPDATE_PREP_LABOR: 'อัปเดตค่าแรง/ซ่อมภายนอกใบเตรียมรถ',
  ADD_PREP_LABOR_ITEM: 'เพิ่มรายการค่าแรงเข้าต้นทุนรถ',
  DELETE_PREP_LABOR_ITEM: 'ลบรายการค่าแรงใบเตรียมรถ',
  SUBMIT_QC: 'บันทึกผลตรวจ QC (ใบที่ 2)',
  UPDATE_VEHICLE: 'แก้ไขข้อมูลรถ / ทะเบียน / เล่มเขียว',
  CREATE_DEAL: 'เปิดใบจอง / ดีลขาย (ใบที่ 3)',
  UPDATE_FINANCE_STATUS: 'อัปเดตสถานะไฟแนนซ์',
  ADD_DEAL_PAYMENT: 'บันทึกรับเงินลูกค้า (ใบที่ 3)',
  UPDATE_DEAL_PAYMENT: 'แก้ไขรายการรับเงินลูกค้า',
  DELETE_DEAL_PAYMENT: 'ลบรายการรับเงินลูกค้า',
  VERIFY_SETTLEMENT: 'ฝ่ายบัญชียืนยันรับเงินครบถ้วน (ใบที่ 3)',
  VERIFY_DEAL_SETTLEMENT: 'ฝ่ายบัญชียืนยันรับเงินครบถ้วน (ใบที่ 3)',
  CANCEL_DEAL: 'ยกเลิกใบจอง / ดีลขาย',
  APPROVE_DISCOUNT: 'อนุมัติส่วนลดพิเศษ',
  REJECT_DISCOUNT: 'ไม่อนุมัติส่วนลดพิเศษ',
  CREATE_DELIVERY: 'ออกใบส่งมอบรถ (ใบที่ 4)',
  CREATE_POS_SALE: 'ขายหน้าร้าน (POS)',
  CREATE_SERVICE_JOB: 'เปิดใบงานช่าง / ศูนย์บริการ',
  UPDATE_SERVICE_JOB: 'อัปเดตใบงานช่าง',
  QC_SERVICE_JOB: 'ตรวจ QC ใบงานช่าง',
  BILL_SERVICE_JOB: 'ออกบิลใบงานช่าง',
  CREATE_PART_REQUISITION: 'สร้างใบเบิกอะไหล่ (REQ)',
  ISSUE_PART_REQUISITION: 'อนุมัติจ่ายอะไหล่และตัดสต็อก',
  REJECT_PART_REQUISITION: 'ปฏิเสธใบเบิกอะไหล่',
  CANCEL_PART_REQUISITION: 'ยกเลิกใบเบิกอะไหล่',
  CREATE_ACCOUNTING_DOC: 'สร้างเอกสารการเงิน / ภาษี',
  ISSUE_INVOICE_FROM_DEAL: 'ออกใบกำกับภาษีจากใบขาย',
  RECORD_SETTLEMENT: 'บันทึกรับชำระ AR / จ่ายชำระ AP',
  REQUEST_VOID_DOC: 'ส่งคำขอยกเลิกเอกสาร (VOID)',
  VOID_ACCOUNTING_DOC: 'ยกเลิกเอกสารการเงิน (VOID)',
  APPROVE_VOID_DOC: 'อนุมัติยกเลิกเอกสารการเงิน (VOID)',
  CREATE_ACCOUNT: 'เพิ่มรหัสบัญชี (COA)',
  UPDATE_ACCOUNT: 'แก้ไขรหัสบัญชี (COA)',
  DELETE_ACCOUNT: 'ลบรหัสบัญชี (COA)',
  CREATE_JOURNAL_ENTRY: 'บันทึกรายการสมุดรายวัน (JV)',
  RECORD_EXPENSE: 'บันทึกค่าใช้จ่ายดำเนินงาน',
  RECORD_FINANCE_COMMISSION: 'บันทึกรายได้ค่าคอมไฟแนนซ์',
  RECORD_EQUITY: 'บันทึกเงินทุน / เงินถอนเจ้าของ',
  VOID_JOURNAL_ENTRY: 'กลับรายการสมุดรายวัน (VOID JV)',
  MOVE_STOCK_BUCKET: 'โอนย้ายคลังอะไหล่ (3 คลัง)',
  REQUEST_STOCK_ADJUST: 'ขอปรับยอดตรวจนับสต็อก',
  APPROVE_STOCK_ADJUST: 'อนุมัติปรับยอดสต็อก',
  UPDATE_PERMISSIONS: 'ปรับปรุงสิทธิ์เมนู (RBAC)',
  RESET_PERMISSIONS: 'คืนค่าสิทธิ์เมนูเริ่มต้น',
  CREATE_USER: 'สร้างบัญชีพนักงานใหม่',
  UPDATE_USER: 'แก้ไขข้อมูล / สิทธิ์พนักงาน',
  UPDATE_SETTINGS: 'แก้ไขตั้งค่าร้าน / ข้อมูลเจ้าของ',
  CREATE_FINANCE_COMPANY: 'เพิ่มบริษัทไฟแนนซ์ & ตารางดอกเบี้ย',
  UPDATE_FINANCE_COMPANY: 'ปรับปรุงข้อมูล / ตารางดอกเบี้ยไฟแนนซ์',
};

const ENTITY_LABELS = {
  PurchaseAppraisal: 'ใบที่ 1 / PO',
  VehiclePrep: 'ใบที่ 2 (QC)',
  Vehicle: 'คลังรถ',
  SalesDeal: 'ใบที่ 3 (งานขาย)',
  Delivery: 'ใบที่ 4 (ส่งมอบ)',
  ServiceJob: 'ใบงานช่าง',
  PartRequisition: 'ใบเบิกอะไหล่',
  ServiceCatalog: 'แคตตาล็อกบริการ',
  AccountingDoc: 'เอกสารบัญชี',
  Account: 'ผังบัญชี 5 หมวด',
  JournalEntry: 'สมุดรายวัน (JV)',
  StockMovement: 'เคลื่อนไหวสต็อก',
  Customer: 'สมาชิก / ลูกค้า',
  User: 'พนักงาน',
  RolePermission: 'สิทธิ์เมนู',
  Setting: 'ตั้งค่าร้าน',
  FinanceCompany: 'ไฟแนนซ์ & ตารางดอกเบี้ย',
};

function fmtVal(v) {
  if (v === null || v === undefined || v === '') return '-';
  if (typeof v === 'boolean') return v ? 'ใช่' : 'ไม่ใช่';
  if (typeof v === 'number') return v.toLocaleString('th-TH');
  if (typeof v === 'object') {
    const s = JSON.stringify(v);
    return s.length > 40 ? `${s.slice(0, 38)}…` : s;
  }
  const str = String(v);
  return str.length > 40 ? `${str.slice(0, 38)}…` : str;
}

function buildDiffPairs(before, after) {
  const b = before && typeof before === 'object' ? before : {};
  const a = after && typeof after === 'object' ? after : {};
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  const pairs = [];
  for (const k of keys) {
    const bv = b[k];
    const av = a[k];
    if (JSON.stringify(bv) === JSON.stringify(av)) continue;
    pairs.push({ key: k, before: bv, after: av, hasBefore: Object.prototype.hasOwnProperty.call(b, k) });
  }
  return pairs;
}

export async function renderAuditLogs(container) {
  let state = { search: '', entity: '', page: 1, limit: 40 };
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center gap-2">
        <input id="aud-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่เอกสาร, ผู้ใช้งาน, การกระทำ..." class="input-field w-72" />
        <select id="aud-entity" class="input-field w-52">
          <option value="">ทุกโมดูล</option>
          <option value="PurchaseAppraisal">ใบที่ 1 / PO</option>
          <option value="VehiclePrep">ใบที่ 2 (QC/เตรียมรถ)</option>
          <option value="Vehicle">คลังรถ (VIN)</option>
          <option value="SalesDeal">ใบที่ 3 (งานขาย)</option>
          <option value="Delivery">ใบที่ 4 (ส่งมอบ)</option>
          <option value="ServiceJob">ศูนย์บริการ &amp; ใบงานช่าง</option>
          <option value="PartRequisition">ใบเบิกอะไหล่ (REQ)</option>
          <option value="ServiceCatalog">รายการค่าบริการช่าง</option>
          <option value="AccountingDoc">บัญชี / ภาษี / VOID</option>
          <option value="Account">ผังบัญชี 5 หมวด (COA)</option>
          <option value="JournalEntry">สมุดรายวัน (JV)</option>
          <option value="StockMovement">ปรับสต็อก</option>
          <option value="Customer">สมาชิก / ลูกค้า</option>
          <option value="User">จัดการพนักงาน</option>
          <option value="RolePermission">จัดการสิทธิ์เมนู</option>
          <option value="Setting">ตั้งค่าร้าน</option>
        </select>
      </div>
      <div id="aud-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#aud-results');

  function openDiffModal(log) {
    const label = ACTION_LABELS[log.action] || log.action;
    const pairs = buildDiffPairs(log.before, log.after);
    openModal({
      title: label,
      subtitle: `${log.userSnapshot?.fullName || '-'} (${ROLE_LABELS[log.userSnapshot?.role] || log.userSnapshot?.role || '-'}) • ${fmtDate(log.timestamp, true)}`,
      size: 'lg',
      dirtyGuard: false,
      bodyHtml: `
        <div class="space-y-4 text-sm">
          ${log.note ? `<div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">${escapeHtml(log.note)}</div>` : ''}
          ${
            pairs.length
              ? `<div class="overflow-x-auto border border-slate-200 rounded-lg">
                  <table class="data-table text-xs">
                    <thead><tr><th>ฟิลด์</th><th>ค่าก่อนแก้</th><th>ค่าหลังแก้</th></tr></thead>
                    <tbody>
                      ${pairs
                        .map(
                          (p) => `
                        <tr>
                          <td class="font-mono font-semibold text-slate-700 whitespace-nowrap">${escapeHtml(p.key)}</td>
                          <td class="text-rose-700 bg-rose-50/40 break-all">${p.hasBefore ? escapeHtml(JSON.stringify(p.before)) : '<span class="text-slate-400">-</span>'}</td>
                          <td class="text-emerald-800 bg-emerald-50/40 break-all">${escapeHtml(JSON.stringify(p.after))}</td>
                        </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : `<div class="text-xs text-slate-400">ไม่มีรายละเอียดการเปลี่ยนแปลงฟิลด์</div>`
          }
        </div>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ปิด</button>`,
    });
  }

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/audit-logs', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = rows.length
      ? `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>วัน-เวลา</th>
              <th>ผู้ดำเนินการ</th>
              <th>การกระทำ</th>
              <th>โมดูล / เอกสาร</th>
              <th>การเปลี่ยนแปลง (ก่อน → หลัง)</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((a, idx) => {
                const thLabel = ACTION_LABELS[a.action] || a.action;
                const pairs = buildDiffPairs(a.before, a.after);
                const shown = pairs.slice(0, 3);
                const isDanger = /VOID|REJECT|CANCEL|DELETE/.test(a.action || '');
                return `
              <tr>
                <td class="text-xs text-slate-500 whitespace-nowrap tabular-nums">${fmtDate(a.timestamp, true)}</td>
                <td class="text-xs whitespace-nowrap">
                  <div class="font-semibold text-slate-800">${escapeHtml(a.userSnapshot?.fullName || '-')}</div>
                  <div class="text-slate-400">${escapeHtml(ROLE_LABELS[a.userSnapshot?.role] || a.userSnapshot?.role || '-')}</div>
                </td>
                <td>
                  <div class="text-sm font-semibold ${isDanger ? 'text-rose-700' : 'text-slate-900'}">${escapeHtml(thLabel)}</div>
                  ${thLabel !== a.action ? `<div class="text-[10px] font-mono text-slate-400">${escapeHtml(a.action)}</div>` : ''}
                </td>
                <td class="text-xs whitespace-nowrap">
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(a.docNo || '-')}</div>
                  <div class="text-slate-400">${escapeHtml(ENTITY_LABELS[a.entity] || a.entity)}</div>
                </td>
                <td class="text-xs text-slate-600 max-w-md">
                  ${a.note ? `<div class="font-medium text-slate-800 mb-1">${escapeHtml(a.note)}</div>` : ''}
                  ${
                    shown.length
                      ? `<div class="flex flex-wrap gap-1">
                          ${shown
                            .map(
                              (p) => `
                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px]">
                              <span class="text-slate-500">${escapeHtml(p.key)}:</span>
                              ${p.hasBefore ? `<span class="text-rose-600 line-through">${escapeHtml(fmtVal(p.before))}</span><span class="text-slate-400">→</span>` : ''}
                              <span class="font-semibold text-slate-800">${escapeHtml(fmtVal(p.after))}</span>
                            </span>`
                            )
                            .join('')}
                          ${pairs.length > 3 ? `<button type="button" data-aud-diff="${idx}" class="text-[11px] font-semibold text-[#1D4ED8] hover:underline px-1">+ดูอีก ${pairs.length - 3}</button>` : ''}
                        </div>`
                      : a.before || a.after
                      ? `<button type="button" data-aud-diff="${idx}" class="text-[11px] font-semibold text-[#1D4ED8] hover:underline">ดูรายละเอียด</button>`
                      : '<span class="text-slate-400">-</span>'
                  }
                </td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
    `
      : renderEmptyState({ icon: 'history', title: 'ไม่พบประวัติการใช้งานตามเงื่อนไข', compact: true });

    resultsBox.querySelectorAll('[data-aud-diff]').forEach((b) => {
      b.onclick = () => openDiffModal(rows[Number(b.dataset.audDiff)]);
    });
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
