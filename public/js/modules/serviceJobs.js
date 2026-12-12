import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  renderPhotoGallery,
  bindLiveSearch,
  renderInStockProductPicker,
  bindInStockProductPickers,
  refreshIcons,
} from '../utils/ui.js';
import { openCustomerFormModal } from '../utils/smartcard.js';

const CLAIM_LABELS = {
  NONE: '-',
  OEM_HONDA_YAMAHA: 'เคลมศูนย์ (Honda/Yamaha)',
  INSURANCE: 'เคลมประกันภัย',
  SHOP_WARRANTY: 'รับประกันร้าน BW MOTOR',
};

export async function renderServiceJobs(container, { user, allowedMenus = [] }) {
  let state = { jobType: '', status: '', search: '' };
  const canCreate = ['MANAGEMENT', 'SALES', 'INSPECTION'].includes(user.role) || allowedMenus.includes('service-jobs');
  const canIssuePart = ['MANAGEMENT', 'INVENTORY'].includes(user.role) || allowedMenus.includes('inventory');
  const canQC = ['MANAGEMENT', 'INSPECTION'].includes(user.role) || allowedMenus.includes('inspection');
  const canBill = ['MANAGEMENT', 'ACCOUNTING', 'SALES'].includes(user.role) || allowedMenus.includes('accounting') || allowedMenus.includes('service-jobs');

  const custRes = await api.get('/api/customers', { limit: 200 });
  let customers = custRes.data || [];
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <input id="job-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขใบงาน, ทะเบียน, ลูกค้า, รุ่นรถ..." class="input-field w-64" />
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
        </div>
        ${canCreate ? `<button id="btn-new-job" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เปิดใบงานซ่อม / แต่ง / เคลม</button>` : ''}
      </div>

      <div id="job-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#job-results');

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/service-jobs', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่ใบงาน</th>
              <th>ประเภท / เคลม</th>
              <th>ลูกค้า / รถ</th>
              <th>อาการแจ้ง / รายละเอียด</th>
              <th class="text-right">ยอดรวมค่าอะไหล่+แรง</th>
              <th>สถานะ</th>
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (j) => `
              <tr>
                <td>
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(j.jobNo)}</div>
                  <div class="text-[11px] text-slate-500">${fmtDate(j.createdAt)}</div>
                </td>
                <td class="text-xs">
                  <div class="font-semibold">${DOC_TYPE_LABELS[j.jobType]}</div>
                  ${j.jobType === 'CLAIM' ? `<div class="text-amber-700">${escapeHtml(CLAIM_LABELS[j.claimCategory] || '')}</div>` : ''}
                </td>
                <td>
                  <div class="font-semibold">${escapeHtml(j.customerId?.fullName)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(j.vehicleInfo?.brand)} ${escapeHtml(j.vehicleInfo?.model)} • ${escapeHtml(j.vehicleInfo?.licensePlate || '-')}</div>
                </td>
                <td class="text-xs text-slate-700 max-w-xs truncate">${escapeHtml(j.symptomOrRequest)}</td>
                <td class="text-right tabular-nums font-semibold">฿${fmtMoney(j.totalAmount)}</td>
                <td>${statusBadge(j.status)}</td>
                <td class="text-right whitespace-nowrap space-x-1">
                  <button type="button" data-open-job="${j._id}" class="btn-primary btn-sm">จัดการใบงาน</button>
                  <button type="button" data-print-job="${j._id}" class="btn-secondary btn-sm" title="พิมพ์ใบงาน A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                </td>
              </tr>
            `
                    )
                    .join('')
                : `<tr><td colspan="7" class="text-center py-10 text-slate-400">ไม่พบใบงานศูนย์บริการ</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;

    resultsBox.querySelectorAll('[data-open-job]').forEach((b) => {
      b.onclick = () => openJobDetailModal(b.dataset.openJob);
    });
    resultsBox.querySelectorAll('[data-print-job]').forEach((b) => {
      b.onclick = () => openPrintWindow('SERVICE_JOB', b.dataset.printJob);
    });
    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#job-search'), (val) => {
    state.search = val;
    load();
  });
  container.querySelector('#job-type').addEventListener('change', (e) => {
    state.jobType = e.target.value;
    load();
  });
  container.querySelector('#job-status').addEventListener('change', (e) => {
    state.status = e.target.value;
    load();
  });
  container.querySelector('#btn-new-job')?.addEventListener('click', openNewJobModal);

  async function openNewJobModal() {
    try {
      const freshCust = await api.get('/api/customers', { limit: 200 });
      customers = freshCust.data || [];
    } catch {
      // keep existing cache
    }
    openModal({
      title: 'เปิดใบงานศูนย์บริการ (ซ่อม / แต่ง / เคลม)',
      size: 'lg',
      bodyHtml: `
        <form id="new-job-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">ประเภทงาน *</label>
              <select name="jobType" id="nj-type" class="input-field">
                <option value="REPAIR">งานซ่อม / เช็กระยะ</option>
                <option value="TUNING">งานแต่งรถ / ติดตั้งชุดแต่ง</option>
                <option value="CLAIM">งานเคลม (ศูนย์/ประกัน/ร้าน)</option>
              </select>
            </div>
            <div>
              <label class="form-label">หมวดเคลม (เฉพาะงานเคลม)</label>
              <select name="claimCategory" class="input-field">
                <option value="NONE">ไม่ใช่เคลม</option>
                <option value="OEM_HONDA_YAMAHA">เคลมศูนย์ Honda/Yamaha</option>
                <option value="INSURANCE">เคลมบริษัทประกันภัย</option>
                <option value="SHOP_WARRANTY">รับประกันร้าน BW MOTOR</option>
              </select>
            </div>
            <div>
              <label class="form-label">เลขที่อ้างอิงเคลม</label>
              <input name="claimReferenceNo" class="input-field" placeholder="ถ้ามี" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="form-label !mb-0">ลูกค้า *</label>
                <button type="button" id="nj-quick-add-cust" class="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1">
                  <i data-lucide="credit-card" class="w-3.5 h-3.5"></i> + เพิ่มลูกค้า / อ่านบัตร
                </button>
              </div>
              <select name="customerId" id="nj-customer" required class="input-field">
                ${
                  customers.length
                    ? customers.map((c) => `<option value="${c._id}">${escapeHtml(c.fullName)} (${escapeHtml(c.phone)})</option>`).join('')
                    : `<option value="">-- ยังไม่มีลูกค้า กรุณากด "+ เพิ่มลูกค้า / อ่านบัตร" --</option>`
                }
              </select>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="form-label">ยี่ห้อ *</label>
                <select name="brand" class="input-field"><option value="HONDA">HONDA</option><option value="YAMAHA">YAMAHA</option></select>
              </div>
              <div>
                <label class="form-label">รุ่นรถ *</label>
                <input name="model" required class="input-field" placeholder="เช่น PCX 160" />
              </div>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-3">
            <div><label class="form-label">ทะเบียนรถ</label><input name="licensePlate" class="input-field" /></div>
            <div><label class="form-label">VIN (ถ้ามี)</label><input name="vin" class="input-field uppercase" /></div>
            <div><label class="form-label">เลขไมล์ (กม.)</label><input type="number" name="mileage" value="0" class="input-field tabular-nums" /></div>
          </div>

          <div>
            <label class="form-label">อาการแจ้งซ่อม / รายการแต่ง / รายละเอียดเคลม *</label>
            <textarea name="symptomOrRequest" rows="2" required class="input-field"></textarea>
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div class="col-span-2"><label class="form-label">ค่าบริการ/ค่าแรงเบื้องต้น (รายการ)</label><input name="laborDesc" class="input-field" placeholder="เช่น ค่าแรงเช็กระยะ" /></div>
            <div><label class="form-label">ค่าแรง (บาท)</label><input type="number" name="laborAmt" value="0" min="0" class="input-field tabular-nums" /></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="new-job-form" class="btn-primary">เปิดใบงานศูนย์บริการ</button>
      `,
      onMount(overlay, close) {
        const custSel = overlay.querySelector('#nj-customer');
        function upsertCustomerOption(cust) {
          if (!cust?._id) return;
          const idx = customers.findIndex((c) => c._id === cust._id);
          if (idx >= 0) customers[idx] = cust;
          else customers.unshift(cust);
          custSel.innerHTML = customers
            .map((c) => `<option value="${c._id}">${escapeHtml(c.fullName)} (${escapeHtml(c.phone)})</option>`)
            .join('');
          custSel.value = cust._id;
        }
        overlay.querySelector('#nj-quick-add-cust')?.addEventListener('click', () => {
          openCustomerFormModal({
            onSaved: (saved) => upsertCustomerOption(saved),
            onSelectExisting: (existing) => upsertCustomerOption(existing),
          });
        });

        overlay.querySelector('#new-job-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const laborItems = [];
          if (fd.get('laborDesc') && Number(fd.get('laborAmt')) >= 0) {
            laborItems.push({ description: fd.get('laborDesc'), amount: Number(fd.get('laborAmt')) });
          }
          try {
            const r = await api.post('/api/service-jobs', {
              jobType: fd.get('jobType'),
              claimCategory: fd.get('claimCategory'),
              claimReferenceNo: fd.get('claimReferenceNo'),
              customerId: fd.get('customerId'),
              vehicleInfo: {
                brand: fd.get('brand'),
                model: fd.get('model'),
                licensePlate: fd.get('licensePlate'),
                vin: fd.get('vin'),
                mileage: Number(fd.get('mileage') || 0),
              },
              symptomOrRequest: fd.get('symptomOrRequest'),
              laborItems,
            });
            toast(r.message);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function openJobDetailModal(id) {
    const res = await api.get(`/api/service-jobs/${id}`);
    const j = res.data;
    const isClosed = ['COMPLETED', 'CANCELLED'].includes(j.status);
    let beforePhotos = [...(j.beforePhotos || [])];
    let afterPhotos = [...(j.afterPhotos || [])];
    let laborItems = (j.laborItems || []).map((l) => ({ description: l.description, amount: l.amount }));

    const { overlay, close } = openModal({
      title: `ใบงานศูนย์บริการ — ${j.jobNo}`,
      subtitle: `${DOC_TYPE_LABELS[j.jobType]} • ${j.customerId?.fullName} • ${j.vehicleInfo?.brand} ${j.vehicleInfo?.model} (${j.vehicleInfo?.licensePlate || '-'})`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div class="flex items-center gap-2">
              <span>สถานะ: ${statusBadge(j.status)}</span>
              ${j.billedDocId ? `<span class="text-xs text-emerald-700 font-semibold">ออกบิลแล้ว: ${escapeHtml(j.billedDocId.docNo)}</span>` : ''}
            </div>
            <div class="flex gap-2">
              <button type="button" id="jb-print" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบงาน A4</button>
              ${j.billedDocId && j.billedDocId.docType === 'TAX_INV_RECEIPT' ? `<button type="button" id="jb-print-bill" class="btn-secondary btn-sm">พิมพ์ใบเสร็จ/ใบกำกับภาษี</button>` : ''}
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><label class="form-label">อาการแจ้ง / รายละเอียดงาน</label><textarea id="jb-symptom" rows="2" ${isClosed ? 'disabled' : ''} class="input-field">${escapeHtml(j.symptomOrRequest)}</textarea></div>
            <div><label class="form-label">บันทึกช่าง / การตรวจวิเคราะห์</label><textarea id="jb-note" rows="2" ${isClosed ? 'disabled' : ''} class="input-field">${escapeHtml(j.mechanicNote || '')}</textarea></div>
          </div>

          ${
            !isClosed && canCreate
              ? `<div class="flex items-center gap-2">
                   <label class="text-xs font-semibold text-slate-600">อัปเดตสถานะงาน:</label>
                   <select id="jb-status-sel" class="input-field w-48">
                     <option value="OPEN" ${j.status === 'OPEN' ? 'selected' : ''}>เปิดใบงาน</option>
                     <option value="IN_PROGRESS" ${j.status === 'IN_PROGRESS' ? 'selected' : ''}>กำลังดำเนินการ</option>
                     <option value="WAIT_PARTS" ${j.status === 'WAIT_PARTS' ? 'selected' : ''}>รออะไหล่</option>
                     <option value="WAIT_CLAIM_APPROVAL" ${j.status === 'WAIT_CLAIM_APPROVAL' ? 'selected' : ''}>รอผลอนุมัติเคลม</option>
                   </select>
                 </div>`
              : ''
          }

          <!-- Parts Issued -->
          <div class="border border-slate-200 rounded-lg p-3 space-y-2.5">
            <div class="font-display font-semibold text-slate-800">รายการอะไหล่ / ชุดแต่งที่เบิกใช้ (รวม ฿${fmtMoney(j.totalPartsAmount)})</div>
            <table class="data-table">
              <thead><tr><th>รายการ</th><th class="text-right">จำนวน</th><th class="text-right">ราคา/หน่วย</th><th class="text-right">รวม</th></tr></thead>
              <tbody>
                ${
                  (j.issuedParts || []).length
                    ? j.issuedParts
                        .map(
                          (p) => `<tr><td>${escapeHtml(p.name)} <span class="text-xs text-slate-400">(${escapeHtml(p.sku)})</span></td><td class="text-right tabular-nums">${fmtInt(p.qty)}</td><td class="text-right tabular-nums">฿${fmtMoney(p.unitPrice)}</td><td class="text-right tabular-nums font-semibold">฿${fmtMoney(p.totalPrice)}</td></tr>`
                        )
                        .join('')
                    : '<tr><td colspan="4" class="text-center py-3 text-slate-400">ยังไม่มีการเบิกอะไหล่</td></tr>'
                }
              </tbody>
            </table>
            ${
              !isClosed && canIssuePart
                ? `<form id="jb-issue-form" class="flex flex-wrap gap-2 items-end pt-2 border-t border-slate-200">
                     <div class="flex-1 min-w-[260px]">
                       <label class="text-xs font-semibold text-slate-600 block mb-1">เบิกอะไหล่/ชุดแต่งเพิ่ม (ฝ่ายสต็อก — เฉพาะสินค้าที่มีในสต็อก)</label>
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
                     <button type="submit" class="btn-primary">ฝ่ายสต็อกตัดเบิกอะไหล่</button>
                   </form>`
                : ''
            }
          </div>

          <!-- Labor Items -->
          <div class="border border-slate-200 rounded-lg p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-display font-semibold text-slate-800">รายการค่าแรง / ค่าบริการ (รวม ฿${fmtMoney(j.totalLaborAmount)})</span>
              ${!isClosed && canCreate ? `<button type="button" id="jb-add-labor" class="btn-secondary btn-sm">+ เพิ่มค่าแรง</button>` : ''}
            </div>
            <div id="jb-labor-list" class="space-y-1.5"></div>
          </div>

          <!-- Photos Before / After -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="border border-slate-200 rounded-lg p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-700">รูปก่อนซ่อม/แต่ง (Before)</span>
                ${!isClosed && canCreate ? `<label class="btn-secondary btn-sm cursor-pointer">+ รูปก่อนทำ<input type="file" id="jb-up-before" accept="image/*" multiple class="hidden" /></label>` : ''}
              </div>
              <div id="jb-gal-before">${renderPhotoGallery(beforePhotos)}</div>
            </div>
            <div class="border border-slate-200 rounded-lg p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-700">รูปหลังซ่อม/QC (After)</span>
                ${!isClosed && canCreate ? `<label class="btn-secondary btn-sm cursor-pointer">+ รูปหลังทำ<input type="file" id="jb-up-after" accept="image/*" multiple class="hidden" /></label>` : ''}
              </div>
              <div id="jb-gal-after">${renderPhotoGallery(afterPhotos)}</div>
            </div>
          </div>

          <!-- Billing Section (only when QC_PASSED) -->
          ${
            j.status === 'QC_PASSED' && canBill
              ? `
          <form id="jb-bill-form" class="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2.5">
            <div class="font-display font-semibold text-emerald-900">ผ่าน QC แล้ว — ออกบิลปิดใบงาน (ยอดรวม ฿${fmtMoney(j.totalAmount)})</div>
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <div>
                <label class="text-xs font-semibold text-slate-700">ออกเอกสารเป็น</label>
                <select name="billAs" class="input-field">
                  <option value="TAX_INV_RECEIPT">ใบกำกับภาษี/ใบเสร็จรับเงิน</option>
                  ${j.jobType === 'CLAIM' && ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) ? '<option value="AR_CLAIM">ตั้งลูกหนี้เคลม (AR_CLAIM)</option>' : ''}
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-700">ช่องทางชำระ</label>
                <select name="paymentMethod" class="input-field">
                  <option value="CASH">เงินสด</option>
                  <option value="QR">QR PromptPay</option>
                  <option value="TRANSFER">โอนธนาคาร</option>
                </select>
              </div>
              <div>
                <label class="text-xs font-semibold text-slate-700">โหมด VAT</label>
                <select name="vatMode" class="input-field">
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
        </div>
      `,
      footerHtml: `
        ${!isClosed && canCreate ? `<button type="button" id="jb-save" class="btn-secondary">บันทึกใบงาน</button>` : ''}
        ${!isClosed && canQC && j.status !== 'QC_PASSED' ? `<button type="button" id="jb-qc-pass" class="btn-emerald"><i data-lucide="check-circle" class="w-4 h-4"></i> ตรวจ QC ผ่าน (QC_PASSED)</button>` : ''}
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
    });

    function renderLabors() {
      const box = overlay.querySelector('#jb-labor-list');
      if (!laborItems.length) {
        box.innerHTML = '<div class="text-xs text-slate-400">ยังไม่มีรายการค่าแรง</div>';
        return;
      }
      box.innerHTML = laborItems
        .map(
          (l, i) => `
        <div class="flex gap-2 items-center">
          <input data-li="${i}" data-lf="description" value="${escapeHtml(l.description)}" ${isClosed ? 'disabled' : ''} class="input-field flex-1 text-xs" placeholder="รายละเอียดค่าแรง" />
          <input type="number" data-li="${i}" data-lf="amount" value="${l.amount}" ${isClosed ? 'disabled' : ''} class="input-field w-28 text-right text-xs tabular-nums" />
          ${!isClosed ? `<button type="button" data-ldel="${i}" class="text-rose-600 px-1.5">&times;</button>` : ''}
        </div>
      `
        )
        .join('');
      box.querySelectorAll('[data-lf]').forEach((inp) => {
        inp.onchange = () => {
          const i = Number(inp.dataset.li);
          laborItems[i][inp.dataset.lf] = inp.dataset.lf === 'amount' ? Number(inp.value || 0) : inp.value;
        };
      });
      box.querySelectorAll('[data-ldel]').forEach((b) => {
        b.onclick = () => {
          laborItems.splice(Number(b.dataset.ldel), 1);
          renderLabors();
        };
      });
    }
    renderLabors();

    overlay.querySelector('#jb-add-labor')?.addEventListener('click', () => {
      laborItems.push({ description: '', amount: 0 });
      renderLabors();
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
        openJobDetailModal(j._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-save')?.addEventListener('click', async () => {
      try {
        const r = await api.put(`/api/service-jobs/${j._id}`, {
          status: overlay.querySelector('#jb-status-sel')?.value || j.status,
          symptomOrRequest: overlay.querySelector('#jb-symptom').value,
          mechanicNote: overlay.querySelector('#jb-note').value,
          laborItems: laborItems.filter((l) => l.description.trim()),
          beforePhotos,
          afterPhotos,
        });
        toast(r.message);
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-qc-pass')?.addEventListener('click', async () => {
      try {
        const r = await api.put(`/api/service-jobs/${j._id}/qc`, { passed: true, qcNote: 'ตรวจงานเรียบร้อย ผ่าน QC' });
        toast(r.message);
        close();
        load();
        openJobDetailModal(j._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#jb-bill-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await api.post(`/api/service-jobs/${j._id}/bill`, Object.fromEntries(fd));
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
  }

  await load();
}
