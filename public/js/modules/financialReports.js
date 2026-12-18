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
import { toast, loadingState, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import { openGeneralLedgerModal, openJournalEntryModal } from './accountingCoa.js';
import { renderInfoTooltip } from '../components/uiKit.js';

const TH_OFFSET_MS = 7 * 60 * 60 * 1000;

const REG_LABELS = {
  PENDING_DOC: 'รอชุดจดทะเบียน',
  AT_DLT: 'ยื่นขนส่งแล้ว',
  REGISTERED: 'จดทะเบียนแล้ว',
  TRANSFER_IN_PROGRESS: 'กำลังดำเนินการโอน',
  COMPLETED: 'เรียบร้อย',
};

const GREENBOOK_LABELS = {
  NOT_RECEIVED: 'ยังไม่ได้รับเล่ม',
  IN_SAFE: 'อยู่ในตู้เซฟร้าน',
  AT_FINANCE: 'ส่งไฟแนนซ์แล้ว',
  AT_DLT: 'อยู่ที่ขนส่งฯ',
  HANDED_TO_CUSTOMER: 'ส่งมอบลูกค้าแล้ว',
};

function getTodayTh() {
  return new Date(Date.now() + TH_OFFSET_MS).toISOString().slice(0, 10);
}

function getCurrentMonthTh() {
  return getTodayTh().slice(0, 7);
}

function getMonthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    dateFrom: `${y}-${String(m).padStart(2, '0')}-01`,
    dateTo: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
  };
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

function fmtDateIsoTh(val) {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + TH_OFFSET_MS).toISOString().slice(0, 10);
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function renderFinancialReports(container, { initialTab = 'pnl' } = {}) {
  let rtab = initialTab; // 'pnl' | 'bs' | 'aging' | 'unit_profit' | 'finance_ar' | 'overdue_docs' | 'cash_drawings'
  const thisMonth = getMonthRange(getCurrentMonthTh());
  let pnlFilter = { dateFrom: thisMonth.dateFrom, dateTo: thisMonth.dateTo };
  let bsAsOf = getTodayTh();
  let agingBucket = 'ALL';
  let upFilter = { search: '', statusFilter: 'ALL', condition: '', saleType: '', dateFrom: '', dateTo: '' };
  let seq = 0;

  let lastPnl = null;
  let lastBs = null;
  let lastExec = null;

  const tabs = [
    { id: 'pnl', label: 'งบกำไรขาดทุน (P&L)', group: 'fin' },
    { id: 'bs', label: 'งบดุลย่อ', group: 'fin' },
    { id: 'aging', label: '1. รถค้าง / เงินจม', group: 'exec' },
    { id: 'unit_profit', label: '2. กำไรรายคัน', group: 'exec' },
    { id: 'finance_ar', label: '3. ไฟแนนซ์ค้างรับ', group: 'exec' },
    { id: 'overdue_docs', label: '4. ทะเบียน / โอนเล่ม', group: 'exec' },
    { id: 'cash_drawings', label: '5. เงินสด & เงินถอน', group: 'exec' },
  ];

  function renderShell() {
    container.innerHTML = `
      <div class="space-y-4">
        <div class="card p-3 flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold text-slate-400 uppercase px-2">งบการเงิน:</span>
          ${tabs
            .filter((t) => t.group === 'fin')
            .map(
              (t) => `
            <button type="button" data-frtab="${t.id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              rtab === t.id ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }">${t.label}</button>
          `
            )
            .join('')}
          <span class="h-5 w-px bg-slate-200 mx-1 hidden sm:inline-block"></span>
          <span class="text-[11px] font-bold text-slate-400 uppercase px-2">รายงานบริหาร 5 ชุด:</span>
          ${tabs
            .filter((t) => t.group === 'exec')
            .map(
              (t) => `
            <button type="button" data-frtab="${t.id}" class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              rtab === t.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }">${t.label}</button>
          `
            )
            .join('')}
        </div>
        <div id="fr-body"></div>
      </div>
    `;

    container.querySelectorAll('[data-frtab]').forEach((b) => {
      b.onclick = () => {
        rtab = b.dataset.frtab;
        renderShell();
        load();
      };
    });
    refreshIcons();
  }

  async function load() {
    const mySeq = ++seq;
    const body = container.querySelector('#fr-body');
    if (!body) return;
    const active = document.activeElement;
    const restoreId = active && body.contains(active) && active.id ? active.id : null;
    const restorePos = restoreId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    if (!restoreId) {
      body.innerHTML = `<div class="card">${loadingState('กำลังประมวลผลรายงาน...')}</div>`;
    }
    try {
      if (rtab === 'pnl') await renderPnl(mySeq, body);
      else if (rtab === 'bs') await renderBalanceSheet(mySeq, body);
      else await renderExecutive(mySeq, body);
      if (mySeq === seq) {
        refreshIcons();
        if (restoreId) {
          const el = body.querySelector(`#${restoreId}`);
          if (el) {
            el.focus();
            if (restorePos !== null && typeof el.setSelectionRange === 'function') {
              el.setSelectionRange(restorePos, restorePos);
            }
          }
        }
      }
    } catch (err) {
      if (mySeq !== seq) return;
      body.innerHTML = `<div class="card p-8 text-center text-rose-600 text-sm">${escapeHtml(err.message)}</div>`;
    }
  }

  async function renderPnl(mySeq, body) {
    const res = await api.get('/api/ledger/reports/pnl', pnlFilter);
    if (mySeq !== seq || rtab !== 'pnl') return;
    const d = res.data;
    lastPnl = d;
    const ch = d.revenue?.channelTotals || {};

    const lineRow = (r) => `
      <tr class="hover:bg-slate-50">
        <td class="w-24 tabular-nums text-xs"><button type="button" data-gl="${escapeHtml(r.code)}" class="text-[#1D4ED8] font-semibold hover:underline">${escapeHtml(r.code)}</button></td>
        <td class="text-slate-700">${escapeHtml(r.name)}</td>
        <td class="text-right tabular-nums w-36 font-medium ${r.amount < 0 ? 'text-rose-600' : ''}">฿${fmtMoney(r.amount)}</td>
      </tr>
    `;

    body.innerHTML = `
      <div class="space-y-4">
        <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="font-semibold text-slate-700">ช่วงวันที่:</span>
            <input type="date" id="pnl-from" value="${escapeHtml(pnlFilter.dateFrom)}" class="input-field w-36 text-xs" />
            <span>ถึง</span>
            <input type="date" id="pnl-to" value="${escapeHtml(pnlFilter.dateTo)}" class="input-field w-36 text-xs" />
            <button type="button" data-pnl-preset="today" class="btn-secondary btn-sm">วันนี้</button>
            <button type="button" data-pnl-preset="this_month" class="btn-secondary btn-sm">เดือนนี้</button>
            <button type="button" data-pnl-preset="prev_month" class="btn-secondary btn-sm">เดือนก่อน</button>
            <button type="button" data-pnl-preset="this_quarter" class="btn-secondary btn-sm">ไตรมาสนี้</button>
            <button type="button" data-pnl-preset="this_year" class="btn-secondary btn-sm">ปีนี้</button>
          </div>
          <div class="flex gap-2">
            <button type="button" id="pnl-csv" class="btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i> Excel</button>
            <button type="button" id="pnl-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ P&amp;L (A4)</button>
          </div>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div class="card p-4 border-l-4 border-l-[#1D4ED8]">
            <div class="text-slate-500 font-semibold">รายได้รวม</div>
            <div class="font-display text-xl font-bold text-[#1D4ED8] tabular-nums mt-1">฿${fmtMoney(d.revenue.totalRevenue)}</div>
          </div>
          <div class="card p-4 border-l-4 border-l-sky-500">
            <div class="text-slate-500 font-semibold">กำไรขั้นต้น (Gross Profit)</div>
            <div class="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">฿${fmtMoney(d.grossProfit)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">Gross Margin: <strong>${Number(d.grossMarginPct || 0).toFixed(2)}%</strong></div>
          </div>
          <div class="card p-4 border-l-4 border-l-rose-500">
            <div class="text-slate-500 font-semibold">ค่าใช้จ่ายดำเนินงาน (ขาย+บริหาร)</div>
            <div class="font-display text-xl font-bold text-rose-700 tabular-nums mt-1">฿${fmtMoney(d.expenses.totalOperatingExpenses)}</div>
          </div>
          <div class="card p-4 border-l-4 ${d.netProfit >= 0 ? 'border-l-emerald-600' : 'border-l-rose-600'}">
            <div class="${d.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'} font-semibold">กำไรสุทธิกิจการ (Net Profit)</div>
            <div class="font-display text-xl font-bold ${d.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'} tabular-nums mt-1">฿${fmtMoney(d.netProfit)}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">Net Margin: <strong>${Number(d.netMarginPct || 0).toFixed(2)}%</strong></div>
          </div>
        </div>

        <!-- Cash/Bank vs Finance Revenue Breakdown -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs tabular-nums">
          <div class="card p-3.5 bg-emerald-50/40 border-emerald-200">
            <div class="font-bold text-emerald-800 mb-1.5">สรุปรายได้แยกช่องทาง — เงินสด / โอนธนาคาร</div>
            <div class="grid grid-cols-3 gap-2">
              <div><span class="text-slate-500 block">รถมือ 1</span><strong>฿${fmtMoney(ch.cashAndBank?.newBikes || 0)}</strong></div>
              <div><span class="text-slate-500 block">รถมือ 2</span><strong>฿${fmtMoney(ch.cashAndBank?.usedBikes || 0)}</strong></div>
              <div><span class="text-slate-500 block">รวมทั้งหมด</span><strong class="text-emerald-700">฿${fmtMoney(ch.cashAndBank?.total || 0)}</strong></div>
            </div>
          </div>
          <div class="card p-3.5 bg-blue-50/40 border-blue-200">
            <div class="font-bold text-[#1D4ED8] mb-1.5">สรุปรายได้แยกช่องทาง — ผ่อนไฟแนนซ์</div>
            <div class="grid grid-cols-3 gap-2">
              <div><span class="text-slate-500 block">รถมือ 1</span><strong>฿${fmtMoney(ch.finance?.newBikes || 0)}</strong></div>
              <div><span class="text-slate-500 block">รถมือ 2</span><strong>฿${fmtMoney(ch.finance?.usedBikes || 0)}</strong></div>
              <div><span class="text-slate-500 block">รวมทั้งหมด</span><strong class="text-[#1D4ED8]">฿${fmtMoney(ch.finance?.total || 0)}</strong></div>
            </div>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="px-5 py-3 bg-slate-50 border-b border-slate-200 font-display font-semibold text-sm">
            งบกำไรขาดทุน (Profit &amp; Loss) • ${fmtDate(d.period.dateFrom)} – ${fmtDate(d.period.dateTo)}
          </div>
          <table class="data-table text-sm">
            <tbody>
              <tr class="bg-blue-50/50 font-bold text-[#1D4ED8]"><td colspan="3">1. รายได้จากการขายและบริการ</td></tr>
              ${d.revenue.salesRevenue.map(lineRow).join('')}
              ${d.revenue.financeIncome.map(lineRow).join('')}
              ${d.revenue.serviceRevenue.map(lineRow).join('')}
              <tr class="bg-slate-50 font-bold border-t border-slate-200"><td colspan="2" class="text-right">รวมรายได้ทั้งสิ้น</td><td class="text-right tabular-nums text-[#1D4ED8]">฿${fmtMoney(d.revenue.totalRevenue)}</td></tr>

              <tr class="bg-rose-50/40 font-bold text-rose-800"><td colspan="3">2. หัก ต้นทุนขาย (COGS)</td></tr>
              ${d.cogs.items.map(lineRow).join('')}
              <tr class="bg-slate-50 font-bold"><td colspan="2" class="text-right">รวมต้นทุนขาย</td><td class="text-right tabular-nums text-rose-700">-฿${fmtMoney(d.cogs.totalCogs)}</td></tr>
              <tr class="bg-sky-50 font-bold text-slate-900 border-y border-sky-200"><td colspan="2" class="text-right">กำไรขั้นต้น (Gross Profit — ${Number(d.grossMarginPct || 0).toFixed(2)}%)</td><td class="text-right tabular-nums">฿${fmtMoney(d.grossProfit)}</td></tr>

              <tr class="bg-amber-50/40 font-bold text-amber-900"><td colspan="3">3. หัก ค่าใช้จ่ายในการขาย (52xx)</td></tr>
              ${d.expenses.sellingExpenses.map(lineRow).join('')}
              <tr class="bg-slate-50 font-semibold"><td colspan="2" class="text-right">รวมค่าใช้จ่ายในการขาย</td><td class="text-right tabular-nums">-฿${fmtMoney(d.expenses.totalSellingExpenses)}</td></tr>

              <tr class="bg-amber-50/40 font-bold text-amber-900"><td colspan="3">4. หัก ค่าใช้จ่ายในการบริหาร (53xx)</td></tr>
              ${d.expenses.adminExpenses.map(lineRow).join('')}
              <tr class="bg-slate-50 font-semibold"><td colspan="2" class="text-right">รวมค่าใช้จ่ายในการบริหาร</td><td class="text-right tabular-nums">-฿${fmtMoney(d.expenses.totalAdminExpenses)}</td></tr>

              <tr class="${d.netProfit >= 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'} font-bold text-base border-t-2 border-slate-300">
                <td colspan="2" class="text-right">กำไรสุทธิของกิจการ (Net Profit — ${Number(d.netMarginPct || 0).toFixed(2)}%)</td>
                <td class="text-right tabular-nums">฿${fmtMoney(d.netProfit)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs flex flex-wrap justify-between gap-3 tabular-nums">
          <div class="flex items-center gap-1.5"><strong class="text-slate-800">หมายเหตุ (ไม่รวมในงบกำไรขาดทุน):</strong> เงินถอนใช้ส่วนตัวเจ้าของ (3201) ช่วงนี้: <strong class="text-slate-900">฿${fmtMoney(d.memo?.ownerDrawingsInPeriod || 0)}</strong> ${renderInfoTooltip('เงินที่เจ้าของเบิกไปใช้ส่วนตัวจะไปหักในหมวดเงินทุน (3201) ไม่นับเป็นค่าใช้จ่ายของร้าน เพื่อไม่ให้กำไรจริงของร้านผิดเพี้ยน')}</div>
          <div class="flex items-center gap-1.5">เงินจอง/มัดจำรับล่วงหน้า (2201): <strong class="text-amber-800">฿${fmtMoney(d.memo?.unearnedDepositsBalance || 0)}</strong> ${renderInfoTooltip('เงินจองและเงินมัดจำถือเป็นหนี้สิน (2201) จนกว่าจะส่งมอบรถจริง (ใบที่ 4) ระบบจึงจะล้างยอดไปรับรู้เป็นรายได้อัตโนมัติ')}</div>
        </div>
      </div>
    `;

    body.querySelector('#pnl-from').onchange = (e) => { pnlFilter.dateFrom = e.target.value; load(); };
    body.querySelector('#pnl-to').onchange = (e) => { pnlFilter.dateTo = e.target.value; load(); };
    body.querySelectorAll('[data-pnl-preset]').forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.pnlPreset;
        if (p === 'today') {
          const t = getTodayTh();
          pnlFilter = { dateFrom: t, dateTo: t };
        } else if (p === 'this_month') pnlFilter = getMonthRange(getCurrentMonthTh());
        else if (p === 'prev_month') pnlFilter = getMonthRange(shiftMonth(getCurrentMonthTh(), -1));
        else if (p === 'this_quarter') {
          const [y, m] = getCurrentMonthTh().split('-').map(Number);
          const qStart = Math.floor((m - 1) / 3) * 3 + 1;
          const qEnd = qStart + 2;
          const last = new Date(Date.UTC(y, qEnd, 0)).getUTCDate();
          pnlFilter = {
            dateFrom: `${y}-${String(qStart).padStart(2, '0')}-01`,
            dateTo: `${y}-${String(qEnd).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
          };
        } else if (p === 'this_year') {
          const y = getTodayTh().slice(0, 4);
          pnlFilter = { dateFrom: `${y}-01-01`, dateTo: `${y}-12-31` };
        }
        load();
      };
    });
    body.querySelector('#pnl-print').onclick = () =>
      openPrintWindow('PNL', '', `dateFrom=${encodeURIComponent(pnlFilter.dateFrom)}&dateTo=${encodeURIComponent(pnlFilter.dateTo)}`);
    body.querySelector('#pnl-csv').onclick = () => {
      if (!lastPnl) return;
      const out = [
        ...lastPnl.revenue.salesRevenue.map((r) => ['รายได้ขาย', r.code, r.name, r.amount.toFixed(2)]),
        ...lastPnl.revenue.financeIncome.map((r) => ['รายได้ไฟแนนซ์', r.code, r.name, r.amount.toFixed(2)]),
        ...lastPnl.revenue.serviceRevenue.map((r) => ['รายได้บริการ', r.code, r.name, r.amount.toFixed(2)]),
        ['รวมรายได้', '', '', lastPnl.revenue.totalRevenue.toFixed(2)],
        ...lastPnl.cogs.items.map((r) => ['ต้นทุนขาย', r.code, r.name, r.amount.toFixed(2)]),
        ['กำไรขั้นต้น', '', '', lastPnl.grossProfit.toFixed(2)],
        ...lastPnl.expenses.sellingExpenses.map((r) => ['ค่าใช้จ่ายขาย', r.code, r.name, r.amount.toFixed(2)]),
        ...lastPnl.expenses.adminExpenses.map((r) => ['ค่าใช้จ่ายบริหาร', r.code, r.name, r.amount.toFixed(2)]),
        ['กำไรสุทธิ', '', '', lastPnl.netProfit.toFixed(2)],
        ['หมายเหตุ: เงินถอนส่วนตัว (ไม่หัก P&L)', '3201', 'เงินถอนใช้ส่วนตัวเจ้าของ', (lastPnl.memo?.ownerDrawingsInPeriod || 0).toFixed(2)],
      ];
      downloadCsv(`BW_MOTOR_PNL_${pnlFilter.dateFrom}_${pnlFilter.dateTo}.csv`, ['หมวด', 'รหัสบัญชี', 'ชื่อบัญชี', 'จำนวนเงิน'], out);
      toast('ส่งออกงบกำไรขาดทุนเรียบร้อยแล้ว');
    };
    body.querySelectorAll('[data-gl]').forEach((b) => {
      b.onclick = () => openGeneralLedgerModal(b.dataset.gl, { onChanged: load });
    });
  }

  async function renderBalanceSheet(mySeq, body) {
    const res = await api.get('/api/ledger/reports/balance-sheet', { asOf: bsAsOf });
    if (mySeq !== seq || rtab !== 'bs') return;
    const d = res.data;
    lastBs = d;
    const cs = d.cashSummary || {};

    const bsRow = (r, isNeg = false) => `
      <tr>
        <td class="w-20 text-xs tabular-nums"><button type="button" data-gl="${escapeHtml(r.code)}" class="text-[#1D4ED8] font-semibold hover:underline">${escapeHtml(r.code)}</button></td>
        <td class="text-sm text-slate-700">${escapeHtml(r.name)}</td>
        <td class="text-right tabular-nums text-sm font-medium ${isNeg ? 'text-purple-700' : ''}">${isNeg ? '-' : ''}฿${fmtMoney(r.amount)}</td>
      </tr>
    `;

    body.innerHTML = `
      <div class="space-y-4">
        <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs">
            <span class="font-semibold text-slate-700">งบดุลย่อ ณ วันที่:</span>
            <input type="date" id="bs-asof" value="${escapeHtml(bsAsOf)}" class="input-field w-40 text-xs" />
            <button type="button" id="bs-today" class="btn-secondary btn-sm">วันนี้</button>
          </div>
          <div class="flex gap-2">
            <button type="button" id="bs-csv" class="btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i> Excel</button>
            <button type="button" id="bs-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์งบดุล (A4)</button>
          </div>
        </div>

        <div class="p-3 rounded-xl border text-xs font-bold flex flex-wrap justify-between gap-2 tabular-nums ${
          d.isBalanced ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-300 text-rose-800'
        }">
          <span>${d.isBalanced ? '✓ สมการบัญชีสมดุล: สินทรัพย์ = หนี้สิน + ส่วนของเจ้าของ' : `⚠ ตรวจพบผลต่างสมการบัญชี ฿${fmtMoney(d.difference)}`}</span>
          <span>สินทรัพย์ ฿${fmtMoney(d.assets.totalAssets)} = หนี้สิน ฿${fmtMoney(d.liabilities.totalLiabilities)} + ทุน ฿${fmtMoney(d.equity.totalEquity)}</span>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div class="card p-3"><div class="text-slate-500">เงินสด (1101)</div><div class="font-display text-lg font-bold mt-0.5">฿${fmtMoney(cs.cash1101)}</div></div>
          <div class="card p-3"><div class="text-slate-500">เงินฝากธนาคาร (1102)</div><div class="font-display text-lg font-bold mt-0.5">฿${fmtMoney(cs.bank1102)}</div></div>
          <div class="card p-3"><div class="text-slate-500">หัก เงินจองลูกค้า (2201)</div><div class="font-display text-lg font-bold text-amber-700 mt-0.5">-฿${fmtMoney(cs.deposits2201)}</div></div>
          <div class="card p-3 border-l-4 border-l-[#1D4ED8]"><div class="text-[#1D4ED8] font-semibold">เงินสดสุทธิใช้ได้จริง</div><div class="font-display text-lg font-bold text-[#1D4ED8] mt-0.5">฿${fmtMoney(cs.freeCashAfterDeposits)}</div></div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="card overflow-hidden">
            <div class="px-4 py-3 bg-emerald-50 border-b border-emerald-200 font-display font-bold text-sm text-emerald-900">ฝั่งสินทรัพย์ (Assets)</div>
            <table class="data-table">
              <tbody>
                <tr class="bg-slate-50 text-xs font-bold text-slate-600"><td colspan="3">สินทรัพย์หมุนเวียน</td></tr>
                ${d.assets.currentAssets.map((r) => bsRow(r)).join('')}
                <tr class="bg-slate-50 text-xs font-bold text-slate-600"><td colspan="3">สินค้าคงเหลือ (สต็อก)</td></tr>
                ${d.assets.inventoryAssets.map((r) => bsRow(r)).join('')}
              </tbody>
              <tfoot>
                <tr class="bg-emerald-50 font-bold border-t-2 border-emerald-200">
                  <td colspan="2" class="text-right px-3 py-2.5">รวมสินทรัพย์ทั้งสิ้น</td>
                  <td class="text-right px-3 py-2.5 tabular-nums text-emerald-900">฿${fmtMoney(d.assets.totalAssets)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div class="card overflow-hidden">
            <div class="px-4 py-3 bg-sky-50 border-b border-sky-200 font-display font-bold text-sm text-sky-900">ฝั่งหนี้สินและส่วนของเจ้าของ (Liabilities &amp; Equity)</div>
            <table class="data-table">
              <tbody>
                <tr class="bg-amber-50/50 text-xs font-bold text-amber-900"><td colspan="3">หนี้สิน (Liabilities)</td></tr>
                ${d.liabilities.items.map((r) => bsRow(r)).join('')}
                <tr class="bg-slate-50 font-bold text-xs"><td colspan="2" class="text-right">รวมหนี้สิน</td><td class="text-right tabular-nums">฿${fmtMoney(d.liabilities.totalLiabilities)}</td></tr>

                <tr class="bg-purple-50/50 text-xs font-bold text-purple-900"><td colspan="3">ส่วนของเจ้าของ (Equity)</td></tr>
                ${d.equity.capitalRows.map((r) => bsRow(r)).join('')}
                ${d.equity.drawingRows.map((r) => bsRow(r, true)).join('')}
                <tr>
                  <td class="text-xs text-slate-400">กำไรสะสม</td>
                  <td class="text-sm text-slate-700">กำไร (ขาดทุน) สะสมสุทธิ</td>
                  <td class="text-right tabular-nums text-sm font-semibold ${d.equity.retainedEarnings >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(d.equity.retainedEarnings)}</td>
                </tr>
                <tr class="bg-slate-50 font-bold text-xs"><td colspan="2" class="text-right">รวมส่วนของเจ้าของ</td><td class="text-right tabular-nums">฿${fmtMoney(d.equity.totalEquity)}</td></tr>
              </tbody>
              <tfoot>
                <tr class="bg-sky-50 font-bold border-t-2 border-sky-200">
                  <td colspan="2" class="text-right px-3 py-2.5">รวมหนี้สินและส่วนของเจ้าของ</td>
                  <td class="text-right px-3 py-2.5 tabular-nums text-sky-900">฿${fmtMoney(d.totalLiabilitiesAndEquity)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    `;

    body.querySelector('#bs-asof').onchange = (e) => { bsAsOf = e.target.value || getTodayTh(); load(); };
    body.querySelector('#bs-today').onclick = () => { bsAsOf = getTodayTh(); load(); };
    body.querySelector('#bs-print').onclick = () => openPrintWindow('BALANCE_SHEET', '', `asOf=${encodeURIComponent(bsAsOf)}`);
    body.querySelector('#bs-csv').onclick = () => {
      if (!lastBs) return;
      const out = [
        ...lastBs.assets.currentAssets.map((r) => ['สินทรัพย์', r.code, r.name, r.amount.toFixed(2)]),
        ...lastBs.assets.inventoryAssets.map((r) => ['สินค้าคงเหลือ', r.code, r.name, r.amount.toFixed(2)]),
        ['รวมสินทรัพย์', '', '', lastBs.assets.totalAssets.toFixed(2)],
        ...lastBs.liabilities.items.map((r) => ['หนี้สิน', r.code, r.name, r.amount.toFixed(2)]),
        ['รวมหนี้สิน', '', '', lastBs.liabilities.totalLiabilities.toFixed(2)],
        ...lastBs.equity.capitalRows.map((r) => ['เงินทุน', r.code, r.name, r.amount.toFixed(2)]),
        ...lastBs.equity.drawingRows.map((r) => ['เงินถอนส่วนตัว', r.code, r.name, (-r.amount).toFixed(2)]),
        ['กำไรสะสม', '', 'กำไร(ขาดทุน)สะสมสุทธิ', lastBs.equity.retainedEarnings.toFixed(2)],
        ['รวมหนี้สิน+ทุน', '', '', lastBs.totalLiabilitiesAndEquity.toFixed(2)],
      ];
      downloadCsv(`BW_MOTOR_BalanceSheet_${bsAsOf}.csv`, ['หมวด', 'รหัสบัญชี', 'ชื่อบัญชี', 'ยอดคงเหลือ'], out);
      toast('ส่งออกงบดุลย่อเรียบร้อยแล้ว');
    };
    body.querySelectorAll('[data-gl]').forEach((b) => {
      b.onclick = () => openGeneralLedgerModal(b.dataset.gl, { onChanged: load });
    });
  }

  async function renderExecutive(mySeq, body) {
    const res = await api.get('/api/ledger/reports/executive', upFilter);
    if (mySeq !== seq) return;
    const exec = res.data;
    lastExec = exec;

    if (rtab === 'aging') {
      const { rows, totals: t } = exec.agingStock;
      const filtered = rows.filter((r) => {
        if (agingBucket === '30+') return r.agingDays > 30;
        if (agingBucket === '60+') return r.agingDays > 60;
        if (agingBucket === '90+') return r.agingDays > 90;
        return true;
      });
      body.innerHTML = `
        <div class="space-y-4">
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div class="card p-4 border-l-4 border-l-rose-600"><div class="text-rose-700 font-semibold">เงินจมรวมทั้งหมด (รถ + อะไหล่)</div><div class="font-display text-xl font-bold text-rose-700 mt-1">฿${fmtMoney(t.totalCapitalTiedUp)}</div></div>
            <div class="card p-4"><div class="text-slate-500 font-semibold">เงินจมในรถ (${fmtInt(t.vehicleCount)} คัน)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(t.vehicleCapitalTiedUp)}</div><div class="text-[11px] text-slate-400">มือ 1: ${t.newCount} • มือ 2: ${t.usedCount}</div></div>
            <div class="card p-4"><div class="text-slate-500 font-semibold">เงินจมในอะไหล่ (${fmtInt(t.partsSkuCount)} SKU)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(t.partsCapitalTiedUp)}</div></div>
            <div class="card p-4"><div class="text-slate-500 font-semibold">รถค้างสต็อก &gt;30 / &gt;60 / &gt;90 วัน</div><div class="font-display text-xl font-bold text-amber-700 mt-1">${t.over30Count} / ${t.over60Count} / ${t.over90Count} คัน</div><div class="text-[11px] text-slate-400">จม &gt;30 วัน: ฿${fmtMoney(t.over30Capital)}</div></div>
          </div>
          <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap gap-1.5">
              ${[['ALL', `ทั้งหมด (${rows.length})`], ['30+', `>30 วัน (${t.over30Count})`], ['60+', `>60 วัน (${t.over60Count})`], ['90+', `>90 วัน (${t.over90Count})`]]
                .map(([k, l]) => `<button type="button" data-ab="${k}" class="px-3 py-1 rounded-full text-xs font-semibold border ${agingBucket === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}">${l}</button>`)
                .join('')}
            </div>
            <div class="flex gap-2">
              <button type="button" id="ag-csv" class="btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i> Excel</button>
              <button type="button" id="ag-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ A4</button>
            </div>
          </div>
          <div class="card overflow-hidden">
            <div class="overflow-x-auto">
              <table class="data-table text-xs">
                <thead><tr><th>รุ่นรถ / VIN</th><th>สภาพ / สถานะ</th><th>วันที่รับเข้า</th><th class="text-right">จอดค้าง</th><th class="text-right">ทุนซื้อ</th><th class="text-right">เก็บงาน/ชุดแต่ง</th><th class="text-right">เงินจมรวม</th><th class="text-right">ราคาตั้งขาย</th></tr></thead>
                <tbody>
                  ${
                    filtered.length
                      ? filtered
                          .map((r) => {
                            const pillCls = r.agingDays > 90 ? 'bg-rose-100 text-rose-800 border-rose-300' : r.agingDays > 60 ? 'bg-orange-100 text-orange-800 border-orange-300' : r.agingDays > 30 ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-slate-100 text-slate-600 border-slate-200';
                            return `
                    <tr>
                      <td><div class="font-semibold text-slate-900">${escapeHtml(r.label)}</div><div class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(r.vin)} ${r.licensePlate ? '• ' + escapeHtml(r.licensePlate) : ''}</div></td>
                      <td>${escapeHtml(DOC_TYPE_LABELS[r.condition] || r.condition)} ${statusBadge(r.status)}</td>
                      <td class="tabular-nums">${fmtDate(r.receivedAt)}</td>
                      <td class="text-right tabular-nums"><span class="px-2 py-0.5 rounded-full font-bold border ${pillCls}">${r.agingDays} วัน</span></td>
                      <td class="text-right tabular-nums">฿${fmtMoney(r.purchaseCost)}</td>
                      <td class="text-right tabular-nums">฿${fmtMoney(r.reconCost)}</td>
                      <td class="text-right tabular-nums font-bold text-slate-900">฿${fmtMoney(r.totalCost)}</td>
                      <td class="text-right tabular-nums">฿${fmtMoney(r.sellingPrice)}</td>
                    </tr>`;
                          })
                          .join('')
                      : '<tr><td colspan="8" class="text-center py-8 text-slate-400">ไม่มีรถตามช่วงอายุสต็อกที่เลือก</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
      body.querySelectorAll('[data-ab]').forEach((b) => { b.onclick = () => { agingBucket = b.dataset.ab; load(); }; });
      body.querySelector('#ag-print').onclick = () => openPrintWindow('EXEC_REPORT', '', `section=aging`);
      body.querySelector('#ag-csv').onclick = () => {
        downloadCsv(`BW_MOTOR_AgingStock_${getTodayTh()}.csv`, ['รุ่นรถ', 'VIN', 'สภาพ', 'สถานะ', 'วันที่รับเข้า', 'ค้าง(วัน)', 'ทุนซื้อ', 'เก็บงาน', 'เงินจมรวม', 'ราคาตั้งขาย'], filtered.map((r) => [r.label, r.vin, DOC_TYPE_LABELS[r.condition], r.status, fmtDateIsoTh(r.receivedAt), r.agingDays, r.purchaseCost.toFixed(2), r.reconCost.toFixed(2), r.totalCost.toFixed(2), r.sellingPrice.toFixed(2)]));
        toast('ส่งออกรายงานรถค้างสต็อกเรียบร้อยแล้ว');
      };
      return;
    }

    if (rtab === 'unit_profit') {
      const { rows, totals: t } = exec.unitProfit;
      body.innerHTML = `
        <div class="space-y-4">
          <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <input id="up-search" type="search" value="${escapeHtml(upFilter.search)}" placeholder="ค้นหาใบขาย, ลูกค้า, รุ่นรถ, VIN..." class="input-field w-56" />
              <select id="up-status" class="input-field w-36">
                <option value="ALL" ${upFilter.statusFilter === 'ALL' ? 'selected' : ''}>ทั้งหมด (ไม่ยกเลิก)</option>
                <option value="COMPLETED" ${upFilter.statusFilter === 'COMPLETED' ? 'selected' : ''}>ส่งมอบแล้ว</option>
                <option value="ACTIVE" ${upFilter.statusFilter === 'ACTIVE' ? 'selected' : ''}>กำลังดำเนินการ</option>
              </select>
              <select id="up-cond" class="input-field w-28">
                <option value="">มือ 1 &amp; 2</option>
                <option value="NEW" ${upFilter.condition === 'NEW' ? 'selected' : ''}>มือ 1</option>
                <option value="USED" ${upFilter.condition === 'USED' ? 'selected' : ''}>มือ 2</option>
              </select>
              <select id="up-type" class="input-field w-32">
                <option value="">สด &amp; ผ่อน</option>
                <option value="CASH" ${upFilter.saleType === 'CASH' ? 'selected' : ''}>เงินสด</option>
                <option value="FINANCE" ${upFilter.saleType === 'FINANCE' ? 'selected' : ''}>ผ่อนไฟแนนซ์</option>
              </select>
              <input id="up-from" type="date" value="${escapeHtml(upFilter.dateFrom)}" class="input-field w-36 text-xs" />
              <input id="up-to" type="date" value="${escapeHtml(upFilter.dateTo)}" class="input-field w-36 text-xs" />
            </div>
            <div class="flex gap-2">
              <button type="button" id="up-csv" class="btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i> Excel</button>
              <button type="button" id="up-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ A4</button>
            </div>
          </div>
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div class="card p-4"><div class="text-slate-500">รายได้ขาย + ค่าคอมไฟแนนซ์ (${t.count} คัน)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(t.totalIncome)}</div><div class="text-[11px] text-slate-400">ค่าคอม 4201: ฿${fmtMoney(t.financeCommission)}</div></div>
            <div class="card p-4"><div class="text-slate-500">ต้นทุนรวม (รวมของแถม/คอมขาย)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(t.totalCostAll)}</div><div class="text-[11px] text-slate-400">ของแถม+คอมขาย: ฿${fmtMoney(t.freebieCost + t.salesCommCost)}</div></div>
            <div class="card p-4 border-l-4 ${t.netProfit >= 0 ? 'border-l-emerald-600' : 'border-l-rose-600'}"><div class="font-semibold ${t.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">กำไรสุทธิรวมรายคัน</div><div class="font-display text-xl font-bold ${t.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'} mt-1">฿${fmtMoney(t.netProfit)}</div>${t.lossCount > 0 ? `<div class="text-[11px] text-rose-600 font-semibold">ขาดทุน ${t.lossCount} คัน</div>` : ''}</div>
            <div class="card p-4"><div class="text-slate-500">เฉลี่ยกำไร/คัน &amp; Margin</div><div class="font-display text-xl font-bold text-[#1D4ED8] mt-1">฿${fmtMoney(t.avgProfit)}</div><div class="text-[11px] text-slate-400">เฉลี่ย ${Number(t.avgMarginPct || 0).toFixed(2)}%</div></div>
          </div>
          <div class="card overflow-hidden">
            <div class="overflow-x-auto">
              <table class="data-table text-xs">
                <thead><tr><th>ใบขาย / วันที่</th><th>รุ่นรถ / ลูกค้า</th><th class="text-right">ทุนซื้อ</th><th class="text-right">เก็บงาน/ชุดแต่ง</th><th class="text-right">ของแถม/คอมขาย</th><th class="text-right">ต้นทุนรวม</th><th class="text-right">ราคาขาย</th><th class="text-right">ค่าคอม 4201</th><th class="text-right">กำไรสุทธิ</th><th class="text-right">%</th></tr></thead>
                <tbody>
                  ${
                    rows.length
                      ? rows
                          .map((r) => `
                    <tr class="${r.netProfit < 0 ? 'bg-rose-50/30' : ''}">
                      <td class="whitespace-nowrap"><div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(r.docNo)}</div><div class="text-[11px] text-slate-400">${fmtDate(r.createdAt)} • ${escapeHtml(DOC_TYPE_LABELS[r.saleType] || r.saleType)}</div></td>
                      <td><div class="font-semibold text-slate-900">${escapeHtml(r.vehicleLabel)} <span class="text-[10px] px-1 rounded bg-slate-100">${escapeHtml(DOC_TYPE_LABELS[r.condition])}</span></div><div class="text-[11px] text-slate-500">${escapeHtml(r.customerName)} • ${escapeHtml(r.vin)}</div></td>
                      <td class="text-right tabular-nums">฿${fmtMoney(r.purchaseCost)}</td>
                      <td class="text-right tabular-nums">฿${fmtMoney(r.reconCost + r.accessoryCost + r.otherCost)}</td>
                      <td class="text-right tabular-nums text-amber-700">฿${fmtMoney(r.freebieCost + r.salesCommCost)}</td>
                      <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.totalCostAll)}</td>
                      <td class="text-right tabular-nums font-medium">฿${fmtMoney(r.saleRevenue)}</td>
                      <td class="text-right tabular-nums text-[#1D4ED8]">${r.financeCommission > 0 ? '+฿' + fmtMoney(r.financeCommission) : '-'}</td>
                      <td class="text-right tabular-nums font-bold ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}">฿${fmtMoney(r.netProfit)}</td>
                      <td class="text-right tabular-nums font-bold ${r.marginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${Number(r.marginPct || 0).toFixed(1)}%</td>
                    </tr>`)
                          .join('')
                      : '<tr><td colspan="10" class="text-center py-8 text-slate-400">ไม่พบข้อมูลกำไรรายคัน</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
      bindLiveSearch(body.querySelector('#up-search'), (v) => { upFilter.search = v; load(); });
      const bSel = (id, k) => body.querySelector(`#${id}`)?.addEventListener('change', (e) => { upFilter[k] = e.target.value; load(); });
      bSel('up-status', 'statusFilter');
      bSel('up-cond', 'condition');
      bSel('up-type', 'saleType');
      bSel('up-from', 'dateFrom');
      bSel('up-to', 'dateTo');
      body.querySelector('#up-print').onclick = () => {
        const qs = new URLSearchParams({ section: 'unit_profit', ...upFilter }).toString();
        openPrintWindow('EXEC_REPORT', '', qs);
      };
      body.querySelector('#up-csv').onclick = () => {
        downloadCsv(`BW_MOTOR_UnitProfit_${getTodayTh()}.csv`, ['ใบขาย', 'วันที่', 'รุ่นรถ', 'VIN', 'ลูกค้า', 'ทุนซื้อ', 'เก็บงาน/ชุดแต่ง', 'ของแถม/คอมขาย', 'ต้นทุนรวม', 'ราคาขาย', 'ค่าคอมไฟแนนซ์', 'กำไรสุทธิ', '%'], rows.map((r) => [r.docNo, fmtDateIsoTh(r.createdAt), r.vehicleLabel, r.vin, r.customerName, r.purchaseCost.toFixed(2), (r.reconCost + r.accessoryCost + r.otherCost).toFixed(2), (r.freebieCost + r.salesCommCost).toFixed(2), r.totalCostAll.toFixed(2), r.saleRevenue.toFixed(2), r.financeCommission.toFixed(2), r.netProfit.toFixed(2), `${r.marginPct}%`]));
        toast('ส่งออกรายงานกำไรรายคันเรียบร้อยแล้ว');
      };
      return;
    }

    if (rtab === 'finance_ar') {
      const { rows, byCompany, totals: t } = exec.financeArAging;
      body.innerHTML = `
        <div class="space-y-4">
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div class="card p-4 border-l-4 border-l-[#1D4ED8]"><div class="text-[#1D4ED8] font-semibold">ยอดไฟแนนซ์ค้างรับทั้งหมด (${t.count} ใบ)</div><div class="font-display text-xl font-bold text-[#1D4ED8] mt-1">฿${fmtMoney(t.totalOutstanding)}</div></div>
            <div class="card p-4 border-l-4 border-l-rose-600"><div class="text-rose-700 font-semibold">เกินกำหนดชำระ (${t.overdueCount} ใบ)</div><div class="font-display text-xl font-bold text-rose-700 mt-1">฿${fmtMoney(t.overdueAmount)}</div></div>
            <div class="card p-4"><div class="text-slate-500 font-semibold">รอโอนนานกว่า 14 วัน</div><div class="font-display text-xl font-bold text-amber-700 mt-1">${t.over14Count} ใบ</div></div>
            <div class="card p-4 flex items-center justify-end gap-2">
              <button type="button" id="far-csv" class="btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i> Excel</button>
              <button type="button" id="far-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ A4</button>
            </div>
          </div>
          ${byCompany.length ? `<div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">${byCompany.map((c) => `<div class="card p-3"><div class="font-bold text-slate-800 truncate">${escapeHtml(c.company)}</div><div class="text-base font-bold text-[#1D4ED8] mt-0.5">฿${fmtMoney(c.outstanding)}</div><div class="text-[11px] text-slate-500">${c.count} ใบ${c.overdueCount ? ` • <span class="text-rose-600 font-semibold">เกินกำหนด ${c.overdueCount}</span>` : ''}</div></div>`).join('')}</div>` : ''}
          <div class="card overflow-hidden">
            <table class="data-table text-xs">
              <thead><tr><th>เลขที่ AR</th><th>บริษัทไฟแนนซ์</th><th>อ้างอิงใบขาย / ส่งมอบ</th><th>วันที่ส่งมอบ</th><th>ครบกำหนด</th><th class="text-right">รอโอน</th><th class="text-right">ยอดตั้งเบิก</th><th class="text-right">ค้างรับ</th></tr></thead>
              <tbody>
                ${
                  rows.length
                    ? rows.map((r) => `
                  <tr class="${r.daysOverdue > 0 ? 'bg-rose-50/30' : ''}">
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(r.docNo)}</td>
                    <td class="font-medium">${escapeHtml(r.partyName)}</td>
                    <td class="tabular-nums text-slate-500">${escapeHtml(r.refDocNo)}</td>
                    <td class="tabular-nums">${fmtDate(r.issueDate)}</td>
                    <td class="tabular-nums ${r.daysOverdue > 0 ? 'text-rose-600 font-bold' : ''}">${r.dueDate ? fmtDate(r.dueDate) : '-'}${r.daysOverdue > 0 ? ` (เกิน ${r.daysOverdue} วัน)` : ''}</td>
                    <td class="text-right tabular-nums"><span class="px-2 py-0.5 rounded-full font-bold ${r.daysWaiting > 14 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}">${r.daysWaiting} วัน</span></td>
                    <td class="text-right tabular-nums">฿${fmtMoney(r.grandTotal)}</td>
                    <td class="text-right tabular-nums font-bold text-rose-700">฿${fmtMoney(r.remaining)}</td>
                  </tr>`).join('')
                    : '<tr><td colspan="8" class="text-center py-8 text-slate-400">ไม่มียอดไฟแนนซ์ค้างรับ</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
      body.querySelector('#far-print').onclick = () => openPrintWindow('EXEC_REPORT', '', `section=finance_ar`);
      body.querySelector('#far-csv').onclick = () => {
        downloadCsv(`BW_MOTOR_FinanceAR_${getTodayTh()}.csv`, ['เลขที่ AR', 'ไฟแนนซ์', 'อ้างอิง', 'วันที่ตั้งเบิก', 'ครบกำหนด', 'รอโอน(วัน)', 'ยอดตั้งเบิก', 'รับแล้ว', 'ค้างรับ'], rows.map((r) => [r.docNo, r.partyName, r.refDocNo, fmtDateIsoTh(r.issueDate), fmtDateIsoTh(r.dueDate), r.daysWaiting, r.grandTotal.toFixed(2), r.paidAmount.toFixed(2), r.remaining.toFixed(2)]));
        toast('ส่งออกรายงานไฟแนนซ์ค้างรับเรียบร้อยแล้ว');
      };
      return;
    }

    if (rtab === 'overdue_docs') {
      const { pendingTransfers, expiringPolicies, totals: t } = exec.overdueDocs;
      body.innerHTML = `
        <div class="space-y-4">
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div class="card p-4"><div class="text-slate-500 font-semibold">รอป้ายขาว / โอนเล่มทั้งหมด</div><div class="font-display text-xl font-bold mt-1">${t.pendingCount} คัน</div></div>
            <div class="card p-4 border-l-4 border-l-rose-600"><div class="text-rose-700 font-semibold">เกิน 30 วันหลังส่งมอบ</div><div class="font-display text-xl font-bold text-rose-700 mt-1">${t.over30Count} คัน</div></div>
            <div class="card p-4 border-l-4 border-l-amber-500"><div class="text-amber-700 font-semibold">15–30 วันหลังส่งมอบ</div><div class="font-display text-xl font-bold text-amber-700 mt-1">${t.over15Count} คัน</div></div>
            <div class="card p-4 flex items-center justify-between">
              <div><div class="text-slate-500 font-semibold">พ.ร.บ./ประกันใกล้หมด</div><div class="font-display text-xl font-bold text-slate-900 mt-1">${t.expiringPrbCount} คัน</div></div>
              <button type="button" id="od-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> A4</button>
            </div>
          </div>
          <div class="card overflow-hidden">
            <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-display font-semibold text-sm">รถที่ส่งมอบแล้ว — ยังไม่เสร็จสิ้นทะเบียน/โอนเล่มเขียว (${pendingTransfers.length})</div>
            <div class="overflow-x-auto">
              <table class="data-table text-xs">
                <thead><tr><th>รุ่นรถ / VIN / ทะเบียน</th><th>ลูกค้า / เบอร์โทร</th><th>ใบส่งมอบ / วันที่</th><th class="text-right">ผ่านมาแล้ว</th><th>สถานะทะเบียน</th><th>ที่อยู่เล่มเขียว</th></tr></thead>
                <tbody>
                  ${
                    pendingTransfers.length
                      ? pendingTransfers.map((r) => `
                    <tr class="${r.severity === 'HIGH' ? 'bg-rose-50/30' : r.severity === 'MEDIUM' ? 'bg-amber-50/30' : ''}">
                      <td><div class="font-semibold">${escapeHtml(r.vehicleLabel)}</div><div class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(r.vin)} • ${escapeHtml(r.licensePlate)}</div></td>
                      <td><div class="font-medium">${escapeHtml(r.customerName)}</div><div class="text-[11px] text-slate-400 tabular-nums">${escapeHtml(r.customerPhone || '-')}</div></td>
                      <td class="tabular-nums">${escapeHtml(r.deliveryDocNo)} • ${fmtDate(r.deliveryDate)}</td>
                      <td class="text-right tabular-nums"><span class="px-2 py-0.5 rounded-full font-bold ${r.severity === 'HIGH' ? 'bg-rose-100 text-rose-800' : r.severity === 'MEDIUM' ? 'bg-amber-100 text-amber-800' : 'bg-sky-50 text-sky-700'}">${r.daysSinceDelivery} วัน</span></td>
                      <td>${escapeHtml(REG_LABELS[r.registrationStatus] || r.registrationStatus)}</td>
                      <td>${escapeHtml(GREENBOOK_LABELS[r.greenBookLocation] || r.greenBookLocation)}</td>
                    </tr>`).join('')
                      : '<tr><td colspan="6" class="text-center py-8 text-slate-400">ไม่มีเคสทะเบียน/โอนเล่มค้างดำเนินการ</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
          <div class="card overflow-hidden">
            <div class="px-4 py-2.5 bg-amber-50/60 border-b border-amber-200 font-display font-semibold text-sm text-amber-900">พ.ร.บ. / ประกันรถหาย ใกล้หมดอายุหรือหมดแล้ว (&le; 30 วัน)</div>
            <div class="overflow-x-auto">
              <table class="data-table text-xs">
                <thead><tr><th>รุ่นรถ / VIN / ทะเบียน</th><th>สถานะรถ</th><th>หมดอายุ พ.ร.บ.</th><th>หมดอายุประกันรถหาย</th></tr></thead>
                <tbody>
                  ${
                    expiringPolicies.length
                      ? expiringPolicies.map((r) => `
                    <tr>
                      <td><strong>${escapeHtml(r.vehicleLabel)}</strong> <span class="text-slate-400 tabular-nums">(${escapeHtml(r.vin)})</span></td>
                      <td>${statusBadge(r.status)}</td>
                      <td class="tabular-nums ${r.prbDaysLeft !== null && r.prbDaysLeft <= 0 ? 'text-rose-600 font-bold' : ''}">${r.prbExpiry ? `${fmtDate(r.prbExpiry)} (${r.prbDaysLeft <= 0 ? 'หมดแล้ว' : `อีก ${r.prbDaysLeft} วัน`})` : '-'}</td>
                      <td class="tabular-nums ${r.theftDaysLeft !== null && r.theftDaysLeft <= 0 ? 'text-rose-600 font-bold' : ''}">${r.theftInsuranceExpiry ? `${fmtDate(r.theftInsuranceExpiry)} (${r.theftDaysLeft <= 0 ? 'หมดแล้ว' : `อีก ${r.theftDaysLeft} วัน`})` : '-'}</td>
                    </tr>`).join('')
                      : '<tr><td colspan="4" class="text-center py-6 text-slate-400">ไม่มี พ.ร.บ. หรือประกันใกล้หมดอายุ</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
      body.querySelector('#od-print').onclick = () => openPrintWindow('EXEC_REPORT', '', `section=overdue_docs`);
      return;
    }

    // Report 5: Cash & Owner Drawings
    const cd = exec.cashAndDrawings;
    body.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div class="card p-4"><div class="text-slate-500 font-semibold">เงินสดคงเหลือ (1101)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(cd.cash1101)}</div></div>
          <div class="card p-4"><div class="text-slate-500 font-semibold">เงินฝากธนาคาร (1102)</div><div class="font-display text-xl font-bold mt-1">฿${fmtMoney(cd.bank1102)}</div></div>
          <div class="card p-4 border-l-4 border-l-amber-500"><div class="text-amber-700 font-semibold">เงินจองลูกค้าต้องกันไว้ (2201)</div><div class="font-display text-xl font-bold text-amber-700 mt-1">฿${fmtMoney(cd.deposits2201)}</div></div>
          <div class="card p-4 border-l-4 border-l-[#1D4ED8]"><div class="text-[#1D4ED8] font-semibold">เงินสดสุทธิใช้ได้จริง</div><div class="font-display text-xl font-bold ${cd.freeCashAfterDeposits >= 0 ? 'text-[#1D4ED8]' : 'text-rose-700'} mt-1">฿${fmtMoney(cd.freeCashAfterDeposits)}</div></div>
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
          <div class="card p-4"><div class="text-slate-500 font-semibold">เงินทุนเจ้าของสะสม (3101)</div><div class="font-display text-lg font-bold text-emerald-700 mt-1">฿${fmtMoney(cd.ownerCapital3101)}</div></div>
          <div class="card p-4 border-l-4 border-l-purple-600"><div class="text-purple-700 font-semibold">เงินถอนใช้ส่วนตัวสะสม (3201)</div><div class="font-display text-lg font-bold text-purple-700 mt-1">฿${fmtMoney(cd.ownerDrawings3201)}</div><div class="text-[11px] text-slate-400">เดือนนี้: ฿${fmtMoney(cd.monthDrawings3201)}</div></div>
          <div class="card p-4"><div class="text-slate-500 font-semibold">VAT สุทธิ (ขาย 2301 − ซื้อ 1401)</div><div class="font-display text-lg font-bold mt-1">฿${fmtMoney(cd.netVatPayable)}</div><div class="text-[11px] text-slate-400">ขาย ฿${fmtMoney(cd.outputVat2301)} / ซื้อ ฿${fmtMoney(cd.inputVat1401)}</div></div>
          <div class="card p-4"><div class="text-slate-500 font-semibold">ภาษีหัก ณ ที่จ่ายค้างจ่าย (2302)</div><div class="font-display text-lg font-bold text-rose-700 mt-1">฿${fmtMoney(cd.wht2302)}</div></div>
        </div>
        <div class="card overflow-hidden">
          <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span class="font-display font-semibold text-sm">ประวัติการเติมทุน / ถอนเงินใช้ส่วนตัวล่าสุด (20 รายการ)</span>
            <button type="button" id="cd-print" class="btn-primary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> พิมพ์ A4</button>
          </div>
          <table class="data-table text-xs">
            <thead><tr><th>วันที่</th><th>เลขที่ JV</th><th>ประเภท</th><th>คำอธิบาย</th><th>ผู้บันทึก</th><th class="text-right">จำนวนเงิน</th><th>สถานะ</th></tr></thead>
            <tbody>
              ${
                (cd.recentEquityEntries || []).length
                  ? cd.recentEquityEntries.map((e) => {
                      const isIn = e.refDocType === 'CAPITAL_IN';
                      return `
                  <tr class="${e.status === 'VOIDED' ? 'opacity-50 line-through' : ''}">
                    <td class="tabular-nums">${fmtDate(e.entryDate, true)}</td>
                    <td><button type="button" data-eq-jv="${e._id}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums no-underline">${escapeHtml(e.entryNo)}</button></td>
                    <td><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isIn ? 'bg-emerald-50 text-emerald-700' : 'bg-purple-50 text-purple-700'}">${isIn ? 'เติมทุน (3101)' : 'ถอนส่วนตัว (3201)'}</span></td>
                    <td>${escapeHtml(e.description)}</td>
                    <td class="text-slate-500">${escapeHtml(e.createdBy?.fullName || '-')}</td>
                    <td class="text-right tabular-nums font-bold ${isIn ? 'text-emerald-700' : 'text-purple-700'}">${isIn ? '+' : '-'}฿${fmtMoney(e.totalDebit)}</td>
                    <td>${escapeHtml(e.status)}</td>
                  </tr>`;
                    }).join('')
                  : '<tr><td colspan="7" class="text-center py-8 text-slate-400">ยังไม่มีรายการเติมทุนหรือถอนเงินส่วนตัว</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
    body.querySelector('#cd-print').onclick = () => openPrintWindow('EXEC_REPORT', '', `section=cash_drawings`);
    body.querySelectorAll('[data-eq-jv]').forEach((b) => {
      b.onclick = () => openJournalEntryModal(b.dataset.eqJv, { onChanged: load });
    });
  }

  renderShell();
  await load();
}
