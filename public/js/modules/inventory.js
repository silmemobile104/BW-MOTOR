import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
  BUCKET_LABELS,
  MOVEMENT_TYPE_LABELS,
} from '../utils/format.js';
import { toast, openModal, renderPagination, bindLiveSearch, refreshIcons } from '../utils/ui.js';

export async function renderInventory(container, { user, canSeeCosts }) {
  let activeTab = 'products'; // 'products' | 'movements'
  let state = { category: '', stockStatus: '', lowStock: false, search: '', page: 1 };
  const PAGE_LIMIT = 50;
  let reqSeq = 0;
  const canManageStock = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  const canEditProduct = ['MANAGEMENT', 'PURCHASING', 'INVENTORY'].includes(user.role);
  const canViewMovements = ['MANAGEMENT', 'INVENTORY', 'PURCHASING', 'ACCOUNTING'].includes(user.role);

  function renderShell() {
    if (activeTab === 'products') {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="inline-flex rounded-xl bg-white border border-slate-200 p-1">
              <button type="button" data-tab="products" class="px-4 py-2 rounded-lg text-sm font-semibold bg-[#1D4ED8] text-white">รายการคลังสินค้า (3 คลัง)</button>
              ${canViewMovements ? `<button type="button" data-tab="movements" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">ประวัติเคลื่อนไหวสต็อก</button>` : ''}
            </div>
            ${canEditProduct ? `<button id="btn-add-prod" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เพิ่มอะไหล่ / ชุดแต่งใหม่</button>` : ''}
          </div>

          <div class="card p-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <input id="inv-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหา SKU, Part No., ชื่อสินค้า, รุ่นรถที่รองรับ..." class="input-field w-72" />
              <select id="inv-cat" class="input-field w-48">
                <option value="">ทุกหมวดหมู่</option>
                <option value="PART" ${state.category === 'PART' ? 'selected' : ''}>อะไหล่ทั่วไป / แท้ศูนย์</option>
                <option value="ACCESSORY" ${state.category === 'ACCESSORY' ? 'selected' : ''}>ชุดแต่ง / อุปกรณ์ขับขี่</option>
                <option value="CARE" ${state.category === 'CARE' ? 'selected' : ''}>น้ำมันเครื่อง / ดูแลรถ</option>
              </select>
              <select id="inv-stock" class="input-field w-44">
                <option value="" ${state.stockStatus === '' ? 'selected' : ''}>สต็อก: ทั้งหมด</option>
                <option value="IN_STOCK" ${state.stockStatus === 'IN_STOCK' ? 'selected' : ''}>พร้อมขาย (มีสต็อก)</option>
                <option value="OUT_OF_STOCK" ${state.stockStatus === 'OUT_OF_STOCK' ? 'selected' : ''}>หมดสต็อก (0)</option>
              </select>
              <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-200 cursor-pointer">
                <input type="checkbox" id="inv-low" ${state.lowStock ? 'checked' : ''} class="rounded border-rose-300" />
                เฉพาะสต็อกใกล้หมด
              </label>
            </div>
            <div class="text-xs font-semibold text-slate-500">ทั้งหมด <span id="inv-total" class="text-slate-900 tabular-nums">0</span> รายการ</div>
          </div>

          <div id="inv-results" class="card overflow-hidden"></div>
        </div>
      `;

      bindLiveSearch(container.querySelector('#inv-search'), (val) => {
        state.search = val;
        state.page = 1;
        load();
      });
      container.querySelector('#inv-cat').addEventListener('change', (e) => {
        state.category = e.target.value;
        state.page = 1;
        load();
      });
      container.querySelector('#inv-stock').addEventListener('change', (e) => {
        state.stockStatus = e.target.value;
        state.page = 1;
        load();
      });
      container.querySelector('#inv-low').addEventListener('change', (e) => {
        state.lowStock = e.target.checked;
        state.page = 1;
        load();
      });
      container.querySelector('#btn-add-prod')?.addEventListener('click', () => openProductModal(null));
    } else {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            <button type="button" data-tab="products" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">รายการคลังสินค้า (3 คลัง)</button>
            <button type="button" data-tab="movements" class="px-4 py-2 rounded-lg text-sm font-semibold bg-[#1D4ED8] text-white">ประวัติเคลื่อนไหวสต็อก</button>
          </div>
          <div id="inv-results" class="card overflow-hidden"></div>
        </div>
      `;
    }

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.tab;
        renderShell();
        load();
      };
    });
    refreshIcons();
  }

  async function load() {
    const seq = ++reqSeq;
    const resultsBox = container.querySelector('#inv-results');
    if (!resultsBox) return;

    if (activeTab === 'products') {
      const res = await api.get('/api/products', {
        category: state.category,
        stockStatus: state.stockStatus,
        search: state.search,
        lowStock: state.lowStock ? 'true' : '',
        page: state.page,
        limit: PAGE_LIMIT,
      });
      if (seq !== reqSeq || activeTab !== 'products') return;
      const rows = res.data || [];
      const total = res.total ?? rows.length;

      const totalEl = container.querySelector('#inv-total');
      if (totalEl) totalEl.textContent = fmtInt(total);

      resultsBox.innerHTML = `
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>SKU / ชื่อสินค้า</th>
                <th>หมวด</th>
                <th class="text-right">พร้อมขาย</th>
                <th class="text-right">คลังเคลม</th>
                <th class="text-right">ชำรุด</th>
                <th class="text-right">จุดสั่งซื้อ</th>
                ${canSeeCosts ? '<th class="text-right">ต้นทุนเฉลี่ย</th>' : ''}
                <th class="text-right">ราคาขาย</th>
                <th class="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length
                  ? rows
                      .map((p) => {
                        const isLow = p.sellableQty <= p.reorderPoint;
                        return `
                <tr>
                  <td>
                    <div class="font-semibold text-slate-900">${escapeHtml(p.name)}</div>
                    <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(p.sku)} ${p.partNumber ? '• P/N: ' + escapeHtml(p.partNumber) : ''}</div>
                    ${(p.compatibleModels || []).length ? `<div class="text-[11px] text-slate-400 truncate max-w-md">รองรับ: ${escapeHtml(p.compatibleModels.join(', '))}</div>` : ''}
                  </td>
                  <td class="text-xs font-medium">${escapeHtml(DOC_TYPE_LABELS[p.category] || p.category)}</td>
                  <td class="text-right tabular-nums font-bold ${isLow ? 'text-rose-700' : 'text-emerald-700'}">${fmtInt(p.sellableQty)} <span class="text-xs font-normal text-slate-400">${escapeHtml(p.unit)}</span></td>
                  <td class="text-right tabular-nums text-amber-700">${fmtInt(p.claimQty)}</td>
                  <td class="text-right tabular-nums text-rose-600">${fmtInt(p.damagedQty)}</td>
                  <td class="text-right tabular-nums text-slate-500">${fmtInt(p.reorderPoint)}</td>
                  ${canSeeCosts ? `<td class="text-right tabular-nums text-slate-600">฿${fmtMoney(p.avgCost)}</td>` : ''}
                  <td class="text-right tabular-nums font-semibold">฿${fmtMoney(p.sellingPrice)}</td>
                  <td class="text-right whitespace-nowrap space-x-1">
                    ${canManageStock ? `<button type="button" data-move="${p._id}" class="btn-secondary btn-sm">โอนคลัง</button>` : ''}
                    ${canManageStock ? `<button type="button" data-adjust="${p._id}" class="btn-secondary btn-sm">ตรวจนับ/ปรับยอด</button>` : ''}
                    ${canEditProduct ? `<button type="button" data-edit="${p._id}" class="btn-secondary btn-sm">แก้ไข</button>` : ''}
                  </td>
                </tr>
              `;
                      })
                      .join('')
                  : `<tr><td colspan="${canSeeCosts ? 9 : 8}" class="text-center py-10 text-slate-400">ไม่พบสินค้าในคลัง</td></tr>`
              }
            </tbody>
          </table>
        </div>
        ${renderPagination({ page: state.page, limit: PAGE_LIMIT, total })}
      `;

      resultsBox.querySelectorAll('[data-page]').forEach((b) => {
        b.onclick = () => {
          state.page = Number(b.dataset.page);
          load();
        };
      });
      resultsBox.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => openProductModal(rows.find((x) => x._id === b.dataset.edit));
      });
      resultsBox.querySelectorAll('[data-move]').forEach((b) => {
        b.onclick = () => openMoveBucketModal(rows.find((x) => x._id === b.dataset.move));
      });
      resultsBox.querySelectorAll('[data-adjust]').forEach((b) => {
        b.onclick = () => openAuditAdjustModal(rows.find((x) => x._id === b.dataset.adjust));
      });
    } else {
      const res = await api.get('/api/products/movements', { limit: 100 });
      if (seq !== reqSeq || activeTab !== 'movements') return;
      const rows = res.data || [];

      resultsBox.innerHTML = `
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>วันที่/เวลา</th>
                <th>ประเภท</th>
                <th>สินค้า (SKU)</th>
                <th>คลัง</th>
                <th class="text-right">จำนวนเปลี่ยนแปลง</th>
                <th>อ้างอิงเอกสาร</th>
                <th>สถานะอนุมัติ</th>
                <th>ผู้ทำรายการ / หมายเหตุ</th>
              </tr>
            </thead>
            <tbody>
              ${
                rows.length
                  ? rows
                      .map(
                        (m) => `
                <tr>
                  <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDate(m.createdAt, true)}</td>
                  <td class="text-xs font-semibold">${escapeHtml(MOVEMENT_TYPE_LABELS[m.type] || m.type)}</td>
                  <td><strong>${escapeHtml(m.productId?.name || '-')}</strong> <span class="text-xs text-slate-500">(${escapeHtml(m.productId?.sku || '-')})</span></td>
                  <td class="text-xs">${escapeHtml(BUCKET_LABELS[m.bucket] || m.bucket)}${m.targetBucket ? ' &rarr; ' + escapeHtml(BUCKET_LABELS[m.targetBucket] || m.targetBucket) : ''}</td>
                  <td class="text-right tabular-nums font-bold ${m.qtyChange > 0 ? 'text-emerald-700' : 'text-rose-700'}">${m.qtyChange > 0 ? '+' : ''}${fmtInt(m.qtyChange)}</td>
                  <td class="text-xs tabular-nums">${escapeHtml(m.refDocNo || m.docNo || '-')}</td>
                  <td>${statusBadge(m.approvalStatus)}</td>
                  <td class="text-xs text-slate-600"><strong>${escapeHtml(m.performedBy?.fullName || '-')}</strong> • ${escapeHtml(m.note || '')}</td>
                </tr>
              `
                      )
                      .join('')
                  : `<tr><td colspan="8" class="text-center py-10 text-slate-400">ยังไม่มีประวัติเคลื่อนไหวสต็อก</td></tr>`
              }
            </tbody>
          </table>
        </div>
      `;
    }

    refreshIcons();
  }

  function openProductModal(prod) {
    const isEdit = Boolean(prod);
    openModal({
      title: isEdit ? `แก้ไขข้อมูลสินค้า — ${prod.sku}` : 'เพิ่มรายการอะไหล่ / ชุดแต่ง / ผลิตภัณฑ์ดูแลรถ',
      size: 'md',
      bodyHtml: `
        <form id="prod-form" class="space-y-3">
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">รหัสสินค้า (SKU) *</label><input name="sku" required ${isEdit ? 'disabled' : ''} value="${escapeHtml(prod?.sku || '')}" class="input-field uppercase tabular-nums" /></div>
            <div><label class="form-label">Part Number</label><input name="partNumber" value="${escapeHtml(prod?.partNumber || '')}" class="input-field" /></div>
            <div class="col-span-2"><label class="form-label">ชื่อสินค้า / อะไหล่ *</label><input name="name" required value="${escapeHtml(prod?.name || '')}" class="input-field" /></div>
            <div>
              <label class="form-label">หมวดหมู่ *</label>
              <select name="category" required class="input-field">
                <option value="ACCESSORY" ${prod?.category === 'ACCESSORY' ? 'selected' : ''}>ชุดแต่ง (ACCESSORY)</option>
                <option value="PART" ${prod?.category === 'PART' ? 'selected' : ''}>อะไหล่ทั่วไป (PART)</option>
                <option value="CARE" ${prod?.category === 'CARE' ? 'selected' : ''}>ผลิตภัณฑ์ดูแลรถ (CARE)</option>
              </select>
            </div>
            <div><label class="form-label">หน่วยนับ</label><input name="unit" value="${escapeHtml(prod?.unit || 'ชิ้น')}" class="input-field" /></div>
            <div><label class="form-label">ราคาขายปลีก (บาท) *</label><input type="number" name="sellingPrice" required min="0" value="${prod?.sellingPrice || 0}" class="input-field tabular-nums" /></div>
            <div><label class="form-label">จุดสั่งซื้อแจ้งเตือน (Reorder Point)</label><input type="number" name="reorderPoint" min="0" value="${prod?.reorderPoint ?? 5}" class="input-field tabular-nums" /></div>
            ${canSeeCosts ? `<div><label class="form-label">ต้นทุนเฉลี่ย (บาท)</label><input type="number" name="avgCost" min="0" step="0.01" value="${prod?.avgCost || 0}" class="input-field tabular-nums" /></div>` : ''}
            <div class="${canSeeCosts ? '' : 'col-span-2'}"><label class="form-label">รุ่นรถที่รองรับ (คั่นด้วยลูกน้ำ)</label><input name="compatibleModels" value="${escapeHtml((prod?.compatibleModels || []).join(', '))}" class="input-field" placeholder="PCX 160, ADV 160" /></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="prod-form" class="btn-primary">บันทึกข้อมูล</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#prod-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = Object.fromEntries(fd);
          body.sellingPrice = Number(body.sellingPrice);
          body.reorderPoint = Number(body.reorderPoint);
          if (body.avgCost !== undefined) body.avgCost = Number(body.avgCost);
          try {
            const r = isEdit
              ? await api.put(`/api/products/${prod._id}`, body)
              : await api.post('/api/products', body);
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

  function openMoveBucketModal(prod) {
    openModal({
      title: `โอนย้ายคลังสินค้า — ${prod.sku}`,
      subtitle: `${prod.name} (พร้อมขาย: ${prod.sellableQty} | เคลม: ${prod.claimQty} | ชำรุด: ${prod.damagedQty})`,
      size: 'sm',
      bodyHtml: `
        <form id="move-bkt-form" class="space-y-3">
          <div>
            <label class="form-label">จากคลังต้นทาง</label>
            <select name="fromBucket" class="input-field">
              <option value="SELLABLE">คลังพร้อมขาย (${prod.sellableQty})</option>
              <option value="CLAIM">คลังเคลม (${prod.claimQty})</option>
              <option value="DAMAGED">คลังชำรุด (${prod.damagedQty})</option>
            </select>
          </div>
          <div>
            <label class="form-label">ไปยังคลังปลายทาง</label>
            <select name="toBucket" class="input-field">
              <option value="CLAIM">คลังเคลม</option>
              <option value="DAMAGED">คลังชำรุด</option>
              <option value="SELLABLE">คลังพร้อมขาย</option>
            </select>
          </div>
          <div><label class="form-label">จำนวนที่ย้าย</label><input type="number" name="qty" min="1" value="1" required class="input-field tabular-nums" /></div>
          <div><label class="form-label">หมายเหตุ</label><input name="note" required class="input-field" placeholder="เช่น อะไหล่ชำรุดรอเคลมศูนย์" /></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="move-bkt-form" class="btn-primary">ยืนยันโอนย้ายคลัง</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#move-bkt-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.post(`/api/products/${prod._id}/move-bucket`, {
              fromBucket: fd.get('fromBucket'),
              toBucket: fd.get('toBucket'),
              qty: Number(fd.get('qty')),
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

  function openAuditAdjustModal(prod) {
    openModal({
      title: `ตรวจนับและขอปรับยอดสต็อก — ${prod.sku}`,
      subtitle: user.role === 'MANAGEMENT'
        ? 'ฝ่ายบริหารสามารถอนุมัติปรับยอดได้ทันที'
        : 'คำขอปรับยอดจะถูกส่งไปยังศูนย์อนุมัติฝ่ายบริหารก่อนเปลี่ยนแปลงยอดสต็อกจริง',
      size: 'sm',
      bodyHtml: `
        <form id="adj-form" class="space-y-3">
          <div>
            <label class="form-label">คลังที่ต้องการปรับยอด</label>
            <select name="bucket" class="input-field">
              <option value="SELLABLE">คลังพร้อมขาย (ปัจจุบัน ${prod.sellableQty})</option>
              <option value="CLAIM">คลังเคลม (ปัจจุบัน ${prod.claimQty})</option>
              <option value="DAMAGED">คลังชำรุด (ปัจจุบัน ${prod.damagedQty})</option>
            </select>
          </div>
          <div>
            <label class="form-label">จำนวนที่ปรับเพิ่ม (+) หรือปรับลด (-) *</label>
            <input type="number" name="qtyChange" required placeholder="เช่น -2 หรือ +5" class="input-field tabular-nums" />
          </div>
          <div>
            <label class="form-label">เหตุผลการตรวจนับ / ปรับยอด *</label>
            <textarea name="note" rows="3" required class="input-field" placeholder="ระบุผลการตรวจนับจริงและสาเหตุ"></textarea>
          </div>
          ${
            user.role === 'MANAGEMENT'
              ? `<label class="flex items-center gap-2 text-xs font-semibold text-emerald-700"><input type="checkbox" name="autoApprove" checked /> อนุมัติและปรับยอดทันที</label>`
              : ''
          }
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="adj-form" class="btn-primary">ส่งคำขอปรับยอดสต็อก</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#adj-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.post(`/api/products/${prod._id}/audit-adjust`, {
              bucket: fd.get('bucket'),
              qtyChange: Number(fd.get('qtyChange')),
              note: fd.get('note'),
              autoApprove: fd.get('autoApprove') === 'on',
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

  renderShell();
  await load();
}
