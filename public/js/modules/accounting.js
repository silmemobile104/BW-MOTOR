import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import { toast, openModal, bindLiveSearch, refreshIcons } from '../utils/ui.js';

export async function renderAccounting(container, { user }) {
  let tab = 'docs'; // 'docs' | 'deals_verify' | 'recon' | 'profit'
  let docFilter = { docType: '', status: '', search: '' };
  let reconDate = new Date().toISOString().slice(0, 10);
  let reqSeq = 0;

  function renderShell() {
    let controlsHtml = '';
    if (tab === 'docs') {
      controlsHtml = `
        <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <input id="acc-search" type="search" value="${escapeHtml(docFilter.search)}" placeholder="ค้นหาเลขเอกสาร, คู่ค้า/ลูกค้า..." class="input-field w-60" />
            <select id="acc-type" class="input-field w-52">
              <option value="">ทุกประเภทเอกสาร</option>
              <option value="TAX_INV_RECEIPT" ${docFilter.docType === 'TAX_INV_RECEIPT' ? 'selected' : ''}>ใบกำกับภาษี/ใบเสร็จ (INV)</option>
              <option value="PAYMENT_VOUCHER" ${docFilter.docType === 'PAYMENT_VOUCHER' ? 'selected' : ''}>ใบสำคัญจ่าย (PV)</option>
              <option value="AR_FINANCE" ${docFilter.docType === 'AR_FINANCE' ? 'selected' : ''}>ลูกหนี้ไฟแนนซ์ (AR Finance)</option>
              <option value="AP_SUPPLIER" ${docFilter.docType === 'AP_SUPPLIER' ? 'selected' : ''}>เจ้าหนี้คู่ค้า (AP Supplier)</option>
              <option value="AR_CLAIM" ${docFilter.docType === 'AR_CLAIM' ? 'selected' : ''}>ลูกหนี้งานเคลม (AR Claim)</option>
              <option value="CREDIT_NOTE" ${docFilter.docType === 'CREDIT_NOTE' ? 'selected' : ''}>ใบลดหนี้ (CN)</option>
            </select>
            <select id="acc-status" class="input-field w-36">
              <option value="">ทุกสถานะ</option>
              <option value="UNPAID" ${docFilter.status === 'UNPAID' ? 'selected' : ''}>ค้างรับ/ค้างจ่าย</option>
              <option value="PARTIAL" ${docFilter.status === 'PARTIAL' ? 'selected' : ''}>บางส่วน</option>
              <option value="PAID" ${docFilter.status === 'PAID' ? 'selected' : ''}>ชำระครบแล้ว</option>
              <option value="VOID" ${docFilter.status === 'VOID' ? 'selected' : ''}>VOID</option>
            </select>
          </div>
          <div class="flex gap-2">
            <button id="btn-new-inv" class="btn-primary btn-sm">+ ออกใบกำกับภาษี/ใบเสร็จ</button>
            <button id="btn-new-pv" class="btn-secondary btn-sm">+ ออกใบสำคัญจ่าย (PV)</button>
          </div>
        </div>
      `;
    } else if (tab === 'recon') {
      controlsHtml = `
        <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <label class="text-sm font-semibold text-slate-700">วันที่กระทบยอดรับ-จ่าย:</label>
            <input type="date" id="recon-date" value="${reconDate}" class="input-field w-44" />
          </div>
          <div id="recon-totals-bar" class="flex flex-wrap gap-4 text-sm tabular-nums"></div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="inline-flex flex-wrap rounded-xl bg-white border border-slate-200 p-1 gap-1">
          <button type="button" data-acc-tab="docs" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'docs' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">เอกสารการเงิน &amp; AR/AP</button>
          <button type="button" data-acc-tab="deals_verify" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'deals_verify' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">ตรวจรับเงินใบที่ 3 &amp; ออก VAT</button>
          <button type="button" data-acc-tab="recon" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'recon' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">กระทบยอดรับ-จ่ายรายวัน</button>
          <button type="button" data-acc-tab="profit" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'profit' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">ต้นทุนและกำไรสุทธิรายคัน</button>
        </div>
        ${controlsHtml}
        <div id="acc-results"></div>
      </div>
    `;

    container.querySelectorAll('[data-acc-tab]').forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.accTab;
        renderShell();
        load();
      };
    });

    if (tab === 'docs') {
      bindLiveSearch(container.querySelector('#acc-search'), (val) => {
        docFilter.search = val;
        load();
      });
      container.querySelector('#acc-type').addEventListener('change', (e) => {
        docFilter.docType = e.target.value;
        load();
      });
      container.querySelector('#acc-status').addEventListener('change', (e) => {
        docFilter.status = e.target.value;
        load();
      });
      container.querySelector('#btn-new-inv')?.addEventListener('click', () => openCreateDocModal('TAX_INV_RECEIPT'));
      container.querySelector('#btn-new-pv')?.addEventListener('click', () => openCreateDocModal('PAYMENT_VOUCHER'));
    } else if (tab === 'recon') {
      container.querySelector('#recon-date')?.addEventListener('change', (e) => {
        reconDate = e.target.value;
        load();
      });
    }
    refreshIcons();
  }

  async function load() {
    const seq = ++reqSeq;
    const resultsBox = container.querySelector('#acc-results');
    if (!resultsBox) return;

    if (tab === 'docs') {
      const res = await api.get('/api/accounting', docFilter);
      if (seq !== reqSeq || tab !== 'docs') return;
      const rows = res.data || [];
      resultsBox.innerHTML = `
        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่เอกสาร</th>
                  <th>ประเภท / โหมด VAT</th>
                  <th>ชื่อคู่ค้า / ลูกค้า / ไฟแนนซ์</th>
                  <th class="text-right">ฐานภาษี</th>
                  <th class="text-right">VAT 7%</th>
                  <th class="text-right">ยอดรวมสุทธิ</th>
                  <th class="text-right">รับ/จ่ายแล้ว</th>
                  <th>สถานะ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length
                    ? rows
                        .map(
                          (d) => `
                  <tr class="${d.status === 'VOID' ? 'opacity-60 bg-rose-50/30' : ''}">
                    <td>
                      <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(d.docNo)}</div>
                      <div class="text-[11px] text-slate-500">${fmtDate(d.issueDate)} ${d.refDocNo ? '• ' + escapeHtml(d.refDocNo) : ''}</div>
                    </td>
                    <td class="text-xs">
                      <div class="font-semibold">${DOC_TYPE_LABELS[d.docType] || d.docType}</div>
                      <div class="text-slate-500">${DOC_TYPE_LABELS[d.vatMode] || d.vatMode}</div>
                    </td>
                    <td class="text-sm font-medium text-slate-800">${escapeHtml(d.partyName)}</td>
                    <td class="text-right tabular-nums text-xs">฿${fmtMoney(d.subtotal)}</td>
                    <td class="text-right tabular-nums text-xs">฿${fmtMoney(d.vatAmount)}</td>
                    <td class="text-right tabular-nums font-bold">฿${fmtMoney(d.grandTotal)}</td>
                    <td class="text-right tabular-nums text-emerald-700 font-semibold">฿${fmtMoney(d.paidAmount)}</td>
                    <td>
                      ${statusBadge(d.status)}
                      ${d.voidRequest?.status === 'PENDING' ? '<div class="text-[10px] text-amber-700 font-semibold mt-0.5">รออนุมัติ VOID</div>' : ''}
                    </td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      ${
                        ['UNPAID', 'PARTIAL'].includes(d.status)
                          ? `<button type="button" data-settle="${d._id}" class="btn-emerald btn-sm">รับ/จ่ายเงิน</button>`
                          : ''
                      }
                      ${
                        ['TAX_INV_RECEIPT', 'PAYMENT_VOUCHER'].includes(d.docType)
                          ? `<button type="button" data-print-acc="${d._id}" data-ptype="${d.docType === 'PAYMENT_VOUCHER' ? 'PAYMENT_VOUCHER' : 'TAX_INVOICE'}" class="btn-secondary btn-sm" title="พิมพ์ A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>`
                          : ''
                      }
                      ${
                        d.status !== 'VOID'
                          ? `<button type="button" data-void="${d._id}" data-docno="${escapeHtml(d.docNo)}" class="btn-secondary btn-sm text-rose-600 hover:bg-rose-50">VOID</button>`
                          : ''
                      }
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="9" class="text-center py-10 text-slate-400">ไม่พบเอกสารทางการเงิน</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (tab === 'deals_verify') {
      const res = await api.get('/api/sales', { status: 'ACTIVE', limit: 50 });
      if (seq !== reqSeq || tab !== 'deals_verify') return;
      const deals = res.data || [];
      resultsBox.innerHTML = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 class="font-display text-sm font-semibold text-slate-900">ใบสรุปต้นทุนและรับเงิน (ใบที่ 3) — ยืนยันรับเงินและออกใบกำกับภาษีรถ</h3>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่ใบที่ 3</th>
                  <th>ลูกค้า / รถ</th>
                  <th>ประเภท</th>
                  <th class="text-right">ยอดขายสุทธิ</th>
                  <th class="text-right">ต้นทุนรวม</th>
                  <th class="text-right">กำไรสุทธิ</th>
                  <th class="text-right">ลูกค้าจ่ายแล้ว</th>
                  <th>สถานะบัญชี</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  deals.length
                    ? deals
                        .map((d) => {
                          const paid = (d.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
                          return `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(d.docNo)}</td>
                    <td>
                      <div class="font-semibold">${escapeHtml(d.customerId?.fullName)}</div>
                      <div class="text-xs text-slate-500">${escapeHtml(d.vehicleId?.brand)} ${escapeHtml(d.vehicleId?.modelSnapshot?.modelName)} (${DOC_TYPE_LABELS[d.vehicleId?.condition]})</div>
                    </td>
                    <td class="text-xs">${DOC_TYPE_LABELS[d.saleType]}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(d.costingSnapshot?.totalRevenue)}</td>
                    <td class="text-right tabular-nums text-slate-600">฿${fmtMoney(d.costingSnapshot?.totalCost)}</td>
                    <td class="text-right tabular-nums font-bold text-emerald-700">฿${fmtMoney(d.costingSnapshot?.netProfit)}</td>
                    <td class="text-right tabular-nums font-semibold">฿${fmtMoney(paid)}</td>
                    <td>${statusBadge(d.settlementStatus)}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      ${
                        d.settlementStatus !== 'PAYMENT_VERIFIED'
                          ? `<button type="button" data-verify-deal="${d._id}" class="btn-emerald btn-sm">ยืนยันรับเงินครบ</button>`
                          : ''
                      }
                      <button type="button" data-issue-inv="${d._id}" data-cond="${d.vehicleId?.condition || 'NEW'}" class="btn-primary btn-sm">ออกใบกำกับภาษี</button>
                      <button type="button" data-print-stl="${d._id}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `;
                        })
                        .join('')
                    : `<tr><td colspan="9" class="text-center py-8 text-slate-400">ไม่มีใบขายที่กำลังดำเนินการ</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (tab === 'recon') {
      const res = await api.get('/api/accounting/reconciliation', { date: reconDate });
      if (seq !== reqSeq || tab !== 'recon') return;
      const r = res.data;
      const totalsBar = container.querySelector('#recon-totals-bar');
      if (totalsBar) {
        totalsBar.innerHTML = `
          <div>รายรับรวม: <strong class="text-emerald-700">฿${fmtMoney(r.totalIn)}</strong></div>
          <div>รายจ่ายรวม: <strong class="text-rose-700">฿${fmtMoney(r.totalOut)}</strong></div>
          <div>สุทธิประจำวัน: <strong class="text-[#1D4ED8] text-base">฿${fmtMoney(r.netCashflow)}</strong></div>
        `;
      }
      resultsBox.innerHTML = `
        <div class="space-y-4">

          <div class="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
            ${Object.entries(PAYMENT_METHOD_LABELS)
              .map(
                ([k, lbl]) => `
              <div class="card p-3">
                <div class="text-slate-500 font-semibold">${lbl}</div>
                <div class="mt-1 text-emerald-700 font-semibold">รับ: +฿${fmtMoney(r.byMethodIn?.[k] || 0)}</div>
                <div class="text-rose-700">จ่าย: -฿${fmtMoney(r.byMethodOut?.[k] || 0)}</div>
              </div>
            `
              )
              .join('')}
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="card overflow-hidden">
              <div class="px-4 py-3 bg-emerald-50 border-b border-emerald-200 font-display font-semibold text-sm text-emerald-900">รายการรับเงินเข้า (${r.inflows.length} รายการ)</div>
              <table class="data-table">
                <thead><tr><th>เลขเอกสาร</th><th>ผู้จ่าย / แหล่งที่มา</th><th>ช่องทาง</th><th class="text-right">จำนวนเงิน</th></tr></thead>
                <tbody>
                  ${
                    r.inflows.length
                      ? r.inflows
                          .map(
                            (i) => `<tr><td class="font-semibold tabular-nums">${escapeHtml(i.docNo)}</td><td class="text-xs">${escapeHtml(i.partyName)}</td><td class="text-xs">${escapeHtml(PAYMENT_METHOD_LABELS[i.method] || i.method)}</td><td class="text-right tabular-nums font-semibold text-emerald-700">+฿${fmtMoney(i.amount)}</td></tr>`
                          )
                          .join('')
                      : '<tr><td colspan="4" class="text-center py-6 text-slate-400">ไม่มีรายรับในวันที่เลือก</td></tr>'
                  }
                </tbody>
              </table>
            </div>
            <div class="card overflow-hidden">
              <div class="px-4 py-3 bg-rose-50 border-b border-rose-200 font-display font-semibold text-sm text-rose-900">รายการจ่ายเงินออก (${r.outflows.length} รายการ)</div>
              <table class="data-table">
                <thead><tr><th>เลขเอกสาร</th><th>ผู้รับเงิน</th><th>ช่องทาง</th><th class="text-right">จำนวนเงิน</th></tr></thead>
                <tbody>
                  ${
                    r.outflows.length
                      ? r.outflows
                          .map(
                            (o) => `<tr><td class="font-semibold tabular-nums">${escapeHtml(o.docNo)}</td><td class="text-xs">${escapeHtml(o.partyName)}</td><td class="text-xs">${escapeHtml(PAYMENT_METHOD_LABELS[o.method] || o.method)}</td><td class="text-right tabular-nums font-semibold text-rose-700">-฿${fmtMoney(o.amount)}</td></tr>`
                          )
                          .join('')
                      : '<tr><td colspan="4" class="text-center py-6 text-slate-400">ไม่มีรายจ่ายในวันที่เลือก</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (tab === 'profit') {
      const res = await api.get('/api/accounting/unit-profit');
      if (seq !== reqSeq || tab !== 'profit') return;
      const { rows, totals } = res.data;
      resultsBox.innerHTML = `
        <div class="space-y-4">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="card p-4"><div class="text-xs text-slate-500">รายได้ขายรถรวม</div><div class="text-2xl font-display font-bold tabular-nums mt-1">฿${fmtMoney(totals.totalRevenue)}</div></div>
            <div class="card p-4"><div class="text-xs text-slate-500">ต้นทุนรถ + ปรับสภาพ + ชุดแต่งรวม</div><div class="text-2xl font-display font-bold tabular-nums mt-1 text-slate-700">฿${fmtMoney(totals.totalCost)}</div></div>
            <div class="card p-4 border-l-4 border-l-emerald-600"><div class="text-xs text-emerald-700 font-semibold">กำไรสุทธิรวม (Net Profit)</div><div class="text-2xl font-display font-bold tabular-nums mt-1 text-emerald-700">฿${fmtMoney(totals.netProfit)}</div></div>
          </div>
          <div class="card overflow-hidden">
            <div class="overflow-x-auto">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>เลขที่ใบที่ 3</th>
                    <th>ลูกค้า / รุ่นรถ</th>
                    <th class="text-right">ต้นทุนซื้อ</th>
                    <th class="text-right">ปรับสภาพ</th>
                    <th class="text-right">ชุดแต่ง</th>
                    <th class="text-right">ต้นทุนรวม</th>
                    <th class="text-right">รายได้สุทธิ</th>
                    <th class="text-right">กำไรสุทธิ</th>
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
                      <td>
                        <div class="font-semibold">${escapeHtml(r.vehicleLabel)}</div>
                        <div class="text-xs text-slate-500">${escapeHtml(r.customerName)} • ${escapeHtml(r.vin)}</div>
                      </td>
                      <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.purchaseCost)}</td>
                      <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.reconCost)}</td>
                      <td class="text-right tabular-nums text-xs">฿${fmtMoney(r.accessoryCost)}</td>
                      <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.totalCost)}</td>
                      <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.totalRevenue)}</td>
                      <td class="text-right tabular-nums font-bold ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(r.netProfit)}</td>
                    </tr>
                  `
                          )
                          .join('')
                      : '<tr><td colspan="8" class="text-center py-8 text-slate-400">ยังไม่มีข้อมูลกำไรรายคัน</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    resultsBox.querySelectorAll('[data-print-acc]').forEach((b) => {
      b.onclick = () => openPrintWindow(b.dataset.ptype, b.dataset.printAcc);
    });
    resultsBox.querySelectorAll('[data-settle]').forEach((b) => {
      b.onclick = () => openSettleModal(b.dataset.settle);
    });
    resultsBox.querySelectorAll('[data-void]').forEach((b) => {
      b.onclick = () => openVoidModal(b.dataset.void, b.dataset.docno);
    });

    resultsBox.querySelectorAll('[data-verify-deal]').forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await api.put(`/api/sales/${b.dataset.verifyDeal}/verify-settlement`);
          toast(r.message);
          load();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
    resultsBox.querySelectorAll('[data-issue-inv]').forEach((b) => {
      b.onclick = () => openDealInvoiceModal(b.dataset.issueInv, b.dataset.cond);
    });
    resultsBox.querySelectorAll('[data-print-stl]').forEach((b) => {
      b.onclick = () => openPrintWindow('SETTLEMENT', b.dataset.printStl);
    });

    refreshIcons();
  }

  function openCreateDocModal(defaultType) {
    openModal({
      title: defaultType === 'PAYMENT_VOUCHER' ? 'ออกใบสำคัญจ่าย (Payment Voucher)' : 'ออกใบกำกับภาษี / ใบเสร็จรับเงิน',
      size: 'md',
      bodyHtml: `
        <form id="acc-new-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="form-label">ประเภทเอกสาร</label>
              <select name="docType" class="input-field">
                <option value="TAX_INV_RECEIPT" ${defaultType === 'TAX_INV_RECEIPT' ? 'selected' : ''}>ใบกำกับภาษี/ใบเสร็จรับเงิน</option>
                <option value="PAYMENT_VOUCHER" ${defaultType === 'PAYMENT_VOUCHER' ? 'selected' : ''}>ใบสำคัญจ่าย (PV)</option>
                <option value="CREDIT_NOTE">ใบลดหนี้ (CN)</option>
              </select>
            </div>
            <div>
              <label class="form-label">โหมดภาษี VAT</label>
              <select name="vatMode" id="acc-vat-mode" class="input-field">
                <option value="INCLUSIVE">รวม VAT 7% (Inclusive)</option>
                <option value="EXCLUSIVE">แยก VAT 7% (Exclusive)</option>
                <option value="USED_MARGIN">VAT รถมือ 2 (คิดจากส่วนต่างกำไร)</option>
                <option value="NO_VAT" ${defaultType === 'PAYMENT_VOUCHER' ? 'selected' : ''}>ไม่มี VAT</option>
              </select>
            </div>
          </div>
          <div id="acc-costbasis-wrap" class="hidden p-3 rounded-lg bg-amber-50 border border-amber-200">
            <label class="form-label">ต้นทุนรับซื้อรถมือ 2 (Cost Basis สำหรับคำนวณ VAT ส่วนต่าง — บาท)</label>
            <input type="number" name="costBasis" min="0" step="0.01" value="0" class="input-field tabular-nums" />
          </div>
          <div><label class="form-label">ชื่อลูกค้า / ผู้รับเงิน / คู่ค้า *</label><input name="partyName" required class="input-field" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">เลขผู้เสียภาษี / บัตรประชาชน</label><input name="partyTaxId" class="input-field tabular-nums" /></div>
            <div><label class="form-label">ช่องทางชำระเงิน</label>
              <select name="paymentMethod" class="input-field">
                <option value="TRANSFER">โอนเงินธนาคาร</option>
                <option value="CASH">เงินสด</option>
                <option value="QR">QR PromptPay</option>
                <option value="CHEQUE">เช็คธนาคาร</option>
              </select>
            </div>
          </div>
          <div><label class="form-label">ที่อยู่</label><input name="partyAddress" class="input-field" /></div>
          <div class="grid grid-cols-3 gap-2">
            <div class="col-span-2"><label class="form-label">รายละเอียดรายการ *</label><input name="description" required class="input-field" /></div>
            <div><label class="form-label">จำนวนเงิน (บาท) *</label><input type="number" name="amount" required min="0" step="0.01" class="input-field tabular-nums" /></div>
          </div>
          <div><label class="form-label">หมายเหตุ</label><input name="note" class="input-field" /></div>
          <label class="flex items-center gap-2 text-xs font-semibold text-emerald-700"><input type="checkbox" name="markPaid" checked /> บันทึกสถานะชำระ/รับเงินแล้วทันที</label>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="acc-new-form" class="btn-primary">บันทึกและออกเอกสาร</button>
      `,
      onMount(overlay, close) {
        const vatSel = overlay.querySelector('#acc-vat-mode');
        const cbWrap = overlay.querySelector('#acc-costbasis-wrap');
        vatSel.onchange = () => cbWrap.classList.toggle('hidden', vatSel.value !== 'USED_MARGIN');

        overlay.querySelector('#acc-new-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const amt = Number(fd.get('amount'));
            const r = await api.post('/api/accounting', {
              docType: fd.get('docType'),
              vatMode: fd.get('vatMode'),
              costBasis: Number(fd.get('costBasis') || 0),
              partyName: fd.get('partyName'),
              partyTaxId: fd.get('partyTaxId'),
              partyAddress: fd.get('partyAddress'),
              paymentMethod: fd.get('paymentMethod'),
              markPaid: fd.get('markPaid') === 'on',
              note: fd.get('note'),
              items: [{ description: fd.get('description'), qty: 1, unitPrice: amt, amount: amt }],
            });
            toast(r.message);
            close();
            load();
            const ptype = r.data.docType === 'PAYMENT_VOUCHER' ? 'PAYMENT_VOUCHER' : 'TAX_INVOICE';
            openPrintWindow(ptype, r.data._id);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openDealInvoiceModal(dealId, cond) {
    openModal({
      title: 'ออกใบกำกับภาษี / ใบเสร็จรับเงินจากใบขายรถ',
      size: 'sm',
      bodyHtml: `
        <form id="deal-inv-form" class="space-y-3 text-sm">
          <div>
            <label class="form-label">โหมดการคำนวณ VAT 7%</label>
            <select name="vatMode" class="input-field">
              <option value="INCLUSIVE" ${cond === 'NEW' ? 'selected' : ''}>รวม VAT 7% (รถมือ 1 / มาตรฐาน)</option>
              <option value="USED_MARGIN" ${cond === 'USED' ? 'selected' : ''}>โหมด VAT รถมือ 2 (คิดจากส่วนต่างกำไร)</option>
              <option value="EXCLUSIVE">แยก VAT 7% เพิ่ม</option>
              <option value="NO_VAT">ไม่มี VAT</option>
            </select>
          </div>
          <div>
            <label class="form-label">ช่องทางชำระเงิน</label>
            <select name="paymentMethod" class="input-field">
              <option value="TRANSFER">โอนเงินธนาคาร / ไฟแนนซ์</option>
              <option value="CASH">เงินสด</option>
              <option value="QR">QR PromptPay</option>
            </select>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="deal-inv-form" class="btn-primary">ออกใบกำกับภาษี A4</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#deal-inv-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.post('/api/accounting/from-deal', {
              salesDealId: dealId,
              vatMode: fd.get('vatMode'),
              paymentMethod: fd.get('paymentMethod'),
            });
            toast(r.message);
            close();
            openPrintWindow('TAX_INVOICE', r.data._id);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function openSettleModal(id) {
    const res = await api.get(`/api/accounting/${id}`);
    const d = res.data;
    const rem = Math.max(0, d.grandTotal - d.paidAmount);
    openModal({
      title: `บันทึกรับ/จ่ายชำระเงิน — ${d.docNo}`,
      subtitle: `${DOC_TYPE_LABELS[d.docType]} • ${d.partyName} • คงค้าง ฿${fmtMoney(rem)}`,
      size: 'sm',
      bodyHtml: `
        <form id="settle-form" class="space-y-3 text-sm">
          <div><label class="form-label">จำนวนเงินที่รับ/จ่าย (บาท) *</label><input type="number" name="amount" value="${rem}" max="${rem}" min="0.01" step="0.01" required class="input-field tabular-nums" /></div>
          <div>
            <label class="form-label">ช่องทาง</label>
            <select name="method" class="input-field">
              <option value="TRANSFER">โอนเงินธนาคาร</option>
              <option value="CASH">เงินสด</option>
              <option value="QR">QR PromptPay</option>
              <option value="CHEQUE">เช็คธนาคาร</option>
            </select>
          </div>
          <div><label class="form-label">เลขอ้างอิงสลิป</label><input name="referenceNo" class="input-field" /></div>
          <div><label class="form-label">แนบสลิปหลักฐานชำระเงิน (ถ้ามี)</label><input type="file" id="stl-slip" accept="image/*,application/pdf" class="input-field text-xs py-1.5" /></div>
          ${
            d.docType === 'AP_SUPPLIER'
              ? `<label class="flex items-center gap-2 text-xs font-semibold text-[#1D4ED8]"><input type="checkbox" name="createPaymentVoucher" checked /> ออกใบสำคัญจ่าย (PV) อัตโนมัติพร้อมกัน</label>`
              : ''
          }
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="settle-form" class="btn-emerald">ยืนยันรับ/จ่ายเงิน</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#settle-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          let slipFileId = '';
          try {
            const slipInput = overlay.querySelector('#stl-slip');
            if (slipInput.files.length) {
              const up = await api.upload(
                slipInput.files,
                'ACCOUNTING',
                d.docNo,
                'สลิปหลักฐานชำระเงิน',
                'สลิปหลักฐานชำระเงิน'
              );
              slipFileId = up.data[0]?.fileId || '';
            }
            const r = await api.post(`/api/accounting/${id}/settlement`, {
              amount: Number(fd.get('amount')),
              method: fd.get('method'),
              referenceNo: fd.get('referenceNo'),
              slipFileId,
              createPaymentVoucher: fd.get('createPaymentVoucher') === 'on',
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

  function openVoidModal(id, docNo) {
    openModal({
      title: `ยกเลิกเอกสารทางการเงิน (VOID) — ${docNo}`,
      subtitle:
        user.role === 'MANAGEMENT'
          ? 'เอกสารจะไม่ถูกลบออกจากฐานข้อมูล แต่จะถูกประทับสถานะ VOID พร้อมบันทึก Audit Log'
          : 'คำขอยกเลิกเอกสารจะถูกส่งไปยังศูนย์อนุมัติฝ่ายบริหารเพื่อพิจารณา',
      size: 'sm',
      bodyHtml: `
        <form id="void-form" class="space-y-3">
          <div><label class="form-label">เหตุผลการยกเลิกเอกสาร (VOID) *</label><textarea name="reason" rows="3" required class="input-field" placeholder="เช่น ออกชื่อลูกค้าผิด / ยกเลิกบิลออกใหม่"></textarea></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
        <button type="submit" form="void-form" class="btn-rose">${user.role === 'MANAGEMENT' ? 'ยืนยัน VOID ทันที' : 'ส่งคำขออนุมัติ VOID'}</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#void-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const r = await api.put(`/api/accounting/${id}/void`, { reason: fd.get('reason') });
            toast(r.message, 'warning');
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
