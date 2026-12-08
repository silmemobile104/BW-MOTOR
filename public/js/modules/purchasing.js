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
import { toast, openModal, renderPhotoGallery, bindLiveSearch, refreshIcons } from '../utils/ui.js';

export async function renderPurchasing(container, { user, canSeeCosts }) {
  let state = { docType: '', approvalStatus: '', search: '' };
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

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <input id="pur-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่เอกสาร, VIN, ทะเบียน, รุ่นรถ..." class="input-field w-64" />
          <select id="pur-type" class="input-field w-52">
            <option value="">${user.role === 'SALES' ? 'ใบประเมินรับซื้อมือ 2 (ตีเทิร์น)' : 'ทุกประเภทเอกสาร'}</option>
            <option value="USED_APPRAISAL">ใบประเมินรับซื้อมือ 2 (ใบที่ 1)</option>
            ${
              user.role !== 'SALES'
                ? `<option value="NEW_BIKE_PO">ใบสั่งซื้อรถใหม่ (PO)</option>
                   <option value="PARTS_PO">ใบสั่งซื้ออะไหล่/ชุดแต่ง (PO)</option>`
                : ''
            }
          </select>
          <select id="pur-status" class="input-field w-40">
            <option value="">ทุกสถานะอนุมัติ</option>
            <option value="DRAFT">ร่างเอกสาร</option>
            <option value="PENDING">รออนุมัติ</option>
            <option value="APPROVED">อนุมัติแล้ว</option>
            <option value="REJECTED">ไม่อนุมัติ</option>
          </select>
        </div>
        <div class="flex flex-wrap gap-2">
          ${canCreateAppraisal ? `<button id="btn-new-appraisal" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เปิดใบประเมินมือ 2 (ใบที่ 1)</button>` : ''}
          ${canCreatePO ? `<button id="btn-new-bike-po" class="btn-secondary"><i data-lucide="bike" class="w-4 h-4"></i> สั่งซื้อรถใหม่ (PO)</button>` : ''}
          ${canCreatePO ? `<button id="btn-new-parts-po" class="btn-secondary"><i data-lucide="package-plus" class="w-4 h-4"></i> สั่งซื้ออะไหล่/ชุดแต่ง (PO)</button>` : ''}
        </div>
      </div>

      <div id="pur-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#pur-results');

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/purchases', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่เอกสาร</th>
              <th>ประเภท</th>
              <th>รายละเอียด / คู่ค้า</th>
              <th>อนุมัติ (บริหาร)</th>
              <th>สถานะรับเข้าคลัง</th>
              ${canSeeCosts ? '<th class="text-right">ยอดรวม / ราคาซื้อ</th>' : ''}
              <th>วันที่สร้าง</th>
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (r) => `
              <tr>
                <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(r.docNo)}</td>
                <td class="text-xs font-medium">${escapeHtml(DOC_TYPE_LABELS[r.docType] || r.docType)}</td>
                <td>
                  ${
                    r.docType === 'USED_APPRAISAL'
                      ? `<div class="font-semibold text-slate-900">${escapeHtml(r.vehicleInfo?.brand)} ${escapeHtml(r.vehicleInfo?.modelName)} (${escapeHtml(r.vehicleInfo?.color || '-')}) ${r.isTradeIn ? '<span class="text-[11px] px-1.5 py-0.5 bg-sky-50 text-sky-700 rounded border border-sky-200">ตีเทิร์น</span>' : ''}</div>
                         <div class="text-xs text-slate-500">ทะเบียน: ${escapeHtml(r.vehicleInfo?.licensePlate || '-')} • ตรวจสภาพ: ${r.inspectionCompleted ? '<span class="text-emerald-700 font-semibold">ตรวจแล้ว</span>' : '<span class="text-amber-700">รอตรวจ</span>'}</div>`
                      : `<div class="font-semibold text-slate-900">${escapeHtml(r.supplierId?.name || '-')}</div>
                         <div class="text-xs text-slate-500">${(r.items || []).map((i) => `${i.name} (${i.receivedQty}/${i.qty})`).join(' • ')}</div>`
                  }
                </td>
                <td>${statusBadge(r.approvalStatus)}</td>
                <td>${statusBadge(r.receivedStatus)}</td>
                ${canSeeCosts ? `<td class="text-right tabular-nums font-semibold">฿${fmtMoney(r.totalAmount)}</td>` : ''}
                <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDate(r.createdAt)}</td>
                <td class="text-right whitespace-nowrap space-x-1">
                  <button type="button" data-view="${r._id}" class="btn-secondary btn-sm">ดูรายละเอียด</button>
                  ${
                    canCreatePO && r.docType === 'USED_APPRAISAL' && r.approvalStatus !== 'APPROVED'
                      ? `<button type="button" data-price="${r._id}" class="btn-primary btn-sm">เสนอราคาซื้อ</button>`
                      : ''
                  }
                  ${
                    canReceive && r.approvalStatus === 'APPROVED' && r.receivedStatus !== 'RECEIVED'
                      ? `<button type="button" data-receive="${r._id}" class="btn-emerald btn-sm">รับเข้าคลัง</button>`
                      : ''
                  }
                  <button type="button" data-print="${r._id}" class="btn-secondary btn-sm" title="พิมพ์เอกสาร A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                </td>
              </tr>
            `
                    )
                    .join('')
                : `<tr><td colspan="${canSeeCosts ? 8 : 7}" class="text-center py-10 text-slate-400">ไม่พบเอกสารในระบบ</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;

    resultsBox.querySelectorAll('[data-print]').forEach((b) => {
      b.onclick = () => openPrintWindow('APPRAISAL', b.dataset.print);
    });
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
    load();
  });
  container.querySelector('#pur-type').addEventListener('change', (e) => {
    state.docType = e.target.value;
    load();
  });
  container.querySelector('#pur-status').addEventListener('change', (e) => {
    state.approvalStatus = e.target.value;
    load();
  });
  container.querySelector('#btn-new-appraisal')?.addEventListener('click', openNewAppraisalModal);
  container.querySelector('#btn-new-bike-po')?.addEventListener('click', openNewBikePoModal);
  container.querySelector('#btn-new-parts-po')?.addEventListener('click', openNewPartsPoModal);

  function openNewAppraisalModal() {
    const isSales = user.role === 'SALES';
    openModal({
      title: 'เปิดใบประเมินและอนุมัติซื้อรถมือ 2 (เอกสารใบที่ 1)',
      subtitle: isSales
        ? 'ฝ่ายขายบันทึกข้อมูลรถตีเทิร์นเบื้องต้น เพื่อส่งต่อให้ฝ่ายตรวจสอบรถและฝ่ายจัดซื้อประเมินราคา'
        : 'ระบุรายละเอียดรถมือ 2 ข้อมูลผู้ขาย และราคาเสนอซื้อเข้า',
      size: 'lg',
      bodyHtml: `
        <form id="apr-form" class="space-y-4">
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
              <label class="form-label">ทะเบียนรถ / เลขไมล์ (กม.)</label>
              <div class="grid grid-cols-2 gap-1.5">
                <input name="licensePlate" class="input-field" placeholder="1กข 1234" />
                <input type="number" name="mileage" value="0" min="0" class="input-field tabular-nums" placeholder="ไมล์" />
              </div>
            </div>
          </div>

          <div class="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">ชื่อเจ้าของรถ / ผู้ขาย *</label>
              <input name="sellerName" required class="input-field" />
            </div>
            <div>
              <label class="form-label">เบอร์โทรผู้ขาย *</label>
              <input name="sellerPhone" required class="input-field" />
            </div>
            <div>
              <label class="form-label">เลขบัตรประชาชนผู้ขาย</label>
              <input name="sellerIdCard" class="input-field tabular-nums" />
            </div>
          </div>

          <div class="flex items-center gap-2">
            <input type="checkbox" id="apr-tradein" name="isTradeIn" ${isSales ? 'checked' : ''} class="rounded border-slate-300" />
            <label for="apr-tradein" class="text-sm font-medium text-slate-700">เป็นรถตีเทิร์น (Trade-In) เพื่อออกรถคันใหม่กับทางร้าน</label>
          </div>

          ${
            !isSales
              ? `
          <div class="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-4 gap-3 bg-blue-50/50 p-3 rounded-lg">
            <div>
              <label class="form-label">ราคาตลาดเทียบเคียง (บาท)</label>
              <input type="number" name="marketComparePrice" value="0" min="0" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">ราคาขออนุมัติซื้อเข้า (บาท)</label>
              <input type="number" name="requestedBuyPrice" value="0" min="0" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">เพดานรับซื้อสูงสุด (บาท)</label>
              <input type="number" name="maxBuyPrice" value="0" min="0" class="input-field tabular-nums" />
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
        <button type="submit" form="apr-form" class="btn-primary">บันทึกใบประเมิน (ใบที่ 1)</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#apr-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const payload = {
              docType: 'USED_APPRAISAL',
              isTradeIn: fd.get('isTradeIn') === 'on',
              sellerInfo: {
                name: fd.get('sellerName'),
                phone: fd.get('sellerPhone'),
                idCard: fd.get('sellerIdCard') || '',
              },
              vehicleInfo: {
                modelId: fd.get('modelId'),
                color: fd.get('color'),
                year: Number(fd.get('year')),
                vin: fd.get('vin') || '',
                engineNo: fd.get('engineNo') || '',
                licensePlate: fd.get('licensePlate') || '',
                mileage: Number(fd.get('mileage') || 0),
                expectedSellingPrice: Number(fd.get('expectedSellingPrice') || 0),
              },
              marketComparePrice: Number(fd.get('marketComparePrice') || 0),
              requestedBuyPrice: Number(fd.get('requestedBuyPrice') || 0),
              maxBuyPrice: Number(fd.get('maxBuyPrice') || 0),
              note: fd.get('note') || '',
            };
            const r = await api.post('/api/purchases', payload);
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

  function openNewBikePoModal() {
    const bikeDealers = suppliers.filter((s) => s.category === 'BIKE_DEALER');
    let lineItems = [{ bikeModelId: bikeModels[0]?._id || '', color: bikeModels[0]?.colors?.[0] || '', qty: 1, unitCost: Math.round((bikeModels[0]?.standardPrice || 60000) * 0.87) }];

    openModal({
      title: 'สร้างใบสั่งซื้อรถจักรยานยนต์ใหม่ (NEW_BIKE_PO)',
      size: 'lg',
      bodyHtml: `
        <form id="bike-po-form" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">คู่ค้า / ผู้จำหน่ายรถ *</label>
              <select name="supplierId" required class="input-field">
                ${(bikeDealers.length ? bikeDealers : suppliers)
                  .map((s) => `<option value="${s._id}">${escapeHtml(s.name)}</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" class="input-field" placeholder="เช่น สั่งรถล็อตเดือนนี้" />
            </div>
          </div>
          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <div class="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">รายการรถที่สั่งซื้อ</span>
              <button type="button" id="add-bike-row" class="btn-secondary btn-sm">+ เพิ่มรุ่นรถ</button>
            </div>
            <div id="bike-po-rows" class="p-3 space-y-2"></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="bike-po-form" class="btn-primary">ส่งใบสั่งซื้อขออนุมัติ</button>
      `,
      onMount(overlay, close) {
        const rowsEl = overlay.querySelector('#bike-po-rows');
        function renderRows() {
          rowsEl.innerHTML = lineItems
            .map(
              (item, idx) => `
            <div class="grid grid-cols-12 gap-2 items-end">
              <div class="col-span-5">
                <label class="text-[11px] text-slate-500">รุ่นรถ</label>
                <select data-idx="${idx}" data-field="bikeModelId" class="input-field">
                  ${bikeModels
                    .map(
                      (m) =>
                        `<option value="${m._id}" ${m._id === item.bikeModelId ? 'selected' : ''}>${escapeHtml(m.brand)} ${escapeHtml(m.modelName)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="col-span-2">
                <label class="text-[11px] text-slate-500">สี</label>
                <input data-idx="${idx}" data-field="color" value="${escapeHtml(item.color)}" class="input-field" />
              </div>
              <div class="col-span-2">
                <label class="text-[11px] text-slate-500">จำนวน (คัน)</label>
                <input type="number" min="1" data-idx="${idx}" data-field="qty" value="${item.qty}" class="input-field tabular-nums" />
              </div>
              <div class="col-span-2">
                <label class="text-[11px] text-slate-500">ราคาทุน/คัน</label>
                <input type="number" min="0" data-idx="${idx}" data-field="unitCost" value="${item.unitCost}" class="input-field tabular-nums" />
              </div>
              <div class="col-span-1 text-right">
                <button type="button" data-del="${idx}" class="p-2 text-rose-600 hover:bg-rose-50 rounded">&times;</button>
              </div>
            </div>
          `
            )
            .join('');
          rowsEl.querySelectorAll('[data-field]').forEach((inp) => {
            inp.onchange = () => {
              const i = Number(inp.dataset.idx);
              const f = inp.dataset.field;
              lineItems[i][f] = f === 'qty' || f === 'unitCost' ? Number(inp.value) : inp.value;
            };
          });
          rowsEl.querySelectorAll('[data-del]').forEach((btn) => {
            btn.onclick = () => {
              if (lineItems.length <= 1) return;
              lineItems.splice(Number(btn.dataset.del), 1);
              renderRows();
            };
          });
        }
        renderRows();

        overlay.querySelector('#add-bike-row').onclick = () => {
          lineItems.push({ bikeModelId: bikeModels[0]?._id || '', color: '', qty: 1, unitCost: 70000 });
          renderRows();
        };

        overlay.querySelector('#bike-po-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.post('/api/purchases', {
              docType: 'NEW_BIKE_PO',
              supplierId: fd.get('supplierId'),
              note: fd.get('note') || '',
              items: lineItems,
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
    let lineItems = [{ productId: products[0]?._id || '', qty: 5, unitCost: products[0]?.avgCost || 100 }];

    openModal({
      title: 'สร้างใบสั่งซื้ออะไหล่ / ชุดแต่ง / ผลิตภัณฑ์ดูแลรถ (PARTS_PO)',
      size: 'lg',
      bodyHtml: `
        <form id="parts-po-form" class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">คู่ค้าอะไหล่ / ชุดแต่ง *</label>
              <select name="supplierId" required class="input-field">
                ${(partsSuppliers.length ? partsSuppliers : suppliers)
                  .map((s) => `<option value="${s._id}">${escapeHtml(s.name)}</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" class="input-field" placeholder="เช่น เติมสต็อกรายเดือน" />
            </div>
          </div>
          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <div class="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">รายการสั่งซื้อ</span>
              <button type="button" id="add-part-row" class="btn-secondary btn-sm">+ เพิ่มสินค้า</button>
            </div>
            <div id="parts-po-rows" class="p-3 space-y-2"></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="parts-po-form" class="btn-primary">ส่งใบสั่งซื้อขออนุมัติ</button>
      `,
      onMount(overlay, close) {
        const rowsEl = overlay.querySelector('#parts-po-rows');
        function renderRows() {
          rowsEl.innerHTML = lineItems
            .map(
              (item, idx) => `
            <div class="grid grid-cols-12 gap-2 items-end">
              <div class="col-span-6">
                <label class="text-[11px] text-slate-500">สินค้า / อะไหล่</label>
                <select data-idx="${idx}" data-field="productId" class="input-field">
                  ${products
                    .map(
                      (p) =>
                        `<option value="${p._id}" ${p._id === item.productId ? 'selected' : ''}>${escapeHtml(p.sku)} - ${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="col-span-2">
                <label class="text-[11px] text-slate-500">จำนวน</label>
                <input type="number" min="1" data-idx="${idx}" data-field="qty" value="${item.qty}" class="input-field tabular-nums" />
              </div>
              <div class="col-span-3">
                <label class="text-[11px] text-slate-500">ต้นทุน/หน่วย (บาท)</label>
                <input type="number" min="0" step="0.01" data-idx="${idx}" data-field="unitCost" value="${item.unitCost}" class="input-field tabular-nums" />
              </div>
              <div class="col-span-1 text-right">
                <button type="button" data-del="${idx}" class="p-2 text-rose-600 hover:bg-rose-50 rounded">&times;</button>
              </div>
            </div>
          `
            )
            .join('');
          rowsEl.querySelectorAll('[data-field]').forEach((inp) => {
            inp.onchange = () => {
              const i = Number(inp.dataset.idx);
              const f = inp.dataset.field;
              lineItems[i][f] = f === 'qty' || f === 'unitCost' ? Number(inp.value) : inp.value;
              if (f === 'productId') {
                const found = products.find((p) => p._id === inp.value);
                if (found && found.avgCost) {
                  lineItems[i].unitCost = found.avgCost;
                  renderRows();
                }
              }
            };
          });
          rowsEl.querySelectorAll('[data-del]').forEach((btn) => {
            btn.onclick = () => {
              if (lineItems.length <= 1) return;
              lineItems.splice(Number(btn.dataset.del), 1);
              renderRows();
            };
          });
        }
        renderRows();

        overlay.querySelector('#add-part-row').onclick = () => {
          lineItems.push({ productId: products[0]?._id || '', qty: 5, unitCost: products[0]?.avgCost || 100 });
          renderRows();
        };

        overlay.querySelector('#parts-po-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.post('/api/purchases', {
              docType: 'PARTS_PO',
              supplierId: fd.get('supplierId'),
              note: fd.get('note') || '',
              items: lineItems,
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
              <div><span class="text-xs text-slate-500 block">ทะเบียน / ไมล์</span>${escapeHtml(d.vehicleInfo?.licensePlate || '-')} / ${fmtInt(d.vehicleInfo?.mileage)} กม.</div>
              <div><span class="text-xs text-slate-500 block">VIN</span><span class="tabular-nums">${escapeHtml(d.vehicleInfo?.vin || '-')}</span></div>
              <div><span class="text-xs text-slate-500 block">ผู้ขายเดิม</span>${escapeHtml(d.sellerInfo?.name || '-')} (${escapeHtml(d.sellerInfo?.phone || '-')})</div>
              <div><span class="text-xs text-slate-500 block">งบประเมินซ่อม</span><strong class="tabular-nums text-amber-700">฿${fmtMoney(d.estimatedReconCost)}</strong></div>
              ${
                canSeeCosts
                  ? `
                <div><span class="text-xs text-slate-500 block">ราคาตลาดเทียบ</span><span class="tabular-nums">฿${fmtMoney(d.marketComparePrice)}</span></div>
                <div><span class="text-xs text-slate-500 block">ราคาเสนอซื้อ</span><strong class="tabular-nums text-[#1D4ED8]">฿${fmtMoney(d.requestedBuyPrice)}</strong></div>
                <div><span class="text-xs text-slate-500 block">เพดานซื้อสูงสุด</span><span class="tabular-nums">฿${fmtMoney(d.maxBuyPrice)}</span></div>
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
        <button type="button" data-close-modal class="btn-primary">ปิด</button>
      `,
      onMount(overlay) {
        overlay.querySelector('#mdl-print-apr').onclick = () => openPrintWindow('APPRAISAL', d._id);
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
          <div><label class="form-label">ราคาตลาดเทียบเคียง (บาท)</label><input type="number" name="marketComparePrice" value="${d.marketComparePrice || 0}" required class="input-field tabular-nums" /></div>
          <div><label class="form-label">ราคาขออนุมัติซื้อเข้า (บาท) *</label><input type="number" name="requestedBuyPrice" value="${d.requestedBuyPrice || 0}" required min="1" class="input-field tabular-nums" /></div>
          <div><label class="form-label">เพดานรับซื้อสูงสุด (บาท)</label><input type="number" name="maxBuyPrice" value="${d.maxBuyPrice || 0}" class="input-field tabular-nums" /></div>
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
              marketComparePrice: Number(fd.get('marketComparePrice')),
              requestedBuyPrice: Number(fd.get('requestedBuyPrice')),
              maxBuyPrice: Number(fd.get('maxBuyPrice')),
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
          overlay.querySelector('#recv-used-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              const r = await api.post(`/api/purchases/${id}/receive`, Object.fromEntries(fd));
              toast(r.message);
              close();
              load();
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
