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
  confirmDialog,
  renderPhotoGallery,
  renderInStockProductPicker,
  bindInStockProductPickers,
  refreshIcons,
} from '../utils/ui.js';
import { openPartRequisitionModal } from './partRequisitions.js';
import { renderVehicleLink, renderStatusPills } from '../components/tableKit.js';
import { renderEmptyState } from '../components/uiKit.js';

export async function renderInspection(container, { user, canSeeCosts }) {
  let activeTab = 'preps'; // 'preps' (Doc 2) | 'appraisals' (Doc 1 Used Inspection)
  let qcFilter = '';
  let prepTypeFilter = '';

  const canDoQC = ['MANAGEMENT', 'INSPECTION'].includes(user.role);
  const canEditPrep = ['MANAGEMENT', 'INSPECTION', 'INVENTORY', 'MECHANIC'].includes(user.role);
  const canIssuePart = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  const canCreateReq = ['MANAGEMENT', 'MECHANIC', 'INSPECTION', 'INVENTORY'].includes(user.role);
  const canSetLabor = ['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(user.role);

  async function load() {
    const [prepsRes, aprRes] = await Promise.all([
      api.get('/api/preps', { qcStatus: qcFilter, prepType: prepTypeFilter }),
      api.get('/api/purchases', { docType: 'USED_APPRAISAL' }),
    ]);

    const preps = prepsRes.data || [];
    const appraisals = aprRes.data || [];
    const pendingInspectCount = appraisals.filter((a) => !a.inspectionCompleted).length;

    container.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            <button type="button" data-tab="preps" class="px-4 py-1.5 rounded-lg text-sm font-semibold transition ${
              activeTab === 'preps' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'
            }">
              เตรียมรถ &amp; QC (ใบที่ 2)
            </button>
            <button type="button" data-tab="appraisals" class="px-4 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-2 ${
              activeTab === 'appraisals' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'
            }">
              ตรวจสภาพรถมือ 2 (ใบที่ 1)
              ${pendingInspectCount > 0 ? `<span class="px-1.5 py-0.5 text-xs rounded-full bg-amber-500 text-white tabular-nums">${pendingInspectCount}</span>` : ''}
            </button>
          </div>
          ${
            activeTab === 'preps'
              ? `<div class="flex flex-wrap items-center gap-2">
                  <select id="prep-type-sel" class="input-field w-44">
                    <option value="">ทุกประเภทงาน</option>
                    <option value="NEW_PDI" ${prepTypeFilter === 'NEW_PDI' ? 'selected' : ''}>PDI รถใหม่</option>
                    <option value="USED_RECON" ${prepTypeFilter === 'USED_RECON' ? 'selected' : ''}>เก็บงานรถมือ 2</option>
                    <option value="ACCESSORY_INSTALL" ${prepTypeFilter === 'ACCESSORY_INSTALL' ? 'selected' : ''}>ติดตั้งชุดแต่งพ่วง</option>
                  </select>
                  ${canEditPrep ? `<button type="button" id="btn-new-prep" class="btn-primary btn-sm"><i data-lucide="plus" class="w-4 h-4"></i> เปิดใบเตรียมรถ</button>` : ''}
                 </div>`
              : ''
          }
        </div>
        ${
          activeTab === 'preps'
            ? `<div id="prep-qc-pills">${renderStatusPills(
                [
                  { value: '', label: 'ทั้งหมด' },
                  { value: 'IN_PROGRESS', label: 'กำลังดำเนินการ' },
                  { value: 'QC_PASSED', label: 'QC ผ่านแล้ว' },
                  { value: 'QC_FAILED', label: 'QC ไม่ผ่าน' },
                ],
                qcFilter,
                'data-qc-pill'
              )}</div>`
            : ''
        }

        ${
          activeTab === 'preps'
            ? `
        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่ใบที่ 2</th>
                  <th>ประเภทงาน</th>
                  <th>รถ (VIN / รุ่น / สี)</th>
                  <th class="text-right">${canSeeCosts ? 'อะไหล่ / ค่าแรง' : 'อะไหล่เบิก'}</th>
                  <th>สถานะ QC</th>
                  <th>ผู้ตรวจ QC</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  preps.length
                    ? preps
                        .map(
                          (p) => `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(p.docNo)}</td>
                    <td class="text-xs font-medium">${escapeHtml(DOC_TYPE_LABELS[p.prepType] || p.prepType)}</td>
                    <td>
                      ${p.vehicleId ? renderVehicleLink(p.vehicleId, { showCondition: false }) : '<span class="text-slate-400">-</span>'}
                      ${p.vehicleId?.status ? `<div class="mt-0.5">${statusBadge(p.vehicleId.status)}</div>` : ''}
                    </td>
                    <td class="text-right tabular-nums">
                      <div>${(p.issuedParts || []).length} รายการ</div>
                      ${
                        canSeeCosts && Number(p.externalLaborCost || 0) > 0
                          ? `<div class="text-[11px] font-semibold text-[#1D4ED8]">ค่าแรง ฿${fmtMoney(p.externalLaborCost)}</div>`
                          : ''
                      }
                    </td>
                    <td>${statusBadge(p.qcStatus)}</td>
                    <td class="text-xs text-slate-600">${escapeHtml(p.inspectedBy?.fullName || '-')}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-open-prep="${p._id}" class="btn-primary btn-sm">จัดการ / ตรวจ QC</button>
                      <button type="button" data-print-prep="${p._id}" class="btn-secondary btn-sm" title="พิมพ์ใบที่ 2 (A4)"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="7" class="p-0">${renderEmptyState({ icon: 'clipboard-check', title: 'ไม่พบใบตรวจรับและเตรียมรถ', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
        `
            : `
        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่ใบที่ 1</th>
                  <th>รถมือ 2 / ทะเบียน</th>
                  <th>สถานะตรวจสภาพ</th>
                  <th class="text-right">งบซ่อมที่ประเมิน</th>
                  <th>ผู้ตรวจสภาพ</th>
                  <th>อนุมัติซื้อ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  appraisals.length
                    ? appraisals
                        .map(
                          (a) => `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(a.docNo)}</td>
                    <td>
                      <div class="font-semibold">${escapeHtml(a.vehicleInfo?.brand)} ${escapeHtml(a.vehicleInfo?.modelName)} (${escapeHtml(a.vehicleInfo?.color)})</div>
                      <div class="text-xs text-slate-500">ทะเบียน: ${escapeHtml(a.vehicleInfo?.licensePlate || '-')} • ไมล์: ${fmtInt(a.vehicleInfo?.mileage)} กม.</div>
                    </td>
                    <td>${a.inspectionCompleted ? statusBadge('APPROVED', 'ตรวจสภาพแล้ว') : statusBadge('PENDING', 'รอตรวจสภาพ')}</td>
                    <td class="text-right tabular-nums font-semibold">฿${fmtMoney(a.estimatedReconCost)}</td>
                    <td class="text-xs text-slate-600">${escapeHtml(a.inspectedBy?.fullName || '-')}</td>
                    <td>${statusBadge(a.approvalStatus)}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      ${
                        canDoQC
                          ? `<button type="button" data-inspect-apr="${a._id}" class="btn-primary btn-sm">บันทึกผลตรวจสภาพ</button>`
                          : ''
                      }
                      <button type="button" data-print-apr="${a._id}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="7" class="p-0">${renderEmptyState({ icon: 'search-check', title: 'ไม่มีรายการตรวจสภาพรถมือ 2', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
        `
        }
      </div>
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.tab;
        load();
      };
    });
    container.querySelector('#prep-type-sel')?.addEventListener('change', (e) => {
      prepTypeFilter = e.target.value;
      load();
    });
    container.querySelectorAll('[data-qc-pill]').forEach((b) => {
      b.onclick = () => {
        qcFilter = b.dataset.qcPill;
        load();
      };
    });
    container.querySelector('#btn-new-prep')?.addEventListener('click', openNewPrepModal);
    container.querySelectorAll('[data-print-prep]').forEach((b) => {
      b.onclick = () => openPrintWindow('PREP', b.dataset.printPrep);
    });
    container.querySelectorAll('[data-print-apr]').forEach((b) => {
      b.onclick = () => openPrintWindow('APPRAISAL', b.dataset.printApr);
    });
    container.querySelectorAll('[data-open-prep]').forEach((b) => {
      b.onclick = () => openPrepModal(b.dataset.openPrep);
    });
    container.querySelectorAll('[data-inspect-apr]').forEach((b) => {
      b.onclick = () => openUsedInspectModal(b.dataset.inspectApr);
    });

    refreshIcons();
  }

  async function openPrepModal(id) {
    const res = await api.get(`/api/preps/${id}`);
    const prep = res.data;
    let checklist = (prep.checklistItems || []).map((c) => ({ ...c }));
    let beforePhotos = [...(prep.beforePhotos || [])];
    let afterPhotos = [...(prep.afterPhotos || [])];
    let laborItems = [...(prep.externalLaborItems || [])];
    let laborTotal = Number(prep.externalLaborCost || 0);
    let laborNote = String(prep.externalLaborNote || '');
    let vehicleCostSummary = prep.vehicleId?.costSummary || null;

    const { overlay, close } = openModal({
      title: `ใบตรวจรับและเตรียมรถ (ใบที่ 2) — ${prep.docNo}`,
      subtitle: `${DOC_TYPE_LABELS[prep.prepType]} • ${prep.vehicleId?.brand} ${prep.vehicleId?.modelSnapshot?.modelName} (VIN: ${prep.vehicleId?.vin})`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-5 text-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div class="flex items-center gap-3">
              <span>สถานะ QC: ${statusBadge(prep.qcStatus)}</span>
              <span>สถานะรถ: ${statusBadge(prep.vehicleId?.status)}</span>
            </div>
            <button type="button" id="prep-print-btn" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบที่ 2 (A4)</button>
          </div>

          <!-- Checklist -->
          <div>
            <h4 class="font-display font-semibold text-slate-800 mb-2">รายการตรวจเช็ก (Checklist)</h4>
            <div id="prep-checklist-box" class="space-y-1.5 border border-slate-200 rounded-lg p-3"></div>
          </div>

          <!-- Issued Parts (Auto Unit Costing) -->
          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h4 class="font-display font-semibold text-slate-800">อะไหล่ / ชุดแต่งที่เบิกเข้าคันนี้ (คำนวณต้นทุนรายคันอัตโนมัติ)</h4>
              ${
                canCreateReq && prep.qcStatus !== 'QC_PASSED'
                  ? `<button type="button" id="btn-prep-create-req" class="btn-secondary btn-sm text-[#1D4ED8] border-blue-200 hover:bg-blue-50"><i data-lucide="file-plus-2" class="w-3.5 h-3.5"></i> ออกใบเบิกอะไหล่ (REQ)</button>`
                  : ''
              }
            </div>
            <div class="p-3 space-y-3">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>SKU / รายการ</th>
                    <th class="text-right">จำนวน</th>
                    ${canSeeCosts ? '<th class="text-right">ต้นทุน/หน่วย</th><th class="text-right">รวมต้นทุน</th>' : ''}
                    <th>ผู้เบิก</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    (prep.issuedParts || []).length
                      ? prep.issuedParts
                          .map(
                            (p) => `
                    <tr>
                      <td><strong>${escapeHtml(p.name)}</strong> <span class="text-xs text-slate-500">(${escapeHtml(p.sku)})</span></td>
                      <td class="text-right tabular-nums">${fmtInt(p.qty)}</td>
                      ${canSeeCosts ? `<td class="text-right tabular-nums">฿${fmtMoney(p.unitCost)}</td><td class="text-right tabular-nums font-semibold">฿${fmtMoney(p.totalCost)}</td>` : ''}
                      <td class="text-xs text-slate-500">${escapeHtml(p.issuedBy?.fullName || '-')}</td>
                    </tr>
                  `
                          )
                          .join('')
                      : `<tr><td colspan="${canSeeCosts ? 5 : 3}" class="text-center py-4 text-slate-400">ยังไม่มีการเบิกอะไหล่</td></tr>`
                  }
                </tbody>
              </table>

              ${
                canIssuePart
                  ? `
                <form id="issue-part-form" class="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-200">
                  <div class="flex-1 min-w-[260px]">
                    <label class="text-xs font-semibold text-slate-600 block mb-1">เบิกอะไหล่/ชุดแต่งเพิ่ม (ฝ่ายสต็อก — เฉพาะสินค้าที่มีในสต็อก)</label>
                    ${renderInStockProductPicker({
                      name: 'productId',
                      placeholder: 'พิมพ์ค้นหา SKU, ชื่ออะไหล่/ชุดแต่ง, รุ่นรถ...',
                    })}
                  </div>
                  <div class="w-24">
                    <label class="text-xs font-semibold text-slate-600 block mb-1">จำนวน</label>
                    <input type="number" name="qty" min="1" value="1" required class="input-field tabular-nums" />
                  </div>
                  <button type="submit" class="btn-primary">ตัดเบิกเข้าคันนี้</button>
                </form>
              `
                  : canCreateReq && prep.qcStatus !== 'QC_PASSED'
                  ? `<div class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">ฝ่ายช่างต้องกดปุ่ม <strong>"ออกใบเบิกอะไหล่ (REQ)"</strong> ด้านบน เพื่อให้ฝ่ายสต็อกตรวจสอบและอนุมัติจ่ายตัดสต็อกเข้าคันนี้</div>`
                  : ''
              }
            </div>
          </div>

          ${
            canSetLabor
              ? `
          <!-- External Labor Cost Items (Hidden from INSPECTION/INVENTORY/SALES/MECHANIC) -->
          <div id="prep-labor-section" class="border border-blue-200 rounded-lg overflow-hidden bg-white"></div>
          `
              : ''
          }

          <!-- Photos Before / After -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="border border-slate-200 rounded-lg p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-xs text-slate-700">รูปก่อนเตรียมรถ (Before)</span>
                ${
                  canEditPrep
                    ? `<label class="btn-secondary btn-sm cursor-pointer">
                  + อัปโหลดรูป
                  <input type="file" id="upload-before" accept="image/*" multiple class="hidden" />
                </label>`
                    : ''
                }
              </div>
              <div id="before-gallery">${renderPhotoGallery(beforePhotos)}</div>
            </div>
            <div class="border border-slate-200 rounded-lg p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-xs text-slate-700">รูปหลังเตรียมรถ / QC (After)</span>
                ${
                  canEditPrep
                    ? `<label class="btn-secondary btn-sm cursor-pointer">
                  + อัปโหลดรูป
                  <input type="file" id="upload-after" accept="image/*" multiple class="hidden" />
                </label>`
                    : ''
                }
              </div>
              <div id="after-gallery">${renderPhotoGallery(afterPhotos)}</div>
            </div>
          </div>

          <div>
            <label class="form-label">บันทึกหมายเหตุการเตรียมรถ / ผลตรวจ QC</label>
            <textarea id="prep-qc-note" rows="2" ${!canEditPrep ? 'disabled' : ''} class="input-field">${escapeHtml(prep.qcNote || '')}</textarea>
          </div>
        </div>
      `,
      footerHtml: `
        ${canEditPrep ? `<button type="button" id="btn-save-prep" class="btn-secondary">บันทึกความคืบหน้า</button>` : `<button type="button" data-close-modal class="btn-secondary">ปิด</button>`}
        ${
          canDoQC
            ? `
          <button type="button" id="btn-qc-fail" class="btn-rose">ไม่ผ่าน QC (ส่งแก้ไข)</button>
          <button type="button" id="btn-qc-pass" class="btn-emerald"><i data-lucide="check-circle" class="w-4 h-4"></i> อนุมัติผ่าน QC (QC_PASSED)</button>
        `
            : ''
        }
      `,
    });

    function renderChecklist() {
      const box = overlay.querySelector('#prep-checklist-box');
      const doneCnt = checklist.filter((c) => c.checked).length;
      const allDone = checklist.length > 0 && doneCnt === checklist.length;
      box.innerHTML = `
        <div class="flex items-center justify-between gap-2 pb-2 mb-1 border-b border-slate-100">
          <span class="text-xs text-slate-500">ตรวจแล้ว <strong class="text-slate-900 tabular-nums">${doneCnt} / ${checklist.length}</strong> รายการ</span>
          ${checklist.length ? `<button type="button" id="btn-chk-toggle-all" class="btn-secondary btn-sm text-xs">${allDone ? 'ยกเลิกติ๊กทั้งหมด' : '✓ ติ๊กปกติทั้งหมด'}</button>` : ''}
        </div>
        ${checklist
          .map(
            (c, i) => `
        <label class="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 cursor-pointer border border-transparent ${c.checked ? 'bg-emerald-50/40' : ''}">
          <input type="checkbox" data-chk="${i}" ${c.checked ? 'checked' : ''} class="w-4 h-4 rounded border-slate-300 text-emerald-600" />
          <span class="text-sm ${c.checked ? 'text-emerald-800 font-medium' : 'text-slate-800'}">${escapeHtml(c.item)}</span>
        </label>
      `
          )
          .join('')}
      `;
      box.querySelector('#btn-chk-toggle-all')?.addEventListener('click', () => {
        checklist.forEach((c) => { c.checked = !allDone; });
        renderChecklist();
      });
      box.querySelectorAll('[data-chk]').forEach((cb) => {
        cb.onchange = () => {
          checklist[Number(cb.dataset.chk)].checked = cb.checked;
          renderChecklist();
        };
      });
    }
    renderChecklist();

    overlay.querySelector('#prep-print-btn').onclick = () => openPrintWindow('PREP', prep._id);

    overlay.querySelector('#btn-prep-create-req')?.addEventListener('click', () => {
      const vLabel = `${prep.vehicleId?.brand || ''} ${prep.vehicleId?.modelSnapshot?.modelName || ''} (${prep.vehicleId?.vin || '-'})`.trim();
      openPartRequisitionModal({
        refType: 'VEHICLE_PREP',
        vehiclePrepId: prep._id,
        refDocNo: prep.docNo,
        vehicleLabel: vLabel,
        lockRef: true,
        onSaved: () => {
          close();
          load();
          openPrepModal(prep._id);
        },
      });
    });

    overlay.querySelector('#upload-before')?.addEventListener('change', async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(e.target.files, 'PREPS', prep.docNo, 'รูปก่อนเตรียมรถ', 'รูปก่อนเตรียมรถ');
        beforePhotos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปก่อนเตรียมรถ' })));
        overlay.querySelector('#before-gallery').innerHTML = renderPhotoGallery(beforePhotos);
        toast('อัปโหลดรูปก่อนเตรียมรถเรียบร้อย (กดบันทึกเพื่อยืนยัน)');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#upload-after')?.addEventListener('change', async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(e.target.files, 'PREPS', prep.docNo, 'รูปหลังเตรียมรถ-QC', 'รูปหลังเตรียมรถ-QC');
        afterPhotos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปหลังเตรียมรถ-QC' })));
        overlay.querySelector('#after-gallery').innerHTML = renderPhotoGallery(afterPhotos);
        toast('อัปโหลดรูปหลังเตรียมรถ/QC เรียบร้อย (กดบันทึกเพื่อยืนยัน)');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    bindInStockProductPickers(overlay);

    overlay.querySelector('#issue-part-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const productId = String(fd.get('productId') || '').trim();
      if (!productId) {
        toast('กรุณาค้นหาและเลือกรายการอะไหล่/ชุดแต่งที่มีในสต็อกก่อนตัดเบิก', 'warning');
        return;
      }
      try {
        const r = await api.post(`/api/preps/${prep._id}/issue-part`, {
          productId,
          qty: Number(fd.get('qty')),
        });
        toast(r.message);
        close();
        load();
        openPrepModal(prep._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    function renderLaborSection() {
      const box = overlay.querySelector('#prep-labor-section');
      if (!box) return;

      const displayItems =
        laborItems.length > 0
          ? laborItems
          : laborTotal > 0
          ? [
              {
                _id: 'legacy',
                description: laborNote.trim() || 'ค่าแรง/ค่าซ่อมภายนอก (รายการเดิม)',
                amount: laborTotal,
                recordedAt: prep.updatedAt || prep.createdAt,
                isLegacy: true,
              },
            ]
          : [];
      const cs = vehicleCostSummary;

      box.innerHTML = `
        <div class="px-4 py-2.5 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
          <h4 class="font-display font-semibold text-slate-800">ค่าแรง / ค่าซ่อมภายนอก (เข้าต้นทุนรถอัตโนมัติ)</h4>
          <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white text-[#1D4ED8] border border-blue-200 tabular-nums">
            รวม ฿${fmtMoney(laborTotal)} (${fmtInt(displayItems.length)} รายการ)
          </span>
        </div>
        <div class="p-3 space-y-3">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="w-10 text-center">#</th>
                  <th>รายละเอียดค่าแรง / ค่าซ่อมภายนอก</th>
                  <th>ผู้บันทึก / วันที่</th>
                  <th class="text-right w-32">จำนวนเงิน (บาท)</th>
                  <th class="w-14 text-center">ลบ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  displayItems.length
                    ? displayItems
                        .map(
                          (item, idx) => `
                  <tr>
                    <td class="text-center text-xs text-slate-400 tabular-nums">${idx + 1}</td>
                    <td class="font-medium text-slate-800">
                      ${escapeHtml(item.description)}
                      ${item.isLegacy ? '<span class="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">รายการเดิม</span>' : ''}
                    </td>
                    <td class="text-xs text-slate-500 whitespace-nowrap">
                      ${escapeHtml(item.recordedBy?.fullName || '-')}${item.recordedAt ? ' • ' + fmtDate(item.recordedAt, true) : ''}
                    </td>
                    <td class="text-right tabular-nums font-semibold text-slate-900">฿${fmtMoney(item.amount)}</td>
                    <td class="text-center">
                      <button type="button" data-del-labor="${escapeHtml(item._id)}" data-del-label="${escapeHtml(item.description)}" data-del-amt="${item.amount}" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="ลบรายการนี้">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                      </button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="5" class="text-center py-4 text-slate-400">ยังไม่มีรายการค่าแรง/ค่าซ่อมภายนอก</td></tr>`
                }
              </tbody>
              ${
                displayItems.length
                  ? `
                <tfoot>
                  <tr class="bg-slate-50 font-bold border-t border-slate-200">
                    <td colspan="3" class="text-right text-xs text-slate-600 px-3 py-2">รวมค่าแรง/ค่าซ่อมภายนอกใบนี้</td>
                    <td class="text-right tabular-nums text-[#1D4ED8] px-3 py-2">฿${fmtMoney(laborTotal)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              `
                  : ''
              }
            </table>
          </div>

          <form id="prep-labor-form" class="flex flex-wrap items-end gap-2.5 pt-2 border-t border-slate-200">
            <div class="flex-1 min-w-[220px]">
              <label class="text-xs font-semibold text-slate-600 block mb-1">รายละเอียดค่าซ่อม/ขัดสีภายนอก *</label>
              <input name="description" id="prep-labor-desc" required class="input-field" placeholder="เช่น ค่าทำสีบังโคลน ค่าขัดสีเคลือบเงา" />
            </div>
            <div class="w-40">
              <label class="text-xs font-semibold text-slate-600 block mb-1">จำนวนเงิน (บาท) *</label>
              <input type="number" name="amount" id="prep-labor-amt" min="0.01" step="0.01" required class="input-field tabular-nums" placeholder="0.00" />
            </div>
            <button type="submit" id="prep-labor-submit" class="btn-primary">
              <i data-lucide="plus" class="w-4 h-4"></i> เพิ่มค่าแรงเข้าต้นทุนรถ
            </button>
          </form>

          ${
            cs
              ? `
            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs tabular-nums">
              <div><div class="text-slate-500">ทุนซื้อรถ</div><div class="font-semibold text-slate-800">฿${fmtMoney(cs.purchaseCost || 0)}</div></div>
              <div><div class="text-slate-500">อะไหล่เตรียมรถ</div><div class="font-semibold text-slate-800">฿${fmtMoney(cs.reconPartsCost || 0)}</div></div>
              <div><div class="text-slate-500">ค่าแรง/ซ่อมรวม</div><div class="font-semibold text-[#1D4ED8]">฿${fmtMoney(cs.reconLaborCost || 0)}</div></div>
              <div><div class="text-slate-500">ชุดแต่ง</div><div class="font-semibold text-slate-800">฿${fmtMoney(cs.accessoryCost || 0)}</div></div>
              <div class="col-span-2 sm:col-span-1 sm:text-right"><div class="text-emerald-700 font-semibold">ต้นทุนรวมรถ</div><div class="font-bold text-sm text-emerald-700">฿${fmtMoney(cs.totalCost || 0)}</div></div>
            </div>
          `
              : ''
          }
        </div>
      `;

      box.querySelector('#prep-labor-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = box.querySelector('#prep-labor-submit');
        const fd = new FormData(e.target);
        const description = String(fd.get('description') || '').trim();
        const amount = Number(fd.get('amount') || 0);
        if (!description || amount <= 0) {
          toast('กรุณากรอกรายละเอียดและจำนวนเงินมากกว่า 0 บาท', 'warning');
          return;
        }
        btn.disabled = true;
        try {
          const r = await api.post(`/api/preps/${prep._id}/labor-items`, { description, amount });
          laborItems = [...(r.data.externalLaborItems || [])];
          laborTotal = Number(r.data.externalLaborCost || 0);
          laborNote = String(r.data.externalLaborNote || '');
          if (r.data.vehicleCostSummary) vehicleCostSummary = r.data.vehicleCostSummary;
          toast(r.message);
          renderLaborSection();
          box.querySelector('#prep-labor-desc')?.focus();
          load();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });

      box.querySelectorAll('[data-del-labor]').forEach((btn) => {
        btn.onclick = async () => {
          const ok = await confirmDialog({
            title: 'ลบรายการค่าแรง/ค่าซ่อมภายนอก',
            message: `ต้องการลบ "${btn.dataset.delLabel}" (฿${fmtMoney(btn.dataset.delAmt)}) ออกจากต้นทุนรถใช่หรือไม่?`,
            confirmText: 'ลบรายการ',
            tone: 'rose',
          });
          if (!ok) return;
          try {
            const r = await api.delete(`/api/preps/${prep._id}/labor-items/${btn.dataset.delLabor}`);
            laborItems = [...(r.data.externalLaborItems || [])];
            laborTotal = Number(r.data.externalLaborCost || 0);
            laborNote = String(r.data.externalLaborNote || '');
            if (r.data.vehicleCostSummary) vehicleCostSummary = r.data.vehicleCostSummary;
            toast(r.message);
            renderLaborSection();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      });

      refreshIcons();
    }
    renderLaborSection();

    overlay.querySelector('#btn-save-prep')?.addEventListener('click', async () => {
      try {
        const r = await api.put(`/api/preps/${prep._id}`, {
          checklistItems: checklist,
          beforePhotos,
          afterPhotos,
          qcNote: overlay.querySelector('#prep-qc-note').value,
        });
        toast(r.message);
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#btn-qc-pass')?.addEventListener('click', async () => {
      try {
        await api.put(`/api/preps/${prep._id}`, {
          checklistItems: checklist,
          beforePhotos,
          afterPhotos,
          qcNote: overlay.querySelector('#prep-qc-note').value,
        });
        const r = await api.put(`/api/preps/${prep._id}/qc`, {
          qcStatus: 'QC_PASSED',
          qcNote: overlay.querySelector('#prep-qc-note').value,
          checklistItems: checklist,
        });
        toast(r.message);
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#btn-qc-fail')?.addEventListener('click', async () => {
      try {
        const r = await api.put(`/api/preps/${prep._id}/qc`, {
          qcStatus: 'QC_FAILED',
          qcNote: overlay.querySelector('#prep-qc-note').value,
          checklistItems: checklist,
        });
        toast(r.message, 'warning');
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function openUsedInspectModal(id) {
    const res = await api.get(`/api/purchases/${id}`);
    const apr = res.data;
    let rows = (apr.inspectionChecklist || []).map((r) => ({ ...r }));
    let photos = [...(apr.photos || [])];

    const { overlay, close } = openModal({
      title: `ตรวจสภาพรถมือ 2 (ใบที่ 1) — ${apr.docNo}`,
      subtitle: `${apr.vehicleInfo?.brand} ${apr.vehicleInfo?.modelName} ทะเบียน ${apr.vehicleInfo?.licensePlate || '-'}`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <div id="apr-chk-table"></div>
          <div class="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg p-3">
            <span class="font-semibold text-amber-900">งบประมาณเก็บงานซ่อมรวมที่ประเมิน (บาท):</span>
            <input type="number" id="apr-recon-total" value="${apr.estimatedReconCost || 0}" class="input-field w-40 text-right font-bold tabular-nums" />
          </div>
          <div class="border border-slate-200 rounded-lg p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-xs text-slate-700">รูปถ่ายสภาพรถรอบคัน / จุดตำหนิ</span>
              <label class="btn-secondary btn-sm cursor-pointer">
                + อัปโหลดรูปตรวจสภาพ
                <input type="file" id="apr-upload-photos" accept="image/*" multiple class="hidden" />
              </label>
            </div>
            <div id="apr-photo-box">${renderPhotoGallery(photos)}</div>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="button" id="btn-submit-inspect" class="btn-emerald">บันทึกผลตรวจสภาพรถมือ 2</button>
      `,
    });

    function renderRows() {
      const total = rows.reduce((s, r) => s + Number(r.estimatedCost || 0), 0);
      overlay.querySelector('#apr-recon-total').value = total;
      overlay.querySelector('#apr-chk-table').innerHTML = `
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs text-slate-500">เลือกผลตรวจแต่ละจุด หรือกดติ๊กปกติทั้งหมด</span>
          <button type="button" id="btn-apr-all-ok" class="btn-secondary btn-sm text-xs">✓ ติ๊กปกติทั้งหมด</button>
        </div>
        <table class="data-table border border-slate-200 rounded-lg overflow-hidden">
          <thead><tr><th>หมวด</th><th>รายการตรวจเช็ก</th><th>ผลตรวจ</th><th>หมายเหตุ/ตำหนิ</th><th class="text-right">ประเมินค่าซ่อม (บาท)</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (r, idx) => `
              <tr>
                <td class="text-xs text-slate-500 whitespace-nowrap">${escapeHtml(r.category)}</td>
                <td class="text-sm">${escapeHtml(r.item)}</td>
                <td class="whitespace-nowrap">
                  <div class="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    <button type="button" data-i="${idx}" data-set-st="OK" class="px-2 py-1 rounded-md font-semibold transition ${r.status === 'OK' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-white'}">ปกติ</button>
                    <button type="button" data-i="${idx}" data-set-st="REPAIR" class="px-2 py-1 rounded-md font-semibold transition ${r.status === 'REPAIR' ? 'bg-amber-500 text-white' : 'text-slate-600 hover:bg-white'}">ซ่อม</button>
                    <button type="button" data-i="${idx}" data-set-st="REPLACE" class="px-2 py-1 rounded-md font-semibold transition ${r.status === 'REPLACE' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-white'}">เปลี่ยนใหม่</button>
                  </div>
                </td>
                <td><input data-i="${idx}" data-f="note" value="${escapeHtml(r.note || '')}" class="input-field py-1 text-xs" placeholder="ระบุตำหนิ (ถ้ามี)" /></td>
                <td class="w-32"><input type="number" min="0" data-i="${idx}" data-f="estimatedCost" value="${r.estimatedCost || 0}" class="input-field py-1 text-xs text-right tabular-nums" /></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;
      overlay.querySelector('#btn-apr-all-ok')?.addEventListener('click', () => {
        rows.forEach((r) => { r.status = 'OK'; });
        renderRows();
      });
      overlay.querySelectorAll('[data-set-st]').forEach((b) => {
        b.onclick = () => {
          rows[Number(b.dataset.i)].status = b.dataset.setSt;
          renderRows();
        };
      });
      overlay.querySelectorAll('[data-f]').forEach((inp) => {
        inp.onchange = () => {
          const i = Number(inp.dataset.i);
          const f = inp.dataset.f;
          rows[i][f] = f === 'estimatedCost' ? Number(inp.value || 0) : inp.value;
          if (f === 'estimatedCost') {
            overlay.querySelector('#apr-recon-total').value = rows.reduce(
              (s, r) => s + Number(r.estimatedCost || 0),
              0
            );
          }
        };
      });
    }
    renderRows();

    overlay.querySelector('#apr-upload-photos').onchange = async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(
          e.target.files,
          'APPRAISALS',
          apr.docNo,
          'รูปถ่ายสภาพรถรอบคัน-จุดตำหนิ',
          'รูปถ่ายสภาพรถรอบคัน-จุดตำหนิ'
        );
        photos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปถ่ายสภาพรถรอบคัน-จุดตำหนิ' })));
        overlay.querySelector('#apr-photo-box').innerHTML = renderPhotoGallery(photos);
        toast('อัปโหลดรูปถ่ายสภาพรถรอบคันสำเร็จ');
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    overlay.querySelector('#btn-submit-inspect').onclick = async () => {
      try {
        const r = await api.put(`/api/purchases/${apr._id}/inspection`, {
          inspectionChecklist: rows,
          estimatedReconCost: Number(overlay.querySelector('#apr-recon-total').value || 0),
          photos,
        });
        toast(r.message);
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  async function openNewPrepModal() {
    const vehRes = await api.get('/api/vehicles', { limit: 100 });
    const vehicles = (vehRes.data || []).filter((v) => !['DELIVERED', 'CANCELLED'].includes(v.status));
    if (!vehicles.length) {
      toast('ไม่พบรถที่สามารถเปิดใบเตรียมรถได้', 'warning');
      return;
    }
    openModal({
      title: 'เปิดใบตรวจรับและเตรียมรถ (เอกสารใบที่ 2)',
      size: 'sm',
      bodyHtml: `
        <form id="new-prep-form" class="space-y-3 text-sm">
          <div>
            <label class="form-label">เลือกรถในคลัง *</label>
            <select name="vehicleId" required class="input-field">
              ${vehicles
                .map(
                  (v) =>
                    `<option value="${v._id}">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName)} (${escapeHtml(v.color)}) — ${escapeHtml(v.vin)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div>
            <label class="form-label">ประเภทงานเตรียมรถ *</label>
            <select name="prepType" required class="input-field">
              <option value="NEW_PDI">PDI รถใหม่ (NEW_PDI)</option>
              <option value="USED_RECON">เก็บงานรถมือ 2 (USED_RECON)</option>
              <option value="ACCESSORY_INSTALL">ติดตั้งชุดแต่ง (ACCESSORY_INSTALL)</option>
            </select>
          </div>
          <div>
            <label class="form-label">หมายเหตุ</label>
            <input name="qcNote" class="input-field" placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="new-prep-form" class="btn-primary">เปิดใบเตรียมรถ</button>
      `,
      onMount(ov, close) {
        ov.querySelector('#new-prep-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const r = await api.post('/api/preps', Object.fromEntries(new FormData(e.target)));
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

  await load();
}
