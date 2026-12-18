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
import { renderEmptyState } from '../components/uiKit.js';
import { renderStatusPills, renderActionMenu, onActionMenu } from '../components/tableKit.js';

export async function renderInventory(container, { user, canSeeCosts, routeParams = {} }) {
  let activeTab = 'products'; // 'products' | 'movements'
  let state = { category: '', stockStatus: '', lowStock: false, search: routeParams.search || '', page: 1 };
  let latestRows = [];
  const PAGE_LIMIT = 50;
  let reqSeq = 0;
  const canManageStock = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  const canEditProduct = ['MANAGEMENT', 'PURCHASING', 'INVENTORY'].includes(user.role);
  const canViewMovements = ['MANAGEMENT', 'INVENTORY', 'PURCHASING', 'ACCOUNTING'].includes(user.role);

  const CAT_PILLS = [
    { value: '', label: 'ทั้งหมด' },
    { value: 'PART', label: 'อะไหล่ทั่วไป' },
    { value: 'ACCESSORY', label: 'ชุดแต่ง' },
    { value: 'CARE', label: 'น้ำมัน / ดูแลรถ' },
  ];

  onActionMenu(container, (ds) => {
    if (ds.moveProd) openMoveBucketModal(latestRows.find((x) => x._id === ds.moveProd));
    if (ds.adjustProd) openAuditAdjustModal(latestRows.find((x) => x._id === ds.adjustProd));
    if (ds.editProd) openProductModal(latestRows.find((x) => x._id === ds.editProd));
  });

  function renderShell() {
    if (activeTab === 'products') {
      container.innerHTML = `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="inline-flex rounded-xl bg-white border border-slate-200 p-1">
              <button type="button" data-tab="products" class="px-4 py-1.5 rounded-lg text-sm font-semibold bg-[#0F172A] text-white">รายการคลังสินค้า (3 คลัง)</button>
              ${canViewMovements ? `<button type="button" data-tab="movements" class="px-4 py-1.5 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">ประวัติเคลื่อนไหวสต็อก</button>` : ''}
            </div>
            ${canEditProduct ? `<button id="btn-add-prod" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เพิ่มอะไหล่ / ชุดแต่ง</button>` : ''}
          </div>

          <div class="card p-4 space-y-3">
            <div id="inv-cat-pills">${renderStatusPills(CAT_PILLS, state.category, 'data-inv-cat')}</div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <input id="inv-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหา SKU, Part No., ชื่อสินค้า, รุ่นรถ..." class="input-field w-72" />
                <select id="inv-stock" class="input-field w-44">
                  <option value="" ${state.stockStatus === '' ? 'selected' : ''}>สต็อก: ทั้งหมด</option>
                  <option value="IN_STOCK" ${state.stockStatus === 'IN_STOCK' ? 'selected' : ''}>พร้อมขาย (มีสต็อก)</option>
                  <option value="OUT_OF_STOCK" ${state.stockStatus === 'OUT_OF_STOCK' ? 'selected' : ''}>หมดสต็อก (0)</option>
                </select>
                <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-200 cursor-pointer">
                  <input type="checkbox" id="inv-low" ${state.lowStock ? 'checked' : ''} class="rounded border-rose-300" />
                  ใกล้หมดสต็อก
                </label>
                <button type="button" id="inv-reset" class="btn-ghost btn-sm text-xs ${state.search || state.category || state.stockStatus || state.lowStock ? '' : 'hidden'}">ล้างตัวกรอง</button>
              </div>
              <div class="text-xs font-semibold text-slate-500">ทั้งหมด <span id="inv-total" class="text-slate-900 tabular-nums">0</span> รายการ</div>
            </div>
          </div>

          <div id="inv-results" class="card overflow-hidden"></div>
        </div>
      `;

      bindLiveSearch(container.querySelector('#inv-search'), (val) => {
        state.search = val;
        state.page = 1;
        load();
      });
      container.querySelectorAll('[data-inv-cat]').forEach((b) => {
        b.onclick = () => {
          state.category = b.dataset.invCat;
          state.page = 1;
          renderShell();
          load();
        };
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
      container.querySelector('#inv-reset')?.addEventListener('click', () => {
        state = { category: '', stockStatus: '', lowStock: false, search: '', page: 1 };
        renderShell();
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
      latestRows = rows;
      const total = res.total ?? rows.length;

      const totalEl = container.querySelector('#inv-total');
      if (totalEl) totalEl.textContent = fmtInt(total);
      container.querySelector('#inv-reset')?.classList.toggle('hidden', !(state.search || state.category || state.stockStatus || state.lowStock));

      resultsBox.innerHTML = rows.length
        ? `
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>สินค้า / SKU</th>
                <th>หมวด</th>
                <th class="text-right">คงเหลือ (3 คลัง)</th>
                ${canSeeCosts ? '<th class="text-right">ต้นทุนเฉลี่ย</th>' : ''}
                <th class="text-right">ราคาขาย</th>
                <th class="text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((p) => {
                  const isLow = p.sellableQty <= p.reorderPoint;
                  const menuItems = [];
                  if (canManageStock) {
                    menuItems.push({ label: 'โอนย้ายคลัง (3 คลัง)', icon: 'arrow-left-right', attrs: `data-move-prod="${p._id}"` });
                    menuItems.push({ label: 'ตรวจนับ / ขอปรับยอด', icon: 'sliders-horizontal', attrs: `data-adjust-prod="${p._id}"` });
                  }
                  if (canEditProduct) {
                    menuItems.push({ label: 'แก้ไขข้อมูลสินค้า', icon: 'edit-3', attrs: `data-edit-prod="${p._id}"` });
                  }
                  return `
                <tr>
                  <td>
                    <div class="font-semibold text-slate-900">${escapeHtml(p.name)}</div>
                    <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(p.sku)} ${p.partNumber ? '• P/N: ' + escapeHtml(p.partNumber) : ''}</div>
                    ${(p.compatibleModels || []).length ? `<div class="text-[11px] text-slate-400 truncate max-w-md">รองรับ: ${escapeHtml(p.compatibleModels.join(', '))}</div>` : ''}
                  </td>
                  <td class="text-xs font-medium text-slate-600">${escapeHtml(DOC_TYPE_LABELS[p.category] || p.category)}</td>
                  <td class="text-right">
                    <div class="tabular-nums font-bold ${isLow ? 'text-rose-700' : 'text-emerald-700'}">
                      ${fmtInt(p.sellableQty)} <span class="text-xs font-normal text-slate-400">${escapeHtml(p.unit)}</span>
                      ${isLow ? '<span class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">ใกล้หมด</span>' : ''}
                    </div>
                    <div class="text-[11px] text-slate-400 tabular-nums">
                      เคลม ${fmtInt(p.claimQty)} • ชำรุด ${fmtInt(p.damagedQty)} • เตือน ≤${fmtInt(p.reorderPoint)}
                    </div>
                  </td>
                  ${canSeeCosts ? `<td class="text-right tabular-nums text-slate-600">฿${fmtMoney(p.avgCost)}</td>` : ''}
                  <td class="text-right tabular-nums font-semibold text-slate-900">฿${fmtMoney(p.sellingPrice)}</td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      ${canManageStock ? `<button type="button" data-move="${p._id}" class="btn-secondary btn-sm">โอนคลัง</button>` : canEditProduct ? `<button type="button" data-edit="${p._id}" class="btn-secondary btn-sm">แก้ไข</button>` : ''}
                      ${menuItems.length > 1 ? renderActionMenu(menuItems) : ''}
                    </div>
                  </td>
                </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
        ${renderPagination({ page: state.page, limit: PAGE_LIMIT, total })}
      `
        : renderEmptyState({
            icon: 'boxes',
            title: 'ไม่พบสินค้าในคลัง',
            subtitle: 'ลองปรับคำค้นหาหรือล้างตัวกรองเพื่อดูสินค้าทั้งหมด',
            actionHtml: `<button type="button" data-inv-clear class="btn-secondary btn-sm">ล้างตัวกรอง</button>`,
          });

      resultsBox.querySelector('[data-inv-clear]')?.addEventListener('click', () => {
        state = { category: '', stockStatus: '', lowStock: false, search: '', page: 1 };
        renderShell();
        load();
      });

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
