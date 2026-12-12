import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  statusLabel,
  DOC_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  openBlankTransferPrintModal,
  confirmDialog,
  bindLiveSearch,
  renderInStockProductPicker,
  bindInStockProductPickers,
  refreshIcons,
} from '../utils/ui.js';
import { openCustomerFormModal } from '../utils/smartcard.js';

export async function renderSales(container, { user, allowedMenus = [], canSeeCosts }) {
  let state = { search: '', saleType: '', financeStatus: '', settlementStatus: '' };
  const canCreate = ['MANAGEMENT', 'SALES'].includes(user.role) || (allowedMenus.includes('sales') && user.role !== 'ACCOUNTING');
  const canVerifyAcc = ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('accounting');

  const [customersRes, financeRes, tradeInRes] = await Promise.all([
    api.get('/api/customers', { limit: 200 }),
    api.get('/api/finance-companies'),
    api.get('/api/purchases', { docType: 'USED_APPRAISAL', limit: 50 }),
  ]);

  let customers = customersRes.data || [];
  const financeCompanies = financeRes.data || [];
  const tradeInAppraisals = (tradeInRes.data || []).filter((a) => a.isTradeIn || a.approvalStatus === 'APPROVED');
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <input id="sal-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาเลขที่ใบขาย, ลูกค้า, VIN..." class="input-field w-64" />
          <select id="sal-type" class="input-field w-36">
            <option value="">เงินสด &amp; ผ่อน</option>
            <option value="CASH">เงินสด</option>
            <option value="FINANCE">ผ่อนไฟแนนซ์</option>
          </select>
          <select id="sal-fin" class="input-field w-40">
            <option value="">ทุกสถานะไฟแนนซ์</option>
            <option value="SUBMITTED">ยื่นไฟแนนซ์แล้ว</option>
            <option value="APPROVED">อนุมัติแล้ว</option>
            <option value="REJECTED">ไม่อนุมัติ</option>
          </select>
          <select id="sal-stl" class="input-field w-44">
            <option value="">ทุกสถานะบัญชี (ใบที่ 3)</option>
            <option value="PENDING">รอบัญชียืนยันรับเงิน</option>
            <option value="PAYMENT_VERIFIED">ยืนยันรับเงินครบแล้ว</option>
          </select>
        </div>
        ${canCreate ? `<button id="btn-new-deal" class="btn-primary"><i data-lucide="plus" class="w-4 h-4"></i> เปิดใบจอง / คำนวณผ่อนไฟแนนซ์</button>` : ''}
      </div>

      <div id="sal-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#sal-results');

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/sales', state);
    if (seq !== reqSeq) return;
    const rows = res.data || [];

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่ใบที่ 3</th>
              <th>ลูกค้า / รุ่นรถ</th>
              <th>ประเภท / ไฟแนนซ์</th>
              <th class="text-right">ชุดแต่งพ่วง</th>
              <th class="text-right">ยอดจัด / ค่างวด</th>
              <th>สถานะไฟแนนซ์</th>
              <th>บัญชี (ใบที่ 3)</th>
              ${canSeeCosts ? '<th class="text-right">กำไรสุทธิ</th>' : ''}
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((d) => {
                      const accSum = (d.bundledAccessories || []).reduce(
                        (s, a) => s + a.qty * a.unitPrice,
                        0
                      );
                      return `
              <tr>
                <td>
                  <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(d.docNo)}</div>
                  <div class="text-[11px] text-slate-500">${fmtDate(d.createdAt)}</div>
                </td>
                <td>
                  <div class="font-semibold text-slate-900">${escapeHtml(d.customerId?.fullName)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(d.vehicleId?.brand)} ${escapeHtml(d.vehicleId?.modelSnapshot?.modelName)} (${escapeHtml(d.vehicleId?.color)}) ${d.discountAmount > 0 ? `<span class="text-rose-600">• ลด ฿${fmtMoney(d.discountAmount)} (${escapeHtml(statusLabel(d.discountApprovalStatus))})</span>` : ''}</div>
                </td>
                <td class="text-xs">
                  <div class="font-semibold">${DOC_TYPE_LABELS[d.saleType]}</div>
                  <div class="text-slate-500">${escapeHtml(d.financeInfo?.financeCompanyId?.name || '-')}</div>
                </td>
                <td class="text-right tabular-nums text-xs">
                  ${accSum > 0 ? `<strong class="text-[#1D4ED8]">+฿${fmtMoney(accSum)}</strong><div class="text-slate-400">${d.bundledAccessories.length} รายการ</div>` : '-'}
                </td>
                <td class="text-right tabular-nums text-xs">
                  ${
                    d.saleType === 'FINANCE'
                      ? `<div class="font-semibold">จัด ฿${fmtMoney(d.financeInfo?.financeAmount)}</div><div class="text-slate-500">฿${fmtInt(d.financeInfo?.monthlyPayment)} x ${d.financeInfo?.termMonths} งวด</div>`
                      : `<div class="font-semibold">฿${fmtMoney(d.vehiclePrice + accSum - d.discountAmount)}</div><div class="text-slate-400">ชำระสด</div>`
                  }
                </td>
                <td>${d.saleType === 'CASH' ? '<span class="text-xs text-slate-400">เงินสด</span>' : statusBadge(d.financeInfo?.financeStatus)}</td>
                <td>${statusBadge(d.settlementStatus)}</td>
                ${
                  canSeeCosts
                    ? `<td class="text-right tabular-nums font-bold ${(d.costingSnapshot?.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(d.costingSnapshot?.netProfit)}</td>`
                    : ''
                }
                <td class="text-right whitespace-nowrap space-x-1">
                  <button type="button" data-open-deal="${d._id}" class="btn-primary btn-sm">จัดการดีล</button>
                  <button type="button" data-print-deal="${d._id}" class="btn-secondary btn-sm" title="พิมพ์ใบที่ 3 (A4)"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                </td>
              </tr>
            `;
                    })
                    .join('')
                : `<tr><td colspan="${canSeeCosts ? 9 : 8}" class="text-center py-10 text-slate-400">ไม่พบรายการขาย</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;

    resultsBox.querySelectorAll('[data-open-deal]').forEach((b) => {
      b.onclick = () => openDealDetailModal(b.dataset.openDeal);
    });
    resultsBox.querySelectorAll('[data-print-deal]').forEach((b) => {
      b.onclick = () => openPrintWindow('SETTLEMENT', b.dataset.printDeal);
    });
    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#sal-search'), (val) => {
    state.search = val;
    load();
  });
  container.querySelector('#sal-type').addEventListener('change', (e) => {
    state.saleType = e.target.value;
    load();
  });
  container.querySelector('#sal-fin').addEventListener('change', (e) => {
    state.financeStatus = e.target.value;
    load();
  });
  container.querySelector('#sal-stl').addEventListener('change', (e) => {
    state.settlementStatus = e.target.value;
    load();
  });
  container.querySelector('#btn-new-deal')?.addEventListener('click', openNewDealModal);

  async function openNewDealModal() {
    const [readyVehRes, freshCustRes] = await Promise.all([
      api.get('/api/vehicles', { status: 'READY_FOR_SALE', limit: 100 }),
      api.get('/api/customers', { limit: 200 }),
    ]);
    customers = freshCustRes.data || [];
    const readyVehicles = readyVehRes.data || [];
    if (!readyVehicles.length) {
      toast('ขณะนี้ไม่มีรถสถานะ "พร้อมขาย (READY_FOR_SALE)" ที่ผ่าน QC แล้ว', 'warning');
      return;
    }

    let selectedBundle = [];

    const { overlay, close } = openModal({
      title: 'เปิดใบจอง / คำนวณตารางผ่อนไฟแนนซ์ (รองรับบวกชุดแต่งพ่วงยอดจัด)',
      subtitle: 'แสดงเฉพาะรถที่ผ่าน QC (ใบที่ 2) และพร้อมขายเท่านั้น',
      size: 'xl',
      bodyHtml: `
        <form id="new-deal-form" class="space-y-4 text-sm">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="form-label">เลือกรถพร้อมขาย (ผ่าน QC แล้ว) *</label>
              <select name="vehicleId" id="nd-vehicle" required class="input-field">
                ${readyVehicles
                  .map(
                    (v) =>
                      `<option value="${v._id}" data-price="${v.sellingPrice}" data-cond="${v.condition}">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName)} (${escapeHtml(v.color)}) [${DOC_TYPE_LABELS[v.condition]}] — ฿${fmtInt(v.sellingPrice)} (${escapeHtml(v.vin)})</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="form-label !mb-0">ลูกค้า *</label>
                <button type="button" id="nd-quick-add-cust" class="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1">
                  <i data-lucide="credit-card" class="w-3.5 h-3.5"></i> + เพิ่มลูกค้า / อ่านบัตร
                </button>
              </div>
              <select name="customerId" id="nd-customer" required class="input-field">
                ${
                  customers.length
                    ? customers
                        .map((c) => `<option value="${c._id}">${escapeHtml(c.fullName)} (${escapeHtml(c.phone)})</option>`)
                        .join('')
                    : `<option value="">-- ยังไม่มีลูกค้า กรุณากด "+ เพิ่มลูกค้า / อ่านบัตร" --</option>`
                }
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label class="form-label">ประเภทการขาย *</label>
              <select name="saleType" id="nd-saletype" class="input-field">
                <option value="FINANCE">ผ่อนผ่านไฟแนนซ์ภายนอก</option>
                <option value="CASH">ซื้อเงินสด</option>
              </select>
            </div>
            <div>
              <label class="form-label">ราคาขายรถ (บาท) *</label>
              <input type="number" name="vehiclePrice" id="nd-price" value="${readyVehicles[0]?.sellingPrice || 0}" required class="input-field tabular-nums font-semibold" />
            </div>
            <div>
              <label class="form-label">ส่วนลดพิเศษ (บาท)</label>
              <input type="number" name="discountAmount" id="nd-discount" value="0" min="0" class="input-field tabular-nums" />
              <div class="text-[11px] text-amber-700 mt-0.5">ส่วนลด &gt; 0 ต้องรอฝ่ายบริหารอนุมัติ</div>
            </div>
            <div>
              <label class="form-label">เหตุผลขอส่วนลด</label>
              <input name="discountReason" class="input-field" placeholder="ระบุหากมีส่วนลด" />
            </div>
          </div>

          <!-- Bundled Accessories Section -->
          <div class="border border-blue-200 bg-blue-50/40 rounded-lg p-3.5 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-display font-semibold text-slate-900">ชุดแต่งพ่วงยอดขาย / บวกเข้ายอดจัดไฟแนนซ์ (เฉพาะมีสต็อก)</div>
              <div class="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                <div class="w-80 max-w-full">
                  ${renderInStockProductPicker({
                    id: 'nd-acc-picker',
                    name: 'accPickId',
                    category: 'ACCESSORY',
                    showPrice: true,
                    placeholder: 'พิมพ์ค้นหาชุดแต่งที่มีในสต็อก...',
                    inputClass: 'text-xs',
                  })}
                </div>
                <button type="button" id="nd-add-acc" class="btn-primary btn-sm shrink-0">+ พ่วงชุดแต่ง</button>
              </div>
            </div>
            <div id="nd-bundle-list" class="text-xs text-slate-500">ยังไม่ได้เลือกชุดแต่งพ่วง</div>
          </div>

          <!-- Trade-In -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
            <div>
              <label class="form-label">รถตีเทิร์นอ้างอิงใบประเมิน (ใบที่ 1 - ถ้ามี)</label>
              <select name="tradeInAppraisalId" id="nd-tradein-id" class="input-field">
                <option value="">-- ไม่มีรถตีเทิร์น --</option>
                ${tradeInAppraisals
                  .map(
                    (a) =>
                      `<option value="${a._id}">${escapeHtml(a.docNo)} — ${escapeHtml(a.vehicleInfo?.brand)} ${escapeHtml(a.vehicleInfo?.modelName)} (${escapeHtml(a.vehicleInfo?.licensePlate || '-')})</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div>
              <label class="form-label">มูลค่ารถตีเทิร์นหักเป็นเงินดาวน์/ส่วนลด (บาท)</label>
              <input type="number" name="tradeInValue" id="nd-tradein-val" value="0" min="0" class="input-field tabular-nums" />
            </div>
          </div>

          <!-- External Finance Calculator Box -->
          <div id="nd-finance-box" class="border border-slate-300 rounded-xl p-4 bg-white space-y-3">
            <div class="font-display font-semibold text-[#0F172A]">ตารางคำนวณผ่อนไฟแนนซ์ภายนอก (บวกชุดแต่งพ่วงยอดจัดอัตโนมัติ)</div>
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label class="form-label">บริษัทไฟแนนซ์ *</label>
                <select name="financeCompanyId" id="nd-fin-co" class="input-field">
                  ${financeCompanies.map((f) => `<option value="${f._id}">${escapeHtml(f.name)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="form-label">เงินดาวน์ (บาท)</label>
                <input type="number" name="downPayment" id="nd-down" value="10000" min="0" class="input-field tabular-nums" />
              </div>
              <div>
                <label class="form-label">จำนวนงวด (เดือน)</label>
                <select name="termMonths" id="nd-term" class="input-field tabular-nums">
                  <option value="12">12 งวด</option>
                  <option value="24">24 งวด</option>
                  <option value="36" selected>36 งวด</option>
                  <option value="48">48 งวด</option>
                  <option value="60">60 งวด</option>
                </select>
              </div>
              <div>
                <label class="form-label">ดอกเบี้ย %/เดือน (Flat Rate)</label>
                <input type="number" step="0.01" name="flatRate" id="nd-rate" value="1.45" class="input-field tabular-nums" />
              </div>
            </div>
            <div id="nd-calc-summary" class="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-[#0F172A] text-white text-xs tabular-nums"></div>
            <label class="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" name="submitImmediately" checked class="rounded" />
              ส่งเรื่องยื่นไฟแนนซ์ทันที (ตั้งสถานะรถเป็นรอผลไฟแนนซ์)
            </label>
          </div>

          <!-- Initial Booking Payment & Freebies -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">รับเงินจองวันนี้ (บาท)</label>
              <input type="number" name="initialBookingAmount" value="3000" min="0" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">ช่องทางรับเงินจอง</label>
              <select name="initialPaymentMethod" class="input-field">
                <option value="TRANSFER">โอนเงินธนาคาร</option>
                <option value="QR">สแกน QR PromptPay</option>
                <option value="CASH">เงินสด</option>
                <option value="CARD">บัตรเครดิต/เดบิต</option>
              </select>
            </div>
            <div>
              <label class="form-label">ของแถม (คั่นด้วยลูกน้ำ)</label>
              <input name="freebiesText" class="input-field" value="หมวกกันน็อกเต็มใบ, กรอบป้ายทะเบียน" />
            </div>
          </div>
          <div>
            <label class="form-label">หมายเหตุการขาย</label>
            <input name="note" class="input-field" placeholder="รายละเอียดเพิ่มเติม..." />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="new-deal-form" class="btn-primary">ยืนยันเปิดใบจอง / ใบที่ 3</button>
      `,
    });

    const vehSel = overlay.querySelector('#nd-vehicle');
    const custSel = overlay.querySelector('#nd-customer');
    const priceInp = overlay.querySelector('#nd-price');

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

    overlay.querySelector('#nd-quick-add-cust')?.addEventListener('click', () => {
      openCustomerFormModal({
        onSaved: (saved) => upsertCustomerOption(saved),
        onSelectExisting: (existing) => upsertCustomerOption(existing),
      });
    });
    const saleTypeSel = overlay.querySelector('#nd-saletype');
    const finBox = overlay.querySelector('#nd-finance-box');
    const finCoSel = overlay.querySelector('#nd-fin-co');
    const termSel = overlay.querySelector('#nd-term');
    const rateInp = overlay.querySelector('#nd-rate');

    function syncDefaultRate() {
      const cond = vehSel.selectedOptions[0]?.dataset.cond || 'NEW';
      const fc = financeCompanies.find((f) => f._id === finCoSel.value);
      const term = Number(termSel.value);
      const match = (fc?.rateTables || []).find((r) => r.condition === cond && r.termMonths === term);
      if (match) rateInp.value = match.flatRateMonthly;
    }

    function recalcPreview() {
      const vPrice = Number(priceInp.value || 0);
      const accTotal = selectedBundle.reduce((s, a) => s + a.qty * a.unitPrice, 0);
      const disc = Number(overlay.querySelector('#nd-discount').value || 0);
      const tradeIn = Number(overlay.querySelector('#nd-tradein-val').value || 0);
      const down = Number(overlay.querySelector('#nd-down').value || 0);
      const rate = Number(rateInp.value || 0);
      const term = Number(termSel.value || 36);

      const netPrice = Math.max(0, vPrice + accTotal - disc);
      const financeAmt = Math.max(0, netPrice - down - tradeIn);
      const interest = financeAmt * (rate / 100) * term;
      const monthly = financeAmt > 0 ? Math.ceil((financeAmt + interest) / term) : 0;

      overlay.querySelector('#nd-calc-summary').innerHTML = `
        <div><span class="text-slate-400 block">ราคารถ + ชุดแต่งสุทธิ</span><strong class="text-base">฿${fmtMoney(netPrice)}</strong></div>
        <div><span class="text-slate-400 block">หักดาวน์ + ตีเทิร์น</span><strong class="text-base text-amber-300">-฿${fmtMoney(down + tradeIn)}</strong></div>
        <div><span class="text-slate-400 block">ยอดจัดไฟแนนซ์</span><strong class="text-base text-sky-300">฿${fmtMoney(financeAmt)}</strong></div>
        <div><span class="text-slate-400 block">ค่างวดประมาณ/เดือน</span><strong class="text-lg text-emerald-400">฿${fmtInt(monthly)} x ${term}</strong></div>
      `;
    }

    function renderBundleList() {
      const box = overlay.querySelector('#nd-bundle-list');
      if (!selectedBundle.length) {
        box.innerHTML = '<div class="text-xs text-slate-500">ยังไม่ได้เลือกชุดแต่งพ่วง</div>';
      } else {
        box.innerHTML = `
          <div class="space-y-1.5">
            ${selectedBundle
              .map(
                (a, idx) => `
              <div class="flex items-center justify-between bg-white px-3 py-1.5 rounded border border-blue-200 text-xs">
                <span class="font-medium text-slate-800">${escapeHtml(a.name)}</span>
                <div class="flex items-center gap-3 tabular-nums">
                  <span>x${a.qty} = <strong>฿${fmtMoney(a.qty * a.unitPrice)}</strong></span>
                  <button type="button" data-rm-acc="${idx}" class="text-rose-600 font-bold hover:underline">ลบ</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        `;
        box.querySelectorAll('[data-rm-acc]').forEach((b) => {
          b.onclick = () => {
            selectedBundle.splice(Number(b.dataset.rmAcc), 1);
            renderBundleList();
            recalcPreview();
          };
        });
      }
      recalcPreview();
    }

    vehSel.onchange = () => {
      priceInp.value = vehSel.selectedOptions[0]?.dataset.price || 0;
      syncDefaultRate();
      recalcPreview();
    };
    saleTypeSel.onchange = () => {
      finBox.classList.toggle('hidden', saleTypeSel.value === 'CASH');
    };
    finCoSel.onchange = () => {
      syncDefaultRate();
      recalcPreview();
    };
    termSel.onchange = () => {
      syncDefaultRate();
      recalcPreview();
    };
    ['#nd-price', '#nd-discount', '#nd-tradein-val', '#nd-down', '#nd-rate'].forEach((sel) => {
      overlay.querySelector(sel).addEventListener('input', recalcPreview);
    });

    const pickerCtrls = bindInStockProductPickers(overlay);
    const accPicker = pickerCtrls.get('nd-acc-picker');

    overlay.querySelector('#nd-add-acc').onclick = () => {
      const prod = accPicker?.getSelected();
      if (!prod) {
        toast('กรุณาค้นหาและเลือกชุดแต่งที่มีในสต็อกก่อน', 'warning');
        return;
      }
      const maxStock = Number(prod.sellableQty || 0);
      if (maxStock <= 0) {
        toast('ชุดแต่งรายการนี้หมดสต็อกแล้ว', 'warning');
        return;
      }
      const existing = selectedBundle.find((x) => x.productId === prod._id);
      if (existing) {
        if (existing.qty >= maxStock) {
          toast(`สต็อกชุดแต่ง "${prod.name}" คงเหลือเพียง ${maxStock} ชิ้น`, 'warning');
          return;
        }
        existing.qty += 1;
      } else {
        selectedBundle.push({
          productId: prod._id,
          name: prod.name,
          qty: 1,
          unitPrice: Number(prod.sellingPrice || 0),
        });
      }
      accPicker?.clear();
      renderBundleList();
    };

    syncDefaultRate();
    recalcPreview();

    overlay.querySelector('#new-deal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const freebies = String(fd.get('freebiesText') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name, qty: 1 }));

      const payload = {
        customerId: fd.get('customerId'),
        vehicleId: fd.get('vehicleId'),
        saleType: fd.get('saleType'),
        vehiclePrice: Number(fd.get('vehiclePrice')),
        bundledAccessories: selectedBundle,
        freebies,
        discountAmount: Number(fd.get('discountAmount') || 0),
        discountReason: fd.get('discountReason') || '',
        tradeInAppraisalId: fd.get('tradeInAppraisalId') || undefined,
        tradeInValue: Number(fd.get('tradeInValue') || 0),
        initialBookingAmount: Number(fd.get('initialBookingAmount') || 0),
        initialPaymentMethod: fd.get('initialPaymentMethod'),
        note: fd.get('note') || '',
        financeInfo:
          fd.get('saleType') === 'FINANCE'
            ? {
                financeCompanyId: fd.get('financeCompanyId'),
                downPayment: Number(fd.get('downPayment') || 0),
                termMonths: Number(fd.get('termMonths') || 36),
                flatRate: Number(fd.get('flatRate') || 0),
                submitImmediately: fd.get('submitImmediately') === 'on',
              }
            : {},
      };

      try {
        const r = await api.post('/api/sales', payload);
        toast(r.message);
        close();
        load();
        openBlankTransferPrintModal({
          title: `บันทึกการขายสำเร็จ — ${r.data?.docNo || ''}`,
          subtitle: 'ระบบกรอกข้อมูลเจ้าของโชว์รูม ลูกค้า ข้อมูลรถ ราคา และไฟแนนซ์ลงแบบฟอร์มให้อัตโนมัติ',
          source: 'SALE',
          sourceId: r.data?._id || '',
          primaryPrint: r.data?._id
            ? { type: 'SETTLEMENT', id: r.data._id, label: 'พิมพ์ใบขาย / สรุปยอด (ใบที่ 3)' }
            : null,
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function openDealDetailModal(id) {
    const res = await api.get(`/api/sales/${id}`);
    const d = res.data;
    const accSum = (d.bundledAccessories || []).reduce((s, a) => s + a.qty * a.unitPrice, 0);
    const netTotal = d.vehiclePrice + accSum - (d.discountAmount || 0);
    const totalPaid = (d.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
    const canManagePayments = d.status === 'ACTIVE' && (d.settlementStatus !== 'PAYMENT_VERIFIED' || canVerifyAcc);

    const { overlay, close } = openModal({
      title: `รายละเอียดใบขาย & การรับเงิน (ใบที่ 3) — ${d.docNo}`,
      subtitle: `${d.customerId?.fullName} • ${d.vehicleId?.brand} ${d.vehicleId?.modelSnapshot?.modelName} (${d.vehicleId?.vin})`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div class="flex flex-wrap items-center gap-2">
              <span>สถานะดีล: ${statusBadge(d.status)}</span>
              ${d.saleType === 'FINANCE' ? `<span>ไฟแนนซ์: ${statusBadge(d.financeInfo?.financeStatus)}</span>` : ''}
              <span>บัญชีใบที่ 3: ${statusBadge(d.settlementStatus)}</span>
              ${d.discountAmount > 0 ? `<span>ส่วนลด: ${statusBadge(d.discountApprovalStatus)}</span>` : ''}
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" id="dl-print" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบที่ 3 (A4)</button>
              <button type="button" id="dl-print-blank-contract" class="btn-secondary btn-sm"><i data-lucide="file-text" class="w-4 h-4"></i> สัญญาซื้อขาย</button>
              <button type="button" id="dl-print-blank-dlt" class="btn-secondary btn-sm"><i data-lucide="files" class="w-4 h-4"></i> ใบคำขอโอน ขส.บ.10</button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-200 rounded-lg p-3.5 tabular-nums">
            <div><span class="text-xs text-slate-500 block">ราคารถ</span><strong>฿${fmtMoney(d.vehiclePrice)}</strong></div>
            <div><span class="text-xs text-slate-500 block">ชุดแต่งพ่วง (${(d.bundledAccessories || []).length})</span><strong class="text-[#1D4ED8]">+฿${fmtMoney(accSum)}</strong></div>
            <div><span class="text-xs text-slate-500 block">ส่วนลด / ตีเทิร์น</span><strong class="text-rose-600">-฿${fmtMoney((d.discountAmount || 0) + (d.tradeInValue || 0))}</strong></div>
            <div><span class="text-xs text-slate-500 block">ยอดขายสุทธิ</span><strong class="text-slate-900 text-base">฿${fmtMoney(netTotal)}</strong></div>
          </div>

          ${
            canSeeCosts && d.costingSnapshot
              ? `
          <div class="p-3.5 rounded-lg bg-emerald-50/60 border border-emerald-200 grid grid-cols-3 gap-3 tabular-nums">
            <div><span class="text-xs text-slate-600 block">ต้นทุนรวม (รถ + ปรับสภาพ + ชุดแต่ง)</span><strong class="text-slate-900">฿${fmtMoney(d.costingSnapshot.totalCost)}</strong></div>
            <div><span class="text-xs text-slate-600 block">รายได้รวมสุทธิ</span><strong class="text-slate-900">฿${fmtMoney(d.costingSnapshot.totalRevenue)}</strong></div>
            <div><span class="text-xs text-emerald-700 block">กำไรสุทธิคันนี้ (Net Profit)</span><strong class="text-lg text-emerald-700">฿${fmtMoney(d.costingSnapshot.netProfit)}</strong></div>
          </div>
          `
              : ''
          }

          ${
            d.saleType === 'FINANCE' && d.status === 'ACTIVE'
              ? `
          <form id="dl-fin-form" class="border border-slate-200 rounded-lg p-3.5 space-y-2.5">
            <div class="font-display font-semibold text-slate-800">อัปเดตผลพิจารณาไฟแนนซ์ภายนอก (${escapeHtml(d.financeInfo?.financeCompanyId?.name || '')})</div>
            <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <div>
                <label class="text-xs font-semibold text-slate-600">สถานะไฟแนนซ์</label>
                <select name="financeStatus" class="input-field">
                  <option value="NONE" ${d.financeInfo?.financeStatus === 'NONE' ? 'selected' : ''}>ยังไม่ยื่น</option>
                  <option value="SUBMITTED" ${d.financeInfo?.financeStatus === 'SUBMITTED' ? 'selected' : ''}>ยื่นไฟแนนซ์แล้ว</option>
                  <option value="APPROVED" ${d.financeInfo?.financeStatus === 'APPROVED' ? 'selected' : ''}>อนุมัติแล้ว (APPROVED)</option>
                  <option value="REJECTED" ${d.financeInfo?.financeStatus === 'REJECTED' ? 'selected' : ''}>ไม่อนุมัติ (REJECTED)</option>
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="text-xs font-semibold text-slate-600">บันทึกผลไฟแนนซ์</label>
                <input name="financeNote" value="${escapeHtml(d.financeInfo?.financeNote || '')}" class="input-field" placeholder="เช่น อนุมัติวงเงิน 90,000 บาท" />
              </div>
              <button type="submit" class="btn-primary">บันทึกผลไฟแนนซ์</button>
            </div>
            <div class="text-xs text-slate-500 tabular-nums">เงินดาวน์: ฿${fmtMoney(d.financeInfo?.downPayment)} • ยอดจัด: ฿${fmtMoney(d.financeInfo?.financeAmount)} • ผ่อน: ฿${fmtInt(d.financeInfo?.monthlyPayment)} x ${d.financeInfo?.termMonths} งวด (${d.financeInfo?.flatRate}%/ด.)</div>
          </form>
          `
              : ''
          }

          <!-- Payments History & Add Payment -->
          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="font-display font-semibold text-slate-800">รายการรับเงิน (จอง / ดาวน์ / สด) — รวมรับแล้ว ฿${fmtMoney(totalPaid)}</span>
            </div>
            <div class="p-3 space-y-3">
              <table class="data-table">
                <thead><tr><th>วันที่</th><th>ประเภท</th><th>ช่องทาง</th><th>เลขอ้างอิง/สลิป</th><th class="text-right">จำนวนเงิน</th><th>ตรวจรับเงิน</th>${canManagePayments ? '<th class="text-right">จัดการ</th>' : ''}</tr></thead>
                <tbody>
                  ${
                    (d.payments || []).length
                      ? d.payments
                          .map(
                            (p) => `
                    <tr>
                      <td class="text-xs whitespace-nowrap">${fmtDate(p.paidAt, true)}</td>
                      <td class="text-xs font-semibold whitespace-nowrap">${escapeHtml(PAYMENT_TYPE_LABELS[p.type] || p.type)}</td>
                      <td class="text-xs whitespace-nowrap">${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
                      <td class="text-xs">
                        <div>
                          ${escapeHtml(p.referenceNo || '-')}
                          ${p.slipFileId ? `<a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" class="ml-1 text-[#1D4ED8] underline">ดูสลิป</a>` : ''}
                        </div>
                        ${p.note ? `<div class="text-[11px] text-slate-400">${escapeHtml(p.note)}</div>` : ''}
                      </td>
                      <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(p.amount)}</td>
                      <td class="text-xs whitespace-nowrap">${p.verifiedBy ? `<span class="text-emerald-700 font-semibold">ตรวจแล้ว (${escapeHtml(p.verifiedBy.fullName)})</span>` : '<span class="text-amber-600">รอบัญชีตรวจ</span>'}</td>
                      ${
                        canManagePayments
                          ? `<td class="text-right whitespace-nowrap">
                              <div class="inline-flex items-center gap-1">
                                <button type="button" data-edit-pay="${p._id}" class="btn-secondary btn-sm">แก้ไข</button>
                                <button type="button" data-del-pay="${p._id}" class="btn-secondary btn-sm text-rose-700 hover:bg-rose-50">ลบ</button>
                              </div>
                            </td>`
                          : ''
                      }
                    </tr>
                  `
                          )
                          .join('')
                      : `<tr><td colspan="${canManagePayments ? 7 : 6}" class="text-center py-4 text-slate-400">ยังไม่มีรายการรับเงิน</td></tr>`
                  }
                </tbody>
              </table>

              ${
                d.status === 'ACTIVE'
                  ? `
              <form id="dl-pay-form" class="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                <div>
                  <label class="text-xs font-semibold text-slate-600">ประเภทรายการ</label>
                  <select name="type" class="input-field">
                    <option value="BOOKING">เงินจอง (BOOKING)</option>
                    <option value="DOWN" selected>เงินดาวน์ (DOWN)</option>
                    <option value="CASH">ชำระเงินสด (CASH)</option>
                  </select>
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">จำนวนเงิน (บาท)</label>
                  <input type="number" name="amount" min="1" required class="input-field tabular-nums" />
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">ช่องทาง</label>
                  <select name="method" class="input-field">
                    <option value="TRANSFER">โอนธนาคาร</option>
                    <option value="QR">QR</option>
                    <option value="CASH">เงินสด</option>
                    <option value="CARD">บัตรเครดิต</option>
                  </select>
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">เลขอ้างอิง</label>
                  <input name="referenceNo" class="input-field" placeholder="Ref..." />
                </div>
                <div>
                  <label class="text-xs font-semibold text-slate-600">แนบสลิปรับเงิน</label>
                  <input type="file" id="dl-slip-file" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
                </div>
                <button type="submit" class="btn-primary">บันทึกรับเงิน</button>
              </form>
              `
                  : ''
              }
            </div>
          </div>
        </div>
      `,
      footerHtml: `
        ${
          d.status === 'ACTIVE' && canCreate
            ? `<button type="button" id="dl-cancel-btn" class="btn-rose mr-auto">ยกเลิกใบจอง</button>`
            : ''
        }
        ${
          d.status === 'ACTIVE' && canVerifyAcc && d.settlementStatus !== 'PAYMENT_VERIFIED'
            ? `<button type="button" id="dl-verify-btn" class="btn-emerald"><i data-lucide="check-check" class="w-4 h-4"></i> ยืนยันรับเงินครบแล้ว (PAYMENT_VERIFIED)</button>`
            : ''
        }
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
    });

    overlay.querySelector('#dl-print').onclick = () => openPrintWindow('SETTLEMENT', d._id);
    overlay.querySelector('#dl-print-blank-contract').onclick = () =>
      openPrintWindow('BLANK_SALE_CONTRACT', d._id, 'source=SALE');
    overlay.querySelector('#dl-print-blank-dlt').onclick = () =>
      openPrintWindow('BLANK_DLT_TRANSFER', d._id, 'source=SALE');

    overlay.querySelector('#dl-fin-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await api.put(`/api/sales/${d._id}/finance`, {
          financeStatus: fd.get('financeStatus'),
          financeNote: fd.get('financeNote'),
        });
        toast(r.message);
        close();
        load();
        openDealDetailModal(d._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#dl-pay-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const slipInput = overlay.querySelector('#dl-slip-file');
      let slipFileId = '';
      try {
        if (slipInput.files.length) {
          const up = await api.upload(slipInput.files, 'ACCOUNTING', d.docNo, 'สลิปรับเงิน', 'สลิปรับเงิน');
          slipFileId = up.data[0]?.fileId || '';
        }
        const r = await api.post(`/api/sales/${d._id}/payments`, {
          type: fd.get('type'),
          amount: Number(fd.get('amount')),
          method: fd.get('method'),
          referenceNo: fd.get('referenceNo') || '',
          slipFileId,
          verifyNow: canVerifyAcc,
        });
        toast(r.message);
        close();
        load();
        openDealDetailModal(d._id);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    function openEditPaymentModal(p) {
      openModal({
        title: `แก้ไขรายการรับเงิน — ${d.docNo}`,
        subtitle: `บันทึกเดิมเมื่อ ${fmtDate(p.paidAt, true)}`,
        size: 'md',
        bodyHtml: `
          <form id="edit-pay-form" class="space-y-3 text-sm">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="form-label">ประเภทรายการ *</label>
                <select name="type" class="input-field">
                  <option value="BOOKING" ${p.type === 'BOOKING' ? 'selected' : ''}>เงินจอง (BOOKING)</option>
                  <option value="DOWN" ${p.type === 'DOWN' ? 'selected' : ''}>เงินดาวน์ (DOWN)</option>
                  <option value="CASH" ${p.type === 'CASH' ? 'selected' : ''}>ชำระเงินสด (CASH)</option>
                  <option value="FINANCE_PAYOUT" ${p.type === 'FINANCE_PAYOUT' ? 'selected' : ''}>ยอดโอนจากไฟแนนซ์ (FINANCE_PAYOUT)</option>
                </select>
              </div>
              <div>
                <label class="form-label">จำนวนเงิน (บาท) *</label>
                <input type="number" name="amount" min="1" step="any" required value="${Number(p.amount || 0)}" class="input-field tabular-nums font-semibold" />
              </div>
              <div>
                <label class="form-label">ช่องทางชำระเงิน *</label>
                <select name="method" class="input-field">
                  <option value="TRANSFER" ${p.method === 'TRANSFER' ? 'selected' : ''}>โอนธนาคาร</option>
                  <option value="QR" ${p.method === 'QR' ? 'selected' : ''}>QR</option>
                  <option value="CASH" ${p.method === 'CASH' ? 'selected' : ''}>เงินสด</option>
                  <option value="CARD" ${p.method === 'CARD' ? 'selected' : ''}>บัตรเครดิต</option>
                </select>
              </div>
              <div>
                <label class="form-label">เลขอ้างอิง</label>
                <input name="referenceNo" value="${escapeHtml(p.referenceNo || '')}" class="input-field" placeholder="Ref..." />
              </div>
            </div>
            <div>
              <label class="form-label">หมายเหตุ</label>
              <input name="note" value="${escapeHtml(p.note || '')}" class="input-field" placeholder="หมายเหตุเพิ่มเติม (ถ้ามี)" />
            </div>
            <div class="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-semibold text-slate-700">สลิปรับเงิน</span>
                ${
                  p.slipFileId
                    ? `<div class="flex items-center gap-3">
                        <a href="/api/files/${escapeHtml(p.slipFileId)}" target="_blank" class="text-[#1D4ED8] underline font-semibold">ดูสลิปเดิม</a>
                        <label class="inline-flex items-center gap-1 text-rose-700 cursor-pointer">
                          <input type="checkbox" id="ep-clear-slip" class="rounded border-rose-300" />
                          ลบสลิปเดิม
                        </label>
                      </div>`
                    : `<span class="text-slate-400">ยังไม่มีสลิปแนบ</span>`
                }
              </div>
              <input type="file" id="ep-slip-file" accept="image/*,application/pdf" class="input-field text-xs py-1.5" />
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
          <button type="submit" form="edit-pay-form" class="btn-primary">บันทึกการแก้ไข</button>
        `,
        onMount(epOv, closeEdit) {
          epOv.querySelector('#edit-pay-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.target);
            const slipInput = epOv.querySelector('#ep-slip-file');
            const clearSlip = epOv.querySelector('#ep-clear-slip')?.checked || false;
            let nextSlipFileId = clearSlip ? '' : p.slipFileId || '';
            try {
              if (slipInput.files.length) {
                const up = await api.upload(slipInput.files, 'ACCOUNTING', d.docNo, 'สลิปรับเงิน', 'สลิปรับเงิน');
                nextSlipFileId = up.data[0]?.fileId || nextSlipFileId;
              }
              const r = await api.put(`/api/sales/${d._id}/payments/${p._id}`, {
                type: fd.get('type'),
                amount: Number(fd.get('amount')),
                method: fd.get('method'),
                referenceNo: fd.get('referenceNo') || '',
                note: fd.get('note') || '',
                slipFileId: nextSlipFileId,
                verifyNow: canVerifyAcc,
              });
              toast(r.message);
              closeEdit();
              close();
              load();
              openDealDetailModal(d._id);
            } catch (err) {
              toast(err.message, 'error');
            }
          });
        },
      });
    }

    overlay.querySelectorAll('[data-edit-pay]').forEach((btn) => {
      btn.onclick = () => {
        const pay = (d.payments || []).find((x) => x._id === btn.dataset.editPay);
        if (pay) openEditPaymentModal(pay);
      };
    });

    overlay.querySelectorAll('[data-del-pay]').forEach((btn) => {
      btn.onclick = async () => {
        const pay = (d.payments || []).find((x) => x._id === btn.dataset.delPay);
        if (!pay) return;
        const ok = await confirmDialog({
          title: 'ยืนยันลบรายการรับเงิน',
          message: `ต้องการลบรายการ "${PAYMENT_TYPE_LABELS[pay.type] || pay.type}" จำนวน ฿${fmtMoney(pay.amount)} (${PAYMENT_METHOD_LABELS[pay.method] || pay.method}) ออกจากใบขาย ${d.docNo} ใช่หรือไม่?${
            d.settlementStatus === 'PAYMENT_VERIFIED'
              ? '\n\nหมายเหตุ: หากยอดรวมหลังลบต่ำกว่ายอดที่ลูกค้าต้องชำระ สถานะยืนยันรับเงินจะถูกปรับกลับเป็นรอดำเนินการโดยอัตโนมัติ'
              : ''
          }`,
          confirmText: 'ยืนยันลบรายการ',
          tone: 'rose',
        });
        if (!ok) return;
        try {
          const r = await api.delete(`/api/sales/${d._id}/payments/${pay._id}`);
          toast(r.message, 'warning');
          close();
          load();
          openDealDetailModal(d._id);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    overlay.querySelector('#dl-verify-btn')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'ยืนยันรับเงินและตรวจต้นทุน (ใบที่ 3)',
        message: `ยืนยันว่าได้รับเงินจอง/เงินดาวน์/เงินสดครบถ้วนสำหรับใบขาย ${d.docNo} แล้วใช่หรือไม่? (จะปลดล็อกเงื่อนไขบัญชีสำหรับการปล่อยรถในใบที่ 4)`,
        confirmText: 'ยืนยัน PAYMENT_VERIFIED',
        tone: 'emerald',
      });
      if (!ok) return;
      try {
        const r = await api.put(`/api/sales/${d._id}/verify-settlement`);
        toast(r.message);
        close();
        load();
        openBlankTransferPrintModal({
          title: `ยืนยันรับเงินใบที่ 3 สำเร็จ — ${d.docNo}`,
          subtitle: 'ระบบกรอกข้อมูลเจ้าของโชว์รูม ลูกค้า ข้อมูลรถ ราคา และไฟแนนซ์ลงแบบฟอร์มให้อัตโนมัติ',
          source: 'SALE',
          sourceId: d._id,
          primaryPrint: { type: 'SETTLEMENT', id: d._id, label: 'พิมพ์ใบขาย / สรุปยอด (ใบที่ 3)' },
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    overlay.querySelector('#dl-cancel-btn')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'ยืนยันยกเลิกใบจอง',
        message: `ต้องการยกเลิกใบขาย ${d.docNo} และคืนสถานะรถกลับเป็น "พร้อมขาย" ใช่หรือไม่?`,
        confirmText: 'ยืนยันยกเลิก',
        tone: 'rose',
      });
      if (!ok) return;
      try {
        const r = await api.put(`/api/sales/${d._id}/cancel`, { reason: 'ลูกค้ายกเลิกการจอง' });
        toast(r.message, 'warning');
        close();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  await load();
}
