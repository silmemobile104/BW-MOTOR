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

export async function renderVehicles(container, { user, canSeeCosts }) {
  let state = { search: '', brand: '', condition: '', status: '', agingOnly: false, page: 1, limit: 20 };
  const canEditDocs = ['MANAGEMENT', 'INVENTORY', 'SALES', 'ACCOUNTING'].includes(user.role);
  const canEditPrice = ['MANAGEMENT', 'PURCHASING', 'ACCOUNTING'].includes(user.role);
  const canUploadPhoto = ['MANAGEMENT', 'INSPECTION', 'INVENTORY', 'PURCHASING'].includes(user.role);
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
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
          <select id="veh-status" class="input-field w-44">
            <option value="">ทุกสถานะ</option>
            <option value="IN_PREP">กำลังเตรียมรถ/ปรับสภาพ</option>
            <option value="READY_FOR_SALE">พร้อมขาย</option>
            <option value="RESERVED">ติดจอง</option>
            <option value="FINANCE_PENDING">รอผลไฟแนนซ์</option>
            <option value="FINANCE_APPROVED">อนุมัติไฟแนนซ์แล้ว</option>
            <option value="READY_FOR_DELIVERY">พร้อมส่งมอบ</option>
            <option value="DELIVERED">ส่งมอบแล้ว</option>
          </select>
          <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 px-2.5 py-2 rounded-lg border border-rose-200 cursor-pointer">
            <input type="checkbox" id="veh-aging" class="rounded border-rose-300" />
            <span id="veh-aging-lbl">เฉพาะรถค้างสต็อก</span>
          </label>
        </div>
        <div class="text-xs text-slate-500">ทั้งหมด <strong id="veh-total" class="text-slate-900 tabular-nums">0</strong> คัน</div>
      </div>
      <div id="veh-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#veh-results');

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/vehicles', {
      ...state,
      agingOnly: state.agingOnly ? 'true' : '',
    });
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    container.querySelector('#veh-total').textContent = fmtInt(res.total);
    if (res.agingThresholdDays) {
      container.querySelector('#veh-aging-lbl').textContent = `เฉพาะรถค้างสต็อก (≥${res.agingThresholdDays} วัน)`;
    }

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>รุ่นรถ / สี / ปี</th>
              <th>VIN / เลขเครื่อง / ทะเบียน</th>
              <th>สภาพ</th>
              <th>สถานะรถ</th>
              <th>เล่มเขียว / ทะเบียน</th>
              <th class="text-right">อายุสต็อก</th>
              ${canSeeCosts ? '<th class="text-right">ต้นทุนรวม</th>' : ''}
              <th class="text-right">ราคาขาย</th>
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (v) => `
              <tr>
                <td>
                  <div class="font-semibold text-slate-900">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(v.modelSnapshot?.subModel || '')} • สี${escapeHtml(v.color)} • ปี ${v.year}</div>
                </td>
                <td class="text-xs tabular-nums">
                  <div class="font-semibold text-slate-800">${escapeHtml(v.vin)}</div>
                  <div class="text-slate-500">เครื่อง: ${escapeHtml(v.engineNo)} ${v.licensePlate ? '• ' + escapeHtml(v.licensePlate) : ''}</div>
                </td>
                <td><span class="px-2 py-0.5 rounded text-xs font-semibold ${v.condition === 'NEW' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-700'}">${DOC_TYPE_LABELS[v.condition]}</span></td>
                <td>${statusBadge(v.status)}</td>
                <td class="text-xs">
                  <div class="font-medium text-slate-700">${escapeHtml(GREENBOOK_LABELS[v.docsTracking?.greenBookLocation] || '-')}</div>
                  <div class="text-slate-500">${escapeHtml(REG_LABELS[v.docsTracking?.registrationStatus] || '-')}</div>
                </td>
                <td class="text-right tabular-nums">
                  ${
                    v.isAging
                      ? `<span class="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">${v.agingDays} วัน</span>`
                      : `<span class="text-xs text-slate-600">${v.agingDays} วัน</span>`
                  }
                </td>
                ${canSeeCosts ? `<td class="text-right tabular-nums text-slate-700">฿${fmtMoney(v.costSummary?.totalCost)}</td>` : ''}
                <td class="text-right tabular-nums font-bold text-slate-900">฿${fmtMoney(v.sellingPrice)}</td>
                <td class="text-right whitespace-nowrap">
                  <button type="button" data-open-veh="${v._id}" class="btn-secondary btn-sm">รายละเอียด / เล่ม</button>
                </td>
              </tr>
            `
                    )
                    .join('')
                : `<tr><td colspan="${canSeeCosts ? 9 : 8}" class="text-center py-10 text-slate-400">ไม่พบข้อมูลรถในสต็อก</td></tr>`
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
    resultsBox.querySelectorAll('[data-open-veh]').forEach((b) => {
      b.onclick = () => openVehicleModal(b.dataset.openVeh);
    });

    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#veh-search'), (val) => {
    state.search = val;
    state.page = 1;
    load();
  });
  container.querySelector('#veh-brand').addEventListener('change', (e) => {
    state.brand = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#veh-cond').addEventListener('change', (e) => {
    state.condition = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#veh-status').addEventListener('change', (e) => {
    state.status = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#veh-aging').addEventListener('change', (e) => {
    state.agingOnly = e.target.checked;
    state.page = 1;
    load();
  });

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
