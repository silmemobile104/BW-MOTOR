import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  DOC_TYPE_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import { toast, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import { openCustomerFormModal } from '../utils/smartcard.js';

export async function renderPos(container) {
  const [prodRes, custRes] = await Promise.all([
    api.get('/api/products', { limit: 500 }),
    api.get('/api/customers', { limit: 200 }),
  ]);

  let products = prodRes.data || [];
  let customers = custRes.data || [];
  let selectedCustomerId = '';
  let cart = [];
  let filterCat = '';
  let stockFilter = products.some((p) => p.sellableQty > 0) ? 'IN_STOCK' : 'ALL';
  let search = '';

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <!-- Left: Product Catalog -->
      <div class="lg:col-span-7 space-y-3">
        <div class="card p-3.5 flex flex-wrap items-center gap-2">
          <input id="pos-search" type="search" value="${escapeHtml(search)}" placeholder="ค้นหา SKU / ชื่อชุดแต่ง / อะไหล่ / รุ่นรถ..." class="input-field flex-1 min-w-[180px]" />
          <select id="pos-cat" class="input-field w-40">
            <option value="">ทุกหมวดหมู่</option>
            <option value="ACCESSORY">ชุดแต่ง</option>
            <option value="PART">อะไหล่ทั่วไป</option>
            <option value="CARE">ผลิตภัณฑ์ดูแลรถ</option>
          </select>
          <div class="inline-flex rounded-lg bg-slate-100 border border-slate-200 p-0.5 text-xs font-semibold shrink-0">
            <button type="button" data-pos-stock="IN_STOCK" class="px-2.5 py-1.5 rounded-md transition">
              พร้อมขาย (<span id="pos-cnt-in" class="tabular-nums">0</span>)
            </button>
            <button type="button" data-pos-stock="ALL" class="px-2.5 py-1.5 rounded-md transition">
              ทั้งหมด (<span id="pos-cnt-all" class="tabular-nums">0</span>)
            </button>
          </div>
        </div>
        <div id="pos-catalog" class="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[68vh] overflow-y-auto pr-1"></div>
      </div>

      <!-- Right: Checkout Cart -->
      <div id="pos-cart-panel" class="lg:col-span-5 card overflow-hidden sticky top-20"></div>
    </div>
  `;

  const catalogBox = container.querySelector('#pos-catalog');
  const cartPanel = container.querySelector('#pos-cart-panel');

  function syncStockToggleUI() {
    const inStockCount = products.filter((p) => p.sellableQty > 0).length;
    const cntIn = container.querySelector('#pos-cnt-in');
    const cntAll = container.querySelector('#pos-cnt-all');
    if (cntIn) cntIn.textContent = fmtInt(inStockCount);
    if (cntAll) cntAll.textContent = fmtInt(products.length);

    container.querySelectorAll('[data-pos-stock]').forEach((btn) => {
      const active = btn.dataset.posStock === stockFilter;
      btn.className = active
        ? 'px-2.5 py-1.5 rounded-md transition bg-[#1D4ED8] text-white shadow-sm'
        : 'px-2.5 py-1.5 rounded-md transition text-slate-600 hover:text-slate-900';
    });
  }

  function renderCatalog() {
    syncStockToggleUI();

    const filtered = products.filter((p) => {
      if (stockFilter === 'IN_STOCK' && p.sellableQty <= 0) return false;
      if (filterCat && p.category !== filterCat) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.partNumber || '').toLowerCase().includes(q) ||
          (p.compatibleModels || []).some((m) => m.toLowerCase().includes(q))
        );
      }
      return true;
    });

    catalogBox.innerHTML = filtered.length
      ? filtered
          .map(
            (p) => `
          <button type="button" data-add-pos="${p._id}" ${p.sellableQty <= 0 ? 'disabled' : ''}
            class="card p-3.5 text-left hover:border-[#1D4ED8] hover:shadow-md transition disabled:opacity-45 disabled:cursor-not-allowed">
            <div class="flex items-start justify-between gap-2">
              <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">${DOC_TYPE_LABELS[p.category]}</span>
              <span class="text-xs font-semibold tabular-nums ${p.sellableQty <= p.reorderPoint ? 'text-rose-600' : 'text-emerald-700'}">คงเหลือ ${fmtInt(p.sellableQty)} ${escapeHtml(p.unit)}</span>
            </div>
            <div class="mt-2 font-semibold text-sm text-slate-900 line-clamp-2">${escapeHtml(p.name)}</div>
            <div class="mt-2 flex items-center justify-between">
              <span class="text-xs text-slate-400 tabular-nums">${escapeHtml(p.sku)}</span>
              <span class="font-display font-bold text-[#1D4ED8] tabular-nums">฿${fmtMoney(p.sellingPrice)}</span>
            </div>
          </button>
        `
          )
          .join('')
      : `<div class="col-span-2 card p-10 text-center text-slate-400">${stockFilter === 'IN_STOCK' ? 'ยังไม่มีสินค้าพร้อมขาย (สต็อก > 0) ในเงื่อนไขนี้ — กด "ทั้งหมด" เพื่อดูรายการแค็ตตาล็อกทั้งหมด' : 'ไม่พบสินค้าที่ค้นหา'}</div>`;

    catalogBox.querySelectorAll('[data-add-pos]').forEach((btn) => {
      btn.onclick = () => {
        const p = products.find((x) => x._id === btn.dataset.addPos);
        if (!p) return;
        const exist = cart.find((c) => c.productId === p._id);
        if (exist) {
          if (exist.qty >= p.sellableQty) {
            toast('จำนวนถึงยอดสต็อกคงเหลือแล้ว', 'warning');
            return;
          }
          exist.qty += 1;
        } else {
          cart.push({
            productId: p._id,
            name: p.name,
            unit: p.unit,
            unitPrice: p.sellingPrice,
            maxQty: p.sellableQty,
            qty: 1,
          });
        }
        renderCart();
      };
    });
  }

  function renderCart() {
    const total = cart.reduce((s, i) => s + i.qty * i.unitPrice, 0);

    cartPanel.innerHTML = `
      <div class="bg-[#0F172A] text-white px-5 py-3.5 flex items-center justify-between">
        <div class="flex items-center gap-2">
          <i data-lucide="shopping-cart" class="w-4 h-4"></i>
          <span class="font-display font-semibold text-sm">ตะกร้าขายหน้าร้าน (POS)</span>
        </div>
        <span class="text-xs bg-white/15 px-2 py-0.5 rounded-full tabular-nums">${cart.length} รายการ</span>
      </div>

      <div class="p-4 space-y-4">
        <div class="max-h-60 overflow-y-auto divide-y divide-slate-100">
          ${
            cart.length
              ? cart
                  .map(
                    (c, idx) => `
            <div class="py-2.5 flex items-center justify-between gap-2 text-sm">
              <div class="min-w-0 flex-1">
                <div class="font-semibold text-slate-800 truncate">${escapeHtml(c.name)}</div>
                <div class="text-xs text-slate-500 tabular-nums">฿${fmtMoney(c.unitPrice)} / ${escapeHtml(c.unit)}</div>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" data-dec="${idx}" class="w-6 h-6 rounded border border-slate-300 text-slate-700 hover:bg-slate-100">-</button>
                <span class="w-7 text-center font-semibold tabular-nums">${c.qty}</span>
                <button type="button" data-inc="${idx}" class="w-6 h-6 rounded border border-slate-300 text-slate-700 hover:bg-slate-100">+</button>
              </div>
              <div class="w-24 text-right font-semibold tabular-nums">฿${fmtMoney(c.qty * c.unitPrice)}</div>
            </div>
          `
                  )
                  .join('')
              : `<div class="py-10 text-center text-sm text-slate-400">คลิกเลือกสินค้าทางซ้ายเพื่อเพิ่มลงตะกร้า</div>`
          }
        </div>

        <form id="pos-checkout-form" class="space-y-3 border-t border-slate-200 pt-3">
          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="form-label !mb-0">ลูกค้า (หรือลูกค้าทั่วไปหน้าร้าน)</label>
              <button type="button" id="pos-quick-add-cust" class="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1">
                <i data-lucide="credit-card" class="w-3.5 h-3.5"></i> + อ่านบัตร / ลูกค้าใหม่
              </button>
            </div>
            <select name="customerId" id="pos-customer" class="input-field">
              <option value="">ลูกค้าทั่วไป (หน้าร้าน Walk-in)</option>
              ${customers
                .map((c) => `<option value="${c._id}" ${selectedCustomerId === c._id ? 'selected' : ''}>${escapeHtml(c.fullName)} (${escapeHtml(c.phone)})</option>`)
                .join('')}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="form-label">ช่องทางชำระเงิน</label>
              <select name="paymentMethod" class="input-field">
                <option value="CASH">เงินสด</option>
                <option value="QR">สแกน QR PromptPay</option>
                <option value="TRANSFER">โอนเงินธนาคาร</option>
                <option value="CARD">บัตรเครดิต/เดบิต</option>
              </select>
            </div>
            <div>
              <label class="form-label">โหมดภาษี VAT</label>
              <select name="vatMode" class="input-field">
                <option value="INCLUSIVE">รวม VAT 7% แล้ว</option>
                <option value="EXCLUSIVE">บวก VAT 7% เพิ่ม</option>
                <option value="NO_VAT">ไม่มี VAT</option>
              </select>
            </div>
          </div>

          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span class="font-semibold text-slate-700">ยอดรวมสุทธิ</span>
            <span class="font-display text-2xl font-bold text-[#1D4ED8] tabular-nums">฿${fmtMoney(total)}</span>
          </div>

          <div class="flex gap-2">
            <button type="button" id="pos-clear" class="btn-secondary">ล้างตะกร้า</button>
            <button type="submit" ${!cart.length ? 'disabled' : ''} class="btn-emerald flex-1 py-2.5">
              <i data-lucide="receipt" class="w-4 h-4"></i> ชำระเงิน &amp; ออกใบเสร็จ A4
            </button>
          </div>
        </form>
      </div>
    `;

    cartPanel.querySelector('#pos-customer')?.addEventListener('change', (e) => {
      selectedCustomerId = e.target.value;
    });

    cartPanel.querySelector('#pos-quick-add-cust')?.addEventListener('click', () => {
      const handlePick = (cust) => {
        if (!cust?._id) return;
        const idx = customers.findIndex((c) => c._id === cust._id);
        if (idx >= 0) customers[idx] = cust;
        else customers.unshift(cust);
        selectedCustomerId = cust._id;
        renderCart();
      };
      openCustomerFormModal({
        onSaved: handlePick,
        onSelectExisting: handlePick,
      });
    });

    cartPanel.querySelectorAll('[data-inc]').forEach((b) => {
      b.onclick = () => {
        const item = cart[Number(b.dataset.inc)];
        if (item.qty < item.maxQty) item.qty += 1;
        renderCart();
      };
    });
    cartPanel.querySelectorAll('[data-dec]').forEach((b) => {
      b.onclick = () => {
        const idx = Number(b.dataset.dec);
        cart[idx].qty -= 1;
        if (cart[idx].qty <= 0) cart.splice(idx, 1);
        renderCart();
      };
    });

    cartPanel.querySelector('#pos-clear').onclick = () => {
      cart = [];
      renderCart();
    };

    cartPanel.querySelector('#pos-checkout-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!cart.length) return;
      const fd = new FormData(e.target);
      try {
        const r = await api.post('/api/sales/pos', {
          customerId: fd.get('customerId') || undefined,
          paymentMethod: fd.get('paymentMethod'),
          vatMode: fd.get('vatMode'),
          items: cart.map((c) => ({ productId: c.productId, qty: c.qty, unitPrice: c.unitPrice })),
        });
        toast(r.message);
        openPrintWindow('TAX_INVOICE', r.data._id);
        cart = [];
        selectedCustomerId = '';
        const refreshed = await api.get('/api/products', { limit: 500 });
        products = refreshed.data || [];
        renderCatalog();
        renderCart();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    refreshIcons();
  }

  bindLiveSearch(
    container.querySelector('#pos-search'),
    (val) => {
      search = val;
      renderCatalog();
    },
    100
  );
  container.querySelector('#pos-cat').addEventListener('change', (e) => {
    filterCat = e.target.value;
    renderCatalog();
  });
  container.querySelectorAll('[data-pos-stock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stockFilter = btn.dataset.posStock;
      renderCatalog();
    });
  });

  renderCatalog();
  renderCart();
}
