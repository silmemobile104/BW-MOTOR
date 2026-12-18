import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
  CHECKLIST_STATUS_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  openBlankTransferPrintModal,
  renderPhotoGallery,
  bindLiveSearch,
  renderProvincePicker,
  bindProvincePickers,
  renderSearchableSelect,
  bindSearchableSelect,
  renderCatalogProductPicker,
  bindCatalogProductPickers,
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
import { renderStatusPills, renderActionMenu, onActionMenu } from '../components/tableKit.js';
import { renderEmptyState } from '../components/uiKit.js';

export async function renderPurchasing(container, { user, canSeeCosts, routeParams = {} }) {
  let state = { docType: '', approvalStatus: '', search: routeParams.search || '' };
  const [modelsRes, suppliersRes, productsRes] = await Promise.all([
    api.get('/api/bike-models'),
    api.get('/api/suppliers').catch(() => ({ data: [] })),
    api.get('/api/products', { limit: 500 }),
  ]);
  const bikeModels = modelsRes.data || [];
  const suppliers = suppliersRes.data || [];
  const products = productsRes.data || [];

  const canCreatePO = ['MANAGEMENT', 'PURCHASING'].includes(user.role);
  const canCreateAppraisal = ['MANAGEMENT', 'PURCHASING', 'SALES'].includes(user.role);
  const canReceive = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  let reqSeq = 0;

  const TYPE_PILLS =
    user.role === 'SALES'
      ? [{ value: 'USED_APPRAISAL', label: 'ประเมินรับซื้อมือ 2 (ตีเทิร์น)' }]
      : [
          { value: '', label: 'ทั้งหมด' },
          { value: 'USED_APPRAISAL', label: 'ประเมินรับซื้อมือ 2 (ใบที่ 1)' },
          { value: 'NEW_BIKE_PO', label: 'สั่งซื้อรถมือ 1 (PO)' },
          { value: 'PARTS_PO', label: 'สั่งซื้ออะไหล่/ชุดแต่ง (PO)' },
        ];

  container.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div id="pur-type-pills">${renderStatusPills(TYPE_PILLS, state.docType, 'data-pur-type')}</div>
        <div class="flex flex-wrap gap-2">
          ${canCreateAppraisal ? `<button id="btn-new-appraisal" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เปิดใบประเมินมือ 2 (ใบที่ 1)</button>` : ''}
          ${canCreatePO ? `<button id="btn-new-bike-po" class="btn-secondary"><i data-lucide="bike" class="w-4 h-4"></i> สั่งซื้อรถใหม่ (PO)</button>` : ''}
          ${canCreatePO ? `<button id="btn-new-parts-po" class="btn-secondary"><i data-lucide="package-plus" class="w-4 h-4"></i> สั่งซื้ออะไหล่/ชุดแต่ง (PO)</button>` : ''}
        </div>
      </div>

      <div class="card p-3.5 flex flex-wrap items-center gap-2">
        <input id="pur-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่เอกสาร, VIN, ทะเบียน, รุ่นรถ..." class="input-field w-72" />
        <select id="pur-status" class="input-field w-44">
          <option value="">ทุกสถานะอนุมัติ</option>
          <option value="DRAFT">ร่างเอกสาร</option>
          <option value="PENDING">รออนุมัติ</option>
          <option value="APPROVED">อนุมัติแล้ว</option>
          <option value="REJECTED">ไม่อนุมัติ</option>
        </select>
        <button type="button" id="pur-reset" class="btn-ghost btn-sm text-xs ${state.search || state.approvalStatus || state.docType ? '' : 'hidden'}">ล้างตัวกรอง</button>
      </div>

      <div id="pur-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#pur-results');

  onActionMenu(container, (ds) => {
    if (ds.viewPur) openDetailModal(ds.viewPur);
    if (ds.printPur) openPrintWindow('APPRAISAL', ds.printPur);
    if (ds.pricePur) openPricingModal(ds.pricePur);
    if (ds.receivePur) openReceiveModal(ds.receivePur);
  });

  function syncTypePills() {
    container.querySelector('#pur-type-pills').innerHTML = renderStatusPills(TYPE_PILLS, state.docType, 'data-pur-type');
    container.querySelectorAll('[data-pur-type]').forEach((b) => {
      b.onclick = () => {
        state.docType = b.dataset.purType;
        syncTypePills();
        load();
      };
    });
    container.querySelector('#pur-reset')?.classList.toggle('hidden', !(state.search || state.approvalStatus || state.docType));
  }

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/purchases', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = rows.length
      ? `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่เอกสาร / วันที่</th>
              <th>รายละเอียด / คู่ค้า</th>
              <th>อนุมัติ / รับเข้าคลัง</th>
              ${canSeeCosts ? '<th class="text-right">ยอดรวม / ราคาซื้อ</th>' : ''}
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const needPrice = canCreatePO && r.docType === 'USED_APPRAISAL' && r.approvalStatus !== 'APPROVED';
                const needReceive = canReceive && r.approvalStatus === 'APPROVED' && r.receivedStatus !== 'RECEIVED';
                const menuItems = [
                  { label: 'ดูรายละเอียดเอกสาร', icon: 'eye', attrs: `data-view-pur="${r._id}"` },
                  { label: 'พิมพ์เอกสาร A4', icon: 'printer', attrs: `data-print-pur="${r._id}"` },
                ];
                if (needPrice && needReceive) {
                  menuItems.push({ label: 'เสนอราคาซื้อ', icon: 'tag', attrs: `data-price-pur="${r._id}"` });
                }
                const primaryBtn = needReceive
                  ? `<button type="button" data-receive="${r._id}" class="btn-primary btn-sm">รับเข้าคลัง</button>`
                  : needPrice
                  ? `<button type="button" data-price="${r._id}" class="btn-primary btn-sm">เสนอราคาซื้อ</button>`
                  : `<button type="button" data-view="${r._id}" class="btn-secondary btn-sm">ดูรายละเอียด</button>`;
                const linkedVehId = r.linkedVehicleId?._id || r.linkedVehicleId || '';
                return `
              <tr>
                <td class="whitespace-nowrap">
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(r.docNo)}</div>
                  <div class="text-[11px] text-slate-400">${escapeHtml(DOC_TYPE_LABELS[r.docType] || r.docType)} • ${fmtDate(r.createdAt)}</div>
                </td>
                <td>
                  ${
                    r.docType === 'USED_APPRAISAL'
                      ? `${
                          linkedVehId
                            ? `<button type="button" data-veh360="${escapeHtml(String(linkedVehId))}" class="veh-link font-semibold text-slate-900">`
                            : `<div class="font-semibold text-slate-900">`
                        }${escapeHtml(r.vehicleInfo?.brand)} ${escapeHtml(r.vehicleInfo?.modelName)} (${escapeHtml(r.vehicleInfo?.color || '-')}) ${r.isTradeIn ? '<span class="text-[11px] px-1.5 py-0.5 bg-sky-50 text-sky-700 rounded border border-sky-200">ตีเทิร์น</span>' : ''}${linkedVehId ? '</button>' : '</div>'}
                         <div class="text-xs text-slate-500">ทะเบียน: ${escapeHtml(r.vehicleInfo?.licensePlate || '-')}${r.vehicleInfo?.licenseProvince ? ` (${escapeHtml(r.vehicleInfo.licenseProvince)})` : ''} • ตรวจสภาพ: ${r.inspectionCompleted ? '<span class="text-emerald-700 font-semibold">ตรวจแล้ว</span>' : '<span class="text-amber-700">รอตรวจ</span>'}</div>`
                      : `<div class="font-semibold text-slate-900">${escapeHtml(r.supplierId?.name || '-')}</div>
                         <div class="text-xs text-slate-500">${(r.items || []).map((i) => `${i.name} (${i.receivedQty}/${i.qty})`).join(' • ')}</div>`
                  }
                </td>
                <td>
                  <div class="flex flex-wrap items-center gap-1.5">
                    ${statusBadge(r.approvalStatus)}
                    ${statusBadge(r.receivedStatus)}
                  </div>
                </td>
                ${canSeeCosts ? `<td class="text-right tabular-nums font-semibold text-slate-900">฿${fmtMoney(r.totalAmount)}</td>` : ''}
                <td class="text-right whitespace-nowrap">
                  <div class="inline-flex items-center gap-1.5">
                    ${primaryBtn}
                    ${renderActionMenu(menuItems)}
                  </div>
                </td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `
      : renderEmptyState({ icon: 'shopping-bag', title: 'ไม่พบเอกสารจัดซื้อตามเงื่อนไข', subtitle: 'ลองเปลี่ยนคำค้นหาหรือสร้างใบประเมิน/PO ใหม่' });

    resultsBox.querySelectorAll('[data-view]').forEach((b) => {
      b.onclick = () => openDetailModal(b.dataset.view);
    });
    resultsBox.querySelectorAll('[data-price]').forEach((b) => {
      b.onclick = () => openPricingModal(b.dataset.price);
    });
    resultsBox.querySelectorAll('[data-receive]').forEach((b) => {
      b.onclick = () => openReceiveModal(b.dataset.receive);
    });

    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#pur-search'), (val) => {
    state.search = val;
    syncTypePills();
    load();
  });
  container.querySelector('#pur-status').addEventListener('change', (e) => {
    state.approvalStatus = e.target.value;
    syncTypePills();
    load();
  });
  container.querySelector('#pur-reset')?.addEventListener('click', () => {
    state = { docType: '', approvalStatus: '', search: '' };
    container.querySelector('#pur-search').value = '';
    container.querySelector('#pur-status').value = '';
    syncTypePills();
    load();
  });
  syncTypePills();
  container.querySelector('#btn-new-appraisal')?.addEventListener('click', openNewAppraisalModal);
  container.querySelector('#btn-new-bike-po')?.addEventListener('click', openNewBikePoModal);
  container.querySelector('#btn-new-parts-po')?.addEventListener('click', openNewPartsPoModal);

  async function openNewAppraisalModal() {
    const isSales = user.role === 'SALES';
    let members = [];
    try {
      const custRes = await api.get('/api/customers', { limit: 200 });
      members = custRes.data || [];
    } catch {
      members = [];
    }

    const REFERRAL_DETAIL_SOURCES = new Set(['พนักงานแนะนำ', 'คนรู้จักแนะนำ', 'อื่นๆ']);
    let selectedMember = null;
    let cardExtras = {
      fullNameEn: '',
      gender: '',
      birthdate: '',
      cardIssueDate: '',
      cardExpiryDate: '',
    };

    openModal({
      title: 'เปิดใบประเมินและอนุมัติซื้อรถมือ 2 (เอกสารใบที่ 1)',
      subtitle: isSales
        ? 'ฝ่ายขายบันทึกข้อมูลรถตีเทิร์นเบื้องต้น รองรับอ่านบัตรประชาชนผู้ขายและบันทึกเป็นสมาชิกอัตโนมัติ'
        : 'ระบุรายละเอียดรถมือ 2 ข้อมูลผู้ขาย (อ่านบัตรประชาชนและบันทึกเป็นสมาชิกอัตโนมัติ) และราคาเสนอซื้อเข้า',
      size: 'xl',
      bodyHtml: `
        <form id="apr-form" class="space-y-4 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">รุ่นรถ (Honda / Yamaha) *</label>
              <select name="modelId" required class="input-field">
                <option value="">-- เลือกรุ่นรถ --</option>
                ${bikeModels
                  .map(
                    (m) =>
                      `<option value="${m._id}">${escapeHtml(m.brand)} ${escapeHtml(m.modelName)} ${escapeHtml(m.subModel || '')}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div>
              <label class="form-label">สีรถ *</label>
              <input name="color" required class="input-field" placeholder="เช่น ขาว-ดำ" />
            </div>
            <div>
              <label class="form-label">ปีรถ (ค.ศ.) *</label>
              <input type="number" name="year" required value="2024" min="2000" max="2030" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">เลขตัวถัง (VIN)</label>
              <input name="vin" class="input-field uppercase tabular-nums" placeholder="MLH..." />
            </div>
            <div>
              <label class="form-label">เลขเครื่องยนต์</label>
              <input name="engineNo" class="input-field uppercase tabular-nums" placeholder="JF..." />
            </div>
            <div>
              <label class="form-label">เลขไมล์ (กม.)</label>
              <input type="number" name="mileage" value="0" min="0" class="input-field tabular-nums" placeholder="ไมล์" />
            </div>
            <div>
              <label class="form-label">ทะเบียนรถ</label>
              <input name="licensePlate" class="input-field" placeholder="เช่น 1กข 1234" />
            </div>
            <div class="sm:col-span-2">
              <label class="form-label">จังหวัดป้ายทะเบียน (เลือก / พิมพ์ค้นหาได้)</label>
              ${renderProvincePicker({ name: 'licenseProvince', placeholder: 'พิมพ์ค้นหา หรือเลือกจังหวัด (เช่น กรุงเทพมหานคร, เชียงใหม่, เบตง)...' })}
            </div>
          </div>

          <!-- ข้อมูลเจ้าของรถ / ผู้ขาย (อ่านบัตรประชาชน + บันทึกเป็นสมาชิก) -->
          <div class="border-t border-slate-200 pt-4 space-y-3">
            <div class="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/90 to-slate-50 p-3.5 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2.5">
                <div class="flex items-center gap-2.5">
                  <div class="w-9 h-9 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-sm">
                    <i data-lucide="credit-card" class="w-5 h-5"></i>
                  </div>
                  <div>
                    <div class="font-display font-semibold text-slate-900 text-sm">ข้อมูลเจ้าของรถ / ผู้ขาย (อ่านบัตรประชาชน &amp; บันทึกเป็นสมาชิก)</div>
                    <div id="apr-sc-status" class="text-xs text-slate-500">เสียบบัตรประชาชนผู้ขายแล้วกดอ่านบัตร เพื่อกรอกชื่อ เลขบัตร ที่อยู่ และบันทึกเป็นสมาชิกอัตโนมัติ (${escapeHtml(getSmartCardAgentUrl())})</div>
                  </div>
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <button type="button" id="apr-btn-read-sc" class="btn-primary btn-sm">
                    <i data-lucide="scan-line" class="w-4 h-4"></i>
                    <span>อ่านบัตรประชาชน</span>
                  </button>
                  <button type="button" id="apr-btn-member-modal" class="btn-secondary btn-sm">
                    <i data-lucide="user-plus" class="w-3.5 h-3.5"></i>
                    <span>หน้าเพิ่มสมาชิกเต็ม</span>
                  </button>
                </div>
              </div>

              <!-- Card Preview (Portrait stays in browser memory only) -->
              <div id="apr-sc-preview" class="hidden rounded-lg bg-white border border-blue-200 p-3 flex flex-wrap sm:flex-nowrap items-start gap-3 shadow-sm">
                <div id="apr-sc-photo" class="w-16 h-20 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                  <i data-lucide="user" class="w-7 h-7 text-slate-300"></i>
                </div>
                <div class="flex-1 min-w-0 space-y-1 text-xs">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div id="apr-sc-name" class="font-display font-bold text-sm text-slate-900 truncate"></div>
                    <span id="apr-sc-exp" class="px-2 py-0.5 rounded-full text-[11px] font-semibold"></span>
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 text-slate-700 tabular-nums">
                    <div>เลขบัตร: <strong id="apr-sc-cid"></strong></div>
                    <div>เพศ / วันเกิด: <strong id="apr-sc-birth"></strong></div>
                  </div>
                  <div id="apr-sc-member-note" class="text-[11px] text-emerald-700 font-medium"></div>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="sm:col-span-3">
                <label class="form-label">เลือกจากสมาชิกเดิม (ถ้าเคยมีข้อมูลในระบบแล้ว)</label>
                <select id="apr-seller-member" class="input-field">
                  <option value="">-- กรอกข้อมูลใหม่ / อ่านบัตรประชาชน --</option>
                  ${members
                    .map(
                      (c) =>
                        `<option value="${c._id}">${escapeHtml(c.fullName)} • ${escapeHtml(c.phone)} (${escapeHtml(c.idCardOrTaxId || '-')})</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div>
                <label class="form-label">ชื่อเจ้าของรถ / ผู้ขาย *</label>
                <input name="sellerName" required class="input-field" placeholder="เช่น นายสมชาย ใจดี" />
              </div>
              <div>
                <label class="form-label">เบอร์โทรผู้ขาย *</label>
                <input name="sellerPhone" required class="input-field tabular-nums" placeholder="08x-xxx-xxxx" />
              </div>
              <div>
                <label class="form-label">เลขบัตรประชาชนผู้ขาย *</label>
                <input name="sellerIdCard" required class="input-field tabular-nums" placeholder="เลขบัตรประชาชน 13 หลัก" />
              </div>
              <div class="sm:col-span-3">
                <label class="form-label">ที่อยู่เจ้าของรถ / ผู้ขาย (ตามบัตรประชาชน)</label>
                <textarea name="sellerAddress" rows="2" class="input-field" placeholder="บ้านเลขที่ หมู่ ซอย ถนน ตำบล/แขวง อำเภอ/เขต จังหวัด"></textarea>
              </div>
              <div>
                <label class="form-label">รู้จักร้านจากช่องทางไหน</label>
                <select id="apr-ref-src" name="sellerReferralSource" class="input-field">
                  <option value="">-- ไม่ระบุ --</option>
                  ${REFERRAL_SOURCES.map((src) => `<option value="${escapeHtml(src)}">${escapeHtml(src)}</option>`).join('')}
                </select>
              </div>
              <div id="apr-ref-note-wrap" class="hidden sm:col-span-2">
                <label class="form-label">รายละเอียดผู้แนะนำ / ช่องทางเพิ่มเติม</label>
                <input name="sellerReferralNote" class="input-field" placeholder="เช่น ชื่อพนักงาน, ชื่อคนรู้จัก..." />
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-4 pt-1">
              <label class="inline-flex items-center gap-2 text-sm font-medium text-[#1D4ED8] cursor-pointer">
                <input type="checkbox" id="apr-save-member" name="saveAsMember" checked class="rounded border-blue-300 text-[#1D4ED8]" />
                <span>บันทึก / อัปเดตข้อมูลผู้ขายเป็นสมาชิก (Members) อัตโนมัติ</span>
              </label>
              <label class="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" id="apr-tradein" name="isTradeIn" ${isSales ? 'checked' : ''} class="rounded border-slate-300" />
                <span>เป็นรถตีเทิร์น (Trade-In) เพื่อออกรถคันใหม่กับทางร้าน</span>
              </label>
            </div>
          </div>

          ${
            !isSales
              ? `
          <div class="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-blue-50/50 p-3 rounded-lg">
            <div>
              <label class="form-label">ราคาขออนุมัติซื้อเข้า (บาท)</label>
              <input type="number" name="requestedBuyPrice" value="0" min="0" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">ราคาตั้งขายคาดการณ์ (บาท)</label>
              <input type="number" name="expectedSellingPrice" value="0" min="0" class="input-field tabular-nums" />
            </div>
          </div>
          `
              : ''
          }

          <div>
            <label class="form-label">หมายเหตุเพิ่มเติม</label>
            <textarea name="note" rows="2" class="input-field"></textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="apr-form" id="apr-submit-btn" class="btn-primary">บันทึกใบประเมิน (ใบที่ 1)</button>
      `,
      onMount(overlay, close) {
        bindProvincePickers(overlay);
        const form = overlay.querySelector('#apr-form');
        const memberSel = overlay.querySelector('#apr-seller-member');
        const readBtn = overlay.querySelector('#apr-btn-read-sc');
        const statusEl = overlay.querySelector('#apr-sc-status');
        const previewBox = overlay.querySelector('#apr-sc-preview');
        const photoWrap = overlay.querySelector('#apr-sc-photo');
        const memberNoteEl = overlay.querySelector('#apr-sc-member-note');
        const refSel = overlay.querySelector('#apr-ref-src');
        const refNoteWrap = overlay.querySelector('#apr-ref-note-wrap');
        const saveMemberChk = overlay.querySelector('#apr-save-member');
        const idCardInp = form.querySelector('[name="sellerIdCard"]');

        const setField = (name, val) => {
          const el = form.querySelector(`[name="${name}"]`);
          if (el && val !== undefined && val !== null) el.value = val;
        };

        function syncRefNote() {
          if (!refSel || !refNoteWrap) return;
          refNoteWrap.classList.toggle('hidden', !REFERRAL_DETAIL_SOURCES.has(refSel.value));
        }
        refSel?.addEventListener('change', syncRefNote);
        syncRefNote();

        saveMemberChk?.addEventListener('change', () => {
          if (idCardInp) idCardInp.required = saveMemberChk.checked;
        });

        function rebuildMemberOptions(selectedId = '') {
          memberSel.innerHTML =
            `<option value="">-- กรอกข้อมูลใหม่ / อ่านบัตรประชาชน --</option>` +
            members
              .map(
                (c) =>
                  `<option value="${c._id}" ${c._id === selectedId ? 'selected' : ''}>${escapeHtml(c.fullName)} • ${escapeHtml(c.phone)} (${escapeHtml(c.idCardOrTaxId || '-')})</option>`
              )
              .join('');
        }

        function applyMemberToForm(cust) {
          selectedMember = cust || null;
          if (!cust) return;
          setField('sellerName', cust.fullName || '');
          setField('sellerPhone', cust.phone || '');
          setField('sellerIdCard', cust.idCardOrTaxId || '');
          setField('sellerAddress', cust.address || '');
          setField('sellerReferralSource', cust.referralSource || '');
          setField('sellerReferralNote', cust.referralNote || '');
          syncRefNote();
          cardExtras = {
            fullNameEn: cust.fullNameEn || '',
            gender: cust.gender || '',
            birthdate: cust.birthdate || '',
            cardIssueDate: cust.cardIssueDate || '',
            cardExpiryDate: cust.cardExpiryDate || '',
          };
        }

        memberSel.addEventListener('change', () => {
          const found = members.find((c) => c._id === memberSel.value) || null;
          if (found) {
            applyMemberToForm(found);
            toast(`ดึงข้อมูลสมาชิก "${found.fullName}" เรียบร้อย`, 'info');
          } else {
            selectedMember = null;
          }
        });

        overlay.querySelector('#apr-btn-member-modal')?.addEventListener('click', () => {
          openCustomerFormModal({
            onSaved: (saved) => {
              if (!saved?._id) return;
              const idx = members.findIndex((m) => m._id === saved._id);
              if (idx >= 0) members[idx] = saved;
              else members.unshift(saved);
              rebuildMemberOptions(saved._id);
              applyMemberToForm(saved);
            },
            onSelectExisting: (existing) => {
              if (!existing?._id) return;
              const idx = members.findIndex((m) => m._id === existing._id);
              if (idx < 0) members.unshift(existing);
              rebuildMemberOptions(existing._id);
              applyMemberToForm(existing);
            },
          });
        });

        readBtn?.addEventListener('click', async () => {
          readBtn.disabled = true;
          readBtn.innerHTML = `<span class="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span><span>กำลังอ่านบัตร...</span>`;
          statusEl.textContent = 'กำลังอ่านข้อมูลจากชิปบัตรประชาชน (ห้ามดึงบัตรออก)...';
          statusEl.className = 'text-xs text-[#1D4ED8] font-medium';

          try {
            const card = await readThaiIdCard();
            if (card.fullName) setField('sellerName', card.fullName);
            if (card.citizenId) setField('sellerIdCard', card.citizenId);
            if (card.address) setField('sellerAddress', card.address);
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
              photoWrap.innerHTML = `<i data-lucide="user" class="w-7 h-7 text-slate-300"></i>`;
            }
            overlay.querySelector('#apr-sc-name').textContent = card.fullName || '-';
            overlay.querySelector('#apr-sc-cid').textContent = formatThaiId(card.citizenId) || '-';
            const age = calcAgeFromIso(card.birthdate);
            overlay.querySelector('#apr-sc-birth').textContent = `${card.gender || '-'} • ${formatThaiBeDate(card.birthdate)}${age !== null ? ` (${age} ปี)` : ''}`;

            const expBadge = overlay.querySelector('#apr-sc-exp');
            if (card.cardExpiryDate) {
              const expired = isCardExpired(card.cardExpiryDate);
              expBadge.textContent = expired
                ? `บัตรหมดอายุ (${formatThaiBeDate(card.cardExpiryDate)})`
                : `หมดอายุ ${formatThaiBeDate(card.cardExpiryDate)}`;
              expBadge.className = expired
                ? 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700 border border-rose-200'
                : 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200';
            } else {
              expBadge.textContent = 'อ่านบัตรสำเร็จ';
              expBadge.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700';
            }
            previewBox.classList.remove('hidden');

            // ตรวจสอบว่าเป็นสมาชิกเดิมอยู่แล้วหรือไม่
            selectedMember = null;
            memberNoteEl.textContent = 'ผู้ขายรายใหม่ — ระบบจะบันทึกเป็นสมาชิกให้อัตโนมัติเมื่อกดบันทึกใบประเมิน';
            if (card.citizenId) {
              try {
                const existRes = await api.get('/api/customers', { search: card.citizenId, limit: 5 });
                const cleanCid = card.citizenId.replace(/\D/g, '');
                const matched = (existRes.data || []).find(
                  (x) => String(x.idCardOrTaxId || '').replace(/\D/g, '') === cleanCid
                );
                if (matched) {
                  selectedMember = matched;
                  if (members.findIndex((m) => m._id === matched._id) < 0) members.unshift(matched);
                  rebuildMemberOptions(matched._id);
                  if (!form.querySelector('[name="sellerPhone"]').value.trim() && matched.phone) {
                    setField('sellerPhone', matched.phone);
                  }
                  if (!form.querySelector('[name="sellerReferralSource"]').value && matched.referralSource) {
                    setField('sellerReferralSource', matched.referralSource);
                    setField('sellerReferralNote', matched.referralNote || '');
                    syncRefNote();
                  }
                  memberNoteEl.textContent = `พบเป็นสมาชิกเดิมในระบบแล้ว (${matched.fullName}) — จะอัปเดตข้อมูลสมาชิกตามบัตรให้อัตโนมัติ`;
                }
              } catch {
                // ignore lookup failure silently
              }
            }

            statusEl.textContent = 'อ่านบัตรประชาชนสำเร็จ — กรุณาตรวจสอบและกรอกเบอร์โทรศัพท์ผู้ขาย';
            statusEl.className = 'text-xs text-emerald-700 font-semibold';
            toast('อ่านบัตรประชาชนผู้ขายสำเร็จ', 'success');

            const phoneInp = form.querySelector('[name="sellerPhone"]');
            if (phoneInp && !phoneInp.value.trim()) phoneInp.focus();
          } catch (err) {
            statusEl.textContent = err.message || 'ไม่สามารถอ่านบัตรประชาชนได้';
            statusEl.className = 'text-xs text-rose-700 font-medium';
            toast(err.message || 'ไม่สามารถอ่านบัตรประชาชนได้', 'error');
          } finally {
            readBtn.disabled = false;
            readBtn.innerHTML = `<i data-lucide="scan-line" class="w-4 h-4"></i><span>อ่านบัตรประชาชน</span>`;
            refreshIcons();
          }
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const sellerName = String(fd.get('sellerName') || '').trim();
          const sellerPhone = String(fd.get('sellerPhone') || '').trim();
          const sellerIdCard = String(fd.get('sellerIdCard') || '').trim();
          const sellerAddress = String(fd.get('sellerAddress') || '').trim();
          const sellerRefSrc = String(fd.get('sellerReferralSource') || '').trim();
          const sellerRefNote = REFERRAL_DETAIL_SOURCES.has(sellerRefSrc)
            ? String(fd.get('sellerReferralNote') || '').trim()
            : '';
          const shouldSaveMember = fd.get('saveAsMember') === 'on';

          const submitBtn = overlay.querySelector('#apr-submit-btn');
          if (submitBtn) submitBtn.disabled = true;

          try {
            let linkedCustomerId = selectedMember?._id || undefined;
            let memberSavedMsg = '';

            if (shouldSaveMember && sellerName && sellerPhone && sellerIdCard) {
              // เช็กเลขบัตรซ้ำอีกครั้งก่อนสร้างใหม่ เพื่อไม่ให้มีสมาชิกซ้ำ
              let targetMember = selectedMember;
              if (!targetMember) {
                try {
                  const chkRes = await api.get('/api/customers', { search: sellerIdCard, limit: 5 });
                  const cleanId = sellerIdCard.replace(/\D/g, '');
                  targetMember =
                    (chkRes.data || []).find(
                      (x) =>
                        String(x.idCardOrTaxId || '').replace(/\D/g, '') === cleanId ||
                        String(x.idCardOrTaxId || '').trim() === sellerIdCard
                    ) || null;
                } catch {
                  targetMember = null;
                }
              }

              const memberPayload = {
                fullName: sellerName,
                customerType: targetMember?.customerType || 'INDIVIDUAL',
                idCardOrTaxId: sellerIdCard,
                phone: sellerPhone,
                address: sellerAddress || targetMember?.address || '',
                referralSource: sellerRefSrc || targetMember?.referralSource || '',
                referralNote: sellerRefSrc ? sellerRefNote : targetMember?.referralNote || '',
                fullNameEn: cardExtras.fullNameEn || targetMember?.fullNameEn || '',
                gender: cardExtras.gender || targetMember?.gender || '',
                birthdate: cardExtras.birthdate || targetMember?.birthdate || '',
                cardIssueDate: cardExtras.cardIssueDate || targetMember?.cardIssueDate || '',
                cardExpiryDate: cardExtras.cardExpiryDate || targetMember?.cardExpiryDate || '',
                note: targetMember?.note || 'ผู้ขายรถมือ 2 / ตีเทิร์น',
              };

              const custRes = targetMember?._id
                ? await api.put(`/api/customers/${targetMember._id}`, memberPayload)
                : await api.post('/api/customers', memberPayload);
              linkedCustomerId = custRes.data?._id || linkedCustomerId;
              memberSavedMsg = targetMember?._id
                ? ' และอัปเดตข้อมูลสมาชิกเรียบร้อย'
                : ' และบันทึกเป็นสมาชิกใหม่เรียบร้อย';
            }

            const payload = {
              docType: 'USED_APPRAISAL',
              isTradeIn: fd.get('isTradeIn') === 'on',
              sellerInfo: {
                customerId: linkedCustomerId,
                name: sellerName,
                phone: sellerPhone,
                idCard: sellerIdCard,
                address: sellerAddress,
                birthdate: cardExtras.birthdate || selectedMember?.birthdate || '',
              },
              vehicleInfo: {
                modelId: fd.get('modelId'),
                color: fd.get('color'),
                year: Number(fd.get('year')),
                vin: fd.get('vin') || '',
                engineNo: fd.get('engineNo') || '',
                licensePlate: fd.get('licensePlate') || '',
                licenseProvince: String(fd.get('licenseProvince') || '').trim(),
                mileage: Number(fd.get('mileage') || 0),
                expectedSellingPrice: Number(fd.get('expectedSellingPrice') || 0),
              },
              requestedBuyPrice: Number(fd.get('requestedBuyPrice') || 0),
              note: fd.get('note') || '',
            };
            const r = await api.post('/api/purchases', payload);
            toast(`${r.message}${memberSavedMsg}`);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
            if (submitBtn) submitBtn.disabled = false;
          }
        });
      },
    });
  }

  function openNewBikePoModal() {
    const bikeDealers = suppliers.filter((s) => s.category === 'BIKE_DEALER');
    const supplierList = bikeDealers.length ? bikeDealers : suppliers;
    const supplierOptions = supplierList.map((s) => ({
      value: s._id,
      label: s.name,
      sublabel: [s.contactPerson, s.phone].filter(Boolean).join(' • '),
      searchText: `${s.name} ${s.contactPerson || ''} ${s.phone || ''} ${s.taxId || ''}`,
    }));

    const modelGroupKey = (m) => `${m.brand}||${m.modelName}`;
    const modelGroups = [];
    const seenGroup = new Set();
    bikeModels.forEach((m) => {
      const k = modelGroupKey(m);
      if (!seenGroup.has(k)) {
        seenGroup.add(k);
        modelGroups.push({ key: k, brand: m.brand, modelName: m.modelName });
      }
    });
    const groupOptions = modelGroups.map((g) => ({
      value: g.key,
      label: `${g.brand} ${g.modelName}`,
      badge: g.brand,
      searchText: `${g.brand} ${g.modelName}`,
    }));

    const getVariantsByGroup = (groupKey) =>
      groupKey ? bikeModels.filter((m) => modelGroupKey(m) === groupKey) : [];
    const makeEmptyRow = () => ({
      groupKey: '',
      bikeModelId: '',
      color: '',
      qty: '',
      unitCost: '',
    });

    let selectedSupplierId = '';
    let lineItems = [makeEmptyRow()];

    openModal({
      title: 'สร้างใบสั่งซื้อรถจักรยานยนต์ใหม่ (NEW_BIKE_PO)',
      subtitle: 'ทุกช่องเลือก (คู่ค้า, รุ่นรถ, รุ่นย่อย, สี) สามารถพิมพ์ค้นหาและคลิกเลือกได้ทันที',
      size: 'xl',
      bodyHtml: `
        <form id="bike-po-form" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">คู่ค้า / ผู้จำหน่ายรถ *</label>
              ${renderSearchableSelect({
                id: 'bike-po-supplier-ss',
                name: 'supplierId',
                value: '',
                label: '',
                placeholder: 'พิมพ์ค้นหาชื่อคู่ค้า / ผู้จำหน่ายรถ...',
              })}
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" class="input-field" placeholder="เช่น สั่งรถล็อตเดือนนี้" />
            </div>
          </div>
          <div class="border border-slate-200 rounded-lg overflow-visible">
            <div class="px-3 py-2 bg-slate-50 border-b border-slate-200 rounded-t-lg flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">รายการรถที่สั่งซื้อ</span>
              <button type="button" id="add-bike-row" class="btn-secondary btn-sm">+ เพิ่มรุ่นรถ</button>
            </div>
            <div id="bike-po-rows" class="p-3 space-y-2.5"></div>
            <div class="px-3 py-2.5 bg-slate-50 border-t border-slate-200 rounded-b-lg flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span id="bike-po-count" class="text-slate-600 font-medium"></span>
              <span class="font-bold text-[#1D4ED8] text-sm">ยอดสั่งซื้อรวม: <span id="bike-po-total">฿0.00</span></span>
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="bike-po-form" class="btn-primary">ส่งใบสั่งซื้อขออนุมัติ</button>
      `,
      onMount(overlay, close) {
        const rowsEl = overlay.querySelector('#bike-po-rows');

        bindSearchableSelect(overlay.querySelector('#bike-po-supplier-ss'), {
          options: supplierOptions,
          value: selectedSupplierId,
          emptyText: 'ไม่พบคู่ค้าที่ค้นหา',
          onSelect: (val) => {
            selectedSupplierId = val;
          },
        });

        function updateTotals() {
          const totalUnits = lineItems.reduce((s, it) => s + Number(it.qty || 0), 0);
          const totalAmt = lineItems.reduce(
            (s, it) => s + Number(it.qty || 0) * Number(it.unitCost || 0),
            0
          );
          const cntEl = overlay.querySelector('#bike-po-count');
          const totEl = overlay.querySelector('#bike-po-total');
          if (cntEl) cntEl.textContent = `${lineItems.length} รายการ (${fmtInt(totalUnits)} คัน)`;
          if (totEl) totEl.textContent = `฿${fmtMoney(totalAmt)}`;
        }

        function renderRows() {
          rowsEl.innerHTML = lineItems
            .map((item, idx) => {
              const variants = getVariantsByGroup(item.groupKey);
              const selectedGroup = modelGroups.find((g) => g.key === item.groupKey) || null;
              const selectedModel = variants.find((v) => v._id === item.bikeModelId) || null;
              const variantLabel = selectedModel
                ? `${selectedModel.subModel || 'รุ่นมาตรฐาน'}${selectedModel.modelCode ? ` (${selectedModel.modelCode})` : ''}`
                : '';

              return `
            <div class="p-3 rounded-lg bg-slate-50/70 border border-slate-200/80 space-y-2">
              <div class="grid grid-cols-12 gap-2 items-end">
                <div class="col-span-12 sm:col-span-5">
                  <label class="text-[11px] font-medium text-slate-600">รุ่นรถ *</label>
                  ${renderSearchableSelect({
                    id: `bike-po-group-${idx}`,
                    value: item.groupKey,
                    label: selectedGroup ? `${selectedGroup.brand} ${selectedGroup.modelName}` : '',
                    placeholder: 'พิมพ์ค้นหารุ่นรถ เช่น PCX, Wave, NMAX...',
                    inputClass: 'text-xs bg-white',
                  })}
                </div>
                <div class="col-span-12 sm:col-span-7">
                  <label class="text-[11px] font-medium text-slate-600">รุ่นย่อย *</label>
                  ${renderSearchableSelect({
                    id: `bike-po-var-${idx}`,
                    value: item.bikeModelId,
                    label: variantLabel,
                    placeholder: 'พิมพ์ค้นหารุ่นย่อย หรือรหัสรุ่น...',
                    inputClass: 'text-xs bg-white',
                  })}
                </div>
              </div>
              <div class="grid grid-cols-12 gap-2 items-end">
                <div class="col-span-12 sm:col-span-5">
                  <label class="text-[11px] font-medium text-slate-600">สี</label>
                  ${renderSearchableSelect({
                    id: `bike-po-color-${idx}`,
                    value: item.color,
                    label: item.color,
                    placeholder: 'พิมพ์ค้นหา หรือระบุสีรถ...',
                    inputClass: 'text-xs bg-white',
                  })}
                </div>
                <div class="col-span-5 sm:col-span-2">
                  <label class="text-[11px] font-medium text-slate-600">จำนวน (คัน) *</label>
                  <input type="number" min="1" required data-idx="${idx}" data-field="qty" value="${item.qty}" placeholder="จำนวน" class="input-field bg-white text-xs tabular-nums" />
                </div>
                <div class="col-span-6 sm:col-span-4">
                  <label class="text-[11px] font-medium text-slate-600">ราคาทุน/คัน (บาท • รวม VAT 7%)</label>
                  <input type="number" min="0" data-idx="${idx}" data-field="unitCost" value="${item.unitCost}" placeholder="ระบุราคาทุน" class="input-field bg-white text-xs tabular-nums" />
                </div>
                <div class="col-span-1 text-right">
                  <button type="button" data-del="${idx}" class="p-2 text-rose-600 hover:bg-rose-50 rounded" title="ลบรายการ">&times;</button>
                </div>
              </div>
            </div>
          `;
            })
            .join('');

          lineItems.forEach((item, idx) => {
            const variants = getVariantsByGroup(item.groupKey);
            const selectedModel = variants.find((v) => v._id === item.bikeModelId) || null;
            const variantOptions = variants.map((v) => ({
              value: v._id,
              label: `${v.subModel || 'รุ่นมาตรฐาน'}${v.modelCode ? ` (${v.modelCode})` : ''}`,
              sublabel: `${v.cc ? `${v.cc} cc • ` : ''}ราคากลาง ฿${fmtMoney(v.standardPrice || 0)}`,
              searchText: `${v.brand} ${v.modelName} ${v.subModel || ''} ${v.modelCode || ''} ${v.cc || ''}`,
            }));
            const colorOptions = (selectedModel?.colors || []).map((c) => ({
              value: c,
              label: c,
              searchText: c,
            }));

            bindSearchableSelect(rowsEl.querySelector(`#bike-po-group-${idx}`), {
              options: groupOptions,
              value: item.groupKey,
              emptyText: 'ไม่พบรุ่นรถที่ค้นหา',
              onSelect: (val) => {
                lineItems[idx].groupKey = val;
                lineItems[idx].bikeModelId = '';
                lineItems[idx].color = '';
                lineItems[idx].unitCost = '';
                renderRows();
                if (!val) {
                  rowsEl.querySelector(`#bike-po-group-${idx} [data-ss-input]`)?.focus();
                } else {
                  rowsEl.querySelector(`#bike-po-var-${idx} [data-ss-input]`)?.focus();
                }
              },
            });

            bindSearchableSelect(rowsEl.querySelector(`#bike-po-var-${idx}`), {
              options: variantOptions,
              value: item.bikeModelId,
              emptyText: item.groupKey ? 'ไม่พบรุ่นย่อยในรุ่นรถนี้' : 'กรุณาเลือกรุ่นรถก่อน',
              onSelect: (val) => {
                const found = bikeModels.find((m) => m._id === val);
                lineItems[idx].bikeModelId = val;
                lineItems[idx].color = '';
                if (found?.standardPrice && !lineItems[idx].unitCost) {
                  lineItems[idx].unitCost = Math.round(found.standardPrice * 0.87);
                } else if (!val) {
                  lineItems[idx].unitCost = '';
                }
                renderRows();
                if (!val) {
                  rowsEl.querySelector(`#bike-po-var-${idx} [data-ss-input]`)?.focus();
                }
              },
            });

            bindSearchableSelect(rowsEl.querySelector(`#bike-po-color-${idx}`), {
              options: colorOptions,
              value: item.color,
              allowCustom: true,
              emptyText: item.bikeModelId
                ? 'ไม่พบสีมาตรฐาน — พิมพ์ชื่อสีเองได้ทันที'
                : 'เลือกรุ่นย่อยเพื่อดูสีมาตรฐาน หรือพิมพ์สีเองได้',
              onSelect: (val) => {
                lineItems[idx].color = String(val || '').trim();
              },
            });
          });

          rowsEl.querySelectorAll('[data-field]').forEach((inp) => {
            inp.oninput = () => {
              const i = Number(inp.dataset.idx);
              const f = inp.dataset.field;
              lineItems[i][f] = inp.value;
              updateTotals();
            };
          });

          rowsEl.querySelectorAll('[data-del]').forEach((btn) => {
            btn.onclick = () => {
              if (lineItems.length <= 1) return;
              lineItems.splice(Number(btn.dataset.del), 1);
              renderRows();
            };
          });

          updateTotals();
          refreshIcons();
        }
        renderRows();

        overlay.querySelector('#add-bike-row').onclick = () => {
          lineItems.push(makeEmptyRow());
          renderRows();
          rowsEl.querySelector(`#bike-po-group-${lineItems.length - 1} [data-ss-input]`)?.focus();
        };

        overlay.querySelector('#bike-po-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const supplierId = String(fd.get('supplierId') || selectedSupplierId || '').trim();
          if (!supplierId) {
            toast('กรุณาค้นหาและเลือกคู่ค้า / ผู้จำหน่ายรถก่อนบันทึก', 'warning');
            return;
          }
          if (lineItems.some((it) => !it.bikeModelId)) {
            toast('กรุณาเลือกรุ่นรถและรุ่นย่อยให้ครบทุกรายการ', 'warning');
            return;
          }
          if (lineItems.some((it) => Number(it.qty || 0) <= 0)) {
            toast('กรุณาระบุจำนวนสั่งซื้อ (คัน) มากกว่า 0 ทุกรายการ', 'warning');
            return;
          }
          try {
            const r = await api.post('/api/purchases', {
              docType: 'NEW_BIKE_PO',
              supplierId,
              note: fd.get('note') || '',
              items: lineItems.map(({ bikeModelId, color, qty, unitCost }) => ({
                bikeModelId,
                color,
                qty: Number(qty),
                unitCost: Number(unitCost || 0),
              })),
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

  function openNewPartsPoModal() {
    const partsSuppliers = suppliers.filter((s) => s.category === 'PARTS');
    const supplierList = partsSuppliers.length ? partsSuppliers : suppliers;
    const supplierOptions = supplierList.map((s) => ({
      value: s._id,
      label: s.name,
      sublabel: [s.contactPerson, s.phone].filter(Boolean).join(' • '),
      searchText: `${s.name} ${s.contactPerson || ''} ${s.phone || ''} ${s.taxId || ''}`,
    }));

    let selectedSupplierId = '';
    let lineItems = [
      {
        productId: '',
        displayText: '',
        qty: '',
        unitCost: '',
      },
    ];

    openModal({
      title: 'สร้างใบสั่งซื้ออะไหล่ / ชุดแต่ง / ผลิตภัณฑ์ดูแลรถ (PARTS_PO)',
      subtitle: 'ค้นหาคู่ค้าและสินค้าทุกตัวในคลัง (รวมสินค้าใกล้หมด/หมดสต็อก) แบบพิมพ์ค้นหาได้ทันที',
      size: 'xl',
      bodyHtml: `
        <form id="parts-po-form" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">คู่ค้าอะไหล่ / ชุดแต่ง *</label>
              ${renderSearchableSelect({
                id: 'parts-po-supplier-ss',
                name: 'supplierId',
                value: '',
                label: '',
                placeholder: 'พิมพ์ค้นหาชื่อคู่ค้าอะไหล่ / ชุดแต่ง...',
              })}
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" class="input-field" placeholder="เช่น เติมสต็อกรายเดือน" />
            </div>
          </div>
          <div class="border border-slate-200 rounded-lg overflow-visible">
            <div class="px-3 py-2 bg-slate-50 border-b border-slate-200 rounded-t-lg flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">รายการสั่งซื้อ (ค้นหาด้วย SKU, ชื่อสินค้า หรือรุ่นรถ)</span>
              <button type="button" id="add-part-row" class="btn-secondary btn-sm">+ เพิ่มสินค้า</button>
            </div>
            <div id="parts-po-rows" class="p-3 space-y-2.5"></div>
            <div class="px-3 py-2.5 bg-slate-50 border-t border-slate-200 rounded-b-lg flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span id="parts-po-count" class="text-slate-600 font-medium"></span>
              <span class="font-bold text-[#1D4ED8] text-sm">ยอดสั่งซื้อรวม: <span id="parts-po-total">฿0.00</span></span>
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="parts-po-form" class="btn-primary">ส่งใบสั่งซื้อขออนุมัติ</button>
      `,
      onMount(overlay, close) {
        const rowsEl = overlay.querySelector('#parts-po-rows');

        bindSearchableSelect(overlay.querySelector('#parts-po-supplier-ss'), {
          options: supplierOptions,
          value: selectedSupplierId,
          emptyText: 'ไม่พบคู่ค้าที่ค้นหา',
          onSelect: (val) => {
            selectedSupplierId = val;
          },
        });

        function updateTotals() {
          const totalQty = lineItems.reduce((s, it) => s + Number(it.qty || 0), 0);
          const totalAmt = lineItems.reduce(
            (s, it) => s + Number(it.qty || 0) * Number(it.unitCost || 0),
            0
          );
          const cntEl = overlay.querySelector('#parts-po-count');
          const totEl = overlay.querySelector('#parts-po-total');
          if (cntEl) cntEl.textContent = `${lineItems.length} รายการ (${fmtInt(totalQty)} ชิ้น)`;
          if (totEl) totEl.textContent = `฿${fmtMoney(totalAmt)}`;
        }

        function renderRows() {
          rowsEl.innerHTML = lineItems
            .map(
              (item, idx) => `
            <div class="grid grid-cols-12 gap-2 items-end">
              <div class="col-span-12 sm:col-span-6">
                <label class="text-[11px] font-medium text-slate-600">สินค้า / อะไหล่ *</label>
                ${renderCatalogProductPicker({
                  id: `parts-po-prod-${idx}`,
                  name: `productId_${idx}`,
                  value: item.productId,
                  displayText: item.displayText,
                  placeholder: 'พิมพ์ค้นหา SKU, ชื่ออะไหล่/ชุดแต่ง, รุ่นรถ...',
                  inputClass: 'text-xs bg-white',
                  dataAttrs: `data-row-idx="${idx}"`,
                })}
              </div>
              <div class="col-span-4 sm:col-span-2">
                <label class="text-[11px] font-medium text-slate-600">จำนวน *</label>
                <input type="number" min="1" required data-idx="${idx}" data-field="qty" value="${item.qty}" placeholder="จำนวน" class="input-field bg-white text-xs tabular-nums" />
              </div>
              <div class="col-span-6 sm:col-span-3">
                <label class="text-[11px] font-medium text-slate-600">ต้นทุน/หน่วย (บาท • รวม VAT 7%)</label>
                <input type="number" min="0" step="0.01" data-idx="${idx}" data-field="unitCost" value="${item.unitCost}" placeholder="ระบุต้นทุน" class="input-field bg-white text-xs tabular-nums" />
              </div>
              <div class="col-span-2 sm:col-span-1 text-right">
                <button type="button" data-del="${idx}" class="p-2 text-rose-600 hover:bg-rose-50 rounded" title="ลบรายการ">&times;</button>
              </div>
            </div>
          `
            )
            .join('');

          bindCatalogProductPickers(rowsEl, {
            onSelect: (prod, wrap) => {
              const i = Number(wrap.dataset.rowIdx);
              if (Number.isNaN(i) || !lineItems[i]) return;
              if (prod) {
                lineItems[i].productId = prod._id;
                lineItems[i].displayText = `${prod.sku} - ${prod.name}`;
                if (prod.avgCost !== undefined && Number(prod.avgCost) > 0) {
                  lineItems[i].unitCost = Number(prod.avgCost);
                  const costInp = rowsEl.querySelector(`input[data-idx="${i}"][data-field="unitCost"]`);
                  if (costInp) costInp.value = String(lineItems[i].unitCost);
                }
              } else {
                lineItems[i].productId = '';
                lineItems[i].displayText = '';
                lineItems[i].unitCost = '';
                const costInp = rowsEl.querySelector(`input[data-idx="${i}"][data-field="unitCost"]`);
                if (costInp) costInp.value = '';
              }
              updateTotals();
            },
          });

          rowsEl.querySelectorAll('[data-field]').forEach((inp) => {
            inp.oninput = () => {
              const i = Number(inp.dataset.idx);
              const f = inp.dataset.field;
              lineItems[i][f] = inp.value;
              updateTotals();
            };
          });
          rowsEl.querySelectorAll('[data-del]').forEach((btn) => {
            btn.onclick = () => {
              if (lineItems.length <= 1) return;
              lineItems.splice(Number(btn.dataset.del), 1);
              renderRows();
            };
          });

          updateTotals();
          refreshIcons();
        }
        renderRows();

        overlay.querySelector('#add-part-row').onclick = () => {
          lineItems.push({ productId: '', displayText: '', qty: '', unitCost: '' });
          renderRows();
          const newInput = rowsEl.querySelector(`#parts-po-prod-${lineItems.length - 1} [data-cp-search]`);
          if (newInput) newInput.focus();
        };

        overlay.querySelector('#parts-po-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const supplierId = String(fd.get('supplierId') || selectedSupplierId || '').trim();
          if (!supplierId) {
            toast('กรุณาค้นหาและเลือกคู่ค้าอะไหล่ / ชุดแต่งก่อนบันทึก', 'warning');
            return;
          }
          if (lineItems.some((it) => !it.productId)) {
            toast('กรุณาค้นหาและเลือกสินค้าให้ครบทุกรายการก่อนส่งใบสั่งซื้อ', 'warning');
            return;
          }
          if (lineItems.some((it) => Number(it.qty || 0) <= 0)) {
            toast('กรุณาระบุจำนวนสั่งซื้อมากกว่า 0 ทุกรายการ', 'warning');
            return;
          }
          try {
            const r = await api.post('/api/purchases', {
              docType: 'PARTS_PO',
              supplierId,
              note: fd.get('note') || '',
              items: lineItems.map(({ productId, qty, unitCost }) => ({
                productId,
                qty: Number(qty),
                unitCost: Number(unitCost || 0),
              })),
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

  async function openDetailModal(id) {
    const res = await api.get(`/api/purchases/${id}`);
    const d = res.data;
    openModal({
      title: `รายละเอียดเอกสาร ${d.docNo}`,
      subtitle: DOC_TYPE_LABELS[d.docType] || d.docType,
      size: 'lg',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div><span class="text-xs text-slate-500 block">สถานะอนุมัติ</span>${statusBadge(d.approvalStatus)}</div>
            <div><span class="text-xs text-slate-500 block">สถานะรับของ</span>${statusBadge(d.receivedStatus)}</div>
            <div><span class="text-xs text-slate-500 block">ผู้จัดทำ</span><strong>${escapeHtml(d.createdBy?.fullName || '-')}</strong></div>
            <div><span class="text-xs text-slate-500 block">ผู้อนุมัติ</span><strong>${escapeHtml(d.approvedBy?.fullName || '-')}</strong></div>
          </div>

          ${
            d.docType === 'USED_APPRAISAL'
              ? `
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 border border-slate-200 rounded-lg p-3">
              <div><span class="text-xs text-slate-500 block">รถมือ 2</span><strong>${escapeHtml(d.vehicleInfo?.brand)} ${escapeHtml(d.vehicleInfo?.modelName)}</strong></div>
              <div><span class="text-xs text-slate-500 block">สี / ปี</span>${escapeHtml(d.vehicleInfo?.color)} / ${escapeHtml(d.vehicleInfo?.year)}</div>
              <div><span class="text-xs text-slate-500 block">ทะเบียน / ไมล์</span>${escapeHtml(d.vehicleInfo?.licensePlate || '-')}${d.vehicleInfo?.licenseProvince ? ` (${escapeHtml(d.vehicleInfo.licenseProvince)})` : ''} / ${fmtInt(d.vehicleInfo?.mileage)} กม.</div>
              <div><span class="text-xs text-slate-500 block">VIN</span><span class="tabular-nums">${escapeHtml(d.vehicleInfo?.vin || '-')}</span></div>
              <div><span class="text-xs text-slate-500 block">ผู้ขายเดิม</span>${escapeHtml(d.sellerInfo?.name || '-')} (${escapeHtml(d.sellerInfo?.phone || '-')})${d.sellerInfo?.address ? `<div class="text-xs text-slate-500 mt-0.5">${escapeHtml(d.sellerInfo.address)}</div>` : ''}</div>
              <div><span class="text-xs text-slate-500 block">งบประเมินซ่อม</span><strong class="tabular-nums text-amber-700">฿${fmtMoney(d.estimatedReconCost)}</strong></div>
              ${
                canSeeCosts
                  ? `
                <div><span class="text-xs text-slate-500 block">ราคาเสนอซื้อ</span><strong class="tabular-nums text-[#1D4ED8]">฿${fmtMoney(d.requestedBuyPrice)}</strong></div>
              `
                  : ''
              }
            </div>
            <div>
              <h4 class="font-semibold text-slate-800 mb-2">ผลตรวจสภาพรถ (${d.inspectionCompleted ? 'ตรวจแล้วโดย ' + escapeHtml(d.inspectedBy?.fullName || '') : 'รอฝ่ายตรวจสอบรถ'})</h4>
              <table class="data-table border border-slate-200 rounded-lg overflow-hidden">
                <thead><tr><th>หมวด</th><th>รายการตรวจ</th><th>สภาพ</th><th>หมายเหตุ</th><th class="text-right">ประเมินซ่อม</th></tr></thead>
                <tbody>
                  ${(d.inspectionChecklist || [])
                    .map(
                      (c) => `<tr><td>${escapeHtml(c.category)}</td><td>${escapeHtml(c.item)}</td><td>${escapeHtml(CHECKLIST_STATUS_LABELS[c.status] || c.status)}</td><td class="text-xs">${escapeHtml(c.note)}</td><td class="text-right tabular-nums">฿${fmtMoney(c.estimatedCost)}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div>
              <h4 class="font-semibold text-slate-800 mb-2">รูปถ่ายประกอบการประเมิน</h4>
              ${renderPhotoGallery(d.photos)}
            </div>
          `
              : `
            <table class="data-table border border-slate-200">
              <thead><tr><th>รายการ</th><th class="text-right">สั่งซื้อ</th><th class="text-right">รับแล้ว</th>${canSeeCosts ? '<th class="text-right">ต้นทุน/หน่วย</th><th class="text-right">รวม</th>' : ''}</tr></thead>
              <tbody>
                ${(d.items || [])
                  .map(
                    (i) => `<tr><td>${escapeHtml(i.name)}</td><td class="text-right tabular-nums">${fmtInt(i.qty)}</td><td class="text-right tabular-nums">${fmtInt(i.receivedQty)}</td>${canSeeCosts ? `<td class="text-right tabular-nums">฿${fmtMoney(i.unitCost)}</td><td class="text-right tabular-nums font-semibold">฿${fmtMoney(i.totalCost)}</td>` : ''}</tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          `
          }
        </div>
      `,
      footerHtml: `
        <button type="button" id="mdl-print-apr" class="btn-secondary"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์เอกสาร A4</button>
        ${
          d.docType !== 'PARTS_PO'
            ? `<button type="button" id="mdl-print-blank-contract" class="btn-secondary"><i data-lucide="file-text" class="w-4 h-4"></i> สัญญาซื้อขาย</button>
               <button type="button" id="mdl-print-blank-dlt" class="btn-secondary"><i data-lucide="files" class="w-4 h-4"></i> ใบคำขอโอน ขส.บ.10</button>`
            : ''
        }
        <button type="button" data-close-modal class="btn-primary">ปิด</button>
      `,
      onMount(overlay) {
        overlay.querySelector('#mdl-print-apr').onclick = () => openPrintWindow('APPRAISAL', d._id);
        overlay.querySelector('#mdl-print-blank-contract')?.addEventListener('click', () =>
          openPrintWindow('BLANK_SALE_CONTRACT', d._id, 'source=PURCHASE')
        );
        overlay.querySelector('#mdl-print-blank-dlt')?.addEventListener('click', () =>
          openPrintWindow('BLANK_DLT_TRANSFER', d._id, 'source=PURCHASE')
        );
      },
    });
  }

  async function openPricingModal(id) {
    const res = await api.get(`/api/purchases/${id}`);
    const d = res.data;
    openModal({
      title: `เสนอราคาซื้อเข้า (ส่งอนุมัติ) — ${d.docNo}`,
      subtitle: `${d.vehicleInfo?.brand} ${d.vehicleInfo?.modelName} • งบซ่อมประเมิน: ฿${fmtMoney(d.estimatedReconCost)}`,
      size: 'sm',
      bodyHtml: `
        <form id="pricing-form" class="space-y-3">
          <div><label class="form-label">ราคาขออนุมัติซื้อเข้า (บาท) *</label><input type="number" name="requestedBuyPrice" value="${d.requestedBuyPrice || 0}" required min="1" class="input-field tabular-nums" /></div>
          <div><label class="form-label">ราคาตั้งขายคาดการณ์ (บาท)</label><input type="number" name="expectedSellingPrice" value="${d.vehicleInfo?.expectedSellingPrice || 0}" class="input-field tabular-nums" /></div>
          <div><label class="form-label">หมายเหตุ</label><textarea name="note" rows="2" class="input-field">${escapeHtml(d.note || '')}</textarea></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="pricing-form" class="btn-primary">ส่งขออนุมัติฝ่ายบริหาร</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#pricing-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.put(`/api/purchases/${id}/pricing`, {
              requestedBuyPrice: Number(fd.get('requestedBuyPrice')),
              expectedSellingPrice: Number(fd.get('expectedSellingPrice')),
              note: fd.get('note'),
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

  async function openReceiveModal(id) {
    const res = await api.get(`/api/purchases/${id}`);
    const d = res.data;

    if (d.docType === 'USED_APPRAISAL') {
      openModal({
        title: `รับรถมือ 2 เข้าคลัง — ${d.docNo}`,
        subtitle: 'ระบบจะสร้างสต็อกรถสถานะ IN_PREP และเปิดใบตรวจรับ/เก็บงาน (ใบที่ 2) อัตโนมัติ',
        size: 'md',
        bodyHtml: `
          <form id="recv-used-form" class="space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div><label class="form-label">เลขตัวถัง (VIN) *</label><input name="vin" required value="${escapeHtml(d.vehicleInfo?.vin || '')}" class="input-field uppercase tabular-nums" /></div>
              <div><label class="form-label">เลขเครื่องยนต์ *</label><input name="engineNo" required value="${escapeHtml(d.vehicleInfo?.engineNo || '')}" class="input-field uppercase tabular-nums" /></div>
              <div><label class="form-label">ทะเบียนรถ</label><input name="licensePlate" value="${escapeHtml(d.vehicleInfo?.licensePlate || '')}" class="input-field" /></div>
              <div>
                <label class="form-label">จังหวัดป้ายทะเบียน</label>
                ${renderProvincePicker({ name: 'licenseProvince', value: d.vehicleInfo?.licenseProvince || '', placeholder: 'พิมพ์ค้นหา / เลือกจังหวัด...' })}
              </div>
              <div><label class="form-label">เลขไมล์รับเข้า (กม.)</label><input type="number" name="mileage" value="${d.vehicleInfo?.mileage || 0}" class="input-field tabular-nums" /></div>
              <div><label class="form-label">ราคาตั้งขายเบื้องต้น (บาท)</label><input type="number" name="sellingPrice" value="${d.vehicleInfo?.expectedSellingPrice || 0}" class="input-field tabular-nums" /></div>
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="recv-used-form" class="btn-emerald">ยืนยันรับรถเข้าคลัง</button>
        `,
        onMount(overlay, close) {
          bindProvincePickers(overlay);
          overlay.querySelector('#recv-used-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              const r = await api.post(`/api/purchases/${id}/receive`, Object.fromEntries(fd));
              toast(r.message);
              close();
              load();
              openBlankTransferPrintModal({
                title: `รับซื้อรถเข้าคลังสำเร็จ — ${d.docNo}`,
                subtitle: 'ระบบกรอกข้อมูลผู้ขาย ข้อมูลเจ้าของโชว์รูม และข้อมูลรถลงแบบฟอร์มให้อัตโนมัติ',
                source: 'PURCHASE',
                sourceId: d._id,
                primaryPrint: { type: 'APPRAISAL', id: d._id, label: 'พิมพ์ใบประเมินรับซื้อ (ใบที่ 1)' },
              });
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      });
    } else if (d.docType === 'NEW_BIKE_PO') {
      const pendingItems = (d.items || []).filter((i) => i.receivedQty < i.qty);
      const unitInputs = [];
      pendingItems.forEach((item) => {
        for (let k = 0; k < item.qty - item.receivedQty; k++) {
          unitInputs.push({ itemId: item._id, name: item.name, color: item.color });
        }
      });

      openModal({
        title: `รับรถใหม่เข้าคลังตาม PO — ${d.docNo}`,
        subtitle: 'ระบุ VIN และเลขเครื่องยนต์รายคัน ระบบจะเปิดใบ PDI (ใบที่ 2) ให้อัตโนมัติ',
        size: 'lg',
        bodyHtml: `
          <form id="recv-new-form" class="space-y-3">
            ${unitInputs
              .map(
                (u, idx) => `
              <div class="p-3 border border-slate-200 rounded-lg bg-slate-50/70 space-y-2">
                <div class="text-xs font-semibold text-slate-700">คันที่ ${idx + 1}: ${escapeHtml(u.name)}</div>
                <div class="grid grid-cols-3 gap-2">
                  <input type="hidden" name="itemId_${idx}" value="${u.itemId}" />
                  <input name="vin_${idx}" required placeholder="เลขตัวถัง (VIN) *" class="input-field uppercase tabular-nums" />
                  <input name="engineNo_${idx}" required placeholder="เลขเครื่องยนต์ *" class="input-field uppercase tabular-nums" />
                  <input name="color_${idx}" value="${escapeHtml(u.color)}" placeholder="สี" class="input-field" />
                </div>
              </div>
            `
              )
              .join('')}
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="recv-new-form" class="btn-emerald">ยืนยันรับรถใหม่เข้าคลัง (${unitInputs.length} คัน)</button>
        `,
        onMount(overlay, close) {
          overlay.querySelector('#recv-new-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const receivedUnits = unitInputs.map((_, idx) => ({
              itemId: fd.get(`itemId_${idx}`),
              vin: fd.get(`vin_${idx}`),
              engineNo: fd.get(`engineNo_${idx}`),
              color: fd.get(`color_${idx}`),
            }));
            try {
              const r = await api.post(`/api/purchases/${id}/receive`, { receivedUnits });
              toast(r.message);
              close();
              load();
              openBlankTransferPrintModal({
                title: `รับรถใหม่เข้าคลังสำเร็จ — ${d.docNo}`,
                subtitle: 'ระบบกรอกข้อมูลผู้ขาย ข้อมูลเจ้าของโชว์รูม และข้อมูลรถลงแบบฟอร์มให้อัตโนมัติ',
                source: 'PURCHASE',
                sourceId: d._id,
                primaryPrint: { type: 'APPRAISAL', id: d._id, label: 'พิมพ์ใบสั่งซื้อรถใหม่ (PO)' },
              });
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      });
    } else if (d.docType === 'PARTS_PO') {
      const pendingItems = (d.items || []).filter((i) => i.receivedQty < i.qty);
      openModal({
        title: `รับอะไหล่/ชุดแต่งเข้าคลังตาม PO — ${d.docNo}`,
        subtitle: 'ยอดจะถูกเพิ่มเข้าคลังพร้อมขาย (sellableQty) พร้อมอัปเดตต้นทุนถัวเฉลี่ยอัตโนมัติ',
        size: 'md',
        bodyHtml: `
          <form id="recv-parts-form" class="space-y-2.5">
            ${pendingItems
              .map(
                (i) => `
              <div class="flex items-center justify-between gap-3 p-3 border border-slate-200 rounded-lg">
                <div class="min-w-0">
                  <div class="font-semibold text-sm">${escapeHtml(i.name)}</div>
                  <div class="text-xs text-slate-500">สั่งซื้อ ${i.qty} • รับแล้ว ${i.receivedQty} • ค้างรับ ${i.qty - i.receivedQty}</div>
                </div>
                <input type="number" name="qty_${i._id}" min="0" max="${i.qty - i.receivedQty}" value="${i.qty - i.receivedQty}" class="input-field w-24 text-right tabular-nums" />
              </div>
            `
              )
              .join('')}
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="recv-parts-form" class="btn-emerald">ยืนยันรับสินค้าเข้าคลัง</button>
        `,
        onMount(overlay, close) {
          overlay.querySelector('#recv-parts-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const receivedItems = pendingItems.map((i) => ({
              itemId: i._id,
              qty: Number(fd.get(`qty_${i._id}`) || 0),
            }));
            try {
              const r = await api.post(`/api/purchases/${id}/receive`, { receivedItems });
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
  }

  await load();
}
